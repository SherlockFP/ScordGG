from functools import partial
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

from tests.helpers import ApiTest, User, db

import httpx

ROOT = "/api/auth/discord"
ENV = dict(DISCORD_CLIENT_ID="1234", DISCORD_CLIENT_SECRET="private",
           DISCORD_REDIRECT_URI="http://localhost:8765" + ROOT + "/callback")


class OAuth(ApiTest):
    def begin(self):
        r = self.http.get(ROOT + "/start", follow_redirects=False)
        self.assertEqual(r.status_code, 303)
        self.assertNotIn("private", r.headers["location"])
        params = parse_qs(urlsplit(r.headers["location"]).query)
        self.assertEqual(params["scope"], ["identify guilds"])
        return params["state"][0]


@patch.dict("os.environ", ENV)
class Discord(OAuth):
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


@patch.dict("os.environ", ENV)
class DiscordLink(OAuth):
    """Açık hesaba bağlama, bağı koparma ve ilk girişte profil resmi."""
    def link(self, u, password="parola123", code=200):
        d = u.post("/auth/discord/link", {"password": password}, code)
        return code == 200 and parse_qs(urlsplit(d["url"]).query)["state"][0]

    def back(self, u, state):
        """Discord'dan dönüş → sonuç kodu."""
        r = u.http.get(ROOT + "/callback?code=x&state=" + state, follow_redirects=False)
        return r.headers["location"].removeprefix("/?discord=")

    @patch("scord.discord.identity")
    def test_link_then_login(self, identity):
        identity.return_value = ({"id": "900", "username": "ayse", "avatar": "a" * 32}, [{"id": "1", "name": "Kafe"}])
        ayse, count = User(self, "ayse"), db.val("SELECT count(*) FROM users")
        self.assertEqual(ayse.get("/auth/discord/account"), {"enabled": True, "linked": False})
        self.link(ayse, "yanlis-parola", 403)  # parolasız giriş yolu eklenmez
        state = self.link(ayse)
        self.assertEqual(self.back(ayse, state), "linked")
        self.assertEqual(self.back(ayse, state), "error")  # çerez gitti
        ayse.http.cookies.set("scord_discord_state", state, path=ROOT + "/callback")
        self.assertEqual(self.back(ayse, state), "error")  # çerez geri konsa da state tek kullanımlıktır
        self.assertEqual(identity.call_count, 1)
        self.assertEqual(ayse.get("/auth/discord/guilds")["guilds"][0]["name"], "Kafe")
        self.assertFalse(ayse.get("/auth/me")["needs_password"])
        self.link(ayse, code=409)
        ayse.post("/auth/logout")
        r = self.http.get(ROOT + "/callback?code=x&state=" + self.begin(), follow_redirects=False)
        self.assertEqual(r.headers["location"], "/")
        self.assertEqual(self.http.get("/api/auth/me").json()["id"], ayse.id)
        self.assertEqual(db.val("SELECT count(*) FROM users"), count)
        self.http.post("/api/auth/logout")

    @patch("scord.discord.identity")
    def test_link_takeover(self, identity):
        identity.return_value = ({"id": "901", "username": "kurban"}, [])
        owner, thief = User(self, "kurban"), User(self, "hirsiz")
        self.assertEqual(self.back(owner, self.link(owner)), "linked")
        self.assertEqual(self.back(thief, self.link(thief)), "taken")  # başkasının Discord'u taşınmaz
        self.assertEqual(db.val("SELECT user_id FROM discord_accounts WHERE discord_id='901'"), owner.id)
        # Hırsızın başlattığı bağlama kurbanın tarayıcısında işlemez: çerezi yok ya da başka oturuma bağlı
        identity.return_value = ({"id": "902", "username": "hirsiz"}, [])
        victim, state = User(self, "hedef"), self.link(thief)
        self.assertEqual(self.back(victim, state), "error")
        stolen = next(c.value for c in thief.http.cookies.jar if c.name == "scord_discord_state")
        victim.http.cookies.set("scord_discord_state", stolen, path=ROOT + "/callback")
        self.assertEqual(self.back(victim, state), "error")
        self.assertIsNone(db.val("SELECT 1 FROM discord_accounts WHERE discord_id='902'"))
        # Arada çıkış yapılırsa bağlanmaz, yeni hesap da açılmaz
        count, state = db.val("SELECT count(*) FROM users"), self.link(victim)
        victim.post("/auth/logout")
        self.assertEqual(self.back(victim, state), "error")
        self.assertEqual(db.val("SELECT count(*) FROM users"), count)
        # Aynı adlı Discord hesabı kendiliğinden birleşmez
        identity.return_value = ({"id": "903", "username": owner.username, "global_name": "kurban"}, [])
        self.http.get(ROOT + "/callback?code=x&state=" + self.begin(), follow_redirects=False)
        self.assertNotEqual(self.http.get("/api/auth/me").json()["id"], owner.id)
        self.http.post("/api/auth/logout")

    def test_link_csrf(self):
        u = User(self, "csrf")
        for path in ("link", "unlink", "avatar"):
            r = u.http.post(f"{ROOT}/{path}", json={"password": "parola123"}, headers={"Origin": "https://kotu.example"})
            self.assertEqual(r.status_code, 403)
            self.assertEqual(self.http.get(f"{ROOT}/{path}").status_code, 405)  # bağlantıya tıklatarak başlatılamaz
        self.http.cookies.clear()
        self.assertEqual(self.http.post(ROOT + "/link", json={"password": "x"}).status_code, 401)

    @patch("scord.discord.identity")
    def test_unlink(self, identity):
        identity.return_value = ({"id": "904", "username": "can"}, [])
        u = User(self, "can")
        u.post("/auth/discord/unlink", {"password": "parola123"}, 409)
        self.back(u, self.link(u))
        u.post("/auth/discord/unlink", {"password": "yanlis"}, 403)
        u.post("/auth/discord/unlink", {"password": "parola123"})
        self.assertFalse(u.get("/auth/discord/account")["linked"])
        self.assertIsNone(u.get("/auth/discord/guilds")["guilds"])
        # Yalnızca Discord'la açılan hesap parolası olmadan bağı koparamaz
        identity.return_value = ({"id": "905", "username": "ece"}, [])
        self.http.get(ROOT + "/callback?code=x&state=" + self.begin(), follow_redirects=False)
        self.assertEqual(self.http.post(ROOT + "/unlink", json={"password": ""}).status_code, 409)
        self.http.post("/api/auth/logout")

    @patch("scord.discord.identity")
    def test_avatar(self, identity):
        asked, png = [], b"\x89PNG\r\n\x1a\n" + b"0" * 64
        answer = [httpx.Response(200, content=png)]
        client = partial(httpx.AsyncClient, transport=httpx.MockTransport(lambda r: asked.append(str(r.url)) or answer[0]))

        def first(n, picture="a_" + "b" * 32):
            identity.return_value = ({"id": str(n), "username": "deniz", "avatar": picture}, [])
            return self.http.get(ROOT + "/callback?code=x&state=" + self.begin(), follow_redirects=False).headers["location"]
        with patch("scord.discord.httpx.AsyncClient", client):
            self.assertEqual(first(910), "/?discord=new")
            self.assertEqual(asked, [])  # sorulmadan indirilmez
            r = self.http.post(ROOT + "/avatar")
            self.assertEqual(r.status_code, 200, r.text)
            self.assertEqual(asked, [f"https://cdn.discordapp.com/avatars/910/a_{'b' * 32}.png?size=256"])
            self.assertEqual(self.http.patch("/api/me", json={"avatar": r.json()["url"]}).status_code, 200)
            self.assertEqual(self.http.post(ROOT + "/avatar").status_code, 410)  # tek kullanımlık
            self.assertEqual(first(910), "/")  # ikinci girişte sorulmaz
            for n, (reply, code) in enumerate([(httpx.Response(200, content=png + b"0" * (1 << 20)), 413), (httpx.Response(200, content=b"<svg onload=x>"), 422),
                                               (httpx.Response(302, headers={"location": "http://127.0.0.1/"}), 502)]):
                answer[0] = reply
                first(920 + n)
                self.assertEqual(self.http.post(ROOT + "/avatar").status_code, code)
            self.assertEqual(len(asked), 4)
            self.assertEqual(first(930, "../../x"), "/")  # beklenmeyen ad adrese girmez
        self.http.post("/api/auth/logout")
