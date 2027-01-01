"""Akışın sosyal katmanı: takip, yeniden paylaşım, alıntı, anket, etiket, kaydetme, sessize alma, rapor ve sıralama.

Gönderinin kendisi ve kimin görebileceği social.py içindedir; burada yalnızca onun üstüne eklenenler durur.
Botlar hiçbir listeye ve sayıya girmez.
"""
import json
import math
import re
from typing import Annotated, Literal

from fastapi import APIRouter, Query
from pydantic import BaseModel, Field

from . import db, hub, social, views
from .core import Me, blocked_between, fail, id_at, id_time, is_site_admin, limit, new_id, now, site_admins, text
from .servers import _fold
from .social import _CIRCLE, _NOT_BLOCKED, _POSTS, Before, Id, _cards, _marks, _post, notify

api = APIRouter(prefix="/api")
PAGE, POOL, EDIT_MS, DAY = social.PAGE, 300, 3600_000, 86400_000
LAST = (1 << 53) - 1
REASONS = Literal["spam", "harassment", "safety", "other"]

# ?1 = bakan kişi
_VISIBLE = f"(p.visibility='public' OR {_CIRCLE}) AND {_NOT_BLOCKED}"
_CLEAN = f"""{_VISIBLE} AND p.author_id NOT IN (SELECT user_id FROM bots)
  AND NOT EXISTS(SELECT 1 FROM post_hides WHERE user_id=?1 AND post_id=p.id)
  AND NOT EXISTS(SELECT 1 FROM feed_mutes WHERE user_id=?1 AND kind='kisi' AND value=CAST(p.author_id AS TEXT))"""


# ── Metin: @bahsetme ve #etiket ───────────────────────────────────────────
_AT = re.compile(r"(?<![\w<@/.])@([A-Za-z0-9_.]{2,24})")
_TAG = re.compile(r"(?<![\w/#&])#(\w{2,50})")


def tags(content: str) -> dict[str, str]:
    """anahtar → yazıldığı gibi. #İstanbul ile #istanbul aynı etikettir; yalnızca rakam olan etiket sayılmaz."""
    found = {}
    for m in _TAG.finditer(content):
        if re.search(r"[^\W\d_]", m[1]):
            found.setdefault(_fold(m[1]), m[1])
    return dict(list(found.items())[:15])


def mention(content: str, uid: int) -> str:
    """@kullanici → <@kimlik>. Bilinmeyen, engelli ya da bot hesap düz yazı kalır."""
    def one(m):
        name = m[1].rstrip(".")
        u = db.one("SELECT id FROM users WHERE username=? AND id NOT IN (SELECT user_id FROM bots)", name)
        return f"<@{u['id']}>{m[1][len(name):]}" if u and not blocked_between(uid, u["id"]) else m[0]
    return _AT.sub(one, content)


def _called(content: str) -> list[int]:
    return [int(i) for i in dict.fromkeys(re.findall(r"<@(\d{1,16})>", content))][:10]


def sees(pid: int, uid: int) -> bool:
    """Bildirim metni gönderiden alıntıdır: yalnızca görebilene gider."""
    return bool(db.one(f"SELECT 1 FROM posts p WHERE p.id=?2 AND {_VISIBLE}", uid, pid))


def call(pid: int, actor: int, content: str, skip=()):
    """Bahsedilenlere, gönderiyi görebiliyorlarsa haber verir."""
    for uid in _called(content):
        if uid not in skip and sees(pid, uid):
            notify(uid, "post_mention", actor, {"post_id": pid, "text": content[:100]})


_indexed = None


def _index():
    """Etiket tablosundan önce yazılmış gönderiler bir kez taranır."""
    global _indexed
    if _indexed is db.con:
        return
    for r in db.rows("SELECT id, content FROM posts WHERE content LIKE '%#%' AND id NOT IN (SELECT post_id FROM post_tags)"):
        retag(r["id"], r["content"])
    _indexed = db.con


def retag(pid: int, content: str):
    db.run("DELETE FROM post_tags WHERE post_id=?", pid)
    for key, label in tags(content).items():
        db.insert("post_tags", tag=key, post_id=pid, label=label)


