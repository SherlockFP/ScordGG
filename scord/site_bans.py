"""SCORD genelinde hesap, tek IP ve Windows cihazı için ayrı yasaklar."""
import asyncio
import hashlib
import hmac
import ipaddress
import re
from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel

from . import db, hub
from .core import Me, fail, id_time, is_site_admin, limit, new_id, now, text

api = APIRouter(prefix="/api/admin")
LABEL = {"account": "Hesap", "ip": "IP", "device": "Windows cihazı"}


def marks(request):
    from .auth import IP_HEADER
    addr = request.client.host if request.client else ""
    if IP_HEADER:
        addr = request.headers.get(IP_HEADER, "").rsplit(",", 1)[-1].strip()
    try:
        addr = ipaddress.ip_address(addr)
        addr = str(getattr(addr, "ipv4_mapped", None) or addr)
    except ValueError:
        addr = ""
    device = request.cookies.get("scord_device", "")
    if not re.fullmatch("[0-9a-f]{64}", device):
        device = ""
    key = db.val("SELECT value FROM ban_key WHERE slot=1")
    return tuple(hmac.new(key, (k + ":" + v).encode(), hashlib.sha256).hexdigest() if v else ""
                 for k, v in (("ip", addr), ("device", device)))


def denied(uid, ip, device):
    ban = db.val("""SELECT 1 FROM site_bans WHERE (kind='account' AND value=?)
                  OR (kind='ip' AND value=?) OR (kind='device' AND value=?) LIMIT 1""", str(uid), ip, device)
    return bool(ban and not (uid and is_site_admin(uid)))


def check(request, uid=None):
    keys = marks(request)
    if denied(uid, *keys):
        fail(403, "SCORD erişimi kısıtlandı. Site yönetimine başvur.")
    return keys


def remember(token, keys):
    db.run("INSERT OR REPLACE INTO login_marks(token,ip,device) VALUES(?,?,?)", token, *keys)


def gate(me):
    if not is_site_admin(me["id"]):
        fail(404, "Bulunamadı.")
    limit(f"siteban:{me['id']}", 60, 60)


def target(uid):
    u = db.one("SELECT id, username, name FROM users WHERE id=?", uid)
    if not u or db.val("SELECT 1 FROM bots WHERE user_id=?", uid):
        fail(404, "Hesap bulunamadı.")
    if is_site_admin(uid):
        fail(403, "Site yöneticisi yasaklanamaz.")
    return u


def latest(uid):
    return db.one("""SELECT m.ip,m.device FROM sessions s JOIN login_marks m USING(token)
                   WHERE s.user_id=? AND s.expires_at>? ORDER BY s.created_at DESC LIMIT 1""", uid, now())


@api.get("/ban-target")
async def lookup(me: Me, username: str):
    gate(me)
    uid = db.val("SELECT id FROM users WHERE username=?", username.strip().lstrip("@").lower())
    u = target(uid)
    mark = latest(uid)
    return dict(u) | {"ip": bool(mark and mark["ip"]), "device": bool(mark and mark["device"])}


@api.get("/bans")
async def active(me: Me, before: int = (1 << 53) - 1):
    gate(me)
    return [dict(r) | {"created_at": id_time(r["id"])} for r in db.rows(
        "SELECT id,username,target,kind,reason FROM site_bans WHERE id<? ORDER BY id DESC LIMIT 50", before)]


class Ban(BaseModel):
    user_id: int
    kinds: list[Literal["account", "ip", "device"]]
    reason: str


def audit(me, username, uid, kind, event, reason):
    db.insert("site_log", id=new_id(), actor_id=me["id"], server="SCORD",
              action=f"{LABEL[kind]} yasağı {event}", detail=f"@{username} ({uid}) · {reason}")


@api.post("/bans")
async def ban(body: Ban, me: Me):
    gate(me)
    uid = body.user_id
    if not 0 < uid < 1 << 53 or not body.kinds:
        fail(422, "Bir hesap ve en az bir yasak türü seç.")
    u, mark = target(uid), latest(uid)
    reason = text(body.reason, 250, "Gerekçe")
    affected = set()
    with db.tx():
        for kind in sorted(set(body.kinds)):
            value = str(uid) if kind == "account" else mark and mark[kind]
            if not value:
                fail(409, "Son giriş için bu bilgi yok. Hesabı yeniden sorgula.")
            if db.val("SELECT 1 FROM site_bans WHERE kind=? AND value=?", kind, value):
                fail(409, f"{LABEL[kind]} yasağı zaten var. İşlem uygulanmadı.")
            db.insert("site_bans", id=new_id(), target=uid, username=u["username"], kind=kind,
                      value=value, actor=me["id"], reason=reason)
            audit(me, u["username"], uid, kind, "eklendi", reason)
            if kind == "account":
                affected.update((uid, s[0]) for s in db.rows("SELECT token FROM sessions WHERE user_id=?", uid))
            else:
                affected.update((r[0], r[1]) for r in db.rows(
                    f"SELECT user_id,token FROM sessions JOIN login_marks USING(token) WHERE {kind}=?", value)
                    if not is_site_admin(r[0]))
        for _, token in affected:
            db.run("DELETE FROM sessions WHERE token=?", token)
    closing = [c for who in {u for u, _ in affected} for c in list(hub.conns.get(who, ()))
               if (who, c.session) in affected]
    await asyncio.gather(*(c.close(4001) for c in closing))
    return {"ok": True, "sessions": len(affected)}


@api.delete("/bans/{ban_id}")
async def unban(ban_id: int, me: Me):
    gate(me)
    with db.tx():
        b = db.one("DELETE FROM site_bans WHERE id=? RETURNING *", ban_id) if 0 < ban_id < 1 << 53 else None
        if not b:
            fail(404, "Yasak bulunamadı.")
        audit(me, b["username"], b["target"], b["kind"], "kaldırıldı", b["reason"])
    return {"ok": True}
