"""Ses panosuna yüklenen sesler, "Ne dedi?" ve klip bayrakları."""
from tests.helpers import ApiTest, User

from scord import core, db, storage, voice


class VoiceExtras(ApiTest):
    def server(self, *users):
        owner, *rest = users
        s = owner.post("/servers", {"name": "Ses"})
        for u in rest:
            u.post(f"/invites/{s['invite']}")
        return s["id"], next(c["id"] for c in s["channels"] if c["kind"] == "voice")

    def join(self, w, cid):
        w.send("voice_join", {"channel_id": cid, "muted": False, "deaf": False})
        return w.wait("voice_joined")

    def state(self, cid, u):
        return next(s for s in voice.states(cid) if s["user"]["id"] == u.id)

    def test_uploaded_sounds(self):
        a, b, out = User(self), User(self), User(self)
        sid, vc = self.server(a, b)
        add = lambda u, code=200, **kw: u.post("/sounds", {"name": "Gol", "url": kw.pop("url", None) or u.upload("audio/mpeg"), "length": 2.5, **kw}, code)
        add(b, 403, server_id=sid)
        add(out, 404, server_id=sid)
        add(b, 422, url=b.upload("image/png"))
        add(b, 422, url=a.upload("audio/mpeg"))  # başkasının dosyası
        add(b, 422, length=12)
        add(b, 422, name=" ")
        big = b.upload("audio/mpeg")
        db.run("UPDATE uploads SET size=? WHERE id=?", 1024 * 1024 + 1, big.split("/")[-1])
        add(b, 413, url=big)
        shared, own = add(a, server_id=sid), add(b, name="Benim")
        self.assertEqual([s["name"] for s in b.get(f"/sounds?server_id={sid}")["server"]], ["Gol"])
        self.assertEqual([[s["id"] for s in v] for v in a.get(f"/sounds?server_id={sid}").values()], [[shared["id"]], []])
        out.get(f"/sounds?server_id={sid}", 404)
        self.assertEqual(storage.unreferenced({shared["url"].split("/")[-1], own["url"].split("/")[-1]}), set())  # temizlik dokunmaz
        with a.ws() as wa, b.ws() as wb:
            self.join(wa, vc), self.join(wb, vc)
            for s in (shared, own):
                wb.send("sound", {"sound": f"c{s['id']}"})
                got = wa.wait("sound")
                self.assertEqual((got["url"], got["name"], got["user_id"]), (s["url"], s["name"], b.id))
            wa.send("sound", {"sound": f"c{own['id']}"})  # kişisel sesi yalnızca sahibi çalar
            self.assertEqual(wa.wait("error")["for"], "sound")
            b.put(f"/servers/{sid}/voice-rules", {"own_sounds": False}, 403)
            self.assertEqual(a.put(f"/servers/{sid}/voice-rules", {"own_sounds": False}), {"replay": True, "own_sounds": False})
            self.assertEqual(wb.wait("server_update")["voice_rules"]["own_sounds"], False)
            wb.send("sound", {"sound": f"c{own['id']}"})
            self.assertIn("kişisel", wb.wait("error")["message"])
            wb.send("sound", {"sound": "davul"})
            self.assertNotIn("url", wa.wait("sound"))
        b.delete(f"/sounds/{shared['id']}", code=403)
        a.delete(f"/sounds/{own['id']}", code=404)
        a.delete(f"/sounds/{shared['id']}")
        b.delete(f"/sounds/{own['id']}")
        self.assertEqual(db.val("SELECT count(*) FROM sounds WHERE server_id=? OR user_id=?", sid, b.id), 0)

    def test_personal_sound_limit(self):
        a = User(self)
        for i in range(20):
            core._hits.clear()
            a.post("/sounds", {"name": f"s{i}", "url": a.upload("audio/ogg"), "length": 1})
        a.post("/sounds", {"name": "fazla", "url": a.upload("audio/ogg"), "length": 1}, 409)

    def test_replay_is_visible_and_can_be_forbidden(self):
        a, b = User(self), User(self)
        sid, vc = self.server(a, b)
        with a.ws() as wa, b.ws() as wb:
            self.assertTrue(next(s for s in wb.ready["servers"] if s["id"] == sid)["voice_rules"]["replay"])
            self.join(wa, vc), self.join(wb, vc)
            self.assertFalse(self.state(vc, b)["replay"])
            wa.drain()
            wb.send("voice_state", {"replay": True})
            self.assertEqual([s["replay"] for s in wa.wait("voice")["states"]], [False, True])
            a.put(f"/servers/{sid}/voice-rules", {"replay": False})
            last = [d for t, d in wa.drain() if t == "voice"][-1]
            self.assertEqual([s["replay"] for s in last["states"]], [False, False])  # açık olanda da hemen söner
            self.assertFalse(self.state(vc, b)["replay"])
            wb.send("voice_state", {"replay": True})
            self.assertIn("kapalı", wb.wait("error")["message"])

    def test_clip_needs_a_willing_streamer(self):
        a, b = User(self), User(self)
        _, vc = self.server(a, b)
        with a.ws() as wa, b.ws() as wb:
            self.join(wa, vc), self.join(wb, vc)
            wb.send("voice_state", {"clip": a.id})  # yayın yok
            self.assertEqual(wb.wait("error")["for"], "voice_state")
            wa.send("voice_state", {"screen": True})
            wa.drain()
            wb.send("voice_state", {"clip": a.id})
            wb.drain()
            self.assertEqual(self.state(vc, b)["clip"], a.id)
            wa.send("voice_state", {"noclip": True, "clip": a.id})
            wa.drain()
            self.assertEqual((self.state(vc, b)["clip"], self.state(vc, a)["clip"]), (None, a.id))  # kendi yayınından alabilir
            wb.send("voice_state", {"clip": a.id})
            self.assertIn("klip", wb.wait("error")["message"])
            wb.send("voice_state", {"clip": None})
            wa.send("voice_state", {"noclip": False, "screen": False})
            wa.drain(), wb.drain()
            self.assertIsNone(self.state(vc, a)["clip"])
