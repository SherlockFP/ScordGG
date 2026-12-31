from tests.helpers import ApiTest, User

from scord import automod, core, db


class AutomodTest(ApiTest):
    def setUp(self):
        super().setUp()
        self.owner, self.u = User(self), User(self)
        s = self.owner.post("/servers", {"name": "Korumalı"})
        self.sid, self.cid = s["id"], s["channels"][0]["id"]
        self.u.post(f"/invites/{s['invite']}")

    def rules(self, **kw):
        return self.owner.put(f"/servers/{self.sid}/automod", kw)

    def say(self, content, code=200, who=None):
        core._hits.clear()
        return (who or self.u).post(f"/channels/{self.cid}/messages", {"content": content}, code)

    def test_words_are_turkish_aware_and_whole(self):
        self.rules(words=["Kötü", "SIKICI", "salak*", "iki  kelime"])
        for bad in ("çok KÖTÜ.", "k**öt**ü", "kötü_söz", "sıkıcı!", "SIKICI", "salaklar", "bu iki\nkelime", "kö\u200btü"):
            self.say(bad, 403)
        for good in ("kötülük etme", "sikici", "kotu", "ikikelime"):
            self.say(good)
        self.assertTrue(automod.bad_word("İYİ", ["iyi"]))
        self.assertFalse(automod.bad_word("şık", ["sık"]))

    def test_edit_poll_and_exempt_owner(self):
        self.rules(words=["yasak"])
        m = self.say("temiz")
        self.assertIn("yasaklı", self.u.patch(f"/messages/{m['id']}", {"content": "yasak"}, 403)["detail"])
        self.u.post(f"/channels/{self.cid}/polls", {"question": "Soru", "options": ["yasak", "b"]}, 403)
        self.say("yasak", who=self.owner)

    def test_links_and_allowed_domains(self):
        self.rules(links=True, domains=["https://www.Youtube.com/x", "ornek.com"])
        self.assertEqual(self.owner.get(f"/servers/{self.sid}/automod")["domains"], ["youtube.com", "ornek.com"])
        for ok in ("https://youtube.com/watch", "bak https://m.youtube.com/a", "bağlantı yok ornek.net"):
            self.say(ok)
        for bad in ("https://kotu.com", "https://ornek.com@kotu.com", "https://kotu.com\\@ornek.com", "HTTPS://KOTUornek.com", "https://ornek.com https://kotu.com", "https://ornek.com.kotu.com"):
            self.say(bad, 403)
        self.owner.put(f"/servers/{self.sid}/automod", {"domains": ["a b"]}, 422)
        self.owner.put(f"/servers/{self.sid}/automod", {"domains": ["http://["]}, 422)

    def test_invites(self):
        other = self.owner.post("/servers", {"name": "Öteki"})["invite"]
        own = self.owner.get(f"/invites/{other}") and db.val("SELECT invite FROM servers WHERE id=?", self.sid)
        self.rules(invites=True)
        for bad in (f"http://x.com/i/{other}", f"http://x.com/#/davet/{other}", f"http://x.com/i/%{ord(other[0]):02x}{other[1:]}", "discord.gg/abc"):
            self.say(bad, 403)
        self.say(f"http://x.com/i/{own}")
        self.say("http://imgur.com/i/abcdefgh")

    def test_burst_counts_whole_server_and_mentions(self):
        self.rules(burst=2, mentions=2)
        self.say("<@1> <@2> <@3>", 403)
        self.say("<@1> <@2> <@1>")
        self.say("iki")
        self.say("üç", 403)
        core._hits.clear()
        self.u.post(f"/channels/{self.cid}/roll", {"type": "coin"}, 403)
        self.say("sınırsız", who=self.owner)

    def test_timeout_and_audit(self):
        self.rules(words=["yasak"], timeout=10)
        self.assertIn("10 dakika", self.say("yasak elma", 403)["detail"])
        self.assertIn("yetkin yok", self.say("merhaba", 403)["detail"])
        self.assertGreater(core.member(self.sid, self.u.id)["timeout_until"], core.now())
        log = self.owner.get(f"/servers/{self.sid}/audit")[0]
        self.assertEqual((log["actor"]["id"], log["action"]), (self.u.id, "Otomatik korumaya takıldı"))
        self.assertIn("yasak elma", log["detail"])

    def test_only_managers_configure(self):
        self.u.get(f"/servers/{self.sid}/automod", 403)
        self.u.put(f"/servers/{self.sid}/automod", {}, 403)
        User(self).get(f"/servers/{self.sid}/automod", 404)
        for bad in ({"words": ["*"]}, {"words": ["a"]}, {"words": ["a*b"]}, {"burst": 99}, {"timeout": -1}):
            self.owner.put(f"/servers/{self.sid}/automod", bad, 422)
