import asyncio
import logging
import re
from contextlib import asynccontextmanager
from html import escape
from urllib.parse import quote

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import HTMLResponse, JSONResponse, RedirectResponse, Response
from fastapi.staticfiles import StaticFiles
from starlette.middleware.gzip import GZipMiddleware

from . import (assets, discord, auth, automod, bots, catchup, cloud, community, cosmetics, daily, db, dms, drafts, eklentiler, focus, gallery, games, legacy, looks, media, messages, moderation, music, p2p, party, progress, quests, recap, role_panels, saved, scheduled, server_backup, servers, social, sounds, storage, voice, ws)
from . import albums, ambience, availability, capsules, decide
from . import admin, site_bans  # servers, automod yüklendikten sonra içe aktarılabilir (döngü)
from . import akis, gundem
from . import bridge  # messages.watch'a kendini yazar
from . import cup, curcuna, referee  # curcuna: party.py içine kendini yazar
from .core import COOKIE, same_origin

logging.basicConfig(level=logging.INFO, format="%(asctime)s | %(levelname)s | %(message)s")


@asynccontextmanager
async def lifespan(_):
    tasks = []

    def open_app():
        db.connect()
        bots.start()
        legacy.import_rooms()
        party.recover()
        referee.recover()
        tasks.extend(asyncio.create_task(job()) for job in (community.ticker, scheduled.ticker, capsules.ticker, storage.sweeper, cloud.keeper, referee.ticker, quests.ticker, bots.ticker, bridge.runner))
    starting = asyncio.create_task(cloud.start(open_app))
    if not cloud.enabled():
        await starting
    yield
    for task in (starting, *tasks):
        task.cancel()
    await cloud.stop()


app = FastAPI(title="SCORD", lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)


class BodyLimit:
    """JSON gövdeleri belleğe bütün olarak okunur; sınırsız gövde sunucuyu düşürür. Yüklemeler kendi sınırını diske yazarken uygular."""

    def __init__(self, app, limit=1 << 20):
        self.app, self.limit = app, limit

    async def __call__(self, scope, receive, send):
        size = 0

        async def counted():
            nonlocal size
            m = await receive()
            size += len(m.get("body", b""))
            if size > self.limit:
                raise HTTPException(413, "Gönderilen bilgi çok büyük.")
            return m
        await self.app(scope, receive if scope["type"] != "http" or scope["path"] == "/api/uploads" else counted, send)


app.add_middleware(BodyLimit)
app.add_middleware(GZipMiddleware, minimum_size=1000, compresslevel=4)  # 9, üye listesini 10 kat uzun sıkıştırıp yalnızca beşte bir küçültür

# img-src https: mesajdaki görsel bağlantıları için (tıklayınca ya da tercih açıksa yüklenir); translate: çeviriyi tarayıcı doğrudan ister
CSP = ("default-src 'self'; script-src 'self' https://www.youtube.com https://s.ytimg.com; style-src 'self' 'unsafe-inline'; "
       "img-src 'self' data: blob: https:; media-src 'self' blob:; connect-src 'self' https://translate.googleapis.com; frame-src https://www.youtube.com "
       "https://www.youtube-nocookie.com; object-src 'none'; base-uri 'none'; frame-ancestors 'none'")

SAFE = {"X-Content-Type-Options": "nosniff", "Referrer-Policy": "strict-origin-when-cross-origin", "Content-Security-Policy": CSP}


