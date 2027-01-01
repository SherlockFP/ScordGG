"""Sunucular, davetler, üyeler, kanallar, roller, emojiler ve denetim kaydı."""
import json
import re
import secrets
from datetime import date
from typing import Literal

from fastapi import APIRouter
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from . import community, db, eklentiler, hub, messages, nerede, progress, views, voice
from .core import (ADMIN, ALL_PERMS, BAN, DEFAULT_PERMS, INVITE, KICK, MANAGE_CHANNELS, MANAGE_ROLES, MANAGE_SERVER, MOD_PERMS, READY, TIMEOUT,
                   Me, asset, audit, can_view, color, fail, id_at, id_time, limit, member, is_site_admin, need, new_id, now, outrank, perms, rank, text)
from .core import channel as open_channel
from .social import Before as Num, Id

api = APIRouter(prefix="/api")

# Kategori → kanallar. "*" karşılama kanalı, "!" yalnızca yöneticilerin yazdığı duyuru, "#" yazı, "+" ses; "|" sonrası konu.
TEMPLATES = {
    "bos": {"Yazı kanalları": ["*genel"], "Ses kanalları": ["+Genel"]},
    "arkadas": {
        "Bilgi": ["*hoş-geldin|Yeni gelenlere bir selam ver", "!duyurular|Buluşmalar ve önemli haberler"],
        "Muhabbet": ["#genel|Aklına ne gelirse", "#fotoğraflar|Anılar burada birikiyor", "#planlar|Bu hafta sonu ne yapıyoruz?", "#öneriler|Dizi, film, kitap, mekân"],
        "Sesli": ["+Sohbet odası", "+Film gecesi", "+Sessiz köşe"]},
    "oyun": {
        "Bilgi": ["*hoş-geldin|Kendini tanıt, hangi oyunları oynadığını yaz", "!duyurular|Turnuvalar ve güncellemeler", "#kurallar"],
        "Oyun": ["#genel", "#takım-arıyorum|Oyun, rütbe ve saat yaz", "#klipler|En iyi anlarını paylaş", "#taktikler"],
        "Sesli": ["+Lobi", "+Takım 1", "+Takım 2", "+AFK"]},
    "calisma": {
        "Bilgi": ["*hoş-geldin", "!duyurular|Sınav ve teslim tarihleri"],
        "Çalışma": ["#genel", "#soru-cevap|Takıldığın yeri sor", "#kaynaklar|Not, kitap ve bağlantı", "#hedefler|Bugün ne bitireceksin?"],
        "Odalar": ["+Sessiz çalışma", "+Birlikte çözelim", "+Mola"]},
    "muzik": {
        "Bilgi": ["*hoş-geldin", "!duyurular|Yeni çıkanlar ve etkinlikler"],
        "Müzik": ["#genel", "#ne-dinliyorsun|Bugünün parçasını bırak", "#kendi-işlerim|Kayıtlarını paylaş, fikir al", "#ekipman"],
        "Sahne": ["+Dinleme odası", "+Prova", "+Açık mikrofon"]},
    "gelistirici": {
        "Bilgi": ["*hoş-geldin", "!duyurular|Sürümler ve kararlar"],
        "Geliştirme": ["#genel", "#yardım|Hata mesajını ve denediklerini ekle", "#kod-inceleme", "#projeler|Ne üzerinde çalışıyorsun?", "#kaynaklar"],
        "Sesli": ["+Günlük toplantı", "+Birlikte kodlama", "+Mola"]},
}
CODE_CHARS = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789"  # birbirine benzeyenler (0O1lIio) yok


# ── Ortak yardımcılar ─────────────────────────────────────────────────────
def get_server(server_id: int):
    return db.one("SELECT * FROM servers WHERE id=?", server_id) or fail(404, "Sunucu bulunamadı.")


def need_member(server_id: int, user_id: int):
    return member(server_id, user_id) or fail(404, "Sunucu bulunamadı.")


def need_owner(server_id: int, user_id: int):
    """Sahip ya da (üye olmasa da) site yöneticisi."""
    admin = is_site_admin(user_id)
    if not admin:
        need_member(server_id, user_id)
    s = get_server(server_id)
    if s["owner_id"] != user_id and not admin:
        fail(403, "Bunu yalnızca sunucunun sahibi yapabilir.")
    return s


def new_invite() -> str:
    while True:
        code = "".join(secrets.choice(CODE_CHARS) for _ in range(8))
        if not db.one("SELECT 1 FROM servers WHERE invite=?1 UNION ALL SELECT 1 FROM invites WHERE code=?1", code):
            return code


def occupied(server_id: int):
    """İçinde birileri olan ses kanalları: [(kanal, durumlar)]"""
    return [(c, s) for c in db.rows("SELECT * FROM channels WHERE server_id=? AND kind='voice'", server_id) if (s := voice.states(c["id"]))]


def refresh(server_id: int, user_ids):
    """Yetkisi değişenlere sunucunun yeni halini yollar; artık göremedikleri ses kanalından çıkarır."""
    online = set(user_ids) & hub.conns.keys()
    if not online:
        return
    s, rooms = get_server(server_id), occupied(server_id)
    for uid in online:
        hub.push([uid], "server_refresh", views.server(s, uid))
        for ch, states in rooms:
            if can_view(ch, uid):
                hub.push([uid], "voice", {"channel_id": ch["id"], "states": states})
            elif any(v["user"]["id"] == uid for v in states):
                voice.drop_user(uid, server_id)


def push_member(server_id: int, user_id: int):
    hub.push(hub.server_users(server_id), "member_update", {"server_id": server_id, "member": views.member(member(server_id, user_id))})


def push_roles(server_id: int, affected=()):
    """Rol listesini herkese, tam hali yalnızca yetkisi değişenlere gönderir."""
    roles = [views.role(r) for r in db.rows("SELECT * FROM roles WHERE server_id=? ORDER BY position DESC, id", server_id)]
    hub.push(set(hub.server_users(server_id)) - set(affected), "server_update", {"id": server_id, "roles": roles})
    refresh(server_id, affected)


