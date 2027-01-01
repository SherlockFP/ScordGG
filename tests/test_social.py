import unittest
from datetime import date, datetime

from tests.helpers import ApiTest, User

from scord import core, db, social


class SocialTest(ApiTest):
    def befriend(self, a, b):
        a.post("/friends", {"user_id": b.id})
        b.put(f"/friends/{a.id}")

    def test_patch_me(self):
        a, b = User(self, "ada"), User(self, "bora")
        self.befriend(a, b)
        with a.ws() as wa, b.ws() as wb:
            wb.drain()
            me = a.patch("/me", {"name": " Ada L. ", "bio": "selam", "birthday": "02-29", "accent": "#112233", "custom": {"emoji": "🎧", "text": "müzik"}})
            self.assertEqual((me["name"], me["birthday"], me["custom"]["text"]), ("Ada L.", "02-29", "müzik"))
            self.assertEqual(wa.wait("me_update")["bio"], "selam")
            self.assertEqual(wb.wait("user_update")["name"], "Ada L.")
            a.patch("/me", {"activity": {"type": "game", "name": "Satranç"}})
            self.assertLessEqual({"type": "game", "name": "Satranç", "details": ""}.items(), wb.wait("user_update")["activity"].items())
            a.patch("/me", {"status": "invisible"})
            u = wb.wait("user_update")
            self.assertEqual((u["status"], u["activity"]), ("offline", None))
            a.patch("/me", {"status": "dnd"})
            wb.drain()
            a.patch("/me", {"settings": {"theme": "gece", "x": 1}})
            self.assertNotIn("user_update", [t for t, _ in wb.drain()])
        self.assertEqual(a.patch("/me", {"settings": {"x": 2}})["settings"], {"theme": "gece", "x": 2})
        self.assertIsNone(b.get(f"/users/{a.id}")["activity"])
        with a.ws() as wa:  # çevrimdışı olunca etkinlik silinir
            self.assertIsNone(wa.ready["me"]["activity"])
        for bad in ({"birthday": "13-01"}, {"birthday": "02-30"}, {"accent": "red"}, {"name": " "}, {"name": None}, {"status": "x"},
                    {"settings": {"k": "a" * 33000}}, {"avatar": "https://x/y.png"}, {"avatar": b.upload()}, {"avatar": a.upload("video/mp4")},
                    {"activity": {"type": "voice", "name": "x"}}):
            a.patch("/me", bad, code=422)
        url = a.upload()
        self.assertEqual(a.patch("/me", {"avatar": url})["avatar"], url)
        self.assertIsNone(a.patch("/me", {"avatar": None})["avatar"])

    def test_friend_flow_and_events(self):
        a, b, c = User(self), User(self), User(self)
        with a.ws() as wa, b.ws() as wb:
            self.assertEqual(a.post("/friends", {"username": "@" + b.username.upper()})["kind"], "out")
            self.assertEqual(wb.wait("relation")["kind"], "in")
            self.assertEqual(wb.wait("notification")["kind"], "friend_request")
            a.post("/friends", {"user_id": b.id}, code=409)
            a.put(f"/friends/{b.id}", code=404)  # kendi isteğini kabul edemez
            c.put(f"/friends/{a.id}", code=404)
            wa.drain()
            self.assertEqual(b.put(f"/friends/{a.id}")["kind"], "friend")
            r = wa.wait("relation")
            self.assertEqual((r["kind"], r["user"]["status"]), ("friend", "online"))
            self.assertEqual(wa.wait("notification")["kind"], "friend_accept")
            b.delete(f"/friends/{a.id}")
            ended = wa.wait("relation")
            self.assertIsNone(ended["kind"])
            self.assertTrue(ended["ended"])
        a.delete(f"/friends/{b.id}", code=404)
        a.post("/friends", {"user_id": a.id}, code=422)
        a.post("/friends", {"username": "olmayan_kisi"}, code=404)
        # Karşılıklı istek kendiliğinden kabul
        a.post("/friends", {"user_id": c.id})
        self.assertEqual(c.post("/friends", {"username": a.username})["kind"], "friend")

    def test_block_hides_both(self):
        a, b, c = User(self), User(self, "engelli"), User(self)
        self.befriend(a, b)
        b.patch("/me", {"bio": "gizli"})
        a.patch("/me", {"bio": "benimki"})
        post = b.post("/posts", {"content": "herkese", "visibility": "public"})
        mine = a.post("/posts", {"content": "a'dan", "visibility": "public"})
        a.post(f"/posts/{post['id']}/comments", {"content": "yorum"})
        with b.ws() as wb:
            a.put(f"/blocks/{b.id}")
            self.assertIsNone(wb.wait("relation")["kind"])
            a.post(f"/users/{b.id}/wave", code=403)
        for me, other in ((a, b), (b, a)):
            p = me.get(f"/users/{other.id}")
            self.assertEqual((p["bio"], p["posts"], p["status"]), ("", 0, "offline"))
            self.assertEqual(me.get(f"/users/find?q={other.username}"), [])
            ids = [x["id"] for x in me.get("/feed?scope=explore")["posts"]]
            self.assertNotIn((post if me is a else mine)["id"], ids)
        self.assertEqual(a.get(f"/users/{b.id}")["relation"], "blocked")
        self.assertIsNone(b.get(f"/users/{a.id}")["relation"])
        a.get(f"/posts/{post['id']}", code=404)
        a.put(f"/posts/{post['id']}/like", code=404)
        self.assertEqual(b.get(f"/posts/{post['id']}/comments"), [])
        b.post("/friends", {"user_id": a.id}, code=404)
        a.post("/friends", {"user_id": b.id}, code=409)
        b.delete(f"/blocks/{a.id}", code=404)
        a.delete(f"/friends/{b.id}", code=404)  # engel, arkadaşlıktan çıkarma ucuyla kalkmaz
        a.delete(f"/blocks/{b.id}")
        self.assertEqual(b.get(f"/users/{a.id}")["bio"], "benimki")
        self.assertEqual(len(c.get(f"/users/find?q={b.username}")), 1)

    def test_profile_and_suggestions(self):
        a, b, c = User(self), User(self), User(self)
        self.befriend(a, b)
        self.befriend(b, c)
        sid = a.post("/servers", {"name": "Ortak"})["id"]
        c.post(f"/invites/{db.val('SELECT invite FROM servers WHERE id=?', sid)}")
        p = a.get(f"/users/{c.id}")
        self.assertEqual([s["id"] for s in p["mutual_servers"]], [sid])
        self.assertEqual([u["id"] for u in p["mutual_friends"]], [b.id])
        s = a.get("/friends/suggestions")
        self.assertEqual([(x["user"]["id"], x["mutual_friends"], x["mutual_servers"]) for x in s], [(c.id, 1, 1)])
        a.put(f"/users/{c.id}/note", {"text": "okuldan"})
        self.assertEqual(a.get(f"/users/{c.id}")["note"], "okuldan")
        self.assertEqual(c.get(f"/users/{a.id}")["note"], "")
        a.put(f"/users/{c.id}/note", {"text": ""})
        a.get("/users/999", code=404)
        a.get(f"/users/{1 << 60}", code=422)

    def test_wave_dedupe_and_cap(self):
        a, b = User(self), User(self)
        a.post(f"/users/{b.id}/wave")
        a.post(f"/users/{b.id}/wave", code=429)
        core._hits.clear()
        a.post(f"/users/{b.id}/wave")
        self.assertEqual(len(b.get("/notifications")["items"]), 1)
        b.post("/notifications/seen")
        core._hits.clear()
        a.post(f"/users/{b.id}/wave")
        with b.ws() as w:
            self.assertEqual(w.ready["unseen"], 1)
        for i in range(social.NOTIFICATIONS_KEPT + 5):
            social.notify(b.id, "event", None, {"i": i})
        self.assertEqual(db.val("SELECT count(*) FROM notifications WHERE user_id=?", b.id), social.NOTIFICATIONS_KEPT)
        page = b.get("/notifications")
        self.assertTrue(page["more"])
        self.assertEqual(b.get(f"/notifications?before={page['items'][-1]['id']}")["items"][0]["data"]["i"], page["items"][-1]["data"]["i"] - 1)
        b.delete("/notifications")
        self.assertEqual(b.get("/notifications"), {"items": [], "more": False})

    def test_feed(self):
        a, b, c = User(self), User(self), User(self)
        self.befriend(a, b)
        with b.ws() as wb, c.ws() as wc:
            p = a.post("/posts", {"content": "arkadaşlara", "media": [a.upload("video/mp4"), a.upload()]})
            self.assertEqual(wb.wait("post")["id"], p["id"])
            self.assertEqual(p["media"][0]["type"], "video/mp4")
            self.assertNotIn("post", [t for t, _ in wc.drain()])
            with a.ws() as wa:
                self.assertTrue(b.put(f"/posts/{p['id']}/like")["liked"])
                b.put(f"/posts/{p['id']}/like")
                self.assertEqual(wa.wait("notification")["data"]["post_id"], p["id"])
                self.assertEqual(wa.wait("post_update"), {"id": p["id"], "likes": 1, "comments": 0})
                wa.drain()
                cm = b.post(f"/posts/{p['id']}/comments", {"content": "harika"})
                self.assertEqual(wa.wait("notification")["kind"], "post_comment")
        for m, path in (("GET", ""), ("GET", "/comments"), ("PUT", "/like"), ("DELETE", "")):
            c.call(m, f"/posts/{p['id']}{path}", code=404)
        c.delete(f"/comments/{cm['id']}", code=404)
        b.patch(f"/posts/{p['id']}", {"content": "x"}, code=403)
        b.delete(f"/posts/{p['id']}", code=403)
        self.assertEqual(c.get("/feed")["posts"], [])
        self.assertEqual(c.get(f"/feed?user={a.id}")["posts"], [])
        got = b.get("/feed")["posts"][0]
        self.assertEqual((got["likes"], got["liked"], got["comments"], got["author"]["id"]), (1, True, 1, a.id))
        e = a.patch(f"/posts/{p['id']}", {"content": "yeni", "visibility": "public"})
        self.assertTrue(e["edited_at"])
        self.assertEqual([x["id"] for x in c.get("/feed?scope=explore")["posts"] if x["author"]["id"] == a.id], [p["id"]])
        self.assertEqual([x["id"] for x in c.get(f"/feed?user={a.id}")["posts"]], [p["id"]])
        c.delete(f"/comments/{cm['id']}", code=403)
        a.delete(f"/comments/{cm['id']}")  # gönderi sahibi yorumu silebilir
        self.assertEqual(b.delete(f"/posts/{p['id']}/like")["likes"], 0)
        a.delete(f"/posts/{p['id']}")
        self.assertEqual(b.get("/feed")["posts"], [])
        a.post("/posts", {"content": "x" * 2001}, code=422)
        a.post("/posts", {"content": " "}, code=422)
        a.post("/posts", {"content": "x", "media": [b.upload()]}, code=422)
        a.post("/posts", {"content": "x", "media": [a.upload("audio/ogg")]}, code=422)
        a.post("/posts", {"content": "x", "media": [a.upload() for _ in range(5)]}, code=422)

    def test_feed_paging(self):
        a = User(self)
        ids = [core.new_id() for _ in range(25)]
        for i in ids:
            db.insert("posts", id=i, author_id=a.id, content="x")
        first = a.get("/feed")
        self.assertEqual((len(first["posts"]), first["more"]), (20, True))
        rest = a.get(f"/feed?before={first['posts'][-1]['id']}")
        self.assertEqual([p["id"] for p in first["posts"] + rest["posts"]], ids[::-1])
        self.assertFalse(rest["more"])

    def test_stories(self):
        a, b, c = User(self), User(self), User(self)
        self.befriend(a, b)
        with a.ws() as wa, b.ws() as wb, c.ws() as wc:
            s = a.post("/stories", {"text": "günaydın", "bg": "gun-batimi"})
            got = wb.wait("story")
            self.assertEqual((got["id"], got["seen"], "views" in got), (s["id"], False, False))
            self.assertNotIn("story", [t for t, _ in wc.drain()])
            b.put(f"/stories/{s['id']}/view")
            b.put(f"/stories/{s['id']}/view", {"reaction": "🔥"})
            self.assertEqual(wa.wait("notification")["data"]["reaction"], "🔥")
        c.put(f"/stories/{s['id']}/view", code=404)
        b.delete(f"/stories/{s['id']}", code=403)
        self.assertEqual(c.get("/stories"), [])
        self.assertTrue(b.get("/stories")[0]["seen"])
        self.assertEqual([(v["user"]["id"], v["reaction"]) for v in a.get("/stories")[0]["views"]], [(b.id, "🔥")])
        a.post("/stories", {"bg": "gece"}, code=422)
        a.post("/stories", {"text": "x", "bg": "url(http://x)"}, code=422)
        db.run("UPDATE stories SET expires_at=1 WHERE id=?", s["id"])
        b.put(f"/stories/{s['id']}/view", code=404)
        self.assertEqual(b.get("/stories"), [])
        self.assertEqual(db.val("SELECT count(*) FROM stories WHERE id=?", s["id"]), 0)

    def test_birthdays(self):
        a, b, c = User(self), User(self), User(self)
        self.befriend(a, b)
        today = datetime.now(social.TURKEY).strftime("%m-%d")
        b.patch("/me", {"birthday": today})
        c.patch("/me", {"birthday": today})
        self.assertEqual([x["user"]["id"] for x in a.get("/birthdays") if x["days"] <= 1 or x["days"] > 360], [b.id])
        self.assertEqual(social.days_until("01-01", date(2026, 12, 31)), 1)
        self.assertEqual(social.days_until("02-29", date(2027, 2, 27)), 1)
        self.assertEqual(social.days_until("02-29", date(2028, 2, 28)), 1)

    def test_delete_account(self):
        a, b = User(self), User(self)
        self.befriend(a, b)
        dm = a.post("/dms", {"user_ids": [b.id]})["id"]
        a.post(f"/channels/{dm}/messages", {"content": "hatıra"})
        sid = a.post("/servers", {"name": "Benim"})["id"]
        a.post("/posts", {"content": "x"})
        a.delete("/me", {"password": "yanlış"}, code=403)
        a.delete("/me", {"password": "parola123"}, code=409)
        a.delete(f"/servers/{sid}")
        with b.ws() as wb:
            a.delete("/me", {"password": "parola123"})
            self.assertEqual((wb.wait("relation")["kind"]), None)
        a.get("/auth/me", code=401)
        self.assertEqual(b.get("/feed")["posts"], [])
        b.get(f"/users/{a.id}", code=404)
        msgs = b.get(f"/channels/{dm}/messages")["messages"]
        self.assertEqual((msgs[0]["content"], msgs[0]["author"]["id"]), ("hatıra", 0))
        with b.ws() as wb:
            self.assertEqual([(d["kind"], d["name"], len(d["members"])) for d in wb.ready["dms"]], [("group", a.me["name"], 1)])


if __name__ == "__main__":
    unittest.main()