# ── Gönderiye eklenenler (social.py çağırır) ──────────────────────────────
def prepare(body, uid: int) -> dict:
    """Yazmadan önce denetler → post_extra sütunları."""
    from . import gundem
    extra = {}
    if body.quote:
        if _post(body.quote, uid)["visibility"] != "public":
            fail(422, "Yalnızca herkese açık gönderiler alıntılanabilir.")
        extra["quote_of"] = body.quote
    if body.link:
        extra["link"] = json.dumps(gundem.known(body.link), ensure_ascii=False)
    if body.poll:
        if body.media:
            fail(422, "Ankete fotoğraf ya da video eklenemez.")
        options = [text(o, 40, "Seçenek") for o in body.poll.options]
        if len({_fold(o) for o in options}) < len(options):
            fail(422, "Seçenekler birbirinden farklı olmalı.")
        extra["poll"] = json.dumps(options, ensure_ascii=False)
        extra["ends_at"] = now() + body.poll.days * DAY
    return extra


def attach(pid: int, content: str, extra: dict):
    if extra:
        db.insert("post_extra", post_id=pid, **extra)
    retag(pid, content)


def announce(pid: int, author: int, content: str, quote: int | None):
    """Yeni gönderi: bahsedilenler, alıntılanan ve akışı açık olanlar. Her alıcı gönderiyi kendi gördüğü hâliyle alır.
    shortcut: çevrimiçi alıcı başına birkaç sorgu, binlerce takipçi çevrimiçi olursa arka plana alın."""
    owner = quote and db.val("SELECT author_id FROM posts WHERE id=?", quote)
    if owner and sees(pid, owner):
        notify(owner, "post_quote", author, {"post_id": pid, "text": content[:100]})
    call(pid, author, content, (owner,))
    near = set(social._circle(author))
    for uid in audience(author, pid) & hub.conns.keys():
        if p := page([pid], uid):
            hub.push([uid], "post", p[0] | {"friend": uid in near})  # istemci hangi sekmeye düştüğünü bilsin


def audience(author: int, pid: int) -> set[int]:
    """Gönderi ve sayaç yayınını alanlar: yazar, arkadaşları, gönderi herkese açıksa takipçileri."""
    ids = set(social._circle(author))
    if db.val("SELECT visibility FROM posts WHERE id=?", pid) == "public":
        ids |= {r[0] for r in db.rows("SELECT user_id FROM follows WHERE target_id=?", author)}
    return ids


def can_edit(r):
    """Metin paylaşıldıktan sonra bir saat içinde değişir: beğenilen ve alıntılanan söz sonradan başkasına dönüşmesin."""
    if id_time(r["id"]) + EDIT_MS < now():
        fail(403, "Gönderinin metni yalnızca ilk bir saatte değiştirilebilir. Kimlerin göreceğini yine değiştirebilirsin.")
    if db.one("SELECT 1 FROM post_votes WHERE post_id=?", r["id"]):
        fail(409, "Oy verilmiş anketin metni değiştirilemez.")


