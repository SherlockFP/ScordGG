"""Mesajlar: yazma, geçmiş, tepki, sabitleme, okundu, arama, anket ve zar."""
import json
import re
import secrets
from contextlib import nullcontext
from typing import Annotated, Literal

from fastapi import APIRouter, Query
from pydantic import BaseModel, Field

from . import automod, community, core, db, drafts, hub, progress, social, storage, views
from .core import ATTACH, MANAGE_MESSAGES, MENTION_ALL, SEND, Me, fail, limit, new_id, now, text
from .ws import on

api = APIRouter(prefix="/api")

_CODE = re.compile(r"```.*?```|`[^`\n]*`", re.S)
_EVERYONE = re.compile(r"(?<![\w@\\])@(everyone|here)\b")
_CUSTOM_EMOJI = re.compile(r":([a-z0-9_]{2,24}):(\d{1,16}):")
_PICTO = "\u00a9\u00ae\u203c\u2049\u20e3\u2122\u2139\u2194-\u2bff\u3030\u303d\u3297\u3299\U0001f000-\U0001faff"
Effect = Literal["konfeti", "havai", "kalp", "kar", "balon", "simsek", "fisilti", "carpma", "dev"]  # static/js/fx.js ile aynı
_EMOJI = re.compile(rf"(?=.*[{_PICTO}])[{_PICTO}0-9#*\u200d\ufe0f\U000e0020-\U000e007f]{{1,16}}")


watch = []  # mesaj yazılınca, değişince, silinince ya da tepki alınca çağrılır: fn(kanal, mesaj kimliği) (bkz. bridge.py)
heard = []  # bir insan sunucuya mesaj yazınca çağrılır: fn(kanal, mesaj) (bkz. bots.py)
WHISPER = "Fısıltı gönderdi"  # bildirimde ve yanıtta metin görünmez, kişi sohbette kendi açar


# ── Ortak parçalar (dms, games, voice, community de kullanır) ─────────────
def viewers(ch) -> set[int]:
    """Kanalı görebilen herkes (çevrimdışı olanlar dahil), tek sorguda."""
    if ch["server_id"] is None:
        return {r[0] for r in db.rows("SELECT user_id FROM channel_members WHERE channel_id=?", ch["id"])}
    if ch["view_roles"] == "[]":
        return {r[0] for r in db.rows("SELECT user_id FROM members WHERE server_id=?", ch["server_id"])}
    return {r[0] for r in db.rows("""
        SELECT owner_id FROM servers WHERE id=?1 AND owner_id<>0
        UNION SELECT user_id FROM member_roles WHERE server_id=?1 AND (role_id IN (SELECT value FROM json_each(?2))
          OR role_id IN (SELECT id FROM roles WHERE server_id=?1 AND perms & ?3))
        UNION SELECT m.user_id FROM members m JOIN roles r ON r.server_id=m.server_id AND r.is_default=1 AND r.perms & ?3
          WHERE m.server_id=?1""", ch["server_id"], ch["view_roles"], core.ADMIN)}


def gate(channel_id: int, uid: int, content=""):
    """Kanala yeni bir şey yazabilir mi: yetki, hız sınırı, yavaş mod ve otomatik koruma. (kanal, yetkiler)"""
    ch, p = core.channel(channel_id, uid, SEND)
    if ch["slowmode"] and not p & MANAGE_MESSAGES:
        since = now() - ch["slowmode"] * 1000
        last = db.val("SELECT max(id) FROM messages WHERE channel_id=? AND id>? AND author_id=? AND kind<>'system'",
                      ch["id"], core.id_at(since), uid)
        if last:
            fail(429, f"Yavaş mod açık. {max(1, (core.id_time(last) - since + 999) // 1000)} saniye sonra yazabilirsin.")
    limit(f"msg:{uid}", 10, 8)
    automod.check(ch, uid, p, content)
    return ch, p


