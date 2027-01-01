"""Eklentilerin sunucu tarafı ve "arkadaşların nerede"."""
from tests.helpers import ApiTest, User



class Eklentiler(ApiTest):
    def friends(self, a, b):
        a.post("/friends", {"username": b.username})
        b.put(f"/friends/{a.id}")

    def server(self, owner, *members, name="Ev"):
        s = owner.post("/servers", {"name": name})
        for m in members:
            m.post(f"/invites/{s['invite']}")
        return s

    def kinds(self, u):
        return [(n["kind"], n["actor"]["id"] if n["actor"] else None) for n in u.get("/notifications")["items"]]

    # ── Nerede ──
    def places(self, sock):
        return [d["place"] for t, d in sock.drain() if t == "place"]

    def test_whereabouts(self):
        a, b, c, d = (User(self, n) for n in ("ada", "bora", "cem", "deniz"))
        s = self.server(a, b, c)
        for x in (b, d):
            self.friends(a, x)
        here = {"voice": False, "server_id": s["id"], "channel_id": None}
        with a.ws() as wa, b.ws() as wb, c.ws() as wc, d.ws() as wd:
            wa.send("where", {"server_id": s["id"]})
            self.assertEqual(wb.wait("place"), {"user_id": a.id, "place": here})
            self.assertEqual(self.places(wc), [])  # üye ama arkadaş değil
            self.assertEqual(self.places(wd), [])  # arkadaş ama üye değil
            a.patch("/me", {"settings": {"whereabouts": "everyone"}})
            self.assertEqual(wc.wait("place")["place"], here)
            self.assertEqual(self.places(wd), [])
            a.patch("/me", {"settings": {"whereabouts": "nobody"}})
            self.assertIsNone(wb.wait("place")["place"])
            self.assertIsNone(wc.wait("place")["place"])
            a.patch("/me", {"settings": {"whereabouts": "friends"}})
            self.assertEqual(wb.wait("place")["place"], here)
            a.patch("/me", {"status": "invisible"})
            self.assertIsNone(wb.wait("place")["place"])
            a.patch("/me", {"status": "online"})
            self.assertEqual(wb.wait("place")["place"], here)
            a.put(f"/blocks/{b.id}")
            self.assertIsNone(wb.wait("place")["place"])
            d.post(f"/invites/{s['invite']}")  # sonradan giren hemen görür
            self.assertEqual(wd.wait("places"), {str(a.id): here})
            a.delete(f"/servers/{s['id']}/members/{d.id}")
            self.assertEqual(wd.wait("places"), {})
            d.post(f"/invites/{s['invite']}")
            with d.ws() as again:
                self.assertEqual(again.ready["places"], {str(a.id): here})
            wa.send("where", {"server_id": "x"})
            self.assertEqual(wa.wait("error")["for"], "where")

    def test_outsider_server_is_ignored(self):
        a, b = User(self), User(self)
        self.friends(a, b)
        s = self.server(b)
        with a.ws() as wa, b.ws() as wb:
            wa.send("where", {"server_id": s["id"]})  # üye olmadığı sunucu
            wa.send("ping", {})
            wa.wait("pong")
            self.assertEqual(self.places(wb), [])

    def test_reading_needs_both(self):
        a, b = User(self), User(self)
        dm = a.post("/dms", {"user_ids": [b.id]})["id"]
        a.patch("/me", {"settings": {"eklenti": {"bakiyor": True}}})
        with a.ws() as wa, b.ws() as wb:
            wa.send("where", {"dm": dm})
            wa.send("ping", {})
            wa.wait("pong")
            self.assertNotIn("reading", [t for t, _ in wb.drain()])
            b.patch("/me", {"settings": {"eklenti": {"bakiyor": True}}})
            wb.send("where", {"dm": dm})
            self.assertEqual(wb.wait("reading"), {"channel_id": dm, "on": True})
            self.assertEqual(wa.wait("reading"), {"channel_id": dm, "on": True})
            wa.send("where", {"dm": None})
            self.assertEqual(wb.wait("reading"), {"channel_id": dm, "on": False})

    # ── İlişki haberleri ──
    def test_relation_news_never_tells_block_apart(self):
        a, b, c = User(self), User(self), User(self)
        self.friends(a, b)
        self.friends(a, c)
        a.delete("/notifications")
        b.delete(f"/friends/{a.id}")
        c.put(f"/blocks/{a.id}")
        self.assertEqual(self.kinds(a), [("unfriend", c.id), ("unfriend", b.id)])
        self.assertEqual([n["data"] for n in a.get("/notifications")["items"]], [{}, {}])
        self.assertEqual([k for k, _ in self.kinds(b)].count("unfriend"), 0)  # kendi yaptığı haber olmaz

    def test_relation_news_off_and_requests(self):
        a, b = User(self), User(self)
        a.patch("/me", {"settings": {"eklenti": {"iliskiHaber": False}}})
        self.friends(a, b)
        b.delete(f"/friends/{a.id}")
        self.assertNotIn("unfriend", [k for k, _ in self.kinds(a)])
        b.post("/friends", {"username": a.username})
        a.delete(f"/friends/{b.id}")  # reddedilen istek arkadaşlık bitişi değildir
        self.assertNotIn("unfriend", [k for k, _ in self.kinds(b)])

    def test_server_news(self):
        a, b, c = User(self), User(self), User(self)
        s, t = self.server(a, b, name="Bir"), self.server(a, c, name="İki")
        a.delete(f"/servers/{s['id']}/members/{b.id}")
        a.delete(f"/servers/{t['id']}")
        self.assertEqual(b.get("/notifications")["items"][0]["data"], {"server": "Bir", "reason": "kicked"})
        self.assertEqual(c.get("/notifications")["items"][0]["data"], {"server": "İki", "reason": "deleted"})
        u = self.server(a, b)
        b.delete("/notifications")
        b.post(f"/servers/{u['id']}/leave")
        self.assertEqual(self.kinds(b), [])

    # ── Kilitli kanallar ──
    def test_locked_channels(self):
        a, b = User(self), User(self)
        s = self.server(a, b)
        role = a.post(f"/servers/{s['id']}/roles", {"name": "Ekip", "color": "#aabbcc", "perms": 0, "hoist": False})["id"]
        ch = a.post(f"/servers/{s['id']}/channels", {"name": "gizli", "kind": "text", "topic": "çok gizli"})["id"]
        a.patch(f"/channels/{ch}", {"view_roles": [role]})
        with b.ws() as wb:
            mine = wb.ready["servers"][0]
            self.assertEqual((mine["show_locked"], mine["locked"]), (False, []))
            b.put(f"/servers/{s['id']}/locked", {"show": True}, 403)
            a.put(f"/servers/{s['id']}/locked", {"show": True})
            got = wb.wait("server_update")["locked"]
            self.assertEqual([set(x) for x in got], [{"id", "name", "kind", "category", "position"}])
            self.assertEqual(got[0]["name"], "gizli")
            b.get(f"/channels/{ch}/messages", 404)
            a.post(f"/channels/{ch}/messages", {"content": "sır"})
            self.assertNotIn(ch, [d.get("channel_id") for t, d in wb.drain() if isinstance(d, dict)])
            a.patch(f"/channels/{ch}", {"name": "arşiv"})
            self.assertEqual(wb.wait("server_update")["locked"][0]["name"], "arşiv")
            a.patch(f"/servers/{s['id']}/members/{b.id}", {"roles": [role]})
            self.assertEqual(wb.wait("server_refresh")["locked"], [])
            a.put(f"/servers/{s['id']}/locked", {"show": False})
            self.assertEqual(wb.wait("server_update")["locked"], [])

    # ── Ödünç emoji ve çıkartma ──
    def test_borrowed_art(self):
        a, b, c = User(self), User(self), User(self)
        s = self.server(a)
        e = a.post(f"/servers/{s['id']}/emojis", {"name": "kedi", "url": a.upload()})
        st = a.post(f"/servers/{s['id']}/stickers", {"name": "Dans", "url": a.upload("image/gif")})
        c.post(f"/servers/{s['id']}/stickers", {"name": "x", "url": c.upload()}, 404)
        a.post(f"/servers/{s['id']}/stickers", {"name": "x", "url": c.upload()}, 422)
        dm = a.post("/dms", {"user_ids": [b.id]})["id"]
        text = f"<:kedi:{e['id']}>"
        m = a.post(f"/channels/{dm}/messages", {"content": text})
        k = a.post(f"/channels/{dm}/messages", {"content": f"<sticker:s{st['id']}>"})
        shown = b.get(f"/channels/{dm}/messages")["messages"]
        self.assertEqual([x.get("emojis") for x in shown], [{str(e["id"]): e["url"]}, {f"s{st['id']}": st["url"]}])
        self.assertNotIn("emojis", b.post(f"/channels/{dm}/messages", {"content": text}))  # üye olmayan kimliği yazsa da adresi alamaz
        with b.ws() as wb:
            a.put(f"/messages/{m['id']}/reactions/:kedi:{e['id']}:")
            self.assertEqual(wb.wait("reaction")["emojis"], {str(e["id"]): e["url"]})
            a.delete(f"/stickers/{st['id']}")
            self.assertNotIn("emojis", a.get(f"/channels/{dm}/messages?around={k['id']}&limit=1")["messages"][0])

    def test_silent_and_zone(self):
        a, b = User(self), User(self)
        s = self.server(a, b)
        ch = s["channels"][0]["id"]
        m = a.post(f"/channels/{ch}/messages", {"content": f"<@{b.id}> yarın bak", "silent": True})
        self.assertTrue(m["meta"]["silent"])
        self.assertTrue(b.get("/notifications")["items"][0]["data"]["silent"])
        a.patch("/me", {"settings": {"tz": "Europe/Berlin"}})
        self.assertEqual(b.get(f"/users/{a.id}")["tz"], "Europe/Berlin")
        a.patch("/me", {"settings": {"tz": "<b>x"}})
        self.assertIsNone(b.get(f"/users/{a.id}")["tz"])