def user_name(user_id: int) -> str:
    return db.val("SELECT name FROM users WHERE id=?", user_id) or fail(404, "Kullanıcı bulunamadı.")


def online_counts(server_ids) -> dict[int, int]:
    counts = dict.fromkeys(server_ids, 0)
    for r in db.rows("""SELECT m.server_id, u.id, u.status FROM members m JOIN users u ON u.id=m.user_id
                        WHERE m.server_id IN (SELECT value FROM json_each(?)) AND m.user_id IN (SELECT value FROM json_each(?))""",
                     json.dumps(list(server_ids)), json.dumps(list(hub.conns))):
        counts[r["server_id"]] += hub.presence(r["id"], r["status"]) != "offline"
    return counts


def _preview(s, online: int) -> dict:
    return {"id": s["id"], "name": s["name"], "icon": s["icon"], "banner": s["banner"], "description": s["description"],
            "online": online, **views.head_count(s["id"])}


def _add_member(server_id: int, user_id: int):
    if db.val("SELECT count(*) FROM members WHERE user_id=?", user_id) >= 100 and not is_site_admin(user_id):
        fail(409, "En fazla 100 sunucuda olabilirsin.")
    muted = db.val("DELETE FROM timeouts WHERE server_id=? AND user_id=? RETURNING until", server_id, user_id)
    db.insert("members", server_id=server_id, user_id=user_id, joined_at=now(), timeout_until=muted or 0,
              position=(db.val("SELECT max(position) FROM members WHERE user_id=?", user_id) or 0) + 1)


joined = []  # biri sunucuya katılınca çağrılır: fn(sunucu, kişi)


def join(s, me):
    sid, uid = s["id"], me["id"]
    if member(sid, uid):
        return views.server(s, uid)
    if db.one("SELECT 1 FROM bans WHERE server_id=? AND user_id=?", sid, uid) and not is_site_admin(uid):
        fail(403, "Bu sunucudan yasaklandın.")
    limit(f"join:{uid}", 20, 600)
    _add_member(sid, uid)
    hub.push([uid], "server_add", views.server(s, uid))
    for ch, states in occupied(sid):
        if can_view(ch, uid):
            hub.push([uid], "voice", {"channel_id": ch["id"], "states": states})
    hub.push(hub.server_users(sid), "member_add", {"server_id": sid, "member": views.member(member(sid, uid))}, skip=uid)
    nerede.refresh(uid)
    ch = db.one("SELECT * FROM channels WHERE id=?", s["welcome_channel"])
    if ch:
        welcome = (s["welcome"] or "{ad} sunucuya katıldı.").replace("{sunucu}", s["name"]).replace("{ad}", me["name"])
        messages.system_message(ch, welcome, {"event": "join", "user_id": uid}, author_id=uid)
    for fn in joined:
        fn(sid, uid)
    return views.server(s, uid)


def remove_member(server_id: int, user_id: int, reason: str):
    """reason: left | kicked | banned"""
    voice.drop_user(user_id, server_id)
    events = db.rows("""SELECT e.id FROM event_rsvp r JOIN events e ON e.id=r.event_id
                        WHERE r.user_id=? AND e.server_id=? AND e.starts_at>?""", user_id, server_id, now())
    with db.tx():
        db.run("DELETE FROM event_rsvp WHERE user_id=? AND event_id IN (SELECT id FROM events WHERE server_id=?)", user_id, server_id)
        db.run("DELETE FROM reads WHERE user_id=? AND channel_id IN (SELECT id FROM channels WHERE server_id=?)", user_id, server_id)
        db.run("INSERT OR REPLACE INTO timeouts SELECT server_id, user_id, timeout_until FROM members WHERE server_id=? AND user_id=? AND timeout_until>?",
               server_id, user_id, now())
        db.run("DELETE FROM members WHERE server_id=? AND user_id=?", server_id, user_id)
    hub.push([user_id], "server_remove", {"id": server_id, "reason": reason})
    hub.push(hub.server_users(server_id), "member_remove", {"server_id": server_id, "user_id": user_id})
    nerede.refresh(user_id)
    if reason != "left":
        eklentiler.lost_server(user_id, get_server(server_id)["name"], reason)
    for e in events:
        community.push_event(e["id"])


def delete_server(server_id: int):
    for _, states in occupied(server_id):
        for v in states:
            voice.drop_user(v["user"]["id"], server_id)
    users, s = hub.server_users(server_id), get_server(server_id)
    everyone = [r[0] for r in db.rows("SELECT user_id FROM members WHERE server_id=? AND user_id<>?", server_id, s["owner_id"])]
    db.run("DELETE FROM servers WHERE id=?", server_id)
    hub.demo.pop(server_id, None)
    hub.push(users, "server_remove", {"id": server_id, "reason": "deleted"})
    with db.tx():
        for uid in set(everyone) - hub.bots.keys():
            eklentiler.lost_server(uid, s["name"], "deleted")
    for uid in users:
        nerede.sync(uid)


# ── Sunucu ────────────────────────────────────────────────────────────────
class ServerCreate(BaseModel):
    name: str
    template: Literal["bos", "arkadas", "oyun", "calisma", "muzik", "gelistirici"] = "bos"
    icon: str | None = None


