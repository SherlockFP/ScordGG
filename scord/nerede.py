"""Arkadaşların nerede: kişinin bulunduğu ses kanalı ve açık sunucusu, yalnızca izin verdiklerine.

İzin kişinin `whereabouts` tercihindedir (everyone | friends | nobody). Bakan kişi o sunucunun üyesi değilse hiçbir şey görmez,
göremediği kanalın adı da gitmez. Hangi yazı kanalının okunduğu sunucuya gelmez. Durum yalnızca bellektedir.
Özel sohbette "şu an bakıyor" da buradadır: iki taraf da eklentiyi açtıysa karşılıklı görünür.
"""
import json

from . import db, eklentiler, hub, voice, ws
from .core import blocked_between, can_view, limit, member, now

_sent: dict[int, dict[int, dict]] = {}  # kişi → {bakan → en son gönderilen yer}


def _look(uid: int) -> int | None:
    """Açık sunucu: en son dokunulan, boşta olmayan bağlantınınki."""
    c = max((c for c in hub.conns.get(uid, ()) if not c.idle), key=lambda c: getattr(c, "look_at", 0), default=None)
    return getattr(c, "look", None)


def _places(uid: int) -> dict[int, dict]:
    """Bu kişinin yerini şu an görebilen çevrimiçi kişiler ve gördükleri."""
    from .social import friends  # social → voice → ws → nerede
    u = db.one("SELECT status, settings FROM users WHERE id=?", uid)
    if not u or uid in hub.bots:
        return {}
    cid = voice.where.get(uid)
    ch = cid and db.one("SELECT * FROM channels WHERE id=?", cid)
    sid = ch["server_id"] if ch else _look(uid)
    if not ch and not (sid and member(sid, uid)):
        return {}
    level = json.loads(u["settings"]).get("whereabouts", "friends")
    who = hub.acquaintances(uid) if level == "everyone" else set(friends(uid)) & hub.conns.keys() if level == "friends" else set()
    if hub.presence(uid, u["status"]) == "offline":
        who = set()
    else:
        who -= {r[0] for r in db.rows("""SELECT target_id FROM relations WHERE user_id=?1 AND kind='blocked'
                                         UNION SELECT user_id FROM relations WHERE target_id=?1 AND kind='blocked'""", uid)}
    who.discard(uid)
    if ch:
        who.add(uid)  # kendi satırında "Seste" yazsın
    if not sid:
        return {v: {"voice": True, "server_id": None, "channel_id": None} for v in who}
    who &= set(hub.server_users(sid))
    seers = set(hub.channel_users(ch)) if ch else ()
    return {v: {"voice": bool(ch), "server_id": sid, "channel_id": cid if v in seers else None} for v in who}


def sync(uid: int):
    """Yer, izin ya da görünürlük değişince çağrılır; yalnızca gördüğü değişene haber gider."""
    old, new = _sent.get(uid, {}), _places(uid)
    for v in old.keys() | new.keys():
        if old.get(v) != new.get(v):
            hub.push([v], "place", {"user_id": uid, "place": new.get(v)})
    if new:
        _sent[uid] = new
    else:
        _sent.pop(uid, None)


def seen_by(viewer: int) -> dict[int, dict]:
    """Bağlanan ya da sunucuya giren kişinin görebildiği herkes."""
    out = {}
    for uid in hub.acquaintances(viewer):
        if uid in voice.where or _look(uid):
            if p := _places(uid).get(viewer):
                out[uid] = p
                _sent.setdefault(uid, {})[viewer] = p
                continue
        _sent.get(uid, {}).pop(viewer, None)
    return out


def refresh(viewer: int):
    """Üyeliği değişen kişinin hem gördükleri hem görünürlüğü baştan hesaplanır."""
    if viewer in hub.conns:
        hub.push([viewer], "places", seen_by(viewer))
        sync(viewer)


# ── Şu an bakıyor ─────────────────────────────────────────────────────────
def _peer(cid: int, uid: int) -> int | None:
    """İki tarafın da açtığı, engelsiz birebir sohbetin öbür ucu."""
    ch = db.one("SELECT * FROM channels WHERE id=? AND kind='dm'", cid)
    if not ch or not can_view(ch, uid):
        return None
    peer = db.val("SELECT user_id FROM channel_members WHERE channel_id=? AND user_id<>?", cid, uid)
    return peer if peer and not blocked_between(uid, peer) and eklentiler.on(uid, "bakiyor") and eklentiler.on(peer, "bakiyor") else None


def _reading(uid: int, cid: int) -> bool:
    return any(getattr(c, "dm", None) == cid for c in hub.conns.get(uid, ())) and db.val("SELECT status FROM users WHERE id=?", uid) != "invisible"


def _tell(c, old: int | None):
    for cid in {old, c.dm} - {None}:
        if peer := _peer(cid, c.uid):
            hub.push([peer], "reading", {"channel_id": cid, "on": _reading(c.uid, cid)})
            if cid == c.dm:
                c.send("reading", {"channel_id": cid, "on": _reading(peer, cid)})


@ws.on("where")
def where(c, d):
    limit(f"where:{c.uid}", 40, 10)
    sid, dm = d.get("server_id"), d.get("dm")
    for v in (sid, dm):
        if v is not None and (type(v) is not int or not 0 < v < 1 << 53):
            raise ValueError
    c.look = sid
    c.look_at = now()
    old, c.dm = getattr(c, "dm", None), dm
    if old != dm:
        _tell(c, old)
    sync(c.uid)


def _closed(c):
    c.look, old, c.dm = None, getattr(c, "dm", None), None
    if old:
        _tell(c, old)
    sync(c.uid)


ws.closers.append(_closed)
