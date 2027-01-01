"""Arayüz dosyaları: adreste içerik sürümü taşır (/v/<sürüm>/...), tarayıcı değişmeyeni hiç sormaz.
Sürüm dosyalar değişince kendiliğinden değişir; derleme adımı ya da yeniden başlatma gerekmez."""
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


class Versioned(StaticFiles):
    def get_path(self, scope) -> str:
        return os.sep.join(super().get_path(scope).split(os.sep)[1:])
