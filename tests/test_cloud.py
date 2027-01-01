"""GitHub yedeği: gerçek sunucu süreçleri, sahte GitHub. Render'daki yeniden başlatma ve sürüm geçişi canlandırılır."""
import base64
import itertools
import json
import os
import shutil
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
from urllib.parse import parse_qs, urlsplit

import httpx

ROOT = Path(__file__).parent.parent
PNG = b"\x89PNG\r\n\x1a\n" + b"0" * 600


class Fake(BaseHTTPRequestHandler):
    """GitHub API'sinin kullandığımız kadarı."""
    assets: dict[str, tuple[int, bytes]] = {}
    contents: dict[str, bytes] = {}
    release = down = False
    private = True
    ids = itertools.count(1)

    def reply(self, code, body=b"{}", **headers):
        self.send_response(code)
        for k, v in headers.items():
            self.send_header(k, v)
        if code != 204:
            self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if code != 204:
            self.wfile.write(body)

    def handle_any(self):
        body = self.rfile.read(int(self.headers.get("Content-Length") or 0))
        F, url = Fake, urlsplit(self.path)
        me = f"http://127.0.0.1:{self.server.server_port}"
        if url.path.startswith("/indir/"):  # imzalı adres: Authorization gelirse gerçek depo da reddeder
            if self.headers["Authorization"]:
                return self.reply(400)
            return self.reply(200, next(d for i, d in F.assets.values() if i == int(url.path[7:])))
        if F.down:
            return self.reply(503)
        if self.headers["Authorization"] != "Bearer gizli":
            return self.reply(401)
        path = url.path.removeprefix("/repos/ben/yedek")
        say = lambda code, d: self.reply(code, json.dumps(d).encode())
        release = {"id": 7, "upload_url": f"{me}/yukle{{?name,label}}"}
        if path == "":
            return say(200, {"private": F.private})
        if path == "/releases/tags/scord":
            return say(200, release) if F.release else self.reply(404)
        if path == "/releases":
            assert F.contents, "boş depoda sürüm açılamaz"
            F.release = True
            return say(201, release)
        if path == "/yukle":
            F.assets[parse_qs(url.query)["name"][0]] = next(F.ids), body
            return self.reply(201)
        if path == "/releases/7/assets":
            return say(200, [{"name": n, "id": i, "state": "uploaded"} for n, (i, _) in F.assets.items()])
        if path.startswith("/releases/assets/"):
            id_ = int(path.rsplit("/", 1)[1])
            name = next((n for n, (i, _) in F.assets.items() if i == id_), None)
            if not name:
                return self.reply(404)
            if self.command == "DELETE":
                del F.assets[name]
                return self.reply(204)
            return self.reply(302, Location=f"{me}/indir/{id_}")
        name = path.removeprefix("/contents/")
        if self.command == "PUT":
            F.contents[name] = base64.b64decode(json.loads(body)["content"])
            return self.reply(201)
        if name not in F.contents:
            return self.reply(404)
        if self.command == "DELETE":
            assert json.loads(body)["sha"] == "s"
            del F.contents[name]
            return self.reply(200)
        return self.reply(200, F.contents[name]) if "raw" in self.headers["Accept"] else say(200, {"sha": "s"})

    do_GET = do_POST = do_PUT = do_DELETE = handle_any

    def log_message(self, *a):
        pass


