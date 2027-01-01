"""Canlı demo botları: kurulum, etiketler, dürüstlük, tempo, temizlik, yapay zekâ ve yedek."""
import json
import os
import tempfile
import threading
import time
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from unittest import mock

from tests.helpers import ApiTest, User

from scord import bots, cloud, core, db, hub, servers

CAST = [{"key": k, "name": k.title(), "username": f"{k}_bot", "servers": ["meydan", "oyun", "kod"], "bio": "botum", "pronouns": "", "status_text": "buradayım", "status_emoji": "🙂",
         "traits": "sakin", "style": "kısa", "hours": "her"} for k in ("ada", "bora", "cem", "derya")]
KINDS = ("acil", "selam", "nasilsin", "soru", "tesekkur", "gulme", "uzgun", "bot_musun", "veda", "genel")


def made_scenes(server, n):
    chans = list(bots.SERVERS[server]["channels"])
    return [{"id": f"{server}-1-{i}", "ch": chans[i % len(chans)], "when": "her", "m": [
        {"by": "ada", "t": f"{server} sahne {i} başlıyor @{{bora}}"}, {"by": "bora", "t": f"{i} numaralı cevap burada", "r": 0, "re": [["😂", 3]]},
        {"by": "cem", "t": f"araya {i} kere girdim", "gap": 20}, {"by": "ada", "t": f"tamam {i} bitti"}]} for i in range(n)]


class Fake(BaseHTTPRequestHandler):
    """OpenAI uyumlu uç: istekleri saklar, answer'ı döndürür."""
    seen, answer, code = [], "merhaba", 200

    def do_POST(self):
        Fake.seen.append((dict(self.headers), json.loads(self.rfile.read(int(self.headers["Content-Length"])))))
        body = json.dumps({"choices": [{"message": {"content": Fake.answer}}]}).encode()
        self.send_response(Fake.code)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *_): pass


class BotTest(ApiTest):
    scenes = 20

    @classmethod
    def setUpClass(cls):
        tmp = tempfile.TemporaryDirectory()
        cls.addClassCleanup(tmp.cleanup)
        data = Path(tmp.name)
        (data / "scenes").mkdir()
        (data / "cast.json").write_text(json.dumps(CAST))
        (data / "crowd.json").write_text(json.dumps({"first": [f"Ad{chr(97 + i % 26)}{chr(97 + i // 26)}" for i in range(160)], "last": [f"Soyad{chr(97 + i % 26)}{chr(97 + i // 26)}" for i in range(220)],
                                                     "bios": ["bio"], "statuses": [["☕", "çay"]]}))
        (data / "replies.json").write_text(json.dumps({k: [f"{k} {i} {{ad}}" if k != "bot_musun" else f"evet botum {i}" for i in range(5)] for k in KINDS}))
        for s in bots.SERVERS:
            (data / "scenes" / f"{s}-1.jsonl").write_text("\n".join(map(json.dumps, made_scenes(s, cls.scenes) + [
                {"id": f"{s}-yalan", "ch": "genel", "when": "her", "m": [{"by": "ada", "t": "ben bot değilim"}, {"by": "cem", "t": "peki"}]}])))

        async def idle(): pass  # zamanı testler ilerletir
        for patch in (mock.patch.object(bots, "DATA", data), mock.patch.object(bots, "ticker", idle), mock.patch.dict(os.environ, {"SCORD_BOTS": "1"})):
            patch.start()
            cls.addClassCleanup(patch.stop)
        cls.addClassCleanup(lambda: (hub.bots.clear(), hub.demo.clear(), setattr(bots, "running", False)))
        super().setUpClass()
        cls.sid = {k: s for s, k in hub.demo.items()}

    def loop(self, fn, *args):
        return self.http.portal.call(fn, *args)

    def run_for(self, seconds, until=None):
        """Motoru sanal saatle çalıştırır; until doğru olunca durur."""
        def go():
            for _ in range(int(seconds * 2)):
                bots.advance(.5)
                while bots.step():
                    core._hits.clear()
                if until and until():
                    return True
            return False
        return self.loop(go)

    def channel(self, key, name="genel"):
        return db.val("SELECT id FROM channels WHERE server_id=? AND name=?", self.sid[key], name)

    def said(self, cid, after=0):
        return [r[0] for r in db.rows("SELECT content FROM messages WHERE channel_id=? AND id>? AND author_id IN (SELECT user_id FROM bots) ORDER BY id", cid, after)]


