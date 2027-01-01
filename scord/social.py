"""Profil, arkadaşlar, akış, hikayeler ve bildirimler."""
import json
import re
from datetime import date, datetime, timedelta, timezone
from typing import Annotated, Literal

from fastapi import APIRouter, Path
from pydantic import BaseModel, Field

from . import auth, db, eklentiler, focus, hub, progress, views, voice, ws
from .core import Me, asset, blocked_between, color, fail, id_time, limit, new_id, now, text

api = APIRouter(prefix="/api")
voice.register()
from . import nerede  # noqa: E402  (ws ve voice yüklendikten sonra)

Id = Annotated[int, Path(ge=0, lt=1 << 53)]
Before = Annotated[int, Field(ge=0, lt=1 << 53)]
PAGE = 20
NOTIFICATIONS_KEPT = 200
STORY_MS = 86400_000
TURKEY = timezone(timedelta(hours=3))


def _marks(items) -> str:
    return ",".join("?" * len(items))


def _cards(ids) -> dict[int, dict]:
    ids = list(set(ids))
    return {u["id"]: views.user(u) for u in db.rows(f"SELECT * FROM users WHERE id IN ({_marks(ids)})", *ids)}


def _row(uid: int):
    return db.one("SELECT * FROM users WHERE id=?", uid) or fail(404, "Kullanıcı bulunamadı.")


def _kind(uid: int, target: int) -> str | None:
    return db.val("SELECT kind FROM relations WHERE user_id=? AND target_id=?", uid, target)


def no_bot(uid: int, message: str):
    if uid in hub.bots:
        fail(403, message)


def friends(uid: int) -> list[int]:
    return [r[0] for r in db.rows("SELECT target_id FROM relations WHERE user_id=? AND kind='friend'", uid)]


# ── Bildirimler ───────────────────────────────────────────────────────────
def notify(user_id: int, kind: str, actor_id: int | None, data: dict | None = None):
    """Bildirimi kaydeder ve gönderir. db.tx() içinden de çağrılabilir."""
    data = data or {}
    if user_id in hub.bots or actor_id == user_id or (actor_id and blocked_between(user_id, actor_id)):
        return
    if kind in ("wave", "post_like", "follow", "post_repost") and db.one(
            "SELECT 1 FROM notifications WHERE user_id=? AND actor_id=? AND kind=? AND seen=0 AND json_extract(data,'$.post_id') IS ?",
            user_id, actor_id, kind, data.get("post_id")):
        return
    nid = new_id()
    db.insert("notifications", id=nid, user_id=user_id, kind=kind, actor_id=actor_id, data=json.dumps(data, ensure_ascii=False))
    db.run("""DELETE FROM notifications WHERE user_id=?1 AND id<=
              (SELECT id FROM notifications WHERE user_id=?1 ORDER BY id DESC LIMIT 1 OFFSET ?2)""", user_id, NOTIFICATIONS_KEPT)
    if user_id in hub.conns:
        hub.push([user_id], "notification", views.notification(db.one("SELECT * FROM notifications WHERE id=?", nid)))


FILTERS = {"mention": ("mention", "reply", "post_mention", "post_reply"),
           "social": ("friend_request", "friend_accept", "wave", "post_like", "post_comment", "story_reaction", "follow", "post_repost", "post_quote")}


@api.get("/notifications")
async def notifications(me: Me, before: Before = (1 << 53) - 1, only: Literal["mention", "social", "other"] | None = None):
    kinds = FILTERS.get(only) or sum(FILTERS.values(), ()) if only else ()
    where = f"AND kind {'NOT ' if only == 'other' else ''}IN ({_marks(kinds)})" if only else ""
    rs = db.rows(f"SELECT * FROM notifications WHERE user_id=? AND id<? {where} ORDER BY id DESC LIMIT 31", me["id"], before, *kinds)
    return {"items": [views.notification(n) for n in rs[:30]], "more": len(rs) > 30}


@api.post("/notifications/seen")
async def notifications_seen(me: Me):
    db.run("UPDATE notifications SET seen=1 WHERE user_id=? AND seen=0", me["id"])
    hub.push([me["id"]], "seen")
    return {"ok": True}


@api.delete("/notifications/{notification_id}")
async def drop_notification(notification_id: Id, me: Me):
    db.run("DELETE FROM notifications WHERE id=? AND user_id=?", notification_id, me["id"])
    return {"ok": True}


@api.delete("/notifications")
async def clear_notifications(me: Me):
    db.run("DELETE FROM notifications WHERE user_id=?", me["id"])
    hub.push([me["id"]], "seen")
    return {"ok": True}


