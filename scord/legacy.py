"""Eski rooms.json verisini içe aktarır ve eski kimlikleri yeni hesaplara bağlar. rooms.json yalnızca okunur."""
import base64
import binascii
import json
import logging
import re
import secrets
from datetime import datetime, timedelta, timezone

from . import db, hub, media, progress, views
from .core import (ADMIN, ALL_PERMS, ATTACH, BAN, CONNECT, DEFAULT_PERMS, INVITE, KICK, MANAGE_CHANNELS, MANAGE_EVENTS, MANAGE_ROLES,
                   MANAGE_SERVER, MENTION_ALL, MOD_PERMS, MOVE, MUSIC, SEND, SPEAK, STREAM, TIMEOUT, id_at, member, new_id, now)

log = logging.getLogger("scord")
TURKEY = timezone(timedelta(hours=3))
BOTS = ("shercord-bot", "system")
PERMS = {"manage_server": MANAGE_SERVER | MANAGE_EVENTS | MENTION_ALL, "manage_roles": MANAGE_ROLES, "manage_channels": MANAGE_CHANNELS,
         "kick_members": KICK | BAN, "move_members": MOVE, "force_disconnect": TIMEOUT, "join_voice": CONNECT, "speak": SPEAK,
         "screen_share": STREAM, "camera": STREAM, "music_control": MUSIC, "send_messages": SEND | ATTACH}


def _dicts(value) -> list[dict]:
    return [x for x in value if isinstance(x, dict)] if isinstance(value, list) else []


def _messages(value) -> list[dict]:
    return [m for m in _dicts(value) if all(isinstance(m.get(k) or "", str) for k in ("id", "authorId", "channelId"))]


def _dict(value) -> dict:
    return value if isinstance(value, dict) else {}


def _str(value, size: int, default="") -> str:
    return (value.strip()[:size] if isinstance(value, str) else "") or default


def import_rooms():
    """Yalnızca bir kez: işaret user_version'da durur, sonradan bütün sunucular silinse de eskiler geri gelmez."""
    if db.val("PRAGMA user_version") or db.one("SELECT 1 FROM servers") or not db.LEGACY_FILE.exists():
        return
    try:
        rooms = json.loads(db.LEGACY_FILE.read_text("utf-8"))
        if not isinstance(rooms, dict):
            raise ValueError("beklenmeyen biçim")
        base = int(db.LEGACY_FILE.stat().st_mtime * 1000)
    except (OSError, ValueError) as e:
        log.error("Eski veri okunamadı (%s): %s", db.LEGACY_FILE, e)
        return
    count, used = 0, set()
    for rid, room in rooms.items():
        try:
            if not isinstance(room, dict):
                raise ValueError("oda bir nesne değil")
            with db.tx():
                count += _import_room(rid, room, base, used)
        except Exception:  # bozuk bir oda diğerlerini engellemesin
            log.exception("Eski sunucu atlandı: %s", rid)
    if count or not rooms:
        db.run("PRAGMA user_version=1")
    if count:
        log.info("Eski veriden %d sunucu içe aktarıldı.", count)


def _image(data) -> dict | None:
    """data: adresindeki görseli yükleme klasörüne yazar."""
    m = isinstance(data, str) and re.match(r"data:[^,]*;base64,", data)
    if not m:
        return None
    try:
        raw = base64.b64decode(data[m.end():], validate=True)
    except (binascii.Error, ValueError):
        return None
    kind = media.sniff(raw[:512])
    if not raw or len(raw) > media.MAX_UPLOAD:
        return None
    id_ = f"{secrets.token_urlsafe(18)}.{media.EXT[kind]}"
    name = f"dosya.{media.EXT[kind]}"
    (db.UPLOAD_DIR / id_).write_bytes(raw)
    db.insert("uploads", id=id_, user_id=0, name=name, size=len(raw), type=kind, created_at=now())
    return {"url": f"/uploads/{id_}", "name": name, "size": len(raw), "type": kind}


