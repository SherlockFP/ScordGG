"""Kimlik, oturum, yetki ve hız sınırı: bütün uçların ortak zemini."""
import hashlib
import json
import os
import re
import secrets
import time
from pathlib import Path
from typing import Annotated

from fastapi import Depends, HTTPException, Request

from . import db

EPOCH = 1_704_067_200_000  # 2024-01-01
_last_id = 0


def now() -> int:
    return int(time.time() * 1000)


def new_id() -> int:
    """Zamana göre sıralı, JavaScript'te kayıpsız (< 2^53) kimlik."""
    global _last_id
    _last_id = max(_last_id + 1, (now() - EPOCH) << 10)
    return _last_id


def id_at(ms: int) -> int:
    return max(0, (ms - EPOCH) << 10)


def id_time(id_: int) -> int:
    return (id_ >> 10) + EPOCH


def fail(status: int, message: str):
    raise HTTPException(status, message)


# ── Oturum ────────────────────────────────────────────────────────────────
COOKIE = "scord_session"
SESSION_MS = 90 * 86400_000


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def session_user(token: str | None):
    if not token:
        return None
    return db.one("SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=? AND s.expires_at>?",
                  hash_token(token), now())


def open_session(user_id: int, agent: str) -> str:
    token = secrets.token_urlsafe(32)
    db.run("DELETE FROM sessions WHERE expires_at<?", now())
    db.insert("sessions", token=hash_token(token), user_id=user_id, agent=agent[:200], created_at=now(), expires_at=now() + SESSION_MS)
    return token


async def _current_user(request: Request):
    user = session_user(request.cookies.get(COOKIE))
    if not user:
        fail(401, "Oturumun kapanmış. Tekrar giriş yap.")
    from . import site_bans
    if db.val("SELECT 1 FROM site_bans LIMIT 1"):
        site_bans.check(request, user["id"])
    request.state.uid = user["id"]  # app.guard görevleri günceller
    return user


# Uçlarda: `async def uc(me: Me)` — me, users tablosunun satırıdır (me["id"]).
Me = Annotated[object, Depends(_current_user)]

# ── Hız sınırı ────────────────────────────────────────────────────────────
_hits: dict[str, list[float]] = {}


def limit(key: str, count: int, seconds: float):
    """Pencere içinde en fazla `count` istek; aşılırsa 429."""
    t = time.monotonic()
    hits = [h for h in _hits.get(key, ()) if t - h < seconds]
    if len(hits) >= count:
        fail(429, f"Biraz yavaş! {max(1, round(seconds - (t - hits[0])))} saniye sonra tekrar dene.")
    hits.append(t)
    _hits.pop(key, None)
    _hits[key] = hits  # sona geçer: yer açmak gerekirse en uzun süredir kullanılmayan silinir
    if len(_hits) > 20_000:
        del _hits[next(iter(_hits))]


# ── Yetkiler ──────────────────────────────────────────────────────────────
ADMIN, MANAGE_SERVER, MANAGE_ROLES, MANAGE_CHANNELS, KICK, BAN, MANAGE_MESSAGES, TIMEOUT = (1 << i for i in range(8))
SEND, ATTACH, CONNECT, SPEAK, STREAM, MENTION_ALL, MANAGE_EVENTS, INVITE, MOVE, MUSIC = (1 << i for i in range(8, 18))
ALL_PERMS = (1 << 18) - 1
DEFAULT_PERMS = SEND | ATTACH | CONNECT | SPEAK | STREAM | INVITE
MOD_PERMS = DEFAULT_PERMS | KICK | BAN | MANAGE_MESSAGES | TIMEOUT | MENTION_ALL | MANAGE_EVENTS | MOVE | MUSIC
DM_PERMS = DEFAULT_PERMS | MENTION_ALL


