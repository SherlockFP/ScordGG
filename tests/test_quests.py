import json
import time
from unittest.mock import patch

from tests.helpers import ApiTest, User
from scord import core, cosmetics, db, hub, progress, quests, views, voice


def give(u, *ids):
    """Günün görevlerini sabitler."""
    db.run("DELETE FROM quests WHERE user_id=?", u.id)
    for slot, id_ in enumerate(ids):
        db.insert("quests", user_id=u.id, day=progress.today(), id=id_, slot=slot)


def state(u):
    return {i["id"]: i for i in u.get("/me/quests")["items"]}


class Quests(ApiTest):
    def setUp(self):
        super().setUp()
        self.a, self.b = User(self, "ada"), User(self, "bora")
        self.a.post("/friends", {"user_id": self.b.id}); self.b.put(f"/friends/{self.a.id}")
        self.s = self.a.post("/servers", {"name": "Ev", "template": "bos"}); self.b.post(f"/invites/{self.s['invite']}")
        self.ch = next(c["id"] for c in self.s["channels"] if c["kind"] == "text")

    def test_every_query_runs(self):
        args = quests._args(self.a.id)
        for id_, q in quests.QUESTS.items():
            self.assertEqual(quests._amount(q, id_, args), 0, id_)
            self.assertIn(q.group, quests.GROUPS)
            if q.need:
                quests._val(q.need, args)
        self.assertGreaterEqual(len(quests.QUESTS), 30)

    def test_pick_is_stable_varied_and_possible(self):
        first = self.a.get("/me/quests")
        self.assertEqual(len(first["items"]), 3)
        self.assertEqual([i["id"] for i in first["items"]], [i["id"] for i in self.a.get("/me/quests")["items"]])
        self.assertEqual(len({quests.QUESTS[i["id"]].group for i in first["items"]}), 3)
        lonely = User(self, "yalniz")  # sunucusu ve arkadaşı yok
        for i in lonely.get("/me/quests")["items"]:
            self.assertNotIn(quests.QUESTS[i["id"]].need, (quests._SERVER, quests._FRIEND, quests._CHAT))
        tomorrow = core.now() + progress.DAY
        with patch.object(progress, "now", lambda: tomorrow):
            self.assertFalse({i["id"] for i in first["items"]} & {i["id"] for i in self.a.get("/me/quests")["items"]})

    def test_reward_once_and_live(self):
        give(self.a, "selam", "tepki", "kaydet")
        m = self.b.post(f"/channels/{self.ch}/messages", {"content": "merhaba"})
        with self.a.ws() as ws:
            self.a.post(f"/users/{self.b.id}/wave")
            d = ws.wait("quests")
            self.assertEqual((d["fresh"], d["stars"]), (["selam"], 10))
            self.a.put(f"/messages/{m['id']}/reactions/👍")
            d = ws.wait("quests")
            self.assertEqual((d["fresh"], d["items"][1]["progress"], d["items"][1]["done"]), ([], 1, False))
            self.a.put(f"/messages/{m['id']}/save")
            self.assertEqual(ws.wait("quests")["stars"], 20)
            self.a.delete(f"/messages/{m['id']}/save")
            self.a.put(f"/messages/{m['id']}/save")
        self.assertTrue(state(self.a)["kaydet"]["done"])
        self.assertEqual(cosmetics.stars(self.a.id), 20)
        self.assertEqual(cosmetics.stars(self.b.id), 0)

    def test_failed_request_and_own_message_do_not_count(self):
        give(self.a, "selam", "tepki", "bekleyen")
        self.a.post(f"/users/{self.a.id}/wave", code=422)
        m = self.a.post(f"/channels/{self.ch}/messages", {"content": "kendim"})
        self.a.put(f"/messages/{m['id']}/reactions/👍")
        other = self.b.post(f"/channels/{self.ch}/messages", {"content": "geliyor musun?"})
        self.a.post(f"/channels/{self.ch}/messages", {"content": "evet", "reply_to": other["id"]})  # hemen verilen yanıt "bekleyen" değildir
        self.assertEqual([i["progress"] for i in state(self.a).values()], [0, 0, 0])
        old = other["id"] - (20 * 60_000 << 10)
        db.run("UPDATE messages SET id=? WHERE id=?", old, other["id"])
        db.run("UPDATE messages SET reply_to=? WHERE reply_to=?", old, other["id"])
        self.assertTrue(state(self.a)["bekleyen"]["done"] or core.id_time(old) < quests._args(self.a.id)["ms"])

    def test_game_finished_by_opponent(self):
        give(self.a, "xox", "oyun", "rovans")
        g = self.a.post(f"/channels/{self.ch}/games", {"game": "xox", "opponent": self.b.id})
        for who, at in ((self.a, 0), (self.b, 3), (self.a, 1), (self.b, 4), (self.a, 8), (self.b, 5)):
            who.post(f"/messages/{g['id']}/move", {"move": at})
        with self.a.ws():
            quests.tick()
            self.assertEqual(cosmetics.stars(self.a.id), 20)
        self.a.post(f"/messages/{g['id']}/rematch")
        self.assertTrue(state(self.a)["rovans"]["done"])

    def test_word(self):
        give(self.a, "kelime")
        from scord import daily
        self.a.post("/word", {"guess": daily.word_of(daily.today()), "day": daily.today().isoformat()})
        self.assertTrue(state(self.a)["kelime"]["done"])

    def test_voice_minutes_need_company(self):
        give(self.a, "ses")
        room = {self.a.id: {"deaf": False, "screen": False}}
        with patch.dict(voice.rooms, {77: room}), patch.object(quests, "_last", time.monotonic() - 30):
            quests.tick()
            self.assertEqual(state(self.a)["ses"]["progress"], 0)
            room[self.b.id] = {"deaf": False, "screen": False}
            for _ in range(10):
                quests._last -= 60
                quests.tick()
            self.assertEqual((state(self.a)["ses"]["progress"], state(self.a)["ses"]["done"]), (10, True))
            self.assertEqual(db.val("SELECT n FROM day_counts WHERE user_id=? AND key='ses'", self.b.id), 600)


