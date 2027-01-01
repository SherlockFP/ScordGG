"""Discord köprüsü: SCORD kanalı ile Discord kanalı arasında iki yönlü mesaj. Yalnızca siteyi işletenin kendi Discord BOTU ile çalışır.

Kişilerin Discord hesabıyla (kullanıcı anahtarı, QR) giriş bilerek yoktur: Discord bunu yasaklar ve hesabı kapatır.
Anahtar yalnızca SCORD_DISCORD_TOKEN'dadır; günlüğe ve yanıtlara yazılmaz, yoksa buradaki hiçbir iş başlamaz.
Giden işler veritabanından okunur (bridges.sent, bridge_messages.edited): sunucu kapanınca kaldığı yerden sürer. Köprü başına tek işçi vardır (_pump).
"""
import asyncio
import http.client
import json
import logging
import os
import random
import re
import secrets
import time
import urllib.error
import urllib.request
from collections import OrderedDict, defaultdict
from datetime import datetime, timedelta, timezone
from typing import Annotated
from urllib.parse import quote

import websockets
from fastapi import APIRouter, Path, Request, Response
from fastapi.responses import RedirectResponse
from pydantic import BaseModel

from . import automod, core, db, hub, media, messages, servers, views
from .core import MANAGE_CHANNELS, MANAGE_SERVER, Me, audit, fail, limit, need, new_id, now
from .social import Id  # SCORD kimliği; Discord kimlikleri 2^53 üstüdür (Snow)

api = APIRouter(prefix="/api")
Snow = Annotated[int, Path(ge=0, lt=1 << 63)]
log = logging.getLogger("scord")
API, CDN = "https://discord.com/api/v10", "https://cdn.discordapp.com"
FILES = ("https://cdn.discordapp.com/", "https://media.discordapp.net/")
AGENT = "DiscordBot (https://scord.example, 1.0)"  # Discord bu biçimi ister; siteyi tanıtan bir şey taşımaz
INTENTS = 1 << 0 | 1 << 9 | 1 << 10 | 1 << 15  # sunucular, mesajlar, tepkiler, mesaj içeriği (ayrıcalıklı)
VIEW, WEBHOOKS, D_ADMIN = 1 << 10, 1 << 29, 1 << 3
NEEDED = {VIEW: "Kanalları Görüntüle", 1 << 16: "Mesaj Geçmişini Oku", 1 << 6: "Tepki Ekle", WEBHOOKS: "Webhook'ları Yönet"}
PERMISSIONS = sum(NEEDED)
HIDDEN = 1 << 17  # botun göremediği kanal: Discord adını gizleyip yollar, hiç yokmuş sayılır
BLIND = "Bot bu Discord kanalını göremiyor. Kanalda ona Kanalları Görüntüle izni ver."
CODE_MS, LATE_MS = 10 * 60_000, 24 * 3600_000  # kodun ömrü; bundan uzun süre gönderilememiş mesaj artık gönderilmez
PER_SERVER, IMAGE_MAX, CACHE_MAX = 20, 8 * 1024 * 1024, 24 * 1024 * 1024
COMMAND = {"name": "scord", "description": "Bu kanalı SCORD'a bağlar; kod yerine 'kapat' yazılırsa ayırır", "type": 1, "default_member_permissions": str(1 << 4), "contexts": [0], "integration_types": [0],
           "options": [{"type": 3, "name": "kod", "description": "SCORD sunucu ayarlarındaki kod, ayırmak için: kapat", "required": True}]}


class Refused(Exception):
    """Discord isteği kalıcı olarak reddetti. Metninde adres yoktur: webhook adresi gizli anahtar taşır."""

    def __init__(self, status: int, code: int = 0):
        super().__init__(f"Discord {status}/{code}")
        self.status, self.code = status, code


class Unsure(Exception):
    """Yanıt gelmedi: iş yapılmış da olabilir, yapılmamış da."""


class Gateway:
    state = "kapali"  # kapali | baglaniyor | bagli | kopuk | anahtar (anahtar yanlış) | niyet (Message Content Intent kapalı)
    url = resume = session = app = bot = None
    name = ""
    seq = None
    acked = True


G = Gateway()
guilds: dict[int, dict] = {}  # Discord sunucusu → {name, roles, channels, threads, emojis}
codes: dict[str, dict] = {}   # bağlama kodu → {server, channel, uid, base, until}
_linked: dict[int, int] = {}  # SCORD kanalı → köprü
_pumps: dict[int, asyncio.Task] = {}
_again: set[int] = set()
_stale: dict[int, int] = {}   # köprü → yeniden bağlanınca Discord'dan istenecek son mesaj sayısı
_touched: dict[int, set[int]] = defaultdict(set)  # köprü → düzenlenen, silinen ya da tepki alan SCORD mesajları
_tasks: set[asyncio.Task] = set()


def token() -> str:
    return os.environ.get("SCORD_DISCORD_TOKEN", "").strip().removeprefix("Bot ")


def spawn(coro):
    task = asyncio.get_running_loop().create_task(coro)
    _tasks.add(task)
    task.add_done_callback(_done)
    return task


def _done(task):
    _tasks.discard(task)
    if not task.cancelled() and (e := task.exception()):
        log.error("Discord köprüsü: %s", type(e).__name__, exc_info=None if isinstance(e, (Refused, Unsure)) else e)


def snow(ms: int) -> int:
    return max(0, ms - 1_420_070_400_000) << 22


def snow_time(id_: int) -> int:
    return (id_ >> 22) + 1_420_070_400_000


# ── Discord'a istek ───────────────────────────────────────────────────────
_locks: dict[str, asyncio.Lock] = {}
_free: dict[str, float] = {}  # yol → bu andan önce istek atma; "*" bütün istekler


def _send(method: str, path: str, body, key: str):
    """(durum, başlıklar, gövde). Kendi iş parçacığında çalışır."""
    headers = {"User-Agent": AGENT, "Content-Type": "application/json"} | ({"Authorization": f"Bot {key}"} if key else {})
    data = json.dumps(body).encode() if body is not None else b"" if method in ("PUT", "POST") else None
    try:
        with urllib.request.urlopen(urllib.request.Request(API + path, data, headers, method=method), timeout=15) as r:
            raw = r.read(8 << 20)
            return r.status, r.headers, json.loads(raw) if raw else None
    except urllib.error.HTTPError as e:
        try:
            return e.code, e.headers, json.loads(e.read(100_000))
        except ValueError:
            return e.code, e.headers, {}


def _route(method: str, path: str) -> str:
    """Hız sınırı kanal, sunucu ve webhook başına ayrıdır; öteki kimlikler aynı sayılır."""
    top, rest = re.match(r"/(\w+/\w+)(.*)", path.partition("?")[0]).groups()
    return method + top + re.sub(r"/(\d+|%[^/]*|[^/]{60,})", "/*", rest)


async def rest(method: str, path: str, body=None, auth=True):
    """Sınır başlıklarına uyar, 429'da söylenen süre kadar bekler. POST yanıtsız kalırsa tekrarlanmaz (Unsure): mesaj iki kez gitmesin."""
    route = _route(method, path)
    async with _locks.setdefault(route, asyncio.Lock()):
        for n in range(6):
            if (wait := max(_free.get(route, 0), _free.get("*", 0)) - time.monotonic()) > 0:
                await asyncio.sleep(wait)
            try:
                status, headers, data = await asyncio.to_thread(_send, method, path, body, token() if auth else "")
            except (OSError, ValueError, http.client.HTTPException) as e:
                if method == "POST":
                    raise Unsure from e
                await asyncio.sleep(2 ** n)
                continue
            if headers.get("X-RateLimit-Remaining") == "0":
                _free[route] = time.monotonic() + float(headers.get("X-RateLimit-Reset-After") or 1)
            if status == 429:
                data = data or {}
                _free["*" if data.get("global") else route] = time.monotonic() + float(data.get("retry_after") or headers.get("Retry-After") or 5) + .05
            elif status >= 500:
                if method == "POST":
                    raise Unsure
                await asyncio.sleep(2 ** n)
            elif status >= 400:
                raise Refused(status, (data or {}).get("code") or 0)
            else:
                return data
    raise Unsure


