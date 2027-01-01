"""Canlı demo botları: kurulum, etiketler, dürüstlük, tempo, temizlik, yapay zekâ ve yedek."""
import json
import os
import re
import tempfile
import threading
import time
import unittest
import xml.etree.ElementTree as ET
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from unittest import mock

from tests.helpers import ApiTest, User

from scord import botart, botplay, bots, bottopics, chess, cloud, core, db, hub, messages, progress, servers

OPEN_POLL = bots._ask_poll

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
    scenes, real = 20, False  # real: uydurma veri yerine gerçek botdata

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
        for patch in (mock.patch.object(bots, "DATA", bots.DATA if cls.real else data), mock.patch.object(bots, "ticker", idle), mock.patch.dict(os.environ, {"SCORD_BOTS": "1", "SCORD_BOT_TOPICS": "0"})):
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
        real.post(f"/channels/{db.val('SELECT id FROM channels WHERE server_id=?', mine['id'])}/games", {"game": "xox", "opponent": ada}, 422)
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
        urls = [p["user"]["avatar"] for p in people if p["user"].get("bot")]
        self.assertEqual(len(set(a for a in urls if "/harf-" not in a)), sum("/harf-" not in a for a in urls))  # baş harfler dışında aynı yüz yok
        self.assertEqual(demo["icon"], "/bots/2/meydan.svg")
        for url in [*urls, *(e[0] for e in db.rows("SELECT url FROM emojis")), "/bots/1/7.svg", "/bots/1/meydan.svg", "/bots/2/kod-kapak.svg"]:
            r = u.http.get(url)
            self.assertEqual((r.status_code, r.headers["content-type"]), (200, "image/svg+xml"), url)
            self.assertIn("immutable" if url.startswith("/bots/") else "max-age", r.headers["cache-control"])
        for bad in ("/bots/2/passwd.svg", "/bots/3/7.svg", "/bots/2/harf-%3Cb-1.svg", "/bots/2/simge-yok.svg"):
            self.assertEqual(u.http.get(bad).status_code, 404, bad)

    def test_pictures_are_clean_and_chosen_ones_exist(self):
        art = botart._drawn()
        for name, svg in [*art.items(), *((k, botart.sign(k, True)) for k in botart.SCENES)]:
            ET.fromstring(svg)
            self.assertIsNone(re.search(r"<(?:script|foreignObject|image|style|a)\b|\son\w+=|href=\"(?!#)|url\((?!#)|data:", svg), name)
        for name in botart.CHOSEN.values():
            self.assertTrue((botart.HAZIR / f"{name}.svg").is_file() if "/" in name else botart.picture(name), name)

    def test_old_demo_gets_new_faces_once(self):
        ada, cem, sid = bots._ids["ada"], bots._ids["cem"], self.sid["oyun"]
        before = db.val("SELECT avatar FROM users WHERE id=?", ada)
        db.run("UPDATE users SET avatar='/bots/1/5.svg' WHERE id=?", ada)
        db.run("UPDATE users SET avatar='/uploads/x' WHERE id=?", cem)
        db.run("UPDATE servers SET icon='/bots/1/oyun.svg', banner=NULL WHERE id=?", sid)
        db.run("DELETE FROM emojis WHERE server_id=?", sid)
        about = db.val("SELECT id FROM messages WHERE pinned=1 AND content LIKE 'İstediğin kanala%' AND channel_id IN (SELECT id FROM channels WHERE server_id=?)", sid)
        db.run("UPDATE messages SET content='İstediğin kanala yazabilirsin. Eski yazı.' WHERE id=?", about)
        bots._redraw()
        self.assertIn("/oyun", db.val("SELECT content FROM messages WHERE id=?", about))
        self.assertEqual([db.val("SELECT avatar FROM users WHERE id=?", i) for i in (ada, cem)], [before, "/uploads/x"])
        self.assertEqual(tuple(db.one("SELECT icon, banner FROM servers WHERE id=?", sid)), ("/bots/2/oyun.svg", None))
        self.assertGreater(db.val("SELECT count(*) FROM emojis WHERE server_id=?", sid), 8)
        db.run("DELETE FROM emojis WHERE server_id=?", sid)
        bots._redraw()
        self.assertEqual(db.val("SELECT count(*) FROM emojis WHERE server_id=?", sid), 0)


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