def site_admins() -> list[str]:
    """SCORD_ADMINS'teki kullanıcı adları. Kayıtta bu adlar ayrılmıştır (auth.register): sonradan alan biri yönetici olamaz."""
    return [n.strip().lower() for n in os.environ.get("SCORD_ADMINS", "").split(",") if n.strip()]


def is_site_admin(user_id: int) -> bool:
    if (os.getenv("RENDER_EXTERNAL_HOSTNAME") == "scordgg.onrender.com"
            and os.getenv("SCORD_OWNER_ENABLED", "1") == "1"
            and user_id and db.val("SELECT user_id FROM site_owner WHERE slot=1") == user_id):
        return True
    names = site_admins()
    return bool(names) and db.val("SELECT username FROM users WHERE id=?", user_id) in names


def member(server_id: int, user_id: int):
    return db.one("SELECT * FROM members WHERE server_id=? AND user_id=?", server_id, user_id)


def perms(server_id: int, user_id: int) -> int:
    """Üyenin yetki bitleri; üye değilse 0. Susturulmuşsa konuşma/yazma düşer."""
    m = member(server_id, user_id)
    if not m:
        return 0
    if db.val("SELECT owner_id FROM servers WHERE id=?", server_id) == user_id or is_site_admin(user_id):
        return ALL_PERMS
    p = 0
    for r in db.rows("""SELECT perms FROM roles r WHERE server_id=?1 AND (is_default=1 OR
                        id IN (SELECT role_id FROM member_roles WHERE server_id=?1 AND user_id=?2))""", server_id, user_id):
        p |= r["perms"]
    if p & ADMIN:
        return ALL_PERMS
    if m["timeout_until"] > now():
        p &= ~(SEND | ATTACH | SPEAK | STREAM | CONNECT)
    return p


def need(server_id: int, user_id: int, bit: int) -> int:
    p = perms(server_id, user_id)
    if not member(server_id, user_id):
        fail(404, "Sunucu bulunamadı.")
    if not p & bit:
        fail(403, "Bunun için yetkin yok.")
    return p


def rank(server_id: int, user_id: int) -> int:
    """Rol hiyerarşisi: sahibi en üstte. Yalnızca daha düşük sıradakiler yönetilebilir."""
    if db.val("SELECT owner_id FROM servers WHERE id=?", server_id) == user_id or is_site_admin(user_id):
        return 1 << 30
    return db.val("""SELECT max(position) FROM roles WHERE id IN
                     (SELECT role_id FROM member_roles WHERE server_id=? AND user_id=?)""", server_id, user_id) or 0


def outrank(server_id: int, actor: int, target: int):
    if not member(server_id, target):
        fail(404, "Üye bulunamadı.")
    if rank(server_id, actor) <= rank(server_id, target):
        fail(403, "Bu üyenin rolü seninkine eşit ya da daha yüksek.")


def _role_ok(ch, column: str, user_id: int) -> bool:
    allowed = json.loads(ch[column])
    if not allowed:
        return True
    mine = {r[0] for r in db.rows("SELECT role_id FROM member_roles WHERE server_id=? AND user_id=?", ch["server_id"], user_id)}
    return bool(mine & set(allowed))


def can_view(ch, user_id: int) -> bool:
    if ch["server_id"] is None:
        return bool(db.one("SELECT 1 FROM channel_members WHERE channel_id=? AND user_id=?", ch["id"], user_id))
    if ch["view_roles"] == "[]":
        return bool(member(ch["server_id"], user_id))
    return bool(member(ch["server_id"], user_id)) and (bool(perms(ch["server_id"], user_id) & ADMIN) or _role_ok(ch, "view_roles", user_id))


def blocked_between(a: int, b: int) -> bool:
    return bool(db.one("SELECT 1 FROM relations WHERE kind='blocked' AND ((user_id=?1 AND target_id=?2) OR (user_id=?2 AND target_id=?1))", a, b))


