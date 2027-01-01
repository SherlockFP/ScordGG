"""Arayüz dosyaları: adreste içerik sürümü taşır (/v/<sürüm>/...), tarayıcı değişmeyeni hiç sormaz.
Sürüm dosyalar değişince kendiliğinden değişir; derleme adımı ya da yeniden başlatma gerekmez."""
import gzip
import hashlib
import os
import re
import time
from pathlib import Path

from starlette.staticfiles import StaticFiles

STATIC = Path(__file__).parent.parent / "static"
FOREVER = "public, max-age=31536000, immutable"
_checked = 0.0
_page: tuple[str, str, str] = ("", "", "")  # sürüm, index.html, birleşik css


def _modules() -> list[str]:
    """main.js'ten statik olarak ulaşılan modüller: önceden istenir, içe aktarma zinciri tur tur beklenmez."""
    seen, queue = [], [STATIC / "js" / "main.js"]
    while queue:
        f = queue.pop(0)
        if f not in seen:
            seen.append(f)
            queue += [(f.parent / m).resolve() for m in re.findall(r"""^(?:import|export)\b[^;"'(]*["'](\.\.?/[^"']+\.js)["']""", f.read_text("utf-8"), re.M)]
    return [f.relative_to(STATIC).as_posix() for f in seen]


def page() -> tuple[str, str, str]:
    global _page, _checked
    if time.monotonic() - _checked < 1:
        return _page
    _checked = time.monotonic()
    mark = "".join(f"{p}{s.st_mtime_ns}{s.st_size}" for p in sorted(STATIC.rglob("*")) if (s := p.stat()) and p.is_file())
    build = hashlib.sha256(mark.encode()).hexdigest()[:12]
    if build != _page[0]:
        html = (STATIC / "index.html").read_text("utf-8")
        sheet = re.compile(r'  <link rel="stylesheet" href="/static/(.+?)">\n')
        css = "\n".join((STATIC / f).read_text("utf-8") for f in sheet.findall(html))
        links = f'  <link rel="stylesheet" href="/v/{build}/app.css">\n' + "".join(f'  <link rel="modulepreload" href="/v/{build}/{m}">\n' for m in _modules())
        html = sheet.sub("", html).replace("  <script", links + "  <script", 1).replace('src="/static/js/', f'src="/v/{build}/js/')
        _page = build, html, css
    return _page


_TYPES = {".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8"}
_packed: dict[str, bytes] = {}  # yol → sıkıştırılmış içerik; yalnızca güncel sürüm


class Packed:
    """İlk açılışta istenen yaklaşık 80 dosyayı hazır sıkıştırılmış olarak bellekten verir: her istekte ara katmanlardan geçip
    yeniden sıkıştırmak, zayıf sunucuda (Render ücretsiz plan) açılan her sayfada herkesin işini bekletir. Kalanı `Versioned` sunar."""

    def __init__(self, app, headers: dict):
        self.app, self.headers = app, [(k.lower().encode(), v.encode()) for k, v in headers.items()]

    async def __call__(self, scope, receive, send):
        path = scope.get("path", "")
        kind = _TYPES.get(os.path.splitext(path)[1])
        if not (kind and scope["type"] == "http" and scope["method"] == "GET" and path.startswith("/v/")
                and b"gzip" in dict(scope["headers"]).get(b"accept-encoding", b"")):
            return await self.app(scope, receive, send)
        build, css = page()[0], page()[2]
        name = path.removeprefix(f"/v/{build}/")
        if name == path:  # eski sürüm
            return await self.app(scope, receive, send)
        body = _packed.get(path)
        if not body:
            f = (STATIC / name).resolve()
            if name != "app.css" and not (f.is_relative_to(STATIC.resolve()) and f.is_file()):
                return await self.app(scope, receive, send)
            for old in [k for k in _packed if not k.startswith(f"/v/{build}/")]:
                del _packed[old]
            body = _packed[path] = gzip.compress(css.encode() if name == "app.css" else f.read_bytes(), 9, mtime=0)
        await send({"type": "http.response.start", "status": 200, "headers": [*self.headers, (b"content-type", kind.encode()), (b"content-encoding", b"gzip"),
                    (b"vary", b"Accept-Encoding"), (b"cache-control", FOREVER.encode()), (b"content-length", str(len(body)).encode())]})
        await send({"type": "http.response.body", "body": body})


class Versioned(StaticFiles):
    def get_path(self, scope) -> str:
        return os.sep.join(super().get_path(scope).split(os.sep)[1:])