# ── Hesabım ───────────────────────────────────────────────────────────────
class Custom(BaseModel):
    emoji: str = ""
    text: str = ""


class Activity(BaseModel):
    type: str
    name: str
    details: str = ""


class MePatch(BaseModel):
    name: str = ""
    avatar: str | None = None
    banner: str | None = None
    accent: str = ""
    bio: str = ""
    pronouns: str = ""
    birthday: str = ""
    status: Literal["online", "idle", "dnd", "invisible"] = "online"
    custom: Custom = Custom()
    activity: Activity | None = None
    dm_policy: Literal["everyone", "friends"] = "everyone"
    settings: dict = {}


def _birthday(value: str) -> str:
    try:
        return value and datetime.strptime(f"2000-{value}", "%Y-%m-%d").strftime("%m-%d")
    except ValueError:
        fail(422, "Geçersiz doğum günü.")


def _depth(value) -> int:
    items = value.values() if isinstance(value, dict) else value if isinstance(value, list) else ()
    return 1 + max(map(_depth, items), default=0)


@api.patch("/me")
async def patch_me(body: MePatch, me: Me):
    uid, sent = me["id"], body.model_fields_set
    limit(f"me:{uid}", 60, 60)
    cols = {}
    if "name" in sent:
        cols["name"] = text(body.name, 32, "Görünen ad")
    for field in sent & {"avatar", "banner"}:
        value = getattr(body, field)
        cols[field] = value if value and value == me[field] else asset(value, uid, ready={"avatar": "avatar", "banner": "kapak"}[field])
    if "accent" in sent:
        cols["accent"] = color(body.accent)
    if "bio" in sent:
        cols["bio"] = text(body.bio, 500, "Hakkında", required=False)
    if "pronouns" in sent:
        cols["pronouns"] = text(body.pronouns, 32, "Zamirler", required=False)
    if "birthday" in sent:
        cols["birthday"] = _birthday(body.birthday)
    if "custom" in sent:
        cols["custom_emoji"] = text(body.custom.emoji, 64, "Emoji", required=False)
        cols["custom_text"] = text(body.custom.text, 128, "Durum mesajı", required=False)
    for field in sent & {"status", "dm_policy"}:
        cols[field] = getattr(body, field)
    if "status" in sent:
        focus.forget(uid)
    if "settings" in sent:
        try:
            if _depth(body.settings) > 10:
                raise ValueError
            cols["settings"] = json.dumps(json.loads(me["settings"]) | body.settings, ensure_ascii=False, allow_nan=False)
        except (ValueError, RecursionError):  # NaN ya da çok derin veri kaydedilirse yanıta çevrilemez, hesap bir daha açılamaz
            fail(422, "Geçersiz tercih.")
        if len(cols["settings"].encode()) > 32 * 1024:
            fail(422, "Tercihler çok fazla yer kaplıyor.")
    if "activity" in sent:
        if body.activity:
            if not re.fullmatch(r"[a-z]{2,16}", body.activity.type) or body.activity.type == "voice":
                fail(422, "Geçersiz etkinlik.")
            entry = {"type": body.activity.type, "name": text(body.activity.name, 64, "Etkinlik"), "details": text(body.activity.details, 64, "Ayrıntı", False)}
            old = voice.manual.get(uid)  # yalnızca ayrıntısı değişen etkinliğin süresi baştan başlamaz
            entry["since"] = old["since"] if old and (old["type"], old["name"]) == (entry["type"], entry["name"]) else now()
            if uid in hub.conns:  # çevrimdışıyken yazılanı silecek bir kapanış olayı gelmez
                voice.manual[uid] = entry
        else:
            voice.manual.pop(uid, None)
    db.update("users", uid, **cols)
    result = views.me(_row(uid))
    hub.push([uid], "me_update", result)
    if sent & {"name", "avatar", "accent", "custom", "status", "activity"}:
        ws.announce(uid)
    elif "whereabouts" in body.settings:
        nerede.sync(uid)
    return result


class Password(BaseModel):
    password: str


