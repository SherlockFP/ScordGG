"""Ses odaları: katılım, WebRTC sinyali, özel aramalar, ses efektleri ve birlikte izleme.

Oda durumu yalnızca bellektedir; ses ve görüntü kişiler arasında doğrudan akar, sunucu sadece tanıştırır.
"""
import json
import re
from urllib.parse import parse_qs, urlsplit

from fastapi import APIRouter

from . import db, hub, sounds, views, ws
from .core import CONNECT, MOVE, SPEAK, STREAM, TIMEOUT, audit, can_view, channel, fail, limit, need, new_id, now, outrank, perms, text

api = APIRouter()
rooms: dict[int, dict[int, dict]] = {}   # kanal → {kullanıcı → durum}
where: dict[int, int] = {}               # kullanıcı → kanal
silenced: set[tuple[int, int]] = set()   # (sunucu, kullanıcı): yönetici susturdu, çıkıp girince kalkmaz
calls: dict[int, dict] = {}              # özel kanal → süren arama
watches: dict[int, dict] = {}            # kanal → birlikte izleme
manual: dict[int, dict] = {}             # kullanıcı → elle girilen etkinlik
handlers = {}
RTC_MAX = 64 * 1024
SEATS = 64  # seçilebilen en büyük sandalye; kalabalık taşarsa sunucu sonrakileri verir
RING_MS = 45_000  # views/voice.js ile aynı


def on(name):
    return lambda fn: handlers.setdefault(name, fn)


def register():
    """ws ile döngüsel içe aktarma yüzünden kayıt, iki modül de yüklendikten sonra yapılır (social.py çağırır)."""
    ws.handlers.update(handlers)
    ws.closers.append(_closed)


def _id(value) -> int:
    if type(value) is not int or not 0 <= value < 1 << 53:
        raise ValueError
    return value


def states(channel_id: int) -> list[dict]:
    room = rooms.get(channel_id, {})
    return [{"user": views.user(uid)} | {k: s[k] for k in ("muted", "deaf", "video", "screen", "force_muted", "replay", "noclip", "seat")}
            | {"clip": s["clip"] if _clippable(room, s["clip"], uid) else None, "lean": s["lean"] if s["lean"] in room else None} for uid, s in room.items()]


def _clippable(room: dict, target: int | None, uid: int) -> bool:
    """target'ın yayınından uid klip alabilir mi: yayın sürmeli, sahibi kapatmamış olmalı (kendi yayını hep serbest)."""
    t = room.get(target)
    return bool(t and t["screen"] and (target == uid or not t["noclip"]))


def _seat(room: dict, want=None) -> int:
    """Masadaki yer: istenen sandalye boşsa o, değilse ilk boş olan. Sıra karşılıklı dağıtır (js/voice/seats.js)."""
    taken = {s["seat"] for s in room.values()}
    if type(want) is int and 0 <= want < SEATS and want not in taken:
        return want
    return next(n for n in range(len(taken) + 1) if n not in taken)


def forbid_replay(server_id: int):
    """Yönetici "Ne dedi?" özelliğini kapattı: açık olanlarda hemen söner."""
    for cid, room in list(rooms.items()):
        on_ = [s for s in room.values() if s["server_id"] == server_id and s["replay"]]
        for s in on_:
            s["replay"] = False
        if on_:
            _broadcast(cid)


def activity(user_id: int) -> dict | None:
    cid = where.get(user_id)
    ch = cid and db.one("SELECT c.name, c.view_roles, s.name server FROM channels c LEFT JOIN servers s ON s.id=c.server_id WHERE c.id=?", cid)
    if not ch:
        return manual.get(user_id)
    if not ch["server"]:
        return {"type": "voice", "name": "Özel arama", "channel_id": None}
    if ch["view_roles"] != "[]":  # kısıtlı kanalın adı tanıdıklara sızmasın
        return {"type": "voice", "name": ch["server"], "channel_id": None}
    return {"type": "voice", "name": ch["name"], "channel_id": cid}


def _mine(c) -> tuple[int, dict] | tuple[None, None]:
    """Bu bağlantının oturduğu oda; başka sekmeden konuşuluyorsa boş."""
    cid = where.get(c.uid)
    s = rooms[cid][c.uid] if cid else None
    return (cid, s) if s and s["conn"] is c else (None, None)


