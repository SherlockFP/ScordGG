"""Kaçırdıkların: okunmamışların özeti, cevap bekleyen mesajlar ve sıradaki bahsetme. Hepsi o an mesajlardan hesaplanır, kopyası tutulmaz."""
import json
import re
from typing import Annotated

from fastapi import APIRouter, Query

from . import core, db, messages, saved, social, views
from .core import MENTION_ALL, Me, limit, now

api = APIRouter(prefix="/api")
SCAN = 600            # kanal başına incelenen en yeni okunmamış mesaj; sayılar eksiksizdir, ayrıntı bunlardan çıkar
SHOWN = 4             # kanal başına ve türe göre en çok örnek
WAIT_MS = 14 * 86400_000
NEAR = 20             # sunucuda bu kadar mesaj içinde yazılan söz, araya başka konu girmediği için cevap sayılır
_LINK = re.compile(r"https?://\S+")
Since = Annotated[int | None, Query(ge=0, lt=1 << 62)]


def _plain(content: str) -> str:
    return _LINK.sub("", messages._CODE.sub("", content))


def asks(content: str) -> bool:
    """Soru işareti taşıyan gerçek bir cümle mi? Bağlantı ve kod içindeki soru işareti sayılmaz."""
    text = _plain(content)
    return "?" in text and bool(re.search(r"[^\W\d_]{2}", re.sub(r"<[^>]*>", "", text)))


def _level(settings: dict, ch) -> str:
    """Kişinin bu kanal için seçtiği bildirim düzeyi (bkz. static/js/store.js levelOf)."""
    notify, muted = settings.get("notify") or {}, settings.get("muted") or {}
    for id_ in (ch["id"], ch["server_id"]):
        if id_ and (own := notify.get(str(id_)) or (muted.get(str(id_)) and "none")):
            return own
    return "mentions" if ch["server_id"] else "all"


def _blocked(uid: int) -> set[int]:
    return {r[0] for r in db.rows("SELECT target_id FROM relations WHERE user_id=? AND kind='blocked'", uid)}


class _Pings:
    """Bir kişiden bahseden mesajı tanır; rol ve @everyone dahil."""

    def __init__(self, uid: int):
        self.uid, self.roles, self.loud = uid, {}, {}

    def __call__(self, m, ch) -> bool:
        plain = messages._CODE.sub("", m["content"])
        if f"<@{self.uid}>" in plain:
            return True
        sid = ch["server_id"]
        if "<@&" in plain and sid:
            if sid not in self.roles:
                self.roles[sid] = {r[0] for r in db.rows("SELECT role_id FROM member_roles WHERE server_id=? AND user_id=?", sid, self.uid)}
            if any(int(r) in self.roles[sid] for r in re.findall(r"<@&(\d{1,16})>", plain)):
                return True
        if messages._EVERYONE.search(plain):
            key = (sid, m["author_id"])
            if key not in self.loud:
                self.loud[key] = sid is None or bool(core.perms(sid, m["author_id"] or 0) & MENTION_ALL)
            return self.loud[key]
        return False


def _unread(uid: int, ch, blocked: set[int]):
    """(okunmuş son mesaj, okunmamış sayısı, en yeni SCAN okunmamış mesaj: yeniden eskiye). Konu içindekiler yalnızca listededir.
    Demo botlarının mesajları ancak kişiye yönelikse sayılır: aralarındaki sohbet kaçırılmış sayılmaz."""
    last = views._read_state(ch, uid)["last_read_id"]
    skip = json.dumps(list(blocked | {uid}))
    where = "channel_id=? AND id>? AND kind<>'system' AND coalesce(author_id, 0) NOT IN (SELECT value FROM json_each(?)) \
        AND (coalesce(author_id, 0) NOT IN (SELECT user_id FROM bots) OR content LIKE ? OR EXISTS(SELECT 1 FROM messages r WHERE r.id=messages.reply_to AND r.author_id=?))"
    args = (ch["id"], last, skip, f"%<@{uid}>%", uid)
    n = db.val(f"SELECT count(*) FROM messages WHERE {where} AND thread_id IS NULL", *args)
    return last, n, db.rows(f"SELECT * FROM messages WHERE {where} ORDER BY id DESC LIMIT ?", *args, SCAN)


def _reply_ids(uid: int, rows) -> set[int]:
    """Verilen mesajlardan, kişinin bir mesajını yanıtlayanlar."""
    targets = {m["reply_to"] for m in rows if m["reply_to"]}
    own = {r[0] for r in db.rows("SELECT id FROM messages WHERE author_id=? AND id IN (SELECT value FROM json_each(?))", uid, json.dumps(list(targets)))} if targets else set()
    return {m["id"] for m in rows if m["reply_to"] in own}


