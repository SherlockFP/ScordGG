import unittest

from tests.helpers import ApiTest, User

from scord import core, db


def befriend(a, b):
    for x, y in ((a, b), (b, a)):
        db.run("INSERT OR REPLACE INTO relations VALUES(?,?,'friend',0)", x.id, y.id)


def block(a, b):
    db.run("INSERT OR REPLACE INTO relations VALUES(?,?,'blocked',0)", a.id, b.id)


class Dms(ApiTest):
    def setUp(self):
        super().setUp()
        self.a, self.b, self.c = User(self, "Ayse"), User(self, "Berk"), User(self, "Can")

    def test_direct(self):
        with self.b.ws() as b, self.a.ws() as a:
            ch = self.a.post("/dms", {"user_ids": [self.b.id]})
            self.assertEqual(a.wait("channel_create")["id"], ch["id"])
            self.assertEqual({m["id"] for m in ch["members"]}, {self.a.id, self.b.id})
            self.assertNotIn("channel_create", [t for t, _ in b.drain()])
            m = self.a.post(f"/channels/{ch['id']}/messages", {"content": "selam"})
            events = [t for t, _ in b.drain() if t in ("channel_create", "message", "mention", "notification")]
            self.assertEqual(events, ["channel_create", "message", "mention"])
            self.assertEqual(self.b.post("/dms", {"user_ids": [self.a.id]})["id"], ch["id"])
            self.b.delete(f"/dms/{ch['id']}")
            self.assertEqual(b.wait("channel_delete"), {"id": ch["id"], "server_id": None})
            self.a.post(f"/channels/{ch['id']}/messages", {"content": "orada mısın"})
            again = b.wait("channel_create")
            self.assertEqual((again["id"], again["mentions"]), (ch["id"], 2))
            self.assertEqual(b.wait("mention")["mentions"], 2)
        self.c.get(f"/channels/{ch['id']}/messages", 404)
        self.b.delete(f"/messages/{m['id']}", code=403)
        self.assertEqual(self.c.get("/search?q=selam")["messages"], [])
        self.assertEqual(len(self.b.get("/search?q=selam")["messages"]), 1)
        self.b.put(f"/messages/{m['id']}/pin")

    def test_read_receipts(self):
        ch = self.a.post("/dms", {"user_ids": [self.b.id]})["id"]
        m = self.a.post(f"/channels/{ch}/messages", {"content": "gördün mü"})["id"]
        with self.a.ws() as a:
            self.b.post(f"/channels/{ch}/read", {"message_id": m})
            self.assertEqual(a.wait("dm_read"), {"channel_id": ch, "user_id": self.b.id, "last_read_id": m})
            self.b.patch("/me", {"settings": {"receipts": False}})
            m = self.a.post(f"/channels/{ch}/messages", {"content": "peki şimdi"})["id"]
            self.b.post(f"/channels/{ch}/read", {"message_id": m})
            self.assertNotIn("dm_read", [t for t, d in a.drain() if t == "dm_read" and d["user_id"] == self.b.id])
        with self.a.ws() as a:
            self.assertNotIn(str(self.b.id), a.ready["dms"][0]["seen"])

    def test_badges_follow_reality(self):
        """Silinen mesaj, kendi sistem mesajım ve arkadaşlık isteği rozeti şişirmez."""
        ch = self.a.post("/dms", {"user_ids": [self.b.id]})["id"]
        ids = [self.a.post(f"/channels/{ch}/messages", {"content": x})["id"] for x in "12"]
        with self.b.ws() as b:
            self.a.delete(f"/messages/{ids[1]}")
            self.assertEqual(b.wait("message_delete")["last_message_id"], ids[0])
            self.assertEqual(b.wait("mention"), {"channel_id": ch, "mentions": 1})
            self.a.post("/friends", {"user_id": self.b.id})
            b.wait("notification")
            self.b.post("/notifications/seen")
            b.wait("seen")
        self.a.delete(f"/friends/{self.b.id}")
        self.assertEqual(self.b.get("/notifications")["items"], [])
        befriend(self.a, self.b), befriend(self.a, self.c)
        g = self.a.post("/dms", {"user_ids": [self.b.id, self.c.id]})["id"]
        self.a.patch(f"/dms/{g}", {"name": "\u202eEkip"})
        with self.a.ws() as a:
            mine = next(c for c in a.ready["dms"] if c["id"] == g)
            self.assertEqual((mine["name"], mine["last_read_id"]), ("Ekip", mine["last_message_id"]))
        self.c.post("/friends", {"user_id": self.b.id})
        with self.b.ws() as b:
            self.assertEqual(b.ready["unseen"], 0)

    def test_policy_and_blocks(self):
        db.update("users", self.b.id, dm_policy="friends")
        self.a.post("/dms", {"user_ids": [self.b.id]}, 403)
        self.a.post("/dms", {"user_ids": [self.a.id]}, 422)
        self.a.post("/dms", {"user_ids": [999]}, 404)
        befriend(self.a, self.b)
        ch = self.a.post("/dms", {"user_ids": [self.b.id]})["id"]
        m = self.a.post(f"/channels/{ch}/messages", {"content": "x"})
        block(self.b, self.a)
        self.a.post(f"/channels/{ch}/messages", {"content": "x"}, 403)
        self.a.patch(f"/messages/{m['id']}", {"content": "y"}, 403)
        self.b.put(f"/messages/{m['id']}/reactions/%F0%9F%91%8D", code=403)
        self.a.post("/dms", {"user_ids": [self.b.id]}, 403)

    def test_group(self):
        a, b, c = self.a, self.b, self.c
        a.post("/dms", {"user_ids": [b.id, c.id]}, 403)
        befriend(a, b), befriend(a, c)
        d = User(self, "Deniz")
        with b.ws() as wb:
            g = a.post("/dms", {"user_ids": [b.id, c.id]})
            self.assertEqual((g["kind"], g["owner_id"], len(g["members"])), ("group", a.id, 3))
            self.assertEqual(wb.wait("channel_create")["id"], g["id"])
            url = f"/dms/{g['id']}"
            d.patch(url, {"name": "x"}, 404)
            d.delete(url, code=404)
            b.patch(url, {"name": "Ekip"})
            self.assertEqual(wb.wait("channel_update")["name"], "Ekip")
            self.assertEqual(wb.wait("message")["message"]["meta"]["event"], "rename")
            b.post(url + "/members", {"user_ids": [d.id]}, 403)
            befriend(b, d)
            with d.ws() as wd:
                b.post(url + "/members", {"user_ids": [d.id]})
                self.assertEqual(wd.wait("channel_create")["id"], g["id"])
            self.assertEqual(wb.wait("message")["message"]["meta"], {"event": "join", "user_ids": [d.id]})
            m = b.post(f"/channels/{g['id']}/messages", {"content": "selam"})
            c.delete(f"/messages/{m['id']}", code=403)
            a.delete(f"/messages/{m['id']}")
            a.delete(url)
            a.get(f"/channels/{g['id']}/messages", 404)
            self.assertEqual(wb.wait("message_delete")["id"], m["id"])
            self.assertIn(wb.wait("channel_update")["owner_id"], (b.id, c.id, d.id))
            self.assertEqual(wb.wait("message")["message"]["meta"]["event"], "leave")
        for u in (b, c, d):
            u.delete(url)
        self.assertIsNone(db.one("SELECT 1 FROM channels WHERE id=?", g["id"]))

    def test_group_limit(self):
        many = [User(self) for _ in range(10)]
        core._hits.clear()
        for u in many:
            befriend(self.a, u)
        self.a.post("/dms", {"user_ids": [u.id for u in many]}, 422)
        g = self.a.post("/dms", {"user_ids": [u.id for u in many[:9]]})
        self.a.post(f"/dms/{g['id']}/members", {"user_ids": [many[9].id]}, 422)
        self.a.post(f"/dms/{g['id']}/members", {"user_ids": [many[0].id]}, 409)


if __name__ == "__main__":
    unittest.main()