@api.post("/servers")
async def create_server(body: ServerCreate, me: Me):
    name, icon, sid = text(body.name, 50, "Sunucu adı"), asset(body.icon, me["id"], ready="sunucu"), new_id()
    limit(f"server:{me['id']}", 10, 3600)
    with db.tx():
        db.insert("servers", id=sid, name=name, icon=icon, owner_id=me["id"], invite=new_invite(), welcome="{ad} aramıza katıldı, hoş geldin!")
        _add_member(sid, me["id"])
        staff = []
        for pos, (role, hue, bits) in enumerate((("herkes", "", DEFAULT_PERMS), ("Moderatör", "#2fbfa7", MOD_PERMS), ("Yönetici", "#f5a524", ADMIN))):
            rid = new_id()
            db.insert("roles", id=rid, server_id=sid, name=role, color=hue, position=pos, perms=bits, hoist=int(pos > 0), is_default=int(pos == 0))
            if pos:
                staff.append(rid)
        pos = 0
        for category, items in TEMPLATES[body.template].items():
            for item in items:
                title, _, topic = item[1:].partition("|")
                cid = new_id()
                db.insert("channels", id=cid, server_id=sid, kind="voice" if item[0] == "+" else "text", name=title, topic=topic, category=category,
                          position=pos, bitrate=128 if body.template == "muzik" else 96, send_roles=json.dumps(staff if item[0] == "!" else []))
                if item[0] == "*":
                    db.update("servers", sid, welcome_channel=cid)
                pos += 1
        audit(sid, me["id"], "Sunucuyu oluşturdu", name)
    data = views.server(get_server(sid), me["id"])
    hub.push([me["id"]], "server_add", data)
    progress.check(me["id"], "sunucu")
    return data


class ServerPatch(BaseModel):
    name: str = ""
    icon: str | None = None
    banner: str | None = None
    description: str = ""
    public: bool = False
    welcome: str = ""
    welcome_channel: Num | None = None


@api.patch("/servers/{server_id}")
async def edit_server(server_id: Id, body: ServerPatch, me: Me):
    need(server_id, me["id"], MANAGE_SERVER)
    s, new = get_server(server_id), body.model_dump(exclude_unset=True)
    for key, size, label in (("name", 50, "Sunucu adı"), ("description", 300, "Açıklama"), ("welcome", 300, "Karşılama mesajı")):
        if key in new:
            new[key] = text(new[key], size, label, key == "name")
    for key in ("icon", "banner"):
        if new.get(key) != s[key] and key in new:  # başka bir yöneticinin yüklediği mevcut görsel aynen kalabilir
            new[key] = asset(new[key], me["id"], ready={"icon": "sunucu", "banner": "kapak"}[key])
    if (cid := new.get("welcome_channel")) and cid != s["welcome_channel"]:
        ch, _ = open_channel(cid, me["id"])
        if ch["server_id"] != server_id or ch["kind"] != "text":
            fail(422, "Karşılama kanalı bu sunucunun bir yazı kanalı olmalı.")
    new = {k: v for k, v in new.items() if v != s[k]}
    if new:
        labels = {"name": "ad", "icon": "simge", "banner": "kapak", "description": "açıklama", "public": "keşfette görünürlük",
                  "welcome": "karşılama mesajı", "welcome_channel": "karşılama kanalı"}
        db.update("servers", server_id, **new)
        audit(server_id, me["id"], "Sunucu ayarlarını değiştirdi", ", ".join(labels[k] for k in new))
        hub.push(hub.server_users(server_id), "server_update", {"id": server_id} | new)
    return views.server(get_server(server_id), me["id"])


@api.delete("/servers/{server_id}")
async def remove_server(server_id: Id, me: Me):
    need_owner(server_id, me["id"])
    audit(server_id, me["id"], "Sunucuyu sildi")
    delete_server(server_id)
    return {"ok": True}


class UserRef(BaseModel):
    user_id: Num


@api.post("/servers/{server_id}/owner")
async def transfer(server_id: Id, body: UserRef, me: Me):
    s = need_owner(server_id, me["id"])
    if body.user_id == s["owner_id"] or not member(server_id, body.user_id):
        fail(422, "Sahipliği sunucudaki başka bir üyeye devredebilirsin.")
    db.update("servers", server_id, owner_id=body.user_id)
    audit(server_id, me["id"], "Sahipliği devretti", user_name(body.user_id))
    hub.push(hub.server_users(server_id), "server_update", {"id": server_id, "owner_id": body.user_id})
    refresh(server_id, [s["owner_id"], body.user_id])
    return {"ok": True}


@api.post("/servers/{server_id}/leave")
async def leave(server_id: Id, me: Me):
    need_member(server_id, me["id"])
    if get_server(server_id)["owner_id"] == me["id"]:
        fail(403, "Sunucunun sahibisin. Ayrılmak için önce sahipliği devret ya da sunucuyu sil.")
    remove_member(server_id, me["id"], "left")
    return {"ok": True}


class Ids(BaseModel):
    ids: list[Num] = Field(max_length=200)


@api.put("/me/servers")
async def order_servers(body: Ids, me: Me):
    with db.tx():
        for i, sid in enumerate(body.ids, 1):
            db.run("UPDATE members SET position=? WHERE server_id=? AND user_id=?", i, sid, me["id"])
    return {"ok": True}


# ── Davet ve keşfet ───────────────────────────────────────────────────────
@api.post("/servers/{server_id}/invite")
async def renew_invite(server_id: Id, me: Me):
    need(server_id, me["id"], MANAGE_SERVER)
    limit(f"invite:{me['id']}", 10, 60)
    code = new_invite()
    db.update("servers", server_id, invite=code)
    audit(server_id, me["id"], "Davet bağlantısını yeniledi")
    hub.push([u for u in hub.server_users(server_id) if perms(server_id, u) & INVITE], "server_update", {"id": server_id, "invite": code})
    return {"invite": code}


def _invited(code: str, uid: int):
    limit(f"code:{uid}", 40, 60)  # kod denemeye karşı
    return db.one("""SELECT * FROM servers WHERE invite=?1 OR id=(SELECT server_id FROM invites WHERE code=?1
                     AND (expires_at IS NULL OR expires_at>?2) AND (max_uses=0 OR uses<max_uses))""", code, now()) \
        or fail(404, "Bu davet geçersiz, süresi dolmuş ya da yenilenmiş.")