def enrich(posts: list[dict], uid: int, deep=True) -> list[dict]:
    if not posts:
        return posts
    ids = [p["id"] for p in posts]
    marks = _marks(ids)
    got = lambda sql, *a: {r[0]: r for r in db.rows(sql.format(marks), *ids, *a)}  # noqa: E731
    shared = got(f"SELECT post_id, count(*) n, sum(user_id={int(uid)}) mine FROM reposts WHERE post_id IN ({{}}) GROUP BY 1")
    quotes = got("SELECT quote_of, count(*) n FROM post_extra WHERE quote_of IN ({}) GROUP BY 1")
    followed = {r[0] for r in db.rows(f"SELECT target_id FROM follows WHERE user_id=? AND target_id IN ({marks})", uid, *(p["author"]["id"] for p in posts))}
    saved = got("SELECT post_id FROM post_saves WHERE post_id IN ({}) AND user_id=?", uid)
    extra = got("SELECT * FROM post_extra WHERE post_id IN ({})")
    calls = _cards(i for p in posts for i in _called(p["content"]))
    want = [e["quote_of"] for e in extra.values() if e["quote_of"]]
    inner = {}
    if deep and want:
        rs = db.rows(f"{_POSTS} p.id IN ({_marks(want)}) AND {_VISIBLE}".replace("?1", str(int(uid))), *want)
        inner = {p["id"]: p for p in enrich(social._plain(rs), uid, deep=False)}
    for p in posts:
        e = extra.get(p["id"])
        p |= {"reposts": shared[p["id"]]["n"] if p["id"] in shared else 0, "reposted": bool(p["id"] in shared and shared[p["id"]]["mine"]),
              "quotes": quotes[p["id"]]["n"] if p["id"] in quotes else 0, "saved": p["id"] in saved, "following": p["author"]["id"] in followed,
              "quote_id": e["quote_of"] if e else None, "quote": inner.get(e["quote_of"]) if e else None,
              "link": json.loads(e["link"]) if e and e["link"] else None, "poll": _poll(p, e, uid) if e and e["poll"] else None,
              "mentions": [calls[i] for i in _called(p["content"]) if i in calls]}
    return posts


def _poll(p, e, uid: int) -> dict:
    """Sonuç, oy verene, yazara ve süre bitince herkese görünür: önce bakıp sonra oy verilmesin."""
    votes = {r[0]: r[1] for r in db.rows("SELECT option, count(*) FROM post_votes WHERE post_id=? GROUP BY 1", p["id"])}
    mine = db.val("SELECT option FROM post_votes WHERE post_id=? AND user_id=?", p["id"], uid)
    shown = mine is not None or p["author"]["id"] == uid or e["ends_at"] <= now()
    return {"options": [{"text": o, "votes": votes.get(i, 0) if shown else None} for i, o in enumerate(json.loads(e["poll"]))],
            "total": sum(votes.values()), "mine": mine, "ends_at": e["ends_at"]}


# ── Sessize alma ──────────────────────────────────────────────────────────
def _quiet_words(uid: int):
    """Sessize alınan kelimeleri tanıyan desen: "maç", "maçı" da yakalar, "çamaşır" yakalamaz."""
    words = [re.escape(r[0]) for r in db.rows("SELECT value FROM feed_mutes WHERE user_id=? AND kind='kelime'", uid)]
    return re.compile(r"(?<!\w)(?:%s)" % "|".join(words)) if words else None


def _said(p: dict) -> str:
    return " ".join([p["content"], *(o["text"] for o in (p["poll"] or {"options": []})["options"]), (p["link"] or {}).get("title", ""),
                     p["quote"]["content"] if p["quote"] else ""])


def page(ids: list[int], uid: int) -> list[dict]:
    """Görebildiği ve sessize almadığı gönderiler, verilen sırada."""
    if not ids:
        return []
    rs = {r["id"]: r for r in db.rows(f"{_POSTS} p.id IN ({','.join(str(int(i)) for i in ids)}) AND {_CLEAN}", uid)}
    posts, quiet = social._posts([rs[i] for i in ids if i in rs], uid), _quiet_words(uid)
    return [p for p in posts if not quiet or p["author"]["id"] == uid or not quiet.search(_fold(_said(p)))]


class Mute(BaseModel):
    kind: Literal["kelime", "kisi"]
    value: str


def _mutes(uid: int) -> dict:
    rs = db.rows("SELECT kind, value FROM feed_mutes WHERE user_id=? ORDER BY value", uid)
    people = _cards(int(r["value"]) for r in rs if r["kind"] == "kisi")
    return {"words": [r["value"] for r in rs if r["kind"] == "kelime"], "people": list(people.values())}


@api.get("/akis/sessiz")
async def mutes(me: Me):
    return _mutes(me["id"])


