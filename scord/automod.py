"""Otomatik koruma: kurallara takılan mesaj yazılmadan reddedilir, gönderene nedeni söylenir."""
import json
import re
import unicodedata
from functools import lru_cache
from urllib.parse import unquote, urlsplit

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from . import core, db, servers, voice
from .core import BAN, KICK, MANAGE_MESSAGES, MANAGE_SERVER, TIMEOUT, Me, audit, fail, limit, need, now, text
from .social import Id

api = APIRouter(prefix="/api")
EXEMPT = MANAGE_MESSAGES | MANAGE_SERVER | TIMEOUT | KICK | BAN  # yönetici yetkisi bunların hepsini içerir
BURST_MS = 10_000
_HOST = re.compile(r"(?:[\w-]+\.)+[\w-]+|localhost")
_LINK = re.compile(r"https?:/{2,}[^\s<>]+", re.I)
_DISCORD = re.compile(r"discord(?:app)?\.(?:gg|com/invite)/\w", re.I)
_CODE = re.compile(r"(?:/i/|#/?davet/)([A-Za-z0-9]{8})(?![A-Za-z0-9])")


class Rules(BaseModel):
    words: list[str] = Field([], max_length=200)
    links: bool = False
    domains: list[str] = Field([], max_length=50)
    invites: bool = False
    burst: int = Field(0, ge=0, le=10)      # 10 saniyede en çok kaç mesaj; 0 = kapalı
    mentions: int = Field(0, ge=0, le=50)   # bir mesajda en çok kaç bahsetme; 0 = kapalı
    timeout: int = Field(0, ge=0, le=1440)  # dakika; 0 = yalnızca engelle


def rules(server_id: int) -> Rules:
    saved = db.val("SELECT config FROM automod WHERE server_id=?", server_id)
    return Rules(**json.loads(saved)) if saved else Rules()


def fold(value: str) -> str:
    """Türkçe küçük harf: I → ı, İ → i. "sık" ile "şık" ayrı kelimelerdir, bu yüzden harfler sadeleştirilmez."""
    value = unicodedata.normalize("NFC", value.replace("İ", "i").replace("I", "ı").lower())
    return "".join(c for c in value if unicodedata.category(c) != "Cf")  # görünmeyen karakterle bölme


@lru_cache(256)
def _pattern(words: tuple[str, ...]):
    parts = (r"\s+".join(map(re.escape, w.removesuffix("*").split())) + (r"\w*" if w.endswith("*") else "") for w in words)
    return re.compile(rf"(?<!\w)(?:{'|'.join(parts)})(?!\w)")


def bad_word(content: str, words) -> bool:
    if not words:
        return False
    folded, find = fold(content), _pattern(tuple(words)).search
    # Biçim işaretleri görünmez: k**öt**ü "kötü" okunur, kötü_kelime ise iki kelimedir
    return any(find(re.sub(r"[*_~`|\\]+", gap, folded)) for gap in ("", " "))


def _hosts(content: str):
    for link in _LINK.findall(content.replace("\\", "/")):  # tarayıcı ters bölüyü bölü sayar
        try:
            yield (urlsplit(link).hostname or "").rstrip(".")
        except ValueError:
            yield ""


def _foreign_link(content: str, domains) -> bool:
    return any(not any(host == d or host.endswith("." + d) for d in domains) for host in _hosts(content))


def _foreign_invite(content: str, server_id: int) -> bool:
    content = unquote(content)
    return bool(_DISCORD.search(content)) or any(
        db.one("SELECT 1 FROM servers WHERE invite=?1 AND id<>?2 UNION ALL SELECT 1 FROM invites WHERE code=?1 AND server_id<>?2", code, server_id) for code in _CODE.findall(content))