def _broadcast(cid: int):
    ch = db.one("SELECT * FROM channels WHERE id=?", cid)
    if ch:
        hub.push(hub.channel_users(ch), "voice", {"channel_id": cid, "states": states(cid)})


def _room_send(cid: int, t: str, d: dict):
    data = json.dumps({"t": t, "d": d}, ensure_ascii=False)
    for s in list(rooms.get(cid, {}).values()):
        s["conn"].put(data)


def _leave(uid: int, to: int | None = None):
    """Odadan çıkarır. `to`: hemen ardından gireceği kanal (kart iki kez yayınlanmasın, aynı oda kapanmasın)."""
    from . import ambience, music  # ikisi → voice döngüsü
    cid = where.pop(uid, None)
    if cid is None:
        return None
    s = rooms[cid].pop(uid)
    if not rooms[cid]:
        del rooms[cid]
        if cid != to:
            watches.pop(cid, None)
            ambience.moods.pop(cid, None)
            _end_call(cid)
    _broadcast(cid)
    if cid != to:
        music.left(cid, uid)
    if to is None:
        ws.announce(uid)
    return s


def drop_user(user_id: int, server_id: int | None = None, channel_id: int | None = None, by: int | None = None):
    """Atma, yasaklama, kanal silme gibi durumlarda kişiyi (verilen sunucu/kanaldaysa) sesten çıkarır. by: çıkaran yetkili."""
    cid = where.get(user_id)
    if cid is None or channel_id not in (None, cid) or server_id not in (None, rooms[cid][user_id]["server_id"]):
        return
    _leave(user_id)["conn"].send("voice_kicked", {"reason": "removed", "channel_id": cid, "by": views.user(by) if by else None})


def _closed(c):
    if _mine(c)[0]:
        _leave(c.uid)
    if hub.conns.get(c.uid) == {c}:
        manual.pop(c.uid, None)


@on("voice_join")
def join(c, d):
    from . import ambience, music  # ikisi → voice döngüsü
    limit(f"vjoin:{c.uid}", 15, 10)
    cid = _id(d["channel_id"])
    ch, p = channel(cid, c.uid, CONNECT)
    if ch["kind"] == "text":
        fail(422, "Burası bir ses kanalı değil.")
    old_cid = where.get(c.uid)
    if d.get("session") and old_cid and rooms[old_cid][c.uid]["session"] != d["session"]:  # uykudan uyanan cihaz, konuşmayı sürdüren öbür cihazı düşürmesin
        return c.send("voice_kicked", {"reason": "elsewhere", "channel_id": cid})
    old = _leave(c.uid, to=cid)
    if old and old["conn"] is not c:
        old["conn"].send("voice_kicked", {"reason": "elsewhere", "channel_id": old_cid})
    first = cid not in rooms and cid not in calls
    room = rooms.setdefault(cid, {})
    session = new_id()
    c.send("voice_joined", {"channel_id": cid, "peers": list(room), "session": session})
    room[c.uid] = {"conn": c, "session": session, "server_id": ch["server_id"], "muted": bool(d.get("muted")), "deaf": bool(d.get("deaf")),
                   "video": False, "screen": False, "replay": False, "noclip": False, "clip": None, "force_muted": not p & SPEAK or (ch["server_id"], c.uid) in silenced,
                   "seat": _seat(room, d.get("seat")), "lean": None, "rtc_at": 0, "rtc_n": 0}
    where[c.uid] = cid
    _broadcast(cid)
    if old_cid != cid:
        ws.announce(c.uid)
    c.send("watch", {"channel_id": cid, "state": watches.get(cid), "now": now()})  # boşsa da: yeniden bağlananda bitmiş izleme kalmasın
    music.joined(c, cid)
    ambience.joined(c, cid)
    if ch["server_id"] is None:
        if first:
            _start_call(ch, c.uid)
        elif len(room) > 1:
            calls[cid]["answered"] = True
        calls[cid]["done"].add(c.uid)


@on("voice_leave")
def leave(c, d):
    if _mine(c)[0]:
        _leave(c.uid)


