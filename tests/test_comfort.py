from tests.helpers import ApiTest, User  # önce: veri klasörünü ayarlar

from scord import core, db, focus  # noqa: E402

HOUR = 3600_000


class Base(ApiTest):
    def setUp(self):
        super().setUp()
        self.a, self.b, self.c = User(self, "ada"), User(self, "bora"), User(self, "cem")
        self.server = self.a.post("/servers", {"name": "Ev", "template": "bos"})
        for u in (self.b, self.c):
            u.post(f"/invites/{self.server['invite']}")
        self.ch = next(c["id"] for c in self.server["channels"] if c["kind"] == "text")
        self.b.post(f"/servers/{self.server['id']}/read")

    def say(self, u, content="selam", ch=None, **kw):
        core._hits.clear()
        return u.post(f"/channels/{ch or self.ch}/messages", {"content": content, **kw})

    def dm(self, a, b):
        return a.post("/dms", {"user_ids": [b.id]})["id"]


class CatchupTest(Base):
    def test_summary_counts_and_kinds(self):
        mine = self.say(self.b, "Cumartesi uygun musunuz arkadaşlar")
        self.say(self.a, "herkese selam")
        q = self.say(self.a, "Saat kaçta buluşuyoruz?")
        self.say(self.a, "https://ornek.com/?a=1")  # bağlantıdaki ? soru değildir
        ping = self.say(self.a, f"<@{self.b.id}> gelirken ekmek al")
        rep = self.say(self.c, "Bana uyar", reply_to=mine["id"])
        poll = self.a.post(f"/channels/{self.ch}/polls", {"question": "Nereye?", "options": ["Park", "Sahil"]})
        hot = self.say(self.c, "fıkra gibi")
        for u in (self.a, self.c):
            u.put(f"/messages/{hot['id']}/reactions/😂")
        d = self.b.get("/me/catchup")
        g, = d["groups"]
        self.assertEqual((g["unread"], g["mentions"], g["questions"], g["polls"]), (7, 2, 1, 1))
        self.assertEqual([(i["kind"], i["message"]["id"]) for i in g["items"]],
                         [("question", q["id"]), ("mention", ping["id"]), ("reply", rep["id"]), ("poll", poll["id"]), ("top", hot["id"])])
        self.assertEqual((d["unread"], d["mentions"]), (7, 2))
        self.b.post("/me/read")
        self.assertEqual(self.b.get("/me/catchup")["groups"], [])

    def test_bot_chatter_is_not_missed(self):
        mine = self.say(self.b, "Cumartesi uygun musunuz arkadaşlar")
        db.insert("bots", user_id=self.c.id)
        self.say(self.c, "kendi aramızda konuşuyoruz, olur mu?")
        self.assertEqual(self.b.get("/me/catchup")["groups"], [])
        ping, rep = self.say(self.c, f"<@{self.b.id}> sen ne dersin?"), self.say(self.c, "bana göre hava hoş", reply_to=mine["id"])
        g, = self.b.get("/me/catchup")["groups"]
        self.assertEqual((g["unread"], [i["message"]["id"] for i in g["items"]]), (2, [ping["id"], rep["id"]]))
        self.assertEqual(self.b.get("/me/next-mention")["message"]["id"], ping["id"])
        self.assertEqual(self.b.get("/me/waiting")["items"], [], "botlar cevap beklemez")

    def test_muted_blocked_and_hidden_stay_out(self):
        self.say(self.a, "duydun mu?")
        self.b.patch("/me", {"settings": {"notify": {str(self.server["id"]): "none"}}})
        d = self.b.get("/me/catchup")
        self.assertEqual((d["groups"], d["quiet"]), ([], 1))
        self.b.patch("/me", {"settings": {"notify": {}}})
        self.b.put(f"/blocks/{self.a.id}")
        self.assertEqual(self.b.get("/me/catchup")["groups"], [])
        self.b.delete(f"/blocks/{self.a.id}")
        role = self.a.post(f"/servers/{self.server['id']}/roles", {"name": "gizli", "color": "", "perms": 0, "hoist": False})
        self.a.patch(f"/channels/{self.ch}", {"view_roles": [role["id"]]})
        self.assertEqual(self.b.get("/me/catchup")["groups"], [])

    def test_everyone_only_counts_with_permission_and_events(self):
        self.say(self.c, "@everyone uyanın")
        self.assertEqual(self.b.get("/me/catchup")["mentions"], 0)
        self.say(self.a, "@everyone toplantı")
        self.assertEqual(self.b.get("/me/catchup")["mentions"], 1)
        e = self.a.post(f"/servers/{self.server['id']}/events", {"title": "Maç", "description": "", "location": "", "starts_at": core.now() + 72 * HOUR})
        events = self.b.get(f"/me/catchup?since={core.now() - HOUR}")["events"]
        self.assertEqual([(x["id"], x["fresh"]) for x in events], [(e["id"], True)])
        self.assertEqual(self.a.get("/me/catchup")["events"], [], "kendi etkinliği haber değildir")

    def test_next_mention_walks_oldest_first(self):
        one = self.say(self.a, f"<@{self.b.id}> bir")
        two = self.say(self.a, f"<@{self.b.id}> iki", thread_id=one["id"])
        get = lambda skip="": self.b.get(f"/me/next-mention?skip={skip}")["message"]
        get("²,abc")  # rakam gibi duran harf sunucuyu düşürmemeli
        self.assertEqual(get()["id"], one["id"])
        self.assertEqual(get(one["id"]), {"id": two["id"], "channel_id": self.ch, "thread_id": one["id"]})
        self.assertIsNone(get(f"{one['id']},{two['id']}"))


