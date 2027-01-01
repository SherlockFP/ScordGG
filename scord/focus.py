"""Odak saati: süreli "Rahatsız etme". Seçilen kişi ve sunucular yine haber verebilir; süre dolunca eski duruma kendiliğinden dönülür."""
import json
import re

from fastapi import APIRouter
from pydantic import BaseModel, Field

from . import db, hub, views, ws
from .core import Me, fail, limit, now

api = APIRouter(prefix="/api")
_KEY = re.compile(r"[us]\d{1,16}")  # u12: kişi, s34: sunucu


def of(uid: int) -> dict | None:
    r = db.one("SELECT * FROM focus_hours WHERE user_id=? AND until>?", uid, now())
    return r and {"until": r["until"], "allow": json.loads(r["allow"])}


def _tell(uid: int):
    hub.push([uid], "me_update", views.me(db.one("SELECT * FROM users WHERE id=?", uid)))
    ws.announce(uid)


class Focus(BaseModel):
    minutes: int = Field(ge=5, le=24 * 60)
    allow: list[str] = Field([], max_length=50)


@api.put("/me/focus")
async def start(body: Focus, me: Me):
    limit(f"focus:{me['id']}", 20, 60)
    if not all(_KEY.fullmatch(k) for k in body.allow):
        fail(422, "Geçersiz seçim.")
    old = db.one("SELECT prev FROM focus_hours WHERE user_id=?", me["id"])
    with db.tx():
        db.run("INSERT OR REPLACE INTO focus_hours VALUES(?,?,?,?)", me["id"], now() + body.minutes * 60_000, old["prev"] if old else me["status"],
               json.dumps(list(dict.fromkeys(body.allow))))
        if me["status"] != "invisible":  # görünmez kişi odaklanınca ortaya çıkmasın; bildirimleri yine susar
            db.update("users", me["id"], status="dnd")
    _tell(me["id"])
    return of(me["id"])


def end(uid: int):
    """Süre doldu ya da kişi bitirdi: odaktan önceki duruma dön."""
    r = db.one("SELECT prev FROM focus_hours WHERE user_id=?", uid)
    if not r:
        return
    with db.tx():
        db.run("DELETE FROM focus_hours WHERE user_id=?", uid)
        db.run("UPDATE users SET status=? WHERE id=? AND status='dnd'", r["prev"], uid)
    _tell(uid)


@api.delete("/me/focus")
async def stop(me: Me):
    end(me["id"])
    return {"ok": True}


def forget(uid: int):
    """Durumunu elle değiştiren kişinin odağı biter, seçtiği durum kalır."""
    db.run("DELETE FROM focus_hours WHERE user_id=?", uid)


def due():
    for r in db.rows("SELECT user_id FROM focus_hours WHERE until<=?", now()):
        end(r["user_id"])
