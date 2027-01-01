from tests.helpers import ApiTest, User, core, db

from scord import views  # helpers sonrasında: veri klasörünü o seçer


class Looks(ApiTest):
    def setUp(self):
        super().setUp()
        self.a, self.b = User(self, "ayse"), User(self, "berk")
        s = self.a.post("/servers", {"name": "S", "template": "bos"})
        self.b.post(f"/invites/{s['invite']}")
        self.ch = next(c for c in s["channels"] if c["kind"] == "text")

    def test_channel_background(self):
        path, url = f"/channels/{self.ch['id']}/background", self.a.upload()
        self.assertIsNone(self.ch["background"])
        with self.b.ws() as ws:
            self.assertEqual(self.a.put(path, {"url": url, "dim": 80})["background"], {"url": url, "dim": 80})
            self.assertEqual(ws.wait("channel_update")["background"]["url"], url)
        self.b.put(path, {"url": self.b.upload()}, 403)
        self.a.put(path, {"url": "https://ornek.com/a.png"}, 422)
        self.a.put(path, {"url": self.a.upload("video/mp4")}, 422)
        self.a.put(path, {"url": url, "dim": 10}, 422)
        self.assertEqual(self.a.patch(f"/channels/{self.ch['id']}", {"topic": "x"})["background"]["dim"], 80)
        self.assertIsNone(self.a.put(path, {"url": None})["background"])

    def test_other_manager_changes_only_the_veil(self):
        path, url = f"/channels/{self.ch['id']}/background", self.a.upload()
        self.a.put(path, {"url": url})
        sid = self.ch["server_id"]
        db.run("UPDATE roles SET perms=perms|? WHERE server_id=? AND is_default=1", core.MANAGE_CHANNELS, sid)
        self.assertEqual(self.b.put(path, {"url": url, "dim": 70})["background"], {"url": url, "dim": 70})

    def test_dm_has_no_background(self):
        self.a.post("/friends", {"username": self.b.username})
        self.b.post("/friends", {"username": self.a.username})
        dm = self.a.post("/dms", {"user_ids": [self.b.id]})
        self.a.put(f"/channels/{dm['id']}/background", {"url": self.a.upload()}, 403)

    def test_server_theme(self):
        sid = self.ch["server_id"]
        path = f"/servers/{sid}/theme"
        self.assertIsNone(views.server_theme(sid))
        with self.b.ws() as ws:
            self.assertEqual(self.a.put(path, {"theme": {"id": "cay"}}), {"theme": {"id": "cay", "name": "", "colors": ""}})
            self.assertEqual(ws.wait("server_update"), {"id": sid, "theme": {"id": "cay", "name": "", "colors": ""}})
        with self.a.ws() as ws:
            self.assertEqual(next(s for s in ws.ready["servers"] if s["id"] == sid)["theme"]["id"], "cay")
        own = {"id": "ozel", "name": "Bizim renk", "colors": "0f172a1721361e293b334155f8fafca9b6ca3b82f6"}
        self.assertEqual(self.a.put(path, {"theme": own})["theme"], own)
        self.b.put(path, {"theme": None}, 403)
        for bad in ({}, {"theme": {"id": "<b>"}}, {"theme": {"id": "ozel"}}, {"theme": {"id": "cay", "colors": own["colors"]}}, {"theme": {"id": "ozel", "colors": "zz"}}):
            self.a.put(path, bad, 422)
        self.assertEqual(self.a.http.get(f"/api/servers/{sid}/backup").json()["server"]["theme"], own)
        self.assertEqual(self.a.post("/servers/import", self.a.http.get(f"/api/servers/{sid}/backup").json())["server"]["theme"], own)
        self.assertIsNone(self.a.put(path, {"theme": None})["theme"])
