"""Ortak albümler. Albüm bir sohbete bağlıdır: onu görebilen görür, dosya gönderebilen ekler.

Başkasının mesajından eklenen fotoğraf message_id ile o mesaja bağlıdır; sahibi mesajını silince albümden de çıkar.
"""
from fastapi import APIRouter
from pydantic import BaseModel, Field

from . import automod, core, db, hub, messages, storage, views
from .core import ATTACH, MANAGE_MESSAGES, SEND, Me, fail, limit, new_id, text
from .messages import Attachment

api = APIRouter(prefix="/api")
ALBUMS, ITEMS = 50, 500
db.SCHEMA += """
CREATE TABLE IF NOT EXISTS albums(
  id INTEGER PRIMARY KEY, channel_id INTEGER NOT NULL REFERENCES channels ON DELETE CASCADE, by_id INTEGER NOT NULL, name TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS albums_channel ON albums(channel_id);
CREATE TABLE IF NOT EXISTS album_items(
  id INTEGER PRIMARY KEY, album_id INTEGER NOT NULL REFERENCES albums ON DELETE CASCADE, by_id INTEGER NOT NULL,
  message_id INTEGER REFERENCES messages ON DELETE CASCADE, url TEXT NOT NULL, w INTEGER, h INTEGER, caption TEXT NOT NULL DEFAULT '', UNIQUE(album_id, url));
CREATE INDEX IF NOT EXISTS album_items_message ON album_items(message_id) WHERE message_id IS NOT NULL;
"""


def _find(album_id: int, uid: int, bit: int = 0):
    a = db.one("SELECT * FROM albums WHERE id=?", album_id) or fail(404, "Albüm bulunamadı.")
    ch, p = core.channel(a["channel_id"], uid, bit)
    return a, ch, p


def _album(a, p: int, uid: int) -> dict:
    covers = [r[0] for r in db.rows("SELECT url FROM album_items WHERE album_id=? ORDER BY id DESC LIMIT 3", a["id"])]
    return {"id": a["id"], "channel_id": a["channel_id"], "name": a["name"], "by": views.user(a["by_id"]), "covers": covers,
            "count": db.val("SELECT count(*) FROM album_items WHERE album_id=?", a["id"]), "editable": a["by_id"] == uid or bool(p & MANAGE_MESSAGES)}


def _changed(ch, album_id: int):
    hub.push(hub.channel_users(ch), "album", {"channel_id": ch["id"], "server_id": ch["server_id"], "id": album_id})


def _name(ch, p: int, uid: int, name: str) -> str:
    name = text(name, 60, "Albüm adı")
    automod.check(ch, uid, p, name, fresh=False)
    return name


@api.get("/channels/{channel_id}/albums")
async def listing(channel_id: int, me: Me):
    """Bu sohbetin albümleri; sunucuda görebildiği öteki kanallarınki de arkasından gelir."""
    ch, _ = core.channel(channel_id, me["id"])
    limit(f"albums:{me['id']}", 60, 30)
    out = []
    for c in [ch, *([x for x in messages._visible(me["id"], ch["server_id"]) if x["id"] != ch["id"]] if ch["server_id"] else [])]:
        found = db.rows("SELECT * FROM albums WHERE channel_id=? ORDER BY id DESC", c["id"])
        if found:
            p = core.channel(c["id"], me["id"])[1]
            out += [_album(a, p, me["id"]) for a in found]
    return out


class Name(BaseModel):
    name: str


@api.post("/channels/{channel_id}/albums")
async def create(channel_id: int, body: Name, me: Me):
    ch, p = core.channel(channel_id, me["id"], SEND)
    if not p & ATTACH:
        fail(403, "Bu kanalda dosya gönderme yetkin yok.")
    limit(f"album:{me['id']}", 10, 60)
    name, aid = _name(ch, p, me["id"], body.name), new_id()
    if db.val("SELECT count(*) FROM albums WHERE channel_id=?", ch["id"]) >= ALBUMS:
        fail(409, f"Bir sohbette en fazla {ALBUMS} albüm olabilir.")
    db.insert("albums", id=aid, channel_id=ch["id"], by_id=me["id"], name=name)
    _changed(ch, aid)
    return _album(_find(aid, me["id"])[0], p, me["id"])


def _mine(album_id: int, me):
    a, ch, p = _find(album_id, me["id"])
    if a["by_id"] != me["id"] and not p & MANAGE_MESSAGES:
        fail(403, "Albümü yalnızca açan kişi ya da bir yetkili değiştirebilir.")
    limit(f"album:{me['id']}", 10, 60)
    return a, ch, p


@api.patch("/albums/{album_id}")
async def rename(album_id: int, body: Name, me: Me):
    a, ch, p = _mine(album_id, me)
    core.channel(ch["id"], me["id"], SEND)  # susturulan kişi albüm adıyla konuşmasın
    db.update("albums", a["id"], name=_name(ch, p, me["id"], body.name))
    _changed(ch, a["id"])
    return {"ok": True}