@api.put("/akis/sessiz")
async def mute(body: Mute, me: Me):
    uid = me["id"]
    limit(f"mute:{uid}", 40, 60)
    if db.val("SELECT count(*) FROM feed_mutes WHERE user_id=?", uid) >= 300:
        fail(409, "En fazla 300 kişi ve kelime sessize alınabilir.")
    value = _fold(text(body.value.lstrip("#") if body.kind == "kelime" else body.value, 40, "Kelime"))
    if body.kind == "kisi":
        if not value.isdecimal() or int(value) == uid or not db.one("SELECT 1 FROM users WHERE id=?", int(value)):
            fail(422, "Bu kişi sessize alınamaz.")
    elif len(value) < 2:
        fail(422, "En az iki harf yaz.")
    db.run("INSERT OR IGNORE INTO feed_mutes(user_id, kind, value) VALUES(?,?,?)", uid, body.kind, value)
    return _mutes(uid)


@api.delete("/akis/sessiz")
async def unmute(body: Mute, me: Me):
    db.run("DELETE FROM feed_mutes WHERE user_id=? AND kind=? AND value=?", me["id"], body.kind, body.value)
    return _mutes(me["id"])


# ── Listeler ──────────────────────────────────────────────────────────────
def rank(rs, close: dict[int, float], t: int) -> list[int]:
    """Yenilik belirleyicidir; etkileştiğin kişi en çok iki katına, ilgi gören gönderi en çok bir buçuk katına çıkar.
    Aynı kişinin sonraki her gönderisi dörtte bir geriler, kimse listeyi doldurmaz."""
    score = lambda r: (1 + (t - id_time(r["id"])) / (12 * 3600_000)) ** -1.3 \
        * (1 + close.get(r["author_id"], 0) + min(.5, math.log1p(r["likes"] + 2 * r["comments"]) / 10))  # noqa: E731
    seen, out = {}, []
    for s, r in sorted(((score(r), r) for r in rs), key=lambda x: (-x[0], -x[1]["id"])):
        n = seen[r["author_id"]] = seen.get(r["author_id"], -1) + 1
        out.append((s * .75 ** n, r["id"]))
    return [i for _, i in sorted(out, reverse=True)]


def _close(uid: int) -> dict[int, float]:
    """kişi → 0..1 yakınlık: son 60 günde verdiğin beğeni ve yorumlar, arkadaşlık, takip."""
    points = {r[0]: r[1] for r in db.rows("""SELECT p.author_id, count(*) FROM
        (SELECT post_id FROM post_likes WHERE user_id=?1 UNION ALL SELECT post_id FROM post_comments WHERE author_id=?1) x
        JOIN posts p ON p.id=x.post_id WHERE p.id>?2 AND p.author_id<>?1 GROUP BY 1""", uid, id_at(now() - 60 * DAY))}
    for r in db.rows("SELECT target_id, 4 n FROM relations WHERE user_id=?1 AND kind='friend' UNION ALL SELECT target_id, 2 FROM follows WHERE user_id=?1", uid):
        points[r[0]] = points.get(r[0], 0) + r["n"]
    return {u: min(1, math.log1p(n) / 3) for u, n in points.items()} | {uid: .5}


_SETS = {"arkadas": "SELECT ?1 UNION ALL SELECT target_id FROM relations WHERE user_id=?1 AND kind='friend'",
         "takip": "SELECT target_id FROM follows WHERE user_id=?1", "kisi": "SELECT ?4"}


