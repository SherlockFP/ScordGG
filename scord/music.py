"""Müzik botu: ses kanalında herkesin aynı anda dinlediği ortak çalar.

Sunucu ses taşımaz; yalnızca sırayı ve "hangi parça, kaçıncı saniyede" bilgisini tutar. Tarayıcılar YouTube'u kendi
oynatıcılarıyla, yüklenmiş ses dosyalarını doğrudan çalar ve bu konuma kilitlenir.
"""
import asyncio
import html
import json
import logging
import os
import random
import re
from typing import Literal
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from fastapi import APIRouter
from pydantic import BaseModel, Field

from . import db, hub, voice, ws
from .core import CONNECT, MOVE, MUSIC, Me, audit, can_view, channel, fail, limit, member, new_id, now, perms, text
from .social import Before as Num, Id

api = APIRouter(prefix="/api/music")
log = logging.getLogger("scord")
sessions: dict[int, dict] = {}  # kanal → çalan, sıra, konum
MAX_QUEUE, MAX_PAST, MAX_LIST, MAX_LISTS, KEEP_HISTORY = 100, 30, 200, 50, 300
LEAD = 400  # ms: parça bu kadar sonra başlar; herkes yükleyip aynı anda baştan başlar
GRACE = 30  # sn: odadaki son kişinin sayfası yenilenirse sıra kaybolmasın
UNTITLED = "YouTube videosu"
YT_ID = re.compile(r"[\w-]{11}", re.ASCII)
_shown: dict[int, dict] = {}  # kanal → kenar çubuğuna en son bildirilen parça
_tasks = set()


# ── Yetki ─────────────────────────────────────────────────────────────────
def boss(ch, uid: int) -> bool:
    """Müzik kontrolü yetkisi. MOVE da yeter: bu yetki gelmeden önce kurulmuş moderatör rolleri botu yönetebilsin."""
    return ch["server_id"] is None or bool(perms(ch["server_id"], uid) & (MUSIC | MOVE))


def may(ch, m: dict, uid: int) -> bool:
    return boss(ch, uid) or not m["dj"] and m["host"] == uid


def _dj(ch) -> bool:
    return bool(ch["server_id"] and db.val("SELECT dj FROM music_settings WHERE server_id=?", ch["server_id"]))


def _guard(ch, m: dict, uid: int):
    if not may(ch, m, uid):
        fail(403, "DJ modu açık. Müziği yalnızca Müzik kontrolü yetkisi olanlar yönetebilir." if m["dj"]
             else "Müziği yalnızca başlatan kişi ya da Müzik kontrolü yetkisi olanlar yönetebilir. Şarkıyı geçmek için oy verebilirsin.")


# ── Durum ─────────────────────────────────────────────────────────────────
def _need(cid: int) -> int:
    return len(voice.rooms.get(cid, ())) // 2 + 1


def state(cid: int) -> dict | None:
    m = sessions.get(cid)
    return m and {k: m[k] for k in ("current", "queue", "past", "playing", "pos", "at", "repeat", "dj", "host")} | {"votes": sorted(m["votes"]), "need": _need(cid)}


def brief(cid: int) -> dict | None:
    """Kanalı gören ama içinde olmayanlara yeten özet."""
    m = sessions.get(cid)
    return {k: m["current"][k] for k in ("kind", "id", "title", "artist")} | {"playing": m["playing"]} if m and cid in voice.rooms else None


def briefs(ids) -> dict:
    return {cid: b for cid in ids if (b := brief(cid))}


def _sync(cid: int):
    voice._room_send(cid, "music", {"channel_id": cid, "state": state(cid), "now": now()})
    b = brief(cid)
    if b == _shown.get(cid):
        return
    if b:
        _shown[cid] = b
    else:
        _shown.pop(cid, None)
    ch = db.one("SELECT * FROM channels WHERE id=?", cid)
    if ch:
        hub.push(hub.channel_users(ch), "music_bot", {"channel_id": cid, "track": b})


def _note(cid: int, message: str):
    voice._room_send(cid, "music_note", {"channel_id": cid, "text": message})


def _hold(m: dict):
    m.update(pos=voice._pos({}, m), at=now(), playing=False)


