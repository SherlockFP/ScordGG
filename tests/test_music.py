import os
import unittest
from unittest import mock
from urllib.error import HTTPError, URLError

from tests.helpers import ApiTest, User

from scord import core, db, music, storage, voice

A, B, C = "aaaaaaaaaA1", "bbbbbbbbbB2", "cccccccccC3"


def fake(url, headers=None):
    if "googleapis" in url:
        return {"items": [{"id": {"videoId": B}, "snippet": {"title": "Tarkan &amp; Dudu", "channelTitle": "Tarkan"}}]}
    if "yokyokyokY1" in url:
        raise HTTPError(url, 404, "yok", None, None)
    return {"title": f"Video {next(v for v in (A, B, C) if v in url)}", "author_name": "Kanal"}


class MusicTest(ApiTest):
    def setUp(self):
        super().setUp()
        music._titles.clear(), music._found.clear()
        p = mock.patch.object(music, "_json", side_effect=fake)
        self.net = p.start()
        self.addCleanup(p.stop)

    def room(self, *users):
        owner, *rest = users
        s = owner.post("/servers", {"name": "Müzik"})
        for u in rest:
            u.post(f"/invites/{s['invite']}")
        self.sid = s["id"]
        return next(c["id"] for c in s["channels"] if c["kind"] == "voice")

    def join(self, w, cid):
        w.send("voice_join", {"channel_id": cid})
        w.wait("voice_joined")

    def go(self, w, action, **d):
        """Komutu gönderir, oda durumunu döndürür."""
        w.send("music", {"action": action, **d})
        w.drain()
        return music.state(voice.where[self.uid(w)]) if self.uid(w) in voice.where else None

    def uid(self, w):
        return w.ready["me"]["id"]

    def files(self, u, n):
        return [{"kind": "file", "id": u.upload("audio/mpeg", f"p{core.new_id()}.mp3").split("/")[-1], "title": f"Parça {i}", "length": 100} for i in range(n)]

    def test_start_sync_and_bot(self):
        a, b, c, out = User(self), User(self), User(self), User(self)
        vc = self.room(a, b, c)
        a.post(f"/music/{vc}/add", {"q": A}, 409)
        out.post(f"/music/{vc}/add", {"q": A}, 404)
        with a.ws() as wa, b.ws() as wb, c.ws() as wc:
            wa.send("music", {"action": "pause"})
            self.assertEqual(wa.wait("error")["for"], "music")
            self.join(wa, vc)
            r = a.post(f"/music/{vc}/add", {"q": f"https://youtu.be/{A}"})
            self.assertEqual((r["title"], r["started"], r["added"]), (f"Video {A}", True, 1))
            while not (d := wa.wait("music"))["state"]:
                pass
            self.assertTrue(0 < d["state"]["at"] - d["now"] <= music.LEAD)  # parça birazdan başlar: herkes yükler, aynı anda çalar
            wa.send("music", {"action": "pause"})
            self.assertEqual(wa.wait("music")["state"]["pos"], 0)  # başlamadan duraklatılan baştan sürer, eksiye düşmez
            wa.send("music", {"action": "play"}), wa.wait("music")
            wa.send("ping", {"at": 5})
            self.assertAlmostEqual(wa.wait("pong")["now"], d["now"], delta=2000)  # istemci sunucu saatini pingden öğrenir
            self.assertEqual(wc.wait("music_bot")["track"]["title"], f"Video {A}")  # odada olmayan da botu görür
            music.sessions[vc]["at"] -= 20_000
            self.join(wb, vc)
            d = wb.wait("music")
            self.assertAlmostEqual(d["state"]["pos"] + (d["now"] - d["state"]["at"]) / 1000, 20, delta=1)  # geç gelen aynı yerden başlar
            self.assertEqual(d["state"]["need"], 2)
            with c.ws() as late:
                self.assertEqual(late.ready["music"][str(vc)]["id"], A)
            self.assertNotIn("music", [t for t, _ in wc.drain()])
            a.post(f"/music/{vc}/add", {"q": "https://evil.com/a.mp3"}, 422)
            a.post(f"/music/{vc}/add", {"q": f"https://youtube.com.evil.com/watch?v={A}"}, 422)
            a.post(f"/music/{vc}/add", {"items": [{"kind": "yt", "id": "../../../etc"}]}, 422)
            a.post(f"/music/{vc}/add", {"items": [{"kind": "file", "id": a.upload("image/png").split("/")[-1]}]}, 422)
            a.post(f"/music/{vc}/add", {"q": "https://youtu.be/yokyokyokY1"}, 422)

    def test_queue_repeat_and_end(self):
        a = User(self)
        vc = self.room(a)
        with a.ws() as w:
            self.join(w, vc)
            f = self.files(a, 4)
            a.post(f"/music/{vc}/add", {"items": f})
            s = music.state(vc)
            names = lambda s: [t["title"][-1] for t in (s["current"], *s["queue"])]
            self.assertEqual(names(s), ["0", "1", "2", "3"])
            keys = [t["key"] for t in s["queue"]]
            self.assertEqual(names(self.go(w, "move", key=keys[2], to=0)), ["0", "3", "1", "2"])
            self.assertEqual(names(self.go(w, "remove", key=keys[0])), ["0", "3", "2"])
            first = s["current"]["key"]
            music.sessions[vc]["at"] -= 99_000
            self.assertEqual(names(self.go(w, "end", key=first)), ["3", "2"])
            self.assertEqual(names(self.go(w, "end", key=first)), ["3", "2"])  # ikinci dinleyicinin geç "bitti"si sıradakini geçmez
            s = self.go(w, "prev")
            self.assertEqual((names(s), s["past"]), (["0", "3", "2"], []))
            self.go(w, "repeat", mode="one")
            s = self.go(w, "end", key=s["current"]["key"])
            self.assertEqual((names(s), s["pos"], s["playing"]), (["0", "3", "2"], 0, True))
            self.go(w, "repeat", mode="all")
            self.assertEqual(names(self.go(w, "next")), ["3", "2", "0"])
            self.assertEqual(names(self.go(w, "prev")), ["0", "3", "2"])
            self.assertEqual(names(self.go(w, "jump", key=music.state(vc)["queue"][1]["key"])), ["2", "3", "0"])
            self.assertEqual(sorted(names(self.go(w, "shuffle"))[1:]), ["0", "3"])
            self.go(w, "pause"), self.go(w, "seek", pos=42.5)
            s = self.go(w, "play")
            self.assertTrue(42.5 <= s["pos"] < 43 and s["playing"])
            self.go(w, "clear"), self.go(w, "repeat", mode="off")
            self.assertIsNone(self.go(w, "next"))  # sıra bitince bot kanaldan ayrılır
            self.assertEqual(w.ready["me"]["id"], a.id)
            for bad in ({"action": "x"}, {}, None, {"action": "seek", "pos": -1}, {"action": "seek"}, {"action": "repeat", "mode": "iki"}, {"action": "move", "key": 1, "to": -1}, {"action": "meta", "length": "a"}):
                a.post(f"/music/{vc}/add", {"items": f[:1]}) if vc not in music.sessions else None
                w.send("music", bad)
                self.assertEqual(w.wait("error")["for"], "music")

    def test_limits(self):
        a = User(self)
        vc = self.room(a)
        with a.ws() as w:
            self.join(w, vc)
            f = self.files(a, 1)
            r = a.post(f"/music/{vc}/add", {"items": f * 150})
            self.assertEqual((r["added"], r["skipped"], len(music.sessions[vc]["queue"])), (101, 49, 100))
            a.post(f"/music/{vc}/add", {"items": f}, 422)
            for _ in range(18):
                a.post(f"/music/{vc}/add", {"items": f}, 422)
            a.post(f"/music/{vc}/add", {"items": f}, 429)

    def test_permissions_votes_and_dj(self):
        a, b, c, d = User(self), User(self), User(self), User(self)
        vc = self.room(a, b, c, d)
        with a.ws() as wa, b.ws() as wb, c.ws() as wc, d.ws() as wd:
            for w in (wb, wc, wd):
                self.join(w, vc)
            f = self.files(b, 3)
            b.post(f"/music/{vc}/add", {"items": f})
            c.post(f"/music/{vc}/add", {"items": self.files(c, 1)})
            for action in ("pause", "stop", "clear", "shuffle", "next", "prev"):  # c ne başlatan ne yetkili
                wc.send("music", {"action": action})
                self.assertIn("başlatan", wc.wait("error")["message"])
            c.post(f"/music/{vc}/add", {"items": f[:1], "where": "now"}, 403)
            key = music.sessions[vc]["current"]["key"]
            self.go(wc, "end", key=key)  # henüz bitmedi
            self.assertEqual(music.sessions[vc]["current"]["key"], key)
            self.assertEqual(self.go(wc, "vote", key=key)["votes"], [c.id])
            s = self.go(wd, "vote", key=key)  # 3 kişide 2 oy yeter
            self.assertEqual((s["current"]["title"], s["votes"]), ("Parça 1", []))
            own = next(t for t in s["queue"] if t["by"]["id"] == c.id)
            self.assertEqual(len(self.go(wc, "remove", key=own["key"])["queue"]), 1)  # kendi eklediğini çıkarabilir
            # Yetkili rol: Müzik kontrolü ya da eski moderatörlerdeki "Üyeleri taşı"
            for bit in (core.MUSIC, core.MOVE):
                rid = core.new_id()
                db.insert("roles", id=rid, server_id=self.sid, name="dj", position=1, perms=bit)
                db.insert("member_roles", server_id=self.sid, user_id=c.id, role_id=rid)
                self.go(wc, "pause")
                self.assertFalse(music.sessions[vc]["playing"])
                self.go(wc, "play")
                self.assertTrue(music.sessions[vc]["playing"])
                if bit == core.MUSIC:
                    db.run("DELETE FROM roles WHERE id=?", rid)
            wb.send("music", {"action": "dj", "on": True})
            wb.wait("error")
            self.assertTrue(self.go(wc, "dj", on=True)["dj"])
            wb.send("music", {"action": "pause"})  # DJ modunda başlatan da yetkili sayılmaz
            self.assertIn("DJ modu", wb.wait("error")["message"])
            b.post(f"/music/{vc}/add", {"items": f[:1]}, 403)
            c.post(f"/music/{vc}/add", {"items": self.files(c, 1)})
            self.assertIsNone(self.go(wc, "stop"))
            self.assertIn("Müzik botunu çıkardı", [x["action"] for x in a.get(f"/servers/{self.sid}/audit")])
            c.post(f"/music/{vc}/add", {"items": self.files(c, 1)})
            self.assertTrue(music.sessions[vc]["dj"])  # mod sunucuda kalıcıdır
            wa.drain()

    def test_leave_host_grace_and_failures(self):
        a, b, c = User(self), User(self), User(self)
        vc = self.room(a, b, c)
        with a.ws() as wa, b.ws() as wb:
            self.join(wa, vc), self.join(wb, vc)
            a.post(f"/music/{vc}/add", {"items": self.files(a, 3)})
            key = music.sessions[vc]["current"]["key"]
            self.go(wb, "vote", key=key)
            wa.send("voice_leave"), wa.drain()  # kalan tek kişinin oyu artık çoğunluk; denetim de ona geçer
            self.assertEqual((music.sessions[vc]["current"]["title"], music.sessions[vc]["host"]), ("Parça 1", b.id))
            wb.send("voice_leave"), wb.drain()
            self.assertFalse(music.sessions[vc]["playing"])
            self.assertIsNone(music.brief(vc))
            self.join(wa, vc)  # sayfa yenilendi: kaldığı yerden sürer
            self.assertTrue(music.sessions[vc]["playing"])
            self.go(wa, "repeat", mode="all")
            s = self.go(wa, "fail", key=music.sessions[vc]["current"]["key"])
            self.assertEqual((s["current"]["title"], s["queue"]), ("Parça 2", []))  # bozuk parça tekrara girmez
            self.assertIsNone(self.go(wa, "fail", key=s["current"]["key"]))
            a.post(f"/music/{vc}/add", {"items": self.files(a, 1)})
            wa.send("voice_leave"), wa.drain()
            music._expire(vc)
            self.assertEqual(music.sessions, {})

    def test_private_call_everyone_controls(self):
        a, b = User(self), User(self)
        dm = a.post("/dms", {"user_ids": [b.id]})["id"]
        with a.ws() as wa, b.ws() as wb:
            self.join(wa, dm), self.join(wb, dm)
            a.post(f"/music/{dm}/add", {"items": self.files(a, 2)})
            self.assertFalse(self.go(wb, "pause")["playing"])
            wb.send("music", {"action": "dj", "on": True})
            self.assertIn("sunucu", wb.wait("error")["message"])
            self.assertIsNone(self.go(wb, "stop"))

    def test_watch_and_music_pause_each_other(self):
        a = User(self)
        vc = self.room(a)
        with a.ws() as w:
            self.join(w, vc)
            w.send("watch", {"action": "add", "url": f"youtu.be/{A}"}), w.drain()
            a.post(f"/music/{vc}/add", {"items": self.files(a, 1)})
            self.assertIn("izleme duraklatıldı", w.wait("music_note")["text"])
            self.assertEqual((voice.watches[vc]["playing"], music.sessions[vc]["playing"]), (False, True))
            w.send("watch", {"action": "play"})
            self.assertIn("müzik duraklatıldı", w.wait("music_note")["text"])
            w.drain()
            self.assertEqual((voice.watches[vc]["playing"], music.sessions[vc]["playing"]), (True, False))
            self.go(w, "play")
            self.assertEqual((voice.watches[vc]["playing"], music.sessions[vc]["playing"]), (False, True))

    def test_search_with_and_without_key(self):
        a, b = User(self), User(self)
        vc = self.room(a, b)
        with a.ws() as w:
            self.join(w, vc)
            a.post(f"/music/{vc}/add", {"q": "tarkan"}, 404)
            a.post(f"/music/{vc}/add", {"q": f"youtu.be/{A}"})
            r = a.get(f"/music/{vc}/search?q=vıdeo")
            self.assertEqual((r["youtube"], [i["id"] for i in r["items"]]), (False, [A]))
            self.assertIn("kapalı", r["error"])
            self.assertEqual(a.post(f"/music/{vc}/add", {"q": "video"})["title"], f"Video {A}")
            with mock.patch.dict(os.environ, {"SCORD_YOUTUBE_KEY": "gizli"}):
                r = a.get(f"/music/{vc}/search?q=tarkan")
                self.assertEqual((r["youtube"], r["items"][0]["title"]), (True, "Tarkan & Dudu"))
                calls = self.net.call_count
                self.assertEqual(a.post(f"/music/{vc}/add", {"q": "Tarkan"})["title"], "Tarkan & Dudu")
                self.assertEqual(self.net.call_count, calls)  # aynı arama kotadan ikinci kez düşmez
                self.net.side_effect = URLError("kapalı")
                r = a.get(f"/music/{vc}/search?q=video")
                self.assertEqual((r["youtube"], r["items"][0]["id"]), (True, A))  # YouTube düşse de eskiler bulunur
                self.assertTrue(r["error"])
            # YouTube'a ulaşılamazsa bağlantı yine çalar, adı oynatıcı bildirir
            a.post(f"/music/{vc}/add", {"q": f"youtu.be/{C}", "where": "now"})
            cur = music.sessions[vc]["current"]
            self.assertEqual(cur["title"], music.UNTITLED)
            self.assertEqual(self.go(w, "meta", key=cur["key"], title="Gerçek ad", length=61.24)["current"]["title"], "Gerçek ad")
            self.assertEqual(a.get(f"/music/{vc}/history")[0]["title"], "Gerçek ad")
            self.assertEqual(b.get(f"/music/{vc}/history")[0]["length"], 61.2)

    def test_playlists_and_file_cleanup(self):
        a, b, out = User(self), User(self), User(self)
        vc = self.room(a, b)
        mine, theirs = self.files(a, 1)[0], self.files(b, 1)[0]
        p = a.post("/music/playlists", {"name": "Gece", "items": [mine, theirs, {"kind": "yt", "id": A, "title": "Eski ad"}]})
        s = b.post("/music/playlists", {"name": "Sunucu", "server_id": self.sid, "items": [theirs]})
        self.assertEqual([x["name"] for x in a.get(f"/music/playlists?server_id={self.sid}")], ["Gece", "Sunucu"])
        self.assertEqual([x["name"] for x in b.get("/music/playlists")], [])
        b.patch(f"/music/playlists/{p['id']}", {"name": "x"}, 404)
        out.get(f"/music/playlists?server_id={self.sid}", 404)
        out.delete(f"/music/playlists/{s['id']}", code=404)
        self.assertEqual(a.patch(f"/music/playlists/{s['id']}", {"name": "Bizimkiler"})["name"], "Bizimkiler")
        with a.ws() as w:
            self.join(w, vc)
            self.assertEqual(a.post(f"/music/{vc}/add", {"playlist": p["id"]})["added"], 3)
            self.assertEqual([t["title"] for t in music.sessions[vc]["queue"]][-1], "Eski ad")
            a.post(f"/music/{vc}/add", {"items": self.files(a, 1), "where": "now"})
            # Kendi dosyası listede olduğu sürece durur; başkasının dosyası ve geçmiş, silinmeyi engellemez
            played = music.sessions[vc]["current"]["id"]
            left = storage.unreferenced({mine["id"], theirs["id"], played})
            self.assertEqual(left, {played})
            b.delete(f"/music/playlists/{s['id']}")
            self.assertEqual(storage.unreferenced({mine["id"], theirs["id"]}), {theirs["id"]})
            db.run("DELETE FROM uploads WHERE id=?", theirs["id"])
            self.assertEqual(len(a.get("/music/playlists")[0]["items"]), 2)
        a.delete(f"/music/playlists/{p['id']}")
        self.assertEqual(a.get("/music/playlists"), [])


if __name__ == "__main__":
    unittest.main()