@api.get("/akis")
async def timeline(me: Me, tab: Literal["sana", "arkadas", "takip", "kisi", "etiket", "kayitlar"] = "sana", order: Literal["ilgi", "tarih"] = "ilgi",
                   before: Before = LAST, tag: str = "", user: Before = 0):
    """→ {posts, more, next, rest?}. rest: sıralanmış kalan kimlikler, /akis/gonderiler ile istenir; bitince next'ten tarihle sürer."""
    uid = me["id"]
    limit(f"akis:{uid}", 120, 60)
    if tab == "kisi" and blocked_between(uid, user):  # yeniden paylaştıkları da görünmez
        return {"posts": [], "more": False, "next": 0}
    if tab == "sana" and order == "ilgi" and before == LAST:
        rs = db.rows(f"{_POSTS} {_CLEAN} ORDER BY p.id DESC LIMIT {POOL}", uid)
        ids = rank(rs, _close(uid), now())
        return {"posts": page(ids[:PAGE], uid), "rest": ids[PAGE:], "more": len(rs) == POOL, "next": rs[-1]["id"] if rs else 0}
    by = {}
    if tab in _SETS:
        # k: gönderinin ya da yeniden paylaşımın anı. Aynı gönderi bir kez, en yeni yerinde görünür.
        rs = db.rows(f"""SELECT id, max(k) k, who FROM (
              SELECT p.id, p.id k, NULL who, p.author_id, p.visibility FROM posts p WHERE p.id<?2 AND p.author_id IN ({_SETS[tab]})
              UNION ALL SELECT p.id, r.id, r.user_id, p.author_id, p.visibility FROM reposts r JOIN posts p ON p.id=r.post_id
              WHERE r.id<?2 AND p.visibility='public' AND r.user_id IN ({_SETS[tab]})
                AND r.user_id NOT IN (SELECT CAST(value AS INTEGER) FROM feed_mutes WHERE user_id=?1 AND kind='kisi')) p
            WHERE {_CLEAN if tab != 'kisi' else _VISIBLE} GROUP BY id ORDER BY k DESC LIMIT ?3""", uid, before, PAGE + 1, *([user] if tab == "kisi" else []))
        by = {r["id"]: r["who"] for r in rs if r["who"]}
    elif tab == "kayitlar":
        rs = db.rows("SELECT post_id id, at k FROM post_saves WHERE user_id=? AND at<? ORDER BY at DESC LIMIT ?", uid, before, PAGE + 1)
    elif tab == "etiket":
        _index()
        rs = db.rows(f"SELECT p.id, p.id k FROM post_tags t JOIN posts p ON p.id=t.post_id WHERE t.tag=?4 AND p.id<?2 AND {_CLEAN} ORDER BY p.id DESC LIMIT ?3",
                     uid, before, PAGE + 1, _fold(tag.lstrip("#"))[:50])
    else:
        rs = db.rows(f"SELECT p.id, p.id k FROM posts p WHERE p.id<?2 AND {_CLEAN} ORDER BY p.id DESC LIMIT ?3", uid, before, PAGE + 1)
    ids, who = [r["id"] for r in rs[:PAGE]], _cards(by.values())
    if tab in ("kisi", "kayitlar"):  # kişinin sayfasında ve kendi kayıtlarında sessize alma uygulanmaz
        found = {r["id"]: r for r in db.rows(f"{_POSTS} p.id IN ({','.join(map(str, ids)) or 'NULL'}) AND {_VISIBLE}", uid)}
        posts = social._posts([found[i] for i in ids if i in found], uid)
    else:
        posts = page(ids, uid)
    for p in posts:
        p["by"] = who.get(by.get(p["id"]))
    return {"posts": posts, "more": len(rs) > PAGE, "next": rs[len(ids) - 1]["k"] if ids else 0}


@api.get("/akis/gonderiler")
async def some(me: Me, ids: Annotated[str, Query(pattern=r"^\d{1,16}(,\d{1,16}){0,19}$")]):
    limit(f"akis:{me['id']}", 120, 60)
    return page([int(i) for i in ids.split(",")], me["id"])


@api.get("/akis/etiketler")
async def trends(me: Me, q: str = ""):
    """Son üç günün etiketleri: yalnızca insanların herkese açık gönderilerinden, önce kaç ayrı kişinin yazdığına bakılır."""
    _index()
    limit(f"etiket:{me['id']}", 60, 30)
    quiet, q = _quiet_words(me["id"]), _fold(q.strip().lstrip("#"))[:50]
    rs = db.rows(f"""SELECT t.tag, max(t.label) label, count(DISTINCT p.author_id) people, count(*) posts FROM post_tags t JOIN posts p ON p.id=t.post_id
        WHERE p.id>?2 AND p.visibility='public' AND substr(t.tag, 1, length(?3))=?3 AND {_CLEAN} GROUP BY t.tag
        ORDER BY people DESC, posts DESC, max(p.id) DESC LIMIT 20""", me["id"], id_at(now() - 3 * DAY), q)
    return [dict(r) for r in rs if not quiet or not quiet.search(r["tag"])][:10]