# ── Gateway ───────────────────────────────────────────────────────────────
async def runner():
    """Tek bağlantı. Kopunca artan aralıklarla yeniden denenir; kaçan olaylar Resume ile ya da son mesajlar okunarak tamamlanır."""
    _reload()
    G.state = "kapali"
    if not token():
        return
    for box in (guilds, codes, _stale, _touched, _free, _locks):
        box.clear()
    G.url = G.resume = G.session = G.seq = None
    G.state, wait = "baglaniyor", 1
    tick = spawn(_ticker())
    try:
        while True:
            began = time.monotonic()
            try:
                await _session()
            except Refused as e:
                G.state = "anahtar" if e.status == 401 else "kopuk"
            except (OSError, ValueError, Unsure, asyncio.TimeoutError, websockets.WebSocketException) as e:
                log.info("Discord bağlantısı kurulamadı ya da koptu: %s", type(e).__name__)
            if G.state == "anahtar":
                log.error("SCORD_DISCORD_TOKEN Discord tarafından kabul edilmedi, köprü kapalı")
                return
            if G.state == "bagli":
                G.state = "kopuk"
            # Günde en çok 1000 oturum açılabilir: hemen kopan bağlantı aralığı sıfırlamaz
            wait = 1 if time.monotonic() - began > 60 else min(300, wait * 2)
            await asyncio.sleep(wait * (.5 + random.random() / 2))
    finally:
        tick.cancel()
        for t in list(_tasks):
            t.cancel()
        _pumps.clear()


async def _session():
    if not G.url:
        d = await rest("GET", "/gateway/bot")
        G.url = d["url"]
        if (start := d.get("session_start_limit") or {}).get("remaining") == 0:
            await asyncio.sleep(start.get("reset_after", 0) / 1000)
    resuming = bool(G.session and G.resume)
    base = (G.resume if resuming else G.url).rstrip("/")
    async with websockets.connect(f"{base}/?v=10&encoding=json", max_size=64 << 20, ping_interval=None, open_timeout=20, user_agent_header=AGENT) as ws:
        hello = json.loads(await asyncio.wait_for(ws.recv(), 20))
        G.acked = True
        beat = spawn(_beat(ws, hello["d"]["heartbeat_interval"] / 1000))
        try:
            await ws.send(json.dumps({"op": 6, "d": {"token": token(), "session_id": G.session, "seq": G.seq}} if resuming else
                                     {"op": 2, "d": {"token": token(), "intents": INTENTS, "properties": {"os": "linux", "browser": "scord", "device": "scord"}}}))
            async for raw in ws:
                m = json.loads(raw)
                op = m["op"]
                if m.get("s") is not None:
                    G.seq = m["s"]
                if op == 0:
                    try:
                        _event(m["t"], m["d"])
                    except Exception:  # tek bozuk olay bağlantıyı düşürmesin
                        log.exception("Discord olayı işlenemedi: %s", m["t"])
                elif op == 1:
                    await ws.send(json.dumps({"op": 1, "d": G.seq}))
                elif op == 11:
                    G.acked = True
                elif op == 7:
                    break
                elif op == 9:
                    if not m.get("d"):
                        G.session = None
                    await asyncio.sleep(random.uniform(1, 5))
                    break
        except websockets.ConnectionClosed:
            pass
        finally:
            beat.cancel()
            # 1000 oturumu bitirir; başka kodla kapanan oturum sürdürülebilir
            await ws.close(4000)
    code = ws.close_code
    if code in (4007, 4009):
        G.session = None
    elif code == 4004:
        G.state = "anahtar"
    elif code in (4010, 4011, 4012, 4013, 4014):
        G.session = None
        G.state = "niyet" if code in (4013, 4014) else "kopuk"
        log.error("Discord bağlantıyı reddetti (%s). Geliştirici sayfasında Message Content Intent açık olmalı.", code)


async def _beat(ws, gap: float):
    await asyncio.sleep(gap * random.random())
    while True:
        if not G.acked:  # yanıt gelmeyen bağlantı ölüdür
            return await ws.close(4000)
        G.acked = False
        try:
            await ws.send(json.dumps({"op": 1, "d": G.seq}))
        except websockets.ConnectionClosed:
            return
        await asyncio.sleep(gap)


def _guild(d: dict):
    g = guilds[int(d["id"])] = {"name": d.get("name", "Discord sunucusu"), "roles": {int(r["id"]): r for r in d.get("roles", ())}, "channels": {int(c["id"]): c for c in d.get("channels", ()) if not c.get("flags", 0) & HIDDEN},
                                "threads": {int(t["id"]): t for t in d.get("threads", ())}, "emojis": {e["name"].lower(): e for e in d.get("emojis", ()) if e.get("name") and e.get("available", True)}}
    for b in db.rows("SELECT * FROM bridges WHERE guild_id=?", int(d["id"])):
        ch = g["channels"].get(b["dc_id"])
        db.update("bridges", b["id"], guild_name=g["name"][:100], error="" if ch else BLIND, **({"dc_name": ch["name"][:100]} if ch else {}))
        _stale[b["id"]] = 100
        _poke(b["id"])


def _event(t: str, d: dict):
    if t == "READY":
        G.session, G.resume, G.app, G.bot, G.name = d["session_id"], d["resume_gateway_url"], int(d["application"]["id"]), int(d["user"]["id"]), d["user"]["username"]
        G.state = "bagli"
        spawn(_command_setup())
        return tell()
    if t == "RESUMED":
        G.state = "bagli"
        return tell()
    if t == "GUILD_CREATE":
        if not d.get("unavailable"):
            _guild(d)
            tell()
        return
    if t == "GUILD_DELETE":
        if not d.get("unavailable"):  # Discord'daki geçici arıza değil: bot sunucudan çıkarıldı
            guilds.pop(int(d["id"]), None)
            db.run("UPDATE bridges SET error='Bot bu Discord sunucusundan çıkarılmış. Davet bağlantısıyla yeniden ekle.' WHERE guild_id=?", int(d["id"]))
            tell()
        return
    if t == "INTERACTION_CREATE":
        if d.get("type") == 2 and d["data"]["name"] == COMMAND["name"]:
            spawn(_command(d))
        return
    gid = d.get("guild_id")
    g = guilds.get(int(gid)) if gid else None
    if t.startswith("MESSAGE_"):
        return _message_event(t, d)
    if not g:
        return
    if t in ("CHANNEL_CREATE", "CHANNEL_UPDATE"):
        b, hidden = db.one("SELECT * FROM bridges WHERE dc_id=?", int(d["id"])), d.get("flags", 0) & HIDDEN
        if hidden:
            g["channels"].pop(int(d["id"]), None)
        else:
            g["channels"][int(d["id"])] = d
        if b and hidden:
            db.update("bridges", b["id"], error=BLIND)
            tell(b["server_id"])
        elif b and (b["dc_name"] != d["name"][:100] or b["error"] == BLIND):
            db.update("bridges", b["id"], dc_name=d["name"][:100], error="" if b["error"] == BLIND else b["error"])
            _stale[b["id"]] = 100
            _poke(b["id"])
            tell(b["server_id"])
    elif t == "CHANNEL_DELETE":
        g["channels"].pop(int(d["id"]), None)
        if b := db.one("SELECT * FROM bridges WHERE dc_id=?", int(d["id"])):
            unlink(b, "Discord'daki kanal silindiği için köprü kaldırıldı.", remote=False)
    elif t in ("THREAD_CREATE", "THREAD_UPDATE"):
        g["threads"][int(d["id"])] = d
    elif t == "THREAD_LIST_SYNC":
        g["threads"].update({int(x["id"]): x for x in d["threads"]})
    elif t == "THREAD_DELETE":
        g["threads"].pop(int(d["id"]), None)
    elif t in ("GUILD_ROLE_CREATE", "GUILD_ROLE_UPDATE"):
        g["roles"][int(d["role"]["id"])] = d["role"]


