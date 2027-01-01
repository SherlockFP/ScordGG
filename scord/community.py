"""Etkinlikler, seviye sistemi, GIF araması ve istemci yapılandırması."""
import asyncio
import base64
import json
import logging
import math
import os
import random
import re
import time
from urllib.error import HTTPError
from urllib.parse import urlencode, urlsplit
from urllib.request import Request, urlopen

from fastapi import APIRouter
from pydantic import BaseModel

from . import db, hub, media, messages, progress, servers, social, views
from .core import MANAGE_EVENTS, Me, asset, audit, fail, limit, member, need, new_id, now, text
from .social import Id

api = APIRouter(prefix="/api")
log = logging.getLogger("scord")


# ── Etkinlikler ───────────────────────────────────────────────────────────
def _events(rs) -> list[dict]:
    going, people = {}, {}
    for r in db.rows("SELECT * FROM event_rsvp WHERE event_id IN (SELECT value FROM json_each(?))", json.dumps([e["id"] for e in rs])):
        going.setdefault(r["event_id"], []).append(r["user_id"])
    for e in rs:
        people.setdefault(e["creator_id"], views.user(e["creator_id"]))
    return [{"id": e["id"], "server_id": e["server_id"], "creator": people[e["creator_id"]], "title": e["title"], "description": e["description"],
             "location": e["location"], "cover": e["cover"], "starts_at": e["starts_at"], "going": going.get(e["id"], [])} for e in rs]


def push_event(event_id: int) -> dict:
    d = _events(db.rows("SELECT * FROM events WHERE id=?", event_id))[0]
    hub.push(hub.server_users(d["server_id"]), "event_update", {"server_id": d["server_id"], "event": d})
    return d


def _event(event_id: int, uid: int):
    e = db.one("SELECT * FROM events WHERE id=?", event_id)
    if not e or not member(e["server_id"], uid):
        fail(404, "Etkinlik bulunamadı.")
    return e


class EventPatch(BaseModel):
    title: str = ""
    description: str = ""
    location: str = ""
    cover: str | None = None
    starts_at: int = 0


class EventCreate(EventPatch):
    title: str
    starts_at: int


def _clean(body: EventPatch, uid: int, old=None) -> dict:
    new = body.model_dump(exclude_unset=bool(old))
    for key, size, label in (("title", 80, "Etkinlik adı"), ("description", 1000, "Açıklama"), ("location", 100, "Konum")):
        if key in new:
            new[key] = text(new[key], size, label, key == "title")
    if "cover" in new and not (old and new["cover"] == old["cover"]):
        new["cover"] = asset(new["cover"], uid, ready="kapak")
    if "starts_at" in new and not (old and new["starts_at"] == old["starts_at"]):
        if not now() < new["starts_at"] < now() + 2 * 365 * 86400_000:
            fail(422, "Etkinlik zamanı gelecekte ve en fazla iki yıl sonra olmalı.")
        new["reminded"] = 0
    return new


@api.get("/servers/{server_id}/events")
async def events(server_id: Id, me: Me):
    """Yaklaşanlar ve son 30 günün geçmişi, başlangıç sırasıyla."""
    if not member(server_id, me["id"]):
        fail(404, "Sunucu bulunamadı.")
    return _events(db.rows("SELECT * FROM events WHERE server_id=? AND starts_at>? ORDER BY starts_at LIMIT 200", server_id, now() - 30 * 86400_000))


@api.get("/me/events")
async def my_events(me: Me):
    """Bütün sunuculardan: son üç saatte başlayanlar ve önündeki yedi gün."""
    return _events(db.rows("""SELECT e.* FROM events e JOIN members m ON m.server_id=e.server_id AND m.user_id=?
                              WHERE e.starts_at BETWEEN ? AND ? ORDER BY e.starts_at LIMIT 30""", me["id"], now() - 3 * 3600_000, now() + 7 * 86400_000))


@api.post("/servers/{server_id}/events")
async def create_event(server_id: Id, body: EventCreate, me: Me):
    need(server_id, me["id"], MANAGE_EVENTS)
    new, eid = _clean(body, me["id"]), new_id()
    if db.val("SELECT count(*) FROM events WHERE server_id=? AND starts_at>?", server_id, now()) >= 100:
        fail(409, "Bir sunucuda en fazla 100 yaklaşan etkinlik olabilir.")
    limit(f"event:{me['id']}", 10, 600)
    with db.tx():
        db.insert("events", id=eid, server_id=server_id, creator_id=me["id"], **new)
        db.insert("event_rsvp", event_id=eid, user_id=me["id"])  # düzenleyen kendiliğinden katılır
        audit(server_id, me["id"], "Etkinlik oluşturdu", new["title"])
    d = push_event(eid)
    ch = db.one("SELECT c.* FROM channels c JOIN servers s ON s.welcome_channel=c.id WHERE s.id=?", server_id)
    if ch:
        messages.system_message(ch, f"{me['name']} bir etkinlik oluşturdu: {new['title']}", {"event": "event", "event_id": eid}, author_id=me["id"])
    progress.check(me["id"], "etkinlik")
    return d