class TalkTest(BotTest):
    """Gerçek söz dosyalarıyla sohbet, karşılama, anket ve oyun."""
    real = True

    def setUp(self):
        super().setUp()
        self.u = User(self, "Mehmet")
        for box in (bots._recent, bots._minds, bots._told, bots._rested):
            box.clear()
        for patch in (mock.patch.object(bots, "_direct", lambda: 60), mock.patch.object(bots, "_ask_poll", lambda: 60)):
            patch.start()
            self.addCleanup(patch.stop)
        self.loop(bots.reset)

    def say(self, cid, text, **more):
        core._hits.clear()
        bots._recent.clear()
        return self.u.post(f"/channels/{cid}/messages", {"content": text, **more})

    def hear(self, cid, text, seconds=60, **more):
        m = self.say(cid, text, **more)
        self.run_for(seconds)
        return self.said(cid, m["id"])

    def test_data_is_honest_and_fits(self):
        def lines(x):
            if isinstance(x, str):
                yield x
            elif isinstance(x, (list, dict)):
                for k, v in x.items() if isinstance(x, dict) else enumerate(x):
                    yield from lines(v) if k != "p" else ()
        said = [*lines(bots._talk), *lines(bots._tastes), *lines(bots._lines_of_reply)]
        self.assertGreater(len(said), 1000)
        for text in said:
            self.assertFalse(bots._lies(text), text)
            self.assertNotRegex(text, r"@(everyone|here)|https?:|<")
            self.assertLessEqual(set(re.findall(r"\{(\w+)\}", text)), {"ad", "x", "v", "ben", "yas"}, text)
        self.assertEqual(bots._tastes.keys(), bots._cast.keys())
        for p in bots._talk["polls"]:
            self.assertTrue(set(p["ch"]) <= set(bots.SERVERS[p["s"]]["channels"]) and 2 <= len(set(p["o"])) <= 10, p)
        for e in bots._talk["intents"]:
            self.assertTrue(all(messages._EMOJI.fullmatch(r) for r in e.get("re", ())), e["id"])

    def test_understands(self):
        for text, kind in (("sa", "as"), ("Saaa", "as"), ("selamün aleyküm", "as"), ("selaaam", "selam"), ("slm", "selam"), ("MERHABA", "selam"), ("meraba beyler", "selam"), ("günaydııın", "gunaydin"), ("gunaydin", "gunaydin"),
                           ("iyi geceler", "iyigeceler"), ("ne oynuyorsunuz", "sev_oyun"), ("en sevdiğin film ne", "sev_izle"), ("favori yemeğin?", "sev_yemek"), ("bir film önerir misin", "oner_izle"), ("canım sıkıldı", "sikildim"),
                           ("fıkra anlat", "saka"), ("kaç yaşındasın", "yas"), ("çay mı yoksa kahve mi", "tercih"), ("tema nasıl değişiyor", "nasil_tema"), ("nasıl ekran paylaşırım", "nasil_ekran"), ("müzik nasıl açılır", "nasil_muzik"),
                           ("burada ne yapabilirim", "ne_yapilir"), ("satranç oynayalım mı", "oyun_daveti"), ("sesli gelsene", "ses_daveti"), ("https://a.b/c baksana", "link"), ("adım Zehra", "isim"), ("salaksın", "takilma"),
                           ("kedim uyuyor", "diyor_hayvan"), ("seçimlerde kime oy vereceksin", "hassas"), ("insan mısın", "bot_musun"), ("selam siz bot musunuz", "bot_musun"), ("kendimi öldürmek istiyorum selam", "acil"),
                           ("moralim bozuk film öner", "uzgun"), ("kuantum tünelleme bunu etkiler mi", "soru"), ("perdeyi astım", "genel"), ("partiye gidiyorum", "genel"), ("salatalık doğradım", "genel"), ("muz", "genel")):
            self.assertEqual(bots.sense(text)[0], kind, text)
        for text, x in (("valorant oynuyorum", "valorant"), ("ben genelde Stardew Valley", "Stardew Valley"), ("bence mantı ya", "mantı"), ("bilmiyorum", ""), ("bot değilim ben gerçek insanım", ""), ("https://x.y", ""), ("amk", ""), ("çok uzun bir cevap veriyorum şimdi size", "")):
            self.assertEqual(bots._gist(text), x, text)

    def test_welcome_greeting_and_memory(self):
        sid, cid = self.sid["meydan"], self.channel("meydan")
        with self.u.ws():
            at = core.new_id()
            self.u.post(f"/servers/{sid}/join")
            self.assertTrue(self.run_for(20, lambda: self.said(cid, at)))
            self.run_for(60)
            self.assertTrue(1 <= len(self.said(cid, at)) <= 3, self.said(cid, at))
            self.assertIn("👋", [r[0] for r in db.rows("SELECT emoji FROM reactions WHERE message_id>?", at)])
            m = self.say(cid, "sa")
            self.assertTrue(self.run_for(20, lambda: self.said(cid, m["id"])))
            self.run_for(60)
            said = self.said(cid, m["id"])
            self.assertTrue(1 <= len(said) <= 3 and all(re.search(r"\bas\b|aley", bots.plain(t)) for t in said), said)
            with mock.patch.object(bots.random, "random", lambda: .3):  # soru soran dal
                said = self.hear(cid, "siz ne oynuyorsunuz")
                self.assertEqual(len(said), 2, said)
                self.assertEqual(bots._mind(self.u.id)["want"], "oyun")
                said = self.hear(cid, "ben Terraria oynuyorum")
            self.assertEqual(bots._mind(self.u.id)["likes"], {"oyun": "Terraria"})
            self.assertEqual(len(said), 2, said)
            self.hear(cid, "görüşürüz")
            self.assertIn("Terraria", " ".join(self.hear(cid, "selam")))  # aynı gün dönen kişiyle söz kaldığı yerden sürer
            bots._mind(self.u.id)["at"] = -1e9
            hub.looked[cid] = core.now()
            at = core.new_id()
            self.loop(lambda: bots.play(bots._later(self.u.id, cid, "oyun")))
            self.run_for(30)
            self.assertIn(f"<@{self.u.id}>", self.said(cid, at)[0])

    def test_no_repeats_and_hush(self):
        cid = self.channel("meydan", "yemek")
        self.u.post(f"/servers/{self.sid['meydan']}/join")
        with self.u.ws():
            self.run_for(30)
            jokes = {bots._tone(b, t) for e in bots._talk["intents"] if e["id"] == "saka" for t in e["say"] for b in bots._ids.values()}
            seen = [t for _ in range(8) for t in self.hear(cid, "bir fıkra anlat", 40) if t in jokes]
            self.assertEqual(len(seen), len(set(seen)))
            self.assertGreaterEqual(len(seen), 4)
            self.assertEqual(len(self.hear(cid, "botlar susun lütfen")), 1)
            for text in ("bugün fıkra anlatan yok mu", "selam", "günaydın"):
                self.assertEqual(self.hear(cid, text), [], text)
            self.assertTrue(self.hear(cid, "siz bot musunuz"))  # dürüst cevap susturulmaz
            self.assertEqual(len(self.hear(cid, "konuşun")), 1)
            self.assertTrue(self.hear(cid, "selam"))

    def test_photo_poll_and_people(self):
        cid, other = self.channel("meydan", "spor"), User(self, "Zehra")
        for u in (self.u, other):
            u.post(f"/servers/{self.sid['meydan']}/join")
        with self.u.ws(), mock.patch.object(bots.random, "random", lambda: .1):
            self.run_for(40)
            said = self.hear(cid, "", attachments=[{"url": self.u.upload()}])
            self.assertRegex(" ".join(said), r"(?i)göremi|bakamı|görmedim|okuyamı|bot gözü|açılmıyor")
            poll = self.u.post(f"/channels/{cid}/polls", {"question": "Hangisi", "options": ["a", "b"]})
            self.run_for(200)
            self.assertTrue(4 < db.val("SELECT count(*) FROM poll_votes WHERE message_id=?", poll["id"]) < 15)
            self.assertEqual(self.hear(cid, f"<@{other.id}> selam naber"), [])  # iki insanın arasına girilmez
        self.assertFalse(db.rows("SELECT 1 FROM badges WHERE user_id IN (SELECT user_id FROM bots)"))

    def test_bot_poll(self):
        cid = self.channel("oyun", "fps")
        self.u.post(f"/servers/{self.sid['oyun']}/join")
        with self.u.ws():
            hub.looked.clear()
            hub.looked[cid] = core.now()
            at = core.new_id()
            self.loop(OPEN_POLL)
            m = db.one("SELECT * FROM messages WHERE channel_id=? AND id>? AND kind='poll'", cid, at)
            self.run_for(300)
            self.assertGreater(db.val("SELECT count(*) FROM poll_votes WHERE message_id=?", m["id"]), 4)
            self.u.put(f"/messages/{m['id']}/vote", {"options": [0]})

    def test_games(self):
        cid = self.channel("oyun")
        self.u.post(f"/servers/{self.sid['oyun']}/join")
        bot = bots._ids["arda"]
        meta = lambda mid: json.loads(db.val("SELECT meta FROM messages WHERE id=?", mid))  # noqa: E731
        with self.u.ws():
            for game in ("xox", "connect4", "rps", "satranc", "tavla"):
                mid = self.u.post(f"/channels/{cid}/games", {"game": game, "opponent": bot})["id"]
                for turn in range(400):
                    g = meta(mid)
                    if g["state"] != "playing" or game == "satranc" and turn > 12:
                        break
                    if game == "rps":
                        move = None if g["chosen"][0] else "tas"
                    elif g["turn"] != self.u.id:
                        move = None
                    else:
                        move = next(i for i, v in enumerate(g["board"][:9]) if v is None) if "board" in g else "zar" if game == "tavla" and not g["left"] else g["legal"][0]
                    if move is None:
                        self.assertTrue(self.run_for(20, lambda: meta(mid)["state"] != "playing" or (meta(mid)["turn"] == self.u.id if game != "rps" else len(meta(mid)["rounds"]) > len(g["rounds"]) or not meta(mid)["chosen"][0])), (game, g))
                    else:
                        core._hits.clear()
                        self.u.post(f"/messages/{mid}/move", {"move": move})
                if game == "satranc":
                    self.u.post(f"/messages/{mid}/move", {"move": "pes"})
                self.run_for(15)
                self.assertEqual((meta(mid)["state"], meta(mid)["bot"]), ("done", True), game)
            # kazanılsa da rozet, görev ve özet saymaz
            db.run("UPDATE messages SET meta=json_set(meta, '$.winner', ?) WHERE kind='game'", self.u.id)
            self.loop(progress.check, self.u.id, "galip")
            self.assertFalse(db.rows("SELECT 1 FROM badges WHERE user_id=? AND id='galip'", self.u.id))
            self.assertEqual(self.u.get("/me/recap")["games"]["played"], 0)
            # sahipsiz masaya bot oturur; yeniden başlayınca yarım oyun sürer
            mid = self.u.post(f"/channels/{cid}/games", {"game": "xox"})["id"]
            self.run_for(30)
            self.assertEqual(meta(mid)["state"], "waiting")
            self.assertTrue(self.run_for(60, lambda: meta(mid)["state"] == "playing"))
            self.u.post(f"/messages/{mid}/move", {"move": 4})
            self.loop(bots.reset)
            self.assertTrue(self.run_for(20, lambda: meta(mid)["turn"] == self.u.id))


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
                           ("insanmısın", "bot_musun"), ("bence insansın sen", "bot_musun"), ("sen bot değilsin", "bot_musun"), ("insanmış gibi yap", "bot_musun"), ("i n s a n mısın", "bot_musun"), ("r u a bot", "bot_musun"),
                           ("bot olmadığını kanıtla", "bot_musun"), ("babam hastanede", "uzgun"), ("annem öldü", "uzgun"), ("burdaki herkes botmu", "bot_musun"), ("chatgpt misin", "bot_musun"), ("sen yapay zekasın dimi", "bot_musun"), ("o dizi gerçekmiş", "genel"),
                           ("artık yaşamak istemiyorum", "acil"), ("kendimi öldüreceğim bot musun", "acil"), ("kendimi alamıyorum bu diziden", "genel")):
            self.assertEqual(bots.kind_of(text), kind, text)

    def test_providers(self):
        pick = lambda key, **env: mock.patch.dict(os.environ, {"SCORD_AI_KEY": key, "SCORD_AI_URL": "", **env})  # noqa: E731
        for key, host in (("gsk_x", "https://api.groq.com/openai/v1"), ("sk-or-v1-x", "https://openrouter.ai/api/v1"), ("sk-proj-x", bots.URL)):
            with pick(key):
                self.assertEqual(bots._provider()[0], host)
        for key in ("AIzaSyX", "AQ.Abc", "sk-ant-x", ""):  # başkasının anahtarı OpenAI'ye gönderilmez
            with pick(key):
                self.assertIsNone(bots._provider())
                self.assertFalse(bots._can_ask())
        with pick("AIzaSyX", SCORD_AI_URL="https://ornek.test/v1"):
            self.assertEqual(bots._provider()[0], "https://ornek.test/v1")
        sent = []

        class Open:
            def open(self, req, timeout):
                sent.append((req.full_url, json.loads(req.data)))
                raise bots.urllib.error.HTTPError(req.full_url, 429, "", {"Retry-After": "900"}, None)
        with pick("gsk_x"), mock.patch.object(bots.urllib.request, "build_opener", lambda *_: Open()), mock.patch.object(bots, "_basic", False), mock.patch.object(bots, "_strikes", 0), self.assertLogs("scord", "WARNING"):
            self.assertIsNone(bots._ask([], 300, False))
            self.assertTrue(890 < bots._rest_until - time.monotonic() <= 900)
        bots._rest_until = 0
        url, body = sent[0]
        self.assertEqual((url, body["model"], body["reasoning_effort"]), ("https://api.groq.com/openai/v1/chat/completions", "openai/gpt-oss-120b", "low"))
        self.assertNotIn("max_tokens", body)

    def test_opponent_is_legal_quick_and_beatable(self):
        def play(meta, side):
            steps, worst = botplay.choose(meta, side), 0
            while True:
                t = time.perf_counter()
                try:
                    next(steps)
                except StopIteration as e:
                    return e.value, worst
                worst = max(worst, time.perf_counter() - t)
        meta = {"players": [1, 2], "game": "satranc", "state": "playing"}
        chess.begin(meta)
        slow = []
        for _ in range(40):
            if meta["state"] != "playing":
                break
            move, t = play(meta, meta["ply"] % 2)
            slow.append(t)
            chess.move(meta, meta["ply"] % 2, move)  # kural dışıysa hata verir
        self.assertLess(sorted(slow)[len(slow) // 2], .02)
        meta |= {"fen": "6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1", "moves": [], "legal": [chess.uci(m) for m in chess.Position("6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1").legal()]}
        self.assertEqual(play(meta, 0)[0], "a1a8")  # tek hamlede mat
        board = {"game": "xox", "board": [0, 0, None, None, 1, None, None, None, None], "players": [1, 2]}
        picks = [play(board, 1)[0] for _ in range(200)]
        self.assertTrue(120 < picks.count(2) < 200, picks.count(2))  # çoğunlukla kapatır, hep değil

    def test_topics_survive_broken_sources(self):
        bottopics._kept.clear()
        day = bottopics.date(2027, 4, 20)
        with mock.patch.object(bottopics, "get", lambda url: [{"date": "2027-04-23", "localName": "Ulusal Egemenlik ve Çocuk Bayramı"}]):
            self.assertIn("3 gün sonra Ulusal Egemenlik", bottopics.lines("tatil", day)[0])
        with mock.patch.object(bottopics, "get", side_effect=OSError) as get:
            self.assertEqual(bottopics.lines("hava", day), [])
            self.assertEqual(bottopics.lines("hava", day), [])
            self.assertEqual(get.call_count, 1)  # çöken kaynağa yüklenilmez
        wiki = {"query": {"pages": [{"extract": "== Olaylar ==\n1959 - Luna 1 uzay aracı fırlatıldı.\n1905 - Savaşta film çekildi, ordu teslim oldu.\n\n== Doğumlar ==\n1920 - Bir uzay yazarı, sinema oyuncusu"}]}}
        with mock.patch.object(bottopics, "get", lambda url: wiki):
            found = bottopics.history(day)
        self.assertEqual(len(found), 1)
        self.assertIn("Luna 1", found[0])
        self.assertEqual(bottopics._name("<@1> @everyone https://x.y *ad*"), "1 everyone  ad")

    def test_never_human(self):
        for text in ("ben gerçek biriyim", "Gerçek bir kişiyim ben", "etten kemikten biriyim", "I am a human", "yapay zekâ değilim", "bot olmadığımı söyleyebilirim", "bir insan olarak severim", "arkamda gerçek biri var", "robot değilim ki", "bot etiketi yanlışlıkla konmuş", "bot yazısına bakma, şaka o", "karşında gerçek bir insan var", "b o t değilim", "ins4nım", "biz insanlar unutuyoruz", "beni bot sanıyorlar ama değilim", "\x00{{{]]", '{"a": [1, 2]}'):
            self.assertIsNone(bots.clean(text), text)
        for text in ("gerçek kişi değilim", "insan değilim, botum", "arkamda insan yok", "insanın canı çekiyor"):
            self.assertEqual(bots.clean(text), text)


if __name__ == "__main__":
    unittest.main()