async def _ticker():
    """SCORD kanalı ya da sunucusu silinen köprüler: silme uçları köprüyü bilmez."""
    while True:
        await asyncio.sleep(60)
        for b in db.rows("SELECT * FROM bridges WHERE channel_id NOT IN (SELECT id FROM channels)"):
            unlink(b, "")


# ── Köprüler ──────────────────────────────────────────────────────────────
def _reload():
    _linked.clear()
    _linked.update({r["channel_id"]: r["id"] for r in db.rows("SELECT id, channel_id FROM bridges")})


def managers(server_id: int) -> list[int]:
    return [u for u in hub.server_users(server_id) if core.perms(server_id, u) & MANAGE_SERVER]


def tell(server_id: int | None = None):
    """Açık duran köprü sayfaları kendini tazeler."""
    for sid in {server_id} if server_id else {r[0] for r in db.rows("SELECT server_id FROM bridges")} | {c["server"] for c in codes.values()}:
        hub.push(managers(sid), "discord", {"server_id": sid})


def _announce(ch):
    hub.push(hub.channel_users(ch), "channel_update", views.channel(ch))
    tell(ch["server_id"])


def unlink(b, why: str, remote=True):
    """Köprüyü ve mesaj eşlemesini siler. SCORD'a gelmiş mesajlar yazanın adıyla kalır."""
    db.run("DELETE FROM bridges WHERE id=?", b["id"])  # bridge_messages birlikte silinir
    _linked.pop(b["channel_id"], None)
    for box in (_stale, _touched):
        box.pop(b["id"], None)
    if ch := db.one("SELECT * FROM channels WHERE id=?", b["channel_id"]):
        messages.system_message(ch, why or f"Discord köprüsü kapatıldı. Yazdıkların artık Discord'daki #{b['dc_name']} kanalına gitmez.", {"event": "bridge"})
        _announce(ch)
    if remote and token():
        spawn(_farewell(b))


async def _farewell(b):
    try:
        await _hook(b, {"content": "SCORD köprüsü kapatıldı. Bu kanala yazılanlar artık SCORD'da görünmez."})
    except (Refused, Unsure):
        pass
    await rest("DELETE", f"/webhooks/{b['webhook_id']}/{b['webhook_token']}", auth=False)


def _hook(b, body: dict, thread: int = 0, edit: int = 0):
    """Webhook ile yazar ya da düzenler. Kimse bildirim almaz: allowed_mentions boştur."""
    path = f"/webhooks/{b['webhook_id']}/{b['webhook_token']}" + (f"/messages/{edit}" if edit else "") + "?wait=true" + (f"&thread_id={thread}" if thread else "")
    return rest("PATCH" if edit else "POST", path, body | {"allowed_mentions": {"parse": []}}, auth=False)


async def _command_setup():
    """Komut zaten kayıtlıysa dokunmaz: Render her uyandığında yeniden yazılmasın."""
    have = await rest("GET", f"/applications/{G.app}/commands")
    if not any(c["name"] == COMMAND["name"] and c["description"] == COMMAND["description"] for c in have or ()):
        await rest("POST", f"/applications/{G.app}/commands", COMMAND)


async def _command(d: dict):
    """/scord kod:… Yetkiyi Discord hesaplar: member.permissions kanal kısıtlarını da içerir."""
    await rest("POST", f"/interactions/{d['id']}/{d['token']}/callback", {"type": 5, "data": {"flags": 64}}, auth=False)
    try:
        said = await _link(d)
    except (Refused, Unsure) as e:
        said = "Bu kanalda en fazla webhook sayısına ulaşılmış. Birini silip tekrar dene." if getattr(e, "code", 0) == 30007 else "Discord isteği reddetti. Botun izinlerini denetleyip tekrar dene."
    await rest("PATCH", f"/webhooks/{G.app}/{d['token']}/messages/@original", {"content": said, "allowed_mentions": {"parse": []}}, auth=False)


async def _link(d: dict) -> str:
    who, gid = (d.get("member") or {}), int(d.get("guild_id") or 0)
    if not gid or not int(who.get("permissions") or 0) & (D_ADMIN | 1 << 4 | WEBHOOKS):
        return "Bunun için bu kanalda Kanalları Yönet ya da Webhook'ları Yönet yetkin olmalı."
    dc, chan = int(d["channel_id"]), d.get("channel") or {}
    value = str(next((o["value"] for o in d["data"].get("options", ()) if o["name"] == "kod"), "")).strip()
    old = db.one("SELECT * FROM bridges WHERE dc_id=?", dc)
    if value.lower() == "kapat":
        if not old:
            return "Bu kanal SCORD'a bağlı değil."
        unlink(old, f"Köprü Discord tarafından kapatıldı (#{old['dc_name']}).")
        return "Köprü kapatıldı."
    try:
        limit(f"dccode:{who['user']['id']}", 10, 600)
    except core.HTTPException:
        return "Çok fazla deneme yaptın. Birkaç dakika sonra tekrar dene."
    code = codes.get(value.upper())
    if not code or code["until"] < now():
        return "Bu kod geçersiz ya da süresi dolmuş. SCORD'da Sunucu ayarları > Discord köprüsü sayfasından yeni kod al."
    if chan.get("type") not in (0, 5):
        return "Yalnızca yazı ve duyuru kanalları bağlanabilir."
    if old:
        return "Bu Discord kanalı zaten bir SCORD kanalına bağlı. Önce `/scord kod:kapat` yaz."
    have = int(d.get("app_permissions") or 0)
    if not have & D_ADMIN and (missing := [name for bit, name in NEEDED.items() if not have & bit]):
        return f"Botun bu kanalda şu izinleri eksik: {', '.join(missing)}. Kanal ayarlarından ver, sonra aynı kodu tekrar yaz."
    sid, ch = code["server"], db.one("SELECT * FROM channels WHERE id=?", code["channel"])
    if not ch or not core.perms(sid, code["uid"]) & MANAGE_SERVER or ch["id"] in _linked:
        codes.pop(value.upper(), None)
        return "Bu kod artık geçerli değil: SCORD'daki kanal silinmiş ya da başka bir kanala bağlanmış."
    codes.pop(value.upper(), None)  # tek kullanımlık; bundan sonra ilk bekleme
    hook = await rest("POST", f"/channels/{dc}/webhooks", {"name": "SCORD"})
    ch = db.one("SELECT * FROM channels WHERE id=?", ch["id"])
    if not ch or ch["id"] in _linked or db.one("SELECT 1 FROM bridges WHERE dc_id=?", dc):  # beklerken değişti
        await rest("DELETE", f"/webhooks/{hook['id']}/{hook['token']}", auth=False)
        return "Bu kanal az önce bağlandı ya da silindi."
    bid, server = new_id(), servers.get_server(sid)
    dc_name = str(chan.get("name") or "kanal")[:100]
    gname = (guilds.get(gid) or {}).get("name", "Discord")[:100]
    db.insert("bridges", id=bid, server_id=sid, channel_id=ch["id"], guild_id=gid, guild_name=gname, dc_id=dc, dc_name=dc_name, webhook_id=int(hook["id"]), webhook_token=hook["token"],
              base=code["base"], by_id=code["uid"], by_name=str(who["user"]["username"])[:40], sent=new_id(), cursor=0)
    audit(sid, code["uid"], "Discord köprüsü kurdu", f"#{ch['name']}: {gname} #{dc_name}")
    b = db.one("SELECT * FROM bridges WHERE id=?", bid)
    _stale[bid] = 31  # 30 ve kendi haberimiz; şimdiden: kendi haberimiz imleci ileri alırsa geçmiş gelmez
    try:  # haber verilemeyen kanal bağlanmaz
        await _hook(b, {"content": f"**Bu kanal artık SCORD'daki #{_escape(ch['name'])} ({_escape(server['name'])}) kanalına bağlı.** Burada yazılan mesajlar, yazanın adı ve profil resmiyle orada da görünür; "
                                   "son 30 mesaj da gösterilir. SCORD'dan yazanların adının yanında SCORD yazar. Kanalı yönetebilen biri `/scord kod:kapat` yazarak istediği an kapatabilir."})
    except BaseException:
        db.run("DELETE FROM bridges WHERE id=?", bid)
        _stale.pop(bid, None)
        raise
    _linked[ch["id"]] = bid
    _poke(bid)
    return f"Bağlandı: #{ch['name']} ({server['name']}). Son mesajlar SCORD'a aktarılıyor."


