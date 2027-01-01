from tests.helpers import ApiTest, db
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

ROOT = "/api/auth/discord"
ENV = dict(DISCORD_CLIENT_ID="1234", DISCORD_CLIENT_SECRET="private",
           DISCORD_REDIRECT_URI="http://localhost:8765" + ROOT + "/callback")


@patch.dict("os.environ", ENV)
class Discord(ApiTest):
    def begin(self):
        r = self.http.get(ROOT + "/start", follow_redirects=False)
        self.assertEqual(r.status_code, 303)
        self.assertNotIn("private", r.headers["location"])
        params = parse_qs(urlsplit(r.headers["location"]).query)
        self.assertEqual(params["scope"], ["identify guilds"])
        return params["state"][0]

    @patch("scord.discord.identity")
    def test_bad_state(self, identity):
        self.begin()
        r = self.http.get(ROOT + "/callback?state=bad&code=x", follow_redirects=False)
        self.assertIn("error", r.headers["location"])
        identity.assert_not_called()

    @patch("scord.discord.identity")
    def test_session(self, identity):
        guilds = [{"id": "456", "name": "Kafe"}]
        identity.return_value = ({"id": "123", "username": "deniz"}, guilds)
        for _ in range(2):
            r = self.http.get(ROOT + "/callback?code=x&state=" + self.begin(), follow_redirects=False)
            self.assertEqual(r.headers["location"], "/")
            r = self.http.get(ROOT + "/guilds")
            self.assertEqual(r.json()["guilds"], guilds)
            self.assertIn("no-store", r.headers["cache-control"])
            self.assertEqual(self.http.get("/api/auth/me").json()["name"], "deniz")
            self.http.post("/api/auth/logout")
            self.assertEqual(self.http.get(ROOT + "/guilds").status_code, 401)
            self.assertEqual(db.val("SELECT count(*) FROM discord_lists"), 0)
        self.assertEqual(db.val("SELECT count(*) FROM discord_accounts"), 1)

    @patch("scord.discord.identity")
    def test_setup_once(self, identity):
        identity.return_value = ({"id": "123", "username": "deniz"}, [])
        self.http.get(ROOT + "/callback?code=x&state=" + self.begin(), follow_redirects=False)
        body = {"current": "", "new": "local-password"}
        db.run("UPDATE sessions SET created_at=created_at-301000")
        self.assertEqual(self.http.post(ROOT + "/password", json=body).status_code, 403)
        self.http.get(ROOT + "/callback?code=x&state=" + self.begin(), follow_redirects=False)
        self.assertTrue(self.http.get("/api/auth/me").json()["needs_password"])
        self.assertEqual(self.http.post(ROOT + "/password", json=body).status_code, 200)
        self.assertEqual(self.http.post(ROOT + "/password", json=body).status_code, 409)
        self.assertFalse(self.http.get("/api/auth/me").json()["needs_password"])
        self.http.post("/api/auth/logout")
