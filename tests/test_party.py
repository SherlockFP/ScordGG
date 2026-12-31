import json
import unittest
from datetime import date, timedelta
from unittest import mock

from tests.helpers import ApiTest, User

from scord import daily, db, party

LONG = {k: 30 for k in party.SECONDS}


class Party(ApiTest):
    def setUp(self):
        super().setUp()
        self.a, self.b, self.c = User(self, "Ayse"), User(self, "Berk"), User(self, "Can")
        self.server = self.a.post("/servers", {"name": "Oyun", "template": "bos"})
        for u in (self.b, self.c):
            u.post(f"/invites/{self.server['invite']}")
        self.ch = self.a.post(f"/servers/{self.server['id']}/channels", {"name": "oyun", "kind": "text"})["id"]
        self.pace(ready=.05)

    def pace(self, **fast):
        """Süreler uzun kalır; yalnızca adı geçen evre hızlanır."""
        p = mock.patch.dict(party.SECONDS, {**LONG, **fast})
        p.start()
        self.addCleanup(p.stop)

    def lobby(self, *others, **body):
        g = self.a.post(f"/channels/{self.ch}/party", {"game": "ciz", "rounds": 1, **body})
        for u in others:
            u.post(f"/messages/{g['id']}/party/join")
        return g["id"]

    def phase(self, ws, name, **match):
        while True:
            d = ws.wait("party")
            if d["phase"] == name and all(d.get(k) == v for k, v in match.items()):
                return d

    def enter(self, gid, *sockets):
        for ws in sockets:
            ws.send("party_open", {"message_id": gid})
            ws.wait("party")

    def test_lobby_rules(self):
        self.a.post(f"/channels/{self.ch}/party", {"game": "xox"}, 422)
        self.a.post(f"/channels/{self.ch}/party", {"game": "bilgi", "category": "Yok"}, 422)
        gid = self.lobby()
        out = User(self, "Yabanci")
        for path in ("join", "leave", "start", "again"):
            out.post(f"/messages/{gid}/party/{path}", code=404)
        self.a.post(f"/messages/{gid}/party/join", code=409)
        self.a.post(f"/messages/{gid}/party/start", code=409)  # tek kişi
        self.a.post(f"/messages/{gid}/party/again", code=409)
        self.a.post(f"/messages/{gid}/join", code=422)  # iki kişilik oyun uçları bu mesajı kabul etmez
        self.assertEqual(self.b.post(f"/messages/{gid}/party/join")["meta"]["players"], [self.a.id, self.b.id])
        self.b.post(f"/messages/{gid}/party/start", code=403)
        self.assertEqual(self.a.post(f"/messages/{gid}/party/leave")["meta"]["players"], [self.b.id])  # kuran ayrılırsa sıradaki başlatır
        self.assertEqual(self.b.post(f"/messages/{gid}/party/leave")["meta"]["state"], "cancelled")
        self.c.post(f"/messages/{gid}/party/join", code=409)

    def test_seats(self):
        gid = self.lobby()
        with mock.patch.dict(party.SEATS, ciz=(2, 2)):
            self.b.post(f"/messages/{gid}/party/join")
            self.c.post(f"/messages/{gid}/party/join", code=409)

    def test_draw_and_guess(self):
        gid = self.lobby(self.b, self.c)
        with self.a.ws() as a, self.b.ws() as b, self.c.ws() as c, mock.patch.object(party, "pick", lambda *_: ["kirpi", "su aygırı", "elma"]):
            self.a.post(f"/messages/{gid}/party/start")
            self.assertEqual(b.wait("party_start")["message_id"], gid)
            self.enter(gid, a, b, c)
            mine, other = self.phase(a, "choose"), self.phase(b, "choose")
            self.assertEqual((mine["drawer"], len(mine["choices"]), other["choices"], other["word"]), (self.a.id, 3, [], None))
            b.send("party_pick", {"message_id": gid, "index": 0})  # çizen değil: yok sayılır
            a.send("party_pick", {"message_id": gid, "index": 1})
            word = mine["choices"][1]
            self.assertEqual(self.phase(a, "draw")["word"], word)
            hidden = self.phase(b, "draw")
            self.assertIsNone(hidden["word"])
            self.assertEqual([m == " " for m in hidden["mask"]], [x == " " for x in word])
            self.assertNotIn(word, json.dumps(hidden, ensure_ascii=False))

            turn = {"message_id": gid, "turn": 1}
            a.send("party_draw", {**turn, "ops": [["s", 0, 1, 10, 10, 20, 20], ["p", 30, 30]]})
            self.assertEqual(b.wait("party_draw")["ops"], [["s", 0, 1, 10, 10, 20, 20], ["p", 30, 30]])
            for bad in ([["s", 99, 1, 1, 1]], [["s", 0, 1, 1, 9999]], [["s", 0, 1, 1]], [["x"]], [], "x", [["f", 0, 1.5, 2]], [["p"]], [["u", 1]]):
                a.send("party_draw", {**turn, "ops": bad})
                self.assertEqual(a.wait("error")["for"], "party_draw", bad)
            b.send("party_draw", {**turn, "ops": [["c"]]})  # çizen değil
            a.send("party_guess", {"message_id": gid, "text": word})
            self.assertIn("Çizerken", a.wait("error")["message"])

            b.send("party_guess", {"message_id": gid, "text": "bambaşka"})
            self.assertEqual(c.wait("party_chat")["text"], "bambaşka")
            b.send("party_guess", {"message_id": gid, "text": word.replace("i", "İ").upper()})
            got = c.wait("party_chat")
            self.assertEqual((got["kind"], got["user_id"], got["text"]), ("correct", self.b.id, ""))
            b.send("party_guess", {"message_id": gid, "text": f"cevap {word}"})  # bilen sözcüğü sızdıramaz
            self.assertEqual(a.wait("party_chat")["kind"], "guess")
            while (d := a.wait("party_chat"))["kind"] != "inner":
                pass
            self.assertNotIn("inner", [d["kind"] for t, d in c.drain() if t == "party_chat"])

            c.send("party_close")
            c.send("party_open", {"message_id": gid})  # geri dönen çizimi baştan alır; b'nin silme isteği işlenmemiştir
            back = c.wait("party")
            self.assertEqual((back["ops"], back["word"]), ([["s", 0, 1, 10, 10, 20, 20, 30, 30]], None))
            c.send("party_guess", {"message_id": gid, "text": word})
            end = self.phase(c, "drawn")
            points = {p["id"]: p["score"] for p in end["players"]}
            self.assertEqual((end["word"], end["reason"], points[self.a.id]), (word, "all", 150))
            self.assertTrue(100 <= points[self.b.id] <= 300)

    def test_near_miss_only_for_guesser(self):
        gid = self.lobby(self.b, self.c)
        with self.a.ws() as a, self.b.ws() as b, self.c.ws() as c, mock.patch.object(party, "pick", lambda *_: ["bisiklet"] * 3):
            self.a.post(f"/messages/{gid}/party/start")
            self.enter(gid, a, b, c)
            self.phase(a, "choose")
            a.send("party_pick", {"message_id": gid, "index": 0})
            self.phase(b, "draw")
            b.send("party_guess", {"message_id": gid, "text": "bisklet"})
            self.assertEqual([b.wait("party_chat")["kind"] for _ in range(2)], ["guess", "close"])
            self.assertEqual([d["kind"] for t, d in c.drain() if t == "party_chat"], ["guess"])

    def test_turns_leave_and_results(self):
        self.pace(ready=.05, choose=.05, drawn=.05)
        gid = self.lobby(self.b, self.c)
        with self.a.ws() as a, self.b.ws() as b, self.c.ws() as c:
            self.a.post(f"/messages/{gid}/party/start")
            self.enter(gid, a, b, c)
            word = self.phase(a, "draw", drawer=self.a.id)["word"]  # seçmezse sunucu seçer
            for ws in (b, c):
                ws.send("party_guess", {"message_id": gid, "text": word})
            word = self.phase(b, "draw", drawer=self.b.id)["word"]
            self.b.post(f"/messages/{gid}/party/leave")  # çizen ayrılır: sıra ilerler
            self.assertEqual(self.phase(a, "drawn", turn=2)["reason"], "left")
            word = self.phase(c, "draw", drawer=self.c.id)["word"]
            a.send("party_guess", {"message_id": gid, "text": word})
            done = self.phase(a, "done")
            self.assertEqual({r["id"] for r in done["results"]}, {self.a.id, self.c.id})
            self.assertEqual(done["results"][0]["rank"], 1)
            self.assertNotIn(gid, party.rooms)
            c.send("party_open", {"message_id": gid})  # bittikten sonra açan sonucu görür
            self.assertEqual(self.phase(c, "done")["results"], done["results"])
        again = self.c.post(f"/messages/{gid}/party/again")
        self.assertEqual((again["meta"]["players"], again["meta"]["rounds"]), ([self.c.id], 1))
        self.assertEqual(self.a.post(f"/messages/{gid}/party/again")["id"], again["id"])

    def test_disconnected_drawer_and_empty_table(self):
        self.pace(ready=.05, away=.05, drawn=.05, wait=.05)
        gid = self.lobby(self.b)
        with self.b.ws() as b:
            with self.a.ws() as a:
                self.a.post(f"/messages/{gid}/party/start")
                self.enter(gid, a, b)
                self.phase(b, "choose", drawer=self.a.id)
            self.assertEqual(self.phase(b, "drawn")["reason"], "left")
            self.phase(b, "wait")
            self.assertEqual(self.phase(b, "cancelled")["results"], [])

    def test_drawer_lost_while_choosing_is_not_awaited_whole_turn(self):
        self.pace(ready=.05, choose=.1, away=.15)
        gid = self.lobby(self.b)
        with self.b.ws() as b:
            with self.a.ws() as a:
                self.a.post(f"/messages/{gid}/party/start")
                self.enter(gid, a, b)
                self.phase(b, "choose", drawer=self.a.id)
            self.phase(b, "draw")  # sözcük kendiliğinden seçildi
            self.assertEqual(self.phase(b, "drawn")["reason"], "left")

    def test_malformed_strokes_do_not_drop_the_connection(self):
        with self.a.ws() as a:
            for ops in ([["s"]], [["f", 1]], [[]], [["p", 1]], [[["s"]]]):
                a.send("party_draw", {"message_id": 1, "turn": 1, "ops": ops})
                self.assertEqual(a.wait("error")["for"], "party_draw")

    def test_removed_member_stops_receiving(self):
        self.pace(ready=.05, away=.05)
        gid = self.lobby(self.b, self.c)
        with self.a.ws() as a, self.b.ws() as b, self.c.ws() as c:
            self.a.post(f"/messages/{gid}/party/start")
            self.enter(gid, a, b, c)
            self.phase(a, "choose")
            a.send("party_pick", {"message_id": gid, "index": 0})
            self.phase(b, "draw")
            self.a.delete(f"/servers/{self.server['id']}/members/{self.b.id}")
            b.drain()
            a.send("party_draw", {"message_id": gid, "turn": 1, "ops": [["s", 0, 0, 1, 1]]})
            c.wait("party_draw")
            self.assertNotIn("party_draw", [t for t, _ in b.drain()])
            b.send("party_open", {"message_id": gid})
            self.assertEqual(b.wait("error")["for"], "party_open")
            self.a.delete(f"/messages/{gid}")  # mesaj silinince oyun kapanır
            a.send("party_draw", {"message_id": gid, "turn": 1, "ops": [["c"]]})
            a.drain()
            self.assertNotIn(gid, party.rooms)

    def test_quiz(self):
        self.pace(ready=.05, answer=.02)
        gid = self.lobby(self.b, game="bilgi", category="Tarih")
        with self.a.ws() as a, self.b.ws() as b:
            self.a.post(f"/messages/{gid}/party/start")
            self.enter(gid, a, b)
            right = {q[0]: q[1] for q in party.QUIZ["Tarih"]}
            for n in range(1, party.QUESTIONS + 1):
                q = self.phase(a, "question", turn=n, answered=0)
                self.assertNotIn("answer", q)
                self.assertEqual(len(set(q["question"]["options"])), 4)
                i = q["question"]["options"].index(right[q["question"]["text"]])
                a.send("party_answer", {"message_id": gid, "turn": n, "index": i})
                a.send("party_answer", {"message_id": gid, "turn": n, "index": (i + 1) % 4})  # ilk yanıt geçerlidir
                seen = self.phase(b, "question", turn=n, answered=1)
                before = {p["id"]: p for p in seen["players"]}[self.a.id]
                self.assertEqual((before["done"], before["gained"]), (True, 0))  # puan yanıtı ele vermez
                b.send("party_answer", {"message_id": gid, "turn": n, "index": (i + 1) % 4})
                shown = self.phase(a, "answer", turn=n)
                self.assertEqual((shown["answer"], shown["picked"], shown["counts"][i]), (i, i, 1))
            res = self.phase(a, "done")["results"]
            self.assertEqual((res[0]["id"], res[1]["score"]), (self.a.id, 0))
            self.assertTrue(party.QUESTIONS * 100 <= res[0]["score"] <= party.QUESTIONS * 300)

    def test_recover(self):
        gid = self.lobby(self.b)
        db.run("UPDATE messages SET meta=json_set(meta, '$.state', 'playing') WHERE id=?", gid)
        party.recover()
        self.assertEqual(json.loads(db.val("SELECT meta FROM messages WHERE id=?", gid))["state"], "cancelled")

    def test_text_rules(self):
        self.assertEqual(party.fold("  ÇİÇEK! "), party.fold("cicek"))
        self.assertEqual(party.fold("KEDI"), "kedi")
        self.assertEqual(party.fold("IŞIK"), party.fold("ışık"))
        for a, b, ok in (("elam", "elma", True), ("ema", "elma", True), ("ayna", "elma", False), ("at", "ay", False), ("bisikelt", "bisiklet", True), ("biskle", "bisiklet", True)):
            self.assertEqual(party.near(a, b), ok, (a, b))

    def test_data(self):
        self.assertGreaterEqual(len(set(party.WORDS)), 400)
        self.assertEqual(len(set(party.WORDS)), len(party.WORDS))
        self.assertGreaterEqual(sum(map(len, party.QUIZ.values())), 150)
        for qs in party.QUIZ.values():
            self.assertGreaterEqual(len(qs), 20)
            for q in qs:
                self.assertEqual((len(q), len(set(q[1:]))), (5, 4), q)
        self.assertGreaterEqual(len(set(daily.WORDS)), 500)
        self.assertTrue(all(daily.LETTERS.fullmatch(w) for w in daily.WORDS))


