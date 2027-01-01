"""Sunucu yedeği: tek JSON dosyası olarak indirme ve dosyadan yeni bir sunucu kurma.

Yedekte davet kodları, denetim kaydı, raporlar ve özel mesajlar yoktur. Geri yüklerken mesajlar gerçek hesaplara bağlanmaz,
yazanın adı düz metin olarak kalır: düzenlenmiş bir dosyayla başkasının ağzından mesaj üretilemez.
"""
import asyncio
import json
import re
from typing import Annotated, Literal
from urllib.parse import quote

from fastapi import APIRouter
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from . import automod, db, hub, messages, servers, views
from .automod import Rules
from .core import ALL_PERMS, DEFAULT_PERMS, READY, Me, audit, color, fail, id_at, limit, new_id, now, text
from .looks import Look, Scene, Theme, save_theme
from .social import Id

api = APIRouter(prefix="/api")
BATCH = 200
OPEN_MS = 3600_000
restoring: dict[int, tuple[int, int, dict]] = {}  # sunucu → (kişi, bitiş, {eski mesaj: yeni mesaj}): mesaj yüklemesi yalnızca yedekten yeni kurulan sunucuda ve bir saat açıktır


def _owner(server_id: int, uid: int):
    servers.need_member(server_id, uid)
    s = servers.get_server(server_id)
    if s["owner_id"] != uid:  # site yöneticisi de indiremez
        fail(403, "Yedeği yalnızca sunucunun sahibi indirebilir.")
    return s


@api.get("/servers/{server_id}/backup")
async def export(server_id: Id, me: Me):
    s = _owner(server_id, me["id"])
    limit(f"backup:{me['id']}", 5, 600)
    chans = db.rows("SELECT * FROM channels WHERE server_id=? ORDER BY position, id", server_id)
    keep = ("id", "kind", "name", "icon", "topic", "category", "slowmode", "bitrate", "view_roles", "send_roles", "expire", "background", "scene")
    names = {r["user_id"]: r["username"] for r in db.rows("SELECT m.user_id, u.username FROM members m JOIN users u ON u.id=m.user_id WHERE m.server_id=?", server_id)}
    head = {"version": 2, "exported_at": now(), "server": {k: s[k] for k in ("name", "icon", "banner", "description", "welcome", "welcome_channel")} | {"theme": views.server_theme(server_id)},
            "roles": [views.role(r) for r in db.rows("SELECT * FROM roles WHERE server_id=? ORDER BY position DESC, id", server_id)],
            "channels": [{k: v for k, v in views.channel(c).items() if k in keep} for c in chans],
            "emojis": [views.emoji(e) for e in db.rows("SELECT * FROM emojis WHERE server_id=? ORDER BY name", server_id)],
            "automod": automod.rules(server_id).model_dump(),
            "members": [{"username": names[m["user_id"]], **{k: v for k, v in views.member(m).items() if k != "user"}, "name": views.user(m["user_id"])["name"]}
                        for m in db.rows("SELECT * FROM members WHERE server_id=?", server_id)]}
    audit(server_id, me["id"], "Sunucu yedeğini indirdi")

    async def body():
        yield json.dumps(head, ensure_ascii=False)[:-1] + ', "messages": ['
        first = True
        for c in chans:
            last = 0
            while rs := db.rows("SELECT * FROM messages WHERE channel_id=? AND id>? ORDER BY id LIMIT ?", c["id"], last, BATCH):
                last = rs[-1]["id"]
                for m in views.messages(rs):
                    m["author"] = {k: m["author"][k] for k in ("id", "username", "name")}
                    m["reply_to"] = m["reply_to"] and m["reply_to"]["id"]
                    del m["thread"]
                    yield ("" if first else ",") + json.dumps(m, ensure_ascii=False)
                    first = False
                await asyncio.sleep(0)  # büyük yedek diğerlerini bekletmesin
        yield "]}"
    file = re.sub(r'[\\/:*?"<>|\x00-\x1f]+', "-", s["name"])
    return StreamingResponse(body(), media_type="application/json", headers={"Content-Disposition": f"attachment; filename*=UTF-8''{quote(file)}-yedek.json"})