@api.get("/me/catchup")
async def catchup(me: Me, since: Since = None):
    """Sessize alınan sohbetler yalnızca sayılır. since: etkinliklerde "yokken duyurulan" sınırı (ms)."""
    uid = me["id"]
    limit(f"catchup:{uid}", 20, 60)
    settings, blocked, pings = json.loads(me["settings"]), _blocked(uid), _Pings(uid)
    groups, quiet, totals = [], 0, {"unread": 0, "mentions": 0, "questions": 0}
    for ch in messages._visible(uid):
        state = views._read_state(ch, uid)
        if ch["last_message_id"] <= state["last_read_id"] and not state["mentions"]:
            continue
        if _level(settings, ch) == "none":
            quiet += ch["last_message_id"] > state["last_read_id"]
            continue
        last, count, rows = _unread(uid, ch, blocked)
        if not rows:
            continue
        replies, picks, hot, counted = _reply_ids(uid, rows), [], [], {}
        for r in db.rows("SELECT message_id, count(*) n FROM reactions WHERE message_id IN (SELECT value FROM json_each(?)) AND user_id<>? GROUP BY message_id",
                         json.dumps([m["id"] for m in rows]), uid):
            counted[r["message_id"]] = r["n"]
        kinds = {"mention": [], "reply": [], "question": [], "poll": []}
        for m in reversed(rows):  # eskiden yeniye: ilk sorulan başta
            kind = ("mention" if pings(m, ch) else "reply" if m["id"] in replies else
                    "poll" if m["kind"] == "poll" else "question" if m["kind"] == "text" and asks(m["content"]) else None)
            if kind:
                kinds[kind].append(m)
        for kind, found in kinds.items():
            picks += [(kind, m) for m in found[:SHOWN]]
        taken = {m["id"] for _, m in picks}
        hot = sorted((m for m in rows if counted.get(m["id"], 0) >= 2 and m["id"] not in taken), key=lambda m: -counted[m["id"]])[:2]
        picks = sorted(picks + [("top", m) for m in hot], key=lambda p: p[1]["id"])
        made = {m["id"]: m for m in views.messages([m for _, m in picks])}
        newest = next((m for m in rows if not m["thread_id"]), rows[0])
        writers = list(dict.fromkeys(m["author_id"] for m in rows if m["author_id"]))
        groups.append({**saved.place(ch, uid), "last_read_id": last, "last_message_id": ch["last_message_id"], "unread": count,
                       "mentions": len(kinds["mention"]) + len(kinds["reply"]), "questions": len(kinds["question"]), "polls": len(kinds["poll"]),
                       "people": [views.user(w) for w in writers[:5]], "writers": len(writers), "latest": views.message(newest) if not picks else None,
                       "items": [{"kind": kind, "message": made[m["id"]]} for kind, m in picks]})
        totals["unread"] += count
        totals["mentions"] += len(kinds["mention"]) + len(kinds["reply"])
        totals["questions"] += len(kinds["question"])
    groups.sort(key=lambda g: (-bool(g["mentions"]), g["server_id"] is not None, -g["last_message_id"]))
    t = now()
    start = since if since is not None else t - 86400_000
    events = db.rows("""SELECT e.* FROM events e JOIN members m ON m.server_id=e.server_id AND m.user_id=?1
        WHERE e.creator_id<>?1 AND ((e.id>?2 AND e.starts_at>?3) OR e.starts_at BETWEEN ?4 AND ?3+86400000) ORDER BY e.starts_at LIMIT 8""",
                     uid, core.id_at(start), t, max(start, t - 86400_000))
    return {"groups": groups, "quiet": quiet, **totals,
            "events": [{"id": e["id"], "server_id": e["server_id"], "title": e["title"], "starts_at": e["starts_at"], "fresh": e["id"] > core.id_at(start)} for e in events]}


@api.post("/me/read")
async def read_everything(me: Me):
    """Bütün sunucuları ve özel sohbetleri okundu sayar."""
    limit(f"readall:{me['id']}", 6, 60)
    with db.tx():
        for ch in messages._visible(me["id"]):
            messages._mark_read(ch["id"], me["id"], ch["last_message_id"])
    return {"ok": True}


@api.get("/me/next-mention")
async def next_mention(me: Me, skip: Annotated[str, Query(max_length=2000)] = ""):
    """En eski okunmamış bahsetme ya da yanıt. skip: bu turda gezilmiş mesajlar, virgülle."""
    uid = me["id"]
    limit(f"nextmention:{uid}", 30, 30)
    seen, pings, blocked, best = {int(i) for i in skip.split(",") if i.isdecimal()}, _Pings(uid), _blocked(uid), None
    for ch in messages._visible(uid):
        if not ch["server_id"] or not views._read_state(ch, uid)["mentions"]:
            continue  # özel sohbette her mesaj sayılır, orada aranan ilk okunmamıştır
        _, _, rows = _unread(uid, ch, blocked)
        replies = _reply_ids(uid, rows)
        for m in reversed(rows):
            if m["id"] not in seen and (m["id"] in replies or pings(m, ch)):
                if not best or m["id"] < best["id"]:
                    best = m
                break
    return {"message": best and {"id": best["id"], "channel_id": best["channel_id"], "thread_id": best["thread_id"]}}