# ── Discord → SCORD ───────────────────────────────────────────────────────
_IN = re.compile(r"<@!?(?P<user>\d+)>|<@&(?P<role>\d+)>|<#(?P<chan>\d+)>|<a?:(?P<emoji>\w+):\d+>|<t:(?P<time>-?\d{1,12})(?::\w)?>|</(?P<cmd>[^:>\n]+):\d+>|<(?P<link>https?://[^>\s]+)>")


def _emoji_in(name: str, server_id: int):
    return db.one("SELECT * FROM emojis WHERE server_id=? AND name=?", server_id, name.lower())


def _name(d: dict) -> str:
    u = d.get("author") or {}
    return (core._BIDI.sub("", str((d.get("member") or {}).get("nick") or u.get("global_name") or u.get("username") or "")).strip() or "Discord üyesi")[:40]


def _text_in(content: str, d: dict, b) -> str:
    """Discord işaretlerini okunur metne çevirir. SCORD'da kimseye bahsetme bildirimi gitmez."""
    g = guilds.get(b["guild_id"]) or {"roles": {}, "channels": {}, "threads": {}}
    people = {int(u["id"]): (u.get("member") or {}).get("nick") or u.get("global_name") or u.get("username") for u in d.get("mentions", ())}

    def swap(m):
        if m["user"]:
            return f"@{people.get(int(m['user'])) or 'bilinmeyen'}"
        if m["role"]:
            return f"@{(g['roles'].get(int(m['role'])) or {}).get('name', 'rol')}"
        if m["chan"]:
            mine = db.val("SELECT channel_id FROM bridges WHERE dc_id=?", int(m["chan"]))
            return f"<#{mine}>" if mine else f"#{(g['channels'].get(int(m['chan'])) or g['threads'].get(int(m['chan'])) or {}).get('name', 'kanal')}"
        if m["emoji"]:
            e = _emoji_in(m["emoji"], b["server_id"])
            return f"<:{e['name']}:{e['id']}>" if e else f":{m['emoji']}:"
        if m["time"]:
            return (datetime(1970, 1, 1, tzinfo=timezone.utc) + timedelta(seconds=int(m["time"]), hours=3)).strftime("%d.%m.%Y %H.%M") if abs(int(m["time"])) < 1e11 else m[0]
        return f"/{m['cmd']}" if m["cmd"] else m["link"]
    return core._BIDI.sub("", _IN.sub(swap, content))


def _quiet(value: str) -> str:
    """Discord'dan gelen hiçbir şey SCORD'da birini çağırmaz: takma ad, rol, konu adı ya da anket metni de <@kimlik> ya da @everyone olabilir."""
    return re.sub(r"<(?=@)|@(?=(?:everyone|here)\b)", "\\g<0>\u200b", value)


def _body_in(d: dict, b) -> tuple[str, list[dict]]:
    """(metin, ekler). Dosya kopyalanmaz; ek adresi bizim üzerimizden açılır, bakanın adresi Discord'a gitmez."""
    lead = []
    if (d.get("message_reference") or {}).get("type") == 1 and d.get("message_snapshots"):
        d = d | d["message_snapshots"][0]["message"]
        lead = ["*İletilen mesaj*"]
    parts = lead + [_text_in(d.get("content") or "", d, b)]
    if not d.get("content") and not d.get("attachments"):  # yalnızca gömülü kart yazan botlar
        parts += [_text_in("\n".join(filter(None, (e.get("title") and f"**{e['title']}**", e.get("description"), e.get("url")))), d, b) for e in d.get("embeds", ())[:3]]
    parts += [f"Çıkartma: {s['name']}" for s in d.get("sticker_items", ())]
    if poll := d.get("poll"):
        parts.append(f"Anket (Discord'da oylanıyor): {(poll.get('question') or {}).get('text', '')}")
    files = []
    for n, a in enumerate(d.get("attachments", ())[:10]):
        kind = (a.get("content_type") or "").partition(";")[0]
        shown = kind in media.EXT and kind.startswith("image/") and a.get("size", 0) <= IMAGE_MAX
        files.append({"url": f"/api/discord/files/{d['id']}/{n}" if "id" in d else "", "name": media.clean_name(a.get("filename") or ""), "size": int(a.get("size") or 0), "type": kind if shown else media.UNKNOWN}
                     | ({"w": a["width"], "h": a["height"]} if shown and a.get("width") and a.get("height") else {}))
    return _quiet("\n".join(p for p in parts if p).strip())[:4000], [f for f in files if f["url"]]


def _blocked(ch, content: str) -> bool:
    """Sunucunun otomatik koruması Discord'dan gelenlere de uygulanır."""
    return bool(automod._reason(ch, 0, automod.rules(ch["server_id"]), content, False))


def _row(discord_id: int):
    return db.one("SELECT * FROM bridge_messages WHERE discord_id=?", discord_id)


def _edited(d: dict) -> int:
    try:
        return int(datetime.fromisoformat(d["edited_timestamp"]).timestamp() * 1000)
    except (KeyError, TypeError, ValueError):
        return 0


def _take(b, ch, d: dict, place: int, live=True) -> bool:
    """Discord mesajını kanala yazar. place: Discord'da yazıldığı yer (kanal ya da konu). live değilse kendi zamanına, sessizce yerleşir."""
    did, author = int(d["id"]), d.get("author") or {}
    if place == b["dc_id"] and not (live and b["id"] in _stale):  # eşitleme bekliyorsa imleç kaçanların önüne geçmesin
        db.run("UPDATE bridges SET cursor=max(cursor, ?) WHERE id=?", did, b["id"])
    # Döngü: kendi webhook'umuz ve botumuz geri alınmaz. SCORD'dan yalnızca gerçek hesapların mesajı gider (bkz. _next), buradan gelenin hesabı yoktur
    if d.get("type", 0) not in (0, 19, 20) or _row(did) or int(d.get("webhook_id") or 0) == b["webhook_id"] or int(author.get("id") or 0) == G.bot or d.get("flags", 0) & 64:
        return False
    content, files = _body_in(d, b)
    thread = None
    if place != b["dc_id"]:  # konunun kimliği onu açan mesajınkiyle aynıdır; o mesaj bizde yoksa kanala konu adıyla düşer
        root = _row(place)
        thread = root and db.val("SELECT coalesce(thread_id, id) FROM messages WHERE id=?", root["message_id"])
        if not thread:
            content = _quiet(f"**Konu: {((guilds.get(b['guild_id']) or {}).get('threads', {}).get(place) or {}).get('name', 'Discord konusu')[:100]}**\n{content}")[:4000]
    if not content and not files or _blocked(ch, content):
        return False
    ref = _row(int((d.get("message_reference") or {}).get("message_id") or 0)) if d.get("type") == 19 else None
    reply = ref["message_id"] if ref and db.one("SELECT 1 FROM messages WHERE id=? AND channel_id=?", ref["message_id"], ch["id"]) else None
    face = author.get("avatar") or ""
    meta = {"discord": {"name": _name(d), "avatar": f"/api/discord/avatars/{int(author['id'])}/{face}" if re.fullmatch(r"(?:a_)?[0-9a-f]{32}", face) else None} | ({"bot": True} if author.get("bot") or d.get("webhook_id") else {})}
    mid = messages.create(ch, None, content, "text", meta, files, reply, thread)["id"] if live else _keep(ch, did, content, files, meta, reply, thread)
    db.insert("bridge_messages", discord_id=did, bridge_id=b["id"], message_id=mid, place=place, ours=0, edited=_edited(d))
    return True