def _quiet_watch(cid: int):
    """İki ses üst üste binmesin: müzik başlayınca birlikte izleme durur."""
    w = voice.watches.get(cid)
    if w and w["playing"]:
        _hold(w)
        voice._room_send(cid, "watch", {"channel_id": cid, "state": w, "now": now()})
        _note(cid, "Müzik başladı, birlikte izleme duraklatıldı.")


def watch_started(cid: int):
    """voice.watch çağırır: birlikte izleme oynuyorsa müzik durur."""
    m = sessions.get(cid)
    if m and m["playing"]:
        _hold(m)
        _note(cid, "Birlikte izleme başladı, müzik duraklatıldı.")
        _sync(cid)


def _play(cid: int, m: dict, track: dict):
    """Her çalışta yeni anahtar: "bitti" bildirimi yalnızca o çalışa aittir, geç gelen ikincisi sıradakini geçmez."""
    m.update(current=track | {"key": new_id()}, playing=True, pos=0, at=now() + LEAD, votes=set(), failed=set())
    _quiet_watch(cid)
    db.run("""INSERT INTO music_history(id, channel_id, ref, title, artist, length, plays, at) VALUES(?,?,?,?,?,?,1,?)
              ON CONFLICT(channel_id, ref) DO UPDATE SET plays=plays+1, at=excluded.at, title=excluded.title, artist=excluded.artist, length=max(length, excluded.length)""",
           new_id(), cid, f"{track['kind']}:{track['id']}", track["title"], track["artist"], track["length"], now())
    db.run("DELETE FROM music_history WHERE channel_id=?1 AND at < (SELECT at FROM music_history WHERE channel_id=?1 ORDER BY at DESC LIMIT 1 OFFSET ?2)", cid, KEEP_HISTORY)


def _next(cid: int, m: dict, natural=False, drop=False):
    cur = m["current"]
    if natural and m["repeat"] == "one":
        return _play(cid, m, cur)
    m["past"] = [cur, *m["past"]][:MAX_PAST]
    if m["repeat"] == "all" and not drop:
        m["queue"].append(cur)
    if m["queue"]:
        _play(cid, m, m["queue"].pop(0))
    else:
        sessions.pop(cid)


# ── Odaya giriş çıkış (voice.py çağırır) ──────────────────────────────────
def joined(c, cid: int):
    m = sessions.get(cid)
    if not m:
        return c.send("music", {"channel_id": cid, "state": None, "now": now()})  # boşsa da: yeniden bağlananda bitmiş müzik kalmasın
    if timer := m.pop("timer", None):
        timer.cancel()
        m.update(at=now(), playing=m.pop("resume"))
        if m["host"] not in voice.rooms[cid]:
            m["host"] = c.uid
    _sync(cid)


def left(cid: int, uid: int):
    m, room = sessions.get(cid), voice.rooms.get(cid)
    if not m or "timer" in m:
        return
    if not room:
        m["resume"] = m["playing"]
        _hold(m)
        m["timer"] = asyncio.get_running_loop().call_later(GRACE, _expire, cid)
    else:
        if uid == m["host"]:
            m["host"] = next((t["by"]["id"] for t in (m["current"], *m["queue"]) if t["by"]["id"] in room), next(iter(room)))
        _count(cid, m, uid)
    _sync(cid)


def _expire(cid: int):
    if cid not in voice.rooms:
        sessions.pop(cid, None)


def _count(cid: int, m: dict, gone: int | None = None):
    """Oylar ya da oda değişince: çoğunluk geçmek istiyorsa geçer, çoğunlukta oynamıyorsa atlar."""
    m["votes"].discard(gone)
    m["failed"].discard(gone)
    title = m["current"]["title"]
    if len(m["failed"]) >= _need(cid):
        _note(cid, f"{title} oynatılamıyor, atlandı.")
        _next(cid, m, drop=True)
    elif len(m["votes"]) >= _need(cid):
        _note(cid, f"{title} oylamayla geçildi.")
        _next(cid, m)