@api.get("/invites/{code}")
async def invite_info(code: str, me: Me):
    s = _invited(code, me["id"])
    return {"server": _preview(s, online_counts([s["id"]])[s["id"]]), "joined": bool(member(s["id"], me["id"])),
            "expires_at": db.val("SELECT expires_at FROM invites WHERE code=?", code)}


@api.post("/invites/{code}")
async def accept_invite(code: str, me: Me):
    s = _invited(code, me["id"])
    joined, out = member(s["id"], me["id"]), join(s, me)
    if not joined:
        db.run("UPDATE invites SET uses=uses+1 WHERE code=?", code)
    return out


class NewInvite(BaseModel):
    minutes: int | None = Field(None, ge=5, le=365 * 1440)
    max_uses: int = Field(0, ge=0, le=1000)


def _invite(i) -> dict:
    return {"code": i["code"], "by": views.user(i["by_id"]), "uses": i["uses"], "max_uses": i["max_uses"], "expires_at": i["expires_at"], "created_at": i["created_at"]}


@api.get("/servers/{server_id}/invites")
async def invites(server_id: Id, me: Me):
    """Süreli ve sınırlı davetler: yönetici hepsini, diğerleri kendininkini görür."""
    p = need(server_id, me["id"], INVITE)
    db.run("DELETE FROM invites WHERE server_id=? AND (expires_at<=? OR (max_uses>0 AND uses>=max_uses))", server_id, now())
    return [_invite(i) for i in db.rows("SELECT * FROM invites WHERE server_id=?1 AND (?2 OR by_id=?3) ORDER BY created_at DESC",
                                        server_id, bool(p & MANAGE_SERVER), me["id"])]


@api.post("/servers/{server_id}/invites")
async def create_invite(server_id: Id, body: NewInvite, me: Me):
    need(server_id, me["id"], INVITE)
    limit(f"invite:{me['id']}", 10, 60)
    if db.val("SELECT count(*) FROM invites WHERE server_id=? AND (expires_at IS NULL OR expires_at>?)", server_id, now()) >= 50:
        fail(409, "Bir sunucuda en fazla 50 süreli davet olabilir. Kullanılmayanları kaldır.")
    code, t = new_invite(), now()
    db.insert("invites", code=code, server_id=server_id, by_id=me["id"], created_at=t, max_uses=body.max_uses,
              expires_at=t + body.minutes * 60_000 if body.minutes else None)
    audit(server_id, me["id"], "Süreli davet oluşturdu", code)
    return _invite(db.one("SELECT * FROM invites WHERE code=?", code))


@api.delete("/servers/{server_id}/invites/{code}")
async def revoke_invite(server_id: Id, code: str, me: Me):
    need_member(server_id, me["id"])
    i = db.one("SELECT * FROM invites WHERE code=? AND server_id=?", code, server_id) or fail(404, "Davet bulunamadı.")
    if i["by_id"] != me["id"]:
        need(server_id, me["id"], MANAGE_SERVER)
    db.run("DELETE FROM invites WHERE code=?", code)
    audit(server_id, me["id"], "Süreli daveti kaldırdı", code)
    return {"ok": True}


def _fold(value: str) -> str:
    return value.replace("İ", "i").replace("ı", "i").lower()


@api.get("/discover")
async def discover(me: Me, q: str = ""):
    # shortcut: arama bellekte (SQLite Türkçe büyük/küçük harf bilmez), on binlerce açık sunucuda FTS'e taşıyın
    q = _fold(q.strip()[:50])
    found = sorted((s for s in db.rows("""SELECT s.*, u.name owner FROM servers s LEFT JOIN users u ON u.id=s.owner_id WHERE public=1
                                   ORDER BY (SELECT count(*) FROM members WHERE server_id=s.id) DESC, s.id""")
             if any(q in _fold(s[k] or "") for k in ("name", "description", "owner"))), key=lambda s: s["id"] in hub.demo)[:60]  # gerçek sunucular önce
    online = online_counts([s["id"] for s in found])
    mine = {r[0] for r in db.rows("SELECT server_id FROM members WHERE user_id=?", me["id"])}
    return [_preview(s, online[s["id"]]) | {"joined": s["id"] in mine, "owner": s["owner"],
            "channels": db.val("SELECT count(*) FROM channels WHERE server_id=? AND view_roles='[]'", s["id"])} for s in found]


@api.post("/servers/{server_id}/join")
async def join_public(server_id: Id, me: Me):
    s = get_server(server_id)
    if not s["public"] and not member(server_id, me["id"]):
        fail(404, "Sunucu bulunamadı.")
    return join(s, me)


# ── Üyeler ────────────────────────────────────────────────────────────────
@api.get("/servers/{server_id}/members")
async def members(server_id: Id, me: Me):
    need_member(server_id, me["id"])
    roles, t = {}, now()
    for r in db.rows("SELECT user_id, role_id FROM member_roles WHERE server_id=?", server_id):
        roles.setdefault(r["user_id"], []).append(r["role_id"])
    # JSONResponse: çerçevenin alan alan dönüştürmesi 1000 üyede sorgunun üç katı sürer ve o sırada sunucu kimseye yanıt veremez
    return JSONResponse([{"user": views.user(r), "nick": r["nick"], "joined_at": r["joined_at"], "xp": r["xp"],
             "timeout_until": r["timeout_until"] if r["timeout_until"] > t else 0, "roles": roles.get(r["id"], [])}
            for r in db.rows("""SELECT u.*, m.nick, m.joined_at, m.xp, m.timeout_until FROM members m JOIN users u ON u.id=m.user_id
                                WHERE m.server_id=? ORDER BY u.name COLLATE NOCASE""", server_id)])


class MemberPatch(BaseModel):
    nick: str = ""
    roles: list[int] = Field([], max_length=50)
    timeout_minutes: int = Field(0, ge=0, le=28 * 1440)