def _keep(ch, did: int, content, files, meta, reply, thread) -> int:
    """Geçmişten gelen mesaj: kimliği yazıldığı ana göredir, bildirim ve ses çıkarmaz."""
    mid = core.id_at(min(snow_time(did), now()))
    while db.one("SELECT 1 FROM messages WHERE id=?", mid):
        mid += 1
    db.insert("messages", id=mid, channel_id=ch["id"], content=content, reply_to=reply, thread_id=thread, attachments=json.dumps(files, ensure_ascii=False), meta=json.dumps(meta, ensure_ascii=False))
    if not thread:
        db.run("UPDATE channels SET last_message_id=max(last_message_id, ?) WHERE id=?", mid, ch["id"])
    return mid


def _change(b, ch, row, d: dict):
    m = db.one("SELECT * FROM messages WHERE id=?", row["message_id"])
    if row["ours"] or not m or _edited(d) <= row["edited"]:  # bağlantı önizlemesi eklenince de güncelleme gelir, o düzenleme sayılmaz
        return
    db.run("UPDATE bridge_messages SET edited=? WHERE discord_id=?", _edited(d), row["discord_id"])
    content, files = _body_in(d, b)
    if (content, json.dumps(files, ensure_ascii=False)) == (m["content"], m["attachments"]) or not content and not files or m["content"].startswith("**Konu: ") or _blocked(ch, content):
        return
    if content != m["content"]:
        db.insert("message_edits", message_id=m["id"], content=m["content"], at=m["edited_at"] or core.id_time(m["id"]))
    db.update("messages", m["id"], content=content, attachments=json.dumps(files, ensure_ascii=False), edited_at=now())
    messages.publish_update(ch, m["id"])


def _gone(ch, row):
    """Discord'da silindi. SCORD'dan yazılan mesaj burada durur: oradaki yetkili SCORD'dakini silemez."""
    m = db.one("SELECT * FROM messages WHERE id=?", row["message_id"])
    if row["ours"]:
        return
    db.run("DELETE FROM bridge_messages WHERE discord_id=?", row["discord_id"])
    if m and db.one("SELECT 1 FROM messages WHERE thread_id=? AND author_id IS NOT NULL", m["id"]):  # altındaki konuda SCORD üyeleri yazmış: onlarınki silinmesin
        db.update("messages", m["id"], content="*Bu mesaj Discord'da silindi.*", attachments="[]")
        messages.publish_update(ch, m["id"])
    elif m:
        messages.erase(ch, m)


def _where(d: dict):
    """Olayın geldiği yere bağlı köprü: (köprü, kanal, yer). Bağlı kanalın altındaki konular da sayılır."""
    place = int(d["channel_id"])
    thread = (guilds.get(int(d.get("guild_id") or 0)) or {}).get("threads", {}).get(place) or {}
    b = db.one("SELECT * FROM bridges WHERE dc_id=?", int(thread.get("parent_id") or place)) if thread.get("type") != 12 else None  # özel konu herkese açılmaz
    ch = b and db.one("SELECT * FROM channels WHERE id=?", b["channel_id"])
    return (b, ch, place) if ch else (None, None, place)


def _message_event(t: str, d: dict):
    b, ch, place = _where(d)
    if not b:
        return
    if t in ("MESSAGE_DELETE", "MESSAGE_DELETE_BULK"):  # duraklatılmışken de işler: silinen söz ortada kalmasın
        for i in d.get("ids") or [d["id"]]:
            if row := _row(int(i)):
                _gone(ch, row)
        return
    if b["paused"]:
        return
    if t.startswith("MESSAGE_REACTION_"):
        return _reacted(t, ch, d)
    if t == "MESSAGE_CREATE":
        try:
            limit(f"bridge:{b['id']}", 120, 30)
        except core.HTTPException:  # Discord'daki bir baskın SCORD'u boğmasın; fazlası gösterilmez
            return
        _take(b, ch, d, place)
    elif t == "MESSAGE_UPDATE" and "content" in d and (row := _row(int(d["id"]))):
        _change(b, ch, row, d)


def _emoji_key(e: dict, server_id: int) -> str | None:
    if e.get("id"):
        mine = _emoji_in(e.get("name") or "", server_id)
        return f":{mine['name']}:{mine['id']}:" if mine else None
    return e.get("name") if messages._EMOJI.fullmatch(e.get("name") or "") else None


def _reacted(t: str, ch, d: dict):
    """Discord'daki tepkiler ayrı sayılır (bridge_reactions); user 0 botun SCORD adına bıraktığı tepkidir."""
    row = _row(int(d["message_id"]))
    emoji = _emoji_key(d["emoji"], ch["server_id"]) if "emoji" in d else None
    if not row or "emoji" in d and not emoji or not db.one("SELECT 1 FROM messages WHERE id=?", row["message_id"]):
        return
    mid = row["message_id"]
    if t == "MESSAGE_REACTION_ADD":
        if int(d["user_id"]) == G.bot or db.val("SELECT count(DISTINCT emoji) FROM bridge_reactions WHERE message_id=? AND emoji<>?", mid, emoji) >= 20:
            return
        db.run("INSERT OR IGNORE INTO bridge_reactions VALUES(?,?,?)", mid, emoji, int(d["user_id"]))
    elif t == "MESSAGE_REACTION_REMOVE":
        db.run("DELETE FROM bridge_reactions WHERE message_id=? AND emoji=? AND user_id=?", mid, emoji, 0 if int(d["user_id"]) == G.bot else int(d["user_id"]))
    else:  # hepsi ya da bir emojinin hepsi temizlendi
        db.run("DELETE FROM bridge_reactions WHERE message_id=?1 AND (?2 IS NULL OR emoji=?2)", mid, emoji)
    hub.push(hub.channel_users(ch), "reaction", {"message_id": mid, "channel_id": ch["id"], "reactions": views.message(mid)["reactions"]})


# ── SCORD → Discord ───────────────────────────────────────────────────────
def _escape(value: str) -> str:
    return re.sub(r"([*_~`|\\\[\]<>])", r"\\\1", value)


def _plain_out(content: str, b) -> str:
    """SCORD işaretlerini Discord'da okunur hale getirir."""
    g, sid = guilds.get(b["guild_id"]) or {"emojis": {}}, b["server_id"]

    def swap(m):
        sign, id_ = m[1], int(m[2])
        if sign == "@":
            return "@" + _escape(db.val("SELECT coalesce(nullif(m.nick, ''), u.name) FROM users u LEFT JOIN members m ON m.user_id=u.id AND m.server_id=? WHERE u.id=?", sid, id_) or "biri")
        if sign == "@&":
            return "@" + _escape(db.val("SELECT name FROM roles WHERE id=? AND server_id=?", id_, sid) or "rol")
        if sign == "#":
            other = db.val("SELECT dc_id FROM bridges WHERE channel_id=? AND guild_id=?", id_, b["guild_id"])
            # Özel kanalın adı dışarı çıkmaz
            return f"<#{other}>" if other else "#" + (db.val("SELECT name FROM channels WHERE id=? AND server_id=? AND view_roles='[]'", id_, sid) or "kanal")
        e = g["emojis"].get(sign[1:-1])
        return f"<{'a' if e.get('animated') else ''}:{e['name']}:{e['id']}>" if e else sign
    content = re.sub(r"<(@&|@|#|:[a-z0-9_]{2,24}:)(\d{1,16})>", swap, content)
    content = re.sub(r"^<sticker:([a-z0-9_-]+)>$", "*Çıkartma gönderdi*", content)
    return re.sub(r"<tema:([^<>:\n]{1,24}):[0-9a-f]{42}>", r"Tema: \1", content, flags=re.I)