@api.patch("/events/{event_id}")
async def edit_event(event_id: Id, body: EventPatch, me: Me):
    e = _event(event_id, me["id"])
    need(e["server_id"], me["id"], MANAGE_EVENTS)
    new = {k: v for k, v in _clean(body, me["id"], e).items() if k == "reminded" or v != e[k]}
    if new:
        db.update("events", event_id, **new)
        audit(e["server_id"], me["id"], "Etkinliği düzenledi", new.get("title", e["title"]))
    return push_event(event_id)


@api.delete("/events/{event_id}")
async def delete_event(event_id: Id, me: Me):
    e = _event(event_id, me["id"])
    need(e["server_id"], me["id"], MANAGE_EVENTS)
    db.run("DELETE FROM events WHERE id=?", event_id)
    audit(e["server_id"], me["id"], "Etkinliği sildi", e["title"])
    hub.push(hub.server_users(e["server_id"]), "event_delete", {"server_id": e["server_id"], "id": event_id})
    return {"ok": True}


def _rsvp(event_id: int, me, sql: str):
    e = _event(event_id, me["id"])
    limit(f"rsvp:{me['id']}", 30, 60)
    if e["starts_at"] < now():
        fail(422, "Bu etkinlik başladı.")
    db.run(sql, event_id, me["id"])
    return push_event(event_id)


@api.put("/events/{event_id}/rsvp")
async def go(event_id: Id, me: Me):
    return _rsvp(event_id, me, "INSERT OR IGNORE INTO event_rsvp(event_id, user_id) VALUES(?,?)")


@api.delete("/events/{event_id}/rsvp")
async def cancel(event_id: Id, me: Me):
    return _rsvp(event_id, me, "DELETE FROM event_rsvp WHERE event_id=? AND user_id=?")


# ── Dakikalık işler ───────────────────────────────────────────────────────
def tick():
    t = now()
    for e in db.rows("SELECT * FROM events WHERE reminded=0 AND starts_at BETWEEN ? AND ?", t, t + 15 * 60_000):
        db.update("events", e["id"], reminded=1)  # önce işaretle: hata olursa her dakika yinelenmesin
        for r in db.rows("SELECT user_id FROM event_rsvp WHERE event_id=?", e["id"]):
            social.notify(r["user_id"], "event", None, {"server_id": e["server_id"], "event_id": e["id"], "title": e["title"], "starts_at": e["starts_at"]})
    messages.expire()
    # Susturması dolanların istemcisi yazma/konuşma yetkisini geri alsın
    for m in db.rows("SELECT server_id, user_id FROM members WHERE timeout_until BETWEEN 1 AND ?", t):
        db.run("UPDATE members SET timeout_until=0 WHERE server_id=? AND user_id=?", *m)
        servers.push_member(*m)
        servers.refresh(m["server_id"], [m["user_id"]])


async def ticker():
    while True:
        try:
            tick()
        except Exception:
            log.exception("Dakikalık işler tamamlanamadı")
        await asyncio.sleep(60)


