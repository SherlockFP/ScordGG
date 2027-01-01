"""Satranç, tavla, hakem saati, turnuva ve Curcuna."""
import json
import random
import unittest
from unittest import mock

from tests.helpers import ApiTest, User

from scord import chess, core, cup, curcuna, db, games, party, referee, tavla


def perft(p, depth):
    legal = p.legal()
    return len(legal) if depth == 1 else sum(perft(p.play(*m), depth - 1) for m in legal)


class Rules(unittest.TestCase):
    """Kural motorları, sunucusuz."""

    def test_perft(self):
        for fen, depth, count in ((chess.START, 3, 8902), ("r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1", 3, 97862),
                                  ("8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1", 4, 43238), ("r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1", 3, 9467),
                                  ("rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8", 3, 62379)):
            self.assertEqual(perft(chess.Position(fen), depth), count, fen)
            self.assertEqual(chess.Position(fen).fen(), fen)

    def game(self, moves, fen=None):
        meta = {"players": [1, 2], "state": "playing", "winner": None}
        chess.begin(meta)
        if fen:
            p = chess.Position(fen)
            meta |= {"fen": fen, "legal": [chess.uci(m) for m in p.legal()], "turn": 1 if p.white else 2}
        for m in moves.split():
            chess.move(meta, 0 if meta["turn"] == 1 else 1, m)
        return meta

    def test_chess_endings(self):
        g = self.game("f2f3 e7e5 g2g4 d8h4")
        self.assertEqual((g["winner"], g["reason"], g["san"][-1], g["legal"]), (2, "mat", "Qh4#", []))
        self.assertEqual(self.game("g1f3 g8f6 f3g1 f6g8 g1f3 g8f6 f3g1 f6g8")["reason"], "tekrar")
        self.assertEqual(self.game("f5f7", "7k/8/6K1/5Q2/8/8/8/8 w - - 0 1")["reason"], "pat")
        self.assertEqual(self.game("a2b1", "8/8/8/4k3/8/8/K6R/8 w - - 99 80")["reason"], "elli")
        self.assertEqual(self.game("e4d4", "8/8/8/8/3pK3/8/8/k7 w - - 0 1")["reason"], "malzeme")
        g = self.game("e7e8n", "8/4P1k1/8/8/8/8/8/K7 w - - 0 1")
        self.assertEqual((g["san"], g["fen"].split()[0]), (["e8=N+"], "4N3/6k1/8/8/8/8/8/K7"))
        self.assertEqual(self.game("e2e4 a7a6 e4e5 d7d5 e5d6")["fen"].split()[0], "rnbqkbnr/1pp1pppp/p2P4/8/8/8/PPPP1PPP/RNBQKBNR")

    def test_chess_time_without_mating_material(self):
        g = self.game("", "7k/8/8/8/8/8/q7/7K w - - 0 1")
        chess.timeout(g, 1)
        self.assertEqual(g["winner"], "draw")
        g = self.game("", "7k/8/8/8/8/8/q7/7K w - - 0 1")
        chess.timeout(g, 0)
        self.assertEqual((g["winner"], g["reason"]), (2, "sure"))

    def board(self, mine, other=()):
        points = [0] * 24
        for i, n in mine:
            points[i] = n
        for i, n in other:
            points[i] = -n
        return points

    def test_tavla_must_use_dice(self):
        legal = lambda p, bar, left: [tavla.text(*m[:2]) for m in tavla.legal(p, bar, 0, left)]  # noqa: E731
        # iki zardan yalnızca biri oynanabiliyor: büyüğü zorunlu
        p = self.board([(12, 1)], [(4, 2), (1, 2)])  # 12 → 6 ya da 7; ikisinden sonra 1'e kapalı
        self.assertEqual(legal(p, [0, 0], [6, 5]), ["12/6"])
        # kırık pul girmeden başka pul oynanmaz
        p = self.board([(12, 1)], [(23, 2)])
        self.assertEqual(legal(p, [1, 0], [1, 2]), ["bar/22"])
        self.assertEqual(legal(self.board([(12, 1)], [(23, 2), (22, 2)]), [1, 0], [1, 2]), [])
        # 1 ile başlamak 6'yı kapatıyorsa 1 önce oynanamaz
        p = self.board([(8, 1), (1, 1)], [(7, 0), (0, 2)])
        self.assertTrue({"8/2"} <= set(legal(p, [0, 0], [6, 1])))

    def test_tavla_bearing_off(self):
        legal = lambda p, left: [tavla.text(*m[:2]) for m in tavla.legal(p, [0, 0], 0, left)]  # noqa: E731
        self.assertEqual(legal(self.board([(3, 2), (1, 1)]), [6]), ["3/off"])  # büyük zar en arkadakini toplar
        self.assertEqual(legal(self.board([(4, 1), (1, 1)]), [2]), ["1/off", "4/2"])
        self.assertEqual(legal(self.board([(6, 1), (1, 1)]), [2]), ["6/4"])  # dışarıda pul varken toplanmaz

    def test_tavla_match(self):
        meta = {"players": [1, 2], "state": "playing", "winner": None}
        tavla.begin(meta, {"target": 3})
        self.assertNotEqual(*meta["opening"])
        meta |= {"points": self.board([(0, 1)], [(20, 15)]), "off": [14, 0], "turn": 1}
        with mock.patch.object(tavla, "roll", lambda: 1):
            tavla.move(meta, 0, "zar")
            tavla.move(meta, 0, "0/off")
        self.assertEqual((meta["score"], meta["hands"], meta["state"], meta["turn"], meta["points"]), ([2, 0], [[0, 2]], "playing", 1, tavla.SETUP))
        meta |= {"points": self.board([(0, 1)], [(23, 14)]), "off": [14, 1]}
        with mock.patch.object(tavla, "roll", lambda: 1):
            tavla.move(meta, 0, "zar")
            tavla.move(meta, 0, "0/off")
        self.assertEqual((meta["score"], meta["state"], meta["winner"]), ([3, 0], "done", 1))

    def test_tavla_undo_and_invariants(self):
        rng = random.Random(5)
        with mock.patch.object(tavla, "roll", lambda: rng.randint(1, 6)):
            for _ in range(15):
                meta = {"players": [1, 2], "state": "playing", "winner": None}
                tavla.begin(meta)
                while meta["state"] == "playing":
                    side = meta["players"].index(meta["turn"])
                    if not meta["left"]:
                        tavla.move(meta, side, "zar")
                        continue
                    before = json.dumps([meta[k] for k in ("points", "bar", "off", "left", "legal")])
                    tavla.move(meta, side, rng.choice(meta["legal"]))
                    if meta["left"]:
                        tavla.move(meta, side, "geri")
                        self.assertEqual(json.dumps([meta[k] for k in ("points", "bar", "off", "left", "legal")]), before)
                        tavla.move(meta, side, rng.choice(meta["legal"]))
                    for i, sign in ((0, 1), (1, -1)):
                        self.assertEqual(sum(max(0, n * sign) for n in meta["points"]) + meta["bar"][i] + meta["off"][i], 15)