def _out(b, m) -> dict | None:
    """Webhook gövdesi; Discord'a gitmeyecek türlerde None."""
    if m["kind"] not in ("text", "voice", "poll"):
        return None
    meta = json.loads(m["meta"])
    content = _plain_out(m["content"], b)
    if meta.get("effect") == "fisilti" and content:
        content = f"||{content.replace('||', '')}||"
    if m["kind"] == "poll":
        content = f"**Anket:** {content}\n" + "\n".join(f"- {_escape(o)}" for o in meta["options"]) + "\n-# SCORD'da oylanıyor"
    lead = ""
    if m["reply_to"] and (ref := db.one("SELECT * FROM messages WHERE id=?", m["reply_to"])):
        lead = _quote(b, ref)
    elif m["thread_id"] and (ref := db.one("SELECT * FROM messages WHERE id=?", m["thread_id"])) and not _thread_of(b, m):
        lead = _quote(b, ref)
    links = [f"{b['base']}{a['url']}" for a in json.loads(m["attachments"])]
    tail = ("\n" if content and links else "") + "\n".join(links)
    room = 2000 - len(lead) - len(tail)
    if len(content) > room:  # shortcut: Discord sınırı 2000, devamı SCORD'da okunur; bölmek istenirse eşleme tablosu çoktan bire çıkmalı
        content = content[:room - 21] + "… *(devamı SCORD'da)*"
    if not content and not links:
        return None
    who = db.one("SELECT u.name, u.avatar, m.nick FROM users u LEFT JOIN members m ON m.user_id=u.id AND m.server_id=? WHERE u.id=?", b["server_id"], m["author_id"])
    name = " ".join(re.sub(r"[@#:`]", "", (who and (who["nick"] or who["name"])) or "Üye").split())[:60] or "Üye"
    name = re.sub("discord|clyde", lambda x: f"{x[0][0]}.{x[0][1:]}", name, flags=re.I)  # Discord webhook adında bu sözcükleri kabul etmez
    body = {"content": lead + content + tail, "username": f"{name} · SCORD"}
    if meta.get("silent"):
        body["flags"] = 1 << 12  # SUPPRESS_NOTIFICATIONS
    if who and b["base"].startswith("https://") and re.fullmatch(r"/uploads/[\w-]+\.(?:png|jpg|gif|webp)", who["avatar"] or ""):
        body["avatar_url"] = b["base"] + who["avatar"]
    return body


def _quote(b, ref) -> str:
    """Webhook mesajı yanıt olamaz; yanıtlanan mesajın bağlantılı küçük özeti başa konur."""
    meta = json.loads(ref["meta"])
    name = (meta.get("discord") or {}).get("name") or meta.get("legacy_author") or db.val("SELECT name FROM users WHERE id=?", ref["author_id"]) or "Üye"
    said = "fısıltı" if meta.get("effect") == "fisilti" else " ".join(re.sub(r"https?://\S+", "", _plain_out(ref["content"], b)).split())[:80] or "mesaj"
    text_ = re.sub(r"<[^>]*>|[\[\]()]", "", f"{name}: {said}")
    to = db.one("SELECT * FROM bridge_messages WHERE message_id=? AND bridge_id=?", ref["id"], b["id"])
    label = _escape(text_)
    return f"-# ↪ [{label}](<https://discord.com/channels/{b['guild_id']}/{to['place']}/{to['discord_id']}>)\n" if to else f"-# ↪ {label}\n"


def _thread_of(b, m) -> int:
    """SCORD konusunun Discord'daki karşılığı: konuyu açan mesajdan açılmış Discord konusu. Yoksa 0, yanıt ana kanala yazılır."""
    root = m["thread_id"] and db.val("SELECT discord_id FROM bridge_messages WHERE message_id=? AND bridge_id=?", m["thread_id"], b["id"])
    return root if root in (guilds.get(b["guild_id"]) or {"threads": ()})["threads"] else 0


def _seen(ch, message_id: int):
    """messages.py her yazma, düzenleme, silme ve tepkide çağırır."""
    if (bid := _linked.get(ch["id"])) and G.state not in ("kapali", "anahtar"):
        _touched[bid].add(message_id)
        _poke(bid)


messages.watch.append(_seen)


def _poke(bid: int):
    _again.add(bid)
    if bid not in _pumps:
        _pumps[bid] = spawn(_pump(bid))


async def _pump(bid: int):
    """Köprünün tek işçisi: sıra bozulmaz, aynı mesaj iki kez gitmez."""
    fails = 0
    try:
        while bid in _again:
            _again.discard(bid)
            try:
                await _work(bid)
                fails = 0
            except Unsure:  # mesaj gitmiş olabilir: önce Discord'dakine bakılır, sonra kalan gönderilir
                fails += 1
                _stale.setdefault(bid, 100)
                _again.add(bid)
                await asyncio.sleep(min(120, 2 ** fails))
            except Refused as e:
                why = {10003: "Discord'daki kanal bulunamadı.", 30007: "Discord kanalında webhook sınırı dolu. Birini silip tekrar dene."}.get(
                    e.code, "Discord izin vermiyor. Botun bu kanaldaki izinlerini denetle, sonra tekrar dene." if e.status in (401, 403) else f"Discord isteği reddetti ({e.status}).")
                db.update("bridges", bid, error=why)
                tell(db.val("SELECT server_id FROM bridges WHERE id=?", bid))
    finally:
        _pumps.pop(bid, None)


def _next(b):
    """Sıradaki gönderilmemiş mesaj. Yalnızca gerçek hesapların yazdıkları: Discord'dan gelenin hesabı yoktur, geri dönmez."""
    return db.one("SELECT * FROM messages WHERE channel_id=? AND id>? AND author_id IS NOT NULL AND kind<>'system' ORDER BY id LIMIT 1", b["channel_id"], max(b["sent"], core.id_at(now() - LATE_MS)))


async def _work(bid: int):
    def fresh():
        return db.one("SELECT * FROM bridges WHERE id=? AND error=''", bid)
    b = fresh()
    if b and not b["paused"] and bid in _stale:
        await _sync(b, _stale[bid])
        _stale.pop(bid, None)
    while (b := fresh()) and not b["paused"] and (m := _next(b)):
        body = _out(b, m)
        thread = _thread_of(b, m)
        if body:
            try:
                sent = await _hook(b, body, thread)
                db.run("INSERT OR IGNORE INTO bridge_messages(discord_id, bridge_id, message_id, place, ours, edited) SELECT ?,id,?,?,1,? FROM bridges WHERE id=?", int(sent["id"]), m["id"], int(sent["channel_id"]), m["edited_at"] or 0, bid)
                _touched[bid].add(m["id"])  # gönderilirken silinmiş ya da düzenlenmiş olabilir
            except Refused as e:
                if e.code == 10015:  # webhook Discord'da silinmiş: bir kez yenisi açılır
                    hook = await rest("POST", f"/channels/{b['dc_id']}/webhooks", {"name": "SCORD"})
                    db.update("bridges", bid, webhook_id=int(hook["id"]), webhook_token=hook["token"])
                    continue
                if e.status != 400:
                    raise
                log.warning("Discord bir mesajı kabul etmedi (%s), atlandı", e.code)
        db.update("bridges", bid, sent=m["id"])
    if b := fresh():
        await _mend(b)


async def _mend(b):
    """Gönderilmiş mesajlardaki düzenleme, silme ve tepkiler."""
    touched = _touched.pop(b["id"], set())
    try:
        await _mend_all(b, json.dumps(list(touched)))
    except BaseException:
        _touched[b["id"]] |= touched
        raise