def find(message_id: int, uid: int, act: bool = False):
    """Görülebilen mesaj: (mesaj, kanal, yetkiler). act: tepki/oy gibi eylemlerde susturma ve engel de denetlenir."""
    m = db.one("SELECT * FROM messages WHERE id=?", message_id)
    if not m or not (ch := db.one("SELECT * FROM channels WHERE id=?", m["channel_id"])) or not core.can_view(ch, uid):
        fail(404, "Mesaj bulunamadı.")
    # Salt okunur kanalda da tepki ve oy verilebilir; bu yüzden kanalın değil sunucunun yazma yetkisine bakılır
    if act and ch["server_id"]:
        core.need(ch["server_id"], uid, SEND)
    ch, p = core.channel(ch["id"], uid, SEND if act and not ch["server_id"] else 0)
    return m, ch, p


def publish_update(ch, message_id: int) -> dict:
    msg = views.message(message_id)
    hub.push(hub.channel_users(ch), "message_update", msg)
    _tell(ch, message_id)
    return msg


def _tell(ch, message_id: int):
    for fn in watch:
        fn(ch, message_id)


def _pinged(ch, author_id: int, content: str, reply) -> dict[int, str]:
    """Bahsedilen ya da yanıtlanan ve kanalı görebilen kişiler: {kişi: "mention"|"reply"}"""
    plain, out = _CODE.sub("", content), {}
    if reply and reply["author_id"] and reply["kind"] != "system":
        out[reply["author_id"]] = "reply"
    for uid in re.findall(r"<@(\d{1,16})>", plain):
        out[int(uid)] = "mention"
    roles = [int(r) for r in re.findall(r"<@&(\d{1,16})>", plain)]
    if roles and ch["server_id"]:
        for r in db.rows("SELECT user_id FROM member_roles WHERE server_id=? AND role_id IN (SELECT value FROM json_each(?))",
                         ch["server_id"], json.dumps(roles)):
            out[r[0]] = "mention"
    every = set(_EVERYONE.findall(plain))
    if every and (ch["server_id"] is None or core.perms(ch["server_id"], author_id) & MENTION_ALL):
        for uid in viewers(ch):
            if "everyone" in every or (uid in hub.conns and views.user(uid)["status"] != "offline"):
                out[uid] = "mention"
    out.pop(author_id, None)
    return {u: out[u] for u in out.keys() & viewers(ch) - hub.bots.keys()} if out else out  # botlara sayaç ve bildirim yazılmaz


def _where(ch) -> str:
    if ch["server_id"]:
        return f"#{ch['name']}, {db.val('SELECT name FROM servers WHERE id=?', ch['server_id'])}"
    return ch["name"] or ("Grup sohbeti" if ch["kind"] == "group" else "Özel mesaj")


