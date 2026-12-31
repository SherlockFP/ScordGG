"""Mesaj raporları ve üye uyarıları."""
from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel

from . import db, hub, messages, servers, social, views
from .core import ADMIN, MANAGE_MESSAGES, TIMEOUT, Me, audit, can_view, fail, id_time, limit, need, new_id, now, outrank, perms, text
from .social import Id

api = APIRouter(prefix="/api")
REASONS = Literal["spam", "harassment", "safety", "other"]


# ── Raporlar ──────────────────────────────────────────────────────────────
def _handles(r, uid: int) -> bool:
    """Göremediği kanalın raporunu yetkili de görmez; kanalı silinmiş rapor yöneticilere kalır."""
    ch = db.one("SELECT * FROM channels WHERE id=?", r["channel_id"])
    return can_view(ch, uid) if ch else bool(perms(r["server_id"], uid) & ADMIN)


def waiting(server_id: int, uid: int) -> int:
    """Kişinin ele alabileceği açık rapor sayısı."""
    return sum(_handles(r, uid) for r in db.rows("SELECT server_id, channel_id FROM reports WHERE server_id=? AND status='open'", server_id))


def _staff(ch) -> set[int]:
    ids = {r[0] for r in db.rows("""
        SELECT owner_id FROM servers WHERE id=?1 UNION SELECT m.user_id FROM member_roles m JOIN roles r ON r.id=m.role_id
        WHERE m.server_id=?1 AND r.perms & ?2""", ch["server_id"], MANAGE_MESSAGES | ADMIN)}
    return {u for u in ids if can_view(ch, u)}


def _push_waiting(server_id: int):
    for uid in hub.server_users(server_id):
        if perms(server_id, uid) & MANAGE_MESSAGES:
            hub.push([uid], "server_update", {"id": server_id, "reports": waiting(server_id, uid)})


def _report(r) -> dict:
    m = db.one("SELECT * FROM messages WHERE id=?", r["message_id"])
    return {"id": r["id"], "reason": r["reason"], "note": r["note"], "status": r["status"], "created_at": id_time(r["id"]), "done_at": r["done_at"],
            "reporter": views.user(r["reporter_id"]), "author": views.user(r["author_id"]), "by": views.user(r["by_id"]) if r["by_id"] else None,
            "channel_id": r["channel_id"], "channel": db.val("SELECT name FROM channels WHERE id=?", r["channel_id"]) or "", "content": r["content"],
            "message": views.message(m) if m else None}


class NewReport(BaseModel):
    reason: REASONS
    note: str = ""


@api.post("/messages/{message_id}/report")
async def report(message_id: Id, body: NewReport, me: Me):
    m, ch, _ = messages.find(message_id, me["id"])
    if not ch["server_id"]:
        fail(422, "Özel sohbetlerde rapor yerine kişiyi engelleyebilirsin.")
    if m["kind"] == "system" or m["author_id"] == me["id"]:
        fail(422, "Bu mesaj raporlanamaz.")
    note = text(body.note, 500, "Açıklama", False)
    if db.one("SELECT 1 FROM reports WHERE message_id=? AND reporter_id=?", m["id"], me["id"]):
        fail(409, "Bu mesajı zaten raporladın.")
    limit(f"report:{me['id']}", 5, 600)
    db.insert("reports", id=new_id(), server_id=ch["server_id"], channel_id=ch["id"], message_id=m["id"], author_id=m["author_id"],
              reporter_id=me["id"], reason=body.reason, note=note, content=m["content"])
    for uid in _staff(ch) - {me["id"], m["author_id"]}:
        social.notify(uid, "report", None, {"server_id": ch["server_id"], "reason": body.reason, "channel": ch["name"], "text": m["content"][:200]})
    _push_waiting(ch["server_id"])
    return {"ok": True}


