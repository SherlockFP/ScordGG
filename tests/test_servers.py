import unittest
from unittest import mock

from tests.helpers import ApiTest, User

from scord import core, db, servers, voice


class Servers(ApiTest):
    def make(self, template="bos", *people):
        """Sahip + sunucu + katılmış üyeler"""
        owner = User(self, "sahip")
        s = owner.post("/servers", {"name": "Deneme", "template": template})
        users = [User(self, p) for p in people]
        for u in users:
            u.post(f"/invites/{s['invite']}")
        return owner, s, *users

    def role(self, s, name):
        return next(r for r in s["roles"] if r["name"] == name)

    def give(self, owner, s, user, *names):
        owner.patch(f"/servers/{s['id']}/members/{user.id}", {"roles": [self.role(s, n)["id"] for n in names]})

    def test_templates(self):
        u = User(self)
        for t in servers.TEMPLATES:
            s = u.post("/servers", {"name": t, "template": t})
            self.assertEqual([r["name"] for r in s["roles"]], ["Yönetici", "Moderatör", "herkes"])
            self.assertEqual({c["kind"] for c in s["channels"]}, {"text", "voice"})
            self.assertIn(s["welcome_channel"], [c["id"] for c in s["channels"]])
            self.assertEqual([c["name"] for c in s["channels"] if c["send_roles"]], [] if t == "bos" else ["duyurular"])
        u.post("/servers", {"name": " ", "template": "bos"}, 422)
        u.post("/servers", {"name": "a", "template": "yok"}, 422)
        u.post("/servers", {"name": "a", "icon": User(self).upload()}, 422)

    def test_isolation(self):
        """Üye olmayan hiçbir uçtan veri alamaz ya da değiştiremez."""
        owner, s = self.make()
        out, sid, cid, rid = User(self), s["id"], s["channels"][0]["id"], s["roles"][0]["id"]
        for method, path, body in (
                ("GET", "members", None), ("GET", "bans", None), ("GET", "audit", None), ("GET", "stats", None), ("PATCH", "", {"name": "x"}),
                ("DELETE", "", None), ("POST", "owner", {"user_id": out.id}), ("POST", "leave", None), ("POST", "invite", None), ("POST", "join", None),
                ("PATCH", f"members/{owner.id}", {"nick": "x"}), ("DELETE", f"members/{owner.id}", None), ("PUT", f"bans/{owner.id}", {}),
                ("DELETE", f"bans/{owner.id}", None), ("POST", "channels", {"name": "x", "kind": "text"}), ("PUT", "channels/order", {"items": []}),
                ("POST", "roles", {"name": "x"}), ("PUT", "roles/order", {"ids": []}), ("POST", "emojis", {"name": "xx", "url": "x"})):
            out.call(method, f"/servers/{sid}/{path}".rstrip("/"), body, 404)
        out.patch(f"/channels/{cid}", {"name": "x"}, 404)
        out.delete(f"/channels/{cid}", code=404)
        out.patch(f"/roles/{rid}", {"name": "x"}, 404)
        out.delete(f"/roles/{rid}", code=404)
        out.patch(f"/servers/{10 ** 30}", {"name": "x"}, 422)
        out.http.cookies.clear()
        out.get("/discover", 401)

    def test_plain_member_has_no_power(self):
        owner, s, u, v = self.make("bos", "uye", "digeri")
        sid = s["id"]
        self.assertEqual(u.get(f"/invites/{s['invite']}")["joined"], True)
        for method, path, body in (
                ("GET", f"/servers/{sid}/audit", None), ("GET", f"/servers/{sid}/bans", None), ("PATCH", f"/servers/{sid}", {"name": "x"}),
                ("DELETE", f"/servers/{sid}", None), ("POST", f"/servers/{sid}/owner", {"user_id": u.id}), ("POST", f"/servers/{sid}/invite", None),
                ("PATCH", f"/servers/{sid}/members/{v.id}", {"nick": "x"}), ("PATCH", f"/servers/{sid}/members/{u.id}", {"roles": [s["roles"][0]["id"]]}),
                ("PATCH", f"/servers/{sid}/members/{v.id}", {"timeout_minutes": 5}), ("DELETE", f"/servers/{sid}/members/{v.id}", None),
                ("PUT", f"/servers/{sid}/bans/{v.id}", {}), ("POST", f"/servers/{sid}/channels", {"name": "x", "kind": "text"}),
                ("PATCH", f"/channels/{s['channels'][0]['id']}", {"name": "x"}), ("DELETE", f"/channels/{s['channels'][0]['id']}", None),
                ("PUT", f"/servers/{sid}/channels/order", {"items": []}), ("POST", f"/servers/{sid}/roles", {"name": "x"}),
                ("PATCH", f"/roles/{s['roles'][2]['id']}", {"perms": 1}), ("DELETE", f"/roles/{s['roles'][1]['id']}", None),
                ("POST", f"/servers/{sid}/emojis", {"name": "xx", "url": "x"})):
            u.call(method, path, body, 403)
        self.assertEqual(u.patch(f"/servers/{sid}/members/{u.id}", {"nick": "Lakap"})["nick"], "Lakap")
        self.assertEqual(len(u.get(f"/servers/{sid}/members")), 3)

    def test_join_events_and_welcome(self):
        owner, s = self.make()
        new = User(self, "yeni")
        owner.patch(f"/servers/{s['id']}", {"welcome": "{ad} geldi, {sunucu} şenlendi"})
        with owner.ws() as a, new.ws() as b:
            self.assertEqual(new.get(f"/invites/{s['invite']}")["server"]["online"], 1)
            joined = new.post(f"/invites/{s['invite']}")
            self.assertEqual(joined["member_count"], 2)
            self.assertEqual(b.wait("server_add")["id"], s["id"])
            self.assertEqual(a.wait("member_add")["member"]["user"]["id"], new.id)
            m = a.wait("message")["message"]
            self.assertEqual((m["kind"], m["content"], m["meta"]["event"]), ("system", f"{new.me['name']} geldi, Deneme şenlendi", "join"))
            new.post(f"/invites/{s['invite']}")  # ikinci kez katılmak bir şey değiştirmez
            self.assertEqual(owner.get(f"/servers/{s['id']}/stats")["members"], 2)
            new.post(f"/servers/{s['id']}/leave")
            self.assertEqual(b.wait("server_remove"), {"id": s["id"], "reason": "left"})
            self.assertEqual(a.wait("member_remove")["user_id"], new.id)
        owner.post(f"/servers/{s['id']}/leave", code=403)

    def test_invite_renewal_and_permission(self):
        owner, s, u = self.make("bos", "uye")
        code = owner.post(f"/servers/{s['id']}/invite")["invite"]
        self.assertRegex(code, r"^[A-Za-z2-9]{8}$")
        User(self).get(f"/invites/{s['invite']}", 404)
        everyone = self.role(s, "herkes")
        with u.ws() as ws:
            self.assertEqual(ws.ready["servers"][0]["invite"], code)
            owner.patch(f"/roles/{everyone['id']}", {"perms": everyone["perms"] & ~core.INVITE})
            self.assertEqual(ws.wait("server_refresh")["invite"], "")

    def test_kick_ban_unban(self):
        owner, s, mod, u = self.make("bos", "mod", "uye")
        self.give(owner, s, mod, "Moderatör")
        mod.delete(f"/servers/{s['id']}/members/{owner.id}", code=403)
        mod.put(f"/servers/{s['id']}/bans/{owner.id}", {}, 403)
        mod.put(f"/servers/{s['id']}/bans/{mod.id}", {}, 403)
        with u.ws() as ws:
            mod.delete(f"/servers/{s['id']}/members/{u.id}?reason=spam")
            self.assertEqual(ws.wait("server_remove")["reason"], "kicked")
            u.post(f"/invites/{s['invite']}")
            with mock.patch.object(voice, "drop_user") as drop:
                mod.put(f"/servers/{s['id']}/bans/{u.id}", {"reason": "yine spam"})
            drop.assert_called_with(u.id, s["id"])
            self.assertEqual(ws.wait("server_remove")["reason"], "banned")
        u.post(f"/invites/{s['invite']}", code=403)
        owner.patch(f"/servers/{s['id']}", {"public": True})
        u.post(f"/servers/{s['id']}/join", code=403)
        ban, = mod.get(f"/servers/{s['id']}/bans")
        self.assertEqual((ban["user"]["id"], ban["reason"], ban["by"]["id"]), (u.id, "yine spam", mod.id))
        mod.delete(f"/servers/{s['id']}/bans/{u.id}")
        mod.delete(f"/servers/{s['id']}/bans/{u.id}", code=404)
        u.post(f"/servers/{s['id']}/join")
        log = owner.get(f"/servers/{s['id']}/audit")
        self.assertEqual([a["action"] for a in log[:2]], ["Yasağı kaldırdı", "Sunucu ayarlarını değiştirdi"])
        self.assertTrue(all(a["id"] < log[1]["id"] for a in owner.get(f"/servers/{s['id']}/audit?before={log[1]['id']}")))

    def test_timeout(self):
        owner, s, mod, u, admin = self.make("bos", "mod", "uye", "yon")
        self.give(owner, s, mod, "Moderatör")
        self.give(owner, s, admin, "Yönetici")
        mod.patch(f"/servers/{s['id']}/members/{admin.id}", {"timeout_minutes": 5}, 403)
        mod.patch(f"/servers/{s['id']}/members/{owner.id}", {"timeout_minutes": 5}, 403)
        owner.patch(f"/servers/{s['id']}/members/{admin.id}", {"timeout_minutes": 5}, 422)
        with u.ws() as ws:
            self.assertGreater(mod.patch(f"/servers/{s['id']}/members/{u.id}", {"timeout_minutes": 5})["timeout_until"], core.now())
            self.assertFalse(ws.wait("server_refresh")["perms"] & core.SEND)
            u.patch(f"/servers/{s['id']}/members/{u.id}", {"timeout_minutes": 0}, 403)
            db.run("UPDATE members SET timeout_until=1 WHERE user_id=?", u.id)
            from scord import community
            self.http.portal.call(_async(community.tick))
            self.assertTrue(ws.wait("server_refresh")["perms"] & core.SEND)

    def test_role_hierarchy(self):
        owner, s, a, b = self.make("bos", "alt", "ust")
        sid = s["id"]
        senior = owner.post(f"/servers/{sid}/roles", {"name": "Kıdemli", "color": "#112233", "perms": core.MANAGE_ROLES | core.SEND, "hoist": True})
        junior = owner.post(f"/servers/{sid}/roles", {"name": "Çırak", "perms": core.KICK})
        plain = owner.post(f"/servers/{sid}/roles", {"name": "Süs"})
        owner.post(f"/servers/{sid}/roles", {"name": "x", "color": "red"}, 422)
        names = [r["name"] for r in views_roles(sid)]
        self.assertEqual(names, ["Yönetici", "Moderatör", "Kıdemli", "Çırak", "Süs", "herkes"])
        owner.patch(f"/servers/{sid}/members/{a.id}", {"roles": [senior["id"]]})
        path = f"/servers/{sid}/members/{b.id}"
        a.patch(path, {"roles": [senior["id"]]}, 403)                          # kendi rolü
        a.patch(path, {"roles": [self.role(s, "Yönetici")["id"]]}, 403)        # üst rol
        a.patch(path, {"roles": [junior["id"]]}, 403)                          # sahip olmadığı yetki (KICK)
        a.patch(f"/servers/{sid}/members/{a.id}", {"roles": [senior["id"], junior["id"]]}, 403)
        a.patch(path, {"roles": [self.role(s, "herkes")["id"]]}, 422)
        self.assertEqual(a.patch(path, {"roles": [plain["id"]]})["roles"], [plain["id"]])
        a.patch(f"/roles/{plain['id']}", {"perms": core.ADMIN}, 403)
        a.patch(f"/roles/{senior['id']}", {"perms": core.ALL_PERMS}, 403)
        a.delete(f"/roles/{senior['id']}", code=403)
        a.post(f"/servers/{sid}/roles", {"name": "x", "perms": core.BAN}, 403)
        a.patch(f"/roles/{plain['id']}", {"name": "Süslü", "color": ""})
        order = [r["id"] for r in views_roles(sid) if not r["is_default"]]
        a.put(f"/servers/{sid}/roles/order", {"ids": [order[2], *order[:2], *order[3:]]}, 403)
        a.put(f"/servers/{sid}/roles/order", {"ids": order[:3] + order[:2:-1]})
        a.put(f"/servers/{sid}/roles/order", {"ids": order[1:]}, 422)
        self.assertEqual([r["name"] for r in views_roles(sid)][2:5], ["Kıdemli", "Süslü", "Çırak"])
        owner.delete(f"/roles/{self.role(s, 'herkes')['id']}", code=422)
        with b.ws() as ws:
            owner.patch(f"/roles/{plain['id']}", {"color": "#abcdef"})
            self.assertIn("#abcdef", [r["color"] for r in ws.wait("server_update")["roles"]])
            owner.delete(f"/roles/{plain['id']}")
            self.assertEqual(ws.wait("server_refresh")["my_roles"], [])

    def test_owner_transfer_and_delete(self):
        owner, s, u = self.make("bos", "uye")
        owner.post(f"/servers/{s['id']}/owner", {"user_id": User(self).id}, 422)
        with u.ws() as ws:
            owner.post(f"/servers/{s['id']}/owner", {"user_id": u.id})
            self.assertEqual(ws.wait("server_refresh")["perms"], core.ALL_PERMS)
            owner.delete(f"/servers/{s['id']}", code=403)
            owner.post(f"/servers/{s['id']}/leave")
            u.delete(f"/servers/{s['id']}")
            self.assertEqual(ws.wait("server_remove")["reason"], "deleted")
        self.assertIsNone(db.one("SELECT 1 FROM channels WHERE server_id=?", s["id"]))

    def test_private_channel(self):
        owner, s, mod, u = self.make("bos", "mod", "uye")
        sid, role = s["id"], self.role(s, "Moderatör")["id"]
        self.give(owner, s, mod, "Moderatör")
        with owner.ws(), mod.ws() as m, u.ws() as w:
            ch = owner.post(f"/servers/{sid}/channels", {"name": "gizli", "kind": "voice", "category": "Ekip"})
            self.assertEqual(w.wait("channel_create")["id"], ch["id"])
            m.drain()
            owner.patch(f"/channels/{ch['id']}", {"view_roles": [role], "bitrate": 256, "slowmode": 5})
            self.assertNotIn(ch["id"], [c["id"] for c in w.wait("server_refresh")["channels"]])
            self.assertEqual(m.wait("channel_update")["bitrate"], 256)
            w.drain()
            owner.patch(f"/channels/{ch['id']}", {"name": "çok gizli"})
            chans = [{"id": c["id"], "category": c["category"]} for c in s["channels"]] + [{"id": ch["id"], "category": "Üst"}]
            owner.put(f"/servers/{sid}/channels/order", {"items": chans[::-1]})
            self.assertEqual(m.wait("channels_order")["items"][0], {"id": ch["id"], "category": "Üst", "position": 0})
            seen = w.drain()
            self.assertEqual([t for t, _ in seen], ["channels_order"])
            self.assertNotIn(ch["id"], [i["id"] for i in seen[0][1]["items"]])
            u.patch(f"/channels/{ch['id']}", {"name": "x"}, 404)
            # Kanala izinli tek rol silinince kanal herkese açılmamalı
            owner.delete(f"/roles/{role}")
            self.assertNotIn(ch["id"], [c["id"] for c in m.wait("server_refresh")["channels"]])
            self.assertNotIn(ch["id"], [d["id"] for t, d in w.drain() if t.startswith("channel_")])
            owner.patch(f"/channels/{ch['id']}", {"view_roles": [self.role(s, "herkes")["id"]]})
            self.assertIn(ch["id"], [c["id"] for c in w.wait("server_refresh")["channels"]])
            owner.delete(f"/channels/{ch['id']}")
            self.assertEqual(w.wait("channel_delete"), {"id": ch["id"], "server_id": sid})
        for bad in ({"bitrate": 512}, {"bitrate": 16}, {"slowmode": 21601}, {"slowmode": -1}, {"view_roles": [1]}, {"name": ""}, {"name": None}):
            owner.patch(f"/channels/{s['channels'][0]['id']}", bad, 422)

    def test_channel_manager_cannot_lock_self_out(self):
        owner, s, u = self.make("bos", "uye")
        r = owner.post(f"/servers/{s['id']}/roles", {"name": "Kanalcı", "perms": core.MANAGE_CHANNELS})
        owner.patch(f"/servers/{s['id']}/members/{u.id}", {"roles": [r["id"]]})
        path = f"/channels/{s['channels'][0]['id']}"
        u.patch(path, {"view_roles": [self.role(s, "Yönetici")["id"]]}, 422)
        u.patch(path, {"view_roles": [r["id"]]})
        # Göremediği kanalı sıralamada kullanamaz, gönderilmeyen kanal yerinde kalır
        owner.patch(path, {"view_roles": [self.role(s, "Yönetici")["id"]]})
        u.put(f"/servers/{s['id']}/channels/order", {"items": [{"id": s["channels"][0]["id"]}]}, 422)
        u.put(f"/servers/{s['id']}/channels/order", {"items": [{"id": s["channels"][1]["id"], "category": "Ses"}]})

    def test_kicked_from_hidden_voice(self):
        owner, s, u = self.make("bos", "uye")
        cid = next(c["id"] for c in s["channels"] if c["kind"] == "voice")
        with u.ws() as ws:
            ws.send("voice_join", {"channel_id": cid, "muted": False, "deaf": False})
            ws.wait("voice_joined")
            owner.patch(f"/channels/{cid}", {"view_roles": [self.role(s, "Yönetici")["id"]]})
            ws.wait("voice_kicked")
        self.assertEqual(voice.states(cid), [])

    def test_settings_partial_update(self):
        owner, s, u = self.make("arkadas", "uye")
        icon = owner.upload()
        with u.ws() as ws:
            owner.patch(f"/servers/{s['id']}", {"icon": icon, "description": "Selam"})
            self.assertEqual(ws.wait("server_update"), {"id": s["id"], "icon": icon, "description": "Selam"})
        self.assertEqual(owner.patch(f"/servers/{s['id']}", {"name": "Yeni"})["icon"], icon)
        self.assertIsNone(owner.patch(f"/servers/{s['id']}", {"icon": None, "welcome_channel": None})["icon"])
        voice_ch = next(c["id"] for c in s["channels"] if c["kind"] == "voice")
        owner.patch(f"/servers/{s['id']}", {"welcome_channel": voice_ch}, 422)
        owner.patch(f"/servers/{s['id']}", {"public": None}, 422)

    def test_discover(self):
        owner, s = self.make()
        u = User(self)
        self.assertNotIn(s["id"], [d["id"] for d in u.get("/discover")])
        u.post(f"/servers/{s['id']}/join", code=404)
        owner.patch(f"/servers/{s['id']}", {"public": True, "name": "Işıklı İstanbul"})
        found, = u.get("/discover?q=IŞIKLI")
        self.assertEqual((found["id"], found["joined"], found["member_count"]), (s["id"], False, 1))
        self.assertNotIn("invite", found)
        self.assertEqual(u.post(f"/servers/{s['id']}/join")["id"], s["id"])
        self.assertTrue(u.get("/discover?q=istanbul")[0]["joined"])

    def test_emojis(self):
        owner, s, u = self.make("bos", "uye")
        path = f"/servers/{s['id']}/emojis"
        owner.post(path, {"name": "kedi", "url": u.upload()}, 422)
        owner.post(path, {"name": "Kedi!", "url": owner.upload()}, 422)
        owner.post(path, {"name": "kedi", "url": "https://ornek.com/a.png"}, 422)
        with u.ws() as ws:
            e = owner.post(path, {"name": "kedi", "url": owner.upload()})
            self.assertEqual(ws.wait("emojis")["emojis"], [e])
            owner.post(path, {"name": "kedi", "url": owner.upload()}, 409)
            u.delete(f"/emojis/{e['id']}", code=403)
            User(self).delete(f"/emojis/{e['id']}", code=404)
            owner.delete(f"/emojis/{e['id']}")
            self.assertEqual(ws.wait("emojis")["emojis"], [])

    def test_server_order(self):
        u = User(self)
        a, b = (u.post("/servers", {"name": n})["id"] for n in "ab")
        u.put("/me/servers", {"ids": [b, a]})
        with u.ws() as ws:
            self.assertEqual([s["id"] for s in ws.ready["servers"]], [b, a])

    def test_stats_hide_private_channels(self):
        owner, s, u = self.make("bos", "uye")
        open_, secret = s["channels"][0]["id"], owner.post(f"/servers/{s['id']}/channels", {"name": "gizli", "kind": "text"})["id"]
        owner.patch(f"/channels/{secret}", {"view_roles": [self.role(s, "Yönetici")["id"]]})
        for cid, uid, kind in ((open_, u.id, "text"), (open_, owner.id, "text"), (secret, owner.id, "text"), (open_, owner.id, "system")):
            db.insert("messages", id=core.new_id(), channel_id=cid, author_id=uid, kind=kind, content="x")
        full, seen = owner.get(f"/servers/{s['id']}/stats"), u.get(f"/servers/{s['id']}/stats")
        self.assertEqual((full["messages"], seen["messages"]), (3, 2))
        self.assertEqual([d["count"] for d in full["messages_7d"]], [0] * 6 + [3])
        self.assertEqual([c["id"] for c in seen["top_channels"]], [open_])
        self.assertEqual(full["top_members"][0]["count"], 2)


def _async(fn):
    async def run():
        fn()
    return run


def views_roles(server_id):
    return db.rows("SELECT * FROM roles WHERE server_id=? ORDER BY position DESC, id", server_id)


if __name__ == "__main__":
    unittest.main()