# ── Komutlar ──────────────────────────────────────────────────────────────
@ws.on("music")
def command(c, d):
    cid = voice.where.get(c.uid)
    if not cid:
        fail(403, "Önce bir ses kanalına katıl.")
    limit(f"music:{c.uid}", 40, 10)
    ch, m, action, uid = db.one("SELECT * FROM channels WHERE id=?", cid), sessions.get(cid), d["action"], c.uid
    if action == "dj":
        if not ch["server_id"]:
            fail(422, "DJ modu yalnızca sunucu kanallarında kullanılır.")
        if not boss(ch, uid):
            fail(403, "DJ modunu yalnızca Müzik kontrolü yetkisi olanlar değiştirebilir.")
        on = bool(d["on"])
        db.run("INSERT INTO music_settings(server_id, dj) VALUES(?,?) ON CONFLICT(server_id) DO UPDATE SET dj=excluded.dj", ch["server_id"], on)
        for other, s in sessions.items():
            if db.val("SELECT server_id FROM channels WHERE id=?", other) == ch["server_id"]:
                s["dj"] = on
                _sync(other)
        return
    if not m:
        return c.send("music", {"channel_id": cid, "state": None, "now": now()})
    cur, queue, key = m["current"], m["queue"], d.get("key")
    if action in ("vote", "fail", "end", "meta"):
        if action == "meta":
            return _learn(ch, m, uid, d)
        if key != cur["key"]:  # o parça zaten geçildi
            return
        if action == "end":
            # Süre biliniyorsa bitişi herkes bildirebilir; bilinmiyorsa yalnızca zaten geçebilecek olan.
            if not (cur["length"] and voice._pos({}, m) >= cur["length"] - 3 or cur["by"]["id"] == uid or may(ch, m, uid)):
                return
            _next(cid, m, natural=True)
        else:
            if action == "vote":
                m["votes"] ^= {uid}
            else:
                m["failed"].add(uid)
            _count(cid, m)
        return _sync(cid)
    if action == "remove":
        t = _find(queue, key)
        if t["by"]["id"] != uid or m["dj"]:
            _guard(ch, m, uid)
        queue.remove(t)
    elif action == "next":
        if key is not None and key != cur["key"]:
            return
        if cur["by"]["id"] != uid or m["dj"]:
            _guard(ch, m, uid)
        _next(cid, m)
    else:
        _guard(ch, m, uid)
        if action == "play":
            if not m["playing"]:
                m.update(at=now(), playing=True)
                _quiet_watch(cid)
        elif action == "pause":
            _hold(m)
        elif action == "seek":
            m.update(pos=voice._pos({"pos": d["pos"]}, m), at=now())
        elif action == "prev":
            if voice._pos({}, m) > 4 or not (m["past"] or m["repeat"] == "all" and queue):
                m.update(pos=0, at=now())
            else:  # "sıra" tekrarında sıra bir halkadır: önceki parça sondakidir
                back = queue.pop() if m["repeat"] == "all" and queue else m["past"].pop(0)
                queue.insert(0, cur)
                _play(cid, m, back)
        elif action == "jump":
            t = _find(queue, key)
            queue.remove(t)
            queue.insert(0, t)
            _next(cid, m)
        elif action == "move":
            t = _find(queue, key)
            queue.remove(t)
            queue.insert(voice._id(d["to"]), t)
        elif action == "shuffle":
            random.shuffle(queue)
        elif action == "clear":
            queue.clear()
        elif action == "repeat":
            if d["mode"] not in ("off", "one", "all"):
                raise ValueError
            m["repeat"] = d["mode"]
        elif action == "stop":
            sessions.pop(cid)
            name = db.val("SELECT name FROM users WHERE id=?", uid)
            _note(cid, f"{name} müziği durdurdu.")
            if ch["server_id"] and m["host"] != uid:
                audit(ch["server_id"], uid, "Müzik botunu çıkardı", ch["name"])
        else:
            raise ValueError
    _sync(cid)


def _find(queue: list, key) -> dict:
    t = next((t for t in queue if t["key"] == key), None)
    return t or fail(404, "Bu şarkı artık sırada değil.")


