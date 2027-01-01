import json
import os
import unittest
from unittest import mock
from urllib.parse import quote

from tests.helpers import ApiTest, User

from scord import core, db, media, messages, views


def names(events):
    return [t for t, _ in events]


class Base(ApiTest):
    def setUp(self):
        super().setUp()
        self.owner, self.ali, self.dis = User(self, "Sahip"), User(self, "Ali"), User(self, "Dis")
        self.server = self.owner.post("/servers", {"name": "Deneme", "template": "bos"})
        self.sid = self.server["id"]
        self.ali.post(f"/invites/{self.server['invite']}")
        self.ch = self.owner.post(f"/servers/{self.sid}/channels", {"name": "sohbet", "kind": "text"})["id"]

    def send(self, user, content="merhaba", ch=None, code=200, **more):
        core._hits.clear()
        return user.post(f"/channels/{ch or self.ch}/messages", {"content": content, **more}, code)

    def history(self, user, ch=None, **params):
        return user.get(f"/channels/{ch or self.ch}/messages?" + "&".join(f"{k}={v}" for k, v in params.items()))

    def patch_role(self, bits):
        db.run("UPDATE roles SET perms=perms|? WHERE server_id=? AND is_default=1", bits, self.sid)


class Messages(Base):
    def test_send_events_and_isolation(self):
        with self.ali.ws() as a, self.dis.ws() as d:
            m = self.send(self.owner, "selam", nonce="n1")
            got = a.wait("message")
            self.assertEqual((got["message"]["id"], got["nonce"], got["server_id"]), (m["id"], "n1", self.sid))
            self.assertNotIn("message", names(d.drain()))
        db.connect(db.con.execute("PRAGMA database_list").fetchone()[2])  # yeniden başlatma
        self.assertEqual(self.send(self.owner, "selam", nonce="n1")["id"], m["id"])
        for call in (lambda: self.send(self.dis, code=404), lambda: self.dis.get(f"/channels/{self.ch}/messages", 404),
                     lambda: self.dis.patch(f"/messages/{m['id']}", {"content": "x"}, 404), lambda: self.dis.delete(f"/messages/{m['id']}", code=404),
                     lambda: self.dis.put(f"/messages/{m['id']}/reactions/{quote('👍')}", code=404), lambda: self.dis.get(f"/messages/{m['id']}/edits", 404),
                     lambda: self.dis.get(f"/channels/{self.ch}/pins", 404), lambda: self.dis.post(f"/channels/{self.ch}/read", {"message_id": 1}, 404),
                     lambda: self.dis.get(f"/search?q=selam&channel_id={self.ch}", 404), lambda: self.dis.get(f"/search?q=selam&server_id={self.sid}", 404),
                     lambda: self.dis.post(f"/servers/{self.sid}/read", code=404), lambda: self.ali.get(f"/channels/{2**70}/messages", 404)):
            call()
        self.assertEqual(self.dis.get("/search?q=selam")["messages"], [])

    def test_validation(self):
        self.send(self.ali, "   ", code=422)
        self.send(self.ali, "a" * 4001, code=422)
        self.send(self.ali, "x", reply_to=5, code=404)
        self.send(self.ali, "x", thread_id=5, code=404)
        self.send(self.ali, "x", attachments=[{"url": self.owner.upload()}], code=422)
        url = self.ali.upload()
        self.send(self.ali, "x", attachments=[{"url": url}] * 11, code=422)
        self.send(self.ali, "x", attachments=[{"url": url, "w": 0}], code=422)
        a = self.send(self.ali, "", attachments=[{"url": url, "w": 10, "h": 20}])["attachments"][0]
        self.assertEqual((a["url"], a["type"], a["w"], a["h"]), (url, "image/png", 10, 20))
        voice = {"duration": 1.5, "wave": [0, 50, 100]}
        self.send(self.ali, "", voice=voice, attachments=[{"url": url}], code=422)
        self.send(self.ali, "", voice=voice, code=422)
        m = self.send(self.ali, "", voice=voice, attachments=[{"url": self.ali.upload("audio/webm")}])
        self.assertEqual((m["kind"], m["meta"]), ("voice", voice))

    def test_private_channel(self):
        role = self.owner.post(f"/servers/{self.sid}/roles", {"name": "Özel", "color": "", "perms": 0, "hoist": False})["id"]
        self.owner.patch(f"/channels/{self.ch}", {"view_roles": [role]})
        with self.ali.ws() as a:
            self.send(self.owner, f"gizli bilgi <@{self.ali.id}>")
            self.assertFalse({"message", "mention", "notification"} & set(names(a.drain())))
        self.ali.get(f"/channels/{self.ch}/messages", 404)
        self.assertEqual(self.ali.get("/search?q=gizli")["messages"], [])
        ch = db.one("SELECT * FROM channels WHERE id=?", self.ch)
        self.assertEqual(messages.viewers(ch), {self.owner.id})
        self.owner.patch(f"/servers/{self.sid}/members/{self.ali.id}", {"roles": [role]})
        self.assertEqual(messages.viewers(ch), {self.owner.id, self.ali.id})
        self.assertEqual(len(self.ali.get("/search?q=gizli")["messages"]), 1)

    def test_history_pages(self):
        ids = [self.send(self.owner, f"m{i}")["id"] for i in range(9)]
        thread = [self.send(self.ali, f"t{i}", thread_id=ids[0])["id"] for i in range(3)]
        got = lambda **p: (lambda r: ([m["id"] for m in r["messages"]], r["more_before"], r["more_after"]))(self.history(self.ali, **p))
        self.assertEqual(got(limit=4), (ids[5:], True, False))
        self.assertEqual(got(limit=4, before=ids[5]), (ids[1:5], True, True))
        self.assertEqual(got(limit=4, before=ids[1]), (ids[:1], False, True))
        self.assertEqual(got(limit=4, after=ids[3]), (ids[4:8], True, True))
        self.assertEqual(got(limit=4, after=ids[8]), ([], True, False))
        self.assertEqual(got(limit=4, around=ids[4]), (ids[2:6], True, True))
        self.assertEqual(got(limit=50, around=ids[4]), (ids, False, False))
        self.assertEqual(got(thread=ids[0]), (thread, False, False))
        root = self.history(self.ali)["messages"][0]
        self.assertEqual(root["thread"], {"count": 3, "last_id": thread[-1]})
        self.assertEqual(db.val("SELECT last_message_id FROM channels WHERE id=?", self.ch), ids[-1])
        self.send(self.ali, "iç içe", thread_id=thread[0], code=404)
        other = self.owner.post(f"/servers/{self.sid}/channels", {"name": "baska", "kind": "text"})["id"]
        self.assertEqual(self.history(self.ali, other, thread=ids[0])["messages"], [])
        with self.ali.ws() as a:
            self.owner.delete(f"/messages/{ids[0]}")
            self.assertEqual(a.wait("message_delete"), {"id": ids[0], "channel_id": self.ch, "thread_id": None, "last_message_id": ids[-1]})
        self.assertEqual(db.val("SELECT count(*) FROM messages WHERE thread_id=?", ids[0]), 0)

    def test_edit_delete_permissions(self):
        m = self.send(self.ali, "ilk")
        self.owner.patch(f"/messages/{m['id']}", {"content": "x"}, 403)
        with self.owner.ws() as o:
            self.ali.patch(f"/messages/{m['id']}", {"content": "ikinci"})
            self.assertEqual(o.wait("message_update")["content"], "ikinci")
        self.assertEqual(self.owner.get(f"/messages/{m['id']}/edits"), [{"content": "ilk", "at": m["created_at"]}])
        self.assertEqual(len(self.ali.get("/search?q=ikinci")["messages"]), 1)
        self.assertEqual(self.ali.get("/search?q=ilk")["messages"], [])
        mine = self.send(self.owner)
        self.ali.delete(f"/messages/{mine['id']}", code=403)
        self.owner.delete(f"/messages/{m['id']}")
        self.owner.delete(f"/messages/{mine['id']}")
        self.assertNotIn(mine["id"], [x["id"] for x in self.history(self.ali)["messages"]])
        db.run("UPDATE members SET timeout_until=? WHERE user_id=?", core.now() + 60_000, self.ali.id)
        self.send(self.ali, code=403)

    def test_mentions_replies_and_read(self):
        with self.ali.ws() as a:
            m = self.send(self.owner, f"bak <@{self.ali.id}>")
            self.assertEqual(a.wait("mention"), {"channel_id": self.ch, "mentions": 1})
            n = a.wait("notification")
            self.assertEqual((n["kind"], n["data"]["message_id"], n["data"]["channel_id"]), ("mention", m["id"], self.ch))
            self.send(self.owner, f"kod `<@{self.ali.id}>` içinde sayılmaz")
            self.assertNotIn("mention", names(a.drain()))
            own = self.send(self.ali, "benim")
            self.assertEqual(a.wait("read"), {"channel_id": self.ch, "last_read_id": own["id"], "mentions": 0})
            last = self.send(self.owner, "cevap", reply_to=own["id"])
            self.assertEqual(last["reply_to"]["content"], "benim")
            self.assertEqual(a.wait("notification")["kind"], "reply")
            self.assertEqual(self.ali.post(f"/channels/{self.ch}/read", {"message_id": last["id"]}), {"last_read_id": last["id"], "mentions": 0})
            self.assertEqual(self.ali.post(f"/channels/{self.ch}/read", {"message_id": 1})["last_read_id"], last["id"])
            self.send(self.owner, f"<@{self.ali.id}>")
            self.ali.post(f"/servers/{self.sid}/read")
            self.assertEqual(db.val("SELECT mentions FROM reads WHERE user_id=? AND channel_id=?", self.ali.id, self.ch), 0)
            self.assertEqual(self.ali.get("/search?q=benim")["messages"][0]["id"], own["id"])

    def test_first_mention_keeps_history_read(self):
        """Hiç açılmamış kanalda ilk bahsetme, katılmadan önceki mesajları okunmamış yapmaz."""
        self.send(self.owner, f"<@{self.ali.id}>")
        joined = db.val("SELECT joined_at FROM members WHERE server_id=? AND user_id=?", self.sid, self.ali.id)
        self.assertEqual(db.val("SELECT last_id FROM reads WHERE user_id=? AND channel_id=?", self.ali.id, self.ch), core.id_at(joined))

    def test_everyone_roles_blocks(self):
        def pings(sender, content):
            before = db.val("SELECT coalesce(sum(mentions),0) FROM reads WHERE channel_id=? AND user_id<>?", self.ch, sender.id)
            self.send(sender, content)
            return db.val("SELECT coalesce(sum(mentions),0) FROM reads WHERE channel_id=? AND user_id<>?", self.ch, sender.id) - before
        self.assertEqual(pings(self.ali, "@everyone"), 0)
        self.assertEqual(pings(self.owner, "@everyone"), 1)
        self.assertEqual(pings(self.owner, "@here"), 0)
        with self.ali.ws():
            self.assertEqual(pings(self.owner, "@here"), 1)
        self.assertEqual(pings(self.owner, "a@everyone.com"), 0)
        role = self.owner.post(f"/servers/{self.sid}/roles", {"name": "Ekip", "color": "", "perms": 0, "hoist": False})["id"]
        self.owner.patch(f"/servers/{self.sid}/members/{self.ali.id}", {"roles": [role]})
        self.assertEqual(pings(self.owner, f"<@&{role}>"), 1)
        self.assertEqual(pings(self.owner, f"<@{self.owner.id}> <@{self.dis.id}>"), 0)
        db.insert("relations", user_id=self.ali.id, target_id=self.owner.id, kind="blocked", created_at=0)
        self.assertEqual(pings(self.owner, f"<@{self.ali.id}>"), 0)

    def test_slowmode_and_rate_limit(self):
        self.owner.patch(f"/channels/{self.ch}", {"slowmode": 30})
        self.send(self.ali)
        self.send(self.ali, code=429)
        self.send(self.owner), self.send(self.owner)
        core._hits.clear()
        for _ in range(10):
            self.owner.post(f"/channels/{self.ch}/messages", {"content": "x"})
        self.owner.post(f"/channels/{self.ch}/messages", {"content": "x"}, 429)

    def test_reactions(self):
        m = self.send(self.owner)
        path = lambda e: f"/messages/{m['id']}/reactions/{quote(e, safe='')}"
        with self.owner.ws() as o:
            self.ali.put(path("👍"))
            self.assertEqual(o.wait("reaction"), {"message_id": m["id"], "channel_id": self.ch, "reactions": [{"emoji": "👍", "users": [self.ali.id]}]})
        self.ali.put(path("👍"))
        for bad in ("abc", "👍 ", "1", ":yok:12:", "👍" * 17, "<b>"):
            self.ali.put(path(bad), code=422)
        for good in ("❤️", "1️⃣", "👨🏻‍👩🏻‍👧🏻‍👦🏻", "🇹🇷"):
            self.ali.put(path(good))
        db.insert("emojis", id=77, server_id=self.sid, name="kedi", url="/uploads/x.png")
        self.ali.put(path(":kedi:77:"))
        self.ali.put(path(":kopek:77:"), code=422)
        for i in range(14):
            core._hits.clear()
            self.ali.put(path(chr(0x1F600 + i)))
        self.ali.put(path("🚀"), code=409)
        self.owner.put(path("👍"))
        self.assertIn({"emoji": "👍", "users": [self.owner.id]}, self.ali.delete(path("👍"))["reactions"])
        db.run("UPDATE members SET timeout_until=? WHERE user_id=?", core.now() + 60_000, self.ali.id)
        self.ali.put(path("👍"), code=403)

    def test_pins(self):
        m = self.send(self.ali)
        self.ali.put(f"/messages/{m['id']}/pin", code=403)
        with self.ali.ws() as a:
            self.assertTrue(self.owner.put(f"/messages/{m['id']}/pin")["pinned"])
            self.assertTrue(a.wait("message_update")["pinned"])
            note = a.wait("message")["message"]
            self.assertEqual((note["kind"], note["meta"]), ("system", {"event": "pin", "message_id": m["id"]}))
        self.owner.put(f"/messages/{note['id']}/pin", code=422)
        self.assertEqual([x["id"] for x in self.ali.get(f"/channels/{self.ch}/pins")], [m["id"]])
        self.owner.delete(f"/messages/{m['id']}/pin")
        self.assertEqual(self.ali.get(f"/channels/{self.ch}/pins"), [])

    def test_search(self):
        a = self.send(self.owner, "Çok güzel bir kahvaltı")
        b = self.send(self.ali, "bak https://ornek.com güzelmiş")
        c = self.send(self.ali, "resim", attachments=[{"url": self.ali.upload()}])
        d = self.send(self.ali, "belge", attachments=[{"url": self.ali.upload("application/octet-stream", "belge.bin")}])
        ids = lambda q: [m["id"] for m in self.ali.get(f"/search?server_id={self.sid}&" + q)["messages"]]
        self.assertEqual(ids("q=" + quote("güz")), [b["id"], a["id"]])
        self.assertEqual(ids("q=" + quote("cok guzel")), [a["id"]])
        self.assertEqual(ids(f"q={quote('güz')}&before={b['id']}"), [a["id"]])
        self.assertEqual(ids(f"q={quote('güz')}&from={self.ali.id}"), [b["id"]])
        self.assertEqual((ids("has=link"), ids("has=image"), ids("has=file"), ids("has=voice")), ([b["id"]], [c["id"]], [d["id"]], []))
        for odd in ('"', "a\" OR \"b", "NEAR(", "*", "-x", "content:güzel", "_", "AND", "((", "\0"):
            self.ali.get(f"/search?q={quote(odd)}")
        self.ali.get("/search?has=zip", 422)
        for i in range(27):
            self.send(self.owner, f"tekrar {i}")
        page = self.ali.get("/search?q=tekrar")
        self.assertEqual((len(page["messages"]), page["more"]), (25, True))
        self.assertEqual(len(self.ali.get(f"/search?q=tekrar&before={page['messages'][-1]['id']}")["messages"]), 2)

    def test_polls(self):
        new = {"question": "Ne yiyelim?", "options": ["Pizza", "Döner"], "multi": False}
        for bad in ({"options": ["a"]}, {"options": ["a"] * 2}, {"options": [str(i) for i in range(11)]}, {"question": " "}, {"hours": -1}):
            self.ali.post(f"/channels/{self.ch}/polls", new | bad, 422)
        p = self.ali.post(f"/channels/{self.ch}/polls", new | {"hours": 1})
        self.assertEqual((p["meta"]["votes"], p["meta"]["closed"]), ([[], []], False))
        vote = f"/messages/{p['id']}/vote"
        with self.ali.ws() as a:
            self.owner.put(vote, {"options": [1]})
            self.assertEqual(a.wait("message_update")["meta"]["votes"], [[], [self.owner.id]])
        self.assertEqual(self.owner.put(vote, {"options": [0]})["meta"]["votes"], [[self.owner.id], []])
        self.owner.put(vote, {"options": [0, 1]}, 422)
        self.owner.put(vote, {"options": [2]}, 422)
        self.dis.put(vote, {"options": [0]}, 404)
        self.assertEqual(self.owner.put(vote, {"options": []})["meta"]["votes"], [[], []])
        with mock.patch.object(messages, "now", lambda: core.now() + 7200_000), mock.patch.object(views, "now", lambda: core.now() + 7200_000):
            self.owner.put(vote, {"options": [0]}, 409)
            self.assertTrue(self.history(self.ali)["messages"][-1]["meta"]["closed"])
        q = self.owner.post(f"/channels/{self.ch}/polls", new | {"multi": True})
        self.ali.put(f"/messages/{q['id']}/vote", {"options": [0, 1]})
        self.ali.post(f"/messages/{q['id']}/close-poll", code=403)
        self.assertTrue(self.owner.post(f"/messages/{p['id']}/close-poll")["meta"]["closed"])
        self.ali.put(vote, {"options": [0]}, 409)

    def test_roll(self):
        m = self.ali.post(f"/channels/{self.ch}/roll", {"type": "dice", "sides": 20})
        self.assertTrue(m["kind"] == "roll" and 1 <= m["meta"]["result"] <= 20)
        self.assertIn(self.ali.post(f"/channels/{self.ch}/roll", {"type": "coin"})["meta"]["result"], ("yazi", "tura"))
        self.ali.post(f"/channels/{self.ch}/roll", {"type": "dice", "sides": 1}, 422)

    def test_typing(self):
        with self.ali.ws() as a, self.owner.ws() as o, self.dis.ws() as d:
            a.send("typing", {"channel_id": self.ch})
            self.assertEqual(o.wait("typing")["user"]["id"], self.ali.id)
            self.assertNotIn("typing", names(a.drain()))
            d.send("typing", {"channel_id": self.ch})
            self.assertEqual(d.wait("error")["for"], "typing")