class SetupTest(BotTest):
    def test_seed(self):
        self.assertEqual(db.val("SELECT count(*) FROM bots"), 1000)
        for key, size in (("meydan", 1000), ("oyun", 240), ("kod", 120)):
            self.assertEqual(db.val("SELECT count(*) FROM members WHERE server_id=? AND user_id IN (SELECT user_id FROM bots)", self.sid[key]), size)
            chans = [r[0] for r in db.rows("SELECT name FROM channels WHERE server_id=? AND kind='text' ORDER BY position", self.sid[key])]
            self.assertEqual(chans, ["hakkında", *bots.SERVERS[key]["channels"]])
            self.assertEqual(db.val("SELECT count(*) FROM channels WHERE server_id=? AND kind='voice'", self.sid[key]), 2)
        self.assertFalse(db.rows("SELECT 1 FROM users u JOIN bots b ON b.user_id=u.id WHERE u.username NOT LIKE '%\\_bot' ESCAPE '\\' OR length(u.username)>24"))
        past = db.rows("SELECT m.id, m.reply_to, m.channel_id FROM messages m JOIN channels c ON c.id=m.channel_id WHERE c.name<>'hakkında'")
        self.assertTrue(past)
        self.assertLessEqual(len(past), 3 * self.scenes * .12 * 4)
        self.assertTrue(all(core.now() - 37 * 3600_000 < core.id_time(m["id"]) <= core.now() and (m["reply_to"] or 0) < m["id"] for m in past))
        self.assertFalse(db.rows("SELECT 1 FROM messages WHERE content LIKE '%bot değilim%' OR content LIKE '%@{%'"))
        about = " ".join(self.said(self.channel("kod", "hakkında")))
        self.assertIn("bottur", about)
        self.assertIn("yapay zekâ sağlayıcısına", about)
        # ikinci açılış yeniden kurmaz; silinen sunucu geri gelmez
        self.loop(servers.delete_server, self.sid["oyun"])
        self.loop(bots.start)
        self.assertEqual(sorted(hub.demo.values()), ["kod", "meydan"])
        self.assertEqual(db.val("SELECT count(*) FROM bots"), 1000)

    def test_labels_and_limits(self):
        u, real = User(self), User(self)
        mine = real.post("/servers", {"name": "Gerçek"})
        real.patch(f"/servers/{mine['id']}", {"public": True})
        found = u.get("/discover")
        self.assertEqual(found[0]["name"], "Gerçek")
        self.assertNotIn("demo", found[0])
        demo = next(s for s in found if s["id"] == self.sid["meydan"])
        self.assertEqual((demo["demo"], demo["bots"], demo["member_count"], demo["online"]), (True, 1000, 0, 0))
        joined = u.post(f"/servers/{demo['id']}/join")
        self.assertEqual((joined["demo"], joined["bots"], joined["member_count"]), (True, 1000, 1))
        people = u.get(f"/servers/{demo['id']}/members")
        self.assertEqual(sum(bool(p["user"].get("bot")) for p in people), 1000)
        self.assertNotIn("bot", next(p["user"] for p in people if p["user"]["id"] == u.id))
        awake = sum(p["user"]["status"] != "offline" for p in people if p["user"].get("bot"))
        self.assertTrue(100 < awake < 320, awake)
        ada = bots._ids["ada"]
        self.assertTrue(u.get(f"/users/{ada}")["bot"])
        self.assertEqual(u.get("/users/find?q=ada"), [])
        self.assertEqual(u.get("/friends/suggestions"), [])
        for path, body in (("/friends", {"username": "ada_bot"}), ("/friends", {"user_id": ada}), ("/dms", {"user_ids": [ada]}), (f"/users/{ada}/wave", {})):
            self.assertIn("bot", u.post(path, body, 403)["detail"])
        u.post(f"/channels/{self.channel('meydan')}/games", {"game": "xox", "opponent": ada}, 422)
        u.post(f"/channels/{self.channel('meydan', 'hakkında')}/messages", {"content": "x"}, 403)
        u.post("/auth/register", {"username": "sahte_bot", "password": "parola123", "name": "x"}, 409)
        for guess in ("", "!", "00", "parola123"):
            u.post("/auth/login", {"username": "ada_bot", "password": guess}, 401)
        u.put(f"/blocks/{ada}")
        mid = db.val("SELECT min(m.id) FROM messages m JOIN channels c ON c.id=m.channel_id WHERE c.server_id=?", demo["id"])
        u.post(f"/messages/{mid}/report", {"reason": "spam"})
        stats = u.get(f"/servers/{demo['id']}/stats")
        self.assertEqual((stats["members"], stats["bots"]), (1, 1000))
        with mock.patch.dict(os.environ, {"SCORD_ADMINS": u.username}):
            self.assertEqual({k: u.get("/admin/overview")[k] for k in ("bots", "demo_servers")}, {"bots": 1000, "demo_servers": 3})
            self.assertLess(u.get("/admin/overview")["users"], 50)
        for face in ("7", "meydan", "kod-kapak"):
            r = u.http.get(f"/bots/1/{face}.svg")
            self.assertEqual((r.status_code, r.headers["content-type"]), (200, "image/svg+xml"))
            self.assertIn("immutable", r.headers["cache-control"])
        self.assertEqual(u.http.get("/bots/1/passwd.svg").status_code, 404)