def _role_perms(key: str, role: dict) -> int:
    given = role.get("permissions")
    if key == "admin" and not (isinstance(given, dict) and False in given.values()):
        return ADMIN
    base = MOD_PERMS if key in ("admin", "mod") else DEFAULT_PERMS
    if not isinstance(given, dict):
        return base
    # Eski sistemde olmayan yetkiler (davet, mesaj yönetimi) rolün varsayılanından gelir
    known = 0
    for bits in PERMS.values():
        known |= bits
    p = base & ~known | INVITE
    for name, bits in PERMS.items():
        if given.get(name, bool(base & bits)):
            p |= bits
    return p & ALL_PERMS


def _import_room(rid: str, room: dict, base: int, used: set) -> bool:
    history = {k: _messages(v) for k, v in _dict(room.get("messages")).items()}
    # Sabitlenen mesaj geçmişten düşmüş olabilir
    pins = {p.get("id"): p for p in _messages(room.get("pinned_messages"))}
    present = {m.get("id") for ms in history.values() for m in ms}
    for pid, p in pins.items():
        if pid not in present and isinstance(p.get("channelId"), str):
            history.setdefault(p["channelId"], []).insert(0, p)
    if room.get("owner_id") in BOTS and all(m.get("authorId") in BOTS for ms in history.values() for m in ms):
        return False  # eski sürümün her kurulumda ürettiği, kimsenin kullanmadığı şablon oda

    sid = new_id()
    invite = _str(room.get("invite_code"), 16)
    if not re.fullmatch(r"[A-Za-z0-9]{4,16}", invite) or db.one("SELECT 1 FROM servers WHERE invite=?", invite):
        invite = secrets.token_hex(4)
    icon = _image(room.get("icon_url"))
    db.insert("servers", id=sid, name=_str(room.get("name"), 50, "Eski sunucu"), owner_id=0, invite=invite, legacy=rid,
              icon=icon["url"] if icon and icon["type"].startswith("image/") else None)

    old_roles = {str(k): _dict(v) for k, v in _dict(room.get("roles")).items()}
    member_role = old_roles.pop("member", {})
    roles, bits = {}, {"member": _role_perms("member", member_role)}
    db.insert("roles", id=new_id(), server_id=sid, name=_str(member_role.get("name"), 32, "herkes"), perms=bits["member"], is_default=1)
    for i, (key, role) in enumerate(old_roles.items()):
        color = role.get("color")
        roles[key], bits[key] = new_id(), _role_perms(key, role)
        db.insert("roles", id=roles[key], server_id=sid, name=_str(role.get("name"), 32, key[:32]), position=len(old_roles) - i,
                  color=color if isinstance(color, str) and re.fullmatch(r"#[0-9a-fA-F]{6}", color) else "",
                  perms=bits[key], hoist=int(bool(role.get("hoist"))))

    channels, overrides = {}, _dict(room.get("channel_permissions"))
    listed = [c for c in _dicts(room.get("channels")) if isinstance(c.get("id"), str)] or [{"id": "ch-genel", "name": "genel"}]
    known = {c["id"] for c in listed}
    listed += [{"id": k, "name": k} for k, ms in history.items() if ms and k not in known]  # kanalı silinmiş mesajlar kaybolmasın
    for i, c in enumerate(listed):
        kind = "voice" if c.get("type") == "voice" else "text"
        channels[c["id"]] = cid = new_id()
        db.insert("channels", id=cid, server_id=sid, kind=kind, name=_str(c.get("name"), 50, "kanal"), topic=_str(c.get("topic"), 300), position=i,
                  category=_str(c.get("category"), 50, "Ses kanalları" if kind == "voice" else "Yazı kanalları"), legacy=c["id"],
                  send_roles=json.dumps(_senders(_dict(overrides.get(c["id"])), roles, bits)))

    for key, url in _dict(room.get("channel_backgrounds")).items():
        image = _image(url) if key in channels else None  # dış adresteki görseller gelmez: üyelerin IP adresini o siteye verirdi
        if image and image["type"].startswith("image/"):
            db.insert("channel_looks", channel_id=channels[key], url=image["url"], dim=88)

    people = {}  # eski kimlik → rol
    for m in (m for ms in history.values() for m in ms):
        people.setdefault(m.get("authorId"), None)
    for peer, key in _dict(room.get("peer_roles")).items():
        people[peer] = roles.get(key) if isinstance(key, str) else None
    owner = room.get("owner_id")
    people.setdefault(owner, None)
    for peer, role_id in people.items():
        if isinstance(peer, str) and peer and peer not in BOTS:
            db.insert("legacy_members", legacy_id=peer, server_id=sid, role_id=role_id, owner=int(peer == owner))

    for key, ms in history.items():
        _import_messages(channels[key], ms, pins, base, used)
    community = _dict(room.get("community"))
    first = next((channels[c["id"]] for c in listed if c.get("type") != "voice"), next(iter(channels.values())))
    for p in _dicts(community.get("polls")):
        _import_poll(first, p, base, used)
    db.update("channels", first, last_message_id=db.val("SELECT max(id) FROM messages WHERE channel_id=?", first) or 0)
    for e in _dicts(community.get("events")):
        start = e.get("starts_at")
        if isinstance(start, (int, float)) and 0 < start < 4e9 and _str(e.get("title"), 100):
            db.insert("events", id=new_id(), server_id=sid, creator_id=0, title=_str(e["title"], 100), starts_at=int(start * 1000),
                      description=_str(e.get("description"), 1000), reminded=int(start * 1000 < now()))
    return True


