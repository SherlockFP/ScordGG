import json
import unittest

from tests.helpers import ApiTest, User

from scord import db, legacy

PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="
OWNER, MEMBER = legacy.legacy_id("Kağan", "gizliparola"), legacy.legacy_id("Ece", "eceparola")


def msg(id, author, name, text, time, **extra):
    return {"id": id, "type": "chat", "channelId": "ch-genel", "author": name, "authorId": author, "text": text, "time": time, **extra}


ROOMS = {
    "r1": {"room_id": "r1", "name": "Bizim Mekan", "owner_id": OWNER, "invite_code": "ABC123", "icon_url": PNG,
           "channels": [{"id": "ch-genel", "name": "genel", "type": "text"}, {"id": "ch-duyuru", "name": "duyurular", "type": "text", "category": "HABER"},
                        {"id": "ch-ses", "name": "sesli", "type": "voice"}],
           "roles": {"admin": {"name": "Admin", "color": "#ef4444", "hoist": True, "permissions": {}}, "vip": {"name": "Vip", "color": "bozuk"},
                     "member": {"name": "Üye", "permissions": {"screen_share": False}}},
           "channel_permissions": {"ch-duyuru": {"member": {"deny": ["send_messages"]}, "admin": {"allow": ["send_messages"]}}},
           "peer_roles": {OWNER: "admin", MEMBER: "vip"},
           "pinned_messages": [{"id": "m1"}],
           "channel_backgrounds": {"ch-genel": PNG, "ch-duyuru": "https://ornek.com/a.png", "silinmis": PNG, "ch-ses": 5},
           "messages": {"ch-genel": [msg("m1", OWNER, "Kağan", "İlk mesaj", "23:50"), msg("m2", MEMBER, "Ece", "selam", "00:10", replyTo={"messageId": "m1"}),
                                     msg("m3", "id_baskasi", "Misafir", "Bir dosya paylaşıldı.", "09:00", attachment=PNG), "bozuk", {"id": ["x"]},
                                     msg("m4", "id_baskasi", "Misafir", None, None)],
                        "eski-kanal": [msg("m5", MEMBER, "Ece", "kayıp kanal", "10:00")]},
           "community": {"polls": [{"id": "p", "title": "Film?", "options": ["A", "B"], "votes": {MEMBER: 1}, "closed": False, "created_at": 1.75e9}, {"bozuk": 1}],
                         "events": [{"title": "Buluşma", "description": "saat 8", "starts_at": 4e9 - 1, "attendees": []}]}},
    "bozuk1": "metin", "bozuk2": {"name": 5, "roles": [], "channels": "x", "messages": [], "owner_id": None, "pinned_messages": 3},
    "tpl-dev-lab": {"name": "Open Source Lab", "owner_id": "shercord-bot", "messages": {"rules": [msg("s", "shercord-bot", "Guide", "kurallar", "09:00")]}},
}