def channel(channel_id: int, user_id: int, bit: int = 0):
    """Kanalı görme (ve istenirse `bit`) yetkisiyle döndürür. (kanal, yetkiler)"""
    ch = db.one("SELECT * FROM channels WHERE id=?", channel_id)
    if not ch or not can_view(ch, user_id):
        fail(404, "Kanal bulunamadı.")
    if ch["server_id"] is None:
        if bit and ch["kind"] == "dm":
            for r in db.rows("SELECT user_id FROM channel_members WHERE channel_id=? AND user_id<>?", channel_id, user_id):
                if blocked_between(user_id, r[0]):
                    fail(403, "Bu kişiyle mesajlaşamazsın.")
        p = DM_PERMS | (MANAGE_MESSAGES if ch["owner_id"] == user_id else 0)
    else:
        p = perms(ch["server_id"], user_id)
        if p & SEND and not p & ADMIN and not _role_ok(ch, "send_roles", user_id):
            p &= ~SEND
    if bit and not p & bit:
        fail(403, "Bu kanalda bunun için yetkin yok.")
    return ch, p


def same_origin(headers) -> bool:
    """Origin yoksa (tarayıcı dışı istemci) serbest; varsa bu sunucunun adresi olmalı."""
    origin = headers.get("origin")
    return not origin or origin.partition("://")[2] == headers.get("host")


def audit(server_id: int, actor_id: int, action: str, detail: str = ""):
    if is_site_admin(actor_id) and (s := db.one("SELECT name, owner_id FROM servers WHERE id=?", server_id)) and s["owner_id"] != actor_id:
        db.insert("site_log", id=new_id(), actor_id=actor_id, server=s["name"], action=action, detail=detail[:500])  # sunucu silinse de kalır
        detail = f"{detail[:470]} (site yöneticisi)".strip()
    db.insert("audit", id=new_id(), server_id=server_id, actor_id=actor_id, action=action, detail=detail[:500])


# ── Doğrulama ─────────────────────────────────────────────────────────────
_UPLOAD = re.compile(r"/uploads/([A-Za-z0-9_-]+\.[a-z0-9]{1,8})")


_BIDI = re.compile("[\u202a-\u202e\u2066-\u2069]")  # yazı yönünü zorlayan karakterler: adın yanındaki arayüz metnini de ters çevirir


def text(value, max_len: int, label: str = "Metin", required: bool = True) -> str:
    value = _BIDI.sub("", value or "").strip()
    if required and not value:
        fail(422, f"{label} boş olamaz.")
    if len(value) > max_len:
        fail(422, f"{label} en fazla {max_len} karakter olabilir.")
    return value


def color(value: str) -> str:
    if not re.fullmatch(r"#[0-9a-fA-F]{6}", value or ""):
        fail(422, "Geçersiz renk.")
    return value


touched: dict[str, int] = {}  # dosya → son kullanımın sıra numarası: temizlik, tararken yeni kullanılmaya başlanan dosyayı silmesin


# Hazır çizimler (static/hazir/<tür>/): yalnızca gerçekten var olan dosyaların adresi kabul edilir
READY = {d.name: frozenset(f"/static/hazir/{d.name}/{f.name}" for f in d.iterdir() if f.suffix in (".svg", ".webp")) for d in (Path(__file__).parent.parent / "static" / "hazir").iterdir() if d.is_dir()}


def asset(url: str | None, user_id: int, kinds=("image/",), ready: str = "") -> str | None:
    """Yalnızca kullanıcının kendi yüklediği dosyaya, ready verilirse o türün hazır çizimlerine de izin verir; boş değer None olur."""
    if not url:
        return None
    if url in READY.get(ready, ()):
        return url
    m = _UPLOAD.fullmatch(url)
    up = m and db.one("SELECT * FROM uploads WHERE id=? AND user_id=?", m[1], user_id)
    if not up or not up["type"].startswith(tuple(kinds)):
        fail(422, "Bu dosya burada kullanılamaz.")
    touched[up["id"]] = new_id()
    if len(touched) > 10_000:
        del touched[next(iter(touched))]
    return url