@on("voice_state")
def voice_state(c, d):
    cid, s = _mine(c)
    if not s:
        return
    changes = {k: bool(d[k]) for k in ("muted", "deaf", "video", "screen", "replay", "noclip") if k in d}
    if (changes.get("video") or changes.get("screen")) and s["server_id"] and not perms(s["server_id"], c.uid) & STREAM:
        fail(403, "Bu kanalda görüntü paylaşma yetkin yok.")
    if changes.get("replay") and not sounds.rules(s["server_id"])["replay"]:
        fail(403, "Bu sunucuda \"Ne dedi?\" özelliği kapalı.")
    if "clip" in d:  # klibini aldığı yayının sahibi; yayıncı bunu kartta görür
        changes["clip"] = None if d["clip"] is None else _id(d["clip"])
        if changes["clip"] is not None and not _clippable(rooms[cid], changes["clip"], c.uid):
            fail(403, "Bu yayından klip alınamıyor.")
    if "seat" in d or "lean" in d:
        limit(f"seat:{c.uid}", 20, 10)
    if "seat" in d and _id(d["seat"]) != s["seat"]:
        if _seat(rooms[cid], d["seat"]) != d["seat"]:
            fail(409, "O sandalye dolu.")
        changes["seat"] = d["seat"]
    if "lean" in d:  # fısıltı: sesi yalnızca bu kişiye gider; kesen gönderenin istemcisidir, sunucu odaya gösterir
        changes["lean"] = None if d["lean"] is None else _id(d["lean"])
        if changes["lean"] is not None and (changes["lean"] == c.uid or changes["lean"] not in rooms[cid]):
            fail(422, "Bu kişi masada değil.")
    if any(s[k] != v for k, v in changes.items()):
        s.update(changes)
        _broadcast(cid)


@on("voice_mod")
def voice_mod(c, d):
    uid, action = _id(d["user_id"]), d["action"]
    if action not in ("mute", "unmute", "kick", "move", "stop_screen", "stop_cam"):
        raise ValueError
    cid = where.get(uid)
    ch = cid and db.one("SELECT * FROM channels WHERE id=?", cid)
    if not ch or not ch["server_id"] or not can_view(ch, c.uid):
        fail(404, "Bu kişi bir ses kanalında değil.")
    sid, s = ch["server_id"], rooms[cid][uid]
    need(sid, c.uid, MOVE if action in ("kick", "move") else TIMEOUT)
    outrank(sid, c.uid, uid)
    if action.endswith("mute"):
        (silenced.add if action == "mute" else silenced.discard)((sid, uid))
        s["force_muted"] = action == "mute" or not perms(sid, uid) & SPEAK
        s["conn"].send("voice_muted", {"channel_id": cid, "muted": action == "mute", "by": views.user(c.uid)})
        _broadcast(cid)
    elif action.startswith("stop"):
        what = "screen" if action == "stop_screen" else "video"
        if not s[what]:
            return
        s[what] = False  # kart hemen güncellenir: istemcisi kapatmasa da izleyenlerde kutucuk kalkar
        s["conn"].send("voice_stop", {"channel_id": cid, "what": what, "by": views.user(c.uid)})
        _broadcast(cid)
    elif action == "kick":
        drop_user(uid, by=c.uid)
    else:
        dest, _ = channel(_id(d["channel_id"]), c.uid)
        if dest["server_id"] != sid or dest["kind"] != "voice":
            fail(422, "Üye yalnızca aynı sunucudaki bir ses kanalına taşınabilir.")
        if not can_view(dest, uid) or not perms(sid, uid) & CONNECT:
            fail(403, "Bu üyenin o kanala girme yetkisi yok.")
        if dest["id"] == cid:
            return
        _leave(uid)
        s["conn"].send("voice_kicked", {"reason": "moved", "channel_id": dest["id"], "by": views.user(c.uid)})  # istemci bu kanala kendisi katılır
    audit(sid, c.uid, {"mute": "Mikrofonu kapattı", "unmute": "Mikrofonu açtı", "kick": "Sesten çıkardı", "move": "Ses kanalını değiştirdi", "stop_screen": "Yayınını durdurdu", "stop_cam": "Kamerasını kapattı"}[action],
          views.user(uid)["name"])


