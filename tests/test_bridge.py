"""Discord köprüsü, baştan sona sahte bir Discord'a karşı (fake_discord.py)."""
import os
import time
from unittest import mock

from tests.helpers import ApiTest, User
from tests.fake_discord import ADA, APP, CAN, DUYURU, GENEL, GUILD, TOKEN, Fake, attach

from scord import bridge, core, db, hub  # noqa: E402
from scord.app import app  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402


def until(fn, seconds=12):
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        if got := fn():
            return got
        time.sleep(.03)
    raise AssertionError(f"Beklenen olmadı: {fn.__code__.co_consts}")


class Off(ApiTest):
    def test_no_token(self):
        ada = User(self)
        sid = ada.post("/servers", {"name": "Ev", "template": "bos"})["id"]
        d = ada.get(f"/servers/{sid}/discord")
        self.assertEqual((d["state"], d["invite"], d["links"]), ("kapali", None, []))
        ch = ada.get(f"/servers/{sid}/members") and db.val("SELECT id FROM channels WHERE server_id=? AND kind='text'", sid)
        ada.post(f"/servers/{sid}/discord/code", {"channel_id": ch}, 409)
        ada.post(f"/channels/{ch}/messages", {"content": "selam"})
        self.assertFalse(bridge._pumps)


class Bridge(ApiTest):
    @classmethod
    def setUpClass(cls):
        env = mock.patch.dict(os.environ, {"SCORD_DISCORD_TOKEN": TOKEN})
        env.start()
        cls.addClassCleanup(env.stop)
        cls.fake = Fake().start()
        cls.addClassCleanup(cls.fake.stop)
        attach(bridge, cls.fake)
        super().setUpClass()

    def setUp(self):
        super().setUp()
        f = self.fake
        f.token, f.content_intent, f.can_hook, f.limited, f.swallow, f.down = TOKEN, True, True, 0, 0, False
        until(lambda: bridge.G.state == "bagli" and int(GUILD) in bridge.guilds)
        db.run("DELETE FROM bridges")
        bridge._reload()
        f.messages.clear()
        f.hooks.clear()
        self.ada, self.bora = User(self, "Ada"), User(self, "Bora")
        s = self.ada.post("/servers", {"name": "Ev", "template": "bos"})
        self.sid, self.ch = s["id"], next(c["id"] for c in s["channels"] if c["kind"] == "text")
        self.bora.post(f"/invites/{s['invite']}")
        self.url = f"/servers/{self.sid}/discord"

    def link(self, ch=None, channel=GENEL):
        code = self.ada.post(f"{self.url}/code", {"channel_id": ch or self.ch})["code"]
        said = self.slash(code, channel=channel)
        self.assertIn("Bağlandı", said)
        until(lambda: db.val("SELECT cursor FROM bridges WHERE channel_id=?", ch or self.ch))

    def slash(self, value, **more):
        tok = self.fake.slash(value, **more)
        return until(lambda: self.fake.replies[tok])

    def history(self, user=None, **q):
        return (user or self.ada).get(f"/channels/{self.ch}/messages" + (f"?thread={q['thread']}" if q else ""))["messages"]

    def came(self, content):
        return until(lambda: next((m for m in self.history() if m["content"] == content), None))

    def went(self, content):
        return until(lambda: next((m for m in self.fake.hooked() if m["content"] == content), None))

    def test_discord_never_pings(self):
        """Takma ad, rol, anket ve konu adı da SCORD'da birini çağıramaz."""
        self.link()
        tag = f"<@{self.bora.id}>"
        self.fake.say("bir <@77>", mentions=[{"id": "77", "username": "x", "member": {"nick": f"{tag} @everyone"}}])
        self.fake.say("", poll={"question": {"text": f"iki {tag} @here"}})
        for word in ("bir", "iki"):
            m = until(lambda: next((m for m in self.history() if word in m["content"].split()), None))
            self.assertNotRegex(m["content"], r"<@\d|@(everyone|here)")

    # ── Bağlama ──
    def test_linking_needs_both_sides(self):
        self.bora.get(self.url, 403)
        self.bora.post(f"{self.url}/code", {"channel_id": self.ch}, 403)
        d = self.ada.get(self.url)
        self.assertIn(f"client_id={APP}", d["invite"])
        self.assertIn("permissions=536937536", d["invite"])  # yalnızca gereken dört izin
        code = self.ada.post(f"{self.url}/code", {"channel_id": self.ch})["code"]
        self.assertIn("yetkin olmalı", self.slash(code, perms=1 << 11))
        self.assertIn("geçersiz", self.slash("YANLISKD"))
        self.assertIn("Webhook'ları Yönet", self.slash(code, app=1 << 10 | 1 << 16 | 1 << 6))
        self.assertIn("yazı ve duyuru", self.slash(code, kind=11))
        self.assertEqual(self.ada.get(self.url)["links"], [])
        self.assertIn("Bağlandı", self.slash(code))
        self.assertIn("geçersiz", self.slash(code, channel=DUYURU))  # kod tek kullanımlık
        link = self.ada.get(self.url)["links"][0]
        self.assertEqual((link["guild"], link["channel"], link["paused"], link["error"]), ("Oyun Gecesi", "genel-sohbet", False, ""))
        self.assertNotIn("token", str(link))
        self.assertIn("artık SCORD'daki", self.fake.hooked()[0]["content"])  # Discord'dakilere haber
        self.ada.post(f"{self.url}/code", {"channel_id": self.ch}, 409)
        self.assertEqual(next(c for s in [self.bora] for c in self._channels(s) if c["id"] == self.ch)["discord"], {"guild": "Oyun Gecesi", "name": "genel-sohbet", "paused": False})
        self.assertEqual(len(self.fake.commands), 1)

    def _channels(self, user):
        with user.ws() as ws:
            return next(s for s in ws.ready["servers"] if s["id"] == self.sid)["channels"]

    def test_demoted_manager_code_dies(self):
        code = self.ada.post(f"{self.url}/code", {"channel_id": self.ch})["code"]
        db.update("servers", self.sid, owner_id=self.bora.id)
        self.assertIn("artık geçerli değil", self.slash(code))

    def test_backfill(self):
        for i in range(40):
            self.fake.say(f"eski {i}", ago=(50 - i) * 60_000, quiet=True)
        self.link()
        got = self.history()
        self.assertEqual([m["content"] for m in got if m["kind"] == "text"], [f"eski {i}" for i in range(10, 40)])
        self.assertLess(abs(got[0]["created_at"] - (core.now() - 40 * 60_000)), 5000)  # kendi zamanında
        self.assertEqual(got[-1]["kind"], "system")
        self.assertEqual(len([m for m in self.fake.messages.values() if m.get("webhook_id")]), 1)  # hiçbiri geri dönmedi

    # ── Discord → SCORD ──
    def test_from_discord(self):
        emoji = self.ada.post(f"/servers/{self.sid}/emojis", {"name": "kopus", "url": self.ada.upload()})
        self.link()
        with self.bora.ws() as ws:
            d = self.fake.say(f"selam <@{CAN}> <@&500> <#{GENEL}> <#{DUYURU}> <:kopus:400> <a:yok:401> @everyone <https://a.com/b>", mentions=[self.fake.user(CAN)])
            m = ws.wait("message")["message"]
        mid = db.val("SELECT id FROM emojis WHERE name='kopus' AND server_id=?", self.sid)
        self.assertEqual(m["content"], f"selam @can @Kaptan <#{self.ch}> #duyurular <:kopus:{mid}> :yok: @\u200beveryone https://a.com/b", emoji)
        self.assertEqual({k: m["author"][k] for k in ("id", "name", "discord", "avatar")}, {"id": 0, "name": "Ada Discord", "discord": True, "avatar": f"/api/discord/avatars/{ADA}/0123456789abcdef0123456789abcdef"})
        self.assertEqual(self.bora.get("/notifications")["items"], [])
        r = self.fake.say("yanıt", CAN, type=19, message_reference={"message_id": d["id"]})
        self.assertEqual(self.came("yanıt")["reply_to"]["author"]["name"], "Ada Discord")
        self.fake.edit(r["id"], "yanıt 2")
        self.assertTrue(self.came("yanıt 2")["edited_at"])
        self.fake.react(d["id"], "👍")
        self.fake.react(d["id"], "👍", CAN)
        got = until(lambda: next((m for m in self.history() if m["id"] == m["id"] and m["reactions"] and m["reactions"][0].get("discord") == 2), None))
        self.assertEqual(got["reactions"], [{"emoji": "👍", "users": [], "discord": 2}])
        self.fake.react(d["id"], "👍", CAN, False)
        until(lambda: self.history()[-2]["reactions"][0]["discord"] == 1)
        self.fake.delete(d["id"])
        until(lambda: self.came("yanıt 2")["reply_to"].get("deleted"))
        self.assertEqual(len(self.fake.hooked()), 1)  # döngü yok

    def test_automod_and_odd_kinds(self):
        self.ada.put(f"/servers/{self.sid}/automod", {"words": ["patates"]})
        self.link()
        self.fake.say("patates satılır")
        self.fake.say("üye katıldı", type=7)
        self.fake.say("", embeds=[{"title": "Başlık", "description": "Açıklama"}], author=CAN)
        self.came("**Başlık**\nAçıklama")
        self.assertEqual([m["content"] for m in self.history() if m["kind"] == "text"], ["**Başlık**\nAçıklama"])

    def test_files(self):
        self.link()
        file = lambda name, kind: {"id": "1", "filename": name, "size": 70, "content_type": kind, "url": f"{self.fake.url}/cdn/{name}", "width": 1, "height": 1}  # noqa: E731
        self.fake.say("", attachments=[file("a.png", "image/png"), file("b.zip", "application/zip")])
        m = until(lambda: next((m for m in self.history() if m["attachments"]), None))
        a, b = m["attachments"]
        self.assertEqual((a["type"], a["w"], b["type"], b["name"]), ("image/png", 1, "application/octet-stream", "b.zip"))
        self.assertEqual(self.ada.get(f"/channels/{self.ch}/media")["items"][0]["author"]["name"], "Ada Discord")
        r = self.bora.http.get(a["url"])
        self.assertEqual((r.status_code, r.headers["content-type"]), (200, "image/png"))
        self.assertEqual(self.bora.http.get(b["url"], follow_redirects=False).headers["location"], f"{self.fake.url}/cdn/b.zip")
        self.assertEqual(User(self, "Yabanci").http.get(a["url"]).status_code, 404)
        self.assertEqual(self.bora.http.get(f"/api/discord/avatars/{ADA}/0123456789abcdef0123456789abcdef").status_code, 200)
        self.assertEqual(self.bora.http.get(f"/api/discord/avatars/{ADA}/..%2f..%2fx").status_code, 404)
        self.assertEqual(TestClient(app).get(a["url"]).status_code, 401)

    def test_threads(self):
        self.link()
        root = self.fake.say("konu açalım")
        mine = self.came("konu açalım")
        t = {"id": root["id"], "type": 11, "name": "harita", "parent_id": GENEL, "guild_id": GUILD}
        self.fake.emit("THREAD_CREATE", t)
        self.fake.say("konunun içi", channel=root["id"])
        until(lambda: [m["content"] for m in self.history(thread=mine["id"])] == ["konunun içi"])
        self.bora.post(f"/channels/{self.ch}/messages", {"content": "ben de", "thread_id": mine["id"]})
        self.assertEqual(self.went("ben de")["channel_id"], root["id"])
        self.fake.emit("THREAD_CREATE", t | {"id": "123", "name": "gizli", "type": 12})
        self.fake.emit("THREAD_CREATE", t | {"id": "124", "name": "ayrı"})
        self.fake.say("özel", channel="123")
        self.fake.say("ayrı konu", channel="124")
        self.came("**Konu: ayrı**\nayrı konu")
        self.assertFalse(any("özel" in m["content"] for m in self.history()))
        self.fake.delete(root["id"])  # altında SCORD'dan yazılmış yanıt var: konu durur
        self.came("*Bu mesaj Discord'da silindi.*")
        self.assertEqual(len(self.history(thread=mine["id"])), 2)

    # ── SCORD → Discord ──
    def test_to_discord(self):
        secret = self.ada.post(f"/servers/{self.sid}/channels", {"name": "gizli-plan", "kind": "text"})["id"]
        role = self.ada.post(f"/servers/{self.sid}/roles", {"name": "Patron", "color": "#ff0000", "perms": 0, "hoist": False})["id"]
        self.ada.patch(f"/channels/{secret}", {"view_roles": [role], "name": "gizli-plan"})
        self.link()
        m = self.bora.post(f"/channels/{self.ch}/messages", {"content": f"selam <@{self.ada.id}> <#{secret}> <#{self.ch}> <:kopus:12> <:yok:13> @everyone"})
        sent = self.went(f"selam @Ada #kanal <#{GENEL}> <:kopus:400> :yok: @everyone")
        self.assertEqual(sent["author"]["username"], "Bora · SCORD")
        ours = self.ada.post(f"/channels/{self.ch}/messages", {"content": "olur", "reply_to": m["id"]})
        self.assertTrue(until(lambda: next((x for x in self.fake.hooked() if x["content"].endswith("olur")), None))["content"].startswith("-# ↪ [Bora: selam"))
        self.bora.patch(f"/messages/{m['id']}", {"content": "değişti"})
        until(lambda: self.fake.messages[sent["id"]]["content"] == "değişti")
        self.ada.put(f"/messages/{m['id']}/reactions/🎉")
        self.bora.put(f"/messages/{m['id']}/reactions/🎉")
        until(lambda: db.one("SELECT 1 FROM bridge_reactions WHERE message_id=? AND user_id=0", m["id"]))
        puts = [c for c in self.fake.calls if c[0] == "PUT" and sent["id"] in c[1]]
        self.assertEqual(len(puts), 1)
        self.assertNotIn("discord", self.ada.get(f"/channels/{self.ch}/messages")["messages"][-2]["reactions"][0])
        self.fake.delete(until(lambda: next(x["id"] for x in self.fake.hooked() if x["content"].endswith("olur"))))  # Discord yetkilisi SCORD'dakini silemez
        self.bora.delete(f"/messages/{m['id']}")
        until(lambda: sent["id"] not in self.fake.messages)
        self.assertIn(ours["id"], [x["id"] for x in self.history()])

    def test_names_files_long(self):
        self.ada.patch("/me", {"name": "Discord @Clyde"})
        self.link()
        file = self.ada.upload("image/png")
        self.ada.post(f"/channels/{self.ch}/messages", {"content": "a" * 3000, "attachments": [{"url": file}]})
        m = until(lambda: next((m for m in self.fake.hooked() if "aaa" in m["content"]), None))
        self.assertEqual(len(m["content"]), 2000)
        self.assertTrue(m["content"].endswith(f"*(devamı SCORD'da)*\nhttp://testserver{file}"))
        self.assertEqual(m["author"]["username"], "D.iscord C.lyde · SCORD")
        self.ada.post(f"/channels/{self.ch}/messages", {"content": "sürpriz", "effect": "fisilti"})
        self.went("||sürpriz||")

    # ── Dayanıklılık ──
    def test_rate_limit_and_order(self):
        self.link()
        self.fake.limited = 3
        for i in range(8):
            self.ada.post(f"/channels/{self.ch}/messages", {"content": f"sıra {i}"})
        until(lambda: len(self.fake.hooked()) == 9)
        self.assertEqual([m["content"] for m in self.fake.hooked()[1:]], [f"sıra {i}" for i in range(8)])

    def test_lost_answer_is_not_sent_twice(self):
        self.link()
        self.fake.swallow = 1  # Discord yazdı, yanıtı kayboldu
        m = self.ada.post(f"/channels/{self.ch}/messages", {"content": "bir kez"})
        until(lambda: db.one("SELECT 1 FROM bridge_messages WHERE message_id=?", m["id"]))
        self.ada.post(f"/channels/{self.ch}/messages", {"content": "sonraki"})
        self.went("sonraki")
        self.assertEqual(len([x for x in self.fake.hooked() if x["content"] == "bir kez"]), 1)

    def test_resume_and_reidentify(self):
        self.link()
        resumes, starts = self.fake.resumes, self.fake.identifies
        until(lambda: self.fake.beats)
        self.fake.drop(7)
        until(lambda: self.fake.resumes == resumes + 1 and bridge.G.state == "bagli")
        self.assertEqual(self.fake.identifies, starts)
        self.fake.say("resume sonrası")
        self.came("resume sonrası")
        gone = self.fake.say("kopuşta silinecek")
        self.came("kopuşta silinecek")
        self.fake.session = "baska"  # oturum düştü: kaçanlar son mesajlardan tamamlanır
        self.fake.drop()
        until(lambda: not self.fake.sockets)
        self.fake.say("kopukken yazıldı", quiet=True)
        self.fake.delete(gone["id"], quiet=True)
        until(lambda: self.fake.identifies > starts, 20)
        self.came("kopukken yazıldı")
        texts = [m["content"] for m in self.history() if m["kind"] == "text"]
        self.assertEqual(texts, ["resume sonrası", "kopukken yazıldı"])

    def test_restart(self):
        """Sunucu kapalıyken iki tarafta olanlar açılınca bir kez işlenir."""
        self.link()
        a = self.ada.post(f"/channels/{self.ch}/messages", {"content": "önce"})
        sent = self.went("önce")
        until(lambda: db.val("SELECT sent FROM bridges WHERE channel_id=?", self.ch) == a["id"])
        hooked = len(self.fake.hooked())
        self.http.__exit__(None, None, None)
        self.fake.say("uykuda", quiet=True)
        db.insert("messages", id=core.new_id(), channel_id=self.ch, author_id=self.ada.id, content="yarım kalan")
        db.update("messages", a["id"], content="önce, düzeltildi", edited_at=core.now())
        type(self).http = TestClient(app)
        self.http.__enter__()
        for u in (self.ada, self.bora):
            u.http.portal = self.http.portal
        self.came("uykuda")
        self.went("yarım kalan")
        until(lambda: self.fake.messages[sent["id"]]["content"] == "önce, düzeltildi")
        self.assertEqual(len(self.fake.hooked()), hooked + 1)
        self.assertEqual(len([m for m in self.history() if m["content"] == "uykuda"]), 1)

    def test_webhook_deleted_and_no_permission(self):
        self.link()
        self.fake.hooks.clear()
        self.ada.post(f"/channels/{self.ch}/messages", {"content": "yeni webhook"})
        self.went("yeni webhook")
        self.fake.hooks.clear()
        self.fake.can_hook = False
        self.ada.post(f"/channels/{self.ch}/messages", {"content": "takılan"})
        self.assertIn("izin vermiyor", until(lambda: self.ada.get(self.url)["links"][0]["error"]))
        calls = len(self.fake.calls)
        self.ada.post(f"/channels/{self.ch}/messages", {"content": "arkadaki"})
        time.sleep(.3)
        self.assertEqual(len(self.fake.calls), calls)  # hatalı köprü Discord'u yormaz
        self.fake.can_hook = True
        self.ada.patch(f"{self.url}/{self.ch}", {"paused": False})
        self.went("arkadaki")
        self.went("takılan")

    # ── Duraklatma, kaldırma ──
    def test_pause(self):
        self.link()
        self.bora.patch(f"{self.url}/{self.ch}", {"paused": True}, 403)
        self.ada.patch(f"{self.url}/{self.ch}", {"paused": True})
        self.ada.post(f"/channels/{self.ch}/messages", {"content": "bizde kalsın"})
        self.fake.say("onlarda kalsın")
        time.sleep(.3)
        self.ada.patch(f"{self.url}/{self.ch}", {"paused": False})
        self.ada.post(f"/channels/{self.ch}/messages", {"content": "devam"})
        self.fake.say("tamam")
        self.went("devam")
        self.came("tamam")
        self.assertFalse([m for m in self.fake.hooked() if m["content"] == "bizde kalsın"])
        self.assertFalse([m for m in self.history() if m["content"] == "onlarda kalsın"])

    def test_unlink_from_both_sides(self):
        self.link()
        self.fake.say("merhaba")
        self.came("merhaba")
        self.ada.delete(f"{self.url}/{self.ch}")
        until(lambda: not self.fake.hooks)
        self.assertEqual(db.val("SELECT count(*) FROM bridge_messages"), 0)
        self.assertIn("kapatıldı", self.fake.hooked()[-1]["content"])
        self.came("merhaba")  # gelen mesaj kalır
        self.link()
        self.assertIn("yetkin olmalı", self.slash("kapat", perms=0))
        self.assertEqual(self.slash("kapat"), "Köprü kapatıldı.")
        self.assertEqual(self.ada.get(self.url)["links"], [])

    def test_structure(self):
        self.ada.get(f"{self.url}/structure/{GUILD}", 404)  # önce orada bir yetkili onay vermeli
        self.link()
        got = self.ada.get(f"{self.url}/structure/{GUILD}")
        self.assertEqual([(c["kind"], c["name"], c["category"]) for c in got], [("text", "genel-sohbet", "Sohbet"), ("text", "duyurular", "Sohbet"), ("voice", "Lobi", "Sohbet")])
        self.assertNotIn("gizli", str(got))
        here = self.fake.guild()["channels"][1]
        self.fake.emit("CHANNEL_UPDATE", here | {"guild_id": GUILD, "name": "___hidden___", "flags": 1 << 17})
        self.assertIn("göremiyor", until(lambda: self.ada.get(self.url)["links"][0]["error"]))
        self.fake.emit("CHANNEL_UPDATE", here | {"guild_id": GUILD, "name": "yeni-ad"})
        until(lambda: self.ada.get(self.url)["links"][0]["channel"] == "yeni-ad")
        self.assertEqual(self.ada.get(self.url)["links"][0]["error"], "")
        self.fake.emit("CHANNEL_UPDATE", here | {"guild_id": GUILD})
        until(lambda: self.ada.get(self.url)["links"][0]["channel"] == "genel-sohbet")
        self.bora.post(f"{self.url}/structure/{GUILD}", code=403)
        self.assertEqual(self.ada.post(f"{self.url}/structure/{GUILD}"), {"created": 3})
        self.assertEqual(self.ada.post(f"{self.url}/structure/{GUILD}"), {"created": 0})

    def test_bad_intent(self):
        """Message Content Intent kapalıysa neden söylenir; anahtar hiçbir yerde görünmez."""
        self.fake.content_intent, self.fake.session = False, "baska"
        with self.assertLogs("scord", "ERROR") as logs:
            self.fake.drop()
            until(lambda: bridge.G.state == "niyet", 20)
        self.assertEqual(self.ada.get(self.url)["state"], "niyet")
        self.assertNotIn(TOKEN, str(logs.output))
        self.fake.content_intent = True
        until(lambda: bridge.G.state == "bagli", 30)


del ApiTest, hub