# ── Geri yükleme ──────────────────────────────────────────────────────────
Num = Annotated[int, Field(ge=0, lt=1 << 53)]


class RoleIn(BaseModel):
    id: Num
    name: str
    color: str = ""
    perms: int = Field(0, ge=0)
    hoist: bool = False
    is_default: bool = False


class ChannelIn(BaseModel):
    id: Num
    kind: Literal["text", "voice"]
    name: str
    icon: str | None = None
    topic: str = ""
    category: str = ""
    slowmode: int = Field(0, ge=0, le=21600)
    bitrate: int = Field(96, ge=32, le=256)
    view_roles: list[int] = Field([], max_length=50)
    send_roles: list[int] = Field([], max_length=50)
    expire: int = Field(0, ge=0, le=1440)
    background: Look | None = None
    scene: Scene | None = None


class ServerIn(BaseModel):
    name: str
    icon: str | None = None
    banner: str | None = None
    description: str = ""
    welcome: str = ""
    welcome_channel: int | None = None
    theme: Theme | None = None


class EmojiIn(BaseModel):
    name: str
    url: str


class Backup(BaseModel):
    server: ServerIn
    roles: list[RoleIn] = Field([], max_length=50)
    channels: list[ChannelIn] = Field(min_length=1, max_length=200)
    emojis: list[EmojiIn] = Field([], max_length=50)
    automod: Rules = Rules()


def _file(url: str | None, kind="") -> dict | None:
    """Yedekteki dosya bu sitede hâlâ duruyorsa kaydı."""
    up = url and url.startswith("/uploads/") and db.one("SELECT * FROM uploads WHERE id=?", url.removeprefix("/uploads/"))
    return {"url": url, "name": up["name"], "size": up["size"], "type": up["type"]} if up and up["type"].startswith(kind) else None


def _cut(value: str, size: int, fallback="") -> str:
    return text(value[:size], size, required=False) or fallback


@api.post("/servers/import")
async def restore(body: Backup, me: Me):
    """Yeni sunucuyu kurar. → {server, channels: {eski kimlik: yeni kimlik}}; mesajlar ardından parça parça gönderilir."""
    limit(f"server:{me['id']}", 10, 3600)
    src, sid, roles, chans = body.server, new_id(), {}, {}
    image = lambda url, ready="": url if url in READY.get(ready, ()) else (_file(url, "image/") or {}).get("url")  # noqa: E731
    base = next((r for r in body.roles if r.is_default), None)
    others = [r for r in body.roles if not r.is_default]
    with db.tx():
        db.insert("servers", id=sid, name=text(src.name, 50, "Sunucu adı"), owner_id=me["id"], invite=servers.new_invite(), icon=image(src.icon, "sunucu"),
                  banner=image(src.banner, "kapak"), description=_cut(src.description, 300), welcome=_cut(src.welcome, 300))
        servers._add_member(sid, me["id"])
        db.insert("roles", id=new_id(), server_id=sid, name=_cut(base.name if base else "", 32, "herkes"), perms=base.perms & ALL_PERMS if base else DEFAULT_PERMS, is_default=1)
        for i, r in enumerate(others):
            roles[r.id] = new_id()
            db.insert("roles", id=roles[r.id], server_id=sid, name=_cut(r.name, 32, "rol"), color=color(r.color) if r.color else "", position=len(others) - i,
                      perms=r.perms & ALL_PERMS, hoist=int(r.hoist))
        for i, c in enumerate(body.channels):
            chans[c.id] = cid = new_id()
            # Rolü yedekte olmayan kısıt boşalıp kanalı herkese açmasın: karşılıksız kimlik durur, yalnızca yöneticiler görür
            limits = {k: json.dumps(sorted({roles.get(r, r) for r in getattr(c, k)})) for k in ("view_roles", "send_roles")}
            db.insert("channels", id=cid, server_id=sid, kind=c.kind, icon=c.icon if c.icon in READY["kanal"] else None, name=_cut(c.name, 40, "kanal"), topic=_cut(c.topic, 300), category=_cut(c.category, 40),
                      position=i, slowmode=c.slowmode, bitrate=c.bitrate, **limits)
            if c.kind == "voice" and c.expire:
                messages.set_expire(cid, c.expire)
            if c.background and (url := image(c.background.url, "zemin")):
                db.insert("channel_looks", channel_id=cid, url=url, dim=c.background.dim)
            if c.kind == "voice" and c.scene:
                db.insert("table_scenes", channel_id=cid, scene=c.scene)
        save_theme(sid, src.theme)
        if src.welcome_channel in chans:
            db.update("servers", sid, welcome_channel=chans[src.welcome_channel])
        for e in body.emojis:
            if re.fullmatch(r"[a-z0-9_]{2,24}", e.name) and image(e.url):
                db.run("INSERT OR IGNORE INTO emojis(id, server_id, name, url) VALUES(?,?,?,?)", new_id(), sid, e.name, e.url)
        db.insert("automod", server_id=sid, config=json.dumps(body.automod.model_dump(), ensure_ascii=False))
        audit(sid, me["id"], "Sunucuyu yedekten kurdu", src.name)
    for old in [k for k, v in restoring.items() if v[1] < now()]:
        del restoring[old]
    restoring[sid] = me["id"], now() + OPEN_MS, {}
    data = views.server(servers.get_server(sid), me["id"])
    hub.push([me["id"]], "server_add", data)
    return {"server": data, "channels": chans}


