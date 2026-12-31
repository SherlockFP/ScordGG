from tests.helpers import ApiTest, User  # önce: veri klasörünü ayarlar

from scord import core, db, saved, scheduled, voice  # noqa: E402

HOUR = 3600_000


class Base(ApiTest):
    def setUp(self):
        super().setUp()
        self.a, self.b = User(self, "ada"), User(self, "bora")
        self.server = self.a.post("/servers", {"name": "Ev", "template": "bos"})
        self.b.post(f"/invites/{self.server['invite']}")
        self.ch = next(c["id"] for c in self.server["channels"] if c["kind"] == "text")

    def say(self, u, content="selam", **kw):
        return u.post(f"/channels/{self.ch}/messages", {"content": content, **kw})

    def notes(self, u, kind):
        return [n["data"] for n in u.get("/notifications")["items"] if n["kind"] == kind]

    def kick_b(self):
        self.a.delete(f"/servers/{self.server['id']}/members/{self.b.id}")


class SavedTest(Base):
    def test_save_search_and_remove(self):
        one, two = self.say(self.a, "Pide tarifi"), self.say(self.a, "Akşam planı")
        with self.b.ws() as ws:
            for m in (one, two, one):
                self.b.put(f"/messages/{m['id']}/save")
            self.assertEqual(ws.wait("saved"), {"message_id": one["id"], "saved": True})
        items = self.b.get("/saved")["items"]
        self.assertEqual([i["message"]["id"] for i in items], [two["id"], one["id"]])
        self.assertIn("Ev", items[0]["where"])
        self.assertEqual([i["message"]["id"] for i in self.b.get("/saved?q=pid")["items"]], [one["id"]])
        self.assertEqual(self.b.get("/saved?q=%22*")["items"], [])
        self.assertEqual(self.a.get("/saved")["items"], [], "liste kişiseldir")
        with self.b.ws() as ws:
            self.assertEqual(sorted(ws.ready["saved"]), [one["id"], two["id"]])
        self.b.delete(f"/messages/{one['id']}/save")
        self.a.delete(f"/messages/{two['id']}")
        self.assertEqual(self.b.get("/saved")["items"], [])

    def test_lost_access_hides_but_can_be_removed(self):
        m = self.say(self.a)
        self.b.put(f"/messages/{m['id']}/save")
        self.kick_b()
        self.assertEqual(self.b.get("/saved")["items"], [])
        self.b.put(f"/messages/{m['id']}/save", code=404)
        self.b.delete(f"/messages/{m['id']}/save")
        self.assertEqual(db.val("SELECT count(*) FROM saved WHERE user_id=?", self.b.id), 0)

    def test_dm_peer_is_given(self):
        dm = self.a.post("/dms", {"user_ids": [self.b.id]})
        m = self.a.post(f"/channels/{dm['id']}/messages", {"content": "özel"})
        self.b.put(f"/messages/{m['id']}/save")
        self.b.delete(f"/dms/{dm['id']}")
        item = self.b.get("/saved")["items"][0]
        self.assertEqual((item["peer"], item["where"]), (self.a.id, "ada"))


class ReminderTest(Base):
    def due(self, rid):
        db.run("UPDATE reminders SET at=? WHERE id=?", core.now() - 1, rid)
        saved.due()

    def test_delivery_list_and_cancel(self):
        m, at = self.say(self.a, "Bilet al"), core.now() + HOUR
        with self.b.ws() as ws:
            r = self.b.post("/reminders", {"at": at, "message_id": m["id"]})
            self.assertEqual(ws.wait("reminders")[0]["message"]["id"], m["id"])
            saved.due()
            self.assertEqual(self.notes(self.b, "reminder"), [], "zamanı gelmedi")
            self.due(r["id"])
            self.assertEqual(ws.wait("notification")["data"]["message_id"], m["id"])
            self.assertEqual(ws.wait("reminders"), [])
        saved.due()
        self.assertEqual([d["text"] for d in self.notes(self.b, "reminder")], ["Bilet al"])
        r = self.b.post("/reminders", {"at": at, "text": "çayı kapat"})
        self.a.delete(f"/reminders/{r['id']}", code=404)
        self.b.delete(f"/reminders/{r['id']}")
        with self.b.ws() as ws:
            self.assertEqual(ws.ready["reminders"], [])

    def test_many_at_once_push_the_list_once(self):
        for i in range(20):
            db.insert("reminders", id=core.new_id(), user_id=self.b.id, text=str(i), at=core.now() - 1)
        with self.b.ws() as ws:
            saved.due()
            got = [t for t, _ in ws.drain()]
        self.assertEqual((got.count("notification"), got.count("reminders")), (20, 1))

    def test_validation(self):
        m = self.say(self.a)
        self.b.post("/reminders", {"at": core.now() - 1, "text": "x"}, code=422)
        self.b.post("/reminders", {"at": core.now() + 400 * 24 * HOUR, "text": "x"}, code=422)
        self.b.post("/reminders", {"at": core.now() + HOUR}, code=422)
        User(self, "yabanci").post("/reminders", {"at": core.now() + HOUR, "message_id": m["id"]}, code=404)

    def test_deleted_message_and_lost_access_leak_nothing(self):
        gone, hidden = self.say(self.a, "silinecek"), self.say(self.a, "gizli")
        for m in (gone, hidden):
            self.b.post("/reminders", {"at": core.now() + HOUR, "message_id": m["id"]})
        self.a.delete(f"/messages/{gone['id']}")
        self.kick_b()
        for r in saved.reminders(self.b.id):
            self.assertIsNone(r["message"])
            self.due(r["id"])
        self.assertEqual(self.notes(self.b, "reminder"), [{"text": "", "lost": True}] * 2)


