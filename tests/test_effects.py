"""Mesaj efektleri: yalnızca bilinen adlar saklanır, yağmuru sınırlıdır, fısıltının metni önizlemelere sızmaz."""
import unittest

from tests.test_messages import Base as Room

from scord import core, messages


class Effects(Room):
    def test_stored_and_validated(self):
        m = self.send(self.ali, "yaşasın", effect="konfeti", nonce="e1")
        self.assertEqual(m["meta"], {"effect": "konfeti"})
        self.assertEqual(self.history(self.owner)["messages"][-1]["meta"], {"effect": "konfeti"})
        self.assertEqual(self.send(self.ali, "düz")["meta"], {})
        for bad in ("patlama", "", 5, {"a": 1}):
            self.send(self.ali, "x", code=422, effect=bad)
        self.send(self.dis, "x", code=404, effect="kar")
        self.assertEqual(self.send(self.ali, "yaşasın!", effect="konfeti", nonce="e1")["id"], m["id"])  # aynı istek ikinci kez sayılmaz
        edited = self.ali.patch(f"/messages/{m['id']}", {"content": "yaşasın!"})
        self.assertEqual(edited["meta"], {"effect": "konfeti"})

    def test_limit(self):
        for i in range(6):
            self.ali.post(f"/channels/{self.ch}/messages", {"content": str(i), "effect": "kalp"})
        core._hits.pop(f"msg:{self.ali.id}")
        self.ali.post(f"/channels/{self.ch}/messages", {"content": "7", "effect": "kalp"}, 429)
        self.ali.post(f"/channels/{self.ch}/messages", {"content": "efektsiz yazmak serbest"})

    def test_whisper_stays_out_of_previews(self):
        m = self.send(self.ali, f"<@{self.owner.id}> hediyen dolapta", effect="fisilti")
        self.assertEqual(self.owner.get("/notifications")["items"][0]["data"]["text"], messages.WHISPER)
        self.assertEqual(self.send(self.owner, "gördüm", reply_to=m["id"])["reply_to"]["content"], "Fısıltı")
        from scord import db, saved
        self.assertEqual(saved.preview(db.one("SELECT * FROM messages WHERE id=?", m["id"])), "Fısıltı")


del Room
if __name__ == "__main__":
    unittest.main()