@api.delete("/me")
async def delete_me(body: Password, me: Me):
    uid = me["id"]
    limit(f"pw:{uid}", 6, 300)
    if not await auth.check_password(body.password, me["pass"]):
        fail(403, "Parola yanlış.")
    owned = [r["name"] for r in db.rows("SELECT name FROM servers WHERE owner_id=? LIMIT 5", uid)]
    if owned:
        fail(409, f"Önce sahibi olduğun sunucuları sil ya da devret: {', '.join(owned)}.")
    voice.drop_user(uid)
    servers = [r[0] for r in db.rows("SELECT server_id FROM members WHERE user_id=?", uid)]
    related = [r[0] for r in db.rows("SELECT user_id FROM relations WHERE target_id=? AND kind<>'blocked'", uid)]
    chats = [r[0] for r in db.rows("SELECT channel_id FROM channel_members WHERE user_id=?", uid)]
    with db.tx():
        # Karşı tarafın yazışması silinmez; tek kişi kalan sohbet, eski adı taşıyan bir gruba dönüşür.
        db.run(f"""UPDATE channels SET kind='group', name=?, dm_key=NULL WHERE kind='dm' AND id IN ({_marks(chats)})""", me["name"], *chats)
        db.run("DELETE FROM users WHERE id=?", uid)
        db.run("""UPDATE channels SET owner_id=(SELECT min(user_id) FROM channel_members WHERE channel_id=channels.id)
                  WHERE owner_id=? AND server_id IS NULL""", uid)
        db.run(f"DELETE FROM channels WHERE id IN ({_marks(chats)}) AND id NOT IN (SELECT channel_id FROM channel_members)", *chats)
    for sid in servers:
        hub.push(hub.server_users(sid), "member_remove", {"server_id": sid, "user_id": uid})
    hub.push(related, "relation", {"user": views.user(None) | {"id": uid}, "kind": None, "since": None})
    for cid in chats:
        if ch := db.one("SELECT * FROM channels WHERE id=?", cid):
            hub.push(hub.channel_users(ch), "channel_update", views.channel(ch))
    for c in list(hub.conns.get(uid, ())):
        await c.close(4001)
    return {"ok": True}


# ── Profiller ─────────────────────────────────────────────────────────────
@api.get("/users/find")
async def find_users(me: Me, q: str = ""):
    limit(f"find:{me['id']}", 40, 10)
    q = q.strip().lstrip("@").lower()
    if not re.fullmatch(r"[a-z0-9_.]{1,24}", q):
        return []
    return [views.user(u) for u in db.rows("""
        SELECT * FROM users WHERE username>=?1 AND username<?2 AND id<>?3 AND id NOT IN (SELECT user_id FROM bots) AND NOT EXISTS(SELECT 1 FROM relations
          WHERE kind='blocked' AND ((user_id=?3 AND target_id=users.id) OR (user_id=users.id AND target_id=?3)))
        ORDER BY username LIMIT 10""", q, q + "\uffff", me["id"])]


@api.get("/users/{uid}")
async def profile(uid: Id, me: Me):
    u, kind = _row(uid), _kind(me["id"], uid)
    d = views.user(u) | {"banner": u["banner"], "bio": u["bio"], "pronouns": u["pronouns"], "birthday": u["birthday"],
                         "created_at": id_time(uid), "relation": kind,
                         "note": db.val("SELECT text FROM notes WHERE user_id=? AND target_id=?", me["id"], uid) or "",
                         "mutual_servers": [], "mutual_friends": [], "posts": 0, "badges": []}
    if blocked_between(me["id"], uid):
        return d | {"status": "offline", "custom": {"emoji": "", "text": ""}, "activity": None, "banner": None, "bio": "", "pronouns": "", "birthday": ""}
    if uid != me["id"]:
        d["mutual_servers"] = [dict(s) for s in db.rows("""
            SELECT s.id, s.name, s.icon FROM servers s JOIN members a ON a.server_id=s.id AND a.user_id=?
            JOIN members b ON b.server_id=s.id AND b.user_id=? ORDER BY s.name""", me["id"], uid)]
        d["mutual_friends"] = [views.user(f) for f in db.rows("""
            SELECT u.* FROM relations a JOIN relations b ON b.target_id=a.target_id AND b.user_id=? AND b.kind='friend'
            JOIN users u ON u.id=a.target_id WHERE a.user_id=? AND a.kind='friend' ORDER BY u.name""", uid, me["id"])]
    zone = json.loads(u["settings"]).get("tz")
    d["tz"] = zone if isinstance(zone, str) and re.fullmatch(r"[A-Za-z_]{1,32}(/[A-Za-z0-9_+-]{1,32}){0,2}", zone) else None
    from . import akis
    d |= akis.follow_state(me["id"], uid)
    d["badges"] = progress.badges(uid)
    d["posts"] = db.val("SELECT count(*) FROM posts WHERE author_id=? AND (visibility='public' OR ?)", uid, uid == me["id"] or kind == "friend")
    return d


class Note(BaseModel):
    text: str