def _learn(ch, m: dict, uid: int, d: dict):
    """Oynatıcının bildirdiği süre ve (sunucu öğrenememişse) başlık."""
    t = next((t for t in (m["current"], *m["queue"]) if t["key"] == d["key"]), None)
    length = d.get("length") or 0
    if type(length) not in (int, float) or not 0 <= length <= 86400:
        raise ValueError
    if not t:
        return
    changed = False
    if length and abs(length - t["length"]) > 1 and (not t["length"] or t["by"]["id"] == uid or may(ch, m, uid)):
        t["length"], changed = round(length, 1), True
    if t["title"] == UNTITLED and (title := text(d.get("title"), 200, "Başlık", False)):
        t["title"], changed = title, True
    if changed:
        for x in m["queue"]:
            if (x["kind"], x["id"]) == (t["kind"], t["id"]):
                x["length"] = t["length"]
        db.run("UPDATE music_history SET title=?, length=? WHERE channel_id=? AND ref=?", t["title"], t["length"], ch["id"], f"{t['kind']}:{t['id']}")
        _sync(ch["id"])


# ── YouTube bilgisi ───────────────────────────────────────────────────────
_titles: dict[str, tuple[str, str]] = {}
_found: dict[str, tuple[int, list]] = {}  # arama kotası günde yaklaşık 100: sonuçlar bir gün saklanır


def _json(url: str, headers=None):
    with urlopen(Request(url, headers=headers or {}), timeout=4) as r:
        return json.load(r)


def _trim(cache: dict, size: int):
    while len(cache) > size:
        del cache[next(iter(cache))]


async def _describe(vid: str) -> tuple[str, str] | None:
    """(başlık, kanal). None: böyle bir video yok ya da başka sitede oynatılamıyor. Ulaşılamazsa başlığı oynatıcı bildirir."""
    if vid not in _titles:
        try:
            d = await asyncio.to_thread(_json, "https://www.youtube.com/oembed?" + urlencode({"format": "json", "url": f"https://www.youtube.com/watch?v={vid}"}))
            _titles[vid] = str(d["title"])[:200], str(d.get("author_name") or "")[:100]
            _trim(_titles, 3000)
        except HTTPError as e:
            if e.code in (400, 401, 404):
                return None
            return UNTITLED, ""
        except (OSError, ValueError, KeyError, TypeError):
            return UNTITLED, ""
    return _titles[vid]


def _youtube(key: str, q: str) -> list[dict]:
    d = _json("https://www.googleapis.com/youtube/v3/search?" + urlencode({"part": "snippet", "type": "video", "videoEmbeddable": "true",
              "maxResults": 10, "regionCode": "TR", "q": q}), {"X-Goog-Api-Key": key})
    return [{"kind": "yt", "id": i["id"]["videoId"], "title": html.unescape(i["snippet"]["title"])[:200],
             "artist": html.unescape(i["snippet"]["channelTitle"])[:100], "length": 0} for i in d["items"] if YT_ID.fullmatch(i["id"]["videoId"])]


def _fold(s: str) -> str:
    return s.replace("İ", "i").replace("I", "ı").lower().translate(str.maketrans("ığüşöç", "igusoc"))


def _local(ch, uid: int, q: str) -> list[dict]:
    """Daha önce çalınanlar ve kayıtlı listeler içinde arar; YouTube anahtarı olmadan da çalışır."""
    words, out = _fold(q).split(), {}
    rooms = [c["id"] for c in db.rows("SELECT * FROM channels WHERE server_id=?", ch["server_id"]) if can_view(c, uid)] if ch["server_id"] else [ch["id"]]
    pool = [_past(r) for r in db.rows(f"SELECT * FROM music_history WHERE channel_id IN ({','.join('?' * len(rooms))}) ORDER BY plays DESC, at DESC LIMIT 3000", *rooms)]
    for p in _visible(uid, ch["server_id"]):
        pool += json.loads(p["items"])
    for t in pool:
        hay = _fold(f"{t['title']} {t['artist']}")
        if all(w in hay for w in words) and _exists(t):
            out.setdefault((t["kind"], t["id"]), {k: t[k] for k in ("kind", "id", "title", "artist", "length")})
            if len(out) == 20:
                break
    return list(out.values())