# ── Takip ─────────────────────────────────────────────────────────────────
def follow_state(uid: int, target: int) -> dict:
    has = lambda a, b: bool(db.one("SELECT 1 FROM follows WHERE user_id=? AND target_id=?", a, b))  # noqa: E731
    return {"following": has(uid, target), "follows_me": has(target, uid), "followers": db.val("SELECT count(*) FROM follows WHERE target_id=?", target)}


@api.put("/users/{uid}/follow")
async def follow(uid: Id, me: Me):
    limit(f"follow:{me['id']}", 40, 300)
    social._row(uid)
    social.no_bot(uid, "Bu hesap bir bot, takip edilemez.")
    if uid == me["id"]:
        fail(422, "Kendini takip edemezsin.")
    if blocked_between(me["id"], uid):
        fail(404, "Kullanıcı bulunamadı.")
    if db.run("INSERT OR IGNORE INTO follows(user_id, target_id, at) VALUES(?,?,?)", me["id"], uid, now()).rowcount:
        notify(uid, "follow", me["id"])
    return follow_state(me["id"], uid)


@api.delete("/users/{uid}/follow")
async def unfollow(uid: Id, me: Me):
    db.run("DELETE FROM follows WHERE user_id=? AND target_id=?", me["id"], uid)
    return follow_state(me["id"], uid)


@api.get("/akis/oneriler")
async def who_to_follow(me: Me):
    """Son 30 günde herkese açık paylaşan, arkadaşın olmayan ve henüz takip etmediğin insanlar."""
    return [{"user": views.user(r["author_id"]), "posts": r["n"]} for r in db.rows(f"""
        SELECT p.author_id, count(*) n FROM posts p WHERE p.visibility='public' AND p.id>?2 AND p.author_id<>?1 AND {_CLEAN}
          AND p.author_id NOT IN (SELECT target_id FROM follows WHERE user_id=?1 UNION SELECT target_id FROM relations WHERE user_id=?1 AND kind='friend')
        GROUP BY 1 ORDER BY (SELECT count(*) FROM follows WHERE target_id=p.author_id) DESC, max(p.id) DESC LIMIT 5""", me["id"], id_at(now() - 30 * DAY))]


# ── Yeniden paylaş, kaydet, oy ver ────────────────────────────────────────
def _tell(pid: int, author: int, uid: int):
    n = db.val("SELECT count(*) FROM reposts WHERE post_id=?", pid)
    hub.push({uid, *audience(author, pid)}, "post_update", {"id": pid, "reposts": n})
    return {"id": pid, "reposts": n, "reposted": bool(db.one("SELECT 1 FROM reposts WHERE post_id=? AND user_id=?", pid, uid))}


@api.put("/posts/{pid}/repost")
async def repost(pid: Id, me: Me):
    limit(f"repost:{me['id']}", 30, 300)
    r = _post(pid, me["id"])
    if r["visibility"] != "public":
        fail(422, "Yalnızca herkese açık gönderiler yeniden paylaşılabilir.")
    if db.run("INSERT OR IGNORE INTO reposts(id, user_id, post_id) VALUES(?,?,?)", new_id(), me["id"], pid).rowcount:
        notify(r["author_id"], "post_repost", me["id"], {"post_id": pid, "text": r["content"][:100]})
    return _tell(pid, r["author_id"], me["id"])


@api.delete("/posts/{pid}/repost")
async def unrepost(pid: Id, me: Me):
    limit(f"repost:{me['id']}", 30, 300)
    r = _post(pid, me["id"])
    db.run("DELETE FROM reposts WHERE post_id=? AND user_id=?", pid, me["id"])
    return _tell(pid, r["author_id"], me["id"])


@api.put("/posts/{pid}/save")
async def save(pid: Id, me: Me):
    limit(f"psave:{me['id']}", 60, 60)
    _post(pid, me["id"])
    db.run("INSERT OR IGNORE INTO post_saves(user_id, post_id, at) VALUES(?,?,?)", me["id"], pid, new_id())
    return {"saved": True}