@api.put("/users/{uid}/note")
async def set_note(uid: Id, body: Note, me: Me):
    _row(uid)
    note = text(body.text, 500, "Not", required=False)
    if note:
        db.run("INSERT OR REPLACE INTO notes(user_id, target_id, text) VALUES(?,?,?)", me["id"], uid, note)
    else:
        db.run("DELETE FROM notes WHERE user_id=? AND target_id=?", me["id"], uid)
    return {"ok": True}


@api.post("/users/{uid}/wave")
async def wave(uid: Id, me: Me):
    _row(uid)
    if uid == me["id"]:
        fail(422, "Kendine el sallayamazsın.")
    if blocked_between(me["id"], uid):
        fail(403, "Bu kişiye el sallayamazsın.")
    no_bot(uid, "Bu hesap bir bot, el sallamayı görmez. Kanalda yazarsan cevap verir.")
    limit(f"wave:{me['id']}", 20, 600)
    limit(f"wave:{me['id']}:{uid}", 1, 30)
    notify(uid, "wave", me["id"])
    return {"ok": True}


# ── Arkadaşlık ve engelleme ───────────────────────────────────────────────
def _push_relation(uid: int, target: int, *, ended=False):
    r = db.one("SELECT kind, created_at FROM relations WHERE user_id=? AND target_id=?", uid, target)
    d = {"user": views.user(target), "kind": r["kind"] if r else None, "since": r["created_at"] if r else None}
    if ended:
        d["ended"] = True
    hub.push([uid], "relation", d)
    return d


def _link(uid: int, target: int, mine: str, theirs: str) -> dict:
    with db.tx():
        for a, b, kind in ((uid, target, mine), (target, uid, theirs)):
            db.run("INSERT OR REPLACE INTO relations(user_id, target_id, kind, created_at) VALUES(?,?,?,?)", a, b, kind, now())
    _push_relation(target, uid)
    d = _push_relation(uid, target)
    if mine == "friend":
        nerede.sync(uid)
        nerede.sync(target)
    return d


def _accept(uid: int, target: int) -> dict:
    d = _link(uid, target, "friend", "friend")
    notify(target, "friend_accept", uid)
    return d


class FriendRequest(BaseModel):
    username: str | None = None
    user_id: Before | None = None


@api.post("/friends")
async def add_friend(body: FriendRequest, me: Me):
    uid = me["id"]
    limit(f"friend:{uid}", 30, 600)
    name = (body.username or "").strip().lstrip("@")
    u = db.one("SELECT * FROM users WHERE id=?", body.user_id) if body.user_id else db.one("SELECT * FROM users WHERE username=?", name)
    if u and u["id"] == uid:
        fail(422, "Kendini arkadaş olarak ekleyemezsin.")
    kind = u and _kind(uid, u["id"])
    if kind == "blocked":
        fail(409, "Bu kişiyi engelledin. Önce engeli kaldır.")
    if not u or blocked_between(uid, u["id"]):
        fail(404, "Bu kullanıcı adıyla kimse bulunamadı.")
    if kind == "friend":
        fail(409, "Zaten arkadaşsınız.")
    no_bot(u["id"], "Bu hesap bir bot, arkadaş olarak eklenemez. Demo sunucusundaki kanallarda sohbet edebilirsin.")
    if kind == "out":
        fail(409, "İsteğin zaten gönderildi, yanıt bekleniyor.")
    if kind == "in":  # karşılıklı istek = kabul
        return _accept(uid, u["id"])
    policy = json.loads(u["settings"]).get("friendRequests")
    if policy == "none" or policy == "servers" and not db.one(
            "SELECT 1 FROM members a JOIN members b ON b.server_id=a.server_id WHERE a.user_id=? AND b.user_id=?", uid, u["id"]):
        fail(403, f"{u['name']} arkadaşlık isteği almıyor." if policy == "none" else f"{u['name']} yalnızca ortak sunucunuz varsa istek alıyor.")
    d = _link(uid, u["id"], "out", "in")
    notify(u["id"], "friend_request", uid)
    return d