@api.patch("/servers/{server_id}/members/{uid}")
async def edit_member(server_id: Id, uid: Id, body: MemberPatch, me: Me):
    need_member(server_id, me["id"])
    if not member(server_id, uid):
        fail(404, "Üye bulunamadı.")
    sent, own, name = body.model_fields_set, uid == me["id"], user_name(uid)
    nick, until, add, drop = "", 0, set(), set()
    if "nick" in sent:
        nick = text(body.nick, 32, "Takma ad", False)
        if not own:
            need(server_id, me["id"], MANAGE_SERVER)
            outrank(server_id, me["id"], uid)
    if "timeout_minutes" in sent:
        need(server_id, me["id"], TIMEOUT)
        outrank(server_id, me["id"], uid)
        if body.timeout_minutes and perms(server_id, uid) & ADMIN:
            fail(422, "Yönetici yetkisi olan bir üye susturulamaz.")
        until = now() + body.timeout_minutes * 60_000 if body.timeout_minutes else 0
    if "roles" in sent:
        mine = need(server_id, me["id"], MANAGE_ROLES)
        if not own:
            outrank(server_id, me["id"], uid)
        roles = {r["id"]: r for r in db.rows("SELECT * FROM roles WHERE server_id=? AND is_default=0", server_id)}
        old = {r[0] for r in db.rows("SELECT role_id FROM member_roles WHERE server_id=? AND user_id=?", server_id, uid)}
        add, drop, top = set(body.roles) - old, old - set(body.roles), rank(server_id, me["id"])
        if not add <= roles.keys():
            fail(422, "Bu rol atanamaz.")
        if any(roles[r]["position"] >= top for r in add | drop) or any(roles[r]["perms"] & ~mine for r in add):
            fail(403, "Kendi rolüne eşit ya da daha yetkili bir rolü yönetemezsin.")
    with db.tx():
        if "nick" in sent:
            db.run("UPDATE members SET nick=? WHERE server_id=? AND user_id=?", nick, server_id, uid)
            if not own:
                audit(server_id, me["id"], "Takma adı değiştirdi", f"{name}: {nick or 'kaldırıldı'}")
        if "timeout_minutes" in sent:
            db.run("UPDATE members SET timeout_until=? WHERE server_id=? AND user_id=?", until, server_id, uid)
            audit(server_id, me["id"], "Üyeyi susturdu" if until else "Susturmayı kaldırdı", f"{name}, {body.timeout_minutes} dakika" if until else name)
        for r in add:
            db.insert("member_roles", server_id=server_id, user_id=uid, role_id=r)
        for r in drop:
            db.run("DELETE FROM member_roles WHERE server_id=? AND user_id=? AND role_id=?", server_id, uid, r)
        if add or drop:
            changes = [f"+{roles[r]['name']}" for r in add] + [f"-{roles[r]['name']}" for r in drop]
            audit(server_id, me["id"], "Üyenin rollerini değiştirdi", f"{name}: {', '.join(changes)}")
    if until:
        voice.drop_user(uid, server_id)
    push_member(server_id, uid)
    if add or drop or "timeout_minutes" in sent:
        refresh(server_id, [uid])
    return views.member(member(server_id, uid))


@api.delete("/servers/{server_id}/members/{uid}")
async def kick(server_id: Id, uid: Id, me: Me, reason: str = ""):
    need(server_id, me["id"], KICK)
    outrank(server_id, me["id"], uid)
    reason = text(reason, 300, "Sebep", False)
    audit(server_id, me["id"], "Üyeyi attı", user_name(uid) + (f": {reason}" if reason else ""))
    remove_member(server_id, uid, "kicked")
    return {"ok": True}


@api.get("/servers/{server_id}/bans")
async def bans(server_id: Id, me: Me):
    need(server_id, me["id"], BAN)
    return [{"user": views.user(b["user_id"]), "reason": b["reason"], "by": views.user(b["by_id"]), "created_at": b["created_at"]}
            for b in db.rows("SELECT * FROM bans WHERE server_id=? ORDER BY created_at DESC", server_id)]


class Reason(BaseModel):
    reason: str = ""


@api.put("/servers/{server_id}/bans/{uid}")
async def ban(server_id: Id, uid: Id, me: Me, body: Reason = Reason()):
    need(server_id, me["id"], BAN)
    reason, name, joined = text(body.reason, 300, "Sebep", False), user_name(uid), member(server_id, uid)
    if joined:
        outrank(server_id, me["id"], uid)
    db.run("INSERT OR REPLACE INTO bans(server_id,user_id,reason,by_id,created_at) VALUES(?,?,?,?,?)", server_id, uid, reason, me["id"], now())
    audit(server_id, me["id"], "Üyeyi yasakladı", name + (f": {reason}" if reason else ""))
    if joined:
        remove_member(server_id, uid, "banned")
    return {"ok": True}


@api.delete("/servers/{server_id}/bans/{uid}")
async def unban(server_id: Id, uid: Id, me: Me):
    need(server_id, me["id"], BAN)
    if not db.run("DELETE FROM bans WHERE server_id=? AND user_id=?", server_id, uid).rowcount:
        fail(404, "Bu kişi yasaklı değil.")
    audit(server_id, me["id"], "Yasağı kaldırdı", user_name(uid))
    return {"ok": True}


# ── Kanallar ──────────────────────────────────────────────────────────────
class ChannelCreate(BaseModel):
    name: str
    kind: Literal["text", "voice"]
    category: str = ""
    topic: str = ""


