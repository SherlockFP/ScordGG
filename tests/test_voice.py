import unittest

from tests.helpers import ApiTest, User

from scord import core, db, voice

URL = "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=3"


class VoiceTest(ApiTest):
    def server(self, *users):
        owner, *rest = users
        s = owner.post("/servers", {"name": "Ses"})
        for u in rest:
            u.post(f"/invites/{s['invite']}")
        return s["id"], next(c["id"] for c in s["channels"] if c["kind"] == "voice"), next(c["id"] for c in s["channels"] if c["kind"] == "text")

    def role(self, sid, uid, bits, position=1):
        rid = core.new_id()
        db.insert("roles", id=rid, server_id=sid, name="r", position=position, perms=bits)
        db.insert("member_roles", server_id=sid, user_id=uid, role_id=rid)
        return rid

    def join(self, w, cid, **kw):
        w.send("voice_join", {"channel_id": cid, "muted": False, "deaf": False, **kw})
        return w.wait("voice_joined")

    def test_join_state_rtc_leave(self):
        a, b, c, out = User(self), User(self), User(self), User(self)
        sid, vc, tc = self.server(a, b, c)
        with a.ws() as wa, b.ws() as wb, c.ws() as wc, out.ws() as wo:
            self.assertEqual(self.join(wa, vc, muted=True)["peers"], [])
            st = wc.wait("voice")
            self.assertEqual((st["channel_id"], st["states"][0]["muted"], st["states"][0]["force_muted"]), (vc, True, False))
            self.assertEqual(self.join(wb, vc)["peers"], [a.id])
            wa.drain(), wb.drain(), wc.drain()
            wb.send("rtc", {"to": a.id, "data": {"sdp": "x"}})
            self.assertEqual(wa.wait("rtc"), {"from": b.id, "channel_id": vc, "data": {"sdp": "x"}})
            wc.send("rtc", {"to": a.id, "data": 1})  # odada değil
            wb.send("rtc", {"to": c.id, "data": 1})
            wb.send("rtc", {"to": a.id, "data": "x" * voice.RTC_MAX})
            self.assertEqual(wb.wait("error")["for"], "rtc")
            wb.send("rtc", {"to": [1], "data": 1})
            self.assertEqual(wb.wait("error")["for"], "rtc")
            wc.drain()
            self.assertNotIn("rtc", [t for t, _ in wa.drain() + wc.drain()])
            wb.send("voice_state", {"video": True, "muted": True})
            self.assertEqual([(s["video"], s["muted"]) for s in wa.wait("voice")["states"]], [(False, True), (True, True)])
            wb.send("voice_leave")
            self.assertEqual(len(wa.wait("voice")["states"]), 1)
            # Yetkisiz ve geçersiz katılımlar
            for w, cid in ((wo, vc), (wc, tc), (wc, 5), (wc, "x"), (wc, 1 << 70), (wc, None)):
                w.send("voice_join", {"channel_id": cid})
                self.assertEqual(w.wait("error")["for"], "voice_join")
            self.assertNotIn("voice", [t for t, _ in wo.drain()])
        self.assertEqual((voice.rooms, voice.where), ({}, {}))  # bağlantı kopunca temizlenir

    def test_single_session(self):
        a = User(self)
        sid, vc, _ = self.server(a)
        with a.ws() as w1, a.ws() as w2:
            self.join(w1, vc)
            self.join(w2, vc)
            self.assertEqual(w1.wait("voice_kicked"), {"reason": "elsewhere", "channel_id": vc})
            w1.send("voice_state", {"muted": True})
            w1.send("voice_leave")
            w1.drain()
            self.assertEqual([s["muted"] for s in voice.states(vc)], [False])

    def test_resume_does_not_steal(self):
        a, b = User(self), User(self)
        _, vc, _ = self.server(a, b)
        with a.ws() as old, a.ws() as phone, b.ws() as wb:
            first = self.join(old, vc)["session"]
            self.assertEqual(self.join(old, vc, session=first)["peers"], [])  # kısa kopma: geri döner
            self.assertIsNone(old.wait("watch")["state"])
            second = self.join(phone, vc)["session"]
            old.wait("voice_kicked")
            old.send("voice_join", {"channel_id": vc, "muted": False, "deaf": False, "session": first})
            self.assertEqual(old.wait("voice_kicked"), {"reason": "elsewhere", "channel_id": vc})
            self.assertEqual(voice.rooms[vc][a.id]["session"], second)

    def test_permissions(self):
        a, b, c = User(self), User(self), User(self)
        sid, vc, _ = self.server(a, b, c)
        rid = db.val("SELECT id FROM roles WHERE server_id=? AND is_default=1", sid)
        with b.ws() as wb:
            db.update("roles", rid, perms=core.DEFAULT_PERMS & ~(core.SPEAK | core.STREAM))
            self.join(wb, vc)
            self.assertTrue(voice.states(vc)[0]["force_muted"])
            wb.send("voice_state", {"screen": True})
            self.assertEqual(wb.wait("error")["for"], "voice_state")
            wb.send("voice_leave")
            db.update("roles", rid, perms=core.SEND)
            wb.send("voice_join", {"channel_id": vc})
            self.assertIn("yetkin yok", wb.wait("error")["message"])
            db.update("roles", rid, perms=core.DEFAULT_PERMS)

    def test_moderation(self):
        a, b, c = User(self), User(self), User(self)
        sid, vc, _ = self.server(a, b, c)
        self.role(sid, b.id, core.MOD_PERMS, 5)
        other = a.post(f"/servers/{sid}/channels", {"name": "Diğer", "kind": "voice"})["id"]
        secret = a.post(f"/servers/{sid}/channels", {"name": "Gizli", "kind": "voice"})["id"]
        db.update("channels", secret, view_roles=f"[{self.role(sid, b.id, 0)}]")
        with b.ws() as wb, c.ws() as wc:
            self.join(wc, vc)
            wc.send("voice_mod", {"user_id": c.id, "action": "mute"})
            self.assertEqual(wc.wait("error")["for"], "voice_mod")
            wb.send("voice_mod", {"user_id": c.id, "action": "mute"})
            notice = wc.wait("voice_muted")
            self.assertEqual((notice["muted"], notice["channel_id"], notice["by"]["id"]), (True, vc, b.id))
            self.assertTrue(voice.states(vc)[0]["force_muted"])
            self.join(wc, vc)  # çıkıp girmek susturmayı kaldırmaz
            self.assertTrue(voice.states(vc)[0]["force_muted"])
            wb.send("voice_mod", {"user_id": c.id, "action": "unmute"})
            wb.send("voice_mod", {"user_id": c.id, "action": "move", "channel_id": secret})
            self.assertIn("girme yetkisi yok", wb.wait("error")["message"])
            wb.send("voice_mod", {"user_id": c.id, "action": "move", "channel_id": other})
            notice = wc.wait("voice_kicked")
            self.assertEqual((notice["reason"], notice["channel_id"], notice["by"]["id"]), ("moved", other, b.id))
            self.join(wc, other)
            self.assertFalse(voice.states(other)[0]["force_muted"])
            wb.send("voice_mod", {"user_id": c.id, "action": "kick"})
            notice = wc.wait("voice_kicked")
            self.assertEqual((notice["reason"], notice["channel_id"], notice["by"]["id"]), ("removed", other, b.id))
            self.join(wb, vc)
            wc.send("voice_mod", {"user_id": b.id, "action": "kick"})
            wc.wait("error")
            self.join(wc, vc)
            voice_before = len(voice.rooms[vc])
            b.delete(f"/servers/{sid}/members/{c.id}")
            self.assertEqual((voice_before, len(voice.rooms[vc])), (2, 1))
            self.assertEqual(wc.wait("voice_kicked")["reason"], "removed")

    def test_stop_stream(self):
        a, b, c = User(self), User(self), User(self)
        sid, vc, _ = self.server(a, b, c)
        with a.ws() as wa, b.ws() as wb, c.ws() as wc:
            self.join(wb, vc)
            wb.send("voice_state", {"screen": True, "video": True})
            wb.drain()
            for w, target in ((wc, b.id), (wb, a.id)):  # yetkisiz üye durduramaz
                w.send("voice_mod", {"user_id": target, "action": "stop_screen"})
                self.assertEqual(w.wait("error")["for"], "voice_mod")
            self.assertTrue(voice.states(vc)[0]["screen"])
            wa.send("voice_mod", {"user_id": b.id, "action": "stop_screen"})
            stop = wb.wait("voice_stop")
            self.assertEqual((stop["what"], stop["by"]["id"], stop["channel_id"]), ("screen", a.id, vc))
            self.assertEqual([(s["screen"], s["video"]) for s in wb.wait("voice")["states"]], [(False, True)])
            wa.send("voice_mod", {"user_id": b.id, "action": "stop_cam"})
            self.assertEqual(wb.wait("voice_stop")["what"], "video")
            self.assertEqual([e["action"] for e in a.get(f"/servers/{sid}/audit")][:2], ["Kamerasını kapattı", "Yayınını durdurdu"])

    def test_activity_privacy(self):
        a, b = User(self), User(self)
        sid, vc, _ = self.server(a, b)
        with a.ws() as wa, b.ws() as wb:
            wb.drain()
            self.join(wa, vc)
            self.assertIsNone(wb.wait("user_update")["activity"])  # karttaki etkinlik herkese aynıdır, kanal yazmaz
            self.assertNotIn("place", [t for t, _ in wb.drain()])  # arkadaş değiller
            b.post("/friends", {"username": a.username})
            a.put(f"/friends/{b.id}")
            self.assertEqual(wb.wait("place"), {"user_id": a.id, "place": {"voice": True, "server_id": sid, "channel_id": vc}})
            wa.send("voice_leave")
            self.assertEqual(wb.wait("place"), {"user_id": a.id, "place": None})
            db.update("channels", vc, view_roles=f"[{self.role(sid, a.id, 0)}]")
            wa.drain(), wb.drain()
            self.join(wa, vc)
            self.assertEqual(wb.wait("place")["place"], {"voice": True, "server_id": sid, "channel_id": None})
            self.assertNotIn("voice", [t for t, _ in wb.drain()])

    def test_dm_call(self):
        a, b, c = User(self, "ada"), User(self), User(self)
        dm = a.post("/dms", {"user_ids": [b.id]})["id"]
        with a.ws() as wa, b.ws() as wb, c.ws() as wc:
            self.join(wa, dm)
            self.assertEqual(wb.wait("channel_create")["id"], dm)
            m = wb.wait("message")["message"]
            self.assertEqual((m["kind"], m["meta"], m["content"]), ("system", {"event": "call"}, f"{a.me['name']} bir arama başlattı."))
            self.assertEqual(wb.wait("call")["from"]["id"], a.id)
            self.join(wa, dm)  # aynı odaya yeniden bağlanmak yeni arama açmaz
            self.join(wb, dm)
            wa.send("voice_leave"), wa.drain()
            wb.send("voice_leave")
            self.assertEqual(wa.wait("call_end"), {"channel_id": dm})
            u = wa.wait("message_update")
            self.assertEqual((u["id"], u["meta"]["missed"]), (m["id"], False))
            self.assertIn("sürdü", u["content"])
            self.assertEqual(db.val("SELECT count(*) FROM messages WHERE channel_id=?", dm), 1)
            wa.drain(), wb.drain()
            # Ret: arama biter, arayan odadan çıkar
            self.join(wa, dm)
            wb.wait("call")
            wc.send("call_decline", {"channel_id": dm})
            wc.wait("error")
            wb.send("call_decline", {"channel_id": dm})
            self.assertEqual(wa.wait("voice_kicked")["channel_id"], dm)
            self.assertIn("yanıtlayan olmadı", wb.wait("message_update")["content"])
            wc.send("voice_join", {"channel_id": dm})
            wc.wait("error")
            a.put(f"/blocks/{b.id}")
            wb.send("voice_join", {"channel_id": dm})
            self.assertEqual(wb.wait("error")["message"], "Bu kişiyle mesajlaşamazsın.")
        self.assertEqual((voice.calls, voice.rooms), ({}, {}))

    def test_sound_and_emoji(self):
        a, b, c = User(self), User(self), User(self)
        sid, vc, _ = self.server(a, b, c)
        with a.ws() as wa, b.ws() as wb, c.ws() as wc:
            self.join(wa, vc), self.join(wb, vc)
            wa.send("sound", {"sound": "alkis"})
            self.assertEqual(wb.wait("sound"), {"channel_id": vc, "user_id": a.id, "sound": "alkis"})
            wa.send("voice_emoji", {"emoji": "🎉"})
            self.assertEqual(wb.wait("voice_emoji")["emoji"], "🎉")
            wa.send("sound", {"sound": "../x"})
            wa.wait("error")
            for _ in range(8):
                wa.send("sound", {"sound": "alkis"})
            self.assertIn("yavaş", wa.wait("error")["message"])
            self.assertNotIn("sound", [t for t, _ in wc.drain()])

    def test_watch_party(self):
        a, b = User(self), User(self)
        sid, vc, _ = self.server(a, b)
        with a.ws() as wa, b.ws() as wb:
            wb.send("watch", {"action": "add", "url": URL})
            self.assertEqual(wb.wait("error")["for"], "watch")
            self.join(wa, vc)
            wa.send("watch", {"action": "add", "url": "https://evil.com/watch?v=dQw4w9WgXcQ"})
            wa.wait("error")
            wa.send("watch", {"action": "add", "url": URL, "title": "Bir"})
            s = wa.wait("watch")["state"]
            self.assertEqual((s["queue"][0]["id"], s["playing"], s["index"]), ("dQw4w9WgXcQ", True, 0))
            self.join(wb, vc)
            self.assertEqual(wb.wait("watch")["state"]["queue"][0]["title"], "Bir")
            wb.send("watch", {"action": "add", "url": "youtu.be/abcdefghijk"})
            wb.send("watch", {"action": "seek", "pos": 42.5})
            wb.send("watch", {"action": "pause"})
            for _ in range(3):
                s = wb.wait("watch")
            self.assertEqual((s["state"]["playing"], len(s["state"]["queue"])), (False, 2))
            self.assertTrue(42.5 <= s["state"]["pos"] < 45 and s["now"])
            wa.drain(), wb.drain()
            wa.send("watch", {"action": "skip"}), wa.drain()
            wb.send("watch", {"action": "skip"}), wb.drain()  # iki istemci de "video bitti" dedi: yalnızca bir kez atlanır
            self.assertEqual(voice.watches[vc]["index"], 1)
            wa.send("watch", {"action": "remove", "index": 0}), wa.drain()
            self.assertEqual((voice.watches[vc]["index"], len(voice.watches[vc]["queue"])), (0, 1))
            for bad in ({"action": "seek", "pos": -1}, {"action": "seek", "pos": "a"}, {"action": "remove", "index": 9}, {"action": "x"}, {}):
                wa.send("watch", bad)
                self.assertEqual(wa.wait("error")["for"], "watch")
            wa.send("watch", {"action": "remove", "index": 0})
            self.assertIsNone(wa.wait("watch")["state"])
            wa.send("watch", {"action": "add", "url": URL}), wa.drain()
            wa.send("voice_leave"), wa.drain()
            wb.send("voice_leave"), wb.drain()
            self.assertEqual(voice.watches, {})

    def test_video_ids(self):
        for url in (URL, "youtu.be/dQw4w9WgXcQ?si=1", "https://m.youtube.com/shorts/dQw4w9WgXcQ", "https://music.youtube.com/watch?v=dQw4w9WgXcQ",
                    "https://www.youtube.com/live/dQw4w9WgXcQ"):
            self.assertEqual(voice.video_id(url), "dQw4w9WgXcQ")

    def test_account_delete_leaves_voice(self):
        a, b = User(self), User(self)
        sid, vc, _ = self.server(a, b)
        with a.ws() as wa, b.ws() as wb:
            self.join(wb, vc)
            wa.drain()
            b.delete("/me", {"password": "parola123"})
            self.assertEqual(wa.wait("voice")["states"], [])
            self.assertEqual(wa.wait("member_remove")["user_id"], b.id)
        self.assertEqual(voice.rooms, {})


if __name__ == "__main__":
    unittest.main()