@api.get("/friends/suggestions")
async def suggestions(me: Me):
    return [{"user": views.user(u), "mutual_friends": u["mf"], "mutual_servers": u["ms"]} for u in db.rows("""
        WITH f AS (SELECT r.target_id id, count(*) n FROM relations m JOIN relations r ON r.user_id=m.target_id AND r.kind='friend'
                   WHERE m.user_id=?1 AND m.kind='friend' GROUP BY 1),
             s AS (SELECT o.user_id id, count(*) n FROM members m JOIN members o ON o.server_id=m.server_id WHERE m.user_id=?1 GROUP BY 1)
        SELECT u.*, coalesce(f.n,0) mf, coalesce(s.n,0) ms FROM (SELECT id FROM f UNION SELECT id FROM s) c
        JOIN users u ON u.id=c.id LEFT JOIN f ON f.id=c.id LEFT JOIN s ON s.id=c.id
        WHERE c.id<>?1 AND c.id NOT IN (SELECT user_id FROM bots) AND NOT EXISTS(SELECT 1 FROM relations WHERE user_id=?1 AND target_id=c.id)
          AND NOT EXISTS(SELECT 1 FROM relations WHERE user_id=c.id AND target_id=?1)
        ORDER BY mf*3+ms DESC, u.id DESC LIMIT 20""", me["id"])]


@api.put("/friends/{uid}")
async def accept_friend(uid: Id, me: Me):
    if _kind(me["id"], uid) != "in":
        fail(404, "Bu kişiden bekleyen bir istek yok.")
    return _accept(me["id"], uid)


@api.delete("/friends/{uid}")
async def remove_friend(uid: Id, me: Me):
    ended = friends = _kind(me["id"], uid) == "friend"
    if not db.run("DELETE FROM relations WHERE kind<>'blocked' AND ((user_id=?1 AND target_id=?2) OR (user_id=?2 AND target_id=?1))",
                  me["id"], uid).rowcount:
        fail(404, "Bu kişiyle arkadaşlığın ya da bekleyen isteğin yok.")
    db.run("DELETE FROM notifications WHERE kind='friend_request' AND ((user_id=?1 AND actor_id=?2) OR (user_id=?2 AND actor_id=?1))", me["id"], uid)
    _push_relation(uid, me["id"], ended=ended)
    _push_relation(me["id"], uid)
    if friends:
        eklentiler.unfriended(uid, me["id"])
        nerede.sync(uid)
        nerede.sync(me["id"])
    return {"ok": True}


@api.put("/blocks/{uid}")
async def block(uid: Id, me: Me):
    mine = me["id"]
    _row(uid)
    if uid == mine:
        fail(422, "Kendini engelleyemezsin.")
    if _kind(uid, mine) == "friend":
        eklentiler.unfriended(uid, mine)
    with db.tx():
        db.run("INSERT OR REPLACE INTO relations(user_id, target_id, kind, created_at) VALUES(?,?,'blocked',?)", mine, uid, now())
        had = db.run("DELETE FROM relations WHERE user_id=? AND target_id=? AND kind<>'blocked'", uid, mine).rowcount
        db.run("DELETE FROM notifications WHERE user_id=? AND actor_id=?", mine, uid)
        db.run("DELETE FROM follows WHERE (user_id=?1 AND target_id=?2) OR (user_id=?2 AND target_id=?1)", mine, uid)
    if had:
        _push_relation(uid, mine)
    nerede.sync(uid)
    nerede.sync(mine)
    return _push_relation(mine, uid)


@api.delete("/blocks/{uid}")
async def unblock(uid: Id, me: Me):
    if not db.run("DELETE FROM relations WHERE user_id=? AND target_id=? AND kind='blocked'", me["id"], uid).rowcount:
        fail(404, "Bu kişi engelli değil.")
    return _push_relation(me["id"], uid)


# ── Akış ──────────────────────────────────────────────────────────────────
# ?1 = bakan kişi. Engelli kişiler hiçbir listede görünmez.
_POSTS = """SELECT p.*, (SELECT count(*) FROM post_likes WHERE post_id=p.id) likes,
  EXISTS(SELECT 1 FROM post_likes WHERE post_id=p.id AND user_id=?1) liked,
  (SELECT count(*) FROM post_comments WHERE post_id=p.id) comments FROM posts p WHERE """
_NOT_BLOCKED = """NOT EXISTS(SELECT 1 FROM relations WHERE kind='blocked' AND
  ((user_id=?1 AND target_id=p.author_id) OR (user_id=p.author_id AND target_id=?1)))"""
_CIRCLE = "(p.author_id=?1 OR p.author_id IN (SELECT target_id FROM relations WHERE user_id=?1 AND kind='friend'))"


def _plain(rs) -> list[dict]:
    who = _cards(r["author_id"] for r in rs)
    return [{"id": r["id"], "author": who[r["author_id"]], "content": r["content"], "media": json.loads(r["media"]),
             "visibility": r["visibility"], "likes": r["likes"], "liked": bool(r["liked"]), "comments": r["comments"],
             "edited_at": r["edited_at"], "created_at": id_time(r["id"])} for r in rs]