async def _mend_all(b, ids: str):
    for r in db.rows("""SELECT x.* FROM bridge_messages x LEFT JOIN messages m ON m.id=x.message_id WHERE x.bridge_id=?1 AND m.id IS NULL
                        AND (?2 OR x.message_id IN (SELECT value FROM json_each(?3)))""", b["id"],
                     bool(db.one("SELECT 1 FROM json_each(?) WHERE value NOT IN (SELECT id FROM messages)", ids)), ids):  # silinen mesajın konusundakiler de gider: hepsine bakılır
        if r["ours"]:
            await _maybe(rest("DELETE", f"/webhooks/{b['webhook_id']}/{b['webhook_token']}/messages/{r['discord_id']}" + (f"?thread_id={r['place']}" if r["place"] != b["dc_id"] else ""), auth=False))
        db.run("DELETE FROM bridge_messages WHERE discord_id=?", r["discord_id"])
    if b["paused"]:
        return
    for m in db.rows("""SELECT m.*, x.discord_id, x.place, x.ours, x.edited FROM bridge_messages x JOIN messages m ON m.id=x.message_id
                        WHERE x.bridge_id=? AND x.message_id IN (SELECT value FROM json_each(?))""", b["id"], ids):
        if m["ours"] and (m["edited_at"] or 0) > m["edited"] and (body := _out(b, m)):
            await _maybe(_hook(b, {"content": body["content"]}, m["place"] if m["place"] != b["dc_id"] else 0, m["discord_id"]))
            db.run("UPDATE bridge_messages SET edited=? WHERE discord_id=?", m["edited_at"], m["discord_id"])
        want = {r[0] for r in db.rows("SELECT DISTINCT emoji FROM reactions WHERE message_id=?", m["id"]) if not r[0].startswith(":")}
        have = {r[0] for r in db.rows("SELECT emoji FROM bridge_reactions WHERE message_id=? AND user_id=0", m["id"])}
        for emoji in want ^ have:  # SCORD'da kaç kişi olursa olsun bot tek tepki bırakır; sunucu emojileri Discord'da yoktur
            path = f"/channels/{m['place']}/messages/{m['discord_id']}/reactions/{quote(emoji)}/@me"
            await _maybe(rest("PUT" if emoji in want else "DELETE", path))
            if emoji in want:
                db.run("INSERT OR IGNORE INTO bridge_reactions SELECT id,?,0 FROM messages WHERE id=?", emoji, m["id"])
            else:
                db.run("DELETE FROM bridge_reactions WHERE message_id=? AND emoji=? AND user_id=0", m["id"], emoji)


async def _maybe(coro):
    """Mesaj Discord'da çoktan silinmişse ya da tek tepki reddedildiyse köprü durmaz."""
    try:
        await coro
    except Refused as e:
        if e.status not in (400, 403, 404):
            raise


async def _sync(b, count: int):
    """Bağlı değilken olanlar: Discord'daki son mesajlara bakar. Yazılanlar kendi zamanına yerleşir, silinen ve düzenlenenler işlenir.
    shortcut: son 100 mesaj, konuların içi hariç; daha uzun kesintide öncesi gelmez."""
    found = await rest("GET", f"/channels/{b['dc_id']}/messages?limit={count}") or []
    b, ch = db.one("SELECT * FROM bridges WHERE id=?", b["id"]), db.one("SELECT * FROM channels WHERE id=?", b["channel_id"])
    if not b or not ch or b["paused"]:
        return
    found.sort(key=lambda d: int(d["id"]))
    new, start = 0, b["cursor"]
    for d in found:
        did, row = int(d["id"]), _row(int(d["id"]))
        if row:
            _change(b, ch, row, d)
        elif int(d.get("webhook_id") or 0) == b["webhook_id"]:  # gönderildi ama yanıtı bize ulaşmadı
            b = db.one("SELECT * FROM bridges WHERE id=?", b["id"])
            m = _next(b)
            if m and (body := _out(b, m)) and body["content"].strip() == d.get("content", "").strip() and did > snow(core.id_time(m["id"]) - 5000):
                db.insert("bridge_messages", discord_id=did, bridge_id=b["id"], message_id=m["id"], place=b["dc_id"], ours=1, edited=m["edited_at"] or 0)
                db.update("bridges", b["id"], sent=m["id"])
        elif did > start:
            new += _take(b, ch, d | {"guild_id": str(b["guild_id"])}, b["dc_id"], live=False)
    if found:
        ids = {int(d["id"]) for d in found}
        for row in db.rows("SELECT * FROM bridge_messages WHERE bridge_id=? AND place=? AND ours=0 AND discord_id BETWEEN ? AND ?", b["id"], b["dc_id"], min(ids), max(ids)):
            if row["discord_id"] not in ids:
                _gone(ch, row)
    # Sunucu kapanırken Discord'a işlenmeden kalan düzenlemeler ve silinenler (0: olmayan mesaj, hepsine baktırır)
    _touched[b["id"]] |= {0, *(r[0] for r in db.rows("SELECT m.id FROM bridge_messages x JOIN messages m ON m.id=x.message_id WHERE x.bridge_id=? AND x.ours=1 AND m.edited_at>x.edited", b["id"]))}
    if start == 0:  # yeni köprü
        db.run("UPDATE bridges SET cursor=max(cursor, 1) WHERE id=?", b["id"])
        messages.system_message(ch, f"Bu kanal Discord'daki #{b['dc_name']} kanalına ({b['guild_name']}) bağlandı. Burada yazdıkların, adın ve profil resminle orada da görünür.", {"event": "bridge"})
        _announce(ch)
    if new:
        hub.push(hub.channel_users(ch), "channel_history", {"channel_id": ch["id"]})


# ── Uçlar ─────────────────────────────────────────────────────────────────
def _view(b) -> dict:
    return {"channel_id": b["channel_id"], "guild_id": str(b["guild_id"]), "guild": b["guild_name"], "channel": b["dc_name"], "paused": bool(b["paused"]), "error": b["error"],
            "by": views.user(b["by_id"]), "discord_by": b["by_name"], "created_at": core.id_time(b["id"])}


def _mine(server_id: int, uid: int):
    need(server_id, uid, MANAGE_SERVER)
    return [b for b in db.rows("SELECT * FROM bridges WHERE server_id=? ORDER BY id", server_id) if (ch := db.one("SELECT * FROM channels WHERE id=?", b["channel_id"])) and core.can_view(ch, uid)]


@api.get("/servers/{server_id}/discord")
async def status(server_id: Id, me: Me):
    links = _mine(server_id, me["id"])
    return {"state": G.state if token() else "kapali", "bot": G.name or None, "needs": list(NEEDED.values()), "links": [_view(b) for b in links],
            "invite": f"https://discord.com/oauth2/authorize?client_id={G.app}&scope=bot+applications.commands&permissions={PERMISSIONS}&integration_type=0" if G.app and token() else None}


class CodeFor(BaseModel):
    channel_id: int


@api.post("/servers/{server_id}/discord/code")
async def make_code(server_id: Id, body: CodeFor, me: Me, request: Request):
    links = _mine(server_id, me["id"])
    limit(f"dclink:{me['id']}", 10, 600)
    if G.state != "bagli":
        fail(409, "Discord botu şu an bağlı değil.")
    ch, _ = core.channel(body.channel_id, me["id"])
    if ch["server_id"] != server_id or ch["kind"] != "text":
        fail(422, "Bu sunucunun bir yazı kanalını seç.")
    if server_id in hub.demo:
        fail(403, "Canlı demo sunucusu bağlanamaz.")
    if ch["id"] in _linked:
        fail(409, "Bu kanal zaten bir Discord kanalına bağlı.")
    if len(links) >= PER_SERVER:
        fail(409, f"Bir sunucuda en fazla {PER_SERVER} köprü olabilir.")
    for k in [k for k, c in codes.items() if c["until"] < now() or c["channel"] == ch["id"]]:
        del codes[k]
    code = "".join(secrets.choice("ABCDEFGHJKLMNPQRSTUVWXYZ23456789") for _ in range(8))
    # Dosya bağlantıları ve profil resimleri bu adresle yazılır; same_origin Origin'i doğruladı
    base = os.environ.get("RENDER_EXTERNAL_URL", "").rstrip("/") or request.headers.get("origin") or str(request.base_url).rstrip("/")
    codes[code] = {"server": server_id, "channel": ch["id"], "uid": me["id"], "base": base, "until": now() + CODE_MS}
    return {"code": code, "expires_at": codes[code]["until"]}


def _bridge(server_id: int, channel_id: int, uid: int):
    limit(f"dcset:{uid}", 20, 60)
    return next((b for b in _mine(server_id, uid) if b["channel_id"] == channel_id), None) or fail(404, "Köprü bulunamadı.")


class Paused(BaseModel):
    paused: bool