@on("rtc")
def rtc(c, d):
    cid, s = _mine(c)
    to = s and rooms[cid].get(d["to"])
    if not to or to is s:
        return
    t = now()
    if t - s["rtc_at"] > 10_000:
        s["rtc_at"], s["rtc_n"] = t, 0
    s["rtc_n"] += 1
    if s["rtc_n"] > 2000:  # kötü niyetli biri karşı tarafın kuyruğunu doldurup bağlantısını düşüremesin
        return
    data = json.dumps({"t": "rtc", "d": {"from": c.uid, "channel_id": cid, "data": d["data"]}}, ensure_ascii=False)
    if len(data) > RTC_MAX:
        fail(413, "Bağlantı verisi çok büyük.")
    to["conn"].put(data)


# ── Özel aramalar ─────────────────────────────────────────────────────────
def _members(cid: int) -> list[int]:
    return [r[0] for r in db.rows("SELECT user_id FROM channel_members WHERE channel_id=?", cid)]


def _start_call(ch, uid: int):
    from . import messages  # messages → social → voice döngüsü
    cid, caller = ch["id"], views.user(uid)
    msg = messages.system_message(ch, f"{caller['name']} bir arama başlattı.", {"event": "call"}, uid)
    messages._mark_read(cid, uid, msg["id"])
    calls[cid] = {"message": msg["id"], "at": now(), "name": caller["name"], "answered": False, "from": uid, "done": {uid}}
    hub.push(_members(cid), "call", {"channel_id": cid, "from": caller}, skip=uid)
    for other in _members(cid):  # telefonu yine çalar; arayan yalnızca neden yanıt gelmediğini bilsin
        if ch["kind"] == "dm" and other != uid and other in where and views.user(other)["status"] != "offline":
            hub.push([uid], "call_busy", {"channel_id": cid, "user": views.user(other)})


def ringing(uid: int) -> list[dict]:
    """Kişiyi şu anda çaldıran, henüz yanıtlamadığı aramalar: sayfası yenilenirse telefon yeniden çalsın."""
    t = now()
    return [{"channel_id": cid, "from": views.user(c["from"]), "age": t - c["at"]} for cid, c in calls.items()
            if t - c["at"] < RING_MS and uid not in c["done"] and uid in _members(cid)]


