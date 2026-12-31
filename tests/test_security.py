"""Kötü niyetli ya da bozuk istemciye karşı ortak sınırlar."""
import threading
from unittest import mock

from tests.helpers import ApiTest, User
from fastapi import HTTPException
from starlette.websockets import WebSocketDisconnect

from scord import auth, core, db, legacy, messages, ws


class Security(ApiTest):
    def raw(self, u, method, path, body):
        return u.http.request(method, "/api" + path, content=body, headers={"content-type": "application/json"}).status_code

    def server(self, owner, *members):
        s = owner.post("/servers", {"name": "S"})
        for m in members:
            m.post(f"/invites/{s['invite']}")
        return s["id"], {c["kind"]: c["id"] for c in s["channels"]}

    def test_unencodable_input(self):
        u = User(self)
        _, ch = self.server(u)
        self.assertEqual(self.raw(u, "POST", f"/channels/{ch['text']}/messages", r'{"content":"\ud800"}'), 422)
        for bad in (r'"\ud800"', "NaN", "1e999", '{"a":' * 500 + "1" + "}" * 500):
            self.assertEqual(self.raw(u, "PATCH", "/me", '{"settings":{"x":%s}}' % bad), 422, bad[:20])
        self.assertEqual(u.get("/auth/me")["settings"], {})
        self.assertEqual(self.raw(u, "PATCH", "/me", '{"bio":"%s"}' % ("a" * (1 << 20))), 413)
        self.assertEqual(u.http.post("/api/posts", content=iter([b"a" * 600_000] * 2)).status_code, 413)  # uzunluğu bildirilmemiş gövde

    def test_bad_socket_data_stays_with_sender(self):
        a, b = User(self), User(self)
        _, ch = self.server(a, b)
        with a.ws() as wa, b.ws() as wb:
            for w in (wa, wb):
                w.send("voice_join", {"channel_id": ch["voice"]})
                w.wait("voice_joined")
            wb.drain()
            for d in (r'"voice_emoji","d":{"emoji":"\ud800"}', r'"rtc","d":{"to":%d,"data":"\ud800"}' % b.id, '"rtc","d":{"to":%d,"data":NaN}' % b.id,
                      '"typing","d":{"channel_id":1e999}', '"typing","d":{"channel_id":%s}' % ("9" * 30), '"ping","d":"%s"' % ("a" * 5000)):
                wa.ws.send_text('{"t":%s}' % d)
                wa.wait("error")
            self.assertEqual(wb.drain(), [])
        with a.ws() as wa:
            wa.ws.send_text('{"t":"ping","d":"%s"}' % ("a" * ws.MAX_RAW))
            with self.assertRaises(WebSocketDisconnect) as e:
                wa.wait("pong")
            self.assertEqual(e.exception.code, 1009)

    def test_logout_closes_only_own_sockets(self):
        a = User(self)
        other = User.__new__(User)
        other.http = a.http.__class__(a.http.app)
        other.http.portal = a.http.portal
        other.post("/auth/login", {"username": a.username, "password": "parola123"})
        with a.ws() as mine, other.ws() as phone:
            a.post("/auth/logout")
            with self.assertRaises(WebSocketDisconnect) as e:
                mine.wait("asla")
            self.assertEqual(e.exception.code, 4001)
            phone.drain()

    def test_timeout_survives_rejoin(self):
        o, m = User(self), User(self)
        sid, ch = self.server(o, m)
        o.patch(f"/servers/{sid}/members/{m.id}", {"timeout_minutes": 5})
        for _ in range(2):
            m.post(f"/servers/{sid}/leave")
            m.post(f"/invites/{o.post(f'/servers/{sid}/invite')['invite']}")
            m.post(f"/channels/{ch['text']}/messages", {"content": "x"}, code=403)
        o.patch(f"/servers/{sid}/members/{m.id}", {"timeout_minutes": 0})
        m.post(f"/servers/{sid}/leave")
        m.post(f"/invites/{o.post(f'/servers/{sid}/invite')['invite']}")
        m.post(f"/channels/{ch['text']}/messages", {"content": "x"})

    def test_invisible_connection_is_silent(self):
        a, b = User(self), User(self)
        self.server(a, b)
        b.patch("/me", {"status": "invisible"})
        with a.ws() as wa:
            wa.drain()
            with b.ws() as wb:
                wb.send("idle", True)
                wb.drain()
            self.assertEqual(wa.drain(), [])

    def test_everyone_without_owner(self):
        """Sahibi henüz kayıt olmamış eski sunucuda (owner_id=0) kısıtlı kanal."""
        o, m = User(self), User(self)
        sid, ch = self.server(o, m)
        admin = next(r["id"] for r in o.post(f"/servers/{sid}/join")["roles"] if r["name"] == "Yönetici")
        o.patch(f"/servers/{sid}/members/{m.id}", {"roles": [admin]})
        db.update("channels", ch["text"], view_roles=f"[{admin}]")
        db.update("servers", sid, owner_id=0)
        m.post(f"/channels/{ch['text']}/messages", {"content": "@everyone"})
        self.assertEqual(messages.viewers(db.one("SELECT * FROM channels WHERE id=?", ch["text"])), {m.id})