def _posts(rs, uid: int) -> list[dict]:
    from . import akis  # akis → social döngüsü
    return akis.enrich(_plain(rs), uid)


def _post(post_id: int, uid: int, own=False):
    """Kişinin görebildiği gönderi satırı; `own` verilirse yalnızca kendi gönderisi."""
    r = db.one(f"{_POSTS} p.id=?2 AND (p.visibility='public' OR {_CIRCLE}) AND {_NOT_BLOCKED}", uid, post_id)
    if not r:
        fail(404, "Gönderi bulunamadı.")
    if own and r["author_id"] != uid:
        fail(403, "Bu gönderi sana ait değil.")
    return r


def _circle(uid: int) -> list[int]:
    return [uid, *friends(uid)]


def _counts(post_id: int, uid: int) -> dict:
    """Sayaçları yazara, arkadaşlarına, takipçilerine ve işlemi yapana yayınlar; güncel gönderiyi döndürür."""
    from . import akis
    r = _post(post_id, uid)
    hub.push({uid, *akis.audience(r["author_id"], post_id)}, "post_update", {"id": post_id, "likes": r["likes"], "comments": r["comments"]})
    return _posts([r], uid)[0]


@api.get("/feed")
async def feed(me: Me, before: Before = (1 << 53) - 1, user: Before | None = None, scope: Literal["friends", "explore"] = "friends"):
    where = f"(p.visibility='public' OR {_CIRCLE}) AND p.author_id=?3" if user else "p.visibility='public'" if scope == "explore" else _CIRCLE
    args = (me["id"], before, *([user] if user else []))
    rs = db.rows(f"{_POSTS} p.id<?2 AND {where} AND {_NOT_BLOCKED} ORDER BY p.id DESC LIMIT {PAGE + 1}", *args)
    return {"posts": _posts(rs[:PAGE], me["id"]), "more": len(rs) > PAGE}


class NewPoll(BaseModel):
    options: list[str] = Field(min_length=2, max_length=4)
    days: Literal[1, 3, 7] = 1


class NewPost(BaseModel):
    content: str = ""
    media: list[str] = Field([], max_length=4)
    visibility: Literal["friends", "public"] = "friends"
    quote: int | None = Field(None, ge=0, lt=1 << 53)
    link: str | None = None  # gündem öğesinin kimliği
    poll: NewPoll | None = None


def _media(url: str, uid: int) -> dict:
    asset(url, uid, ("image/", "video/")) or fail(422, "Dosya eksik.")
    up = db.one("SELECT type, name FROM uploads WHERE id=?", url.removeprefix("/uploads/"))
    return {"url": url, "type": up["type"], "name": up["name"]}


@api.post("/posts")
async def create_post(body: NewPost, me: Me):
    from . import akis
    uid, pid = me["id"], new_id()
    media = [_media(url, uid) for url in body.media]
    content = text(body.content, 2000, "Gönderi", required=not media)
    extra, content = akis.prepare(body, uid), akis.mention(content, uid)
    limit(f"post:{uid}", 10, 300)
    with db.tx():
        db.insert("posts", id=pid, author_id=uid, content=content, media=json.dumps(media, ensure_ascii=False), visibility=body.visibility)
        akis.attach(pid, content, extra)
    post = _posts([_post(pid, uid)], uid)[0]
    akis.announce(pid, uid, content, body.quote)
    progress.check(uid, "gonderi")
    return post


@api.get("/posts/{pid}")
async def get_post(pid: Id, me: Me):
    return _posts([_post(pid, me["id"])], me["id"])[0]


class PostPatch(BaseModel):
    content: str = ""
    visibility: Literal["friends", "public"] = "friends"


@api.patch("/posts/{pid}")
async def edit_post(pid: Id, body: PostPatch, me: Me):
    from . import akis
    r, cols = _post(pid, me["id"], own=True), {}
    if "content" in body.model_fields_set:
        content = akis.mention(text(body.content, 2000, "Gönderi", required=r["media"] == "[]"), me["id"])
        if content != r["content"]:
            akis.can_edit(r)
            akis.retag(pid, content)
            cols |= {"content": content, "edited_at": now()}
    if "visibility" in body.model_fields_set:
        cols["visibility"] = body.visibility
    seers = akis.audience(me["id"], pid)
    db.update("posts", pid, **cols)
    post = _posts([_post(pid, me["id"])], me["id"])[0]
    if "visibility" in cols and cols["visibility"] != "public":  # artık göremeyenin ekranından da kalkar
        hub.push(seers - set(_circle(me["id"])), "post_delete", {"id": pid})
    hub.push(akis.audience(me["id"], pid), "post_update", {k: post[k] for k in ("id", "likes", "comments", "content", "visibility", "edited_at", "mentions")})
    return post