@api.delete("/albums/{album_id}")
async def delete(album_id: int, me: Me):
    a, ch, _ = _mine(album_id, me)
    files = [r[0] for r in db.rows("SELECT url FROM album_items WHERE album_id=?", a["id"])]
    db.run("DELETE FROM albums WHERE id=?", a["id"])
    if ch["server_id"] and a["by_id"] != me["id"]:
        core.audit(ch["server_id"], me["id"], "Albümü sildi", f"{a['name']}, #{ch['name']}")
    _changed(ch, a["id"])
    storage.release(*files)
    return {"ok": True}


# ── Fotoğraflar ───────────────────────────────────────────────────────────
def _may(i, p: int, uid: int) -> bool:
    """Çıkarma ve açıklama: ekleyen, dosyanın sahibi ya da yetkili."""
    return bool(i["by_id"] == uid or p & MANAGE_MESSAGES or db.val("SELECT user_id FROM uploads WHERE id=?", i["url"].removeprefix("/uploads/")) == uid)


@api.get("/albums/{album_id}")
async def album(album_id: int, me: Me):
    a, ch, p = _find(album_id, me["id"])
    limit(f"albums:{me['id']}", 60, 30)
    people = {}
    items = db.rows("SELECT * FROM album_items WHERE album_id=? ORDER BY id", a["id"])
    for i in items:
        people[i["by_id"]] = people.get(i["by_id"]) or views.user(i["by_id"])
    return _album(a, p, me["id"]) | {"items": [{"id": i["id"], "url": i["url"], "w": i["w"], "h": i["h"], "caption": i["caption"], "by": people[i["by_id"]],
                                                "created_at": core.id_time(i["id"]), "editable": _may(i, p, me["id"])} for i in items]}


class NewItems(BaseModel):
    items: list[Attachment] = Field(min_length=1, max_length=20)
    message_id: int | None = None  # sohbetten ekleniyor: dosyalar bu mesajın ekidir


@api.post("/albums/{album_id}/items")
async def add(album_id: int, body: NewItems, me: Me):
    a, ch, p = _find(album_id, me["id"], SEND)
    if not p & ATTACH:
        fail(403, "Bu kanalda dosya gönderme yetkin yok.")
    limit(f"album_add:{me['id']}", 30, 60)
    source = None
    if body.message_id:
        m, src, _ = messages.find(body.message_id, me["id"])
        sent = {f["url"]: f for f in views.message(m)["attachments"]}
        if any(i.url not in sent or not sent[i.url]["type"].startswith("image/") for i in body.items):
            fail(422, "Bu mesajda öyle bir fotoğraf yok.")
        if src["id"] != ch["id"] and m["author_id"] != me["id"] and not messages.viewers(ch) <= messages.viewers(src):
            fail(403, "Bu albümü görenlerin hepsi o sohbeti göremiyor. Fotoğrafı sahibi ekleyebilir.")
        source = None if m["author_id"] == me["id"] else m["id"]
    else:
        for i in body.items:
            core.asset(i.url, me["id"]) or fail(422, "Dosya bulunamadı.")
    have = {r[0] for r in db.rows("SELECT url FROM album_items WHERE album_id=?", a["id"])}
    fresh = list({i.url: i for i in body.items if i.url not in have}.values())
    if len(have) + len(fresh) > ITEMS:
        fail(409, f"Bir albümde en fazla {ITEMS} fotoğraf olabilir.")
    with db.tx():
        for i in fresh:
            db.insert("album_items", id=new_id(), album_id=a["id"], by_id=me["id"], message_id=source, url=i.url, w=i.w, h=i.h)
    if fresh:
        _changed(ch, a["id"])
    return {"added": len(fresh)}


def _item(item_id: int, me):
    i = db.one("SELECT * FROM album_items WHERE id=?", item_id) or fail(404, "Fotoğraf bulunamadı.")
    _, ch, p = _find(i["album_id"], me["id"])
    if not _may(i, p, me["id"]):
        fail(403, "Bunu yalnızca ekleyen kişi, fotoğrafın sahibi ya da bir yetkili yapabilir.")
    limit(f"album_add:{me['id']}", 30, 60)
    return i, ch, p


class Caption(BaseModel):
    caption: str


@api.patch("/album-items/{item_id}")
async def caption(item_id: int, body: Caption, me: Me):
    i, ch, p = _item(item_id, me)
    words = text(body.caption, 200, "Açıklama", required=False)
    core.channel(ch["id"], me["id"], SEND)
    automod.check(ch, me["id"], p, words, fresh=False)
    db.update("album_items", i["id"], caption=words)
    _changed(ch, i["album_id"])
    return {"ok": True}


@api.delete("/album-items/{item_id}")
async def remove(item_id: int, me: Me):
    i, ch, _ = _item(item_id, me)
    db.run("DELETE FROM album_items WHERE id=?", i["id"])
    _changed(ch, i["album_id"])
    storage.release(i["url"])
    return {"ok": True}
