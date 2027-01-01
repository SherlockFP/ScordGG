import os
from unittest.mock import patch
from tests.helpers import ApiTest, User, core, db
from scord import auth
from starlette.websockets import WebSocketDisconnect


class SiteBans(ApiTest):
    def setUp(self):
        super().setUp()
        self.owner = User(self)
        self.person = User(self)
        self.enterContext(patch.dict(os.environ, {"SCORD_ADMINS": self.owner.username}))
        self.enterContext(patch.object(auth, "IP_HEADER", "x-test-ip"))
        self.login = dict(username=self.person.username, password="parola123")

    def ban(self, *kinds, code=200):
        return self.owner.post("/admin/bans", dict(user_id=self.person.id, kinds=kinds, reason="Spam"), code)

    def test_account(self):
        self.person.get("/admin/bans", 404)
        self.owner.post("/admin/bans", dict(user_id=self.owner.id, kinds=["account"], reason="test"), 403)
        with self.person.ws() as sock:
            sock.drain()
            self.ban("account")
            with self.assertRaises(WebSocketDisconnect):
                sock.ws.receive_json()
        self.person.get("/auth/me", 401)
        self.person.post("/auth/login", self.login, 403)
        b = self.owner.get("/admin/bans")[0]
        self.assertNotIn("value", b)
        self.person.delete("/admin/bans/" + str(b["id"]), code=401)
        self.owner.delete("/admin/bans/" + str(b["id"]))
        self.person.post("/auth/login", self.login)
        self.assertIn("kaldırıldı", self.owner.get("/admin/log")[0]["action"])

    def test_ip_device(self):
        p = self.person
        p.http.headers.update({"x-test-ip": "203.0.113.12"})
        p.http.cookies.set("scord_device", "a" * 64)
        p.post("/auth/login", self.login)
        info = self.owner.get("/admin/ban-target?username=" + p.username)
        self.assertTrue(info["ip"] and info["device"])
        self.ban("ip", "device")
        p.http.headers.update({"x-test-ip": "203.0.113.14"})
        p.post("/auth/login", self.login, 403)
        p.http.cookies.clear()
        p.http.headers.update({"x-test-ip": "203.0.113.12"})
        p.post("/auth/login", self.login, 403)
        p.post("/auth/register", dict(username="badagain",password="parola123"), 403)
        p.http.headers.update({"x-test-ip": "203.0.113.14"})
        p.post("/auth/login", self.login)
        for b in self.owner.get("/admin/bans"):
            self.owner.delete("/admin/bans/" + str(b["id"]))
        p.http.headers.update({"x-test-ip": "203.0.113.12"})
        p.http.cookies.set("scord_device", "a" * 64)
        p.post("/auth/login", self.login)

    def test_missing_device_rolls_back(self):
        self.ban("account", "device", code=409)
        self.person.get("/auth/me")
        self.assertFalse(self.owner.get("/admin/bans"))

    def test_deployment_owner(self):
        with patch.dict(os.environ, {"RENDER_EXTERNAL_HOSTNAME":"scordgg.onrender.com"}):
            db.run("INSERT OR REPLACE INTO site_owner VALUES(1,?)", self.person.id)
            self.assertTrue(core.is_site_admin(self.person.id))
            self.person.get("/admin/overview")
            with patch.dict(os.environ, {"SCORD_OWNER_ENABLED":"0"}):
                self.person.get("/admin/overview",404)
        self.assertFalse(core.is_site_admin(self.person.id))