def _reason(ch, uid: int, r: Rules, content: str, fresh: bool) -> tuple[str, str] | None:
    """(gönderene açıklama, denetim kaydındaki kısa ad)"""
    if bad_word(content, r.words):
        return "Mesajında bu sunucuda yasaklı bir kelime var.", "yasaklı kelime"
    if r.invites and _foreign_invite(content, ch["server_id"]):
        return "Bu sunucuda başka sunucuların davet bağlantıları paylaşılamıyor.", "davet bağlantısı"
    if r.links and _foreign_link(content, r.domains):
        return "Bu sunucuda bağlantı paylaşımı kapalı." if not r.domains else \
            f"Bu sunucuda yalnızca şu sitelerin bağlantıları paylaşılabilir: {', '.join(r.domains[:5])}{' ve diğerleri' if len(r.domains) > 5 else ''}.", "bağlantı"
    if r.mentions and len(set(re.findall(r"<@&?\d+>|(?<!\w)@(?:everyone|here)\b", content))) > r.mentions:
        return f"Bir mesajda en fazla {r.mentions} kişiden ya da rolden bahsedebilirsin.", "çok fazla bahsetme"
    if fresh and r.burst and db.val(
            """SELECT count(*) FROM messages WHERE author_id=? AND kind<>'system' AND id>?
               AND channel_id IN (SELECT id FROM channels WHERE server_id=?)""", uid, core.id_at(now() - BURST_MS), ch["server_id"]) >= r.burst:
        return "Çok hızlı yazıyorsun. Birkaç saniye bekleyip tekrar dene.", "art arda mesaj"
    return None


def check(ch, uid: int, perms: int, content: str, fresh=True):
    """Kurala takılırsa 403. fresh: yeni mesaj (düzenlemede hız sayılmaz)."""
    if not ch["server_id"] or perms & EXEMPT:
        return
    r = rules(ch["server_id"])
    found = _reason(ch, uid, r, content, fresh)
    if not found:
        return
    said, short = found
    if r.timeout:
        db.run("UPDATE members SET timeout_until=max(timeout_until, ?) WHERE server_id=? AND user_id=?", now() + r.timeout * 60_000, ch["server_id"], uid)
        said += f" {r.timeout} dakika susturuldun."
    try:  # art arda deneyen biri kaydı doldurmasın
        limit(f"automod:{ch['server_id']}:{uid}", 5, 60)
        snippet = " ".join(content.split())[:120]
        audit(ch["server_id"], uid, "Otomatik korumaya takıldı", f"{short}, #{ch['name']}" + (f", {r.timeout} dakika susturuldu" if r.timeout else "") + (f": {snippet}" if snippet else ""))
    except HTTPException:
        pass
    if r.timeout:
        voice.drop_user(uid, ch["server_id"])
        servers.push_member(ch["server_id"], uid)
        servers.refresh(ch["server_id"], [uid])
    fail(403, said)


@api.get("/servers/{server_id}/automod")
async def get_rules(server_id: Id, me: Me):
    need(server_id, me["id"], MANAGE_SERVER)
    return rules(server_id)


def _domain(value: str) -> str:
    value = value.strip().lower()
    try:
        host = (urlsplit(value).hostname if "://" in value else value.split("/")[0].split(":")[0]) or ""
    except ValueError:
        host = ""
    host = host.removeprefix("www.").strip(".")
    return host if _HOST.fullmatch(host) and len(host) <= 100 else fail(422, f"“{value[:60]}” geçerli bir alan adı değil.")


@api.put("/servers/{server_id}/automod")
async def set_rules(server_id: Id, body: Rules, me: Me):
    need(server_id, me["id"], MANAGE_SERVER)
    limit(f"automod-set:{me['id']}", 20, 60)
    words = [" ".join(fold(text(w, 60, "Kelime")).split()) for w in body.words]
    if any(len(w.rstrip("*").strip()) < 2 or "*" in w[:-1] or not re.search(r"\w", w) for w in words):
        fail(422, "Yasaklı kelimeler en az 2 karakter olmalı. Yıldız yalnızca sona konabilir.")
    new = body.model_copy(update={"words": list(dict.fromkeys(words)), "domains": list(dict.fromkeys(map(_domain, body.domains)))})
    if new != rules(server_id):
        db.run("INSERT OR REPLACE INTO automod(server_id, config) VALUES(?,?)", server_id, json.dumps(new.model_dump(), ensure_ascii=False))
        audit(server_id, me["id"], "Otomatik korumayı değiştirdi")
    return new