class Daily(ApiTest):
    def at(self, day: date):
        p = mock.patch.object(daily, "today", lambda: day)
        p.start()
        self.addCleanup(p.stop)
        db.run("INSERT OR REPLACE INTO word_days VALUES(?, 'kalem')", day.isoformat())

    def guess(self, u, day, *words, code=200):
        for w in words:
            r = u.post("/word", {"guess": w, "day": day.isoformat()}, code)
        return r

    def test_marks(self):
        for guess, word, out in (("kalem", "kalem", "22222"), ("elele", "kalem", "11000"), ("melek", "kalem", "10221"), ("aaaaa", "kalem", "02000")):
            self.assertEqual(daily.marks(guess, word), out, guess)

    def test_play_and_friends(self):
        d = date(2026, 5, 1)
        self.at(d)
        a, b, c = User(self), User(self), User(self)
        a.post("/friends", {"user_id": b.id})
        b.put(f"/friends/{a.id}")
        start = a.get("/word")
        self.assertEqual((start["state"], start["answer"], start["friends"], start["guesses"]), ("playing", None, None, []))
        for bad in ("kal", "kalemm", "qalem", "kal m"):
            self.guess(a, d, bad, code=422)
        self.guess(a, d - timedelta(1), "kalem", code=409)
        r = self.guess(a, d, "melek")
        self.assertEqual((r["guesses"][0]["marks"], r["answer"]), ("10221", None))
        self.guess(a, d, "melek", code=422)
        with a.ws() as ws:
            self.guess(b, d, "deniz", "KALEM")
            self.assertEqual(ws.wait("word_friend")["day"], d.isoformat())
        self.guess(c, d, "kalem")
        self.assertIsNone(a.get("/word")["friends"])  # bitirmeden arkadaş sonucu görünmez
        end = self.guess(a, d, "kalem")
        self.assertEqual((end["state"], end["answer"], [f["user"]["id"] for f in end["friends"]], end["friends"][0]["marks"][1]), ("won", "kalem", [b.id], "22222"))
        self.guess(a, d, "deniz", code=409)

    def test_streak(self):
        u, d = User(self), date(2026, 6, 1)
        for i in range(3):
            self.at(d + timedelta(i))
            s = self.guess(u, d + timedelta(i), "kalem")["stats"]
        self.assertEqual((s["streak"], s["best"], s["dist"][0]), (3, 3, 3))
        self.at(d + timedelta(4))  # bir gün atlandı
        self.assertEqual(u.get("/word")["stats"]["streak"], 0)
        s = self.guess(u, d + timedelta(4), "deniz", "dalga", "sabah", "akşam", "bahar", "şimdi")
        self.assertEqual((s["state"], s["answer"], s["stats"]["played"], s["stats"]["won"], s["stats"]["best"]), ("lost", "kalem", 4, 3, 3))

    def test_word_is_stable_and_day_is_istanbul(self):
        d = date(2027, 1, 1)
        self.assertEqual(daily.word_of(d), daily.word_of(d))
        ms = 1_767_214_800_000  # 2025-12-31 21:00 UTC = İstanbul'da 1 Ocak 00:00
        with mock.patch.object(daily, "now", lambda: ms):
            self.assertEqual(daily.today(), date(2026, 1, 1))
        with mock.patch.object(daily, "now", lambda: ms - 1):
            self.assertEqual(daily.today(), date(2025, 12, 31))


if __name__ == "__main__":
    unittest.main()