class Tables(ApiTest):
    def setUp(self):
        super().setUp()
        referee.due.clear()
        self.people = [User(self, n) for n in ("Ayse", "Berk", "Can", "Defne", "Ece")]
        self.a, self.b, self.c = self.people[:3]
        self.by = {u.id: u for u in self.people}
        self.server = self.a.post("/servers", {"name": "Oyun", "template": "bos"})
        for u in self.people[1:]:
            u.post(f"/invites/{self.server['invite']}")
        self.ch = self.a.post(f"/servers/{self.server['id']}/channels", {"name": "oyun", "kind": "text"})["id"]

    def start(self, game, **more):
        return self.a.post(f"/channels/{self.ch}/games", {"game": game, "opponent": self.b.id, **more})

    def move(self, u, mid, move, code=200):
        core._hits.clear()
        r = u.post(f"/messages/{mid}/move", {"move": move}, code)
        return r["meta"] if code == 200 else None

    def meta(self, mid):
        return json.loads(db.val("SELECT meta FROM messages WHERE id=?", mid))

    def pass_time(self, mid, ms):
        """Oyunun saatini ms kadar ileri alır."""
        meta = self.meta(mid)
        meta["at"] -= ms
        meta["deadline"] -= ms
        db.update("messages", mid, meta=json.dumps(meta))
        referee.due[mid] = meta["deadline"]
        if meta["deadline"] <= core.now():
            games.expire(mid)

    def test_chess_over_http(self):
        g = self.start("satranc")
        mid = g["id"]
        self.assertEqual((g["meta"]["turn"], len(g["meta"]["legal"])), (self.a.id, 20))
        self.move(self.b, mid, "e7e5", 409)
        self.move(self.c, mid, "e2e4", 403)
        for bad in ("e2e5", "x", 3, "zar"):
            self.move(self.a, mid, bad, 422)
        with self.c.ws() as ws:  # izleyici
            self.move(self.a, mid, "e2e4")
            self.assertEqual(ws.wait("message_update")["meta"]["san"], ["e4"])
        self.assertEqual(self.move(self.a, mid, "berabere")["offer"], 0)
        self.move(self.a, mid, "berabere", 409)
        self.assertIsNone(self.move(self.b, mid, "e7e5")["offer"])  # oynamak geri çevirir
        self.move(self.a, mid, "berabere", 409)  # üst üste teklif yok
        self.assertEqual(self.move(self.b, mid, "berabere")["offer"], 1)
        end = self.move(self.a, mid, "berabere")
        self.assertEqual((end["winner"], end["reason"], end["turn"]), ("draw", "anlasma", None))
        r = self.b.post(f"/messages/{mid}/rematch")["meta"]
        self.assertEqual(r["players"], [self.b.id, self.a.id])
        mid = self.start("satranc")["id"]
        self.assertEqual(self.move(self.b, mid, "pes")["winner"], self.a.id)
        self.assertIn("galip", [b["id"] for b in self.a.get("/me/badges") if b["at"]])

    def test_clock(self):
        mid = self.start("satranc", minutes=3)["id"]
        self.pass_time(mid, 60_000)  # ilk hamleler saatten düşmez
        self.move(self.a, mid, "e2e4")
        self.assertEqual(self.move(self.b, mid, "e7e5")["clock"], [180_000, 180_000])
        self.pass_time(mid, 50_000)
        clock = self.move(self.a, mid, "g1f3")["clock"]
        self.assertTrue(129_000 <= clock[0] <= 130_000 and clock[1] == 180_000, clock)
        self.pass_time(mid, 181_000)
        end = self.meta(mid)
        self.assertEqual((end["winner"], end["reason"], end["clock"][1], mid in referee.due), (self.a.id, "sure", 0, False))

    def test_idle_and_recover(self):
        mid = self.start("tavla", target=3)["id"]
        self.assertEqual(self.meta(mid)["target"], 3)
        referee.recover()
        self.assertIn(mid, referee.due)
        self.pass_time(mid, referee.IDLE - 5000)
        self.assertEqual(self.meta(mid)["state"], "playing")
        self.pass_time(mid, 6000)
        self.assertEqual((self.meta(mid)["state"], self.meta(mid)["winner"]), ("cancelled", None))  # hiç başlamamış oyun kimseye yazılmaz
        self.a.post(f"/messages/{mid}/rematch")
        mid = self.start("xox")["id"]  # eski oyunların süresi yok
        self.assertNotIn(mid, referee.due)

    def test_undo_and_draw_offer_do_not_buy_time(self):
        mid = self.start("tavla")["id"]
        me = self.by[self.meta(mid)["turn"]]
        with mock.patch.object(tavla, "roll", iter([3, 1]).__next__):
            self.move(me, mid, "zar")
        self.pass_time(mid, referee.MINUTE)
        until = self.meta(mid)["deadline"]
        self.move(me, mid, self.meta(mid)["legal"][0])
        self.assertEqual(self.move(me, mid, "geri")["deadline"], until)
        mid = self.start("satranc")["id"]
        self.pass_time(mid, referee.MINUTE)
        until = self.meta(mid)["deadline"]
        self.assertEqual(self.move(self.a, mid, "berabere")["deadline"], until)
        self.assertGreater(self.move(self.a, mid, "e2e4")["deadline"], until)

    def test_deleted_account_can_still_win(self):
        """Hesabını silen kazanır: turnuva takılmaz, öteki oyunların saati durmaz."""
        mid = self.new_cup("xox", 4)
        with mock.patch.object(cup.random, "sample", lambda people, _: [*people[1:], people[0]]):
            self.a.post(f"/messages/{mid}/cup/start")
        g = next(g for g, _ in self.open_matches(mid) if self.a.id not in (g["a"], g["b"]))
        first, second = self.meta(g["message"])["players"]
        self.move(self.by[first], g["message"], 0)
        self.by[first].delete("/me", {"password": "parola123"})
        self.by[second].post(f"/messages/{g['message']}/move", {"move": "pes"})
        row = next(x for x in self.meta(mid)["rounds"][0] if x["message"] == g["message"])
        self.assertEqual(row["winner"], first)

    def test_tavla_over_http(self):
        mid = self.start("tavla")["id"]
        meta = self.meta(mid)
        me, other = self.by[meta["turn"]], self.b if meta["turn"] == self.a.id else self.a
        self.move(other, mid, "zar", 409)
        self.move(me, mid, "12/7", 409)
        with mock.patch.object(tavla, "roll", iter([3, 1]).__next__):
            meta = self.move(me, mid, "zar")
        self.assertEqual((meta["dice"], meta["left"]), ([3, 1], [3, 1]))
        self.move(me, mid, "zar", 409)
        self.move(me, mid, "geri", 409)
        for m in ("9/9", "bar/20"):
            self.move(me, mid, m, 422)
        meta = self.move(me, mid, meta["legal"][0])
        self.assertEqual(len(meta["left"]), 1)
        self.assertEqual(self.move(me, mid, "geri")["points"], tavla.SETUP)
        self.move(me, mid, self.meta(mid)["legal"][0])
        self.assertEqual(self.move(me, mid, self.meta(mid)["legal"][0])["turn"], other.id)

    # ── Turnuva ──
    def new_cup(self, game="xox", count=5, **more):
        mid = self.a.post(f"/channels/{self.ch}/cup", {"game": game, **more})["id"]
        for u in self.people[1:count]:
            core._hits.clear()
            u.post(f"/messages/{mid}/cup/join")
        return mid

    def open_matches(self, mid):
        return [(g, self.meta(g["message"])) for r in self.meta(mid)["rounds"] for g in r if g["winner"] is None and g["message"]]

    def test_bracket_shapes(self):
        for n in range(4, 17):
            rounds = cup.bracket(list(range(1, n + 1)))
            first = [(g["a"], g["b"]) for g in rounds[0]]
            self.assertEqual(sorted(x for m in first for x in m if x), list(range(1, n + 1)))
            self.assertNotIn((0, 0), first)
            self.assertEqual(len(rounds[-1]), 1)

    def test_cup_rules(self):
        mid = self.new_cup(count=3)
        self.a.post(f"/messages/{mid}/cup/join", code=409)
        self.a.post(f"/messages/{mid}/cup/start", code=409)
        self.people[3].post(f"/messages/{mid}/cup/join")
        self.b.post(f"/messages/{mid}/cup/start", code=403)
        User(self).post(f"/messages/{mid}/cup/join", code=404)
        self.a.post(f"/messages/{mid}/join", code=422)
        dm = self.a.post("/dms", {"user_ids": [self.b.id]})
        self.a.post(f"/channels/{dm['id']}/cup", {"game": "xox"}, 422)
        self.a.post(f"/messages/{mid}/cup/start")
        self.people[4].post(f"/messages/{mid}/cup/join", code=409)
        g, meta = self.open_matches(mid)[0]
        self.by[g["a"]].post(f"/messages/{g['message']}/rematch", code=409)
        self.assertEqual(self.by[g["a"]].get(f"/messages/{g['message']}/game")["message"]["thread_id"], mid)
        next(self.by[u] for u in (g["a"], g["b"]) if u != self.a.id).delete(f"/messages/{g['message']}", code=403)
        self.b.post(f"/messages/{mid}/cup/cancel", code=403)
        self.a.post(f"/messages/{mid}/cup/cancel")
        self.assertEqual(self.meta(mid)["state"], "cancelled")
        self.assertEqual(self.open_matches(mid)[-1][1]["state"], "cancelled")

    def test_cup_to_the_end(self):
        """Beş kişi: üç boş yer, beraberlik, hükmen galibiyet ve çekilme."""
        mid = self.new_cup()
        with self.b.ws() as ws, mock.patch.object(cup.random, "sample", lambda people, _: list(people)):  # b'nin ilk rakibi baştan belli olsun
            self.a.post(f"/messages/{mid}/cup/start")
            self.assertEqual(ws.wait("notification")["kind"], "game")
        meta = self.meta(mid)
        self.assertEqual(([len(r) for r in meta["rounds"]], sum(g["winner"] is not None for g in meta["rounds"][0])), ([4, 2, 1], 3))
        self.assertEqual(len(self.open_matches(mid)), 2)  # eleme maçı ve rakibi belli yarı final
        g = meta["rounds"][0][next(i for i, g in enumerate(meta["rounds"][0]) if g["winner"] is None)]
        for draws in range(2):
            m = next(x for x, _ in self.open_matches(mid) if {x["a"], x["b"]} == {g["a"], g["b"]})
            players = self.meta(m["message"])["players"]
            self.assertEqual(players, [g["a"], g["b"]][::-1 if draws else 1])
            for i, cell in enumerate((0, 1, 2, 4, 3, 5, 7, 6, 8)):
                self.move(self.by[players[i % 2]], m["message"], cell)
        m = next(x for x, _ in self.open_matches(mid) if {x["a"], x["b"]} == {g["a"], g["b"]})
        self.assertEqual((m["draws"], self.meta(m["message"])["game"]), (2, "rps"))
        self.move(self.by[g["a"]], m["message"], "tas")
        self.pass_time(m["message"], referee.MATCH + 1)  # b gelmedi
        meta = self.meta(mid)
        self.assertIn(g["a"], [x for r in meta["rounds"][1] for x in (r["a"], r["b"])])
        semis = self.open_matches(mid)
        self.assertEqual(len(semis), 2)
        quits = semis[0][0]["b"]
        self.by[quits].post(f"/messages/{mid}/cup/leave")
        self.assertEqual(self.meta(mid)["rounds"][2][0]["a"], semis[0][0]["a"])
        db.run("DELETE FROM messages WHERE id=?", semis[1][0]["message"])  # silinen maç yeniden açılır
        cup.mend()
        last = self.open_matches(mid)
        self.assertEqual(len(last), 1)
        self.pass_time(last[0][0]["message"], referee.MATCH + 1)  # xox: sırası olan kaybeder
        final = self.open_matches(mid)[0]
        self.move(self.by[final[0]["b"]], final[0]["message"], "pes")
        meta = self.meta(mid)
        self.assertEqual((meta["state"], meta["winner"]), ("done", final[0]["a"]))

    def test_both_absent(self):
        mid = self.new_cup("rps", 4)
        self.a.post(f"/messages/{mid}/cup/start")
        for g, _ in self.open_matches(mid):
            self.pass_time(g["message"], referee.MATCH + 1)
        self.assertEqual(self.meta(mid)["state"], "cancelled")

    # ── Curcuna ──
    def room(self, *people, rounds=1):
        for name, value in {"ready": 0, "away": 30}.items():
            p = mock.patch.dict(party.SECONDS, {name: value})
            p.start()
            self.addCleanup(p.stop)
        mid = self.a.post(f"/channels/{self.ch}/party", {"game": "curcuna", "rounds": rounds})["id"]
        for u in people:
            u.post(f"/messages/{mid}/party/join")
        return mid

    def soon(self, fn):
        """Odanın işlevini sunucunun olay döngüsünde çağırır."""
        async def run():
            return fn()
        return self.http.portal.call(run)

    def turn(self, ws, **match):
        while True:
            d = ws.wait("party")
            if d["phase"] in ("turn", "over") and all(d.get(k) == v for k, v in match.items()):
                return d

    def test_curcuna(self):
        mid = self.room(self.b)
        with self.a.ws() as a, self.b.ws() as b, self.c.ws() as c:
            self.a.post(f"/messages/{mid}/party/start")
            for ws in (a, b, c):
                ws.send("party_open", {"message_id": mid})
            st = self.turn(a)
            self.c.post(f"/messages/{mid}/party/join", code=409)
            self.assertEqual((len(st["hand"]), st["counts"], st["up"]), (7, {str(self.a.id): 7, str(self.b.id): 7}, self.a.id))
            watch = self.turn(c)
            self.assertEqual((watch["hand"], watch["can"]), ([], []))
            room = party.rooms[mid]
            self.assertEqual(sorted(room.deck + room.pile + sum(room.hands.values(), [])), sorted(curcuna.DECK))
            room.hands = {self.a.id: ["ni", "c5", "n3"], self.b.id: ["*k", "ci", "y7"]}
            room.pile, room.suit, room.event = ["n9"], "n", {}
            b.send("curcuna_play", {"message_id": mid, "card": "ci"})
            self.assertEqual(b.wait("error")["for"], "curcuna_play")  # sırası değil
            a.send("curcuna_play", {"message_id": mid, "card": "c5"})
            self.assertEqual(a.wait("error")["for"], "curcuna_play")
            a.send("curcuna_play", {"message_id": mid, "card": "ni"})
            st = self.turn(b, pending=2)
            self.assertEqual(sorted(st["can"]), ["*k", "ci"])
            self.assertNotIn("c5", json.dumps(st))  # rakibin eli görünmez
            b.send("curcuna_play", {"message_id": mid, "card": "*k"})
            self.assertEqual(b.wait("error")["for"], "curcuna_play")  # takım seçilmedi
            b.send("curcuna_play", {"message_id": mid, "card": "*k", "suit": "c"})
            self.assertEqual(self.turn(a, pending=6)["can"], [])
            a.send("curcuna_take", {"message_id": mid})
            st = self.turn(a, pending=0)
            self.assertEqual((len(st["hand"]), st["up"], st["suit"]), (8, self.b.id, "c"))
            b.send("curcuna_play", {"message_id": mid, "card": "ci"})
            st = self.turn(a, pending=2)
            self.assertEqual(st["risk"], self.b.id)
            a.send("curcuna_catch", {"message_id": mid})  # hemen yakalanmaz
            a.drain()
            self.assertEqual(len(room.hands[self.b.id]), 1)
            room.risk = (self.b.id, 0)
            a.send("curcuna_catch", {"message_id": mid})
            self.assertEqual(self.turn(a, risk=None)["event"]["kind"], "catch")
            self.assertEqual(len(room.hands[self.b.id]), 3)
            room.hands[self.a.id], room.pending, room.suit, room.pile = ["n1", "n2"], 0, "n", ["n9"]
            a.send("curcuna_call", {"message_id": mid})
            a.send("curcuna_play", {"message_id": mid, "card": "n1"})
            self.assertIsNone(self.turn(b, suit="n", up=self.b.id, pending=0)["risk"])
            room.hands[self.b.id] = ["y1", "a9"]
            self.soon(room.pass_on)
            a.send("curcuna_play", {"message_id": mid, "card": "n2"})
            st = self.turn(c, phase="over")
            self.assertEqual({p["id"]: p["score"] for p in st["players"]}, {self.a.id: 100, self.b.id: 40})
            self.assertEqual(st["shown"][str(self.b.id)], ["y1", "a9"])
            self.soon(room.advance)
        self.assertEqual((self.meta(mid)["state"], self.meta(mid)["winner"]), ("done", self.a.id))

    def test_curcuna_leave_and_slow(self):
        mid = self.room(self.b, self.c, rounds=2)
        with self.a.ws() as a, self.b.ws() as b, self.c.ws() as c:
            self.a.post(f"/messages/{mid}/party/start")
            for ws in (a, b, c):
                ws.send("party_open", {"message_id": mid})
            self.turn(a)
            room = party.rooms[mid]
            room.pile, room.suit, room.hands[self.a.id] = ["n9"], "n", ["no", "n1", "n2"]
            a.send("curcuna_play", {"message_id": mid, "card": "no"})
            self.assertEqual(self.turn(a, way=-1)["up"], self.c.id)
            size = len(room.deck)
            self.c.post(f"/messages/{mid}/party/leave")
            self.assertEqual((room.now_up, len(room.deck)), (self.b.id, size + 7))
            self.soon(room.skip_slow)
            self.assertEqual((room.now_up, len(room.hands[self.b.id])), (self.a.id, 8))
            self.b.post(f"/messages/{mid}/party/leave")
        self.assertEqual(self.meta(mid)["state"], "cancelled")

    def test_curcuna_plays_through(self):
        """Rastgele oynayan dört kişi: kart kaybolmaz, el biter."""
        mid = self.room(self.b, self.c, self.people[3])
        rng = random.Random(4)

        async def run():
            _, meta = party.load(mid, self.a.id)
            room = curcuna.Curcuna(mid, meta)
            room.here = lambda: list(room.players)
            room.enter = lambda phase, *_: setattr(room, "phase", phase)
            room.advance()
            while room.phase == "turn":
                up = room.now_up
                can = room.view(up)["can"]
                if can and rng.random() < .9:
                    room.play(up, rng.choice(can), rng.choice(curcuna.SUITS))
                elif room.drawn is None:
                    room.take(up)
                else:
                    room.pass_on()
                self.assertEqual(sorted(room.deck + room.pile + sum(room.hands.values(), [])), sorted(curcuna.DECK))
            return room
        for _ in range(20):
            room = self.http.portal.call(run)
            self.assertEqual(room.phase, "over")


if __name__ == "__main__":
    unittest.main()