class WaitingTest(Base):
    def ids(self, u):
        core._hits.clear()
        return [i["message"]["id"] for i in u.get("/me/waiting")["items"]]

    def test_answers_remove(self):
        q = self.say(self.a, f"<@{self.b.id}> yarın gelecek misin?")
        self.assertEqual(self.ids(self.b), [q["id"]])
        self.assertEqual(self.b.get("/me/waiting")["items"][0]["kind"], "question")
        self.assertEqual(self.ids(self.c), [])
        self.say(self.b, "gelirim", reply_to=q["id"])
        self.assertEqual(self.ids(self.b), [])
        q2 = self.say(self.a, f"<@{self.b.id}> kaçta")
        self.b.put(f"/messages/{q2['id']}/reactions/👍")
        self.assertEqual(self.ids(self.b), [])

    def test_far_message_is_not_an_answer_but_near_is(self):
        q = self.say(self.a, f"<@{self.b.id}> anahtar sende mi?")
        for i in range(25):
            self.say(self.c, f"başka konu {i}")
        self.say(self.b, "ben de izledim o filmi")
        self.assertEqual(self.ids(self.b), [q["id"]])
        q2 = self.say(self.a, f"<@{self.b.id}> peki araba?")
        self.say(self.b, "bende")
        self.assertEqual(self.ids(self.b), [q["id"]])
        self.assertNotIn(q2["id"], self.ids(self.b))

    def test_reply_dm_dismiss(self):
        m = self.say(self.b, "Fotoğrafları yükledim")
        self.say(self.a, "tamam", reply_to=m["id"])
        r = self.say(self.a, "hangi klasöre koydun bulamadım", reply_to=m["id"])
        d = self.say(self.a, "Akşam müsait misin?", ch=self.dm(self.a, self.b))
        self.assertEqual(self.ids(self.b), [d["id"], r["id"]])
        self.b.put(f"/messages/{r['id']}/dismiss")
        self.assertEqual(self.ids(self.b), [d["id"]])
        self.b.delete(f"/messages/{r['id']}/dismiss")
        self.assertEqual(self.ids(self.b), [d["id"], r["id"]])
        self.say(self.b, "müsaitim", ch=d["channel_id"])
        self.assertEqual(self.ids(self.b), [r["id"]])
        self.c.put(f"/messages/{d['id']}/dismiss", code=404)


