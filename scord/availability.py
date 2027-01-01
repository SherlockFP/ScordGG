"""Müsaitlik bulucu: bir sohbette gün ve saat aralığı önerilir, herkes boş saatlerini işaretler, en uygun an etkinliğe dönüşür.

Saatler mutlak zamandır (ms): farklı ülkedekiler aynı anı kendi saatiyle görür. cells: gün gün, saat saat "0101...".
"""
import json
import re

from fastapi import APIRouter
from pydantic import BaseModel, Field

from . import community, core, db, hub, messages, views
from .core import MANAGE_EVENTS, MANAGE_MESSAGES, Me, fail, limit, now, text
from .saved import YEAR_MS

api = APIRouter(prefix="/api")
HOUR = 3600_000
db.SCHEMA += """
CREATE TABLE IF NOT EXISTS availability(
  message_id INTEGER NOT NULL REFERENCES messages ON DELETE CASCADE, user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
  cells TEXT NOT NULL, PRIMARY KEY(message_id, user_id)) WITHOUT ROWID;
"""


class NewPlan(BaseModel):
    title: str
    days: list[int] = Field(min_length=1, max_length=7)  # her günün ilk saati
    hours: int = Field(ge=1, le=24)


@api.post("/channels/{channel_id}/availability")
async def create(channel_id: int, body: NewPlan, me: Me):
    title, days = text(body.title, 80, "Ne için"), sorted(body.days)
    if any(d % (HOUR // 4) or not now() - 24 * HOUR < d < now() + YEAR_MS for d in days):
        fail(422, "Günler bugünle bir yıl sonrası arasında olmalı.")
    if any(b - a < (body.hours - 1) * HOUR or b == a for a, b in zip(days, days[1:])):  # yaz saatine geçilen gün 23 saattir
        fail(422, "Günler üst üste biniyor.")
    if days[-1] + body.hours * HOUR <= now():
        fail(422, "Bu saatler geçti.")
    ch, _ = messages.gate(channel_id, me["id"], title)
    return messages.create(ch, me["id"], f"Ne zaman müsaitsiniz: {title}", "plan", {"title": title, "days": days, "hours": body.hours, "picked": None})


def _load(message_id: int, uid: int, act=False):
    m, ch, p = messages.find(message_id, uid, act=act)
    if m["kind"] != "plan":
        fail(422, "Bu mesaj bir müsaitlik tablosu değil.")
    return m, ch, p, json.loads(m["meta"])


@api.get("/messages/{message_id}/availability")
async def people(message_id: int, me: Me):
    m, ch, _, _ = _load(message_id, me["id"])
    seen = messages.viewers(ch)  # ayrılanların saatleri hesaba katılmaz
    return {"people": [{"user": views.user(r["user_id"]), "cells": r["cells"]} for r in
                       db.rows("SELECT * FROM availability WHERE message_id=? ORDER BY user_id", m["id"]) if r["user_id"] in seen]}


class Cells(BaseModel):
    cells: str = Field(max_length=168)


@api.put("/messages/{message_id}/availability")
async def answer(message_id: int, body: Cells, me: Me):
    m, ch, _, meta = _load(message_id, me["id"], act=True)
    limit(f"avail:{me['id']}", 30, 30)
    if meta["picked"]:
        fail(409, "Zaman seçildi, tablo kapandı.")
    if meta["days"][-1] + meta["hours"] * HOUR <= now():
        fail(409, "Bu tablonun günleri geçti.")
    if not re.fullmatch(f"[01]{{{len(meta['days']) * meta['hours']}}}", body.cells):
        fail(422, "Geçersiz seçim.")
    if "1" in body.cells:
        db.run("INSERT OR REPLACE INTO availability VALUES(?,?,?)", m["id"], me["id"], body.cells)
    else:
        db.run("DELETE FROM availability WHERE message_id=? AND user_id=?", m["id"], me["id"])
    hub.push(hub.channel_users(ch), "availability", {"message_id": m["id"], "user": views.user(me), "cells": body.cells})
    return {"ok": True}


class Pick(BaseModel):
    start: int


@api.post("/messages/{message_id}/availability/pick")
async def pick(message_id: int, body: Pick, me: Me):
    """Zamanı seçer ve tabloyu kapatır. Sunucuda etkinlik yetkisi olan seçtiyse aynı anda etkinlik açılır."""
    m, ch, p, meta = _load(message_id, me["id"], act=True)
    if m["author_id"] != me["id"] and not p & (MANAGE_MESSAGES | MANAGE_EVENTS):
        fail(403, "Zamanı tabloyu açan kişi ya da bir yetkili seçebilir.")
    if meta["picked"]:
        fail(409, "Zaman zaten seçildi.")
    if not any(body.start == d + h * HOUR for d in meta["days"] for h in range(meta["hours"])) or body.start <= now():
        fail(422, "Tablodan gelecek bir saat seç.")
    event = None
    if ch["server_id"] and p & MANAGE_EVENTS:
        event = (await community.create_event(ch["server_id"], community.EventCreate(title=meta["title"], starts_at=body.start), me))["id"]
    db.update("messages", m["id"], meta=json.dumps(meta | {"picked": {"start": body.start, "event_id": event}}, ensure_ascii=False))
    msg = messages.publish_update(ch, m["id"])
    messages.system_message(ch, f"{me['name']} zamanı seçti: {meta['title']}", {"event": "plan", "message_id": m["id"]}, me["id"])
    return msg
