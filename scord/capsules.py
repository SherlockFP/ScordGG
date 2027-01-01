"""Zaman kapsülü: içeriği, açılacağı ana dek `capsules` tablosunda durur ve hiçbir yanıtta yer almaz; sohbette yalnızca mühürlü kart görünür."""
import asyncio
import json
import logging

from fastapi import APIRouter
from pydantic import BaseModel, Field

from . import core, db, messages, storage
from .core import ATTACH, Me, fail, now, text
from .messages import Attachment

api = APIRouter(prefix="/api")
log = logging.getLogger("scord")
MAX = 50
SOONEST, LATEST = 60_000, 5 * 366 * 86400_000
db.SCHEMA += """
CREATE TABLE IF NOT EXISTS capsules(
  message_id INTEGER PRIMARY KEY REFERENCES messages ON DELETE CASCADE, content TEXT NOT NULL, attachments TEXT NOT NULL, open_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS capsules_open ON capsules(open_at);
"""


class NewCapsule(BaseModel):
    content: str = ""
    attachments: list[Attachment] = Field([], max_length=4)
    open_at: int


@api.post("/channels/{channel_id}/capsules")
async def seal(channel_id: int, body: NewCapsule, me: Me):
    content = text(body.content, 4000, "Kapsül", required=not body.attachments)
    if not now() + SOONEST // 2 < body.open_at < now() + LATEST:  # yarım dakika: yazıp mühürleyene dek geçen süre
        fail(422, "Kapsül en erken bir dakika, en geç beş yıl sonra açılabilir.")
    if messages.expire_minutes(channel_id):
        fail(422, "Bu kanalda yazılanlar kendiliğinden siliniyor, kapsül açılamadan kaybolur.")
    if db.val("SELECT count(*) FROM capsules c JOIN messages m ON m.id=c.message_id WHERE m.author_id=?", me["id"]) >= MAX:
        fail(409, f"Aynı anda en fazla {MAX} kapalı kapsülün olabilir.")
    ch, p = messages.gate(channel_id, me["id"], content)
    if body.attachments and not p & ATTACH:
        fail(403, "Bu kanalda dosya gönderme yetkin yok.")
    files = messages._attachments(body.attachments, me["id"], ("image/", "video/"))
    card = messages.create(ch, me["id"], "Zaman kapsülü", "capsule", {"open_at": body.open_at, "opened": False})
    db.insert("capsules", message_id=card["id"], content=content, attachments=json.dumps(files, ensure_ascii=False), open_at=body.open_at)
    return card


@api.delete("/capsules/{message_id}")
async def cancel(message_id: int, me: Me):
    """Yazan vazgeçti: kart da içerik de gider, kimse ne olduğunu görmez."""
    m, ch, _ = messages.find(message_id, me["id"])
    c = db.one("SELECT * FROM capsules WHERE message_id=?", m["id"])
    if m["author_id"] != me["id"] or not c:
        fail(404, "Kapalı kapsül bulunamadı.")
    messages.erase(ch, m, me["id"])
    storage.release(c["attachments"])
    return {"ok": True}


def due():
    for c in db.rows("SELECT c.*, m.channel_id, m.author_id FROM capsules c JOIN messages m ON m.id=c.message_id WHERE c.open_at<=? ORDER BY c.open_at LIMIT 50", now()):
        ch = db.one("SELECT * FROM channels WHERE id=?", c["channel_id"])
        with db.tx():
            db.update("messages", c["message_id"], content=c["content"], attachments=c["attachments"], meta=json.dumps({"open_at": c["open_at"], "opened": True}))
            db.run("DELETE FROM capsules WHERE message_id=?", c["message_id"])
        messages.publish_update(ch, c["message_id"])
        who = db.val("SELECT name FROM users WHERE id=?", c["author_id"]) or "silinmiş hesap"
        messages.system_message(ch, f"Bir zaman kapsülü açıldı. Mühürleyen: {who}", {"event": "capsule", "message_id": c["message_id"]})


async def ticker():
    while True:  # kapalıyken zamanı gelenler açılışta açılır
        try:
            due()
        except Exception:
            log.exception("Zaman kapsülleri açılamadı")
        await asyncio.sleep(3)