def _span(seconds: int) -> str:
    if seconds < 60:
        return f"{seconds} saniye"
    hours, minutes = divmod(seconds // 60, 60)
    return " ".join(([f"{hours} saat"] if hours else []) + ([f"{minutes} dakika"] if minutes else []))


def _end_call(cid: int):
    call = calls.pop(cid, None)
    if not call:
        return
    members, seconds = _members(cid), (now() - call["at"]) // 1000
    hub.push(members, "call_end", {"channel_id": cid})
    content = f"{call['name']} bir arama başlattı. Görüşme {_span(seconds)} sürdü." if call["answered"] else f"{call['name']} aradı, yanıtlayan olmadı."
    meta = {"event": "call", "duration": seconds if call["answered"] else 0, "missed": not call["answered"]}
    if db.run("UPDATE messages SET content=?, meta=? WHERE id=?", content, json.dumps(meta), call["message"]).rowcount:
        hub.push(members, "message_update", views.message(call["message"]))


@on("call_decline")
def call_decline(c, d):
    cid = _id(d["channel_id"])
    ch, _ = channel(cid, c.uid)
    if cid not in calls or where.get(c.uid) == cid:
        return
    calls[cid]["done"].add(c.uid)
    if ch["kind"] == "dm":  # iki kişilik aramada ret, aramayı bitirir (call_end + "yanıtlayan olmadı")
        for uid in list(rooms.get(cid, ())):
            drop_user(uid)
    else:
        hub.push([c.uid], "call_end", {"channel_id": cid})  # diğer cihazlarında da çalmayı keser


# ── Ses efektleri ve tepkiler ─────────────────────────────────────────────
@on("sound")
def sound(c, d):
    cid, s = _mine(c)
    if not s or s["force_muted"]:
        return
    if not re.fullmatch(r"[a-z0-9_-]{1,32}", d["sound"]):
        raise ValueError
    limit(f"sound:{c.uid}", 6, 6)
    own = {}
    if m := re.fullmatch(r"c(\d{1,16})", d["sound"]):  # yüklenmiş ses: dinleyen listede olmayanı da çalabilsin diye adresi yanında gider
        row = sounds.playable(int(m[1]), c.uid, s["server_id"]) or fail(404, "Bu ses artık yok.")
        own = {"url": row["url"], "name": row["name"]}
    _room_send(cid, "sound", {"channel_id": cid, "user_id": c.uid, "sound": d["sound"]} | own)


@on("voice_emoji")
def voice_emoji(c, d):
    cid, s = _mine(c)
    if not s:
        return
    limit(f"vemoji:{c.uid}", 15, 5)
    _room_send(cid, "voice_emoji", {"channel_id": cid, "user_id": c.uid, "emoji": text(d["emoji"], 64, "Emoji")})


# ── Birlikte izleme ───────────────────────────────────────────────────────
def video_id(url: str) -> str:
    u = urlsplit(url.strip() if "//" in url else "https://" + url.strip())
    host, parts = (u.hostname or "").removeprefix("www.").removeprefix("m.").removeprefix("music."), u.path.strip("/").split("/")
    vid = ""
    if host == "youtu.be":
        vid = parts[0]
    elif host in ("youtube.com", "youtube-nocookie.com"):
        vid = parts[1] if parts[0] in ("shorts", "embed", "live") and len(parts) > 1 else parse_qs(u.query).get("v", [""])[0]
    if not re.fullmatch(r"[\w-]{11}", vid, re.ASCII):
        fail(422, "Geçerli bir YouTube bağlantısı yapıştır.")
    return vid


def _pos(d, state) -> float:
    pos = d.get("pos")
    if pos is None:
        return state["pos"] + max(0, now() - state["at"]) / 1000 if state["playing"] else state["pos"]
    if type(pos) not in (int, float) or not 0 <= pos <= 86400 * 2:
        raise ValueError
    return pos


@on("watch")
def watch(c, d):
    cid, s = _mine(c)
    if not s:
        fail(403, "Birlikte izlemek için önce ses kanalına katıl.")
    limit(f"watch:{c.uid}", 25, 10)
    action, w = d["action"], watches.get(cid)
    if action == "add":
        vid, title = video_id(d["url"]), text(d.get("title"), 200, "Başlık", required=False) or "YouTube videosu"
        if w and len(w["queue"]) >= 50:
            fail(422, "Sıra dolu. En fazla 50 video eklenebilir.")
        w = w or watches.setdefault(cid, {"queue": [], "index": 0, "playing": True, "pos": 0, "at": now(), "skipped": 0})
        w["queue"].append({"id": vid, "title": title, "by": views.user(c.uid)})
    elif not w:
        return c.send("watch", {"channel_id": cid, "state": None, "now": now()})
    elif action in ("play", "pause", "seek"):
        w.update(pos=_pos(d, w), at=now(), playing=w["playing"] if action == "seek" else action == "play")
    elif action == "skip":
        index = d.get("index", w["index"] + 1)
        # Video bitince herkesin oynatıcısı aynı anda "sıradaki" der; ilki yeter.
        if now() - w["skipped"] < 1500 and ("index" not in d or index == w["index"]):
            return
        if _id(index) >= len(w["queue"]):
            watches.pop(cid)
        else:
            w.update(index=index, pos=0, at=now(), playing=True, skipped=now())
    elif action == "remove":
        index = _id(d["index"])
        if index >= len(w["queue"]):
            raise ValueError
        w["queue"].pop(index)
        if index < w["index"]:
            w["index"] -= 1
        elif index == w["index"]:
            w.update(pos=0, at=now())
        if w["index"] >= len(w["queue"]):
            watches.pop(cid)
    elif action == "stop":
        watches.pop(cid)
    else:
        raise ValueError
    if watches.get(cid, {}).get("playing"):
        from . import music  # music → voice döngüsü
        music.watch_started(cid)
    _room_send(cid, "watch", {"channel_id": cid, "state": watches.get(cid), "now": now()})
