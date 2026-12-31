import json
import unittest

from tests.helpers import ApiTest, User

from scord import db, games


class Games(ApiTest):
    def setUp(self):
        super().setUp()
        self.a, self.b, self.c = User(self, "Ayse"), User(self, "Berk"), User(self, "Can")
        s = self.a.post("/servers", {"name": "Oyun", "template": "bos"})
        for u in (self.b, self.c):
            u.post(f"/invites/{s['invite']}")
        self.ch = self.a.post(f"/servers/{s['id']}/channels", {"name": "oyun", "kind": "text"})["id"]

    def start(self, game, **more):
        return self.a.post(f"/channels/{self.ch}/games", {"game": game, **more})

    def move(self, u, g, move, code=200):
        r = u.post(f"/messages/{g['id']}/move", {"move": move}, code)
        return r["meta"] if code == 200 else None

    def test_xox_open_game(self):
        g = self.start("xox")
        self.assertEqual((g["meta"]["state"], g["meta"]["players"], g["meta"]["turn"]), ("waiting", [self.a.id, None], None))
        self.move(self.a, g, 0, 409)
        self.a.post(f"/messages/{g['id']}/join", code=409)
        User(self, "Yabanci").post(f"/messages/{g['id']}/join", code=404)
        with self.a.ws() as ws:
            self.b.post(f"/messages/{g['id']}/join")
            self.assertEqual(ws.wait("message_update")["meta"]["turn"], self.a.id)
            self.assertEqual(ws.wait("notification")["kind"], "game")
        self.c.post(f"/messages/{g['id']}/join", code=409)
        self.move(self.c, g, 0, 403)
        self.move(self.b, g, 0, 409)
        for bad in (9, -1, "x", "0"):
            self.move(self.a, g, bad, 422)
        self.move(self.a, g, 0)
        self.move(self.b, g, 0, 409)
        self.a.post(f"/messages/{g['id']}/rematch", code=409)
        for u, m in ((self.b, 3), (self.a, 1), (self.b, 4)):
            self.move(u, g, m)
        end = self.move(self.a, g, 2)
        self.assertEqual((end["state"], end["winner"], end["line"], end["turn"]), ("done", self.a.id, [0, 1, 2], None))
        self.move(self.b, g, 8, 409)
        r = self.a.post(f"/messages/{g['id']}/rematch")
        self.assertEqual((r["meta"]["players"], r["meta"]["turn"]), ([self.b.id, self.a.id], self.b.id))
        self.assertEqual(self.b.post(f"/messages/{g['id']}/rematch")["id"], r["id"])
        self.c.post(f"/messages/{g['id']}/rematch", code=403)

    def test_xox_draw(self):
        g = self.start("xox", opponent=self.b.id)
        for i, m in enumerate((0, 1, 2, 4, 3, 5, 7, 6, 8)):
            end = self.move((self.a, self.b)[i % 2], g, m)
        self.assertEqual((end["winner"], "line" in end), ("draw", False))

    def test_connect4(self):
        g = self.start("connect4", opponent=self.b.id)
        self.assertEqual(self.move(self.a, g, 3)["board"][38], 0)
        self.assertEqual(self.move(self.b, g, 3)["board"][31], 1)
        self.move(self.a, g, 7, 422)
        for u, m in ((self.a, 4), (self.b, 4), (self.a, 5), (self.b, 5)):
            self.move(u, g, m)
        end = self.move(self.a, g, 6)
        self.assertEqual((end["winner"], end["line"]), (self.a.id, [38, 39, 40, 41]))
        g = self.start("connect4", opponent=self.b.id)
        for i in range(6):
            self.move((self.a, self.b)[i % 2], g, 0)
        self.move(self.a, g, 0, 409)

    def test_lines(self):
        board = [None] * 42
        for c in (35, 29, 23, 17):
            board[c] = 1
        self.assertEqual(games.winning_line(board, 7, 6, 4, 23), [17, 23, 29, 35])
        wrap = [None] * 42
        for c in (5, 6, 7, 8):  # satır sonundan sarkan dizi kazanmaz
            wrap[c] = 0
        self.assertIsNone(games.winning_line(wrap, 7, 6, 4, 6))

    def test_rps(self):
        with self.b.ws() as ws:
            g = self.start("rps", opponent=self.b.id)
            self.assertEqual(ws.wait("notification")["data"]["message_id"], g["id"])
            meta = self.move(self.a, g, "tas")
            self.assertEqual(meta["chosen"], [True, False])
            self.assertNotIn("tas", json.dumps(ws.wait("message_update")["meta"]))
        self.assertNotIn("secret", meta)
        self.move(self.a, g, "kagit", 409)
        self.move(self.b, g, "ates", 422)
        meta = self.move(self.b, g, "makas")
        self.assertEqual((meta["moves"], meta["score"], meta["chosen"]), (["tas", "makas"], [1, 0], [False, False]))
        self.move(self.a, g, "tas"), self.move(self.b, g, "tas")
        for _ in range(2):
            self.move(self.b, g, "makas")
            meta = self.move(self.a, g, "tas")
        self.assertEqual((meta["winner"], meta["score"], len(meta["rounds"]), meta["state"]), (self.a.id, [3, 0], 4, "done"))

    def test_opponent_rules(self):
        path = f"/channels/{self.ch}/games"
        self.a.post(path, {"game": "xox", "opponent": self.a.id}, 422)
        self.a.post(path, {"game": "xox", "opponent": User(self).id}, 422)
        self.a.post(path, {"game": "satranc"}, 422)
        m = self.a.post(f"/channels/{self.ch}/messages", {"content": "x"})
        self.move(self.a, m, 0, 422)
        db.run("UPDATE members SET timeout_until=? WHERE user_id=?", 1 << 50, self.b.id)
        self.b.post(f"/messages/{self.start('xox')['id']}/join", code=403)


if __name__ == "__main__":
    unittest.main()