# ── Cevap bekleyenler ─────────────────────────────────────────────────────
def _answered(uid: int, m, ch) -> bool:
    """Yanıtladıysa, tepki verdiyse, soranı andıysa ya da hemen ardından yazdıysa cevaplamış sayılır."""
    if db.one("SELECT 1 FROM messages WHERE reply_to=? AND author_id=?", m["id"], uid) or db.one("SELECT 1 FROM reactions WHERE message_id=? AND user_id=?", m["id"], uid):
        return True
    where, args = ("thread_id=?", (m["thread_id"],)) if m["thread_id"] else ("channel_id=? AND thread_id IS NULL", (ch["id"],))
    mine = db.val(f"SELECT min(id) FROM messages WHERE {where} AND id>? AND author_id=? AND kind<>'system'", *args, m["id"], uid)
    if not mine:
        # kanalda açılan konu da mesajın cevabıdır
        return not m["thread_id"] and bool(db.one("SELECT 1 FROM messages WHERE thread_id=? AND author_id=?", m["id"], uid))
    if ch["kind"] == "dm":
        return True
    if db.val(f"SELECT count(*) FROM messages WHERE {where} AND id>? AND id<?", *args, m["id"], mine) < NEAR:
        return True
    return bool(m["author_id"] and db.one(f"SELECT 1 FROM messages WHERE {where} AND id>? AND author_id=? AND content LIKE ?", *args, m["id"], uid, f"%<@{m['author_id']}>%"))


@api.get("/me/waiting")
async def waiting(me: Me):
    """Son 14 günde sana yöneltilmiş, henüz cevaplamadığın mesajlar; en yenisi önce."""
    uid = me["id"]
    limit(f"waiting:{uid}", 20, 60)
    since, blocked = core.id_at(now() - WAIT_MS), _blocked(uid)
    channels = {c["id"]: c for c in messages._visible(uid)}
    ids = json.dumps(list(channels))
    # botlar cevap beklemez
    gone = "AND coalesce(m.author_id, 0) NOT IN (SELECT user_id FROM bots) AND m.id NOT IN (SELECT message_id FROM dismissed WHERE user_id=?) AND coalesce(m.author_id, 0)<>? AND m.kind<>'system' ORDER BY m.id DESC LIMIT 200"
    rows = {}
    for m in db.rows(f"""SELECT m.* FROM messages_fts f CROSS JOIN messages m ON m.id=f.rowid WHERE messages_fts MATCH ? AND f.rowid>?
                         AND m.channel_id IN (SELECT value FROM json_each(?)) {gone}""", f'"{uid}"', since, ids, uid, uid):
        if f"<@{uid}>" in messages._CODE.sub("", m["content"]):
            rows[m["id"]] = ("mention", m)
    for m in db.rows(f"""SELECT m.* FROM messages r JOIN messages m ON m.reply_to=r.id WHERE r.author_id=? AND r.kind<>'system' AND m.id>?
                         AND m.channel_id IN (SELECT value FROM json_each(?)) {gone}""", uid, since, ids, uid, uid):
        if asks(m["content"]) or len(_plain(m["content"]).split()) > 2:  # "tamam", "eyvallah" cevap beklemez
            rows.setdefault(m["id"], ("reply", m))
    private = json.dumps([c["id"] for c in channels.values() if c["kind"] == "dm" and c["last_message_id"] > since])
    for m in db.rows(f"SELECT m.* FROM messages m WHERE m.channel_id IN (SELECT value FROM json_each(?)) AND m.id>? AND m.content LIKE '%?%' {gone}", private, since, uid, uid):
        rows.setdefault(m["id"], ("question", m))
    out = []
    for id_ in sorted(rows, reverse=True):
        kind, m = rows[id_]
        if m["author_id"] in blocked or (kind == "question" and not asks(m["content"])) or _answered(uid, m, channels[m["channel_id"]]):
            continue
        out.append((kind, m))
        if len(out) == 50:
            break
    made = views.messages([m for _, m in out])
    return {"items": [{"kind": "question" if asks(m["content"]) else kind, "message": msg, **saved.place(channels[m["channel_id"]], uid)} for (kind, m), msg in zip(out, made)]}


@api.put("/messages/{message_id}/dismiss")
async def dismiss(message_id: social.Id, me: Me):
    messages.find(message_id, me["id"])
    limit(f"dismiss:{me['id']}", 120, 60)
    db.run("INSERT OR IGNORE INTO dismissed VALUES(?,?)", me["id"], message_id)
    return {"ok": True}


@api.delete("/messages/{message_id}/dismiss")
async def undismiss(message_id: social.Id, me: Me):
    db.run("DELETE FROM dismissed WHERE user_id=? AND message_id=?", me["id"], message_id)
    return {"ok": True}
