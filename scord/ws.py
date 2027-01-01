"""WebSocket ucu. Diğer modüller olaylarını @on("ad") ile kaydeder."""
import asyncio
import json
import logging

from fastapi import APIRouter, HTTPException, WebSocket, WebSocketDisconnect

from . import cloud, db, hub, views
from .core import COOKIE, hash_token, limit, now, same_origin, session_user

api = APIRouter()
log = logging.getLogger("scord")
handlers = {}
MAX_TABS = 20  # kişi başına bağlantı
MAX_RAW, MAX_MESSAGE = 128 * 1024, 4096  # karakter; yalnızca rtc ve dm_rtc ikinci sınırı aşabilir
closers = []  # bağlantı kapanınca çağrılır: fn(conn)


def on(name):
    def deco(fn):
        handlers[name] = fn
        return fn
    return deco


def announce(uid: int):
    """Kullanıcının kartını (ad, avatar, durum, etkinlik) tanıyanlara yayınlar."""
    from . import nerede  # nerede → ws döngüsü
    hub.push(hub.acquaintances(uid), "user_update", views.user(uid))
    nerede.sync(uid)


def presence_changed(uid: int):
    """Çevrimiçi/boşta/çevrimdışı geçişi. Görünmez birininki yayınlanmaz: gelen boş güncelleme bile bağlandığını ele verir."""
    if db.val("SELECT status FROM users WHERE id=?", uid) not in (None, "invisible"):
        announce(uid)


@on("ping")
def ping(c, d):
    c.send("pong", d | {"now": now()} if isinstance(d, dict) else d)  # istemci sunucu saatini buradan kestirir


@on("idle")
def idle(c, d):
    c.idle = bool(d)
    presence_changed(c.uid)


@api.websocket("/ws")
async def socket(ws: WebSocket):
    from . import community  # community → messages → ws döngüsü
    await ws.accept()
    if cloud.problem:
        return await ws.close(1013)
    token = ws.cookies.get(COOKIE)
    u = same_origin(ws.headers) and session_user(token)
    if not u:
        return await ws.close(4001)
    if len(hub.conns.get(u["id"], ())) >= MAX_TABS:
        return await ws.close(1013)
    from . import site_bans
    marks = site_bans.marks(ws)
    if site_bans.denied(u["id"], *marks):
        return await ws.close(4003)
    c = hub.Conn(u["id"], ws, hash_token(token))
    site_bans.remember(c.session, marks)
    first = u["id"] not in hub.conns
    hub.conns.setdefault(u["id"], set()).add(c)
    c.send("ready", views.bootstrap(u) | {"config": community.client_config()})
    if first:
        presence_changed(u["id"])
    writer = asyncio.create_task(c.writer())
    try:
        while True:
            raw = await ws.receive_text()
            if c.dead:
                break
            if len(raw) > MAX_RAW:
                await ws.close(1009)
                break
            msg = json.loads(raw)
            fn = handlers.get(msg.get("t"))
            if not fn:
                continue
            try:
                if msg["t"] not in ("rtc", "dm_rtc") and len(raw) > MAX_MESSAGE:
                    raise ValueError
                # NaN ve tek kalmış UTF-16 yarısı başkalarına iletilirse onların bağlantısını bozar
                json.dumps(msg, ensure_ascii=False, allow_nan=False).encode()
                if msg["t"] not in ("rtc", "ping"):
                    limit(f"ws:{c.uid}", 120, 10)
                r = fn(c, msg.get("d"))
                if asyncio.iscoroutine(r):
                    await r
            except HTTPException as e:
                c.send("error", {"message": e.detail, "for": msg["t"]})
            except (LookupError, TypeError, ValueError, AttributeError, OverflowError):
                c.send("error", {"message": "Geçersiz istek.", "for": msg["t"]})
    except (WebSocketDisconnect, RuntimeError, ValueError, AttributeError, KeyError, TypeError):  # koptu ya da JSON nesnesi değil
        pass
    finally:
        writer.cancel()
        for fn in closers:
            fn(c)
        hub.conns[c.uid].discard(c)
        if not hub.conns[c.uid]:
            del hub.conns[c.uid]
            presence_changed(c.uid)