class Cloud(unittest.TestCase):
    extra, kind = {}, "github"  # Postgres denemesi değiştirir

    def setUp(self):
        Fake.assets, Fake.contents, Fake.release, Fake.down, Fake.private = {}, {}, False, False, True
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
        env = {**os.environ, **self.extra, "SCORD_DATABASE_FILE": f"{tmp.name}/rooms.json", "SCORD_DB": f"{tmp.name}/scord.db", "SCORD_UPLOADS": f"{tmp.name}/uploads",
               "SCORD_BACKUP_REPO": "ben/yedek", "SCORD_BACKUP_API": f"http://127.0.0.1:{self.fake.server_port}", "SCORD_BACKUP_TOKEN": key, "NO_PROXY": "127.0.0.1"}
        code = f"import scord.cloud as c; c.EVERY=c.POLL=.3; c.HANDOVER=4; import uvicorn; uvicorn.run('server:app', port={port}, log_level='critical')"
        # Windows'ta SIGTERM doğrudan TerminateProcess çağırır, kapanış kancası çalışmaz.
        if os.name == "nt":
            code = f"""
import sys, threading, uvicorn
import scord.cloud as c
c.EVERY = c.POLL = .3
c.HANDOVER = 4
server = uvicorn.Server(uvicorn.Config('server:app', port={port}, log_level='critical'))
def stop():
    if sys.stdin.buffer.read(1):
        server.should_exit = True
threading.Thread(target=stop, daemon=True).start()
server.run()
"""
        p = subprocess.Popen([sys.executable, "-c", code], cwd=ROOT, env=env, stderr=subprocess.DEVNULL,
                             stdin=subprocess.PIPE if os.name == "nt" else None)
        if p.stdin:
            self.addCleanup(p.stdin.close)
        self.addCleanup(p.wait)
        self.addCleanup(p.kill)
        http = httpx.Client(base_url=f"http://127.0.0.1:{port}", trust_env=False, timeout=10)
        self.addCleanup(http.close)
        http.process = p
        return http

    def graceful_stop(self, process):
        if os.name == "nt":
            process.stdin.write(b"x")
            process.stdin.flush()
        else:
            process.send_signal(signal.SIGTERM)
        process.wait(10)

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
        self.until(lambda: self.storage(http) == self.kind)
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

        extra = b.post("/api/uploads", content=PNG, headers={"Content-Type": "image/png"}).json()["url"]
        self.assertEqual(len([n for n in Fake.contents if n.startswith("dosya/")]), 2)
        ch = b.post("/api/servers", json={"name": "S", "template": "bos"}).json()["channels"]
        ch = next(c["id"] for c in ch if c["kind"] == "text")
        m = b.post(f"/api/channels/{ch}/messages", json={"content": "", "attachments": [{"url": extra}]}).json()
        b.delete(f"/api/messages/{m['id']}")
        self.until(lambda: len([n for n in Fake.contents if n.startswith("dosya/")]) == 1)  # silinen ek depodan da gider
        b.patch("/api/me", json={"bio": "son an"})  # yeni sürüm yayına girerken yazılan
        c = self.ready(self.boot())
        self.assertEqual(self.login(c), 200)
        self.assertEqual(c.get("/api/auth/me").json()["bio"], "son an")
        self.assertEqual(b.get("/api/auth/me").status_code, 503)  # eskisi çekildi, artık yazamaz

        c.patch("/api/me", json={"bio": "kapanış"})
        self.graceful_stop(c.process)
        self.assertFalse([n for n in Fake.assets if n.startswith("kilit-")])
        self.assertLessEqual(len([n for n in Fake.assets if n.startswith("db-")]), 6)

        newest = max(n for n in Fake.assets if n.startswith("db-"))
        Fake.assets[f"db-{time.time_ns()}.gz"] = next(Fake.ids), Fake.assets[newest][1][:100]  # yarım kalmış yükleme
        d = self.ready(self.boot())
        self.login(d)
        self.assertEqual(d.get("/api/auth/me").json()["bio"], "kapanış")

    def test_never_starts_empty_when_unreachable(self):
        Fake.assets["db-1.gz"] = 1, b"x"
        Fake.down = True
        a = self.boot()
        self.until(lambda: "GitHub" in self.storage(a))
        page = a.get("/")
        self.assertEqual(page.status_code, 503)
        self.assertIn("SCORD hazırlanıyor", page.text)
        self.assertEqual(a.post("/api/auth/register", json={"username": "ayse", "password": "parola123"}).status_code, 503)
        self.assertEqual(Fake.assets, {"db-1.gz": (1, b"x")})
        b = self.boot(key="yanlış".encode().hex())
        Fake.down = False
        self.until(lambda: "SCORD_BACKUP_TOKEN" in self.storage(b), 20)
        Fake.private = False
        c = self.boot()
        self.until(lambda: "herkese açık" in self.storage(c))
        self.assertEqual(Fake.assets, {"db-1.gz": (1, b"x")})


PG = next(iter(sorted(Path("/usr/lib/postgresql").glob("*/bin"))), None)