class Media(ApiTest):
    PNG = b"\x89PNG\r\n\x1a\n" + bytes(3000)

    def put(self, user, body, type="image/png", name="a.png"):
        return user.http.post("/api/uploads", content=body, headers={"Content-Type": type, "X-Filename": quote(name)})

    def test_upload_and_serve(self):
        u = User(self)
        r = self.put(u, self.PNG, name="../../Tatil fotoğrafı.png").json()
        self.assertEqual((r["name"], r["type"], r["size"]), ("Tatil fotoğrafı.png", "image/png", len(self.PNG)))
        g = u.http.get(r["url"])
        self.assertEqual(g.content, self.PNG)
        self.assertTrue(g.headers["content-disposition"].startswith("inline"))
        self.assertEqual((g.headers["content-security-policy"], g.headers["x-content-type-options"]), ("default-src 'none'; sandbox", "nosniff"))
        self.assertIn("immutable", g.headers["cache-control"])
        part = u.http.get(r["url"], headers={"Range": "bytes=0-7"})
        self.assertEqual((part.status_code, part.content), (206, self.PNG[:8]))
        os.utime(db.UPLOAD_DIR / r["url"].split("/")[-1], (1, 1))  # sunucu yeniden başladı, dosya yedekten geldi: yarım kalan indirme sürer
        rest = u.http.get(r["url"], headers={"Range": "bytes=8-", "If-Range": part.headers["etag"]})
        self.assertEqual((rest.status_code, rest.content, rest.headers["last-modified"]), (206, self.PNG[8:], part.headers["last-modified"]))
        html = self.put(u, b"<script>alert(1)</script>", "image/png", "kotu.svg").json()
        self.assertEqual((html["type"], html["url"][-4:]), ("application/octet-stream", ".bin"))
        self.assertTrue(u.http.get(html["url"]).headers["content-disposition"].startswith("attachment"))
        for path in ("/uploads/..%2fscord.db", "/uploads/yok.png", "/uploads/%2e%2e/scord.db"):
            self.assertEqual(u.http.get(path).status_code, 404)

    def test_limits(self):
        u = User(self)
        self.assertEqual(self.put(u, b"").status_code, 422)
        with mock.patch.object(media, "MAX_UPLOAD", 1000):
            self.assertEqual(self.put(u, self.PNG).status_code, 413)
            self.assertEqual(u.http.post("/api/uploads", content=iter([bytes(600)] * 3)).status_code, 413)
        self.assertEqual([f for f in os.listdir(media.db.UPLOAD_DIR) if f.endswith(".part")], [])
        u.http.cookies.clear()
        self.assertEqual(self.put(u, self.PNG).status_code, 401)

    def test_sniff(self):
        webm = b"\x1aE\xdf\xa3" + bytes(20) + b"webm"
        for head, claimed, kind in ((webm, "audio/webm;codecs=opus", "audio/webm"), (webm, "video/webm", "video/webm"), (webm, "text/html", "video/webm"),
                                    (b"\0\0\0\x20ftypisom", "", "video/mp4"), (b"\0\0\0\x20ftypiso5", "audio/mp4", "audio/mp4"), (b"\0\0\0\x20ftypheic", "", media.UNKNOWN),
                                    (b"RIFF\0\0\0\0WEBP", "", "image/webp"), (b"\xff\xfehtml", "image/png", media.UNKNOWN), (b"%PDF-1.7", "", media.UNKNOWN)):
            self.assertEqual(media.sniff(head, claimed), kind)


if __name__ == "__main__":
    unittest.main()
