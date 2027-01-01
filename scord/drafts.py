"""Yarım kalan mesajlar: kişinin kendi cihazları arasında eşitlenir, gönderilince silinir. Başka kimse göremez."""
from fastapi import APIRouter
from pydantic import BaseModel

from . import core, db, hub
from .core import Me, limit, new_id
from .social import Id

api = APIRouter(prefix="/api")
MAX, LONGEST = 200, 8000


def _one(r) -> dict:
    return {"channel_id": r["channel_id"], "thread_id": r["thread_id"] or None, "content": r["content"], "v": r["v"]}


def listing(uid: int) -> list[dict]:
    return [_one(r) for r in db.rows("SELECT * FROM drafts WHERE user_id=?", uid)
            if (ch := db.one("SELECT * FROM channels WHERE id=?", r["channel_id"])) and core.can_view(ch, uid)]


def drop(uid: int, channel_id: int, thread_id: int | None):
    """Mesaj gönderilince çağrılır."""
    if db.run("DELETE FROM drafts WHERE user_id=? AND channel_id=? AND thread_id=?", uid, channel_id, thread_id or 0).rowcount:
        hub.push([uid], "draft", {"channel_id": channel_id, "thread_id": thread_id, "content": "", "v": 0})


class Draft(BaseModel):
    content: str = ""
    thread_id: int | None = None
    base: int = 0  # istemcinin bildiği son sürüm; eskiyse başka cihaz araya girmiştir


@api.put("/channels/{channel_id}/draft")
async def write(channel_id: Id, body: Draft, me: Me):
    """→ {v} ya da çakışmada {conflict: Draft}: hiçbir cihazın yazdığı sessizce ezilmez."""
    uid = me["id"]
    ch, _ = core.channel(channel_id, uid)
    limit(f"draft:{uid}", 60, 60)
    thread = body.thread_id or 0
    content = core.text(body.content, LONGEST, "Taslak", required=False)
    old = db.one("SELECT * FROM drafts WHERE user_id=? AND channel_id=? AND thread_id=?", uid, ch["id"], thread)
    if not content:
        # Boşaltan, yalnızca gördüğü taslağı silebilir
        if old and old["v"] != body.base:
            return {"v": old["v"], "conflict": _one(old)}
        drop(uid, ch["id"], body.thread_id)
        return {"v": 0}
    if old and old["v"] != body.base and old["content"] != content:
        return {"v": old["v"], "conflict": _one(old)}
    if old and old["content"] == content:
        return {"v": old["v"]}
    v = new_id()
    db.run("INSERT OR REPLACE INTO drafts VALUES(?,?,?,?,?)", uid, ch["id"], thread, content, v)
    db.run("DELETE FROM drafts WHERE user_id=?1 AND v<=(SELECT v FROM drafts WHERE user_id=?1 ORDER BY v DESC LIMIT 1 OFFSET ?2)", uid, MAX)
    hub.push([uid], "draft", {"channel_id": ch["id"], "thread_id": body.thread_id, "content": content, "v": v})
    return {"v": v}


@api.delete("/me/drafts")
async def clear(me: Me):
    """Eşitleme kapatılınca: sunucuda kopya kalmaz, cihazlardaki taslak yerinde durur."""
    db.run("DELETE FROM drafts WHERE user_id=?", me["id"])
    return {"ok": True}