@api.delete("/posts/{pid}/save")
async def unsave(pid: Id, me: Me):
    db.run("DELETE FROM post_saves WHERE user_id=? AND post_id=?", me["id"], pid)
    return {"saved": False}


class Vote(BaseModel):
    option: int = Field(ge=0, le=3)


@api.post("/posts/{pid}/vote")
async def vote(pid: Id, body: Vote, me: Me):
    limit(f"vote:{me['id']}", 30, 60)
    r = _post(pid, me["id"])
    e = db.one("SELECT * FROM post_extra WHERE post_id=? AND poll<>''", pid) or fail(404, "Anket bulunamadı.")
    if e["ends_at"] <= now():
        fail(409, "Anketin süresi doldu.")
    if body.option >= len(json.loads(e["poll"])):
        fail(422, "Böyle bir seçenek yok.")
    if not db.run("INSERT OR IGNORE INTO post_votes(post_id, user_id, option) VALUES(?,?,?)", pid, me["id"], body.option).rowcount:
        fail(409, "Bu ankette zaten oy verdin.")
    return _poll(social._plain([r])[0], e, me["id"])


@api.get("/posts/{pid}/people")
async def people(pid: Id, me: Me, kind: Literal["begeni", "paylasim"] = "begeni"):
    """Beğenenler ya da yeniden paylaşanlar; engelliler görünmez."""
    limit(f"people:{me['id']}", 60, 60)
    _post(pid, me["id"])
    table = "post_likes" if kind == "begeni" else "reposts"
    rs = db.rows(f"""SELECT u.*, EXISTS(SELECT 1 FROM follows WHERE user_id=?1 AND target_id=u.id) following FROM (SELECT user_id author_id FROM {table} WHERE post_id=?2) p
                     JOIN users u ON u.id=p.author_id WHERE {_NOT_BLOCKED} LIMIT 200""", me["id"], pid)
    return [{"user": views.user(u), "following": bool(u["following"])} for u in rs]


# ── Yorum dalları ─────────────────────────────────────────────────────────
def comment_extras(items: list[dict], uid: int) -> list[dict]:
    if not items:
        return items
    ids = [c["id"] for c in items]
    parents = dict(db.rows(f"SELECT comment_id, parent_id FROM comment_parents WHERE comment_id IN ({_marks(ids)})", *ids))
    likes = {r[0]: r for r in db.rows(f"SELECT comment_id, count(*) n, sum(user_id={int(uid)}) mine FROM comment_likes WHERE comment_id IN ({_marks(ids)}) GROUP BY 1", *ids)}
    calls = _cards(i for c in items for i in _called(c["content"]))
    for c in items:
        k = likes.get(c["id"])
        c |= {"parent_id": parents.get(c["id"]), "likes": k["n"] if k else 0, "liked": bool(k and k["mine"]),
              "mentions": [calls[i] for i in _called(c["content"]) if i in calls]}
    return items


def reply_to(parent: int | None, pid: int, uid: int):
    """Yanıtlanan yorumun yazarı; yorum bu gönderiye ait olmalı."""
    if not parent:
        return None
    who = db.val("SELECT author_id FROM post_comments WHERE id=? AND post_id=?", parent, pid)
    if who is None or blocked_between(uid, who):
        fail(404, "Yanıtladığın yorum silinmiş.")
    return who


def _comment(cid: int, uid: int):
    r = db.one("SELECT * FROM post_comments WHERE id=?", cid) or fail(404, "Yorum bulunamadı.")
    _post(r["post_id"], uid)
    if blocked_between(uid, r["author_id"]):
        fail(404, "Yorum bulunamadı.")


@api.put("/comments/{cid}/like")
async def like_comment(cid: Id, me: Me):
    limit(f"like:{me['id']}", 60, 60)
    _comment(cid, me["id"])
    db.run("INSERT OR IGNORE INTO comment_likes(comment_id, user_id) VALUES(?,?)", cid, me["id"])
    return {"liked": True, "likes": db.val("SELECT count(*) FROM comment_likes WHERE comment_id=?", cid)}


