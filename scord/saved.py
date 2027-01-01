"""Kaydedilen mesajlar ve hatırlatıcılar: yalnızca sahibi görür."""
import json
import re

from fastapi import APIRouter, Query
from pydantic import BaseModel

from . import core, db, hub, messages, social, views
from .core import Me, fail, limit, new_id, now, text

api = APIRouter(prefix="/api")
SAVED_MAX, REMINDER_MAX = 1000, 100
YEAR_MS = 366 * 86400_000


def place(ch, uid: int) -> dict:
    """Mesajın yeri, kişinin gözünden. peer: birebir sohbette karşı taraf (listeden kaldırılmış sohbeti yeniden açmak için)."""
    peer = ch["kind"] == "dm" and db.val("SELECT user_id FROM channel_members WHERE channel_id=? AND user_id<>?", ch["id"], uid) or None
    return {"channel_id": ch["id"], "server_id": ch["server_id"], "peer": peer, "where": views.user(peer)["name"] if peer else messages._where(ch)}


def visible(message_id: int | None, uid: int):
    """(mesaj, kanal) ya da silinmişse/erişim kalktıysa (None, None)."""
    m = message_id and db.one("SELECT * FROM messages WHERE id=?", message_id)
    ch = m and db.one("SELECT * FROM channels WHERE id=?", m["channel_id"])
    return (m, ch) if ch and core.can_view(ch, uid) else (None, None)


def when(at: int) -> int:
    if not now() < at < now() + YEAR_MS:
        fail(422, "Zaman gelecekte ve en fazla bir yıl sonra olmalı.")
    return at


# ── Kaydedilenler ─────────────────────────────────────────────────────────
def ids(uid: int) -> list[int]:
    return [r[0] for r in db.rows("SELECT message_id FROM saved WHERE user_id=?", uid)]


@api.put("/messages/{message_id}/save")
async def save(message_id: int, me: Me):
    m, _, _ = messages.find(message_id, me["id"])
    limit(f"save:{me['id']}", 30, 30)
    if m["kind"] == "system":
        fail(422, "Sistem mesajları kaydedilemez.")
    if db.val("SELECT count(*) FROM saved WHERE user_id=?", me["id"]) >= SAVED_MAX:
        fail(409, f"En fazla {SAVED_MAX} mesaj kaydedebilirsin. Önce birkaçını kaldır.")
    db.run("INSERT OR IGNORE INTO saved VALUES(?,?,?)", new_id(), me["id"], m["id"])
    hub.push([me["id"]], "saved", {"message_id": m["id"], "saved": True})
    return {"ok": True}


@api.delete("/messages/{message_id}/save")
async def unsave(message_id: int, me: Me):
    # Erişim kalkmış olsa da kendi listesinden çıkarabilir
    if db.run("DELETE FROM saved WHERE user_id=? AND message_id=?", me["id"], message_id).rowcount:
        hub.push([me["id"]], "saved", {"message_id": message_id, "saved": False})
    return {"ok": True}


@api.get("/saved")
async def saved(me: Me, q: str = Query("", max_length=200), before: int = 1 << 62):
    """Son kaydedilen önce. Artık görülemeyen kanalların mesajları listelenmez; erişim geri gelirse yeniden görünür."""
    channels = {c["id"]: c for c in messages._visible(me["id"])}
    words = re.findall(r"\w+", q)
    if q.strip() and not words:
        return {"items": [], "more": False}
    match = "AND m.id IN (SELECT rowid FROM messages_fts WHERE messages_fts MATCH ?)" if words else ""
    found = db.rows(f"""SELECT m.*, s.id saved_id FROM saved s JOIN messages m ON m.id=s.message_id
        WHERE s.user_id=? AND s.id<? AND m.channel_id IN (SELECT value FROM json_each(?)) {match} ORDER BY s.id DESC LIMIT 31""",
                    me["id"], before, json.dumps(list(channels)), *([" ".join(f'"{w}"' for w in words) + "*"] if words else []))
    page = found[:30]
    return {"items": [{"id": r["saved_id"], "saved_at": core.id_time(r["saved_id"]), "message": m, **place(channels[r["channel_id"]], me["id"])}
                      for r, m in zip(page, views.messages(page))], "more": len(found) > 30}


# ── Hatırlatıcılar ────────────────────────────────────────────────────────
def _reminder(r) -> dict:
    m, ch = visible(r["message_id"], r["user_id"])
    return {"id": r["id"], "at": r["at"], "text": r["text"], "about": bool(r["about"]), "message": views.message(m) if m else None,
            **(place(ch, r["user_id"]) if m else {})}


def reminders(uid: int) -> list[dict]:
    return [_reminder(r) for r in db.rows("SELECT * FROM reminders WHERE user_id=? ORDER BY at, id", uid)]


def _push_reminders(uid: int):
    if uid in hub.conns:
        hub.push([uid], "reminders", reminders(uid))


class NewReminder(BaseModel):
    at: int
    message_id: int | None = None
    text: str = ""


@api.post("/reminders")
async def remind(body: NewReminder, me: Me):
    limit(f"remind:{me['id']}", 20, 60)
    note = text(body.text, 200, "Hatırlatma", required=body.message_id is None)
    if body.message_id is not None:
        messages.find(body.message_id, me["id"])
    at = when(body.at)
    if db.val("SELECT count(*) FROM reminders WHERE user_id=?", me["id"]) >= REMINDER_MAX:
        fail(409, f"En fazla {REMINDER_MAX} hatırlatıcı kurabilirsin.")
    rid = new_id()
    db.insert("reminders", id=rid, user_id=me["id"], message_id=body.message_id, about=int(body.message_id is not None), text=note, at=at)
    _push_reminders(me["id"])
    return _reminder(db.one("SELECT * FROM reminders WHERE id=?", rid))


@api.delete("/reminders/{reminder_id}")
async def cancel(reminder_id: int, me: Me):
    if not db.run("DELETE FROM reminders WHERE id=? AND user_id=?", reminder_id, me["id"]).rowcount:
        fail(404, "Hatırlatıcı bulunamadı.")
    _push_reminders(me["id"])
    return {"ok": True}


def preview(m) -> str:
    if m["content"].startswith("<sticker:"):
        return "Çıkartma"
    if json.loads(m["meta"]).get("effect") == "fisilti":
        return "Fısıltı"
    return m["content"][:200] or ("Sesli mesaj" if m["kind"] == "voice" else "Dosya")


def due():
    """Zamanı gelen hatırlatıcıları bildirime çevirir (scheduled.ticker çağırır)."""
    people = set()
    for r in db.rows("SELECT * FROM reminders WHERE at<=? ORDER BY at LIMIT 200", now()):
        m, ch = visible(r["message_id"], r["user_id"])
        data = {"text": r["text"] or (preview(m) if m else ""), "lost": bool(r["about"]) and not m}
        if m:
            data |= {"message_id": m["id"], "thread_id": m["thread_id"], **place(ch, r["user_id"])}
        with db.tx():  # ikisi birlikte: ne iki kez hatırlatılır ne de yarıda kaybolur
            db.run("DELETE FROM reminders WHERE id=?", r["id"])
            social.notify(r["user_id"], "reminder", None, data)
        people.add(r["user_id"])
    for uid in people:  # tam liste kişi başına bir kez: aynı ana kurulmuş yüz hatırlatıcı yüz liste üretmesin
        _push_reminders(uid)