async def _search(ch, uid: int, q: str) -> dict:
    key, q, items, error = os.environ.get("SCORD_YOUTUBE_KEY", "").strip(), text(q, 100, "Arama"), [], ""
    if key:
        at, items = _found.get(_fold(q), (0, None))
        if items is None or now() - at > 86400_000:
            try:
                items = await asyncio.to_thread(_youtube, key, q)
                _found[_fold(q)] = now(), items
                _trim(_found, 1000)
                _titles.update({i["id"]: (i["title"], i["artist"]) for i in items})
            except (OSError, ValueError, KeyError, TypeError) as e:
                log.warning("YouTube araması yanıt vermedi: %s %s", type(e).__name__, getattr(e, "code", ""))
                items, error = [], "YouTube araması şu an yanıt vermiyor (günlük arama sınırı dolmuş olabilir)."
    else:
        error = "Bu sunucuda YouTube'da adıyla arama kapalı."
    known = {i["id"] for i in items}
    return {"youtube": bool(key), "error": error, "items": [i | {"from": "youtube"} for i in items] + [i | {"from": "local"} for i in _local(ch, uid, q) if i["id"] not in known]}


# ── Parça ekleme ──────────────────────────────────────────────────────────
class Ref(BaseModel):
    kind: Literal["yt", "file"]
    id: str = Field(max_length=80)
    title: str = Field("", max_length=200)
    artist: str = Field("", max_length=100)
    length: float = Field(0, ge=0, le=86400)


class Add(BaseModel):
    q: str = Field("", max_length=300)
    items: list[Ref] = Field([], max_length=MAX_LIST)
    playlist: Num | None = None
    where: Literal["end", "next", "now"] = "end"


def _file(id_: str):
    up = db.one("SELECT * FROM uploads WHERE id=?", id_)
    return up if up and up["type"].startswith("audio/") else None


def _exists(t: dict) -> bool:
    return t["kind"] == "yt" or bool(_file(t["id"]))


def _past(r) -> dict:
    kind, _, id_ = r["ref"].partition(":")
    return {"kind": kind, "id": id_, "title": r["title"], "artist": r["artist"], "length": r["length"]}


def _check(refs: list[Ref]) -> list[dict]:
    """İstemcinin verdiği kimlikleri doğrular. YouTube başlıkları sunucudan sorulur, istemcininkine güvenilmez."""
    out = []
    for r in refs:
        if r.kind == "file":
            up = _file(r.id) or fail(422, "Bu ses dosyası artık yok ya da bir ses dosyası değil.")
            out.append({"kind": "file", "id": up["id"], "title": text(r.title, 200, "Başlık", False) or up["name"].rpartition(".")[0] or up["name"], "artist": "", "length": round(r.length, 1)})
        else:
            if not YT_ID.fullmatch(r.id):
                fail(422, "Geçerli bir YouTube bağlantısı yapıştır.")
            old = db.one("SELECT title, artist, length FROM music_history WHERE ref=? AND title<>? ORDER BY length DESC", f"yt:{r.id}", UNTITLED)
            title, artist = _titles.get(r.id) or old and old[:2] or (UNTITLED, "")
            out.append({"kind": "yt", "id": r.id, "title": title, "artist": artist, "length": old["length"] if old else 0})
    return out


async def _tracks(refs: list[Ref]) -> list[dict]:
    out = _check(refs)
    if len(out) == 1 and out[0]["title"] == UNTITLED:
        known = await _describe(out[0]["id"]) or fail(422, "Bu video bulunamadı ya da başka sitelerde oynatılmasına izin verilmiyor.")
        out[0].update(title=known[0], artist=known[1])
    return out


async def _resolve(ch, uid: int, q: str) -> list[dict]:
    """Yazılanı parçaya çevirir: bağlantı, video kimliği ya da şarkı adı."""
    if re.search(r"(?:youtu\.be|youtube(?:-nocookie)?\.com)/", q):
        return await _tracks([Ref(kind="yt", id=voice.video_id(q))])
    # 11 harfli bir şarkı adı kimlik sanılmasın: gerçek kimliklerde rakam ya da büyük harf olur, olmayan video da ada göre aranır
    if YT_ID.fullmatch(q) and re.search(r"[A-Z0-9]", q) and (known := await _describe(q)):
        return [{"kind": "yt", "id": q, "title": known[0], "artist": known[1], "length": 0}]
    if "://" in q:
        fail(422, "Yalnızca YouTube bağlantıları çalınabilir. Ses dosyasını bilgisayarından da ekleyebilirsin.")
    found = await _search(ch, uid, q)
    if not found["items"]:
        fail(404, f"“{q}” bulunamadı." if not found["error"] else
             f"“{q}” önceki şarkılarda ve listelerde yok. {found['error']} YouTube bağlantısını yapıştır ya da bir ses dosyası seç.")
    return [{k: found["items"][0][k] for k in ("kind", "id", "title", "artist", "length")}]