class Collection(ApiTest):
    def setUp(self):
        super().setUp()
        self.u = User(self, "ada")

    def worn(self):
        return views.user(self.u.id)["look"]

    def test_catalog(self):
        kinds = [i.kind for i in cosmetics.ITEMS.values()]
        self.assertEqual({k: kinds.count(k) for k in cosmetics.KINDS}, {"frame": 24, "name": 10, "card": 12, "enter": 8, "bubble": 8})
        for i in cosmetics.ITEMS.values():
            self.assertFalse(i.price and i.badge)
            self.assertTrue(i.badge is None or i.badge in progress.BADGES)

    def test_only_owned_can_be_worn(self):
        self.assertIsNone(self.worn())
        self.assertEqual(self.u.put("/me/look", {"frame": "halka", "name": "deniz"}), {"frame": "halka", "name": "deniz"})
        self.u.put("/me/look", {"frame": "simit"}, code=403)
        self.u.put("/me/look", {"frame": "tac"}, code=403)
        self.u.put("/me/look", {"frame": "deniz"}, code=422)
        self.u.put("/me/look", {"frame": "x"}, code=422)
        self.assertEqual(self.worn(), {"frame": "halka", "name": "deniz"})
        self.u.put("/me/look", {"name": None})
        self.assertEqual(self.worn(), {"frame": "halka"})
        self.u.put("/me/look", {"frame": None})
        self.assertIsNone(self.worn())

    def test_unlock_spends_once(self):
        self.assertIn("30 yıldız", self.u.post("/cosmetics/simit", code=422)["detail"])
        db.insert("stars", user_id=self.u.id, earned=50)
        self.assertEqual(self.u.post("/cosmetics/simit")["stars"], 20)
        self.u.post("/cosmetics/simit", code=409)
        self.u.post("/cosmetics/papatya", code=422)
        self.u.post("/cosmetics/tac", code=422)
        self.u.post("/cosmetics/yok", code=404)
        self.assertEqual(cosmetics.stars(self.u.id), 20)
        self.u.put("/me/look", {"frame": "simit"})
        self.u.post("/servers", {"name": "Ev", "template": "bos"})  # Kurucu rozeti
        self.assertTrue(next(i for i in self.u.get("/cosmetics")["items"] if i["id"] == "tac")["owned"])
        self.u.put("/me/look", {"frame": "tac"})

    def test_card_costs_no_query_and_survives_restart(self):
        self.u.put("/me/look", {"frame": "halka"})
        row, seen = db.one("SELECT * FROM users WHERE id=?", self.u.id), []
        views.user(row)
        db.con.set_trace_callback(seen.append)
        views.user(row)
        db.con.set_trace_callback(None)
        self.assertEqual(seen, [])
        cosmetics._con = None  # sunucu yeniden başladı
        db.run("UPDATE cosmetics_worn SET look=? WHERE user_id=?", json.dumps({"frame": "halka", "name": "silinmis", "card": "halka"}), self.u.id)
        self.assertEqual(self.worn(), {"frame": "halka"})

    def test_others_see_it(self):
        b = User(self, "bora")
        s = self.u.post("/servers", {"name": "Ev", "template": "bos"}); b.post(f"/invites/{s['invite']}")
        with b.ws() as ws:
            ws.drain()
            self.u.put("/me/look", {"frame": "halka"})
            self.assertEqual(ws.wait("user_update")["look"], {"frame": "halka"})


class Recap(ApiTest):
    def test_only_own_data(self):
        a, b = User(self, "ada"), User(self, "bora")
        s = a.post("/servers", {"name": "Ev", "template": "bos"}); b.post(f"/invites/{s['invite']}")
        ch = next(c["id"] for c in s["channels"] if c["kind"] == "text")
        m = a.post(f"/channels/{ch}/messages", {"content": "selam"})
        a.post(f"/channels/{ch}/messages", {"content": "naber"}); b.post(f"/channels/{ch}/messages", {"content": "iyi"})
        b.put(f"/messages/{m['id']}/reactions/❤️"); a.put(f"/messages/{m['id']}/reactions/🔥")
        dm = a.post("/dms", {"user_ids": [b.id]})
        a.post(f"/channels/{dm['id']}/messages", {"content": "özel"})
        year = quests._args(a.id)["date"][:4]
        r = a.get(f"/me/recap?period={year}")
        self.assertEqual((r["messages"], r["active_days"], sum(r["hours"]), r["reactions_got"]), (3, 1, 3, 1))
        self.assertEqual((r["loved"]["text"], r["emojis"]), ("selam", [{"emoji": "🔥", "count": 1}]))
        self.assertEqual((r["people"][0]["user"]["id"], r["places"][0]["server"]), (b.id, "Ev"))
        self.assertEqual(r["periods"][0], year)
        self.assertEqual(b.get(f"/me/recap?period={year}")["messages"], 1)
        self.assertEqual(a.get(f"/me/recap?period={int(year) - 1}")["messages"], 0)
        b.post(f"/servers/{s['id']}/leave")
        self.assertEqual(b.get(f"/me/recap?period={year}")["places"], [])
        for bad in ("2026-13", "x", "2026-1"):
            a.get(f"/me/recap?period={bad}", code=422)
        a.get("/me/recap")