class ScheduledTest(Base):
    def plan(self, u=None, code=200, **kw):
        return (u or self.b).post(f"/channels/{self.ch}/scheduled", {"content": "günaydın", "at": core.now() + HOUR, **kw}, code=code)

    def due(self, sid, late=1):
        db.run("UPDATE scheduled SET at=? WHERE id=?", core.now() - late, sid)
        core._hits.clear()
        scheduled.due()

    def last(self):
        return self.a.get(f"/channels/{self.ch}/messages")["messages"][-1]

    def rows(self):
        return scheduled.listing(self.b.id)

    def test_sends_once_with_file_and_reply(self):
        m, url = self.say(self.a, "soru"), self.b.upload()
        s = self.plan(reply_to=m["id"], attachments=[{"url": url, "w": 5, "h": 6}])
        with self.a.ws() as ws:
            self.due(s["id"])
            got = ws.wait("message")["message"]
        self.assertEqual((got["content"], got["reply_to"]["id"], got["attachments"][0]["url"], got["attachments"][0]["w"]), ("günaydın", m["id"], url, 5))
        self.assertEqual(self.rows(), [])
        scheduled.due()
        self.assertEqual(self.last()["id"], got["id"])

    def test_edit_send_now_delete_and_privacy(self):
        s = self.plan()
        self.a.patch(f"/scheduled/{s['id']}", {"content": "x"}, code=404)
        self.a.post(f"/scheduled/{s['id']}/send", code=404)
        self.a.delete(f"/scheduled/{s['id']}", code=404)
        at = core.now() + 2 * HOUR
        s = self.b.patch(f"/scheduled/{s['id']}", {"content": "iyi geceler", "at": at})
        self.assertEqual((s["content"], s["at"]), ("iyi geceler", at))
        self.b.patch(f"/scheduled/{s['id']}", {"content": " "}, code=422)
        self.assertEqual(self.b.post(f"/scheduled/{s['id']}/send")["content"], "iyi geceler")
        s = self.plan()
        self.b.delete(f"/scheduled/{s['id']}")
        self.assertEqual(self.rows(), [])
        self.plan(content="", code=422)
        self.plan(at=core.now() - 1, code=422)
        self.plan(User(self, "yabanci"), code=404)
        self.plan(attachments=[{"url": self.a.upload()}], code=422)

    def test_failure_is_kept_and_notified_once(self):
        s = self.plan()
        self.kick_b()
        self.due(s["id"])
        scheduled.due()
        self.assertTrue(self.rows()[0]["error"])
        notes = self.notes(self.b, "schedule_failed")
        self.assertEqual((len(notes), notes[0]["text"], notes[0]["where"]), (1, "günaydın", ""))
        self.b.post(f"/invites/{self.server['invite']}")
        self.b.patch(f"/scheduled/{s['id']}", {"at": core.now() + HOUR})
        self.assertEqual(self.rows()[0]["error"], "")
        self.due(s["id"])
        self.assertEqual(self.last()["content"], "günaydın")

    def test_deleted_channel_is_reported(self):
        c = self.a.post(f"/servers/{self.server['id']}/channels", {"name": "gecici", "kind": "text"})
        s = self.b.post(f"/channels/{c['id']}/scheduled", {"content": "x", "at": core.now() + HOUR})
        self.a.delete(f"/channels/{c['id']}")
        self.due(s["id"])
        self.assertEqual(len(self.notes(self.b, "schedule_failed")), 1)

    def test_block_and_deleted_reply(self):
        dm = self.b.post("/dms", {"user_ids": [self.a.id]})
        self.b.post(f"/channels/{dm['id']}/messages", {"content": "selam"})
        s = self.b.post(f"/channels/{dm['id']}/scheduled", {"content": "x", "at": core.now() + HOUR})
        self.a.put(f"/blocks/{self.b.id}")
        self.due(s["id"])
        self.assertIn("mesajlaşamazsın", self.rows()[0]["error"])
        m = self.say(self.a)
        s = self.plan(reply_to=m["id"])
        self.a.delete(f"/messages/{m['id']}")
        self.due(s["id"])
        self.assertEqual(self.rows()[-1]["error"] or self.rows()[0]["error"], "Yanıtladığın mesaj silinmiş.")

    def test_slowmode_waits_then_gives_up(self):
        self.a.patch(f"/channels/{self.ch}", {"slowmode": 3600})
        self.say(self.b, "ilk")
        s = self.plan()
        self.due(s["id"])
        self.assertEqual(self.rows()[0]["error"], "", "bir süre yeniden denenir")
        self.due(s["id"], late=11 * 60_000)
        self.assertIn("Yavaş mod", self.rows()[0]["error"])

    def test_waiting_messages_do_not_hold_up_others(self):
        other = self.a.post(f"/servers/{self.server['id']}/channels", {"name": "acik", "kind": "text"})["id"]
        self.a.patch(f"/channels/{self.ch}", {"slowmode": 3600})
        self.say(self.b, "ilk")
        for i in range(120):
            db.insert("scheduled", id=core.new_id(), user_id=self.b.id, channel_id=self.ch, content=str(i), at=core.now() - 1000)
        db.insert("scheduled", id=core.new_id(), user_id=self.a.id, channel_id=other, content="sıradaki", at=core.now() - 500)
        scheduled.due()
        self.assertEqual(self.a.get(f"/channels/{other}/messages")["messages"][-1]["content"], "sıradaki")
        self.assertEqual(len(self.rows()), 120)


