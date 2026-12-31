"""Supabase yedeği: gerçek sunucu süreçleri, sahte Storage. Render'daki yeniden başlatma ve sürüm geçişi canlandırılır."""
import json
import os
import signal
import socket
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import httpx

ROOT = Path(__file__).parent.parent
PNG = b"\x89PNG\r\n\x1a\n" + b"0" * 600


class Fake(BaseHTTPRequestHandler):
    files: dict[str, bytes] = {}
    bucket = False
    down = False

    def reply(self, code, body=b"{}"):
        self.send_response(code)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def handle_any(self):
        body = self.rfile.read(int(self.headers.get("Content-Length") or 0))
        path, F = self.path.removeprefix("/storage/v1/"), Fake
        if F.down:
            return self.reply(503)
        if self.headers["apikey"] != "gizli":
            return self.reply(403)
        if path == "bucket/scord":
            return self.reply(200 if F.bucket else 404)
        if path == "bucket":
            assert json.loads(body)["public"] is False
            F.bucket = True
            return self.reply(200)
        if path == "object/list/scord":
            q = json.loads(body)
            found = sorted((n.split("/", 1)[1] for n in F.files if n.startswith(q["prefix"] + "/")), reverse=True)[:q["limit"]]
            return self.reply(200, json.dumps([{"name": n, "id": n} for n in found]).encode())
        if self.command == "DELETE":
            for n in json.loads(body)["prefixes"]:
                F.files.pop(n, None)
            return self.reply(200)
        name = path.removeprefix("object/").removeprefix("authenticated/").removeprefix("scord/")
        if self.command == "POST":
            F.files[name] = body
            return self.reply(200)
        return self.reply(200, F.files[name]) if name in F.files else self.reply(404)

    do_GET = do_POST = do_DELETE = handle_any

    def log_message(self, *a):
        pass


class Cloud(unittest.TestCase):
    def setUp(self):
        Fake.files, Fake.bucket, Fake.down = {}, False, False
        self.fake = ThreadingHTTPServer(("127.0.0.1", 0), Fake)
        threading.Thread(target=self.fake.serve_forever, daemon=True).start()
        self.addCleanup(self.fake.server_close)
        self.addCleanup(self.fake.shutdown)

    def boot(self, key="gizli"):
        """Boş diskli yeni bir sunucu, Render'daki gibi."""
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        with socket.socket() as s:
            s.bind(("127.0.0.1", 0))
            port = s.getsockname()[1]
        env = {**os.environ, "SCORD_DATABASE_FILE": f"{tmp.name}/rooms.json", "SCORD_DB": f"{tmp.name}/scord.db", "SCORD_UPLOADS": f"{tmp.name}/uploads",
               "SCORD_BACKUP_URL": f"http://127.0.0.1:{self.fake.server_port}", "SCORD_BACKUP_KEY": key, "NO_PROXY": "127.0.0.1"}
        code = f"import scord.cloud as c; c.EVERY=.3; c.HANDOVER=4; import uvicorn; uvicorn.run('server:app', port={port}, log_level='critical')"
        p = subprocess.Popen([sys.executable, "-c", code], cwd=ROOT, env=env, stderr=subprocess.DEVNULL)
        self.addCleanup(p.wait)
        self.addCleanup(p.kill)
        http = httpx.Client(base_url=f"http://127.0.0.1:{port}", trust_env=False, timeout=10)
        self.addCleanup(http.close)
        http.process = p
        return http

    def until(self, fn, seconds=15):
        end = time.monotonic() + seconds
        while time.monotonic() < end:
            try:
                if r := fn():
                    return r
            except httpx.TransportError:
                pass
            time.sleep(.1)
        self.fail("süre doldu")

    def storage(self, http):
        return http.get("/healthz").json()["storage"]

    def ready(self, http):
        self.until(lambda: self.storage(http) == "supabase")
        return http

    def login(self, http):
        return http.post("/api/auth/login", json={"username": "ayse", "password": "parola123"}).status_code

    def test_data_survives_crash_and_deploy(self):
        a = self.ready(self.boot())
        self.assertEqual(a.post("/api/auth/register", json={"username": "ayse", "password": "parola123"}).status_code, 200)
        url = a.post("/api/uploads", content=PNG, headers={"Content-Type": "image/png"}).json()["url"]
        a.patch("/api/me", json={"avatar": url, "bio": "ilk"})
        time.sleep(1.5)  # EVERY .3 sn: kayıt yapılmış olur
        a.process.kill()  # kilidini bırakamadan çöktü

        b = self.ready(self.boot())
        self.assertEqual(self.login(b), 200)
        self.assertEqual(b.get("/api/auth/me").json()["bio"], "ilk")
        self.assertEqual(b.get(url).content, PNG)  # dosya yerelde yoktu

        b.patch("/api/me", json={"bio": "son an"})  # yeni sürüm yayına girerken yazılan
        c = self.ready(self.boot())
        self.assertEqual(self.login(c), 200)
        self.assertEqual(c.get("/api/auth/me").json()["bio"], "son an")
        self.assertEqual(b.get("/api/auth/me").status_code, 503)  # eskisi çekildi, artık yazamaz

        c.patch("/api/me", json={"bio": "kapanış"})
        c.process.send_signal(signal.SIGTERM)
        c.process.wait(10)
        self.assertFalse([n for n in Fake.files if n.startswith("kilit/")])
        self.assertLessEqual(len([n for n in Fake.files if n.startswith("db/")]), 6)

        newest = max(n for n in Fake.files if n.startswith("db/"))
        Fake.files[f"db/{time.time_ns()}.gz"] = Fake.files[newest][:100]  # yarım kalmış yükleme
        d = self.ready(self.boot())
        self.login(d)
        self.assertEqual(d.get("/api/auth/me").json()["bio"], "kapanış")

    def test_never_starts_empty_when_unreachable(self):
        Fake.files["db/1.gz"] = b"x"
        Fake.down = True
        a = self.boot()
        self.until(lambda: "Supabase" in self.storage(a))
        page = a.get("/")
        self.assertEqual(page.status_code, 503)
        self.assertIn("SCORD hazırlanıyor", page.text)
        self.assertEqual(a.post("/api/auth/register", json={"username": "ayse", "password": "parola123"}).status_code, 503)
        self.assertEqual(Fake.files, {"db/1.gz": b"x"})
        b = self.boot(key="yanlış".encode().hex())
        Fake.down = False
        self.until(lambda: "SCORD_BACKUP_KEY" in self.storage(b), 20)
