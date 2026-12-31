from unittest.mock import patch

from tests.helpers import ApiTest, User

from scord import core, db, progress


def befriend(a, b):
    a.post("/friends", {"user_id": b.id})
    b.put(f"/friends/{a.id}")


class StreakTest(ApiTest):
    def setUp(self):
        super().setUp()
        self.a, self.b = User(self), User(self)
        befriend(self.a, self.b)
        self.dm = self.a.post("/dms", {"user_ids": [self.b.id]})["id"]
        self.day = 20_000

    def on(self, day, *users):
        core._hits.clear()
        with patch("scord.progress.today", return_value=day):
            for u in users:
                u.post(f"/channels/{self.dm}/messages", {"content": "selam"})

    def streak(self, user, day):
        with patch("scord.progress.today", return_value=day):
            return next(iter(progress.streaks(user.id)), None)

    def test_counts_days_both_wrote(self):
        self.on(100, self.a, self.a)
        s = self.streak(self.a, 100)
        self.assertEqual((s["user_id"], s["count"], s["my_day"], s["their_day"]), (self.b.id, 0, 100, 0))
        self.on(100, self.b, self.a)
        self.on(101, self.b)
        self.assertEqual(self.streak(self.a, 101)["count"], 1)
        self.on(101, self.a)
        s = self.streak(self.b, 102)
        self.assertEqual((s["count"], s["day"], s["best"]), (2, 101, 2))

    def test_lapses_after_a_missed_day(self):
        self.on(100, self.a, self.b)
        self.on(101, self.a, self.b)
        self.on(102, self.a)  # b yazmadı
        self.assertLess(self.streak(self.a, 103)["day"], 102)  # istemci day < dün olan seriyi bitmiş sayar
        self.on(103, self.a, self.b)
        s = self.streak(self.a, 103)
        self.assertEqual((s["count"], s["best"]), (1, 2))
        self.assertIsNone(self.streak(self.a, 105))

    def test_milestone_message_badge_and_event(self):
        for d in range(100, 106):
            self.on(d, self.a, self.b)
        with self.b.ws() as ws:
            self.on(106, self.a, self.b)
            events = ws.drain()
        self.assertEqual([d["count"] for t, d in events if t == "streak"], [6, 7])
        self.assertEqual([d["message"]["meta"] for t, d in events if t == "message" and d["message"]["kind"] == "system"], [{"event": "streak", "count": 7}])
        self.assertEqual([d["data"] for t, d in events if t == "notification"], [{"badge": "seri7"}])
        self.assertIn("seri7", [b["id"] for b in self.b.get(f"/users/{self.a.id}")["badges"]])

    def test_only_friends_have_streaks(self):
        self.a.delete(f"/friends/{self.b.id}")
        self.on(100, self.a, self.b)
        self.assertIsNone(db.one("SELECT 1 FROM streaks WHERE a_id=? OR b_id=?", self.a.id, self.a.id))

    def test_istanbul_midnight(self):
        with patch("scord.progress.now", return_value=progress.DAY * 5 - 3 * progress.HOUR):  # 21.00 UTC = 00.00 İstanbul
            self.assertEqual(progress.today(), 5)
        with patch("scord.progress.now", return_value=progress.DAY * 5 - 3 * progress.HOUR - 1):
            self.assertEqual(progress.today(), 4)


class BadgeTest(ApiTest):
    def setUp(self):
        super().setUp()
        self.u = User(self)

    def mine(self):
        return {b["id"]: b for b in self.u.get("/me/badges")}

    def test_new_user_sees_progress(self):
        got = self.mine()
        self.assertEqual({b["at"] for b in got.values()}, {None})
        self.assertEqual((got["mesaj100"]["progress"], got["mesaj100"]["goal"]), (0, 100))
        self.assertEqual(self.u.get(f"/users/{self.u.id}")["badges"], [])

    def test_first_server_post_event_notify_once(self):
        with self.u.ws() as ws:
            sid = self.u.post("/servers", {"name": "Bir"})["id"]
            self.u.post("/servers", {"name": "İki"})
            self.u.post("/posts", {"content": "ilk", "visibility": "public"})
            self.u.post(f"/servers/{sid}/events", {"title": "Oyun", "starts_at": core.now() + 3600_000})
            got = [d["data"]["badge"] for t, d in ws.drain() if t == "notification"]
        self.assertEqual(got, ["sunucu", "gonderi", "etkinlik"])
        self.assertEqual(len(self.u.get("/me/events")), 1)
        self.assertEqual(User(self).get("/me/events"), [])

    def test_message_and_night_badges_from_history(self):
        cid = self.u.post("/servers", {"name": "Bir"})["channels"][0]["id"]
        night = (core.now() // progress.DAY - 3) * progress.DAY  # 00.00 UTC = 03.00 İstanbul
        for i in range(99):
            at = night if i < 19 else night + 12 * progress.HOUR
            db.insert("messages", id=core.id_at(at) + i, channel_id=cid, author_id=self.u.id, content="x")
        # Kimliği hesaptan eski mesaj "eski" rozetidir; burada sınanan o değil
        got = self.mine()
        self.assertEqual((got["mesaj100"]["progress"], got["gece"]["progress"], got["mesaj1000"]["progress"]), (99, 19, 99))
        with self.u.ws() as ws:
            self.u.post(f"/channels/{cid}/messages", {"content": "yüzüncü"})
            self.assertIn({"badge": "mesaj100"}, [d["data"] for t, d in ws.drain() if t == "notification"])
        self.assertIsNotNone(self.mine()["mesaj100"]["at"])

    def test_old_scord_messages_give_the_legacy_badge(self):
        cid = self.u.post("/servers", {"name": "Bir"})["channels"][0]["id"]
        self.assertIsNone(self.mine()["eski"]["at"])
        db.insert("messages", id=self.u.id - 5000, channel_id=cid, author_id=self.u.id, content="eski")
        self.assertIsNotNone(self.mine()["eski"]["at"])

    def test_game_winner(self):
        rival = User(self)
        s = self.u.post("/servers", {"name": "Bir"})
        rival.post(f"/invites/{s['invite']}")
        g = self.u.post(f"/channels/{s['channels'][0]['id']}/games", {"game": "xox", "opponent": rival.id})
        for who, at in ((self.u, 0), (rival, 3), (self.u, 1), (rival, 4), (self.u, 2)):
            who.post(f"/messages/{g['id']}/move", {"move": at})
        self.assertIsNotNone(self.mine()["galip"]["at"])
        self.assertNotIn("galip", [b["id"] for b in rival.get(f"/users/{rival.id}")["badges"]])

    def test_blocked_user_sees_no_badges(self):
        other = User(self)
        self.u.post("/servers", {"name": "Bir"})
        self.assertTrue(other.get(f"/users/{self.u.id}")["badges"])
        self.u.put(f"/blocks/{other.id}")
        self.assertEqual(other.get(f"/users/{self.u.id}")["badges"], [])
