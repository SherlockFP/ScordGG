"""Dışarıdan gelen içerik: Gündem sekmesi ve bağlantı önizlemesi.

Kaynaklar resmî, anahtarsız ve alıntıya izin verdiği kaynağın kendi sayfasında yazan adreslerdir (docs/API.md "Gündem"). Yeni kaynak
eklemeden önce kullanım koşuluna bakın: TRT Haber, NTV, Hürriyet ve Euronews başlık alıntısını da yasakladığı için yoktur.
Yalnızca başlık, yazar, zaman ve bağlantı tutulur; haber metni ve görsel alınmaz. Kaynaklara kullanıcıya dair hiçbir şey gitmez.
"""
import asyncio
import hashlib
import http.client
import ipaddress
import json
import logging
import os
import re
import socket
import ssl
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from html.parser import HTMLParser
from urllib.parse import quote, urljoin, urlsplit
from urllib.request import Request, urlopen
from xml.etree import ElementTree

from fastapi import APIRouter

from . import akis, social
from .core import Me, fail, limit
from .servers import _fold

api = APIRouter(prefix="/api")
log = logging.getLogger("scord")
AGENT = {"User-Agent": "scord/1.0", "Accept": "*/*"}
EVERY, STALE = 15 * 60, 2 * 3600  # kaynak en sık 15 dakikada bir sorulur; iki saat ulaşılamayanın eski listesi de kalkar
ADULT = re.compile(r"(?<!\w)(porn|seks|sex|erotik|nsfw|escort|18\+|çıplak|onlyfans)", re.I)
SPACE = re.compile(r"\s+")


def _get(url: str, most=3 << 20) -> bytes:
    with urlopen(Request(url, headers=AGENT), timeout=8) as r:
        return r.read(most)


def _item(source: str, category: str, title: str, url: str, author: str, at: int, **more) -> dict:
    return {"id": hashlib.sha256(url.encode()).hexdigest()[:16], "source": source, "category": category, "title": SPACE.sub(" ", title).strip()[:320],
            "url": url, "author": author[:80], "at": at} | more


# ── Kaynaklar ─────────────────────────────────────────────────────────────
FEED = "https://public.api.bsky.app/xrpc/app.bsky.feed.getFeed?limit=50&feed=at://"
TURKISH = ("did:plc:eyghr4sq6tc6m4n5zgqg3zrv/app.bsky.feed.generator/aaafxewf6lqtw",   # Turkish Cluster: son 24 saatin sevilenleri
           "did:plc:zehdmdx4xrfdlprkvgd5jxh2/app.bsky.feed.generator/aaacww5ne5jtm")   # Türkçe Beğenilenler: son 3 saat


def _bluesky() -> list[dict]:
    """Etiketli (yetişkin, şiddet, uyarı) gönderi ve hesap hiç alınmaz; "oturumsuz gösterme" diyen hesaba da uyulur, o da bir etikettir."""
    out, problem = {}, None
    for feed in TURKISH:
        try:
            posts = json.loads(_get(FEED + feed))["feed"]
        except OSError as e:
            problem = e
            continue
        for p in (x["post"] for x in posts if not x.get("reason")):
            r, a = p["record"], p["author"]
            if p.get("labels") or a.get("labels") or r.get("labels") or r.get("reply") or "tr" not in (r.get("langs") or []) or p.get("likeCount", 0) < 10:
                continue
            if r["text"].startswith("@") or len(re.findall(r"[^\W\d_]", r["text"])) < 15:  # birine yazılan ya da yalnızca emoji
                continue
            if not re.fullmatch(r"[a-z0-9.-]{3,253}", a["handle"]):
                continue
            view = p.get("embed") or {}
            media = len(view.get("images", [])) or int("video" in view.get("$type", ""))
            i = _item("bluesky", "sosyal", r["text"], f"https://bsky.app/profile/{a['handle']}/post/{quote(p['uri'].split('/')[-1])}", a.get("displayName") or a["handle"],
                      _iso(r["createdAt"]), handle=a["handle"], likes=p.get("likeCount", 0), media=media)
            out[i["id"]] = i
    if problem and not out:
        raise problem
    return list(out.values())


def _iso(value: str) -> int:
    d = datetime.fromisoformat(value)
    return int((d if d.tzinfo else d.replace(tzinfo=timezone.utc)).timestamp() * 1000)


GAMES = {"oyun", "playstation", "xbox", "nintendo", "steam", "espor", "e-spor", "epic games"}