@api.post("/servers/{server_id}/channels")
async def create_channel(server_id: Id, body: ChannelCreate, me: Me):
    need(server_id, me["id"], MANAGE_CHANNELS)
    limit(f"channel:{me['id']}", 30, 60)
    n, last = db.one("SELECT count(*), max(position) FROM channels WHERE server_id=?", server_id)
    if n >= 200:
        fail(409, "Bir sunucuda en fazla 200 kanal olabilir.")
    cid, name = new_id(), text(body.name, 40, "Kanal adı")
    db.insert("channels", id=cid, server_id=server_id, kind=body.kind, name=name, category=text(body.category, 40, "Kategori", False),
              topic=text(body.topic, 300, "Konu", False), position=(last or 0) + 1)
    audit(server_id, me["id"], "Kanal oluşturdu", name)
    ch = db.one("SELECT * FROM channels WHERE id=?", cid)
    for uid in hub.channel_users(ch):
        hub.push([uid], "channel_create", views.channel(ch, uid))
    return views.channel(ch, me["id"])


class ChannelPatch(BaseModel):
    name: str = ""
    icon: str | None = None  # yalnızca hazır kanal simgeleri (core.READY)
    topic: str = ""
    category: str = ""
    slowmode: int = Field(0, ge=0, le=21600)
    bitrate: int = Field(96, ge=32, le=256)
    view_roles: list[int] = Field([], max_length=50)
    send_roles: list[int] = Field([], max_length=50)
    expire: int = Field(0, ge=0, le=1440)  # dakika; ses kanalının sohbeti kendini siler


@api.patch("/channels/{channel_id}")
async def edit_channel(channel_id: Id, body: ChannelPatch, me: Me):
    ch, p = open_channel(channel_id, me["id"], MANAGE_CHANNELS)
    sid, new = ch["server_id"], body.model_dump(exclude_unset=True)
    for key, size, label in (("name", 40, "Kanal adı"), ("topic", 300, "Konu"), ("category", 40, "Kategori")):
        if key in new:
            new[key] = text(new[key], size, label, key == "name")
    if new.get("icon") and new["icon"] not in READY["kanal"]:
        fail(422, "Bu simge kullanılamaz.")
    roles = {r["id"]: r["is_default"] for r in db.rows("SELECT id, is_default FROM roles WHERE server_id=?", sid)}
    for key in ("view_roles", "send_roles"):
        if key in new:
            ids = set(new[key])
            if not ids <= roles.keys() | set(json.loads(ch[key])):
                fail(422, "Bu rol bu sunucuda yok.")
            new[key] = json.dumps([] if any(roles.get(r) for r in ids) else sorted(ids))  # "herkes" seçiliyse kısıt yok
    if new.get("view_roles", "[]") != "[]" and not p & ADMIN and not db.one(
            "SELECT 1 FROM member_roles WHERE server_id=? AND user_id=? AND role_id IN (SELECT value FROM json_each(?))", sid, me["id"], new["view_roles"]):
        fail(422, "Kanalı kendine kapatamazsın. Rollerinden en az birini ekle.")
    expire = new.pop("expire", None)
    if expire and ch["kind"] != "voice":
        fail(422, "Kendini silen sohbet yalnızca ses kanallarında açılabilir.")
    new = {k: v for k, v in new.items() if v != ch[k]}
    if expire is not None and expire != messages.expire_minutes(channel_id):
        new["expire"] = expire
    if new:
        before = set(hub.channel_users(ch))
        db.update("channels", channel_id, **{k: v for k, v in new.items() if k != "expire"})
        if "expire" in new:
            messages.set_expire(channel_id, new["expire"])
        labels = {"name": "ad", "icon": "simge", "topic": "konu", "category": "kategori", "slowmode": "yavaş mod", "bitrate": "ses kalitesi",
                  "view_roles": "görüntüleme izni", "send_roles": "yazma izni", "expire": "mesajların silinme süresi"}
        audit(sid, me["id"], "Kanalı düzenledi", f"{new.get('name', ch['name'])}: {', '.join(labels[k] for k in new)}")
        ch = db.one("SELECT * FROM channels WHERE id=?", channel_id)
        after = set(hub.channel_users(ch))
        hub.push(before & after, "channel_update", views.channel(ch))
        refresh(sid, before ^ after)
        eklentiler.push_locked(sid)
        for v in voice.states(channel_id):
            nerede.sync(v["user"]["id"])
    return views.channel(ch, me["id"])


@api.delete("/channels/{channel_id}")
async def delete_channel(channel_id: Id, me: Me):
    ch, _ = open_channel(channel_id, me["id"], MANAGE_CHANNELS)
    sid, users = ch["server_id"], hub.channel_users(ch)
    for v in voice.states(channel_id):
        voice.drop_user(v["user"]["id"], sid)
    welcome = db.val("SELECT welcome_channel FROM servers WHERE id=?", sid) == channel_id
    with db.tx():
        db.run("DELETE FROM channels WHERE id=?", channel_id)
        if welcome:
            db.update("servers", sid, welcome_channel=None)
        audit(sid, me["id"], "Kanalı sildi", ch["name"])
    hub.push(users, "channel_delete", {"id": channel_id, "server_id": sid})
    eklentiler.push_locked(sid)
    if welcome:
        hub.push(hub.server_users(sid), "server_update", {"id": sid, "welcome_channel": None})
    return {"ok": True}


class Slot(BaseModel):
    id: int
    category: str = ""


class ChannelOrder(BaseModel):
    items: list[Slot] = Field(max_length=200)


@api.put("/servers/{server_id}/channels/order")
async def order_channels(server_id: Id, body: ChannelOrder, me: Me):
    need(server_id, me["id"], MANAGE_CHANNELS)
    chans = db.rows("SELECT * FROM channels WHERE server_id=? ORDER BY position, id", server_id)
    slots = {i.id: text(i.category, 40, "Kategori", False) for i in body.items}
    if len(slots) != len(body.items) or not slots.keys() <= {c["id"] for c in chans if can_view(c, me["id"])}:
        fail(422, "Kanal listesi değişmiş. Tekrar dene.")
    # Gönderilmeyen (örneğin göremediği) kanallar yerinde kalır, diğerleri kalan yerlere sırayla dizilir
    moved, by_id = iter(slots), {c["id"]: c for c in chans}
    order = [by_id[next(moved)] if c["id"] in slots else c for c in chans]
    items = [{"id": c["id"], "category": slots.get(c["id"], c["category"]), "position": i} for i, c in enumerate(order)]
    with db.tx():
        for i in items:
            db.update("channels", i["id"], category=i["category"], position=i["position"])
        audit(server_id, me["id"], "Kanal sırasını değiştirdi")
    hidden = [c for c in chans if c["view_roles"] != "[]"]
    for uid in hub.server_users(server_id):
        secret = {c["id"] for c in hidden if not can_view(c, uid)}
        hub.push([uid], "channels_order", {"server_id": server_id, "items": [i for i in items if i["id"] not in secret]})
    eklentiler.push_locked(server_id)
    return {"ok": True}