class RingTest(ApiTest):
    def test_reload_rings_again_until_answered_or_declined(self):
        a, b = User(self, "ada"), User(self, "bora")
        cid = a.post("/dms", {"user_ids": [b.id]})["id"]
        with a.ws() as caller:
            caller.send("voice_join", {"channel_id": cid, "muted": False, "deaf": False})
            caller.wait("voice_joined")
            with b.ws() as phone:
                self.assertEqual([(c["channel_id"], c["from"]["id"]) for c in phone.ready["calls"]], [(cid, a.id)])
            with a.ws() as other:
                self.assertEqual(other.ready["calls"], [], "arayan kendini çaldırmaz")
            voice.calls[cid]["at"] -= voice.RING_MS
            with b.ws() as phone:
                self.assertEqual(phone.ready["calls"], [], "süresi dolan arama çalmaz")
                voice.calls[cid]["at"] = core.now()
                phone.send("voice_join", {"channel_id": cid, "muted": False, "deaf": False})
                phone.wait("voice_joined")
            with b.ws() as phone:
                self.assertEqual(phone.ready["calls"], [], "yanıtlanan arama yeniden çalmaz")


class GalleryTest(Base):
    def test_kinds_paging_and_access(self):
        img, vid, doc, snd = (self.a.upload(t) for t in ("image/png", "video/mp4", "application/octet-stream", "audio/mpeg"))
        mixed = self.say(self.a, "karışık", attachments=[{"url": u} for u in (img, vid, doc)])
        self.a.post(f"/channels/{self.ch}/messages", {"attachments": [{"url": snd}], "voice": {"duration": 1, "wave": [1]}})
        self.say(self.a, "bak https://example.com/a")
        get = lambda kind, u=self.b, **kw: u.get(f"/channels/{self.ch}/media?kind={kind}" + "".join(f"&{k}={v}" for k, v in kw.items()))
        for kind, url in (("image", img), ("video", vid), ("file", doc)):
            r = get(kind)
            self.assertEqual([i["url"] for i in r["items"]], [url], kind)
            self.assertEqual((r["items"][0]["message_id"], r["next"]), (mixed["id"], None))
        self.assertEqual([i["content"] for i in get("link")["items"]], ["bak https://example.com/a"])
        for _ in range(31):
            core._hits.clear()
            self.say(self.a, "", attachments=[{"url": img}])
        first = get("image")
        rest = get("image", before=first["next"])
        self.assertEqual((len(first["items"]), len(rest["items"]), rest["next"]), (30, 2, None))
        User(self, "yabanci").get(f"/channels/{self.ch}/media", code=404)