def _senders(override: dict, roles: dict, bits: dict) -> list[int]:
    """Üyelerin yazmasının kapatıldığı kanalda yazabilen roller; kısıt yoksa boş."""
    def can(key):
        rule = _dict(override.get(key) or override.get("member"))
        allow, deny = (rule.get(k) if isinstance(rule.get(k), list) else [] for k in ("allow", "deny"))
        return "send_messages" in allow or (bool(bits[key] & (SEND | ADMIN)) and "send_messages" not in deny)
    if not override or can("member"):
        return []
    return [rid for key, rid in roles.items() if can(key)] or [rid for key, rid in roles.items() if bits[key] & ADMIN] or list(roles.values())[:1]


def _slot(ms: int, after: int, used: set) -> int:
    """Verilen zamana denk gelen, sırayı bozmayan boş mesaj kimliği."""
    id_ = max(id_at(ms), after + 1)
    while id_ in used:
        id_ += 1
    used.add(id_)
    return id_


def _times(ms: list[dict], base: int) -> list[int]:
    """Eski mesajlarda yalnızca "SS:DD" var. Sondan geriye yürüyüp saat ilerledikçe bir gün geri gidilir."""
    at, out = datetime.fromtimestamp(base / 1000, TURKEY), []
    for m in reversed(ms):
        hm = re.fullmatch(r"([01]?\d|2[0-3]):([0-5]\d)", _str(m.get("time"), 5))
        if hm:
            t = at.replace(hour=int(hm[1]), minute=int(hm[2]), second=0, microsecond=0)
            at = t if t <= at else t - timedelta(days=1)
        out.append(int(at.timestamp() * 1000))
    return out[::-1]


def _import_messages(cid: int, ms: list[dict], pins: dict, base: int, used: set):
    last, ids = 0, {}
    for m, at in zip(ms, _times(ms, base)):
        file = _image(m.get("attachment"))
        content = _str(m.get("text"), 4000)
        if not file and isinstance(m.get("attachment"), str) and m["attachment"].startswith("https://"):
            content = f"{content}\n{m['attachment'][:2000]}".strip()
        if file and content == "Bir dosya paylaşıldı.":
            content = ""
        if not content and not file:
            continue
        last = _slot(at, last, used)
        old, reply = m.get("id"), _dict(m.get("replyTo")).get("messageId")
        if isinstance(old, str):
            ids[old] = last
        meta = {"legacy_author": _str(m.get("author"), 32, "Eski üye"), "legacy_id": _str(m.get("authorId"), 64)}
        db.insert("messages", id=last, channel_id=cid, author_id=None, content=content, attachments=json.dumps([file] if file else []),
                  meta=json.dumps(meta, ensure_ascii=False), reply_to=ids.get(reply) if isinstance(reply, str) else None, pinned=int(old in pins))
    db.update("channels", cid, last_message_id=last)


