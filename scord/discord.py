"""Discord OAuth2. Only the identity mapping survives the session."""
import json
import os
import re
import secrets
from urllib.parse import urlencode, urlsplit

import httpx
from fastapi import APIRouter, Request, Response
from fastapi.responses import RedirectResponse
from pydantic import BaseModel

from . import auth, db, media
from .core import COOKIE, Me, fail, hash_token, limit, new_id, now, session_user, site_admins

api = APIRouter(prefix="/api/auth/discord")
BASE = "https://discord.com/api/v10"
STATE = "scord_discord_state"
CALLBACK = "/api/auth/discord/callback"
STATE_MS = 300_000
AVATAR_MAX = 1 << 20
_used: dict[str, int] = {}  # dönen state → süresinin bittiği an: aynı dönüş adresi ikinci kez işlemez
_pictures: dict[int, tuple[int, str, str]] = {}  # ilk girişte sorulan profil resmi: kişi → (son an, Discord kimliği, resim); yalnızca bellekte


def config():
    client, secret, redirect = (os.getenv("DISCORD_" + k, "").strip()
                                for k in ("CLIENT_ID", "CLIENT_SECRET", "REDIRECT_URI"))
    url = urlsplit(redirect)
    if (client and secret and url.hostname and url.path == CALLBACK and not url.query and not url.fragment
            and (url.scheme == "https" or (url.scheme == "http" and url.hostname in ("localhost", "127.0.0.1")))):
        return dict(client_id=client, client_secret=secret, redirect_uri=redirect)


@api.get("/status")
async def status(response: Response):
    response.headers["Cache-Control"] = "no-store"
    return {"enabled": bool(config())}


def authorize(cfg, out: Response, state: str, bound: str = "") -> str:
    """State çerezini yazar, Discord onay adresini döndürür. bound: bağlama isteğinin yapıldığı oturumun izi."""
    out.headers["Cache-Control"] = "no-store"
    out.set_cookie(STATE, state + (f".{bound}" if bound else ""), max_age=STATE_MS // 1000, path=CALLBACK, httponly=True,
                   secure=cfg["redirect_uri"].startswith("https:"), samesite="lax")
    return "https://discord.com/oauth2/authorize?" + urlencode(dict(client_id=cfg["client_id"], redirect_uri=cfg["redirect_uri"],
                                                                    response_type="code", scope="identify guilds", state=state))


@api.get("/start")
async def start(request: Request):
    cfg = config()
    if not cfg:
        fail(503, "Discord girişi bu sunucuda yapılandırılmamış.")
    auth._limit_ip(request, "dc", 30, 300)
    out = RedirectResponse("/", 303)
    out.headers["location"] = authorize(cfg, out, secrets.token_urlsafe(32))
    return out


class Confirm(BaseModel):
    password: str


async def confirm(body: Confirm, me):
    """Giriş yolu eklemek ya da kaldırmak parola ister: açık unutulan oturum hesabı kalıcı olarak ele geçiremesin."""
    limit(f"pw:{me['id']}", 6, 300)
    if not await auth.check_password(body.password[:200], me["pass"]):
        fail(403, "SCORD parolan yanlış.")


@api.get("/account")
async def account(response: Response, me: Me):
    response.headers["Cache-Control"] = "private, no-store"
    return {"enabled": bool(config()), "linked": bool(db.val("SELECT 1 FROM discord_accounts WHERE user_id=?", me["id"]))}


@api.post("/link")
async def link(body: Confirm, request: Request, response: Response, me: Me):
    cfg = config()
    if not cfg:
        fail(503, "Discord girişi bu sunucuda yapılandırılmamış.")
    if db.val("SELECT 1 FROM discord_accounts WHERE user_id=?", me["id"]):
        fail(409, "Hesabına zaten bir Discord hesabı bağlı.")
    await confirm(body, me)
    state = secrets.token_urlsafe(32)
    return {"url": authorize(cfg, response, state, hash_token(state + request.cookies[COOKIE]))}


@api.post("/unlink")
async def unlink(body: Confirm, me: Me):
    needs = db.val("SELECT needs_password FROM discord_accounts WHERE user_id=?", me["id"])
    if needs is None:
        fail(409, "Hesabına bağlı bir Discord hesabı yok.")
    if needs:
        fail(409, "Önce bir SCORD parolası oluştur, yoksa hesabına bir daha giremezsin.")
    await confirm(body, me)
    with db.tx():
        db.run("DELETE FROM discord_accounts WHERE user_id=? AND needs_password=0", me["id"])
        db.run("DELETE FROM discord_lists WHERE token IN (SELECT token FROM sessions WHERE user_id=?)", me["id"])
    return {"ok": True}


async def identity(cfg, code):
    async with httpx.AsyncClient(timeout=10) as client:
        grant = await client.post(BASE + "/oauth2/token", data=dict(cfg, grant_type="authorization_code", code=code))
        token = grant.raise_for_status().json()["access_token"]
        headers = {"Authorization": "Bearer " + token}
        profile = (await client.get(BASE + "/users/@me", headers=headers)).raise_for_status().json()
        guilds = (await client.get(BASE + "/users/@me/guilds?limit=200", headers=headers)).raise_for_status().json()
        return profile, [{"id": g["id"], "name": g["name"][:100]} for g in guilds
                         if re.fullmatch("[0-9]{1,20}", g["id"])]