class DraftTest(Base):
    def put(self, u, content, base=0, **kw):
        return u.put(f"/channels/{self.ch}/draft", {"content": content, "base": base, **kw})

    def test_sync_conflict_and_send(self):
        with self.b.ws() as ws:
            v = self.put(self.b, "yarım kalan")["v"]
            self.assertEqual(ws.wait("draft"), {"channel_id": self.ch, "thread_id": None, "content": "yarım kalan", "v": v})
        with self.b.ws() as ws:
            self.assertEqual([d["content"] for d in ws.ready["drafts"]], ["yarım kalan"])
        with self.a.ws() as ws:
            self.assertEqual(ws.ready["drafts"], [], "başkası göremez")
        r = self.put(self.b, "öteki cihaz", base=0)
        self.assertEqual(r["conflict"]["content"], "yarım kalan")
        self.assertIn("conflict", self.put(self.b, "", base=5), "görmediği taslağı silemez")
        v2 = self.put(self.b, "öteki cihaz", base=v)["v"]
        self.assertGreater(v2, v)
        self.say(self.b, "çıkartma")
        self.assertEqual(db.val("SELECT count(*) FROM drafts"), 1, "kutudan gitmeyen mesaj taslağa dokunmaz")
        self.say(self.b, "öteki cihaz", draft=True)
        self.assertEqual(db.val("SELECT count(*) FROM drafts"), 0)

    def test_thread_clear_and_access(self):
        t = self.say(self.a)
        self.put(self.b, "konu taslağı", thread_id=t["id"])
        self.put(self.b, "kanal taslağı")
        self.say(self.b, "x", thread_id=t["id"], draft=True)
        self.assertEqual([r["content"] for r in db.rows("SELECT content FROM drafts WHERE user_id=?", self.b.id)], ["kanal taslağı"])
        self.b.delete("/me/drafts")
        self.assertEqual(db.val("SELECT count(*) FROM drafts WHERE user_id=?", self.b.id), 0)
        User(self).put(f"/channels/{self.ch}/draft", {"content": "x"}, code=404)


class FocusTest(Base):
    def test_start_shows_ends_and_restores(self):
        self.b.patch("/me", {"status": "idle"})
        with self.b.ws() as ws:
            f = self.b.put("/me/focus", {"minutes": 30, "allow": [f"u{self.a.id}", f"s{self.server['id']}"]})
            me = ws.wait("me_update")
            self.assertEqual((me["status"], me["focus"]), ("dnd", f))
            self.assertEqual(self.a.get(f"/users/{self.b.id}")["quiet_until"], f["until"])
            db.run("UPDATE focus_hours SET until=? WHERE user_id=?", core.now() - 1, self.b.id)
            focus.due()
            me = ws.wait("me_update")
            self.assertEqual((me["status"], me["focus"]), ("idle", None))
        self.b.put("/me/focus", {"minutes": 30, "allow": ["x"]}, code=422)

    def test_manual_status_wins_and_invisible_stays(self):
        self.b.put("/me/focus", {"minutes": 30})
        self.b.patch("/me", {"status": "dnd"})
        self.assertIsNone(self.b.get("/auth/me")["focus"])
        self.b.patch("/me", {"status": "invisible"})
        self.b.put("/me/focus", {"minutes": 30})
        self.assertEqual(self.b.get("/auth/me")["status"], "invisible")
        self.b.delete("/me/focus")
        self.assertEqual(self.b.get("/auth/me")["status"], "invisible")


class DiscardTest(Base):
    def test_only_owner_and_unused(self):
        url = self.a.upload()
        self.b.delete(f"/uploads/{url.split('/')[-1]}", code=404)
        self.say(self.a, "foto", attachments=[{"url": url}])
        self.a.delete(f"/uploads/{url.split('/')[-1]}")
        self.a.get("/me/storage")
        self.assertTrue(db.one("SELECT 1 FROM uploads WHERE id=?", url.split("/")[-1]), "mesajdaki dosya durur")
