"""Discord OAuth2. Only the identity mapping survives the session."""
import json
import os
import re
import secrets
from urllib.parse import urlencode, urlsplit

import httpx
from fastapi import APIRouter, Request, Response
from fastapi.responses import RedirectResponse

from . import auth, db
from .core import COOKIE, Me, fail, hash_token, new_id, now, site_admins

api = APIRouter(prefix="/api/auth/discord")
BASE = "https://discord.com/api/v10"
STATE = "scord_discord_state"
CALLBACK = "/api/auth/discord/callback"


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


@api.get("/start")
async def start(request: Request):
    cfg = config()
    if not cfg:
        fail(503, "Discord girişi bu sunucuda yapılandırılmamış.")
    auth._limit_ip(request, "dc", 30, 300)
    state = secrets.token_urlsafe(32)
    params = dict(client_id=cfg["client_id"], redirect_uri=cfg["redirect_uri"],
                  response_type="code", scope="identify guilds", state=state)
    out = RedirectResponse("https://discord.com/oauth2/authorize?" + urlencode(params), 303)
    out.headers["Cache-Control"] = "no-store"
    out.set_cookie(STATE, state, max_age=300, path=CALLBACK, httponly=True,
                   secure=cfg["redirect_uri"].startswith("https:"), samesite="lax")
    return out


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
    if not (cfg and code and re.fullmatch("[A-Za-z0-9_-]{43}", state)
            and secrets.compare_digest(state.encode(), request.cookies.get(STATE, "").encode())):
        return out
    try:
        profile, guilds = await identity(cfg, code)
        did = profile["id"]
        if not re.fullmatch("[0-9]{1,20}", did) or profile.get("bot"):
            return out
        name = (profile.get("global_name") or profile["username"]).strip()[:32]
    except (httpx.HTTPError, ValueError, KeyError, TypeError, AttributeError):
        return out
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
    out.headers["location"] = "/"
    auth._login(request, out, uid, guilds_json=json.dumps(guilds))
    return out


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
