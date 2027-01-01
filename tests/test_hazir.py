from tests.helpers import ApiTest, User, core

from scord import server_backup  # noqa: F401  helpers sonrasında: veri klasörünü o seçer

AVATAR, ICON, GLYPH, WALL, COVER = (f"/static/hazir/{k}.svg" for k in ("avatar/kedi", "sunucu/roket", "kanal/oyun", "zemin/kamp", "kapak/uzay"))


class Ready(ApiTest):
    """Hazır çizimler: her alan yalnızca kendi türünün gerçekten var olan dosyalarını kabul eder."""

    def setUp(self):
        super().setUp()
        self.a = User(self, "ayse")

    def test_profile(self):
        me = self.a.patch("/me", {"avatar": AVATAR, "banner": COVER})
        self.assertEqual((me["avatar"], me["banner"]), (AVATAR, COVER))
        for bad in (ICON, WALL, "/static/hazir/avatar/yok.svg", "/static/hazir/avatar/../../logo.svg", "/static/logo.svg", AVATAR + "?a", AVATAR + "#gun", "https://ornek.com" + AVATAR, AVATAR.upper()):
            self.a.patch("/me", {"avatar": bad}, 422)
        self.a.patch("/me", {"banner": AVATAR}, 422)
        self.assertIsNone(self.a.patch("/me", {"avatar": None})["avatar"])

    def test_server_channel_and_backup(self):
        s = self.a.post("/servers", {"name": "S", "template": "bos", "icon": ICON})
        self.assertEqual(s["icon"], ICON)
        self.a.post("/servers", {"name": "S", "icon": AVATAR}, 422)
        self.assertEqual(self.a.patch(f"/servers/{s['id']}", {"banner": COVER})["banner"], COVER)
        ch = f"/channels/{s['channels'][0]['id']}"
        self.assertEqual(self.a.patch(ch, {"icon": GLYPH})["icon"], GLYPH)
        for bad in (ICON, self.a.upload(), "https://ornek.com/a.svg", "/static/hazir/kanal/yok.svg"):
            self.a.patch(ch, {"icon": bad}, 422)
        self.assertEqual(self.a.put(f"{ch}/background", {"url": WALL, "dim": 40})["background"], {"url": WALL, "dim": 40})
        self.a.put(f"{ch}/background", {"url": AVATAR}, 422)
        b = User(self, "berk")
        b.post(f"/invites/{s['invite']}")
        b.patch(ch, {"icon": None}, 403)
        self.assertEqual(self.a.patch(ch, {"topic": "x"})["icon"], GLYPH)
        # yedekten dönünce de durur; yedeğe elle yazılmış başka adres düşer
        data = self.a.get(f"/servers/{s['id']}/backup")
        data["channels"][1]["icon"] = "https://ornek.com/iz.png"
        new = self.a.post("/servers/import", data)["server"]
        self.assertEqual((new["icon"], new["banner"], new["channels"][0]["icon"], new["channels"][0]["background"]["url"], new["channels"][1]["icon"]), (ICON, COVER, GLYPH, WALL, None))
        self.assertIsNone(self.a.patch(ch, {"icon": None})["icon"])

    def test_attachments_stay_uploads_only(self):
        s = self.a.post("/servers", {"name": "S", "template": "bos"})
        text = next(c for c in s["channels"] if c["kind"] == "text")
        self.a.post(f"/channels/{text['id']}/messages", {"content": "x", "attachments": [{"url": AVATAR}]}, 422)
        self.a.post(f"/servers/{s['id']}/emojis", {"name": "kedi", "url": AVATAR}, 422)

    def test_listing_matches_disk(self):
        self.assertEqual({k: len(v) for k, v in core.READY.items()}, {"zemin": 16, "avatar": 40, "sunucu": 24, "kanal": 24, "kapak": 12})
        self.assertEqual(self.http.get(WALL).headers["cache-control"], "public, max-age=86400")