def _room(channel_id: int, uid: int):
    ch, _ = channel(channel_id, uid, CONNECT)
    if voice.where.get(uid) != channel_id:
        fail(409, "Önce bu ses kanalına katıl.")
    return ch


@api.post("/{channel_id}/add")
async def add(channel_id: Id, body: Add, me: Me):
    uid = me["id"]
    ch = _room(channel_id, uid)
    limit(f"madd:{uid}", 20, 30)
    if body.playlist is not None:
        tracks = [t for t in json.loads(_playlist(body.playlist, uid)["items"]) if _exists(t)]
    else:
        tracks = await _tracks(body.items) if body.items else await _resolve(ch, uid, text(body.q, 300, "Şarkı"))
    if not tracks:
        fail(422, "Eklenecek şarkı yok.")
    ch = _room(channel_id, uid)  # beklerken odadan ayrılmış olabilir
    if _dj(ch) and not boss(ch, uid):
        fail(403, "DJ modu açık. Şarkıyı yalnızca Müzik kontrolü yetkisi olanlar ekleyebilir.")
    m = sessions.get(channel_id)
    if m and body.where != "end":
        _guard(ch, m, uid)
    if not m:
        m = {"current": None, "queue": [], "past": [], "playing": True, "pos": 0, "at": now(), "repeat": "off", "dj": _dj(ch), "host": uid, "votes": set(), "failed": set()}
    space = MAX_QUEUE - len(m["queue"]) + (not m["current"])
    if space <= 0:
        fail(422, f"Sıra dolu. En fazla {MAX_QUEUE} şarkı beklenebilir.")
    by = {"id": uid, "name": me["name"]}
    fresh = [{k: t[k] for k in ("kind", "id", "title", "artist", "length")} | {"by": by, "key": new_id()} for t in tracks[:space]]
    first = fresh[0]
    started = not m["current"] or body.where == "now"
    m["queue"][0 if body.where != "end" else len(m["queue"]):] = fresh + (m["queue"] if body.where != "end" else [])
    if not m["current"]:
        sessions[channel_id] = m
        _play(channel_id, m, m["queue"].pop(0))
    elif body.where == "now":
        _next(channel_id, m, drop=True)
    _sync(channel_id)
    if any(t["title"] == UNTITLED for t in fresh):
        task = asyncio.create_task(_name_all(channel_id, [t["id"] for t in fresh if t["title"] == UNTITLED]))
        _tasks.add(task)
        task.add_done_callback(_tasks.discard)
    return {"added": len(fresh), "skipped": len(tracks) - len(fresh), "title": first["title"], "started": started}


async def _name_all(cid: int, ids: list[str]):
    """Listeden gelen parçaların adları arkadan tamamlanır; ekleme beklemez."""
    gate = asyncio.Semaphore(6)

    async def one(vid):
        async with gate:
            return vid, await _describe(vid)
    names = dict(await asyncio.gather(*(one(v) for v in dict.fromkeys(ids))))
    m = sessions.get(cid)
    if not m:
        return
    for t in (m["current"], *m["queue"]):
        if t["title"] == UNTITLED and names.get(t["id"]):
            t["title"], t["artist"] = names[t["id"]]
    db.run("UPDATE music_history SET title=?, artist=? WHERE channel_id=? AND ref=?", m["current"]["title"], m["current"]["artist"], cid, f"{m['current']['kind']}:{m['current']['id']}")
    m["queue"][:] = [t for t in m["queue"] if t["id"] not in names or names[t["id"]]]  # silinmiş ya da gömülmesi kapalı videolar
    _sync(cid)


@api.get("/{channel_id}/search")
async def search(channel_id: Id, q: str, me: Me):
    ch, _ = channel(channel_id, me["id"], CONNECT)
    limit(f"msearch:{me['id']}", 20, 60)
    return await _search(ch, me["id"], q)


@api.get("/{channel_id}/history")
async def history(channel_id: Id, me: Me):
    channel(channel_id, me["id"])
    items = [_past(r) | {"plays": r["plays"], "at": r["at"]} for r in db.rows("SELECT * FROM music_history WHERE channel_id=? ORDER BY at DESC LIMIT 100", channel_id)]
    return [t for t in items if _exists(t)]