@api.delete("/posts/{pid}")
async def delete_post(pid: Id, me: Me):
    from . import akis
    _post(pid, me["id"], own=True)
    seers = akis.audience(me["id"], pid)
    db.run("DELETE FROM posts WHERE id=?", pid)
    hub.push(seers, "post_delete", {"id": pid})
    return {"ok": True}


@api.put("/posts/{pid}/like")
async def like(pid: Id, me: Me):
    limit(f"like:{me['id']}", 60, 60)
    r = _post(pid, me["id"])
    if db.run("INSERT OR IGNORE INTO post_likes(post_id, user_id) VALUES(?,?)", pid, me["id"]).rowcount:
        notify(r["author_id"], "post_like", me["id"], {"post_id": pid, "text": r["content"][:100]})
    return _counts(pid, me["id"])


@api.delete("/posts/{pid}/like")
async def unlike(pid: Id, me: Me):
    limit(f"like:{me['id']}", 60, 60)
    _post(pid, me["id"])
    db.run("DELETE FROM post_likes WHERE post_id=? AND user_id=?", pid, me["id"])
    return _counts(pid, me["id"])


def _comments(rs, uid: int) -> list[dict]:
    from . import akis
    who = _cards(r["author_id"] for r in rs)
    return akis.comment_extras([{"id": r["id"], "post_id": r["post_id"], "author": who[r["author_id"]], "content": r["content"], "created_at": id_time(r["id"])} for r in rs], uid)


@api.get("/posts/{pid}/comments")
async def comments(pid: Id, me: Me):
    _post(pid, me["id"])
    # shortcut: son 200 yorum, daha uzun tartışmalar gerekirse sayfalama eklenir
    return _comments(db.rows(f"SELECT * FROM post_comments p WHERE post_id=?2 AND {_NOT_BLOCKED} ORDER BY id DESC LIMIT 200", me["id"], pid)[::-1], me["id"])


class NewComment(BaseModel):
    content: str
    parent: int | None = Field(None, ge=0, lt=1 << 53)


@api.post("/posts/{pid}/comments")
async def add_comment(pid: Id, body: NewComment, me: Me):
    from . import akis
    r, cid = _post(pid, me["id"]), new_id()
    content = text(body.content, 1000, "Yorum")
    parent = akis.reply_to(body.parent, pid, me["id"])
    limit(f"comment:{me['id']}", 20, 60)
    content = akis.mention(content, me["id"])
    db.insert("post_comments", id=cid, post_id=pid, author_id=me["id"], content=content)
    if parent:
        db.insert("comment_parents", comment_id=cid, parent_id=body.parent)
        if akis.sees(pid, parent):
            notify(parent, "post_reply", me["id"], {"post_id": pid, "text": content[:100]})
    if parent != r["author_id"]:
        notify(r["author_id"], "post_comment", me["id"], {"post_id": pid, "text": content[:100]})
    akis.call(pid, me["id"], content, (parent, r["author_id"]))
    _counts(pid, me["id"])
    return _comments([db.one("SELECT * FROM post_comments WHERE id=?", cid)], me["id"])[0]


@api.delete("/comments/{cid}")
async def delete_comment(cid: Id, me: Me):
    r = db.one("SELECT c.post_id, c.author_id, p.author_id owner FROM post_comments c JOIN posts p ON p.id=c.post_id WHERE c.id=?", cid)
    if not r or (r["author_id"] != me["id"] and not _post(r["post_id"], me["id"])):
        fail(404, "Yorum bulunamadı.")
    if me["id"] not in (r["author_id"], r["owner"]):
        fail(403, "Bu yorumu silemezsin.")
    db.run("DELETE FROM post_comments WHERE id=?", cid)
    from . import akis
    n = db.one("SELECT (SELECT count(*) FROM post_likes WHERE post_id=?1) likes, (SELECT count(*) FROM post_comments WHERE post_id=?1) comments", r["post_id"])
    hub.push({me["id"], *akis.audience(r["owner"], r["post_id"])}, "post_update", {"id": r["post_id"], **dict(n)})
    return {"ok": True}