@api.patch("/servers/{server_id}/discord/{channel_id}")
async def pause(server_id: Id, channel_id: Id, body: Paused, me: Me):
    """Duraklatılan sürede yazılanlar sonradan da gönderilmez. paused=false hatalı köprüyü yeniden dener."""
    b, ch = _bridge(server_id, channel_id, me["id"]), db.one("SELECT * FROM channels WHERE id=?", channel_id)
    skipped = {"sent": new_id(), "cursor": snow(now())} if b["paused"] and not body.paused else {}
    db.update("bridges", b["id"], paused=int(body.paused), error="", **skipped)
    if bool(b["paused"]) != body.paused:
        audit(server_id, me["id"], "Discord köprüsünü duraklattı" if body.paused else "Discord köprüsünü sürdürdü", f"#{ch['name']}")
    if not body.paused and token():
        _stale[b["id"]] = 100
        _poke(b["id"])
    _announce(ch)
    return _view(db.one("SELECT * FROM bridges WHERE id=?", b["id"]))


@api.delete("/servers/{server_id}/discord/{channel_id}")
async def remove(server_id: Id, channel_id: Id, me: Me):
    b = _bridge(server_id, channel_id, me["id"])
    audit(server_id, me["id"], "Discord köprüsünü kaldırdı", f"{b['guild_name']} #{b['dc_name']}")
    unlink(b, "")
    return {"ok": True}


# ── Kanal listesini alma ──
def _public_channels(server_id: int, guild_id: int) -> list[dict]:
    """Discord'da herkesin görebildiği yazı ve ses kanalları, oradaki sırayla. Özel kanalların adı sızmaz."""
    g = guilds.get(guild_id) or fail(409, "Bu Discord sunucusunun bilgisi henüz gelmedi. Bot bağlı mı?")
    have = {(r["kind"], r["name"].casefold()) for r in db.rows("SELECT kind, name FROM channels WHERE server_id=?", server_id)}
    everyone = int((g["roles"].get(guild_id) or {}).get("permissions") or 0)
    chans, out = g["channels"], []
    for c in chans.values():
        kind = {0: "text", 5: "text", 2: "voice"}.get(c["type"])
        rule = next((o for o in c.get("permission_overwrites", ()) if int(o["id"]) == guild_id), {})
        if kind and (everyone & ~int(rule.get("deny", 0)) | int(rule.get("allow", 0))) & VIEW:
            group = chans.get(int(c.get("parent_id") or 0)) or {}
            name = str(c["name"])[:40]
            out.append(((group.get("position", -1), group.get("name", "")), kind == "voice", c.get("position", 0), int(c["id"]),
                        {"name": name, "kind": kind, "category": str(group.get("name", ""))[:40], "topic": _text_in(str(c.get("topic") or ""), {}, {"guild_id": guild_id, "server_id": server_id})[:300], "exists": (kind, name.casefold()) in have}))
    return [x[-1] for x in sorted(out, key=lambda x: x[:4])]


def _import_from(server_id: int, guild_id: int, uid: int):
    """Yalnızca bu SCORD sunucusuna bağlı, yani yetkilisi onay vermiş Discord sunucusundan."""
    if not any(b["guild_id"] == guild_id for b in _mine(server_id, uid)):
        fail(404, "Önce bu Discord sunucusundan bir kanal bağla.")
    need(server_id, uid, MANAGE_CHANNELS)
    return _public_channels(server_id, guild_id)


@api.get("/servers/{server_id}/discord/structure/{guild_id}")
async def structure(server_id: Id, guild_id: Snow, me: Me):
    return _import_from(server_id, guild_id, me["id"])


@api.post("/servers/{server_id}/discord/structure/{guild_id}")
async def import_structure(server_id: Id, guild_id: Snow, me: Me):
    """Aynı adda ve türde kanal varsa atlar; hiçbir şeyi silmez, değiştirmez."""
    limit(f"dcimport:{me['id']}", 5, 3600)
    todo = [c for c in _import_from(server_id, guild_id, me["id"]) if not c.pop("exists")]
    count, last = db.one("SELECT count(*), coalesce(max(position), 0) FROM channels WHERE server_id=?", server_id)
    if count + len(todo) > 200:
        fail(409, "Bir sunucuda en fazla 200 kanal olabilir.")
    with db.tx():
        for i, c in enumerate(todo, 1):
            db.insert("channels", id=new_id(), server_id=server_id, position=last + i, **c)
        if todo:
            audit(server_id, me["id"], "Discord'dan kanal listesini aldı", f"{guilds[guild_id]['name']}: {len(todo)} kanal")
    servers.refresh(server_id, hub.server_users(server_id))
    return {"created": len(todo)}


# ── Profil resmi ve dosyalar ──
_cache: OrderedDict[str, bytes] = OrderedDict()
_loading = asyncio.Semaphore(4)
_fresh: dict[int, tuple[float, list]] = {}  # Discord mesajı → (an, ekleri): adreslerin süresi dolar


class _Stay(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *_):
        return None


def _fetch(url: str) -> bytes:
    with urllib.request.build_opener(_Stay).open(urllib.request.Request(url, headers={"User-Agent": AGENT}), timeout=10) as r:
        data = r.read(IMAGE_MAX + 1)
    return data if len(data) <= IMAGE_MAX else b""


async def _picture(key: str, url: str) -> Response:
    """Görseli bizim üzerimizden verir. Tür baytlardan anlaşılır: resim olmayan hiçbir şey geçmez."""
    data = _cache.get(key)
    if data is None:
        try:
            async with _loading:
                data = await asyncio.to_thread(_fetch, url)
        except (OSError, ValueError, http.client.HTTPException):
            fail(404, "Görsel alınamadı.")
        _cache[key] = data
        while sum(map(len, _cache.values())) > CACHE_MAX:
            _cache.popitem(last=False)
    _cache.move_to_end(key)
    kind = media.sniff(data[:512])
    if not kind.startswith("image/"):
        fail(404, "Görsel alınamadı.")
    return Response(data, media_type=kind, headers={"Cache-Control": "private, max-age=86400", "Content-Security-Policy": "default-src 'none'; sandbox"})


@api.get("/discord/avatars/{user}/{face}")
async def avatar(user: Snow, face: str, me: Me):
    limit(f"dcface:{me['id']}", 240, 60)
    if not re.fullmatch(r"(?:a_)?[0-9a-f]{32}", face) or not token():
        fail(404, "Görsel bulunamadı.")
    return await _picture(f"a{face}", f"{CDN}/avatars/{user}/{face}.webp?size=96")


@api.get("/discord/files/{discord_id}/{n}")
async def file(discord_id: Snow, n: int, me: Me):
    """Mesajı SCORD'da görebilen açabilir. Resmi biz veririz, öteki dosyada tıklayan Discord'a yönlenir."""
    row = _row(discord_id) or fail(404, "Dosya bulunamadı.")
    messages.find(row["message_id"], me["id"])
    limit(f"dcfile:{me['id']}", 120, 60)
    mine = json.loads(db.val("SELECT attachments FROM messages WHERE id=?", row["message_id"]))
    shown = next((a for a in mine if a["url"].endswith(f"/{discord_id}/{n}")), None) or fail(404, "Dosya bulunamadı.")
    key, image = f"f{discord_id}/{n}", shown["type"].startswith("image/")
    if image and key in _cache:
        return await _picture(key, "")
    at, found = _fresh.get(discord_id, (0, []))
    if time.monotonic() - at > 3600:
        if not token():
            fail(404, "Discord köprüsü kapalı.")
        try:
            d = await asyncio.wait_for(rest("GET", f"/channels/{row['place']}/messages/{discord_id}"), 15)
        except (Refused, Unsure, asyncio.TimeoutError):
            fail(404, "Dosya Discord'dan alınamadı.")
        found = (d.get("attachments") or [a for s in d.get("message_snapshots", ()) for a in s["message"].get("attachments", ())])
        if len(_fresh) > 500:
            _fresh.clear()
        _fresh[discord_id] = time.monotonic(), found
    url = found[n]["url"] if 0 <= n < len(found) else ""
    if not url.startswith(FILES):
        fail(404, "Dosya Discord'da silinmiş.")
    return await _picture(key, url) if image else RedirectResponse(url, 302, {"Cache-Control": "no-store"})