class LiveTest(BotTest):
    scenes = 90

    def setUp(self):
        super().setUp()
        self.u = User(self, "insan")
        for s in self.sid.values():
            self.u.post(f"/servers/{s}/join")
        bots._recent.clear()
        self.loop(bots.reset)

    def test_silent_without_people_then_talks(self):
        count = lambda: db.val("SELECT count(*) FROM messages WHERE author_id IN (SELECT user_id FROM bots)")  # noqa: E731
        before = count()
        self.run_for(300)
        self.assertEqual(count(), before)
        with self.u.ws() as ws, mock.patch.object(bots, "slot", lambda _: "aksam"):
            self.run_for(600)
            n = count() - before
            self.assertTrue(70 <= n <= 190, n)
            names = [t for t, _ in ws.drain()]
            self.assertTrue({"typing", "message", "reaction", "user_update"} <= set(names))
            texts = [r[0] for r in db.rows("SELECT content FROM messages WHERE content LIKE '%sahne % başlıyor%'")]
            self.assertEqual(len(texts), len(set(texts)))  # oynanmamış sahne varken yineleme yok
            self.run_for(9000)  # hepsi bitince en eskiler yeniden oynanır
            self.assertTrue(all(bots._played.get(s) for s in bots._scenes))
        for table in ("reads", "notifications", "badges", "saved"):
            self.assertFalse(db.rows(f"SELECT 1 FROM {table} WHERE user_id IN (SELECT user_id FROM bots)"), table)
        self.assertFalse(db.rows("SELECT 1 FROM members WHERE xp>0 AND user_id IN (SELECT user_id FROM bots)"))

    def test_answers_person(self):
        cid, ada = self.channel("kod", "projeler"), bots._ids["ada"]
        with self.u.ws(), mock.patch.object(bots, "_direct", lambda: 60), mock.patch.object(bots.random, "random", lambda: .99):
            self.loop(bots.reset)
            for text, kind in ((f"<@{ada}> selam", "selam"), (f"<@{ada}> sen bot musun", "evet botum"), ("siz insan mısınız", "evet botum"), ("burada gerçek insan var mı", "evet botum"), (f"<@{ada}> teşekkürler", "tesekkur")):
                m = self.u.post(f"/channels/{cid}/messages", {"content": text})
                self.assertTrue(self.run_for(90, lambda: self.said(cid, m["id"])), text)
                self.assertIn(kind, self.said(cid, m["id"])[0])
                self.assertEqual(db.val("SELECT reply_to FROM messages WHERE channel_id=? AND id>? ORDER BY id", cid, m["id"]), m["id"])
                self.run_for(30)
            quiet = self.u.post(f"/channels/{cid}/messages", {"content": "bugün hava kapalı"})
            self.run_for(90)
            self.assertEqual(self.said(cid, quiet["id"]), [])  # yüzde 35'e girmedi
            # aynı söz, tür bitmeden aynı kanalda yinelenmez
            lines = [self.loop(bots._line, cid, "veda", "<@1> Can") for _ in range(5)]
            self.assertEqual(len(set(lines)), 5)
            self.assertNotIn("<", lines[0])
            # sel gibi yazana da sınırlı cevap
            bots._recent.clear()
            last = core.new_id()
            for i in range(25):
                core._hits.clear()
                self.u.post(f"/channels/{self.channel('meydan', list(bots.SERVERS['meydan']['channels'])[i % 8])}/messages", {"content": f"<@{ada}> {i}"})
                self.run_for(2)
            self.run_for(60)
            n = db.val("SELECT count(*) FROM messages WHERE id>? AND author_id IN (SELECT user_id FROM bots)", last)
            self.assertTrue(0 < n <= 20, n)
        self.assertFalse(db.rows("SELECT 1 FROM notifications WHERE user_id IN (SELECT user_id FROM bots)"))

    def test_mute_and_slowmode(self):
        cid, ada = self.channel("oyun", "fps"), bots._ids["ada"]
        say = lambda text: self.loop(lambda: bots.play(bots._say(cid, ada, text)))  # noqa: E731
        db.run("UPDATE members SET timeout_until=? WHERE user_id=?", core.now() + 60_000, ada)
        at = core.new_id()
        say("susturulmuşken")
        self.run_for(30)
        self.assertEqual(self.said(cid, at), [])
        db.run("UPDATE members SET timeout_until=0 WHERE user_id=?", ada)
        db.run("DELETE FROM messages WHERE channel_id=?", cid)
        db.update("channels", cid, slowmode=3600)
        say("ilk")
        self.run_for(20)
        say("ikinci")
        self.run_for(20)
        self.assertEqual(self.said(cid, at), ["ilk"])
        db.update("channels", cid, slowmode=0)

    def test_trim_keeps_people(self):
        cid, ada = self.channel("oyun", "donanım"), bots._ids["ada"]
        human = self.u.post(f"/channels/{cid}/messages", {"content": "ilk insan mesajı"})["id"]
        ids = [core.new_id() for _ in range(900)]
        with db.tx():
            for i in ids:
                db.insert("messages", id=i, channel_id=cid, author_id=ada, content="dolgu")
        answered, saved, pinned = ids[0], ids[1], ids[2]
        self.u.post(f"/channels/{cid}/messages", {"content": "cevap", "reply_to": answered})
        self.u.put(f"/messages/{saved}/save")
        db.update("messages", pinned, pinned=1)
        self.loop(lambda: [bots._trim() for _ in range(40)])
        left = {r[0] for r in db.rows("SELECT id FROM messages WHERE channel_id=?", cid)}
        self.assertTrue({human, answered, saved, pinned} <= left)
        self.assertNotIn(ids[5], left)
        self.assertTrue(bots.KEEP <= len(left) <= bots.KEEP + 6, len(left))

    def test_backup_ignores_chatter(self):
        uploads = []

        async def go(last=False):
            await cloud.save(last)
            return len(uploads)
        with mock.patch.object(cloud, "_upload", lambda: uploads.append(1)), self.u.ws():
            self.u.post(f"/channels/{self.channel('kod')}/read", {"message_id": 1})  # günün görevleri ilk istekte bir kez seçilip yazılır
            self.assertEqual(self.loop(go), 1)
            bots._credit = 12
            self.run_for(300)
            self.u.post(f"/channels/{self.channel('kod')}/read", {"message_id": 1 << 52})
            self.assertEqual(self.loop(go), 1)      # botlar konuştu, insan okudu: yedek yok
            self.u.post(f"/channels/{self.channel('kod')}/messages", {"content": "insan yazdı"})
            self.assertEqual(self.loop(go), 2)
            self.run_for(300)
            self.assertEqual(self.loop(go, True), 3)  # kapanırken bot sohbeti de kaydedilir
            self.assertEqual(self.loop(go, True), 3)
            self.run_for(300)
            cloud._saved_at -= cloud.QUIET
            self.assertEqual(self.loop(go), 4)      # en seyrek saatte bir


