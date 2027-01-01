"""Zamanlanmış mesajlar. Yetki, engel ve yavaş mod yazarken değil, gönderilirken denetlenir."""
import asyncio
import json
import logging

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from . import core, db, focus, hub, messages, saved, social, storage
from .core import ATTACH, SEND, Me, fail, limit, new_id, now, text
from .messages import Attachment
from .saved import when

api = APIRouter(prefix="/api")
log = logging.getLogger("scord")
MAX = 50
PATIENCE_MS = 10 * 60_000  # yavaş mod ya da hız sınırına takılan ileti bu süre boyunca yeniden denenir
SENDING = "Gönderiliyor"


def _one(r) -> dict:
    ch = db.one("SELECT * FROM channels WHERE id=?", r["channel_id"])
    seen = ch and core.can_view(ch, r["user_id"])
    return {"id": r["id"], "at": r["at"], "content": r["content"], "error": r["error"], "thread_id": r["thread_id"], "reply": bool(r["reply_to"]),
            "attachments": [a | dict(up) for a in json.loads(r["attachments"])
                            if (up := db.one("SELECT name, size, type FROM uploads WHERE id=?", a["url"].removeprefix("/uploads/")))],
            **(saved.place(ch, r["user_id"]) if seen else {"channel_id": r["channel_id"], "server_id": None, "peer": None, "where": "Erişemediğin bir sohbet"})}


def listing(uid: int) -> list[dict]:
    return [_one(r) for r in db.rows("SELECT * FROM scheduled WHERE user_id=? ORDER BY at, id", uid)]


def _push(uid: int):
    if uid in hub.conns:
        hub.push([uid], "scheduled", listing(uid))


def _mine(id_: int, me):
    return db.one("SELECT * FROM scheduled WHERE id=? AND user_id=?", id_, me["id"]) or fail(404, "Zamanlanmış mesaj bulunamadı.")


class NewScheduled(BaseModel):
    at: int
    content: str = ""
    reply_to: int | None = None
    thread_id: int | None = None
    attachments: list[Attachment] = Field([], max_length=10)


@api.post("/channels/{channel_id}/scheduled")
async def create(channel_id: int, body: NewScheduled, me: Me):
    content = text(body.content, 4000, "Mesaj", required=not body.attachments)
    ch, p = core.channel(channel_id, me["id"], SEND)
    limit(f"schedule:{me['id']}", 20, 60)
    if body.attachments and not p & ATTACH:
        fail(403, "Bu kanalda dosya gönderme yetkin yok.")
    messages._attachments(body.attachments, me["id"], ("",))
    at = when(body.at)
    if db.val("SELECT count(*) FROM scheduled WHERE user_id=?", me["id"]) >= MAX:
        fail(409, f"En fazla {MAX} mesaj zamanlayabilirsin.")
    sid = new_id()
    db.insert("scheduled", id=sid, user_id=me["id"], channel_id=ch["id"], thread_id=body.thread_id, reply_to=body.reply_to, content=content,
              attachments=json.dumps([a.model_dump(exclude_none=True) for a in body.attachments]), at=at)
    _push(me["id"])
    return _one(_mine(sid, me))


class Patch(BaseModel):
    content: str | None = None
    at: int | None = None


@api.patch("/scheduled/{id_}")
async def edit(id_: int, body: Patch, me: Me):
    r = _mine(id_, me)
    limit(f"schedule:{me['id']}", 20, 60)
    cols = {}
    if body.content is not None:
        cols["content"] = text(body.content, 4000, "Mesaj", required=r["attachments"] == "[]")
    if body.at is not None:
        cols |= {"at": when(body.at), "error": ""}  # gönderilemeyen ileti, yeni zaman verilince yeniden sıraya girer
    db.update("scheduled", r["id"], **cols)
    _push(me["id"])
    return _one(_mine(id_, me))


@api.delete("/scheduled/{id_}")
async def delete(id_: int, me: Me):
    r = _mine(id_, me)
    db.run("DELETE FROM scheduled WHERE id=?", r["id"])
    storage.release(r["attachments"])
    _push(me["id"])
    return {"ok": True}


def _deliver(r) -> dict:
    """Gönderir ve listeden düşürür. Önce işaretlenir: arada bir şey ters giderse satır durur ama ikinci kez kendiliğinden gönderilmez."""
    if db.val("SELECT 1 FROM site_bans WHERE kind='account' AND target=?", r["user_id"]):
        fail(403, "Hesap SCORD genelinde yasaklı.")
    ch, p = messages.gate(r["channel_id"], r["user_id"], r["content"])
    items = [Attachment(**a) for a in json.loads(r["attachments"])]
    if items and not p & ATTACH:
        fail(403, "Bu kanalda dosya gönderme yetkin yok.")
    files = messages._attachments(items, r["user_id"], ("",))
    db.update("scheduled", r["id"], error=SENDING)
    try:
        msg = messages.create(ch, r["user_id"], r["content"], attachments=files, reply_to=r["reply_to"], thread_id=r["thread_id"])
    except HTTPException:  # yanıtlanan mesaj ya da konu silinmiş: henüz bir şey yazılmadı
        db.update("scheduled", r["id"], error=r["error"])
        raise
    db.run("DELETE FROM scheduled WHERE id=?", r["id"])
    return msg


@api.post("/scheduled/{id_}/send")
async def send_now(id_: int, me: Me):
    msg = _deliver(_mine(id_, me))
    _push(me["id"])
    return msg


def _failed(r, reason: str):
    ch = db.one("SELECT * FROM channels WHERE id=?", r["channel_id"])
    seen = ch and core.can_view(ch, r["user_id"])
    where, reason = (saved.place(ch, r["user_id"])["where"], reason) if seen else ("", "Kanal silinmiş ya da artık erişemiyorsun.")
    db.update("scheduled", r["id"], error=reason)
    social.notify(r["user_id"], "schedule_failed", None, {"text": r["content"][:200] or "Dosya", "reason": reason, "where": where})
    _push(r["user_id"])


def due():
    sent = 0
    for r in db.rows("SELECT * FROM scheduled WHERE at<=? AND error='' ORDER BY at, id", now()):
        if sent == 100:  # kalanı sonraki tura: birikmiş iletiler sunucuyu uzun süre meşgul etmesin
            break
        try:
            _deliver(r)
        except HTTPException as e:
            if e.status_code == 429 and now() - r["at"] <= PATIENCE_MS:
                continue  # bekleyenler sınıra sayılmaz, yoksa başkalarının iletilerini tıkar
            _failed(r, e.detail)
        except Exception:
            log.exception("Zamanlanmış mesaj gönderilemedi")
            _failed(r, "Beklenmeyen bir hata oldu. Sohbette görünmüyorsa yeniden gönder.")
        else:
            _push(r["user_id"])
        sent += 1


async def ticker():
    """Zamanı gelen hatırlatıcılar ve iletiler; kapalıyken zamanı geçenler açılışta gider."""
    for r in db.rows("SELECT * FROM scheduled WHERE error=?", SENDING):
        _failed(r, "Sunucu gönderim sırasında kapandı. Sohbette görünmüyorsa yeniden gönder.")
    while True:
        for job in (saved.due, due, focus.due):
            try:
                job()
            except Exception:
                log.exception("Zamanlanmış işler tamamlanamadı")
        await asyncio.sleep(5)