class Throttle(ApiTest):
    def login(self, username, ip=None, **headers):
        return self.http.post("/api/auth/login", json={"username": username, "password": "yanlis"}, headers=headers).status_code

    def test_address(self):
        with mock.patch.object(auth, "limit") as seen, mock.patch.object(auth, "check_password", mock.AsyncMock(return_value=False)):
            def key(**headers):
                seen.reset_mock()
                self.login("biri", **{k.replace("_", "-"): v for k, v in headers.items()})
                return seen.call_args_list[0].args[:2]
            self.assertEqual(key(), ("login:testclient", 60))
            # Başlık ayarlanmadıysa adrese güvenilmez, yalnızca sınır gevşer
            self.assertEqual(key(x_forwarded_for="1.1.1.1"), ("login:testclient", 600))
            with mock.patch.object(auth, "IP_HEADER", "x-forwarded-for"):
                self.assertEqual(key(x_forwarded_for="6.6.6.6, 1.2.3.4"), ("login:1.2.3.4", 60))
                self.assertEqual(key(x_forwarded_for="2001:db8:1:2:3::4"), key(x_forwarded_for="2001:db8:1:2:ffff::1"))
                self.assertEqual(key(x_forwarded_for="::ffff:1.2.3.4"), ("login:1.2.3.4", 60))
                self.assertEqual(key(), ("login:testclient", 60))

    def test_junk_keys_do_not_reset_limits(self):
        for _ in range(3):
            core.limit("kurban", 3, 60)
        for i in range(20_000 - 1):
            core.limit(f"cop{i}", 3, 60)
        with self.assertRaises(HTTPException):
            core.limit("kurban", 3, 60)
        core.limit("yeni", 3, 60)
        self.assertLessEqual(len(core._hits), 20_000)

    def test_login_during_password_change(self):
        u, started, release = User(self), threading.Event(), threading.Event()
        real = auth._scrypt

        def slow(password, salt):
            digest = real(password, salt)
            started.set()
            release.wait(5)
            return digest
        out = []
        with mock.patch.object(auth, "_scrypt", slow):
            t = threading.Thread(target=lambda: out.append(self.http.post("/api/auth/login", json={"username": u.username, "password": "parola123"}).status_code))
            t.start()
            started.wait(5)
            db.update("users", u.id, **{"pass": "00:00"})
            release.set()
            t.join()
        self.assertEqual(out, [401])

    def test_short_password_only_for_legacy_account(self):
        body = {"username": "eskiuye", "name": "Eski Üye", "password": "1234"}
        self.assertEqual(self.http.post("/api/auth/register", json=body).status_code, 422)
        sid = User(self).post("/servers", {"name": "S"})["id"]
        db.insert("legacy_members", legacy_id=legacy.legacy_id("Eski Üye", "1234"), server_id=sid)
        r = self.http.post("/api/auth/register", json=body)
        self.assertEqual(r.status_code, 200)
        self.assertTrue(core.member(sid, r.json()["id"]))

    def test_outsider_reaches_no_restored_endpoint(self):
        """Müzik, rapor, uyarı, yedek, davet, arka plan ve site yönetimi: sunucuda olmayan kimlik tahmin ederek giremez."""
        owner, guest, out = User(self), User(self), User(self)
        s = owner.post("/servers", {"name": "Kapalı"})
        guest.post(f"/invites/{s['invite']}")
        sid = s["id"]
        text, voice = (next(c["id"] for c in s["channels"] if c["kind"] == k) for k in ("text", "voice"))
        m = guest.post(f"/channels/{text}/messages", {"content": "selam"})
        owner.post(f"/messages/{m['id']}/report", {"reason": "spam"})
        report = owner.get(f"/servers/{sid}/reports")["items"][0]["id"]
        warning = owner.post(f"/servers/{sid}/members/{guest.id}/warnings", {"reason": "sakin"})["id"]
        invite = owner.post(f"/servers/{sid}/invites", {"minutes": 60})["code"]
        mine = owner.post("/music/playlists", {"name": "Benim"})["id"]
        shared = owner.post("/music/playlists", {"name": "Ortak", "server_id": sid})["id"]
        note = guest.get("/notifications")["items"][0]["id"]
        for method, path, body in (
                ("POST", f"/music/{voice}/add", {"q": "x"}), ("GET", f"/music/{voice}/search?q=x", None), ("GET", f"/music/{voice}/history", None),
                ("GET", f"/music/playlists?server_id={sid}", None), ("PATCH", f"/music/playlists/{mine}", {"name": "a"}), ("DELETE", f"/music/playlists/{mine}", None),
                ("PATCH", f"/music/playlists/{shared}", {"name": "a"}), ("DELETE", f"/music/playlists/{shared}", None), ("POST", "/music/playlists", {"name": "a", "server_id": sid}),
                ("PUT", f"/channels/{text}/background", {"url": None}), ("GET", f"/servers/{sid}/reports", None), ("PATCH", f"/reports/{report}", {"status": "resolved"}),
                ("GET", f"/servers/{sid}/members/{guest.id}/warnings", None), ("POST", f"/servers/{sid}/members/{guest.id}/warnings", {"reason": "a"}), ("DELETE", f"/warnings/{warning}", None),
                ("GET", f"/servers/{sid}/backup", None), ("POST", f"/channels/{text}/import", {"messages": []}), ("GET", f"/servers/{sid}/invites", None),
                ("POST", f"/servers/{sid}/invites", {}), ("DELETE", f"/servers/{sid}/invites/{invite}", None), ("GET", f"/servers/{sid}/stats", None),
                ("GET", "/admin/overview", None), ("GET", "/admin/servers", None), ("POST", f"/admin/servers/{sid}/join", None), ("GET", "/admin/log", None)):
            with self.subTest(f"{method} {path}"):
                out.call(method, path, body, 404)
        guest.patch(f"/music/playlists/{mine}", {"name": "a"}, 404)  # kişisel liste aynı sunucudakine de kapalı
        guest.put(f"/channels/{text}/background", {"url": None}, 403)
        guest.patch(f"/music/playlists/{shared}", {"name": "a"}, 403)
        guest.delete(f"/warnings/{warning}", code=403)
        out.delete(f"/notifications/{note}")
        self.assertIn(note, [n["id"] for n in guest.get("/notifications")["items"]])
