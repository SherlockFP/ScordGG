"""Müsaitlik, zaman kapsülü, ortak albüm, hızlı karar, oda havası."""
import json

from tests.helpers import ApiTest, User

from scord import ambience, capsules, core, db

HOUR = 3600_000


def soon(days=1):
    return (core.now() // HOUR + 24 * days) * HOUR


class Base(ApiTest):
    def setUp(self):
        super().setUp()
        self.a, self.b, self.out = User(self, "ada"), User(self, "bora"), User(self, "dis")
        self.s = self.a.post("/servers", {"name": "Ev", "template": "bos"})
        self.b.post(f"/invites/{self.s['invite']}")
        self.ch = next(c["id"] for c in self.s["channels"] if c["kind"] == "text")

    def private(self):
        role = self.a.post(f"/servers/{self.s['id']}/roles", {"name": "gizli", "color": "", "perms": 0, "hoist": False})
        cid = self.a.post(f"/servers/{self.s['id']}/channels", {"name": "gizli", "kind": "text"})["id"]
        self.a.patch(f"/channels/{cid}", {"view_roles": [role["id"]]})
        return cid


class Availability(Base):
    def plan(self, ch=None, **kw):
        return self.a.post(f"/channels/{ch or self.ch}/availability", {"title": "Film", "days": [soon(), soon(2)], "hours": 3} | kw)

    def test_paint_and_pick(self):
        m = self.plan()
        url = f"/messages/{m['id']}/availability"
        with self.a.ws() as w:
            self.b.put(url, {"cells": "010010"})
            self.assertEqual(w.wait("availability")["cells"], "010010")
        self.assertEqual([(p["user"]["id"], p["cells"]) for p in self.a.get(url)["people"]], [(self.b.id, "010010")])
        for bad in ("01001", "01001x", "0100100"):
            self.b.put(url, {"cells": bad}, 422)
        self.out.get(url, 404)
        self.out.put(url, {"cells": "010010"}, 404)
        self.b.post(url + "/pick", {"start": soon() + HOUR}, 403)
        self.a.post(url + "/pick", {"start": soon() + HOUR + 1}, 422)
        got = self.a.post(url + "/pick", {"start": soon() + HOUR})
        events = self.b.get(f"/servers/{self.s['id']}/events")
        self.assertEqual((events[0]["title"], events[0]["starts_at"], events[0]["id"]), ("Film", soon() + HOUR, got["meta"]["picked"]["event_id"]))
        self.a.post(url + "/pick", {"start": soon() + HOUR}, 409)
        self.b.put(url, {"cells": "000000"}, 409)
        self.b.post(f"/channels/{self.ch}/availability", {"title": "Oyun", "days": [soon()], "hours": 1})
        own = self.b.get(f"/channels/{self.ch}/messages")["messages"][-1]
        got = self.b.post(f"/messages/{own['id']}/availability/pick", {"start": soon()})  # etkinlik yetkisi yok: yalnızca zaman seçilir
        self.assertIsNone(got["meta"]["picked"]["event_id"])
        self.assertEqual(len(self.b.get(f"/servers/{self.s['id']}/events")), 1)

    def test_group_without_events_and_leavers(self):
        for u in (self.b, self.out):
            self.a.post("/friends", {"user_id": u.id})
            u.put(f"/friends/{self.a.id}")
        g = self.a.post("/dms", {"user_ids": [self.b.id, self.out.id]})["id"]
        url = f"/messages/{self.plan(g)['id']}/availability"
        self.out.put(url, {"cells": "111111"})
        self.b.put(url, {"cells": "100000"})
        self.out.delete(f"/dms/{g}")
        self.assertEqual(len(self.a.get(url)["people"]), 1)
        self.b.put(url, {"cells": "000000"})
        self.assertEqual(self.a.get(url)["people"], [])
        self.assertIsNone(self.a.post(url + "/pick", {"start": soon()})["meta"]["picked"]["event_id"])

    def test_bad_days(self):
        for kw in ({"days": []}, {"days": [soon()] * 2}, {"days": [soon(), soon() + HOUR]}, {"days": [soon(-3)]}, {"days": [soon(900)]}, {"days": [soon() + 1]},
                   {"hours": 0}, {"hours": 25}, {"title": " "}, {"days": [soon(i) for i in range(1, 9)]}):
            self.a.post(f"/channels/{self.ch}/availability", {"title": "x", "days": [soon()], "hours": 3} | kw, 422)


class Capsule(Base):
    def seal(self, **kw):
        return self.a.post(f"/channels/{self.ch}/capsules", {"content": "gizli söz", "open_at": core.now() + HOUR} | kw)

    def test_content_never_leaks_then_opens(self):
        pic = self.a.upload()
        with self.b.ws() as w:
            m = self.seal(attachments=[{"url": pic, "w": 10, "h": 10}])
            sent = json.dumps(w.drain(), ensure_ascii=False)
        seen = [sent, json.dumps(m)]
        for u in (self.a, self.b):
            for path in (f"/channels/{self.ch}/messages", f"/channels/{self.ch}/media", "/search?q=gizli", "/me/catchup", f"/messages/{m['id']}/edits", "/notifications"):
                seen.append(json.dumps(u.get(path), ensure_ascii=False))
        seen.append(json.dumps(self.a.get(f"/servers/{self.s['id']}/backup"), ensure_ascii=False))
        for text in seen:
            self.assertNotIn("gizli", text)
            self.assertNotIn(pic, text)
        capsules.due()
        self.assertFalse(self.b.get(f"/channels/{self.ch}/messages")["messages"][-1]["meta"]["opened"])
        db.run("UPDATE capsules SET open_at=?", core.now())
        with self.b.ws() as w:
            capsules.due()
            got = w.wait("message_update")
            self.assertEqual((got["content"], got["attachments"][0]["url"], got["meta"]["opened"]), ("gizli söz", pic, True))
            self.assertEqual(w.wait("message")["message"]["meta"]["event"], "capsule")
        self.assertEqual(len(self.b.get("/search?q=gizli")["messages"]), 1)
        self.a.delete(f"/capsules/{m['id']}", code=404)

    def test_cancel_and_limits(self):
        m = self.seal()
        self.b.delete(f"/capsules/{m['id']}", code=404)
        self.b.delete(f"/messages/{m['id']}", code=403)
        self.a.patch(f"/messages/{m['id']}", {"content": "x"}, 403)
        self.a.delete(f"/capsules/{m['id']}")
        self.assertIsNone(db.one("SELECT 1 FROM capsules"))
        self.seal_bad = [{"open_at": core.now() - 1}, {"open_at": core.now() + 6 * 366 * 24 * HOUR}, {"content": " "}, {"attachments": [{"url": self.b.upload()}]}, {"attachments": [{"url": self.a.upload("application/pdf")}]}]
        for kw in self.seal_bad:
            self.a.post(f"/channels/{self.ch}/capsules", {"content": "x", "open_at": core.now() + HOUR} | kw, 422)
        self.out.post(f"/channels/{self.ch}/capsules", {"content": "x", "open_at": core.now() + HOUR}, 404)


class Albums(Base):
    def test_album_permissions_and_items(self):
        al = self.a.post(f"/channels/{self.ch}/albums", {"name": "Yaz"})["id"]
        mine, other = self.b.upload(), self.a.upload()
        with self.a.ws() as w:
            self.assertEqual(self.b.post(f"/albums/{al}/items", {"items": [{"url": mine, "w": 4, "h": 3}, {"url": mine}]}), {"added": 1})
            self.assertEqual(w.wait("album")["id"], al)
        self.b.post(f"/albums/{al}/items", {"items": [{"url": other}]}, 422)  # başkasının dosyası
        self.b.post(f"/albums/{al}/items", {"items": [{"url": self.b.upload("application/pdf")}]}, 422)
        for call in (lambda: self.out.get(f"/albums/{al}", 404), lambda: self.out.get(f"/channels/{self.ch}/albums", 404), lambda: self.out.post(f"/albums/{al}/items", {"items": [{"url": self.out.upload()}]}, 404)):
            call()
        item = self.a.get(f"/albums/{al}")["items"][0]
        self.b.patch(f"/album-items/{item['id']}", {"caption": "Deniz"})
        self.assertEqual(self.a.get(f"/albums/{al}")["items"][0]["caption"], "Deniz")
        self.b.patch(f"/albums/{al}", {"name": "x"}, 403)
        self.b.delete(f"/albums/{al}", code=403)
        self.assertEqual(self.b.get(f"/channels/{self.ch}/albums")[0]["covers"], [mine])
        self.a.patch(f"/servers/{self.s['id']}/members/{self.b.id}", {"timeout_minutes": 5})
        self.b.post(f"/albums/{al}/items", {"items": [{"url": self.b.upload()}]}, 403)
        db.update("albums", al, by_id=self.b.id)
        self.b.patch(f"/albums/{al}", {"name": "susturuldum"}, 403)
        self.a.delete(f"/album-items/{item['id']}")
        self.a.delete(f"/albums/{al}")
        self.a.get(f"/albums/{al}", 404)

    def test_from_chat(self):
        secret, pic = self.private(), self.a.upload()
        files = {"content": "", "attachments": [{"url": pic}]}
        m, hidden = self.a.post(f"/channels/{self.ch}/messages", files), self.a.post(f"/channels/{secret}/messages", files | {"attachments": [{"url": self.a.upload()}]})
        al, locked = self.b.post(f"/channels/{self.ch}/albums", {"name": "Ortak"})["id"], self.a.post(f"/channels/{secret}/albums", {"name": "Gizli"})["id"]
        self.assertEqual([x["id"] for x in self.b.get(f"/channels/{self.ch}/albums")], [al])
        self.assertEqual([x["id"] for x in self.a.get(f"/channels/{self.ch}/albums")], [al, locked])
        self.b.get(f"/albums/{locked}", 404)
        self.b.post(f"/albums/{al}/items", {"items": [{"url": pic}], "message_id": hidden["id"]}, 404)
        self.b.post(f"/albums/{al}/items", {"items": [{"url": "/uploads/yok.png"}], "message_id": m["id"]}, 422)
        self.b.post(f"/albums/{al}/items", {"items": [{"url": pic}], "message_id": m["id"]})
        self.assertTrue(self.a.get(f"/albums/{al}")["items"][0]["editable"])  # fotoğrafın sahibi çıkarabilir
        self.a.delete(f"/messages/{m['id']}")
        self.assertEqual(self.b.get(f"/albums/{al}")["items"], [])

    def test_private_photo_cannot_move_to_wider_album(self):
        secret = self.private()
        c = User(self, "can")
        c.post(f"/invites/{self.s['invite']}")
        role = json.loads(db.val("SELECT view_roles FROM channels WHERE id=?", secret))
        self.a.patch(f"/servers/{self.s['id']}/members/{c.id}", {"roles": role})
        pic = self.a.upload()
        m = self.a.post(f"/channels/{secret}/messages", {"content": "", "attachments": [{"url": pic}]})
        al = c.post(f"/channels/{self.ch}/albums", {"name": "Herkes"})["id"]
        c.post(f"/albums/{al}/items", {"items": [{"url": pic}], "message_id": m["id"]}, 403)
        self.a.post(f"/albums/{al}/items", {"items": [{"url": pic}], "message_id": m["id"]})


class Decide(Base):
    def test_wheel_and_who(self):
        url = f"/channels/{self.ch}/decide"
        m = self.b.post(url, {"type": "wheel", "title": "Ne yesek?", "options": ["Pizza", "Döner", "Mantı"]})
        self.assertEqual((m["kind"], m["content"]), ("roll", "Ne yesek?: " + m["meta"]["options"][m["meta"]["result"]]))
        m = self.b.post(url, {"type": "who", "users": [self.a.id, self.b.id, self.a.id]})
        self.assertEqual(len(m["meta"]["users"]), 2)
        for bad in ({"type": "wheel", "options": ["tek"]}, {"type": "wheel", "options": ["a", " "]}, {"type": "who", "users": [self.a.id, self.out.id]}, {"type": "who", "users": [self.a.id] * 2}, {"type": "zar"}):
            self.b.post(url, bad, 422)
        self.out.post(url, {"type": "wheel", "options": ["a", "b"]}, 404)

    def test_fair(self):
        seen = set()
        for _ in range(60):
            core._hits.clear()
            seen.add(self.a.post(f"/channels/{self.ch}/decide", {"type": "wheel", "options": ["a", "b", "c"]})["meta"]["result"])
        self.assertEqual(seen, {0, 1, 2})


class Ambience(Base):
    def test_room_mood(self):
        room = self.a.post(f"/servers/{self.s['id']}/channels", {"name": "ses", "kind": "voice"})["id"]
        c = User(self, "cem")
        c.post(f"/invites/{self.s['invite']}")
        with self.a.ws() as wa, self.b.ws() as wb, c.ws() as wc:
            wb.send("ambience", {"levels": {"yagmur": 50}})
            self.assertEqual(wb.wait("error")["for"], "ambience")
            for w in (wa, wb):
                w.send("voice_join", {"channel_id": room})
                w.wait("voice_joined")
            wb.send("ambience", {"levels": {"yagmur": 50, "tren": 0}})
            got = wa.wait("ambience")
            self.assertEqual((got["state"]["levels"], got["state"]["by"]["id"]), ({"yagmur": 50}, self.b.id))
            wc.send("voice_join", {"channel_id": room})
            self.assertEqual(wc.wait("ambience")["state"]["levels"], {"yagmur": 50})  # sonradan gelen de duyar
            wc.send("ambience", {"levels": None})
            self.assertIn("bora", wc.wait("error")["message"])
            for bad in ({"yagmur": 101}, {"yagmur": True}, {"deniz": "5"}, [1]):
                wb.send("ambience", {"levels": bad})
                self.assertEqual(wb.wait("error")["for"], "ambience")
            wa.send("ambience", {"levels": {"deniz": 10}})  # sahip değiştirebilir
            self.assertEqual(wc.wait("ambience")["state"]["by"]["id"], self.a.id)
            wa.send("voice_leave")
            wa.drain()
            wb.drain()
            wc.send("ambience", {"levels": None})  # ayarlayan gitti
            self.assertIsNone(wb.wait("ambience")["state"])
            wb.send("ambience", {"levels": {"kafe": 5}})
            wb.wait("ambience")
            for w in (wb, wc):
                w.send("voice_leave")
                w.drain()
            self.assertEqual(ambience.moods, {})