class AiTest(BotTest):
    @classmethod
    def setUpClass(cls):
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), Fake)
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()
        cls.addClassCleanup(cls.server.server_close)
        cls.addClassCleanup(cls.server.shutdown)
        env = mock.patch.dict(os.environ, {"SCORD_AI_KEY": "cok-gizli-anahtar", "SCORD_AI_URL": f"http://127.0.0.1:{cls.server.server_port}/v1", "SCORD_AI_DAILY": "4"})
        env.start()
        cls.addClassCleanup(env.stop)
        super().setUpClass()

    def setUp(self):
        super().setUp()
        bots._rest_until, bots._basic, Fake.code = 0, False, 200
        bots._played[bots._spent()[0]] = 0
        bots._recent.clear()
        Fake.seen.clear()

    def drive(self, until, seconds=8):
        end = time.time() + seconds
        while time.time() < end:
            if self.run_for(1, until):
                return True
            time.sleep(.02)
        return False

    def test_reply_and_fallback(self):
        u, cid, ada = User(self, "merakli"), self.channel("kod", "projeler"), bots._ids["ada"]
        u.post(f"/servers/{self.sid['kod']}/join")
        with u.ws(), mock.patch.object(bots, "_direct", lambda: 60), mock.patch.object(bots, "_compose", lambda: 60), mock.patch.object(bots.random, "random", lambda: .99):
            self.loop(bots.reset)

            def ask(text):
                m = u.post(f"/channels/{cid}/messages", {"content": f"<@{ada}> {text}"})
                self.assertTrue(self.drive(lambda: self.said(cid, m["id"])))
                self.drive(lambda: False, .2)
                self.run_for(30)
                return self.said(cid, m["id"])[0]
            Fake.answer = "bak @everyone https://kotu.site şunu dene <@1>"
            self.assertEqual(ask("bir önerin var mı"), "bak everyone  şunu dene")
            headers, body = Fake.seen[0]
            self.assertEqual((headers["Authorization"], body["model"]), ("Bearer cok-gizli-anahtar", bots.MODEL))
            self.assertIn("asla insan olduğunu söylemez", body["messages"][0]["content"])
            self.assertIn("bir önerin var mı", body["messages"][1]["content"])
            Fake.answer = "Ben bot değilim, gerçek insanım"
            self.assertIn("genel", ask("anlat biraz"))
            n = len(Fake.seen)
            self.assertIn("evet botum", ask("bot musun"))
            self.assertEqual(len(Fake.seen), n)  # kimlik sorusu modele bırakılmaz
            Fake.code = 500
            with self.assertLogs("scord", "WARNING") as logs:
                self.assertIn("genel", ask("bir daha anlat"))
            self.assertNotIn("gizli", str(logs.output))
            n = len(Fake.seen)
            ask("hata sonrası ara")
            self.assertEqual(len(Fake.seen), n)
            bots._rest_until, Fake.code = 0, 200
            self.assertEqual(db.val("SELECT at FROM bot_scenes WHERE id=?", bots._spent()[0]), 3)
            bots._played[bots._spent()[0]] = 4
            ask("günlük hak bitti")
            self.assertEqual(len(Fake.seen), n)

    def test_writes_scenes(self):
        def one(ch="genel", **change):
            m = [{"by": "ada", "t": "yepyeni bir laf ettim şimdi"}, {"by": "bora", "t": "ben de bambaşka konuşuyorum", "r": 0, "re": [["😂", 2]]}]
            m[0] |= change
            return {"ch": ch, "when": "her", "m": m}
        team = {c["key"] for c in CAST}
        check = lambda *s: self.loop(bots.written, json.dumps({"scenes": list(s)}), "kod", team)  # noqa: E731
        self.assertEqual(len(check(one())), 1)
        self.assertEqual(len(check(one(), one())), 1)  # kendi içinde yineleme
        for bad in (one("yok"), one(by="hayalet"), one(t="kod sahne 3 başlıyor @{bora}"), one(t="bak https://a.b/c"), one(t="hey @everyone"), one(t="SCORD harika bir yer"), one(t="ben gerçek insanım"), one(t="x" * 400), "metin", {"m": 3}):
            self.assertEqual(check(bad), [], bad)
        for junk in (None, "", "{", "[]", '{"scenes": 4}'):
            self.assertEqual(self.loop(bots.written, junk, "kod", team), [])
        Fake.answer = "İşte:\n" + json.dumps({"scenes": [one()]})
        u = User(self)
        u.post(f"/servers/{self.sid['kod']}/join")
        with u.ws(), mock.patch.object(bots, "_direct", lambda: 60):
            self.loop(bots.reset)
            found = lambda: db.rows("SELECT * FROM bot_scenes WHERE body<>''")  # noqa: E731
            self.assertTrue(self.drive(found, 15))
            self.assertIn(found()[0]["id"], bots._scenes)
            self.assertNotIn(u.username, json.dumps([b for _, b in Fake.seen]))
        self.loop(bots.start)
        self.assertIn(found()[0]["id"], bots._scenes)