Old = int | str | None


class MessageIn(BaseModel):
    id: Old = None
    author: str = ""
    content: str = Field("", max_length=4000)
    kind: str = "text"
    reply_to: Old = None
    thread_id: Old = None
    files: list[str] = Field([], max_length=10)
    pinned: bool = False
    created_at: int = 0


class Batch(BaseModel):
    messages: list[MessageIn] = Field(max_length=BATCH)
    done: bool = False


@api.post("/channels/{channel_id}/import")
async def restore_messages(channel_id: Id, body: Batch, me: Me):
    """Eskiden yeniye sıralı mesajlar. id, reply_to ve thread_id yedekteki kimliklerdir."""
    ch = db.one("SELECT * FROM channels WHERE id=?", channel_id)
    who, until, ids = restoring.get(ch and ch["server_id"], (0, 0, {}))
    if who != me["id"] or until < now():
        fail(404, "Bu kanala yedek yüklenemez.")
    limit(f"restore:{me['id']}", 600, 60)
    last = db.val("SELECT max(id) FROM messages WHERE channel_id=?", channel_id) or 0
    with db.tx():
        for m in body.messages:
            files = [f for f in map(_file, m.files) if f]
            content = text(m.content, 4000, required=False)
            if not content and not files:
                continue
            last = max(id_at(min(m.created_at, now())), last + 1)
            while db.one("SELECT 1 FROM messages WHERE id=?", last):
                last += 1
            system = m.kind == "system"  # diğer türler (oyun, anket) canlı durum taşır, metin olarak kalır
            meta = {"legacy_author": _cut(m.author, 32, "Eski üye")} | ({"event": "restored"} if system else {})
            db.insert("messages", id=last, channel_id=channel_id, author_id=None, content=content, kind="system" if system else "text",
                      reply_to=ids.get(m.reply_to), thread_id=ids.get(m.thread_id), attachments=json.dumps(files, ensure_ascii=False),
                      meta=json.dumps(meta, ensure_ascii=False), pinned=int(m.pinned))
            if m.id is not None:
                ids[m.id] = last
        db.run("UPDATE channels SET last_message_id=coalesce((SELECT max(id) FROM messages WHERE channel_id=?1 AND thread_id IS NULL), 0) WHERE id=?1", channel_id)
    fresh = db.one("SELECT last_message_id FROM channels WHERE id=?", channel_id)[0]
    db.run("INSERT OR REPLACE INTO reads(user_id, channel_id, last_id, mentions) VALUES(?,?,?,0)", me["id"], channel_id, fresh)
    if body.done:
        restoring.pop(ch["server_id"], None)
        servers.refresh(ch["server_id"], [me["id"]])
    return {"ok": True}