# ── Roller ────────────────────────────────────────────────────────────────
class RoleCreate(BaseModel):
    name: str
    color: str = ""
    perms: int = Field(0, ge=0, le=ALL_PERMS)
    hoist: bool = False


class RolePatch(RoleCreate):
    name: str = ""


def _role(role_id: int, uid: int):
    """Yönetilebilir (kendi rütbesinin altındaki) rol ve yapanın yetkileri."""
    r = db.one("SELECT * FROM roles WHERE id=?", role_id) or fail(404, "Rol bulunamadı.")
    p = need(r["server_id"], uid, MANAGE_ROLES)
    if r["position"] >= rank(r["server_id"], uid):
        fail(403, "Kendi rolüne eşit ya da daha yüksek bir rolü yönetemezsin.")
    return r, p


def _holders(r) -> list[int]:
    if r["is_default"]:
        return hub.server_users(r["server_id"])
    return [m[0] for m in db.rows("SELECT user_id FROM member_roles WHERE server_id=? AND role_id=?", r["server_id"], r["id"])]


@api.post("/servers/{server_id}/roles")
async def create_role(server_id: Id, body: RoleCreate, me: Me):
    p = need(server_id, me["id"], MANAGE_ROLES)
    if body.perms & ~p or not rank(server_id, me["id"]):
        fail(403, "Sende olmayan bir yetkiyi veremezsin.")
    if db.val("SELECT count(*) FROM roles WHERE server_id=?", server_id) >= 50:
        fail(409, "Bir sunucuda en fazla 50 rol olabilir.")
    rid, name = new_id(), text(body.name, 32, "Rol adı")
    hue = color(body.color) if body.color else ""
    with db.tx():
        db.run("UPDATE roles SET position=position+1 WHERE server_id=? AND is_default=0", server_id)  # yeni rol en alta gelir
        db.insert("roles", id=rid, server_id=server_id, name=name, color=hue, position=1, perms=body.perms, hoist=int(body.hoist))
        audit(server_id, me["id"], "Rol oluşturdu", name)
    push_roles(server_id)
    return views.role(db.one("SELECT * FROM roles WHERE id=?", rid))


@api.patch("/roles/{role_id}")
async def edit_role(role_id: Id, body: RolePatch, me: Me):
    r, p = _role(role_id, me["id"])
    new = body.model_dump(exclude_unset=True)
    if "name" in new:
        new["name"] = text(new["name"], 32, "Rol adı")
    if new.get("color"):
        color(new["color"])
    new = {k: v for k, v in new.items() if v != r[k]}
    if (new.get("perms", r["perms"]) ^ r["perms"]) & ~p:
        fail(403, "Sende olmayan bir yetkiyi değiştiremezsin.")
    if new:
        db.update("roles", role_id, **new)
        labels = {"name": "ad", "color": "renk", "perms": "yetkiler", "hoist": "ayrı gösterim"}
        audit(r["server_id"], me["id"], "Rolü düzenledi", f"{new.get('name', r['name'])}: {', '.join(labels[k] for k in new)}")
        push_roles(r["server_id"], _holders(r) if "perms" in new else ())
    return views.role(db.one("SELECT * FROM roles WHERE id=?", role_id))


@api.delete("/roles/{role_id}")
async def delete_role(role_id: Id, me: Me):
    r, _ = _role(role_id, me["id"])
    if r["is_default"]:
        fail(422, "Varsayılan rol silinemez.")
    sid, holders, touched = r["server_id"], _holders(r), []
    with db.tx():
        for ch in db.rows("SELECT * FROM channels WHERE server_id=?", sid):
            new = {}
            for key in ("view_roles", "send_roles"):
                left = [x for x in json.loads(ch[key]) if x != role_id]
                # Son rol silinirse liste boşalıp kanal herkese açılmasın: eski kimlik kalır, yalnızca yöneticiler görür
                if left and json.dumps(left) != ch[key]:
                    new[key] = json.dumps(left)
            if new:
                db.update("channels", ch["id"], **new)
                touched.append(ch["id"])
        db.run("DELETE FROM roles WHERE id=?", role_id)
        audit(sid, me["id"], "Rolü sildi", r["name"])
    push_roles(sid, holders)
    for cid in touched:
        ch = db.one("SELECT * FROM channels WHERE id=?", cid)
        hub.push(hub.channel_users(ch), "channel_update", views.channel(ch))
    return {"ok": True}


@api.put("/servers/{server_id}/roles/order")
async def order_roles(server_id: Id, body: Ids, me: Me):
    need(server_id, me["id"], MANAGE_ROLES)
    roles = db.rows("SELECT * FROM roles WHERE server_id=? AND is_default=0 ORDER BY position DESC, id", server_id)
    if sorted(body.ids) != sorted(r["id"] for r in roles):
        fail(422, "Rol listesi değişmiş. Tekrar dene.")
    top = rank(server_id, me["id"])
    fixed = [r["id"] for r in roles if r["position"] >= top]
    if body.ids[:len(fixed)] != fixed:
        fail(403, "Kendi rolüne eşit ya da daha yüksek rollerin yerini değiştiremezsin.")
    with db.tx():
        for i, rid in enumerate(body.ids):
            db.update("roles", rid, position=len(body.ids) - i)
        audit(server_id, me["id"], "Rol sırasını değiştirdi")
    push_roles(server_id)
    return {"ok": True}