@api.get("/callback")
async def callback(request: Request, state: str = "", code: str = ""):
    cfg = config()
    out = RedirectResponse("/?discord=error", 303)
    out.headers["Cache-Control"] = "no-store"
    out.delete_cookie(STATE, path=CALLBACK)
    expected, _, bound = request.cookies.get(STATE, "").partition(".")
    for old in [k for k, until in _used.items() if until < now()]:
        del _used[old]
    if not (cfg and code and re.fullmatch("[A-Za-z0-9_-]{43}", state) and state not in _used
            and secrets.compare_digest(state.encode(), expected.encode())):
        return out
    _used[state] = now() + STATE_MS
    try:
        profile, guilds = await identity(cfg, code)
        did = profile["id"]
        if not re.fullmatch("[0-9]{1,20}", did) or profile.get("bot"):
            return out
        name = (profile.get("global_name") or profile["username"]).strip()[:32]
    except (httpx.HTTPError, ValueError, KeyError, TypeError, AttributeError):
        return out
    if bound:
        out.headers["location"] = "/?discord=" + _link(request.cookies.get(COOKIE, ""), state, bound, did, guilds)
        return out
    target, picture = "/", profile.get("avatar")
    uid = db.val("SELECT user_id FROM discord_accounts WHERE discord_id=?", did)
    if not uid:
        auth.site_bans.check(request)
        password = await auth.hash_password(secrets.token_urlsafe(48))
        with db.tx():
            uid = db.val("SELECT user_id FROM discord_accounts WHERE discord_id=?", did)
            if not uid:
                uid = new_id()
                username = "dc_" + secrets.token_hex(7)
                while username in site_admins() or db.val("SELECT 1 FROM users WHERE username=?", username):
                    username = "dc_" + secrets.token_hex(7)
                db.insert("users", id=uid, username=username, name=name or username,
                          **{"pass": password}, accent="#7666ee")
                db.insert("discord_accounts", user_id=uid, discord_id=did)
                if isinstance(picture, str) and re.fullmatch("(a_)?[0-9a-f]{32}", picture):
                    target = "/?discord=new"
                    for old in [k for k, v in _pictures.items() if v[0] < now()]:
                        del _pictures[old]
                    _pictures[uid] = now() + 600_000, did, picture
    out.headers["location"] = target
    auth._login(request, out, uid, guilds_json=json.dumps(guilds))
    return out


def _link(token: str, state: str, bound: str, did: str, guilds: list) -> str:
    """Discord'u, bağlamayı başlatan oturumun hesabına yazar; var olan hiçbir bağ değişmez. Sonuç giriş sayfasına kod olarak döner."""
    me = session_user(token)
    if not me or not secrets.compare_digest(hash_token(state + token).encode(), bound.encode()):
        return "error"  # arada çıkış yapılmış ya da başka hesaba geçilmiş
    with db.tx():
        owner = db.val("SELECT user_id FROM discord_accounts WHERE discord_id=?", did)
        if owner and owner != me["id"]:
            return "taken"
        if db.val("SELECT 1 FROM discord_accounts WHERE user_id=? AND discord_id<>?", me["id"], did):
            return "have"
        if not owner:
            db.insert("discord_accounts", user_id=me["id"], discord_id=did, needs_password=0)
        db.run("DELETE FROM discord_lists WHERE token=?", hash_token(token))
        db.insert("discord_lists", token=hash_token(token), guilds=json.dumps(guilds))
    return "linked"


@api.post("/avatar")
async def import_avatar(me: Me):
    """İlk girişte kişi isterse Discord resmini kendi yüklemesi olarak alır; adres istemciden gelmez, yönlendirme izlenmez."""
    until, did, picture = _pictures.pop(me["id"], (0, "", ""))
    if until < now():
        fail(410, "Discord resminin süresi doldu. Ayarlar > Profil bölümünden bir resim yükleyebilirsin.")
    data = b""
    try:
        async with httpx.AsyncClient(timeout=10) as client, client.stream("GET", f"https://cdn.discordapp.com/avatars/{did}/{picture}.png?size=256") as r:
            if r.status_code != 200:
                fail(502, "Discord resmi alınamadı.")
            async for chunk in r.aiter_bytes():
                data += chunk
                if len(data) > AVATAR_MAX:
                    fail(413, "Discord resmi çok büyük.")
    except httpx.HTTPError:
        fail(502, "Discord'a ulaşılamadı. Profil bölümünden bir resim yükleyebilirsin.")
    if media.sniff(data[:512]) not in ("image/png", "image/jpeg", "image/webp", "image/gif"):
        fail(422, "Discord'dan gelen dosya bir resim değil.")

    async def once():
        yield data
    return {"url": (await media.save(once(), me["id"], "discord.png"))["url"]}


@api.get("/guilds")
async def guild_list(request: Request, response: Response, me: Me):
    response.headers["Cache-Control"] = "private, no-store"
    raw = db.val("SELECT guilds FROM discord_lists WHERE token=?", hash_token(request.cookies[COOKIE]))
    return {"guilds": json.loads(raw) if raw else None}


@api.post("/password")
async def first_password(body: auth.PasswordChange, request: Request, me: Me):
    uid = me["id"]
    token = hash_token(request.cookies[COOKIE])
    auth._limit_ip(request, "dc-password", 12, 300)
    if not 8 <= len(body.new) <= 200:
        fail(422, "Parola 8–200 karakter olmalı.")
    password = await auth.hash_password(body.new)
    with db.tx():
        if not db.val("""SELECT 1 FROM sessions JOIN discord_lists USING(token)
                       WHERE token=? AND user_id=? AND created_at>=?""", token, uid, now() - 300_000):
            fail(403, "Önce çıkış yapıp Discord ile tekrar giriş yap.")
        if not db.run("UPDATE discord_accounts SET needs_password=0 WHERE user_id=? AND needs_password=1", uid).rowcount:
            fail(409, "Parolan zaten var. Parola değiştirme ekranını kullan.")
        db.update("users", uid, **{"pass": password})
    return {"ok": True}