def create(ch, author_id, content, kind="text", meta=None, attachments=(), reply_to=None, thread_id=None, nonce=None) -> dict:
    """Bütün mesaj türlerinin tek yazma noktası. Yetki denetimi çağırana aittir (bkz. gate)."""
    reply = None
    if reply_to:
        reply = db.one("SELECT * FROM messages WHERE id=? AND channel_id=?", reply_to, ch["id"])
        if not reply:
            fail(404, "Yanıtladığın mesaj silinmiş.")
    if thread_id and not db.one("SELECT 1 FROM messages WHERE id=? AND channel_id=? AND thread_id IS NULL AND kind<>'system'", thread_id, ch["id"]):
        fail(404, "Konu bulunamadı.")
    mid, private, personal, human = new_id(), ch["server_id"] is None, author_id and kind != "system", author_id not in hub.bots
    pinged, badge, reopened, counts = {}, set(), [], {}
    if personal:
        pinged = _pinged(ch, author_id, content, reply)
        badge = (viewers(ch) - {author_id}) if private else set(pinged)
        if badge:
            badge -= {r[0] for r in db.rows("""SELECT target_id FROM relations WHERE user_id=?1 AND kind='blocked'
                                               UNION SELECT user_id FROM relations WHERE target_id=?1 AND kind='blocked'""", author_id)}
    with db.tx():
        db.insert("messages", id=mid, channel_id=ch["id"], author_id=author_id, content=content, kind=kind, reply_to=reply_to,
                  thread_id=thread_id, attachments=json.dumps(list(attachments), ensure_ascii=False), meta=json.dumps(meta or {}, ensure_ascii=False))
        if not thread_id:
            db.update("channels", ch["id"], last_message_id=mid)
        if private:
            reopened = [r[0] for r in db.rows("SELECT user_id FROM channel_members WHERE channel_id=? AND closed=1", ch["id"])]
            db.run("UPDATE channel_members SET closed=0 WHERE channel_id=? AND closed=1", ch["id"])
        for uid in badge:
            counts[uid] = db.val("""INSERT INTO reads VALUES(?1, ?2, coalesce(
                    (SELECT max(0, (joined_at-?4)*1024) FROM members WHERE server_id=?3 AND user_id=?1), 0), 1)
                ON CONFLICT DO UPDATE SET mentions=mentions+1 RETURNING mentions""", uid, ch["id"], ch["server_id"], core.EPOCH)
    if reopened:
        fresh = db.one("SELECT * FROM channels WHERE id=?", ch["id"])
        for uid in reopened:
            hub.push([uid], "channel_create", views.channel(fresh, uid))
    msg = views.message(mid)
    hub.push(hub.channel_users(ch), "message", {"message": msg, "nonce": nonce, "server_id": ch["server_id"]})
    for uid, n in counts.items():
        hub.push([uid], "mention", {"channel_id": ch["id"], "mentions": n})
    if author_id and not thread_id and human:
        _mark_read(ch["id"], author_id, mid)
    if ch["kind"] != "dm":  # birebir sohbette sayaç yeter, gelen kutusunu doldurmayalım
        preview = WHISPER if (meta or {}).get("effect") == "fisilti" else content[:200] or ("Sesli mesaj" if kind == "voice" else "Dosya gönderdi")
        data = {"server_id": ch["server_id"], "channel_id": ch["id"], "message_id": mid, "thread_id": thread_id, "text": preview,
                "where": _where(ch) if pinged else ""} | ({"silent": True} if (meta or {}).get("silent") else {})
        for uid in pinged.keys() & badge:
            social.notify(uid, pinged[uid], author_id, data)
    if personal and ch["server_id"] and human:
        community.award_xp(ch["server_id"], author_id, ch)
    if personal and human:
        progress.on_message(ch, author_id)
        for fn in heard if ch["server_id"] else ():
            fn(ch, msg)
    _tell(ch, mid)
    return msg


def system_message(ch, content, meta, author_id=None) -> dict:
    return create(ch, author_id, content, "system", meta)


def _mark_read(channel_id: int, uid: int, upto: int):
    """Okundu işaretini ileri taşır (asla geri almaz); sona gelindiyse bahsetme sayacını sıfırlar."""
    ch = db.one("SELECT * FROM channels WHERE id=?", channel_id)
    old, demo = views._read_state(ch, uid), ch["server_id"] in hub.demo
    if demo:
        hub.looked[ch["id"]] = now()
    last = max(old["last_read_id"], min(upto, ch["last_message_id"]))
    state = {"last_read_id": last, "mentions": 0 if last >= ch["last_message_id"] else old["mentions"]}
    if state != old:
        with db.quiet() if demo else nullcontext():  # bot sohbetini okumak yedek yükletmesin
            db.run("INSERT OR REPLACE INTO reads(user_id, channel_id, last_id, mentions) VALUES(?,?,?,?)", uid, ch["id"], last, state["mentions"])
        hub.push([uid], "read", {"channel_id": ch["id"], **state})
        if ch["server_id"] is None and last > old["last_read_id"] and views.receipts(db.one("SELECT settings FROM users WHERE id=?", uid)):
            hub.push(hub.channel_users(ch), "dm_read", {"channel_id": ch["id"], "user_id": uid, "last_read_id": last}, skip=uid)
    return state