def _rss(source: str, url: str, host: str, category: str, by: str):
    def load():
        data = _get(url)
        if b"<!DOCTYPE" in data[:2000] or b"<!ENTITY" in data:  # varlık açılımıyla bellek şişirilmesin
            raise ValueError("beklenmeyen XML")
        out = []
        for i in ElementTree.fromstring(data).iter("item"):
            link, title = (i.findtext("link") or "").strip(), (i.findtext("title") or "").strip()
            u = urlsplit(link)
            if u.scheme != "https" or u.hostname not in (host, f"www.{host}") or not title:
                continue
            kinds = {_fold(c.text or "") for c in i.findall("category")}
            out.append(_item(source, "oyun" if category == "teknoloji" and kinds & GAMES else category, title, link,
                             (i.findtext("{http://purl.org/dc/elements/1.1/}creator") or by).strip(),
                             int(parsedate_to_datetime(i.findtext("pubDate")).timestamp() * 1000)))
        return out[:40]
    return load


def _wikipedia() -> list[dict]:
    day = datetime.now(timezone.utc) - timedelta(hours=6)  # dünün sayımı sabaha karşı hazır olur
    read = json.loads(_get(f"https://api.wikimedia.org/feed/v1/wikipedia/tr/featured/{day:%Y/%m/%d}")).get("mostread") or {}
    at = _iso(read["date"].rstrip("Z") + "T12:00:00+00:00") if read else 0
    return [_item("vikipedi", "merak", a["normalizedtitle"] + (f": {a['description']}" if a.get("description") else ""), a["content_urls"]["desktop"]["page"],
                  "Vikipedi yazarları", at, views=a["views"])
            for a in read.get("articles", []) if a["namespace"]["id"] == 0 and a["content_urls"]["desktop"]["page"].startswith("https://tr.wikipedia.org/")][:15]


SOURCES = {
    "bluesky": ("Bluesky", "https://bsky.app", _bluesky),
    "shiftdelete": ("ShiftDelete.Net", "https://shiftdelete.net", _rss("shiftdelete", "https://shiftdelete.net/feed", "shiftdelete.net", "teknoloji", "ShiftDelete.Net")),
    "evrimagaci": ("Evrim Ağacı", "https://evrimagaci.org", _rss("evrimagaci", "https://evrimagaci.org/rss.xml", "evrimagaci.org", "bilim", "Evrim Ağacı")),
    "vikipedi": ("Vikipedi", "https://tr.wikipedia.org", _wikipedia),
}
_cache: dict[str, tuple[float, list]] = {}   # kaynak → (son başarılı an, öğeler)
_asked: dict[str, float] = {}                # kaynak → son deneme; hata da sayılır, düşen kaynak dövülmez
_known: dict[str, dict] = {}                 # öğe kimliği → öğe: üstüne yazılan gönderi bağlantısını buradan alır
_task: asyncio.Task | None = None


def _load(name: str):
    try:
        return [i for i in SOURCES[name][2]() if i["title"] and not ADULT.search(i["title"])]
    except Exception as e:  # dışarıdan gelen veri her biçimde bozuk olabilir; kaynak sessizce listeden düşer
        log.info("Gündem kaynağı alınamadı: %s (%s)", name, type(e).__name__)
        return None


async def _refresh(names):
    for name in names:
        _asked[name] = time.monotonic()
    for name, items in zip(names, await asyncio.gather(*(asyncio.to_thread(_load, n) for n in names))):
        if items is not None:
            _cache[name] = (time.monotonic(), items)
            for i in items:
                _known.pop(i["id"], None)
                _known[i["id"]] = i
    while len(_known) > 2000:
        del _known[next(iter(_known))]


def known(id_: str) -> dict:
    """Gönderiye iliştirilecek dış bağlantı. Başlık ve kaynak istemciden alınmaz: kimse uydurma haber kartı yapamaz."""
    i = _known.get(id_) or fail(404, "Bu içerik gündemden düştü. Bağlantısını gönderine yapıştırabilirsin.")
    return {k: i[k] for k in ("url", "title", "author", "at", "source")} | {"source_name": SOURCES[i["source"]][0]}


@api.get("/gundem")
async def gundem(me: Me):
    """→ {items, sources}. Bayatsa arkadan yenilenir; yalnızca ilk açılışta beklenir. SCORD_GUNDEM=0 tamamen kapatır."""
    global _task
    limit(f"gundem:{me['id']}", 30, 60)
    if os.environ.get("SCORD_GUNDEM") == "0":
        return {"items": [], "sources": []}
    t = time.monotonic()
    due = [n for n in SOURCES if n not in _asked or t - _asked[n] > EVERY]
    if due and (not _task or _task.done()):
        _task = asyncio.create_task(_refresh(due))
    if _task and not _cache:
        await asyncio.wait([_task], timeout=10)
    live = [n for n in SOURCES if n in _cache and t - _cache[n][0] < STALE]
    quiet = akis._quiet_words(me["id"])
    items = [i for n in live for i in _cache[n][1] if not quiet or not quiet.search(_fold(i["title"]))]
    return {"items": sorted(items, key=lambda i: -i["at"]), "sources": [{"id": n, "name": SOURCES[n][0], "url": SOURCES[n][1], "live": n in live} for n in SOURCES]}


