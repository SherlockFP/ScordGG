import io
import json
import os
import unittest
from unittest import mock

from tests.helpers import ApiTest, User

from scord import community, core, db

HOUR = 3600_000


class Community(ApiTest):
    def setUp(self):
        super().setUp()
        self.owner, self.user = User(self, "sahip"), User(self, "uye")
        self.s = self.owner.post("/servers", {"name": "Deneme"})
        self.sid = self.s["id"]
        self.user.post(f"/invites/{self.s['invite']}")

    def on_loop(self, fn, *args):
        async def run():
            return fn(*args)
        return self.http.portal.call(run)

    def event(self, **kw):
        return {"title": "Film gecesi", "description": "", "location": "Sesli", "starts_at": core.now() + HOUR} | kw

    def test_event_lifecycle(self):
        path = f"/servers/{self.sid}/events"
        self.user.post(path, self.event(), 403)
        User(self).post(path, self.event(), 404)
        User(self).get(path, 404)
        self.owner.post(path, self.event(starts_at=core.now() - 1), 422)
        self.owner.post(path, self.event(title=""), 422)
        self.owner.post(path, self.event(cover=self.user.upload()), 422)
        with self.user.ws() as ws:
            e = self.owner.post(path, self.event(cover=self.owner.upload()))
            self.assertEqual(ws.wait("event_update")["event"], e)
            self.assertEqual(ws.wait("message")["message"]["meta"]["event"], "event")
            self.assertEqual(e["going"], [self.owner.id])
            self.assertCountEqual(self.user.put(f"/events/{e['id']}/rsvp")["going"], [self.owner.id, self.user.id])
            self.user.put(f"/events/{e['id']}/rsvp")
            self.assertEqual(len(self.owner.get(path)[0]["going"]), 2)
            self.assertEqual(self.user.delete(f"/events/{e['id']}/rsvp")["going"], [self.owner.id])
            self.user.patch(f"/events/{e['id']}", {"title": "x"}, 403)
            self.user.delete(f"/events/{e['id']}", code=403)
            new = self.owner.patch(f"/events/{e['id']}", {"title": "Oyun gecesi"})
            self.assertEqual((new["title"], new["cover"], new["starts_at"]), ("Oyun gecesi", e["cover"], e["starts_at"]))
            User(self).put(f"/events/{e['id']}/rsvp", code=404)
            self.user.put(f"/events/{e['id']}/rsvp")
            ws.drain()
            self.user.post(f"/servers/{self.sid}/leave")
            self.assertEqual(self.owner.get(path)[0]["going"], [self.owner.id])
        self.owner.delete(f"/events/{e['id']}")
        self.assertEqual(self.owner.get(path), [])

    def test_reminder_once_and_again_after_reschedule(self):
        e = self.owner.post(f"/servers/{self.sid}/events", self.event(starts_at=core.now() + 10 * 60_000))
        self.owner.post(f"/servers/{self.sid}/events", self.event(starts_at=core.now() + HOUR))
        with self.owner.ws() as ws:
            self.on_loop(community.tick)
            n = ws.wait("notification")
            self.assertEqual((n["kind"], n["data"]["event_id"], n["data"]["title"]), ("event", e["id"], e["title"]))
            self.on_loop(community.tick)
            self.assertNotIn("notification", [t for t, _ in ws.drain()])
            self.owner.patch(f"/events/{e['id']}", {"starts_at": core.now() + 5 * 60_000})
            self.on_loop(community.tick)
            ws.wait("notification")

    def test_xp_and_level_up(self):
        ch = db.one("SELECT * FROM channels WHERE id=?", self.s["welcome_channel"])
        with mock.patch("random.randint", return_value=25), self.user.ws() as ws:
            for expected in (25, 25):  # ikinci mesaj aynı dakikada: XP yok
                self.on_loop(community.award_xp, self.sid, self.user.id, ch)
                self.assertEqual(core.member(self.sid, self.user.id)["xp"], expected)
            db.run("UPDATE members SET xp_at=0 WHERE user_id=?", self.user.id)
            self.on_loop(community.award_xp, self.sid, self.user.id, ch)
            self.assertEqual(ws.wait("member_update")["member"]["xp"], 50)
            got = dict(ws.drain())
            self.assertEqual(got["notification"]["data"], {"server_id": self.sid, "level": 1})
            self.assertEqual(got["message"]["message"]["meta"]["event"], "level")
        self.on_loop(community.award_xp, self.sid, User(self).id, ch)  # üye olmayana etkisiz
        board = self.owner.get(f"/servers/{self.sid}/leaderboard")
        self.assertEqual([(b["user"]["id"], b["xp"], b["level"], b["rank"]) for b in board], [(self.user.id, 50, 1, 1), (self.owner.id, 0, 0, 2)])
        User(self).get(f"/servers/{self.sid}/leaderboard", 404)

    def test_message_awards_xp(self):
        self.user.post(f"/channels/{self.s['welcome_channel']}/messages", {"content": "selam"})
        self.assertGreaterEqual(core.member(self.sid, self.user.id)["xp"], 15)

    def test_config(self):
        env = {"SCORD_TURN_URLS": "turn:a:3478, turns:a:443", "SCORD_TURN_USERNAME": "u", "SCORD_TURN_CREDENTIAL": "p",
               "SCORD_STUN_URLS": "stun:b:1", "SCORD_GIPHY_KEY": ""}
        with mock.patch.dict(os.environ, env):
            c = self.user.get("/config")
        self.assertEqual(c["ice"], [{"urls": ["stun:b:1"]}, {"urls": ["turn:a:3478", "turns:a:443"], "username": "u", "credential": "p"}])
        self.assertEqual((c["turn"], c["gifs"]), (True, False))
        self.user.http.cookies.clear()
        self.user.get("/config", 401)

    def test_gifs(self):
        img = lambda host: {"title": "Kedi", "images": {"original": {"url": f"https://{host}/a.gif?cid=1"}, "fixed_width": {"url": f"https://{host}/b.gif?cid=1"}}}
        reply = json.dumps({"data": [img("media.giphy.com"), img("kotu.example")]}).encode()
        community._gifs.clear()
        with mock.patch.dict(os.environ, {"SCORD_GIPHY_KEY": ""}):
            self.user.get("/gifs?q=kedi", 404)
        with mock.patch.dict(os.environ, {"SCORD_GIPHY_KEY": "gizli"}):
            with mock.patch.object(community, "urlopen", side_effect=lambda *a, **k: io.BytesIO(reply)) as net:
                want = [{"url": "https://media.giphy.com/a.gif", "preview": "https://media.giphy.com/b.gif", "title": "Kedi"}]
                self.assertEqual(self.user.get("/gifs?q=kedi"), want)
                self.assertEqual(self.user.get("/gifs?q=Kedi"), want)
                self.assertEqual(net.call_count, 1)
            with mock.patch.object(community, "urlopen", side_effect=TimeoutError):
                self.assertNotIn("gizli", str(self.user.get("/gifs?q=baska", 502)))


if __name__ == "__main__":
    unittest.main()