# ── Geçmiş ve yazma ───────────────────────────────────────────────────────
@api.get("/channels/{channel_id}/messages")
async def history(channel_id: int, me: Me, before: int | None = None, after: int | None = None, around: int | None = None,
                  limit: int = 50, thread: int | None = None):
    ch, _ = core.channel(channel_id, me["id"])
    n = max(1, min(limit, 100))
    # "+channel_id": konu sorgusunda planlayıcı konu dizinini kullansın
    where, args = ("thread_id=? AND +channel_id=?", (thread, ch["id"])) if thread else ("channel_id=? AND thread_id IS NULL", (ch["id"],))

    def older(op, id_, count):
        found = db.rows(f"SELECT * FROM messages WHERE {where} AND id{op}? ORDER BY id DESC LIMIT ?", *args, id_, count + 1)
        return found[:count][::-1], len(found) > count

    def newer(op, id_, count):
        found = db.rows(f"SELECT * FROM messages WHERE {where} AND id{op}? ORDER BY id LIMIT ?", *args, id_, count + 1)
        return found[:count], len(found) > count

    if around is not None:
        old, more_before = older("<", around, n // 2)
        new, more_after = newer(">=", around, n - n // 2)
        found = old + new
    elif after is not None:
        found, more_after = newer(">", after, n)
        more_before = bool(older("<=", after, 1)[0])
    else:
        found, more_before = older("<", before if before is not None else 1 << 62, n)
        more_after = before is not None and bool(newer(">=", before, 1)[0])
    return {"messages": views.messages(found), "more_before": more_before, "more_after": more_after}


class Attachment(BaseModel):
    url: str
    w: int | None = Field(None, ge=1, le=10_000)
    h: int | None = Field(None, ge=1, le=10_000)


class Voice(BaseModel):
    duration: float = Field(ge=0, le=3600, allow_inf_nan=False)
    wave: list[Annotated[int, Field(ge=0, le=100)]] = Field(max_length=64)


class NewMessage(BaseModel):
    content: str = ""
    reply_to: int | None = None
    thread_id: int | None = None
    attachments: list[Attachment] = Field([], max_length=10)
    nonce: str | int | None = None
    voice: Voice | None = None
    effect: Effect | None = None
    silent: bool = False  # /sessiz: sayaç artar, bildirim ve ses çıkmaz
    draft: bool = False  # yazma kutusundan gidiyor: bekleyen taslağı da bitirir


def _attachments(items: list[Attachment], uid: int, kinds) -> list[dict]:
    out = []
    for a in items:
        url = core.asset(a.url, uid, kinds) or fail(422, "Ek bulunamadı.")
        up = db.one("SELECT name, size, type FROM uploads WHERE id=?", url.removeprefix("/uploads/"))
        out.append({"url": url, **dict(up), **a.model_dump(include={"w", "h"}, exclude_none=True)})
    return out


@api.post("/channels/{channel_id}/messages")
async def send(channel_id: int, body: NewMessage, me: Me):
    content = text(body.content, 4000, "Mesaj", required=False)
    if not content and not body.attachments:
        fail(422, "Mesaj boş olamaz.")
    if body.voice and len(body.attachments) != 1:
        fail(422, "Sesli mesajda tek bir ses kaydı olmalı.")
    if len(str(body.nonce)) > 64:
        fail(422, "Gönderilen bilgi eksik ya da hatalı.")
    key = f"{me['id']}:{channel_id}:{body.nonce}"
    if body.nonce and (saved := db.one("SELECT m.* FROM sent s JOIN messages m ON m.id=s.message_id WHERE s.key=?", key)):
        if body.draft:
            drafts.drop(me["id"], channel_id, body.thread_id)
        return views.message(saved)  # yanıtı yolda kaybolan isteğin tekrarı
    ch, p = gate(channel_id, me["id"], content)
    if body.attachments and not p & ATTACH:
        fail(403, "Bu kanalda dosya gönderme yetkin yok.")
    files = _attachments(body.attachments, me["id"], ("audio/",) if body.voice else ("",))
    if body.effect:
        limit(f"effect:{me['id']}", 6, 60)  # ekranı kaplayan efekt yağmuru olmasın
    meta = (body.voice.model_dump() if body.voice else {}) | ({"effect": body.effect} if body.effect else {}) | ({"silent": True} if body.silent else {})
    msg = create(ch, me["id"], content, "voice" if body.voice else "text", meta,
                 files, body.reply_to, body.thread_id, body.nonce)
    if body.nonce:
        db.run("INSERT OR REPLACE INTO sent VALUES(?,?)", key, msg["id"])
    if body.draft:
        drafts.drop(me["id"], ch["id"], body.thread_id)
    return msg


class Edit(BaseModel):
    content: str


@api.patch("/messages/{message_id}")
async def edit(message_id: int, body: Edit, me: Me):
    m, ch, p = find(message_id, me["id"], act=True)
    if m["author_id"] != me["id"] or m["kind"] != "text":
        fail(403, "Yalnızca kendi yazdığın mesajları düzenleyebilirsin.")
    limit(f"edit:{me['id']}", 20, 30)
    content = text(body.content, 4000, "Mesaj", required=m["attachments"] == "[]")
    if content == m["content"]:
        return views.message(m)
    automod.check(ch, me["id"], p, content, fresh=False)
    with db.tx():
        db.insert("message_edits", message_id=m["id"], content=m["content"], at=m["edited_at"] or core.id_time(m["id"]))
        db.update("messages", m["id"], content=content, edited_at=now())
    return publish_update(ch, m["id"])


@api.get("/messages/{message_id}/edits")
async def edits(message_id: int, me: Me):
    m, _, _ = find(message_id, me["id"])
    return [{"content": r["content"], "at": r["at"]} for r in db.rows("SELECT * FROM message_edits WHERE message_id=? ORDER BY rowid", m["id"])]


@api.delete("/messages/{message_id}")
async def delete(message_id: int, me: Me):
    m, ch, p = find(message_id, me["id"])
    if not p & MANAGE_MESSAGES and (m["author_id"] != me["id"] or m["kind"] == "system"):
        fail(403, "Bu mesajı silme yetkin yok.")
    erase(ch, m, me["id"])
    return {"ok": True}


def erase(ch, m, actor: int | None = None):
    """Mesajı konusundaki yanıtlarla siler ve yayınlar. actor boşsa zamanı dolduğu için siliniyordur."""
    files = [r[0] for r in db.rows("SELECT attachments FROM messages WHERE (id=?1 OR thread_id=?1) AND attachments<>'[]'", m["id"])]
    with db.tx():
        db.run("DELETE FROM messages WHERE id=?1 OR thread_id=?1", m["id"])
        if not m["thread_id"]:  # silinen son mesaj kanalı sonsuza dek okunmamış göstermesin
            db.run("""UPDATE channels SET last_message_id=coalesce((SELECT max(id) FROM messages WHERE channel_id=?1 AND thread_id IS NULL), 0)
                      WHERE id=?1""", ch["id"])
        left = [] if ch["server_id"] or m["kind"] == "system" else db.rows(  # özel sohbette her mesaj sayacı bir artırmıştı
            """UPDATE reads SET mentions=mentions-1 WHERE channel_id=? AND last_id<? AND user_id<>? AND mentions>0
               RETURNING user_id, mentions""", ch["id"], m["id"], m["author_id"])
        if ch["server_id"] and actor and m["author_id"] != actor:
            core.audit(ch["server_id"], actor, "message_delete", f"#{ch['name']}: {views.user(m['author_id'])['name']}")
    hub.push(hub.channel_users(ch), "message_delete", {"id": m["id"], "channel_id": ch["id"], "thread_id": m["thread_id"],
             "last_message_id": db.val("SELECT last_message_id FROM channels WHERE id=?", ch["id"])})
    for r in left:
        hub.push([r["user_id"]], "mention", {"channel_id": ch["id"], "mentions": r["mentions"]})
    storage.release(*files)
    _tell(ch, m["id"])


# ── Kendini silen ses kanalı sohbeti ──────────────────────────────────────
def expire_minutes(channel_id: int) -> int:
    return db.val("SELECT minutes FROM ephemeral WHERE channel_id=?", channel_id) or 0


def set_expire(channel_id: int, minutes: int):
    if minutes:
        db.run("INSERT INTO ephemeral VALUES(?1,?2,?3) ON CONFLICT DO UPDATE SET minutes=?2", channel_id, minutes, new_id())  # açılmadan önce yazılanlar durur
    else:
        db.run("DELETE FROM ephemeral WHERE channel_id=?", channel_id)


def expire():
    """Dakikada bir çağrılır (community.tick). Sabitlenen mesaj silinmez."""
    for e in db.rows("SELECT e.*, c.* FROM ephemeral e JOIN channels c ON c.id=e.channel_id"):
        for m in db.rows("SELECT * FROM messages WHERE channel_id=? AND id BETWEEN ? AND ? AND pinned=0 ORDER BY id LIMIT 500",
                         e["channel_id"], e["since"], core.id_at(now() - e["minutes"] * 60_000)):
            erase(e, m)


# ── Tepki ve sabitleme ────────────────────────────────────────────────────
def _push_reactions(ch, message_id: int):
    m = views.message(message_id)
    reactions = m["reactions"]
    hub.push(hub.channel_users(ch), "reaction", {"message_id": message_id, "channel_id": ch["id"], "reactions": reactions} | ({"emojis": m["emojis"]} if "emojis" in m else {}))
    _tell(ch, message_id)
    return {"reactions": reactions}


def valid_emoji(emoji: str, uid: int) -> bool:
    """Unicode emoji ya da kişinin üye olduğu bir sunucunun emojisi."""
    custom = _CUSTOM_EMOJI.fullmatch(emoji)
    if not custom:
        return bool(_EMOJI.fullmatch(emoji))
    return bool(db.one("""SELECT 1 FROM emojis e JOIN members m ON m.server_id=e.server_id AND m.user_id=?
                          WHERE e.id=? AND e.name=?""", uid, int(custom[2]), custom[1]))


@api.put("/messages/{message_id}/reactions/{emoji}")
async def react(message_id: int, emoji: str, me: Me):
    m, ch, _ = find(message_id, me["id"], act=True)
    limit(f"react:{me['id']}", 30, 10)
    used = {r[0] for r in db.rows("SELECT DISTINCT emoji FROM reactions WHERE message_id=?", m["id"])}
    if emoji not in used:
        if not valid_emoji(emoji, me["id"]):
            fail(422, "Geçersiz emoji.")
        if len(used) >= 20:
            fail(409, "Bir mesaja en fazla 20 farklı tepki verilebilir.")
    db.run("INSERT OR IGNORE INTO reactions(message_id, emoji, user_id, at) VALUES(?,?,?,?)", m["id"], emoji, me["id"], now())
    return _push_reactions(ch, m["id"])


@api.delete("/messages/{message_id}/reactions/{emoji}")
async def unreact(message_id: int, emoji: str, me: Me):
    m, ch, _ = find(message_id, me["id"])
    limit(f"react:{me['id']}", 30, 10)
    db.run("DELETE FROM reactions WHERE message_id=? AND emoji=? AND user_id=?", m["id"], emoji, me["id"])
    return _push_reactions(ch, m["id"])


def _pinnable(message_id: int, me):
    m, ch, p = find(message_id, me["id"], act=True)
    if ch["server_id"] and not p & MANAGE_MESSAGES:
        fail(403, "Mesaj sabitleme yetkin yok.")
    if m["kind"] == "system":
        fail(422, "Sistem mesajları sabitlenemez.")
    limit(f"pin:{me['id']}", 10, 30)
    return m, ch


@api.put("/messages/{message_id}/pin")
async def pin(message_id: int, me: Me):
    m, ch = _pinnable(message_id, me)
    if m["pinned"]:
        return views.message(m)
    if db.val("SELECT count(*) FROM messages WHERE channel_id=? AND pinned=1", ch["id"]) >= 50:
        fail(409, "Bir kanalda en fazla 50 sabit mesaj olabilir.")
    db.update("messages", m["id"], pinned=1)
    msg = publish_update(ch, m["id"])
    system_message(ch, f"{me['name']} bir mesajı sabitledi.", {"event": "pin", "message_id": m["id"]}, me["id"])
    return msg


@api.delete("/messages/{message_id}/pin")
async def unpin(message_id: int, me: Me):
    m, ch = _pinnable(message_id, me)
    db.update("messages", m["id"], pinned=0)
    return publish_update(ch, m["id"])


@api.get("/channels/{channel_id}/pins")
async def pins(channel_id: int, me: Me):
    ch, _ = core.channel(channel_id, me["id"])
    return views.messages(db.rows("SELECT * FROM messages WHERE channel_id=? AND pinned=1 ORDER BY id DESC", ch["id"]))


# ── Okundu ve yazıyor ─────────────────────────────────────────────────────
class Read(BaseModel):
    message_id: int


@api.post("/channels/{channel_id}/read")
async def read(channel_id: int, body: Read, me: Me):
    ch, _ = core.channel(channel_id, me["id"])
    return _mark_read(ch["id"], me["id"], body.message_id)


@api.post("/servers/{server_id}/read")
async def read_all(server_id: int, me: Me):
    if not core.member(server_id, me["id"]):
        fail(404, "Sunucu bulunamadı.")
    with db.tx():
        for ch in _visible(me["id"], server_id):
            _mark_read(ch["id"], me["id"], ch["last_message_id"])
    return {"ok": True}


@on("typing")
def typing(c, d):
    ch, _ = core.channel(int(d["channel_id"]), c.uid, SEND)
    thread = d.get("thread_id")
    hub.push(hub.channel_users(ch), "typing", {"channel_id": ch["id"], "thread_id": int(thread) if thread else None, "user": views.user(c.uid)}, skip=c.uid)


# ── Arama ─────────────────────────────────────────────────────────────────
def _visible(uid: int, server_id: int | None = None):
    """Kişinin görebildiği kanallar; server_id yoksa bütün sunucuları ve özel sohbetleri."""
    found = db.rows("SELECT c.* FROM channels c JOIN members m ON m.server_id=c.server_id AND m.user_id=?1 WHERE ?2 IS NULL OR c.server_id=?2",
                    uid, server_id)
    found = [c for c in found if c["view_roles"] == "[]" or core.can_view(c, uid)]
    if server_id is None:
        found += db.rows("SELECT c.* FROM channels c JOIN channel_members m ON m.channel_id=c.id WHERE m.user_id=?", uid)
    return found


_HAS = {
    "image": "EXISTS(SELECT 1 FROM json_each(m.attachments) a WHERE json_extract(a.value, '$.type') LIKE 'image/%')",
    "file": "m.kind<>'voice' AND EXISTS(SELECT 1 FROM json_each(m.attachments) a WHERE json_extract(a.value, '$.type') NOT LIKE 'image/%')",
    "link": "(m.content LIKE '%http://%' OR m.content LIKE '%https://%')",
    "voice": "m.kind='voice'",
}


@api.get("/search")
async def search(me: Me, q: str = Query("", max_length=200), server_id: int | None = None, channel_id: int | None = None,
                 author: int | None = Query(None, alias="from"), has: Literal["image", "file", "link", "voice"] | None = None,
                 before: int | None = None):
    limit(f"search:{me['id']}", 30, 30)
    if channel_id:
        channels = [core.channel(channel_id, me["id"])[0]]
    elif server_id and not core.member(server_id, me["id"]):
        fail(404, "Sunucu bulunamadı.")
    else:
        channels = _visible(me["id"], server_id)
    words = re.findall(r"\w+", q)
    if (q.strip() and not words) or not (words or author or has):
        return {"messages": [], "more": False}
    where, args = ["m.kind<>'system'", "m.channel_id IN (SELECT value FROM json_each(?))"], [json.dumps([c["id"] for c in channels])]
    source = "messages m"
    if words:
        # Her kelime tırnaklı: FTS işleçleri (AND, NEAR, -, *) kullanıcı girdisinden gelemez
        source = "messages_fts f CROSS JOIN messages m ON m.id=f.rowid"
        where.append("messages_fts MATCH ?")
        args.append(" ".join(f'"{w}"' for w in words) + "*")
    if author:
        where.append("m.author_id=?")
        args.append(author)
    if before:
        where.append("f.rowid<?" if words else "m.id<?")
        args.append(before)
    if has:
        where.append(_HAS[has])
    found = db.rows(f"SELECT m.* FROM {source} WHERE {' AND '.join(where)} ORDER BY {'f.rowid' if words else 'm.id'} DESC LIMIT 26", *args)
    return {"messages": views.messages(found[:25]), "more": len(found) > 25}


# ── Anket ve zar ──────────────────────────────────────────────────────────
class Poll(BaseModel):
    question: str
    options: list[str] = Field(min_length=2, max_length=10)
    multi: bool = False
    hours: float | None = Field(None, gt=0, le=24 * 30, allow_inf_nan=False)


@api.post("/channels/{channel_id}/polls")
async def poll(channel_id: int, body: Poll, me: Me):
    question = text(body.question, 300, "Soru")
    options = [text(o, 100, "Seçenek") for o in body.options]
    if len({o.casefold() for o in options}) < len(options):
        fail(422, "Seçenekler birbirinden farklı olmalı.")
    ch, _ = gate(channel_id, me["id"], "\n".join([question, *options]))
    return create(ch, me["id"], question, "poll", {"question": question, "options": options, "multi": body.multi,
                                                   "closes_at": now() + int(body.hours * 3600_000) if body.hours else None, "closed": False})


def _open_poll(message_id: int, uid: int):
    m, ch, p = find(message_id, uid, act=True)
    if m["kind"] != "poll":
        fail(422, "Bu mesaj bir anket değil.")
    meta = json.loads(m["meta"])
    if meta["closed"] or (meta["closes_at"] and meta["closes_at"] <= now()):
        fail(409, "Bu anket kapandı.")
    return m, ch, p, meta


class Vote(BaseModel):
    options: list[int] = Field(max_length=10)


@api.put("/messages/{message_id}/vote")
async def vote(message_id: int, body: Vote, me: Me):
    m, ch, _, meta = _open_poll(message_id, me["id"])
    chosen = set(body.options)
    if not all(0 <= o < len(meta["options"]) for o in chosen) or (len(chosen) > 1 and not meta["multi"]):
        fail(422, "Geçersiz seçim.")
    limit(f"vote:{me['id']}", 20, 10)
    with db.tx():
        db.run("DELETE FROM poll_votes WHERE message_id=? AND user_id=?", m["id"], me["id"])
        for o in chosen:
            db.insert("poll_votes", message_id=m["id"], user_id=me["id"], option=o)
    return publish_update(ch, m["id"])


@api.post("/messages/{message_id}/close-poll")
async def close_poll(message_id: int, me: Me):
    m, ch, p, meta = _open_poll(message_id, me["id"])
    if m["author_id"] != me["id"] and not p & MANAGE_MESSAGES:
        fail(403, "Bu anketi yalnızca açan kişi ya da bir yetkili kapatabilir.")
    db.update("messages", m["id"], meta=json.dumps(meta | {"closed": True}, ensure_ascii=False))
    return publish_update(ch, m["id"])


class Roll(BaseModel):
    type: Literal["dice", "coin"]
    sides: int = Field(6, ge=2, le=1000)


@api.post("/channels/{channel_id}/roll")
async def roll(channel_id: int, body: Roll, me: Me):
    ch, _ = gate(channel_id, me["id"])
    if body.type == "coin":
        result = secrets.choice(("yazi", "tura"))
        return create(ch, me["id"], f"Yazı tura attı: {'yazı' if result == 'yazi' else 'tura'}", "roll", {"type": "coin", "sides": 2, "result": result})
    result = secrets.randbelow(body.sides) + 1
    return create(ch, me["id"], f"{body.sides} yüzlü zar attı: {result}", "roll", {"type": "dice", "sides": body.sides, "result": result})