# ── Seviye ────────────────────────────────────────────────────────────────
def level(xp: int) -> int:
    return math.isqrt(xp // 50)


def award_xp(server_id: int, user_id: int, channel_row):
    """Her sunucu mesajında çağrılır; dakikada en çok bir kez 15-25 XP verir. db.tx() dışında çağırın."""
    m = member(server_id, user_id)
    if not m or now() - m["xp_at"] < 60_000:
        return
    xp = m["xp"] + random.randint(15, 25)
    db.run("UPDATE members SET xp=?, xp_at=? WHERE server_id=? AND user_id=?", xp, now(), server_id, user_id)
    if (new := level(xp)) > level(m["xp"]):
        name = m["nick"] or db.val("SELECT name FROM users WHERE id=?", user_id)
        servers.push_member(server_id, user_id)
        social.notify(user_id, "level", None, {"server_id": server_id, "level": new})
        messages.system_message(channel_row, f"{name} {new}. seviyeye ulaştı!", {"event": "level", "user_id": user_id, "level": new}, author_id=user_id)


@api.get("/servers/{server_id}/leaderboard")
async def leaderboard(server_id: Id, me: Me):
    if not member(server_id, me["id"]):
        fail(404, "Sunucu bulunamadı.")
    return [{"user": views.user(r), "xp": r["xp"], "level": level(r["xp"]), "rank": r["place"]} for r in db.rows("""
        SELECT u.*, b.xp, b.place FROM (SELECT user_id, xp, row_number() OVER (ORDER BY xp DESC, joined_at, user_id) place
                                        FROM members WHERE server_id=?) b JOIN users u ON u.id=b.user_id
        WHERE (b.place<=50 AND b.xp>0) OR u.id=? ORDER BY b.place""", server_id, me["id"])]


# ── GIF ve yapılandırma ───────────────────────────────────────────────────
_gifs: dict[str, tuple[float, list]] = {}  # ücretsiz GIPHY kotası düşük: sonuçlar 10 dakika saklanır


def _giphy(key: str, q: str) -> list[dict]:
    args = {"api_key": key, "limit": 24, "rating": "pg-13"} | ({"q": q, "lang": "tr"} if q else {})
    with urlopen(f"https://api.giphy.com/v1/gifs/{'search' if q else 'trending'}?{urlencode(args)}", timeout=6) as r:
        data = json.load(r)["data"]
    out = []
    for g in data:
        images = g["images"]
        full = (images.get("downsized_medium") or {}).get("url") or images["original"]["url"]
        small = (images.get("fixed_width") or {}).get("url") or full
        urls = [u.split("?")[0] for u in (full, small)]
        if all(urlsplit(u).scheme == "https" and urlsplit(u).netloc.endswith(".giphy.com") for u in urls):
            out.append({"url": urls[0], "preview": urls[1], "title": g.get("title") or "GIF"})
    return out


@api.get("/gifs")
async def gifs(me: Me, q: str = ""):
    key, q = os.environ.get("SCORD_GIPHY_KEY", "").strip(), q.strip()[:50]
    if not key:
        fail(404, "Bu sunucuda GIF araması kapalı.")
    limit(f"gif:{me['id']}", 40, 60)
    at, found = _gifs.get(q.lower(), (0.0, None))
    if found is None or time.monotonic() - at > 600:
        try:
            found = await asyncio.to_thread(_giphy, key, q)
        except (OSError, ValueError, KeyError, TypeError) as e:
            log.warning("GIPHY yanıt vermedi: %s", type(e).__name__)  # adres anahtarı içerir, günlüğe yazılmaz
            fail(502, "GIF servisine ulaşılamadı. Birazdan tekrar dene.")
        if len(_gifs) > 500:
            _gifs.clear()
        _gifs[q.lower()] = time.monotonic(), found
    return found


def _discord(code: str) -> dict:
    """Adres sabittir, koddan yalnızca harf ve rakam geçer: istek başka bir yere yönlendirilemez."""
    ask = lambda url: urlopen(Request(url, headers={"User-Agent": "Mozilla/5.0"}), timeout=5)  # noqa: E731
    with ask(f"https://discord.com/api/v10/invites/{code}?with_counts=true") as r:
        d = json.loads(r.read(200_000))
    g, icon = d["guild"], None
    if re.fullmatch(r"\w{8,64}", g.get("icon") or "") and re.fullmatch(r"\d{5,25}", str(g["id"])):
        try:  # simge sunucudan alınır, bakanın adresi Discord'a gitmez
            with ask(f"https://cdn.discordapp.com/icons/{g['id']}/{g['icon']}.webp?size=128") as r:
                icon = "data:image/webp;base64," + base64.b64encode(r.read(300_000)).decode()
        except OSError:
            pass
    return {"name": str(g["name"])[:100], "description": str(g.get("description") or "")[:140], "icon": icon,
            "members": int(d.get("approximate_member_count") or 0), "online": int(d.get("approximate_presence_count") or 0)}


@api.get("/discord/{code}")
async def discord_invite(code: str, me: Me):
    if not re.fullmatch(r"[A-Za-z0-9-]{2,32}", code):
        fail(422, "Bu bir Discord daveti değil.")
    limit(f"discord:{me['id']}", 10, 60)
    try:
        return await asyncio.to_thread(_discord, code)
    except HTTPError as e:
        fail(404 if e.code == 404 else 502, "Bu Discord daveti geçersiz ya da süresi dolmuş." if e.code == 404 else "Discord yanıt vermedi. Birazdan tekrar dene.")
    except (OSError, ValueError, KeyError, TypeError):
        fail(502, "Discord'a ulaşılamadı. Birazdan tekrar dene.")


def _env_list(name: str) -> list[str]:
    return [u.strip() for u in os.environ.get(name, "").split(",") if u.strip()]


@api.get("/config")
async def config(me: Me):
    return client_config()


def client_config() -> dict:
    """TURN parolası içerir: yalnızca oturumu olana gider. "ready" ile de gelir ki açılışta ayrı istek beklenmesin."""
    ice = [{"urls": _env_list("SCORD_STUN_URLS") or ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"]}]
    turn = _env_list("SCORD_TURN_URLS")
    user, credential = (os.environ.get(k, "").strip() for k in ("SCORD_TURN_USERNAME", "SCORD_TURN_CREDENTIAL"))
    has_turn = bool(turn and user and credential)
    if has_turn:
        ice.append({"urls": turn, "username": user, "credential": credential})
    return {"ice": ice, "turn": has_turn, "gifs": bool(os.environ.get("SCORD_GIPHY_KEY", "").strip()),
            "max_upload": media.MAX_UPLOAD}