# ── Emojiler ──────────────────────────────────────────────────────────────
class EmojiCreate(BaseModel):
    name: str
    url: str


def _push_emojis(server_id: int):
    hub.push(hub.server_users(server_id), "emojis", {"server_id": server_id, "emojis": [
        views.emoji(e) for e in db.rows("SELECT * FROM emojis WHERE server_id=? ORDER BY name", server_id)]})


@api.post("/servers/{server_id}/emojis")
async def add_emoji(server_id: Id, body: EmojiCreate, me: Me):
    need(server_id, me["id"], MANAGE_SERVER)
    if not re.fullmatch(r"[a-z0-9_]{2,24}", body.name):
        fail(422, "Emoji adı 2-24 karakter olmalı; küçük harf (a-z), rakam ve alt çizgi kullanabilirsin.")
    url = asset(body.url, me["id"]) or fail(422, "Bir görsel seç.")
    if db.val("SELECT count(*) FROM emojis WHERE server_id=?", server_id) >= 50:
        fail(409, "Bir sunucuda en fazla 50 emoji olabilir.")
    if db.one("SELECT 1 FROM emojis WHERE server_id=? AND name=?", server_id, body.name):
        fail(409, "Bu adda bir emoji zaten var.")
    eid = new_id()
    db.insert("emojis", id=eid, server_id=server_id, name=body.name, url=url)
    audit(server_id, me["id"], "Emoji ekledi", body.name)
    _push_emojis(server_id)
    return {"id": eid, "name": body.name, "url": url}


@api.delete("/emojis/{emoji_id}")
async def delete_emoji(emoji_id: Id, me: Me):
    e = db.one("SELECT * FROM emojis WHERE id=?", emoji_id) or fail(404, "Emoji bulunamadı.")
    need(e["server_id"], me["id"], MANAGE_SERVER)
    db.run("DELETE FROM emojis WHERE id=?", emoji_id)
    audit(e["server_id"], me["id"], "Emojiyi sildi", e["name"])
    _push_emojis(e["server_id"])
    return {"ok": True}


# ── Denetim kaydı ve istatistik ───────────────────────────────────────────
ACTIONS = {"message_delete": "Bir üyenin mesajını sildi", "voice_mute": "Üyeyi seste susturdu", "voice_unmute": "Üyenin sesini açtı",
           "voice_kick": "Üyeyi sesten çıkardı", "voice_move": "Üyeyi başka ses kanalına taşıdı"}  # diğer modüllerin kısa adları


@api.get("/servers/{server_id}/audit")
async def audit_log(server_id: Id, me: Me, before: Num = (1 << 53) - 1):
    need(server_id, me["id"], MANAGE_SERVER)
    entries = db.rows("SELECT * FROM audit WHERE server_id=? AND id<? ORDER BY id DESC LIMIT 50", server_id, before)
    actors = {uid: views.user(uid) for uid in {a["actor_id"] for a in entries}}
    return [{"id": a["id"], "actor": actors[a["actor_id"]], "action": ACTIONS.get(a["action"], a["action"]), "detail": a["detail"], "created_at": id_time(a["id"])}
            for a in entries]


DAY, EPOCH_DAY = 86400_000, date(1970, 1, 1).toordinal()
TR = 3 * 3600_000  # günler Türkiye saatine göre bölünür (UTC+3, yaz saati yok)


@api.get("/servers/{server_id}/stats")
async def stats(server_id: Id, me: Me):
    """Mesaj sayıları yalnızca isteyenin görebildiği kanalları kapsar."""
    # shortcut: her istekte sayar (100 bin mesajda ~90 ms), milyonlarca mesajda günlük özet tablosu tutun
    need_member(server_id, me["id"])
    limit(f"stats:{me['id']}", 20, 60)
    names = {c["id"]: c["name"] for c in db.rows("SELECT * FROM channels WHERE server_id=?", server_id) if can_view(c, me["id"])}
    ids, chans, people = json.dumps(list(names)), {}, {}
    for r in db.rows("""SELECT channel_id, author_id, count(*) n FROM messages
                        WHERE channel_id IN (SELECT value FROM json_each(?)) AND kind<>'system' GROUP BY 1, 2""", ids):
        chans[r["channel_id"]] = chans.get(r["channel_id"], 0) + r["n"]
        if r["author_id"]:  # eski sürümden aktarılan mesajların sahibi olmayabilir
            people[r["author_id"]] = people.get(r["author_id"], 0) + r["n"]
    today, heads = (now() + TR) // DAY, views.head_count(server_id)
    days = {id_: n for id_, n in db.rows("""SELECT ((id>>10) + ?) / ? d, count(*) FROM messages
        WHERE channel_id IN (SELECT value FROM json_each(?)) AND id>=? AND kind<>'system' GROUP BY d""",
                                         id_time(0) + TR, DAY, ids, id_at((today - 6) * DAY - TR))}

    def best(counts):
        return sorted(counts.items(), key=lambda kv: -kv[1])[:5]
    return {"owner": views.user(db.val("SELECT owner_id FROM servers WHERE id=?", server_id)), "created_at": id_time(server_id), "channels": len(names),
            "roles": db.val("SELECT count(*) FROM roles WHERE server_id=? AND is_default=0", server_id),
            "members": heads.pop("member_count"), **heads, "online": online_counts([server_id])[server_id],
            "messages": sum(chans.values()),
            "messages_7d": [{"day": str(date.fromordinal(EPOCH_DAY + d)), "count": days.get(d, 0)} for d in range(today - 6, today + 1)],
            "top_channels": [{"id": c, "name": names[c], "count": n} for c, n in best(chans)],
            "top_members": [{"user": views.user(u), "count": n} for u, n in best(people)]}