@api.delete("/comments/{cid}/like")
async def unlike_comment(cid: Id, me: Me):
    limit(f"like:{me['id']}", 60, 60)
    _comment(cid, me["id"])
    db.run("DELETE FROM comment_likes WHERE comment_id=? AND user_id=?", cid, me["id"])
    return {"liked": False, "likes": db.val("SELECT count(*) FROM comment_likes WHERE comment_id=?", cid)}


# ── Gizle ve raporla ──────────────────────────────────────────────────────
@api.put("/posts/{pid}/hide")
async def hide(pid: Id, me: Me):
    limit(f"hide:{me['id']}", 60, 60)
    _post(pid, me["id"])
    db.run("INSERT OR IGNORE INTO post_hides(user_id, post_id) VALUES(?,?)", me["id"], pid)
    return {"ok": True}


@api.delete("/posts/{pid}/hide")
async def unhide(pid: Id, me: Me):
    db.run("DELETE FROM post_hides WHERE user_id=? AND post_id=?", me["id"], pid)
    return {"ok": True}


class NewReport(BaseModel):
    reason: REASONS
    note: str = ""


@api.post("/posts/{pid}/report")
async def report(pid: Id, body: NewReport, me: Me):
    """Gönderiler sunucuya bağlı değildir: raporu site yöneticisi görür. Raporlayan gönderiyi bir daha görmez."""
    r = _post(pid, me["id"])
    if r["author_id"] == me["id"]:
        fail(422, "Kendi gönderini raporlayamazsın.")
    note = text(body.note, 500, "Açıklama", False)
    if db.one("SELECT 1 FROM post_reports WHERE post_id=? AND reporter_id=?", pid, me["id"]):
        fail(409, "Bu gönderiyi zaten raporladın.")
    limit(f"report:{me['id']}", 5, 600)
    db.insert("post_reports", id=new_id(), post_id=pid, author_id=r["author_id"], reporter_id=me["id"], reason=body.reason, note=note, content=r["content"])
    db.run("INSERT OR IGNORE INTO post_hides(user_id, post_id) VALUES(?,?)", me["id"], pid)
    bosses = {db.val("SELECT id FROM users WHERE username=?", n) for n in site_admins()} | {db.val("SELECT user_id FROM site_owner WHERE slot=1")}
    for boss in bosses:
        if boss and is_site_admin(boss) and boss not in (me["id"], r["author_id"]):
            notify(boss, "post_report", None, {"reason": body.reason, "text": r["content"][:200]})
    return {"ok": True}


def _boss(me):
    if not is_site_admin(me["id"]):
        fail(404, "Bulunamadı.")


@api.get("/admin/post-reports")
async def reports(me: Me):
    _boss(me)
    return [{"id": r["id"], "reason": r["reason"], "note": r["note"], "content": r["content"], "created_at": id_time(r["id"]), "post_id": r["post_id"],
             "author": views.user(r["author_id"]), "reporter": views.user(r["reporter_id"]),
             "media": json.loads(db.val("SELECT media FROM posts WHERE id=?", r["post_id"]) or "[]")}
            for r in db.rows("SELECT * FROM post_reports WHERE status='open' ORDER BY id DESC LIMIT 50")]


class Verdict(BaseModel):
    remove: bool


@api.post("/admin/post-reports/{rid}")
async def settle(rid: Id, body: Verdict, me: Me):
    _boss(me)
    r = db.one("SELECT * FROM post_reports WHERE id=? AND status='open'", rid) or fail(404, "Rapor bulunamadı.")
    if body.remove:
        ids = audience(r["author_id"], r["post_id"])
        db.run("DELETE FROM posts WHERE id=?", r["post_id"])
        hub.push(ids, "post_delete", {"id": r["post_id"]})
        db.insert("site_log", id=new_id(), actor_id=me["id"], server="Akış", action="Raporlanan gönderiyi kaldırdı", detail=r["content"][:500])
    db.run("UPDATE post_reports SET status=?, by_id=? WHERE post_id=? AND status='open'", "removed" if body.remove else "dismissed", me["id"], r["post_id"])
    return {"ok": True}
