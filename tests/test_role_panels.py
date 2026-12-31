from tests.helpers import ApiTest, User

from scord import core, db


class RolePanelTest(ApiTest):
    def setUp(self):
        super().setUp()
        self.owner, self.u = User(self), User(self)
        s = self.owner.post("/servers", {"name": "Roller"})
        self.sid, self.cid = s["id"], s["channels"][0]["id"]
        self.u.post(f"/invites/{s['invite']}")
        self.red, self.blue = (self.role(n) for n in ("Kırmızı", "Mavi"))

    def role(self, name, perms=0):
        return self.owner.post(f"/servers/{self.sid}/roles", {"name": name, "color": "", "perms": perms, "hoist": False})["id"]

    def panel(self, who=None, code=200, multi=True, roles=None, **kw):
        options = [{"role_id": r, "label": "", "emoji": "🎮"} for r in roles or (self.red, self.blue)]
        return (who or self.owner).post(f"/channels/{self.cid}/role-panels", {"title": "Rengini seç", "multi": multi, "options": options} | kw, code)

    def take(self, m, role, code=200):
        return self.u.put(f"/messages/{m['id']}/roles/{role}", code=code)

    def test_take_and_leave_live(self):
        m = self.panel()
        self.assertEqual((m["kind"], len(m["meta"]["options"])), ("roles", 2))
        with self.u.ws() as ws:
            self.assertEqual(self.take(m, self.red)["roles"], [self.red])
            self.assertEqual(ws.wait("server_refresh")["my_roles"], [self.red])
        self.assertEqual(sorted(self.take(m, self.blue)["roles"]), sorted([self.red, self.blue]))
        self.assertEqual(self.u.delete(f"/messages/{m['id']}/roles/{self.red}")["roles"], [self.blue])

    def test_single_choice_swaps(self):
        m = self.panel(multi=False)
        self.take(m, self.red)
        self.assertEqual(self.take(m, self.blue)["roles"], [self.blue])

    def test_role_that_became_dangerous_is_refused_on_click(self):
        m = self.panel(multi=False)
        for bit in (core.ADMIN, core.MANAGE_ROLES, core.MENTION_ALL, core.MOVE):
            self.owner.patch(f"/roles/{self.red}", {"perms": bit})
            self.take(m, self.red, 409)
        self.owner.patch(f"/roles/{self.red}", {"perms": core.SEND})
        self.take(m, self.red)
        self.owner.delete(f"/roles/{self.blue}")
        self.take(m, self.blue, 409)

    def test_creation_rules(self):
        self.panel(self.u, 403)
        self.panel(code=422, roles=[self.role("Mod", core.KICK)])
        self.panel(code=422, roles=[self.red, self.red])
        self.panel(code=422, title=" ")
        other = self.owner.post("/servers", {"name": "Öteki"})
        self.panel(code=422, roles=[other["roles"][-1]["id"]])
        manager = self.role("Yetkili", core.MANAGE_ROLES)  # yeni rol en altta açılır: üstündekileri dağıtamaz
        self.owner.patch(f"/servers/{self.sid}/members/{self.u.id}", {"roles": [manager]})
        self.panel(self.u, 403)

    def test_automod_reads_panel_text(self):
        boss = self.role("Rolcü", core.MANAGE_ROLES)
        db.run("UPDATE roles SET position=99 WHERE id=?", boss)
        self.owner.patch(f"/servers/{self.sid}/members/{self.u.id}", {"roles": [boss]})
        self.owner.put(f"/servers/{self.sid}/automod", {"words": ["yasak"]})
        m = self.panel(self.u)
        self.panel(self.u, 403, text="yasak elma")
        body = {"title": "Renk", "multi": True, "options": [{"role_id": self.red, "label": "yasak"}]}
        self.u.put(f"/messages/{m['id']}/role-panel", body, 403)

    def test_edit_and_outsiders(self):
        m = self.panel()
        body = {"title": "Yeni", "options": [{"role_id": self.blue}]}
        self.u.put(f"/messages/{m['id']}/role-panel", body, 403)
        self.assertEqual(self.owner.put(f"/messages/{m['id']}/role-panel", body)["meta"]["title"], "Yeni")
        self.take(m, self.red, 409)
        User(self).put(f"/messages/{m['id']}/roles/{self.blue}", code=404)
        plain = self.owner.post(f"/channels/{self.cid}/messages", {"content": "x"})
        self.take(plain, self.blue, 422)