def _import_poll(cid: int, p: dict, base: int, used: set):
    options = [_str(o, 80, "?") for o in p["options"]] if isinstance(p.get("options"), list) else []
    question = _str(p.get("title"), 200)
    if not question or len(options) < 2:
        return
    at = p.get("created_at")
    votes = {k: v for k, v in _dict(p.get("votes")).items() if type(v) is int and 0 <= v < len(options)}
    meta = {"question": question, "options": options, "multi": False, "closes_at": None, "closed": bool(p.get("closed")),
            "legacy_author": "Eski anket", "secret": {"votes": votes}}
    db.insert("messages", id=_slot(int(at * 1000) if isinstance(at, (int, float)) and 0 < at < 4e9 else base, 0, used), channel_id=cid,
              kind="poll", content=question, meta=json.dumps(meta, ensure_ascii=False))


# ── Eski kimliği geri alma ────────────────────────────────────────────────
def legacy_id(nick: str, password: str) -> str:
    """Eski istemcinin takma ad + paroladan türettiği kimlik (JavaScript 32 bit tam sayı aritmetiği)."""
    h = 0
    units = f"{nick.lower().strip()}:{password}".encode("utf-16-le", "surrogatepass")
    for i in range(0, len(units), 2):
        h = (h * 31 + int.from_bytes(units[i:i + 2], "little")) & 0xFFFFFFFF
    n, out = abs(h - (1 << 32) if h >> 31 else h), ""
    while n:
        n, r = divmod(n, 36)
        out = "0123456789abcdefghijklmnopqrstuvwxyz"[r] + out
    return "id_" + (out or "0")


def found(nick: str, password: str) -> list:
    return db.rows("SELECT * FROM legacy_members WHERE legacy_id=?", legacy_id(nick, password))


def claim(uid: int, nick: str, password: str):
    """Kayıt sırasında çağrılır; başarısız olması kaydı engellemez."""
    old, servers = legacy_id(nick, password), found(nick, password)
    if not servers:
        return
    try:
        with db.tx():
            for r in servers:
                _claim_server(uid, old, r)
            db.run("DELETE FROM legacy_members WHERE legacy_id=?", old)
    except Exception:
        log.exception("Eski kimlik bağlanamadı: %s", uid)
        return
    progress.award(uid, "eski")
    for r in servers:
        hub.push(hub.server_users(r["server_id"]), "member_add",
                 {"server_id": r["server_id"], "member": views.member(member(r["server_id"], uid))}, skip=uid)


def _claim_server(uid: int, old: str, r):
    sid = r["server_id"]
    if r["owner"]:
        db.run("UPDATE servers SET owner_id=? WHERE id=? AND owner_id=0", uid, sid)
    db.run("INSERT OR IGNORE INTO members(server_id, user_id, joined_at) VALUES(?,?,?)", sid, uid, now())
    if r["role_id"] and db.one("SELECT 1 FROM roles WHERE id=?", r["role_id"]):
        db.run("INSERT OR IGNORE INTO member_roles(server_id, user_id, role_id) VALUES(?,?,?)", sid, uid, r["role_id"])
    db.run("""UPDATE messages SET author_id=?, meta=json_remove(meta, '$.legacy_author', '$.legacy_id') WHERE author_id IS NULL
              AND channel_id IN (SELECT id FROM channels WHERE server_id=?) AND json_extract(meta, '$.legacy_id')=?""", uid, sid, old)
    for p in db.rows("""SELECT id, meta FROM messages WHERE kind='poll' AND author_id IS NULL
                        AND channel_id IN (SELECT id FROM channels WHERE server_id=?)""", sid):
        option = json.loads(p["meta"]).get("secret", {}).get("votes", {}).get(old)
        if option is not None:
            db.run("INSERT OR IGNORE INTO poll_votes(message_id, user_id, option) VALUES(?,?,?)", p["id"], uid, option)
