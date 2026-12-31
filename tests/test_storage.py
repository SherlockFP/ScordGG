"""Dosya temizliği veri kaybettirebilir: referansı olan ya da yeni yüklenen dosya asla silinmemeli."""
import asyncio
import json
import os
import time
from unittest import mock

from tests.helpers import ApiTest, User  # önce: veri klasörünü ayarlar

from scord import core, db, storage  # noqa: E402

DAY = 86400_000
PNG = b"\x89PNG\r\n\x1a\n" + b"0" * 100


class StorageTest(ApiTest):
    def setUp(self):
        super().setUp()
        self.a, self.b = User(self, "ada"), User(self, "bora")
        self.server = self.a.post("/servers", {"name": "Ev", "template": "bos"})
        self.b.post(f"/invites/{self.server['invite']}")
        self.ch = next(c["id"] for c in self.server["channels"] if c["kind"] == "text")

    def file(self, u=None, days=3):
        r = (u or self.a).http.post("/api/uploads", content=PNG, headers={"Content-Type": "image/png", "X-Filename": "a.png"})
        assert r.status_code == 200, r.text
        url = r.json()["url"]
        db.run("UPDATE uploads SET created_at=created_at-? WHERE id=?", days * DAY, url[9:])
        return url

    def exists(self, url):
        row, disk = bool(db.one("SELECT 1 FROM uploads WHERE id=?", url[9:])), (db.UPLOAD_DIR / url[9:]).exists()
        self.assertEqual(row, disk, "kayıt ve dosya birlikte durur ya da birlikte gider")
        return disk

    def sweep(self):
        return self.a.http.portal.call(storage.sweep)

    def settle(self):
        """Arka plandaki silmeler bitsin."""
        async def wait():
            await asyncio.gather(*list(storage._tasks))
        self.a.http.portal.call(wait)

    def say(self, u, content="", files=(), **kw):
        return u.post(f"/channels/{self.ch}/messages", {"content": content, "attachments": [{"url": f} for f in files], **kw})

    def test_every_reference_survives_the_sweep(self):
        a, sid = self.a, self.server["id"]
        used = {n: self.file() for n in ("mesaj", "avatar", "kapak", "sunucu", "sunucu-kapak", "emoji", "gönderi", "hikâye", "etkinlik", "zamanlı", "grup", "metin", "düzenleme")}
        self.say(a, files=[used["mesaj"]])
        a.patch("/me", {"avatar": used["avatar"], "banner": used["kapak"]})
        a.patch(f"/servers/{sid}", {"icon": used["sunucu"], "banner": used["sunucu-kapak"]})
        a.post(f"/servers/{sid}/emojis", {"name": "kedi", "url": used["emoji"]})
        a.post("/posts", {"content": "x", "media": [used["gönderi"]], "visibility": "friends"})
        a.post("/stories", {"media": used["hikâye"], "text": "", "bg": ""})
        a.post(f"/servers/{sid}/events", {"title": "Film", "starts_at": core.now() + DAY, "cover": used["etkinlik"]})
        a.post(f"/channels/{self.ch}/scheduled", {"at": core.now() + DAY, "attachments": [{"url": used["zamanlı"]}]})
        c = User(self, "can")
        for u in (self.b, c):
            a.post("/friends", {"user_id": u.id})
            u.put(f"/friends/{a.id}")
        group = a.post("/dms", {"user_ids": [self.b.id, c.id]})
        a.patch(f"/dms/{group['id']}", {"icon": used["grup"]})
        self.say(a, f"bak http://localhost{used['metin']} güzel")
        m = self.say(a, f"eski: {used['düzenleme']}")
        a.patch(f"/messages/{m['id']}", {"content": "yeni"})
        orphan, fresh = self.file(), self.file(days=0)
        core.touched.clear()
        self.assertEqual(self.sweep(), 1)
        self.assertEqual({n for n, u in used.items() if not self.exists(u)}, set())
        self.assertFalse(self.exists(orphan))
        self.assertTrue(self.exists(fresh), "yeni yüklenen dosya yazma kutusunda bekliyor olabilir")

    def test_unknown_tables_are_scanned_too(self):
        by_url, by_id = self.file(), self.file()
        db.run("CREATE TABLE gelecek(id INTEGER PRIMARY KEY, veri TEXT, dosya)")
        self.addCleanup(db.run, "DROP TABLE gelecek")
        db.insert("gelecek", id=1, veri=json.dumps({"ic": [{"url": by_url}]}), dosya=by_id[9:])
        core.touched.clear()
        self.sweep()
        self.assertTrue(self.exists(by_url) and self.exists(by_id))

    def test_deleting_message_removes_its_files_at_once(self):
        f, shared, reply = self.file(days=0), self.file(days=0), self.file(self.b, days=0)
        m = self.say(self.a, files=[f, shared])
        self.say(self.b, files=[reply], thread_id=m["id"])
        self.a.patch("/me", {"avatar": shared})
        self.a.delete(f"/messages/{m['id']}")
        self.settle()
        self.assertEqual([self.exists(x) for x in (f, reply, shared)], [False, False, True])

    def test_file_reused_during_the_scan_survives(self):
        """Tarama bittikten sonra, silmeden hemen önce kullanılmaya başlanan dosya."""
        f, scan = self.file(), storage.unreferenced

        def slow(ids):
            left = scan(ids)
            self.assertIn(f[9:], left)
            done.set()
            time.sleep(.3)
            return left

        import threading
        done = threading.Event()
        with mock.patch.object(storage, "unreferenced", slow):
            t = threading.Thread(target=self.sweep)
            t.start()
            done.wait(5)
            self.a.patch("/me", {"avatar": f})
            t.join()
        self.assertTrue(self.exists(f))

    def test_failed_scan_deletes_nothing(self):
        f = self.file()
        m = self.say(self.a, files=[f])
        with mock.patch.object(storage, "unreferenced", side_effect=RuntimeError), self.assertLogs("scord", "ERROR"):
            self.a.delete(f"/messages/{m['id']}")
            self.settle()
        self.assertTrue(self.exists(f))
        self.sweep()
        self.assertFalse(self.exists(f))

    def test_deleted_channel_scheduled_and_half_files(self):
        f, planned = self.file(), self.file()
        c = self.a.post(f"/servers/{self.server['id']}/channels", {"name": "gecici", "kind": "text"})
        self.a.post(f"/channels/{c['id']}/messages", {"attachments": [{"url": f}]})
        self.a.delete(f"/channels/{c['id']}")
        s = self.a.post(f"/channels/{self.ch}/scheduled", {"at": core.now() + DAY, "attachments": [{"url": planned}]})
        self.a.delete(f"/scheduled/{s['id']}")
        self.settle()
        self.assertFalse(self.exists(planned))
        old, new = db.UPLOAD_DIR / "eski.part", db.UPLOAD_DIR / "yeni.part"
        for p in (old, new):
            p.write_bytes(b"x")
        self.addCleanup(new.unlink)
        os.utime(old, (time.time() - 2 * 86400,) * 2)
        self.sweep()
        self.assertEqual((self.exists(f), old.exists(), new.exists()), (False, False, True))

    def test_quota(self):
        with mock.patch.dict(os.environ, {"SCORD_USER_QUOTA_MB": "1"}):
            self.assertEqual(self.a.get("/me/storage"), {"used": 0, "quota": 1 << 20})
            self.file()
            self.assertEqual(self.a.get("/me/storage")["used"], len(PNG))
            db.run("UPDATE uploads SET size=? WHERE user_id=?", (1 << 20) - 50, self.a.id)
            r = self.a.http.post("/api/uploads", content=PNG)
            self.assertEqual((r.status_code, "alanın doldu" in r.json()["detail"]), (413, True))
            self.file(self.b)  # sınır kişi başınadır
