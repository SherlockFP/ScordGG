"""Masa görünümü: sandalyeler, fısıltı bayrağı ve odanın sahnesi."""
from tests.helpers import ApiTest, User

from scord import voice


class TableTest(ApiTest):
    def setUp(self):
        super().setUp()
        self.a, self.b, self.c = User(self), User(self), User(self)
        s = self.a.post("/servers", {"name": "Masa"})
        for u in (self.b, self.c):
            u.post(f"/invites/{s['invite']}")
        self.sid, self.vc = s["id"], next(c["id"] for c in s["channels"] if c["kind"] == "voice")
        self.tc = next(c["id"] for c in s["channels"] if c["kind"] == "text")

    def join(self, w, **kw):
        w.send("voice_join", {"channel_id": self.vc, "muted": False, "deaf": False, **kw})
        w.wait("voice_joined")
        w.drain()

    def seats(self, key="seat"):
        return [s[key] for s in voice.states(self.vc)]

    def test_seats(self):
        with self.a.ws() as wa, self.b.ws() as wb, self.c.ws() as wc:
            self.join(wa), self.join(wb), self.join(wc)
            self.assertEqual(self.seats(), [0, 1, 2])
            wa.drain(), wb.drain()
            wb.send("voice_state", {"seat": 5})
            wb.drain()
            self.assertEqual([s["seat"] for s in wa.wait("voice")["states"]], [0, 5, 2])
            wa.send("voice_state", {"seat": 5, "muted": True})  # dolu: istek bütünüyle geri çevrilir
            self.assertEqual(wa.wait("error")["for"], "voice_state")
            for bad in (-1, voice.SEATS, 1 << 60, "3", 2.5, None, True, [1]):
                wa.send("voice_state", {"seat": bad})
                self.assertEqual(wa.wait("error")["for"], "voice_state")
            self.assertEqual((self.seats(), voice.states(self.vc)[0]["muted"]), ([0, 5, 2], False))
            # Kopup dönen yerini ister; dolmuşsa ya da değer bozuksa ilk boş sandalye
            self.join(wb, seat=5)
            self.assertEqual(self.seats(), [0, 2, 5])
            wb.send("voice_leave")
            wa.send("voice_state", {"seat": 5})
            wa.drain(), wb.drain()
            self.join(wb, seat=5)
            self.assertEqual(self.seats(), [5, 2, 0])
            self.join(wb, seat="x")
            self.assertEqual(self.seats(), [5, 2, 0])

    def test_lean(self):
        with self.a.ws() as wa, self.b.ws() as wb, self.c.ws() as wc:
            self.join(wa), self.join(wb)
            for bad in (self.a.id, self.c.id, "x", -1):  # kendisi, masada olmayan, bozuk
                wa.send("voice_state", {"lean": bad})
                self.assertEqual(wa.wait("error")["for"], "voice_state")
            wa.send("voice_state", {"lean": self.b.id})
            wa.drain(), wb.drain()
            self.join(wc)
            self.assertEqual(self.seats("lean"), [self.b.id, None, None])
            wb.send("voice_leave")
            wb.drain()
            self.assertEqual(self.seats("lean"), [None, None])  # gidene fısıldanmaz
            wa.send("voice_state", {"lean": None})
            for _ in range(25):
                wa.send("voice_state", {"lean": self.c.id})
            self.assertIn("error", [t for t, _ in wa.drain()])  # hız sınırı

    def test_scene(self):
        path = f"/channels/{self.vc}/scene"
        self.b.put(path, {"scene": "uzay"}, 403)
        self.a.put(path, {"scene": "<b>"}, 422)
        self.a.put(f"/channels/{self.tc}/scene", {"scene": "uzay"}, 422)
        with self.b.ws() as wb:
            self.assertEqual(self.a.put(path, {"scene": "kamp"})["scene"], "kamp")
            self.assertEqual(wb.wait("channel_update")["scene"], "kamp")
        with self.b.ws() as wb:
            self.assertEqual([c["scene"] for c in next(s for s in wb.ready["servers"] if s["id"] == self.sid)["channels"] if c["id"] == self.vc], ["kamp"])
        new = self.a.post("/servers/import", self.a.get(f"/servers/{self.sid}/backup"))["server"]
        self.assertEqual([c["scene"] for c in new["channels"] if c["kind"] == "voice"][0], "kamp")
        self.assertIsNone(self.a.put(path, {"scene": None})["scene"])