@unittest.skipUnless(PG and os.name == "posix", "Postgres kurulu değil")
class Postgres(Cloud):
    """Aynı senaryo, gerçek Postgres ile."""
    kind = "postgres"
    test_never_starts_empty_when_unreachable = None

    def setUp(self):
        import psycopg
        tmp = tempfile.mkdtemp()
        as_pg = {"user": "postgres"} if os.getuid() == 0 else {}
        if as_pg:
            shutil.chown(tmp, "postgres")
        with socket.socket() as s:
            s.bind(("127.0.0.1", 0))
            port = s.getsockname()[1]
        run = lambda *a: subprocess.run([PG / a[0], *a[1:]], check=True, cwd=tmp, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, **as_pg)
        run("initdb", "-D", f"{tmp}/d", "-U", "ben", "-A", "trust", "--no-sync")
        self.start = lambda: run("pg_ctl", "-D", f"{tmp}/d", "-w", "-o", f"-p {port} -k {tmp} -h 127.0.0.1 -F", "start")
        self.halt = lambda: run("pg_ctl", "-D", f"{tmp}/d", "-m", "immediate", "stop")
        self.start()
        self.addCleanup(shutil.rmtree, tmp, True)
        self.addCleanup(self.halt)
        url = f"postgresql://ben:gizliparola@127.0.0.1:{port}/postgres"
        self.extra = {"SCORD_DATABASE_URL": f"psql '{url}'"}  # Neon'un kopyaladığı biçim
        self.sql = lambda q, *a: (lambda c: c.fetchall() if c.description else None)(self.con.execute(q, a))
        self.con = psycopg.connect(url, autocommit=True)
        self.addCleanup(self.con.close)
        self.fake = type("F", (), {"server_port": 1})

    def names(self, kind):
        return sorted(r[0] for r in self.sql("SELECT name FROM scord_yedek WHERE starts_with(name, %s)", kind))

    def test_data_survives_crash_and_deploy(self):
        a = self.ready(self.boot())
        a.post("/api/auth/register", json={"username": "ayse", "password": "parola123"})
        url = a.post("/api/uploads", content=PNG, headers={"Content-Type": "image/png"}).json()["url"]
        a.patch("/api/me", json={"avatar": url, "bio": "ilk"})
        self.assertEqual(len(self.names("dosya/")), 1)
        self.until(lambda: self.names("db-"))
        time.sleep(1.5)
        a.process.kill()
        b = self.ready(self.boot())
        self.assertEqual(self.login(b), 200)
        self.assertEqual(b.get("/api/auth/me").json()["bio"], "ilk")
        self.assertEqual(b.get(url).content, PNG)
        b.patch("/api/me", json={"bio": "son an", "avatar": None})
        c = self.ready(self.boot())
        self.login(c)
        self.assertEqual(c.get("/api/auth/me").json()["bio"], "son an")
        self.until(lambda: b.patch("/api/me", json={"bio": "geç kalan"}).status_code == 503)  # boşta duran eski sunucu ilk yazmada çekilir, üstüne yazamaz
        time.sleep(1)
        c.patch("/api/me", json={"bio": "kapanış"})
        self.graceful_stop(c.process)
        self.assertEqual(self.names("kilit-"), [])
        self.assertLessEqual(len(self.names("db-")), 6)
        self.sql("INSERT INTO scord_yedek SELECT %s, substring(data for 100) FROM scord_yedek WHERE name=%s", f"db-{time.time_ns()}.gz", self.names("db-")[-1])
        d = self.ready(self.boot())
        self.login(d)
        self.assertEqual(d.get("/api/auth/me").json()["bio"], "kapanış")

    def test_waits_when_database_is_down(self):
        a = self.ready(self.boot())
        a.post("/api/auth/register", json={"username": "ayse", "password": "parola123"})
        a.process.send_signal(signal.SIGTERM)
        a.process.wait(10)
        self.con.close()
        self.halt()
        b = self.boot()
        self.until(lambda: "SCORD_DATABASE_URL" in self.storage(b), 30)
        self.assertNotIn("gizliparola", b.get("/").text)
        self.assertEqual(b.get("/").status_code, 503)
        self.start()
        self.until(lambda: self.storage(b) == "postgres", 30)
        self.assertEqual(self.login(b), 200)