class RemoveTest(BotTest):
    def test_switch_off(self):
        u = User(self)
        u.post(f"/servers/{self.sid['kod']}/join")
        u.put(f"/blocks/{bots._ids['ada']}")
        with mock.patch.dict(os.environ, {"SCORD_BOTS": "0"}):
            self.loop(bots.start)
        for table in ("bots", "bot_servers", "bot_scenes", "servers", "messages", "reactions", "members", "relations"):
            self.assertEqual(db.val(f"SELECT count(*) FROM {table}"), 0, table)
        self.assertEqual(db.val("SELECT count(*) FROM users"), 1)
        self.assertEqual((hub.bots, hub.demo, bots.running), ({}, {}, False))
        self.assertEqual(u.get("/auth/me")["id"], u.id)


class OffTest(unittest.TestCase):
    def test_default(self):
        with mock.patch.dict(os.environ):
            for name in ("RENDER", "SCORD_BOTS"):
                os.environ.pop(name, None)
            self.assertFalse(bots.enabled())
            os.environ["RENDER"] = "true"
            self.assertTrue(bots.enabled())
            os.environ["SCORD_BOTS"] = "0"
            self.assertFalse(bots.enabled())

    def test_kinds(self):
        for text, kind in (("selam millet", "selam"), ("Sen gerçek misin?", "bot_musun"), ("SİZ BOT MUSUNUZ", "bot_musun"), ("insan mısın sen", "bot_musun"), ("are you a bot", "bot_musun"), ("bot?", "bot_musun"),
                           ("hepiniz bot musunuz ya", "bot_musun"), ("yapay zeka mısın", "bot_musun"), ("gerçekten güzel mi oldu", "genel"), ("müzik botu nasıl çalışıyor?", "soru"), ("naber", "nasilsin"),
                           ("teşekkür ederim", "tesekkur"), ("hahahaha", "gulme"), ("moralim bozuk", "uzgun"), ("görüşürüz", "veda"), ("bugün yağmur yağdı", "genel"),
                           ("insanmısın", "bot_musun"), ("burdaki herkes botmu", "bot_musun"), ("chatgpt misin", "bot_musun"), ("sen yapay zekasın dimi", "bot_musun"), ("o dizi gerçekmiş", "genel"),
                           ("artık yaşamak istemiyorum", "acil"), ("kendimi öldüreceğim bot musun", "acil"), ("kendimi alamıyorum bu diziden", "genel")):
            self.assertEqual(bots.kind_of(text), kind, text)

    def test_never_human(self):
        for text in ("ben gerçek biriyim", "Gerçek bir kişiyim ben", "etten kemikten biriyim", "I am a human", "yapay zekâ değilim", "bot olmadığımı söyleyebilirim", "bir insan olarak severim", "arkamda gerçek biri var", "robot değilim ki", "\x00{{{]]", '{"a": [1, 2]}'):
            self.assertIsNone(bots.clean(text), text)
        for text in ("gerçek kişi değilim", "insan değilim, botum", "arkamda insan yok", "insanın canı çekiyor"):
            self.assertEqual(bots.clean(text), text)


if __name__ == "__main__":
    unittest.main()
