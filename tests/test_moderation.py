import json
import os
import unittest
from unittest import mock

from tests.helpers import ApiTest, User

from scord import community, core, db, messages


class Moderation(ApiTest):
    def make(self, n=1):
        owner = User(self, "sahip")
        s = owner.post("/servers", {"name": "Deneme"})
        users = [User(self) for _ in range(n)]
        for u in users:
            u.post(f"/invites/{s['invite']}")
        self.text, self.voice = (next(c["id"] for c in s["channels"] if c["kind"] == k) for k in ("text", "voice"))
        return owner, s, *users

    def role(self, s, name):
        return next(r["id"] for r in s["roles"] if r["name"] == name)

    # ── Raporlar ──
    def test_report_queue(self):
        owner, s, a, b = self.make(2)
        sid, out = s["id"], User(self)
        m = a.post(f"/channels/{self.text}/messages", {"content": "kötü söz"})
        out.post(f"/messages/{m['id']}/report", {"reason": "spam"}, 404)
        a.post(f"/messages/{m['id']}/report", {"reason": "spam"}, 422)
        b.post(f"/messages/{m['id']}/report", {"reason": "yok"}, 422)
        b.post(f"/messages/{m['id']}/report", {"reason": "harassment", "note": "rahatsız etti"})
        b.post(f"/messages/{m['id']}/report", {"reason": "spam"}, 409)
        b.get(f"/servers/{sid}/reports", 403)
        out.get(f"/servers/{sid}/reports", 404)
        self.assertEqual(owner.get("/notifications")["items"][0]["kind"], "report")
        with owner.ws() as ws:
            self.assertEqual(ws.ready["servers"][0]["reports"], 1)
            a.delete(f"/messages/{m['id']}")  # silinen mesajın metni raporda durur
            r = owner.get(f"/servers/{sid}/reports")["items"][0]
            self.assertEqual((r["content"], r["message"], r["note"], r["reporter"]["id"]), ("kötü söz", None, "rahatsız etti", b.id))
            b.patch(f"/reports/{r['id']}", {"status": "resolved"}, 403)
            owner.patch(f"/reports/{r['id']}", {"status": "resolved"})
            self.assertEqual(ws.wait("server_update")["reports"], 0)
        self.assertEqual(owner.get(f"/servers/{sid}/reports")["items"], [])
        self.assertEqual(owner.get(f"/servers/{sid}/reports?status=resolved")["items"][0]["by"]["id"], owner.id)
        self.assertEqual(b.get("/notifications")["items"][0]["kind"], "report_done")
        self.assertIn("Raporu çözdü", [x["action"] for x in owner.get(f"/servers/{sid}/audit")])

    def test_report_of_hidden_channel(self):
        """Moderatör göremediği kanalın raporunu ne listede ne sayaçta görür."""
        owner, s, mod, a = self.make(2)
        sid, modrole = s["id"], self.role(s, "Moderatör")
        secret = owner.post(f"/servers/{sid}/roles", {"name": "Gizli", "perms": 0})["id"]
        owner.patch(f"/servers/{sid}/members/{mod.id}", {"roles": [modrole]})
        owner.patch(f"/servers/{sid}/members/{a.id}", {"roles": [secret]})
        owner.patch(f"/channels/{self.text}", {"view_roles": [secret]})
        m = owner.post(f"/channels/{self.text}/messages", {"content": "gizli"})
        a.post(f"/messages/{m['id']}/report", {"reason": "other"})
        self.assertEqual(mod.get(f"/servers/{sid}/reports")["items"], [])
        with mod.ws() as ws:
            self.assertEqual(ws.ready["servers"][0]["reports"], 0)
        rid = owner.get(f"/servers/{sid}/reports")["items"][0]["id"]
        mod.patch(f"/reports/{rid}", {"status": "dismissed"}, 404)

    def test_dm_is_not_reportable(self):
        a, b = User(self), User(self)
        dm = a.post("/dms", {"user_ids": [b.id]})
        m = a.post(f"/channels/{dm['id']}/messages", {"content": "x"})
        b.post(f"/messages/{m['id']}/report", {"reason": "spam"}, 422)

    # ── Uyarılar ──
    def test_warnings(self):
        owner, s, a, b = self.make(2)
        path = f"/servers/{s['id']}/members/{a.id}/warnings"
        b.post(path, {"reason": "x"}, 403)
        owner.post(path, {"reason": " "}, 422)
        owner.post(f"/servers/{s['id']}/members/{owner.id}/warnings", {"reason": "x"}, 403)
        w = owner.post(path, {"reason": "Kurallara uy"})
        self.assertEqual(a.get(path)[0]["reason"], "Kurallara uy")
        b.get(path, 403)
        self.assertEqual(a.get("/notifications")["items"][0]["data"]["text"], "Kurallara uy")
        a.delete(f"/warnings/{w['id']}", code=403)
        owner.delete(f"/warnings/{w['id']}")
        self.assertEqual(owner.get(path), [])

    # ── Süreli davetler ──
    def test_limited_invites(self):
        owner, s, a = self.make()
        path = f"/servers/{s['id']}/invites"
        once = owner.post(path, {"max_uses": 1})
        timed = a.post(path, {"minutes": 60})
        self.assertEqual([i["code"] for i in a.get(path)], [timed["code"]])
        self.assertEqual(len(owner.get(path)), 2)
        x, y = User(self), User(self)
        x.get(path, 404)
        x.post(f"/invites/{once['code']}")
        x.post(f"/invites/{once['code']}", code=404)
        y.get(f"/invites/{once['code']}", 404)
        self.assertEqual(y.get(f"/invites/{timed['code']}")["expires_at"], timed["expires_at"])
        db.run("UPDATE invites SET expires_at=1 WHERE code=?", timed["code"])
        y.post(f"/invites/{timed['code']}", code=404)
        self.assertEqual(owner.get(path), [])
        mine = owner.post(path, {"minutes": 60})
        a.delete(f"{path}/{mine['code']}", code=403)
        owner.delete(f"{path}/{mine['code']}")
        y.post(f"/invites/{mine['code']}", code=404)
        other = User(self).post("/servers", {"name": "Öteki"})
        a.put(f"/servers/{other['id']}/automod", {}, 404)

    # ── Kendini silen sohbet ──
    def test_ephemeral_voice_chat(self):
        owner, s, a = self.make()
        old = a.post(f"/channels/{self.voice}/messages", {"content": "önceden"})
        owner.patch(f"/channels/{self.text}", {"expire": 60}, 422)
        self.assertEqual(owner.patch(f"/channels/{self.voice}", {"expire": 60})["expire"], 60)
        m, pinned = (a.post(f"/channels/{self.voice}/messages", {"content": t}) for t in ("geçici", "sabit"))
        owner.put(f"/messages/{pinned['id']}/pin")
        community.tick()
        self.assertEqual(len(a.get(f"/channels/{self.voice}/messages")["messages"]), 4)
        with a.ws() as ws, mock.patch.object(messages, "now", lambda: core.now() + 61 * 60_000):
            community.tick()
            self.assertEqual(ws.wait("message_delete")["id"], m["id"])
        left = [x["id"] for x in a.get(f"/channels/{self.voice}/messages")["messages"]]
        self.assertEqual(left, [old["id"], pinned["id"]])
        owner.patch(f"/channels/{self.voice}", {"expire": 0})
        self.assertFalse(messages.expire_minutes(self.voice))

    # ── Site yöneticisi ──
    def test_site_admin(self):
        boss = User(self, "patron")
        owner, s, a = self.make()
        sid = s["id"]
        self.assertFalse(boss.me["site_admin"])
        boss.get("/admin/overview", 404)
        boss.delete(f"/servers/{sid}", code=404)
        with mock.patch.dict(os.environ, {"SCORD_ADMINS": f"{boss.username}, sonradan"}):
            User(self).post("/auth/register", {"username": "sonradan", "password": "parola123", "name": "x"}, 409)
            a.get("/admin/overview", 404)
            self.assertTrue(boss.get("/auth/me")["site_admin"])
            self.assertEqual(boss.get("/admin/overview")["admins"][0]["id"], boss.id)
            self.assertIn(sid, [x["id"] for x in boss.get("/admin/servers?q=Deneme")["items"]])
            boss.get(f"/servers/{sid}/members", 404)  # girmeden içerik göremez
            self.assertEqual(boss.post(f"/admin/servers/{sid}/join")["perms"], core.ALL_PERMS)
            self.assertIn(boss.id, [m["user"]["id"] for m in owner.get(f"/servers/{sid}/members")])
            boss.delete(f"/servers/{sid}/members/{owner.id}", code=403)  # sahibi atılamaz, sahiplik devredilir
            owner.delete(f"/servers/{sid}/members/{boss.id}", code=403)
            boss.get(f"/servers/{sid}/backup", 403)
            boss.post(f"/servers/{sid}/owner", {"user_id": a.id})
            self.assertIn("(site yöneticisi)", a.get(f"/servers/{sid}/audit")[0]["detail"])
            dm = owner.post("/dms", {"user_ids": [a.id]})
            boss.get(f"/channels/{dm['id']}/messages", 404)
            boss.delete(f"/servers/{sid}")
            self.assertEqual([x["action"] for x in boss.get("/admin/log")][:2], ["Sunucuyu sildi", "Sahipliği devretti"])

    # ── Yedek ──
    def test_backup_round_trip(self):
        owner, s, a = self.make()
        sid, cid = s["id"], self.text
        secret = owner.post(f"/servers/{sid}/roles", {"name": "Gizli", "perms": 0, "color": "#112233"})["id"]
        hidden = owner.post(f"/servers/{sid}/channels", {"name": "gizli", "kind": "text"})["id"]
        owner.patch(f"/channels/{hidden}", {"view_roles": [secret]})
        owner.put(f"/channels/{cid}/background", {"url": (wall := owner.upload()), "dim": 80})
        first = a.post(f"/channels/{cid}/messages", {"content": "merhaba", "attachments": [{"url": a.upload()}]})
        a.post(f"/channels/{cid}/messages", {"content": "yanıt", "reply_to": first["id"]})
        a.get(f"/servers/{sid}/backup", 403)
        raw = owner.http.get(f"/api/servers/{sid}/backup")
        self.assertIn("yedek.json", raw.headers["content-disposition"])
        data = json.loads(raw.text)
        self.assertNotIn(s["invite"], raw.text)
        self.assertNotIn("pass", raw.text)
        self.assertEqual([m["content"] for m in data["messages"] if m["channel_id"] == cid][-2:], ["merhaba", "yanıt"])

        r = owner.post("/servers/import", {k: data[k] for k in ("server", "roles", "channels", "emojis", "automod")})
        new, chans = r["server"], r["channels"]
        self.assertNotEqual(new["invite"], s["invite"])
        self.assertEqual([x["name"] for x in new["roles"]], [x["name"] for x in data["roles"]])
        gizli = next(c for c in new["channels"] if c["name"] == "gizli")
        self.assertEqual(gizli["view_roles"], [next(x["id"] for x in new["roles"] if x["name"] == "Gizli")])
        target = chans[str(cid)]
        self.assertEqual(next(c for c in new["channels"] if c["id"] == target)["background"], {"url": wall, "dim": 80})
        items = [{"id": m["id"], "reply_to": m["reply_to"], "author": m["author"]["name"], "content": m["content"], "kind": m["kind"], "files": [f["url"] for f in m["attachments"]], "created_at": m["created_at"]}
                 for m in data["messages"] if m["channel_id"] == cid]
        a.post(f"/channels/{target}/import", {"messages": items}, 404)
        owner.post(f"/channels/{cid}/import", {"messages": items}, 404)  # var olan sunucuya mesaj eklenemez
        owner.post(f"/channels/{target}/import", {"messages": items})
        owner.post(f"/channels/{target}/import", {"messages": [{"author": "Ali", "content": "son", "reply_to": first["id"], "created_at": core.now()}], "done": True})
        got = owner.get(f"/channels/{target}/messages")["messages"]
        self.assertEqual((got[-1]["author"]["id"], got[-1]["author"]["name"], got[-1]["reply_to"]["content"]), (0, "Ali", "merhaba"))
        self.assertEqual(got[-2]["reply_to"]["id"], got[-3]["id"])
        self.assertEqual(got[-3]["attachments"][0]["type"], "image/png")
        self.assertEqual(got[-3]["created_at"], first["created_at"])
        owner.post(f"/channels/{target}/import", {"messages": items}, 404)

    # ── Küçükler ──
    def test_friend_policy(self):
        a, b = User(self), User(self)
        b.patch("/me", {"settings": {"friendRequests": "none"}})
        a.post("/friends", {"user_id": b.id}, 403)
        b.patch("/me", {"settings": {"friendRequests": "servers"}})
        a.post("/friends", {"user_id": b.id}, 403)
        s = b.post("/servers", {"name": "Ortak"})
        a.post(f"/invites/{s['invite']}")
        a.post("/friends", {"user_id": b.id})
        c = User(self)
        b.patch("/me", {"settings": {"friendRequests": "none"}})
        b.post("/friends", {"user_id": c.id})
        self.assertEqual(c.put(f"/friends/{b.id}")["kind"], "friend")

    def test_activity_details_and_stats(self):
        owner, s, a = self.make()
        with a.ws():
            one = a.patch("/me", {"activity": {"type": "game", "name": "Satranç", "details": "Açılış"}})["activity"]
            two = a.patch("/me", {"activity": {"type": "game", "name": "Satranç", "details": "Oyun sonu"}})["activity"]
        self.assertEqual((two["details"], two["since"]), ("Oyun sonu", one["since"]))
        d = a.get(f"/servers/{s['id']}/stats")
        self.assertEqual((d["owner"]["id"], d["channels"], d["roles"]), (owner.id, 2, 2))
        owner.patch(f"/servers/{s['id']}", {"public": True})
        found = User(self).get(f"/discover?q={owner.me['name']}")
        self.assertEqual((found[0]["owner"], found[0]["channels"]), (owner.me["name"], 2))

    def test_busy_call(self):
        owner, s, a = self.make()
        dm = owner.post("/dms", {"user_ids": [a.id]})
        with owner.ws() as o, a.ws() as w:
            w.send("voice_join", {"channel_id": self.voice})
            w.wait("voice_joined")
            o.send("voice_join", {"channel_id": dm["id"]})
            self.assertEqual(o.wait("call_busy")["user"]["id"], a.id)


if __name__ == "__main__":
    unittest.main()
