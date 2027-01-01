"""Testlerin ortak zemini. scord'dan ÖNCE içe aktarılmalı: veriyi geçici klasöre yönlendirir."""
import os
import tempfile

_tmp = tempfile.TemporaryDirectory(prefix="scord-test-")
os.environ["SCORD_DATABASE_FILE"] = f"{_tmp.name}/rooms.json"
os.environ["SCORD_DB"] = f"{_tmp.name}/scord.db"
os.environ["SCORD_UPLOADS"] = f"{_tmp.name}/uploads"

import unittest  # noqa: E402

from fastapi.testclient import TestClient  # noqa: E402

from scord import core, db  # noqa: E402
from scord.app import app  # noqa: E402

_n = 0


class ApiTest(unittest.TestCase):
    """Her test sınıfı boş bir veritabanıyla başlar. self.http yaşam döngüsünü açık tutar."""

    @classmethod
    def setUpClass(cls):
        for f in os.listdir(_tmp.name):
            if f.startswith("scord.db"):
                os.remove(f"{_tmp.name}/{f}")
        cls.http = TestClient(app)
        cls.http.__enter__()
        cls.addClassCleanup(lambda: db.con.close() if db.con else None)
        cls.addClassCleanup(cls.http.__exit__, None, None, None)

    def setUp(self):
        core._hits.clear()  # hız sınırları testler arasında birikmesin


class User:
    """Kendi çerezi olan oturum: u.get/post/put/patch/delete("/servers", {...}) → JSON (beklenen durum kodu `code`)."""

    def __init__(self, test: ApiTest, name=None):
        global _n
        _n += 1
        self.username = f"{name or 'kisi'}{_n}".lower()
        # Aynı olay döngüsünü (portal) paylaşır ama çerezi ayrıdır
        self.http = TestClient(app)
        self.http.portal = test.http.portal
        self.me = self.post("/auth/register", {"username": self.username, "password": "parola123", "name": name or self.username})
        self.id = self.me["id"]

    def call(self, method, path, body=None, code=200):
        r = self.http.request(method, "/api" + path, **({} if body is None else {"json": body}))
        assert r.status_code == code, f"{method} {path} → {r.status_code}, beklenen {code}: {r.text}"
        return r.json() if r.content else None

    def get(self, path, code=200): return self.call("GET", path, None, code)
    def post(self, path, body=None, code=200): return self.call("POST", path, body, code)
    def put(self, path, body=None, code=200): return self.call("PUT", path, body, code)
    def patch(self, path, body=None, code=200): return self.call("PATCH", path, body, code)
    def delete(self, path, body=None, code=200): return self.call("DELETE", path, body, code)

    def ws(self):
        """with u.ws() as ws: ready alınmış bağlantı; ws.wait("message") o olayı bekler."""
        return Socket(self)

    def upload(self, type="image/png", id=None):
        """Dosya içeriği gerekmeyen testler için yüklenmiş dosya kaydı."""
        id = id or f"t{core.new_id()}.{type.split('/')[1] if '-' not in type else 'bin'}"
        db.insert("uploads", id=id, user_id=self.id, name=id, size=1, type=type, created_at=core.now())
        return f"/uploads/{id}"


class Socket:
    def __init__(self, user):
        self.cm = user.http.websocket_connect("/ws")

    def __enter__(self):
        self.ws = self.cm.__enter__()
        self.ready = self.wait("ready")
        return self

    def __exit__(self, *exc):
        return self.cm.__exit__(*exc)

    def send(self, t, d=None):
        self.ws.send_json({"t": t, "d": d})

    def wait(self, t):
        """Sıradaki `t` olayını döndürür, aradakileri atlar."""
        return next(d for name, d in self._events() if name == t)

    def drain(self):
        """Şu ana dek gelen bütün olaylar: [(ad, veri)]."""
        self.send("ping", "drain")
        out = []
        for t, d in self._events():
            if (t, d) == ("pong", "drain"):
                return out
            out.append((t, d))

    def _events(self):
        while True:
            m = self.ws.receive_json()
            yield m["t"], m["d"]