# ── Hikayeler ─────────────────────────────────────────────────────────────
def _stories(rs, uid: int) -> list[dict]:
    ids = [s["id"] for s in rs]
    seen = db.rows(f"""SELECT * FROM story_views WHERE story_id IN ({_marks(ids)}) AND
        (user_id=? OR story_id IN (SELECT id FROM stories WHERE author_id=?))""", *ids, uid, uid)
    who = _cards([s["author_id"] for s in rs] + [v["user_id"] for v in seen])
    out = []
    for s in rs:
        views_ = [v for v in seen if v["story_id"] == s["id"]]
        own = s["author_id"] == uid
        out.append({"id": s["id"], "author": who[s["author_id"]], "media": json.loads(s["media"]) if s["media"] else None, "text": s["text"],
                    "bg": s["bg"], "created_at": id_time(s["id"]), "expires_at": s["expires_at"], "seen": own or bool(views_)}
                   | ({"views": [{"user": who[v["user_id"]], "reaction": v["reaction"]} for v in views_]} if own else {}))
    return out


def _story(story_id: int, uid: int):
    s = db.one("SELECT * FROM stories WHERE id=? AND expires_at>?", story_id, now())
    if not s or (s["author_id"] != uid and _kind(uid, s["author_id"]) != "friend"):
        fail(404, "Hikaye bulunamadı ya da süresi doldu.")
    return s


@api.get("/stories")
async def stories(me: Me):
    db.run("DELETE FROM stories WHERE expires_at<=?", now())
    return _stories(db.rows(f"SELECT * FROM stories p WHERE {_CIRCLE} ORDER BY id", me["id"]), me["id"])


class NewStory(BaseModel):
    media: str | None = None
    text: str = ""
    bg: str = ""


@api.post("/stories")
async def create_story(body: NewStory, me: Me):
    uid, sid = me["id"], new_id()
    media = _media(body.media, uid) if body.media else None
    content = text(body.text, 300, "Hikaye", required=not media)
    if not re.fullmatch(r"[a-z0-9#-]{0,32}", body.bg):
        fail(422, "Geçersiz arka plan.")
    limit(f"story:{uid}", 20, 3600)
    db.insert("stories", id=sid, author_id=uid, media=json.dumps({"url": media["url"], "type": media["type"]}) if media else None,
              text=content, bg=body.bg, expires_at=now() + STORY_MS)
    row = [db.one("SELECT * FROM stories WHERE id=?", sid)]
    mine = _stories(row, uid)[0]
    hub.push([uid], "story", mine)
    hub.push(friends(uid), "story", {k: v for k, v in mine.items() if k != "views"} | {"seen": False})
    return mine


class StoryView(BaseModel):
    reaction: str | None = None


@api.put("/stories/{sid}/view")
async def view_story(sid: Id, me: Me, body: StoryView = StoryView()):
    s = _story(sid, me["id"])
    if s["author_id"] == me["id"]:
        return {"ok": True}
    db.run("INSERT OR IGNORE INTO story_views(story_id, user_id) VALUES(?,?)", sid, me["id"])
    if body.reaction is not None:
        reaction = text(body.reaction, 32, "Tepki", required=False)
        limit(f"story-react:{me['id']}", 30, 60)
        if db.run("UPDATE story_views SET reaction=?1 WHERE story_id=?2 AND user_id=?3 AND reaction<>?1", reaction, sid, me["id"]).rowcount and reaction:
            notify(s["author_id"], "story_reaction", me["id"], {"story_id": sid, "reaction": reaction})
    return {"ok": True}


@api.delete("/stories/{sid}")
async def delete_story(sid: Id, me: Me):
    if _story(sid, me["id"])["author_id"] != me["id"]:
        fail(403, "Bu hikaye sana ait değil.")
    db.run("DELETE FROM stories WHERE id=?", sid)
    hub.push(_circle(me["id"]), "story_delete", {"id": sid})
    return {"ok": True}


# ── Doğum günleri ─────────────────────────────────────────────────────────
def days_until(birthday: str, today: date) -> int:
    month, day = map(int, birthday.split("-"))
    for year in (today.year, today.year + 1):
        try:
            when = date(year, month, day)
        except ValueError:  # 29 Şubat, artık olmayan yılda bir gün önce kutlanır
            when = date(year, 2, 28)
        if when >= today:
            return (when - today).days


@api.get("/birthdays")
async def birthdays(me: Me):
    today = datetime.now(TURKEY).date()
    items = [{"user": views.user(u), "date": u["birthday"], "days": days_until(u["birthday"], today)} for u in db.rows(
        "SELECT u.* FROM users u JOIN relations r ON r.target_id=u.id AND r.user_id=? AND r.kind='friend' WHERE u.birthday<>''", me["id"])]
    return sorted((i for i in items if i["days"] <= 30), key=lambda i: i["days"])
