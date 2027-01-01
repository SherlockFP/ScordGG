"""Eklentilerin sunucu tarafı: ilişki haberleri, kilitli kanal adları, başka sunucunun emojisi ve çıkartmaları.

Açık eklentiler kişinin `eklenti` tercihindedir; hiç dokunmadıysa SADE geçerlidir (static/js/kanca.js ile aynı).
"""
import json
import re

from fastapi import APIRouter
from pydantic import BaseModel

from . import db, hub
from .core import MANAGE_SERVER, Me, asset, audit, can_view, fail, limit, need, new_id, text

api = APIRouter(prefix="/api")
db.SCHEMA += """
CREATE TABLE IF NOT EXISTS server_extras(server_id INTEGER PRIMARY KEY REFERENCES servers ON DELETE CASCADE, locked INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS stickers(
  id INTEGER PRIMARY KEY, server_id INTEGER NOT NULL REFERENCES servers ON DELETE CASCADE, name TEXT NOT NULL, url TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS stickers_server ON stickers(server_id);
"""
SADE = {"iliskiHaber", "silinenIz", "yaziyor", "rolRenkleri", "mesajKarti", "hizliYanit"}
STICKERS_MAX = 30


def on(uid: int, plugin: str) -> bool:
    chosen = json.loads(db.val("SELECT settings FROM users WHERE id=?", uid) or "{}").get("eklenti")
    return bool(chosen.get(plugin)) if isinstance(chosen, dict) else plugin in SADE


# ── İlişki haberleri ──────────────────────────────────────────────────────
def unfriended(uid: int, actor: int):
    """Arkadaşlık karşı taraftan bitti. Engelleme de çıkarma da aynı cümleyle gelir; engel kaydından ÖNCE çağrılmalıdır,
    yoksa bildirim hiç yazılmaz ve eksikliği engellendiğini ele verir."""
    from . import social  # social → views → eklentiler
    if on(uid, "iliskiHaber"):
        social.notify(uid, "unfriend", actor)


def lost_server(uid: int, name: str, reason: str):
    """reason: kicked | banned | deleted"""
    from . import social
    if on(uid, "iliskiHaber"):
        social.notify(uid, "server_gone", None, {"server": name, "reason": reason})


# ── Kilitli kanallar ──────────────────────────────────────────────────────
def shows_locked(sid: int) -> bool:
    return bool(db.val("SELECT locked FROM server_extras WHERE server_id=?", sid))


def locked(sid: int, uid: int) -> list[dict]:
    """Göremediği kanalların yalnızca adı ve yeri; konu, içerik, etkinlik ve hangi rollere açık olduğu gitmez."""
    return [{"id": c["id"], "name": c["name"], "kind": c["kind"], "category": c["category"], "position": c["position"]}
            for c in db.rows("SELECT * FROM channels WHERE server_id=? AND view_roles<>'[]' ORDER BY position, id", sid) if not can_view(c, uid)] if shows_locked(sid) else []


def push_locked(sid: int, always: bool = False):
    if always or shows_locked(sid):
        for uid in hub.server_users(sid):
            hub.push([uid], "server_update", {"id": sid, "show_locked": shows_locked(sid), "locked": locked(sid, uid)})


class Locked(BaseModel):
    show: bool


@api.put("/servers/{server_id}/locked")
async def set_locked(server_id: int, body: Locked, me: Me):
    need(server_id, me["id"], MANAGE_SERVER)
    limit(f"locked:{me['id']}", 10, 60)
    if body.show != shows_locked(server_id):
        db.run("INSERT OR REPLACE INTO server_extras(server_id, locked) VALUES(?,?)", server_id, int(body.show))
        audit(server_id, me["id"], "Kilitli kanalların adını gösterdi" if body.show else "Kilitli kanalların adını gizledi")
        push_locked(server_id, always=True)
    return {"show_locked": body.show}


# ── Başka sunucunun emojisi ve çıkartması ─────────────────────────────────
_USED = re.compile(r"<:[a-z0-9_]{2,24}:(\d{1,16})>|<sticker:s(\d{1,16})>")
_REACTION = re.compile(r":[a-z0-9_]{2,24}:(\d{1,16}):")