# ── Çalma listeleri ───────────────────────────────────────────────────────
class NewList(BaseModel):
    name: str
    server_id: Num | None = None
    items: list[Ref] = Field([], max_length=MAX_LIST)


class EditList(BaseModel):
    name: str | None = None
    items: list[Ref] | None = Field(None, max_length=MAX_LIST)


def _visible(uid: int, server_id: int | None):
    return db.rows("SELECT * FROM music_playlists WHERE (server_id IS NULL AND owner_id=?) OR (server_id=? AND server_id IS NOT NULL) ORDER BY name COLLATE NOCASE", uid, server_id)


def _playlist(id_: int, uid: int, edit=False):
    p = db.one("SELECT * FROM music_playlists WHERE id=?", id_)
    if not p or not (member(p["server_id"], uid) if p["server_id"] else p["owner_id"] == uid):
        fail(404, "Çalma listesi bulunamadı.")
    if edit and not _editable(p, uid):
        fail(403, "Bu listeyi yalnızca oluşturan kişi ve Müzik kontrolü yetkisi olanlar değiştirebilir.")
    return p


def _editable(p, uid: int) -> bool:
    return p["owner_id"] == uid or bool(p["server_id"] and perms(p["server_id"], uid) & (MUSIC | MOVE))


def _list_view(p, uid: int) -> dict:
    return {"id": p["id"], "name": p["name"], "server_id": p["server_id"], "owner": db.val("SELECT name FROM users WHERE id=?", p["owner_id"]) or "Silinmiş hesap", "editable": _editable(p, uid),
            "items": [{k: t[k] for k in ("kind", "id", "title", "artist", "length")} for t in json.loads(p["items"]) if _exists(t)]}


def _stored(refs: list[Ref], owner: int) -> str:
    """Yalnızca liste sahibinin kendi dosyaları /uploads/ adresiyle yazılır ve temizlikten korunur: başkasının sildiği dosya listede tutulmaz."""
    out = []
    for r in refs:
        t = _check([r])[0]
        if t["title"] == UNTITLED:  # kendi listesindeki ad yalnızca görünüştür
            t.update(title=text(r.title, 200, "Başlık", False) or UNTITLED, artist=text(r.artist, 100, "Sanatçı", False))
        if t["kind"] == "file" and db.val("SELECT user_id FROM uploads WHERE id=?", t["id"]) == owner:
            t["url"] = f"/uploads/{t['id']}"
        out.append(t)
    return json.dumps(out, ensure_ascii=False)


@api.get("/playlists")
async def playlists(me: Me, server_id: Num | None = None):
    if server_id is not None and not member(server_id, me["id"]):
        fail(404, "Sunucu bulunamadı.")
    return [_list_view(p, me["id"]) for p in _visible(me["id"], server_id)]


@api.post("/playlists")
async def create_list(body: NewList, me: Me):
    limit(f"mlist:{me['id']}", 30, 60)
    if body.server_id is not None and not member(body.server_id, me["id"]):
        fail(404, "Sunucu bulunamadı.")
    if db.val("SELECT count(*) FROM music_playlists WHERE owner_id=?", me["id"]) >= MAX_LISTS:
        fail(422, f"En fazla {MAX_LISTS} çalma listen olabilir.")
    name, id_, items = text(body.name, 60, "Liste adı"), new_id(), _stored(body.items, me["id"])
    db.insert("music_playlists", id=id_, owner_id=me["id"], server_id=body.server_id, name=name, items=items)
    return _list_view(_playlist(id_, me["id"]), me["id"])


@api.patch("/playlists/{id}")
async def edit_list(id: Id, body: EditList, me: Me):
    limit(f"mlist:{me['id']}", 30, 60)
    p, new = _playlist(id, me["id"], edit=True), {}
    if body.name is not None:
        new["name"] = text(body.name, 60, "Liste adı")
    if body.items is not None:
        new["items"] = _stored(body.items, p["owner_id"])
    db.update("music_playlists", id, **new)
    return _list_view(_playlist(id, me["id"]), me["id"])


@api.delete("/playlists/{id}")
async def delete_list(id: Id, me: Me):
    _playlist(id, me["id"], edit=True)
    db.run("DELETE FROM music_playlists WHERE id=?", id)