class LegacyTest(ApiTest):
    @classmethod
    def setUpClass(cls):
        cls.raw = json.dumps(ROOMS)
        db.LEGACY_FILE.write_text(cls.raw)
        cls.addClassCleanup(db.LEGACY_FILE.unlink)
        super().setUpClass()

    def test_id_matches_old_client(self):
        # Beklenen değerler eski JavaScript fonksiyonunun node çıktısıdır
        self.assertEqual(legacy.legacy_id(" Kağan ", "gizliparola"), "id_fcj2j0")
        self.assertEqual(legacy.legacy_id("ada", "🎧parola"), "id_sbqd4a")

    def test_import_and_claim(self):
        self.assertEqual(db.LEGACY_FILE.read_text(), self.raw)
        self.assertEqual([s["name"] for s in db.rows("SELECT name FROM servers ORDER BY id")], ["Bizim Mekan", "Eski sunucu"])
        guest = User(self, "misafir")
        s = guest.post("/invites/ABC123")
        self.assertTrue(s["icon"].startswith("/uploads/"))
        chans = {c["name"]: c for c in s["channels"]}
        self.assertEqual(set(chans), {"genel", "duyurular", "sesli", "eski-kanal"})
        self.assertTrue(chans["genel"]["background"]["url"].startswith("/uploads/"))
        self.assertIsNone(chans["duyurular"]["background"])
        guest.post(f"/channels/{chans['duyurular']['id']}/messages", {"content": "x"}, code=403)
        page = guest.get(f"/channels/{chans['genel']['id']}/messages")["messages"]
        by = {m["content"] or "dosya": m for m in page}
        self.assertEqual(by["selam"]["author"]["name"], "Ece")
        self.assertEqual(by["selam"]["author"]["id"], 0)
        self.assertEqual(by["selam"]["reply_to"]["author"]["name"], "Kağan")
        self.assertTrue(by["İlk mesaj"]["pinned"])
        self.assertEqual(guest.http.get(by["dosya"]["attachments"][0]["url"]).status_code, 200)
        self.assertEqual([m["id"] for m in page], sorted(m["id"] for m in page))
        self.assertLess(by["İlk mesaj"]["created_at"], by["selam"]["created_at"])
        self.assertLess(by["selam"]["created_at"] - by["İlk mesaj"]["created_at"], 3600_000)
        self.assertNotIn(MEMBER, json.dumps(page))  # eski kimlik hesabı almaya yarar, sızmamalı
        poll = by["Film?"]
        self.assertEqual(poll["meta"]["votes"], [[], []])

        wrong = User(self, "Ece")  # aynı ad, başka parola: hiçbir şey almaz
        wrong.get(f"/channels/{chans['genel']['id']}/messages", code=404)

        def register(username, name, password):
            u = User.__new__(User)
            u.http = guest.http.__class__(guest.http.app)
            u.http.portal = guest.http.portal
            u.id = u.post("/auth/register", {"username": username, "name": name, "password": password})["id"]
            return u
        with guest.ws() as w:
            owner = register("kagan", "Kağan", "gizliparola")
            self.assertEqual(w.wait("member_add")["member"]["user"]["id"], owner.id)
        with owner.ws() as w:
            mine = w.ready["servers"][0]
            self.assertEqual((mine["owner_id"], len(mine["my_roles"])), (owner.id, 1))
        ece = register("ece.y", "ece", "eceparola")
        page = ece.get(f"/channels/{chans['genel']['id']}/messages")["messages"]
        by = {m["content"] or "dosya": m for m in page}
        self.assertEqual((by["selam"]["author"]["id"], by["İlk mesaj"]["author"]["id"], by["dosya"]["author"]["id"]), (ece.id, owner.id, 0))
        self.assertEqual(by["Film?"]["meta"]["votes"], [[], [ece.id]])
        self.assertEqual(db.val("SELECT count(*) FROM legacy_members WHERE legacy_id IN (?,?)", OWNER, MEMBER), 0)
        # Bir kez alınan kimlik ikinci kez alınamaz
        thief = register("hirsiz", "Kağan", "gizliparola")
        with thief.ws() as w:
            self.assertEqual(w.ready["servers"], [])

    def test_runs_once(self):
        n = db.val("SELECT count(*) FROM servers")
        db.con.execute("SAVEPOINT t")
        db.run("DELETE FROM servers")
        legacy.import_rooms()
        self.assertEqual(db.val("SELECT count(*) FROM servers"), 0)
        db.con.execute("ROLLBACK TO t")
        db.con.execute("RELEASE t")
        self.assertEqual(db.val("SELECT count(*) FROM servers"), n)


class BrokenFileTest(ApiTest):
    @classmethod
    def setUpClass(cls):
        db.LEGACY_FILE.write_text("{bozuk")
        cls.addClassCleanup(db.LEGACY_FILE.unlink)
        super().setUpClass()

    def test_server_starts(self):
        self.assertEqual(self.http.get("/healthz").json(), {"ok": True, "storage": "disk"})
        self.assertEqual(db.LEGACY_FILE.read_text(), "{bozuk")


if __name__ == "__main__":
    unittest.main()