# ── Bağlantı önizlemesi ───────────────────────────────────────────────────
class _Pinned(http.client.HTTPSConnection):
    """Adı bir kez çözer, yalnızca genel internet adresine ve çözülen o adrese bağlanır: iç ağa ulaşılamaz."""
    late, wire = False, None  # wire: yanıt başlayınca http.client kendi sock alanını boşaltabilir

    def connect(self):
        ip = socket.getaddrinfo(self.host, 443, socket.AF_INET, socket.SOCK_STREAM)[0][4][0]
        if not ipaddress.ip_address(ip).is_global or ipaddress.ip_address(ip).is_multicast:
            raise OSError("iç adres")
        self.sock = self.wire = ssl.create_default_context().wrap_socket(socket.create_connection((ip, 443), self.timeout), server_hostname=self.host, do_handshake_on_connect=False)
        if self.late:  # ad çözme süreyi bitirmiş
            raise OSError("süre doldu")
        self.sock.do_handshake()

    def cut(self):
        """Süre doldu. Zaman aşımı her okumada baştan başlar, damla damla yazan site işi sonsuza uzatmasın."""
        self.late = True
        if self.wire:
            try:
                self.wire.shutdown(socket.SHUT_RDWR)
            except OSError:
                pass


class _Head(HTMLParser):
    def __init__(self):
        super().__init__()
        self.meta, self.title, self._in = {}, "", False

    def handle_starttag(self, tag, attrs):
        d = dict(attrs)
        if tag == "meta" and d.get("content"):
            self.meta.setdefault((d.get("property") or d.get("name") or "").lower(), d["content"])
        self._in = tag == "title" and not self.title

    def handle_endtag(self, tag):
        self._in = False

    def handle_data(self, data):
        if self._in:
            self.title += data


def read_head(data: bytes, kind: str) -> dict | None:
    charset = re.search(rb"charset=[\"']?([\w-]+)", kind.encode() + b" " + data[:2000], re.I)
    try:
        page = data.decode(charset[1].decode() if charset else "utf-8", "replace")
    except LookupError:
        page = data.decode("utf-8", "replace")
    head = _Head()
    head.feed(page)
    pick = lambda n, *keys: SPACE.sub(" ", next((head.meta[k] for k in keys if k in head.meta), "")).strip()[:n]  # noqa: E731
    title = pick(160, "og:title", "twitter:title") or SPACE.sub(" ", head.title).strip()[:160]
    return {"title": title, "text": pick(200, "og:description", "description"), "site": pick(60, "og:site_name")} if title else None


def _preview(url: str) -> dict | None:
    for _ in range(4):
        u = urlsplit(url)
        if u.scheme != "https" or not u.hostname or u.port not in (None, 443) or u.username:
            return None
        con = _Pinned(u.hostname, timeout=5)
        clock = threading.Timer(8, con.cut)
        clock.start()
        try:
            con.request("GET", quote((u.path or "/") + (f"?{u.query}" if u.query else ""), safe="/?&=%:;,+@!$'()*~[]-._"), headers=AGENT)
            r = con.getresponse()
            if r.status in (301, 302, 303, 307, 308) and r.getheader("Location"):
                url = urljoin(url, r.getheader("Location"))
                continue
            kind = r.getheader("Content-Type", "")
            if r.status != 200 or "html" not in kind:
                return None
            got = read_head(r.read(300_000), kind)
            return got and got | {"site": got["site"] or u.hostname.removeprefix("www.")}
        finally:
            clock.cancel()
            con.close()
    return None


_slow = ThreadPoolExecutor(3, "onizleme")  # yabancı siteler ortak iş parçacıklarını (yedek, köprü) tüketemesin
_previews: dict[str, asyncio.Future] = {}  # shortcut: süreç belleği, yeniden başlayınca baştan sorulur


@api.get("/posts/{pid}/preview")
async def preview(pid: social.Id, me: Me):
    """Görebildiği gönderideki ilk bağlantının başlığı ve özeti; adres istemciden alınmaz. Yoksa null."""
    limit(f"preview:{me['id']}", 60, 60)
    m = re.search(r"https://[^\s<>()\[\]\"]+", social._post(pid, me["id"])["content"])
    if not m:
        return None
    url = m[0].rstrip(".,:;!?'")
    if url not in _previews:
        limit("preview:hepsi", 60, 60)
        _previews[url] = asyncio.get_running_loop().run_in_executor(_slow, _preview, url)
        if len(_previews) > 1000:
            del _previews[next(iter(_previews))]
    try:
        got = await asyncio.shield(_previews[url])
    except Exception:  # kapalı site, bozuk sertifika, bozuk sayfa: önizlemesiz bağlantı olarak kalır
        return None
    return got and got | {"url": url}
