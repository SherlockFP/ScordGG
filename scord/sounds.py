"""Ses panosuna yüklenen sesler (sunucunun ve kişinin) ile sunucunun ses kuralları. Çalma isteği voice.py'deki `sound` olayıdır."""
from typing import Annotated

from fastapi import APIRouter, Path
from pydantic import BaseModel, Field

from . import db, hub, storage
from .core import MANAGE_SERVER, TIMEOUT, Me, asset, audit, fail, limit, member, need, new_id, text

api = APIRouter(prefix="/api")
Id = Annotated[int, Path(ge=0, lt=1 << 53)]  # social.Id ile aynı; oradan almak döngü olur
MAX_BYTES, MAX_SECONDS = 1024 * 1024, 10
ROOM = {True: 50, False: 20}  # sunucu başına, kişi başına


def view(s) -> dict:
    return {"id": s["id"], "server_id": s["server_id"], "name": s["name"], "url": s["url"], "length": s["length"], "by": s["by_id"]}


def rules(server_id: int | None) -> dict:
    r = server_id and db.one("SELECT * FROM voice_rules WHERE server_id=?", server_id)
    return {"replay": not r or bool(r["replay"]), "own_sounds": not r or bool(r["own_sounds"])}


def playable(sound_id: int, user_id: int, server_id: int | None):
    """Bu kişinin bu odada çalabileceği yüklenmiş ses ya da None."""
    s = db.one("SELECT * FROM sounds WHERE id=?", sound_id)
    if not s:
        return None
    if s["server_id"]:
        return s if s["server_id"] == server_id else None
    if s["user_id"] == user_id and not rules(server_id)["own_sounds"]:
        fail(403, "Bu sunucuda kişisel sesler kapalı.")
    return s if s["user_id"] == user_id else None


def _changed(server_id: int | None, user_id: int):
    hub.push(hub.server_users(server_id) if server_id else [user_id], "sounds", {"server_id": server_id})


@api.get("/sounds")
async def listing(me: Me, server_id: int | None = None):
    if server_id and not member(server_id, me["id"]):
        fail(404, "Sunucu bulunamadı.")
    return {"server": [view(s) for s in db.rows("SELECT * FROM sounds WHERE server_id=? ORDER BY name COLLATE NOCASE", server_id)],
            "mine": [view(s) for s in db.rows("SELECT * FROM sounds WHERE user_id=? ORDER BY name COLLATE NOCASE", me["id"])]}


class SoundIn(BaseModel):
    name: str
    url: str
    length: float = Field(gt=0, le=MAX_SECONDS + .5)  # istemcinin ölçtüğü süre; çalan taraf ayrıca 10 saniyede keser
    server_id: int | None = Field(None, ge=0, lt=1 << 53)


@api.post("/sounds")
async def add(body: SoundIn, me: Me):
    limit(f"sounds:{me['id']}", 20, 60)
    sid = body.server_id
    if sid:
        need(sid, me["id"], MANAGE_SERVER)
    name, url = text(body.name, 24, "Ses adı"), asset(body.url, me["id"], ("audio/",)) or fail(422, "Bir ses dosyası seç.")
    if db.val("SELECT size FROM uploads WHERE id=?", url.rsplit("/", 1)[1]) > MAX_BYTES:
        fail(413, "Ses dosyası en fazla 1 MB olabilir.")
    if db.val(f"SELECT count(*) FROM sounds WHERE {'server_id' if sid else 'user_id'}=?", sid or me["id"]) >= ROOM[bool(sid)]:
        fail(409, f"En fazla {ROOM[bool(sid)]} ses eklenebilir. Kullanmadığın birini sil.")
    id_ = new_id()
    db.insert("sounds", id=id_, server_id=sid, user_id=None if sid else me["id"], by_id=me["id"], name=name, url=url, length=round(min(body.length, MAX_SECONDS), 2))
    if sid:
        audit(sid, me["id"], "Ses efekti ekledi", name)
    _changed(sid, me["id"])
    return view(db.one("SELECT * FROM sounds WHERE id=?", id_))


@api.delete("/sounds/{sound_id}")
async def remove(sound_id: Id, me: Me):
    s = db.one("SELECT * FROM sounds WHERE id=?", sound_id)
    if not s or not s["server_id"] and s["user_id"] != me["id"]:
        fail(404, "Ses bulunamadı.")
    if s["server_id"]:
        need(s["server_id"], me["id"], MANAGE_SERVER)
        audit(s["server_id"], me["id"], "Ses efektini sildi", s["name"])
    db.run("DELETE FROM sounds WHERE id=?", sound_id)
    storage.release(s["url"])
    _changed(s["server_id"], me["id"])
    return {"ok": True}


class Rules(BaseModel):
    replay: bool = True
    own_sounds: bool = True


@api.put("/servers/{server_id}/voice-rules")
async def set_rules(server_id: Id, body: Rules, me: Me):
    from . import voice  # voice → sounds döngüsü
    need(server_id, me["id"], MANAGE_SERVER | TIMEOUT)
    limit(f"vrules:{me['id']}", 20, 60)
    if body.model_dump() != (old := rules(server_id)):
        db.run("INSERT OR REPLACE INTO voice_rules(server_id, replay, own_sounds) VALUES(?,?,?)", server_id, body.replay, body.own_sounds)
        audit(server_id, me["id"], "Ses kurallarını değiştirdi", ", ".join(f"{label} {'açık' if getattr(body, k) else 'kapalı'}" for k, label in (("replay", "Ne dedi?"), ("own_sounds", "kişisel sesler")) if getattr(body, k) != old[k]))
        hub.push(hub.server_users(server_id), "server_update", {"id": server_id, "voice_rules": rules(server_id)})
        if not body.replay:
            voice.forbid_replay(server_id)
    return rules(server_id)