def borrowed(rs, reacts: dict[int, dict]) -> dict[int, dict]:
    """mesaj → {"<emoji>" | "s<çıkartma>": adres}. Özel mesajda ya da başka sunucuda alıcı da görebilsin diye.
    Yazan o sunucunun üyesi değilse adres verilmez: kimliği tahmin eden, üye olmadığı sunucunun görseline ulaşamaz."""
    used = {r["id"]: {(int(e or 0), int(s or 0)) for e, s in _USED.findall(r["content"])} for r in rs if "<" in r["content"]}
    given = {mid: {int(m[1]) for e in marks if (m := _REACTION.fullmatch(e))} for mid, marks in reacts.items()}  # eklenirken denetlendi (messages.valid_emoji)
    emojis = {e for u in used.values() for e, _ in u if e} | {e for g in given.values() for e in g}
    stickers = {s for u in used.values() for _, s in u if s}
    if not emojis and not stickers:
        return {}
    found = {(t, r["id"]): (r["server_id"], r["url"]) for t, ids in (("emojis", emojis), ("stickers", stickers)) if ids
             for r in db.rows(f"SELECT * FROM {t} WHERE id IN (SELECT value FROM json_each(?))", json.dumps(list(ids)))}
    pairs, authors = {s for s, _ in found.values()}, {r["author_id"] for r in rs if used.get(r["id"])}
    inside = {(r[0], r[1]) for r in db.rows("SELECT server_id, user_id FROM members WHERE server_id IN (SELECT value FROM json_each(?)) AND user_id IN (SELECT value FROM json_each(?))",
                                            json.dumps(list(pairs)), json.dumps(list(authors)))} if authors else set()
    out = {}
    for r in rs:
        mine = {}
        for e, s in used.get(r["id"], ()):
            hit = found.get(("emojis", e) if e else ("stickers", s))
            if hit and (hit[0], r["author_id"]) in inside:
                mine[str(e) if e else f"s{s}"] = hit[1]
        for e in given.get(r["id"], ()):
            if hit := found.get(("emojis", e)):
                mine[str(e)] = hit[1]
        if mine:
            out[r["id"]] = mine
    return out


def stickers(sid: int) -> list[dict]:
    return [{"id": s["id"], "name": s["name"], "url": s["url"]} for s in db.rows("SELECT * FROM stickers WHERE server_id=? ORDER BY name, id", sid)]


def _push_stickers(sid: int):
    hub.push(hub.server_users(sid), "server_update", {"id": sid, "stickers": stickers(sid)})


class Sticker(BaseModel):
    name: str
    url: str


@api.post("/servers/{server_id}/stickers")
async def add_sticker(server_id: int, body: Sticker, me: Me):
    need(server_id, me["id"], MANAGE_SERVER)
    limit(f"sticker:{me['id']}", 30, 60)
    name, url = text(body.name, 24, "Çıkartma adı"), asset(body.url, me["id"]) or fail(422, "Bir görsel seç.")
    if db.val("SELECT count(*) FROM stickers WHERE server_id=?", server_id) >= STICKERS_MAX:
        fail(409, f"Bir sunucuda en fazla {STICKERS_MAX} çıkartma olabilir.")
    sid = new_id()
    db.insert("stickers", id=sid, server_id=server_id, name=name, url=url)
    audit(server_id, me["id"], "Çıkartma ekledi", name)
    _push_stickers(server_id)
    return {"id": sid, "name": name, "url": url}


@api.delete("/stickers/{sticker_id}")
async def delete_sticker(sticker_id: int, me: Me):
    s = db.one("SELECT * FROM stickers WHERE id=?", sticker_id) or fail(404, "Çıkartma bulunamadı.")
    need(s["server_id"], me["id"], MANAGE_SERVER)
    db.run("DELETE FROM stickers WHERE id=?", sticker_id)
    audit(s["server_id"], me["id"], "Çıkartmayı sildi", s["name"])
    _push_stickers(s["server_id"])
    return {"ok": True}