@app.middleware("http")
async def guard(request: Request, call_next):
    if cloud.problem and request.url.path != "/healthz":
        page = f"""<!doctype html><html lang="tr"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta http-equiv="refresh" content="4">
<title>SCORD</title><body style="background:#0b0d1a;color:#e8e9f5;font:16px/1.5 system-ui;display:grid;place-content:center;min-height:90vh;text-align:center;padding:24px">
<h1>SCORD hazırlanıyor</h1><p>{cloud.problem}</p><p>Sayfa kendiliğinden yenilenir.</p>"""
        return HTMLResponse(page, 503, {"Retry-After": "5", "Cache-Control": "no-store"})
    if request.method not in ("GET", "HEAD") and not same_origin(request.headers):
        return JSONResponse({"detail": "Kaynak uyuşmuyor."}, 403)
    r = await call_next(request)
    if request.method not in ("GET", "HEAD") and r.status_code < 400:
        quests.after(request)
    for k, v in SAFE.items():
        r.headers.setdefault(k, v)
    path = request.url.path
    # eski sürümü isteyen açık sekme güncel dosyayı alır ama saklamaz
    if (path.startswith("/static/fonts/") or path.startswith("/v/") and path.split("/")[2] == assets.page()[0]) and r.status_code < 400:
        r.headers["Cache-Control"] = assets.FOREVER
    elif path == "/static/logo.svg" or path.startswith("/static/hazir/") or path.startswith("/static/") and path.endswith((".webp", ".png", ".jpg")):
        r.headers["Cache-Control"] = "public, max-age=86400"
    elif "Cache-Control" not in r.headers and not path.startswith(("/uploads/", "/bots/")):
        r.headers["Cache-Control"] = "no-cache"  # ETag ile doğrulanır, sürüm numarası gerekmez
    return r


app.add_middleware(assets.Packed, headers=SAFE)  # en dışta


@app.exception_handler(RequestValidationError)
async def invalid(_, exc):
    return JSONResponse({"detail": "Gönderilen bilgi eksik ya da hatalı."}, 422)


@app.exception_handler(OverflowError)
async def too_large(_, exc):  # SQLite'ın 64 bitine sığmayan kimlik
    return JSONResponse({"detail": "Bulunamadı."}, 404)


@app.exception_handler(UnicodeEncodeError)
async def not_text(_, exc):  # tek kalmış UTF-16 yarısı (\ud800) ne kaydedilebilir ne gönderilebilir
    return JSONResponse({"detail": "Metinde geçersiz bir karakter var."}, 422)


for module in (auth, discord, servers, messages, moderation, admin, site_bans, server_backup, dms, social, community, automod, progress, role_panels, games, party, daily, media, music, voice, ws, saved, scheduled, gallery, storage, looks, catchup, drafts, focus, sounds, albums, availability, capsules, decide, cosmetics, quests, recap, cup, bots, bridge):
    app.include_router(module.api)
app.include_router(eklentiler.api)
app.include_router(akis.api)
app.include_router(gundem.api)


@app.get("/v/{build}/app.css")
async def stylesheet(build: str):
    return Response(assets.page()[2], media_type="text/css")


app.mount("/v", assets.Versioned(directory=assets.STATIC), name="versioned")
app.mount("/static", StaticFiles(directory=assets.STATIC), name="static")


@app.api_route("/healthz", methods=["GET", "HEAD"])
async def health():
    return {"ok": True, "storage": cloud.problem or ("disk" if not cloud.enabled() else f"{cloud.name()}, kaydedilemiyor" if cloud.failing else cloud.name())}


@app.get("/i/{code}")
async def invite_link(code: str):
    return RedirectResponse(f"/#/davet/{quote(code)}")


@app.get("/u/{username}")
async def friend_link(username: str):
    return RedirectResponse(f"/#/ekle/{quote(username)}")


@app.api_route("/", methods=["GET", "HEAD"])
async def index(request: Request):
    host = request.headers.get("host", "")
    site = f"{request.headers.get('x-forwarded-proto', request.url.scheme).split(',')[0]}://{host}" if re.fullmatch(r"[\w.\-\[\]:]{1,255}", host) else ""
    html = assets.page()[1].replace("__SITE__", escape(site))  # paylaşım kartı tam adres ister
    if COOKIE not in request.cookies:  # giriş ekranı gelecek: tablo, betikler çalışırken inmeye başlar
        html = html.replace("</head>", """  <link rel="preload" as="image" href="/static/gece.webp" media="(min-width: 601px)">
  <link rel="preload" as="image" href="/static/gece-dik.webp" media="(max-width: 600px)">
</head>""", 1)
    return HTMLResponse(html)