@api.get("/servers/{server_id}/reports")
async def reports(server_id: Id, me: Me, status: Literal["open", "resolved", "dismissed", "all"] = "open", before: int = (1 << 53) - 1):
    need(server_id, me["id"], MANAGE_MESSAGES)
    rs = db.rows("SELECT * FROM reports WHERE server_id=?1 AND id<?2 AND (?3='all' OR status=?3) ORDER BY id DESC LIMIT 51", server_id, before, status)
    return {"items": [_report(r) for r in rs[:50] if _handles(r, me["id"])], "next": rs[49]["id"] if len(rs) > 50 else None}


class Verdict(BaseModel):
    status: Literal["open", "resolved", "dismissed"]


@api.patch("/reports/{report_id}")
async def handle(report_id: Id, body: Verdict, me: Me):
    r = db.one("SELECT * FROM reports WHERE id=?", report_id) or fail(404, "Rapor bulunamadı.")
    need(r["server_id"], me["id"], MANAGE_MESSAGES)
    if not _handles(r, me["id"]):
        fail(404, "Rapor bulunamadı.")
    if body.status != r["status"]:
        done = body.status != "open"
        db.update("reports", r["id"], status=body.status, by_id=me["id"] if done else None, done_at=now() if done else None)
        audit(r["server_id"], me["id"], {"open": "Raporu yeniden açtı", "resolved": "Raporu çözdü", "dismissed": "Raporu geçersiz saydı"}[body.status],
              f"{views.user(r['author_id'])['name']}: {r['content'][:120]}")
        if done and r["reporter_id"] != me["id"] and db.one("SELECT 1 FROM members WHERE server_id=? AND user_id=?", r["server_id"], r["reporter_id"]):
            social.notify(r["reporter_id"], "report_done", None, {"server_id": r["server_id"], "resolved": body.status == "resolved"})
        _push_waiting(r["server_id"])
    return _report(db.one("SELECT * FROM reports WHERE id=?", r["id"]))


# ── Uyarılar ──────────────────────────────────────────────────────────────
class Warn(BaseModel):
    reason: str


@api.get("/servers/{server_id}/members/{uid}/warnings")
async def warnings(server_id: Id, uid: Id, me: Me):
    """Kendi uyarılarını herkes, başkalarınınkini susturma yetkisi olan görür."""
    servers.need_member(server_id, me["id"])
    if uid != me["id"]:
        need(server_id, me["id"], TIMEOUT)
    return [{"id": w["id"], "reason": w["reason"], "by": views.user(w["by_id"]), "created_at": id_time(w["id"])}
            for w in db.rows("SELECT * FROM warnings WHERE server_id=? AND user_id=? ORDER BY id DESC LIMIT 100", server_id, uid)]


@api.post("/servers/{server_id}/members/{uid}/warnings")
async def warn(server_id: Id, uid: Id, body: Warn, me: Me):
    need(server_id, me["id"], TIMEOUT)
    outrank(server_id, me["id"], uid)
    limit(f"warn:{me['id']}", 20, 60)
    reason, wid = text(body.reason, 300, "Sebep"), new_id()
    db.insert("warnings", id=wid, server_id=server_id, user_id=uid, by_id=me["id"], reason=reason)
    audit(server_id, me["id"], "Üyeyi uyardı", f"{servers.user_name(uid)}: {reason}")
    social.notify(uid, "warning", None, {"server_id": server_id, "text": reason})
    return {"id": wid, "reason": reason, "by": views.user(me["id"]), "created_at": id_time(wid)}


@api.delete("/warnings/{warning_id}")
async def forgive(warning_id: Id, me: Me):
    w = db.one("SELECT * FROM warnings WHERE id=?", warning_id) or fail(404, "Uyarı bulunamadı.")
    need(w["server_id"], me["id"], TIMEOUT)
    if w["user_id"] == me["id"]:
        fail(403, "Kendi uyarını kaldıramazsın.")
    db.run("DELETE FROM warnings WHERE id=?", w["id"])
    audit(w["server_id"], me["id"], "Uyarıyı kaldırdı", f"{servers.user_name(w['user_id'])}: {w['reason']}")
    return {"ok": True}
