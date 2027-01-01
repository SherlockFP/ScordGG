"""Kalıcı diski olmayan barındırma (Render ücretsiz plan) için yedek: Postgres (SCORD_DATABASE_URL, bkz. pgstore) ya da gizli GitHub deposu.

SQLite hızlı yerel kopyadır. Değişiklikler dakikada bir kadar bütün görüntü olarak yüklenir, açılışta en yenisi geri alınır.
Görüntüler "scord" sürümünün (release) ekleridir: eskisi silinince yer kaplamaz, her biri ayrı adla yazıldığı için yarım kalan
yükleme sağlam olanı ezemez. Yüklenen fotoğraf ve dosyalar depoya dosya/ altında yazılır.

Yayında yeni sürüm açılırken eskisi hâlâ çalışır. İkisi birden yazarsa biri kaybolur; bu yüzden devir teslim yapılır: yeni sunucu
"kilit-..." eki bırakır, eskisi bunu görünce son kaydını yapıp kendi kilidini siler ve hizmeti durdurur, yenisi ondan sonra açılır.
shortcut: arkadaş grubu ölçeği; depo birkaç GB'a yaklaşırsa kalıcı diske ya da nesne deposuna geçin.
"""
import asyncio
import base64
import gzip
import json
import logging
import os
import signal
import sqlite3
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path

from . import db, pgstore

log = logging.getLogger("scord")
POLL = 10       # devir isteği bu aralıkla yoklanır (sn)
EVERY = 45      # iki kayıt arası en az bekleme; GitHub saatte 500 yazmaya izin verir
HANDOVER = 40   # yanıt vermeyen eski sunucu bu kadar beklenir
KEEP = 6        # saklanan görüntü sayısı
me = ""         # bu sürecin kilit adı
problem: str | None = "Açılıyor"  # doluysa uygulama kapalıdır (bkz. app.guard); metin ziyaretçiye gösterilir
failing = False  # son kayıt denemesi başarısız (bkz. /healthz)
QUIET = 3600    # yalnızca botlar konuştuysa bu kadar sıklıkta kaydedilir
_saved = -1     # son kayıttaki önemli değişiklik sayısı (bot sohbeti sayılmaz)
_total = -1     # son kayıttaki bütün değişiklikler
_saved_at = 0.0
_release: dict = {}
_writing = threading.Lock()  # her dosya bir commit: aynı anda iki commit dalda çakışır


class Setup(Exception):
    """Ziyaretçiye gösterilecek kurulum hatası."""


def _env(name: str) -> str:
    return os.environ.get(name, "").strip()


def enabled() -> bool:
    return bool(pgstore.url() or _env("SCORD_BACKUP_REPO") and _env("SCORD_BACKUP_TOKEN"))


def name() -> str:
    return "postgres" if pgstore.url() else "github"


# ── GitHub (engelleyen çağrılar; asyncio.to_thread ile) ───────────────────
def _call(method: str, path: str, body=None, accept="application/vnd.github+json", timeout=30) -> bytes:
    """path: depoya göre yol ya da tam adres. body: JSON'a çevrilir; bytes ise olduğu gibi gider."""
    url = path if "://" in path else f"{_env('SCORD_BACKUP_API') or 'https://api.github.com'}/repos/{_env('SCORD_BACKUP_REPO')}{path}"
    raw = isinstance(body, bytes)
    req = urllib.request.Request(url, data=body if raw or body is None else json.dumps(body).encode(), method=method, headers={
        "Accept": accept, "User-Agent": "scord", "X-GitHub-Api-Version": "2022-11-28", "Content-Type": "application/octet-stream" if raw else "application/json"})
    req.add_unredirected_header("Authorization", f"Bearer {_env('SCORD_BACKUP_TOKEN')}")  # indirme başka sunucuya yönlenir, anahtar oraya gitmesin
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()


def _open():
    global _release
    if pgstore.url():
        return pgstore.open_()
    if not json.loads(_call("GET", ""))["private"]:
        raise Setup("Yedek deposu herkese açık. Mesajlar görünmesin diye GitHub'da depoyu gizli (private) yapın.")
    try:
        _release = json.loads(_call("GET", "/releases/tags/scord"))
    except urllib.error.HTTPError as e:
        if e.code != 404:
            raise
        try:
            _call("GET", "/contents/README.md")
        except urllib.error.HTTPError as e2:  # boş depoda sürüm açılamaz
            if e2.code != 404:
                raise
            put_file("README.md", "SCORD yedeği. Uygulama yönetir; dosyaları elle değiştirmeyin.\n".encode())
        _release = json.loads(_call("POST", "/releases", {"tag_name": "scord", "name": "SCORD yedeği"}))


def assets(kind: str) -> list[tuple[str, int]]:
    """Sürümün (ad, kimlik) ekleri, eskiden yeniye (adlar zamanla başlar)."""
    if pgstore.url():
        return [(n, n) for n in pgstore.names(kind)]
    found = json.loads(_call("GET", f"/releases/{_release['id']}/assets?per_page=100"))
    return sorted((a["name"], a["id"]) for a in found if a["name"].startswith(kind) and a["state"] == "uploaded")


def _add(name: str, data: bytes):
    if pgstore.url():
        return pgstore.put(name, data)
    _call("POST", f"{_release['upload_url'].partition('{')[0]}?name={name}", data, timeout=120)


def _drop(found: list[tuple[str, int]]):
    if pgstore.url():
        return pgstore.drop([n for n, _ in found]) if found else None
    for _, id_ in found:
        try:
            _call("DELETE", f"/releases/assets/{id_}")
        except urllib.error.HTTPError as e:
            if e.code != 404:  # başkası silmiş olabilir
                raise


def _path(id_: str) -> str:
    return id_ if id_ == "README.md" else f"dosya/{id_[:2]}/{id_}"


def _commit(method: str, id_: str, **body):
    with _writing:
        for wait in (1, 2, 4, 0):
            try:
                return _call(method, f"/contents/{_path(id_)}", {"message": id_, **body}, timeout=120)
            except urllib.error.HTTPError as e:
                if not wait or e.code not in (409, 500, 502, 503):
                    raise
                time.sleep(wait)


def put_file(id_: str, data: bytes):
    if pgstore.url():
        return pgstore.put(_path(id_), data)
    _commit("PUT", id_, content=base64.b64encode(data).decode())


# ── Görüntü ───────────────────────────────────────────────────────────────
def _snapshot() -> bytes:
    tmp = db.DB_FILE.with_suffix(".yedek")
    tmp.unlink(missing_ok=True)
    con = sqlite3.connect(db.DB_FILE)
    try:
        con.execute("VACUUM INTO ?", (str(tmp),))  # tek anın tutarlı kopyası; yazmalar beklemez
    finally:
        con.close()
    try:
        return gzip.compress(tmp.read_bytes(), 6)
    finally:
        tmp.unlink(missing_ok=True)


def _upload():
    _add(f"db-{time.time_ns()}.gz", _snapshot())
    _drop(assets("db-")[:-KEEP])


def _marks() -> tuple[int, int]:
    return db.con.total_changes - db.quiet_changes, db.con.total_changes


async def save(last=False):
    """Son kayıttan beri değişiklik varsa yükler. Bot sohbeti tek başına saatte bir ve kapanırken (last) kaydedilir."""
    global _saved, _total, _saved_at
    mark, total = _marks()
    if mark != _saved or total != _total and (last or time.monotonic() - _saved_at >= QUIET):
        if not me or me in dict(await asyncio.to_thread(assets, "kilit-")):  # kilidimiz silindiyse yeni sunucu devralmış: eski hâli üstüne yazılmaz
            await asyncio.to_thread(_upload)
        _saved, _total, _saved_at = mark, total, time.monotonic()


def _restore():
    db.DB_FILE.parent.mkdir(parents=True, exist_ok=True)
    shots = assets("db-")
    for name, id_ in reversed(shots):
        tmp = db.DB_FILE.with_suffix(".gelen")
        try:
            data = pgstore.get(name) if pgstore.url() else _call("GET", f"/releases/assets/{id_}", accept="application/octet-stream", timeout=120)
            tmp.write_bytes(gzip.decompress(data))
            con = sqlite3.connect(tmp)
            try:
                if con.execute("PRAGMA quick_check").fetchone()[0] != "ok":
                    raise sqlite3.DatabaseError("bozuk")
            finally:
                con.close()
        except (sqlite3.DatabaseError, gzip.BadGzipFile, EOFError, ValueError) as e:
            log.error("Yedek bozuk, bir önceki denenecek: %s (%s)", name, e)
            continue
        for end in ("-wal", "-shm"):
            Path(f"{db.DB_FILE}{end}").unlink(missing_ok=True)
        os.replace(tmp, db.DB_FILE)
        log.info("Veritabanı yedekten geri alındı: %s", name)
        return
    if shots:
        raise RuntimeError("Yedeklerin hiçbiri açılamadı.")  # boş başlayıp üstüne yazmayalım


def _claim():
    global me
    _open()
    if not me:
        name = f"kilit-{time.time_ns()}-{os.getpid()}"
        _add(name, b"1")
        me = name
    end = time.monotonic() + HANDOVER
    while (others := [a for a in assets("kilit-") if a[0] < me]) and time.monotonic() < end:
        time.sleep(1)
    _drop(others)  # çökmüş sunucudan kalan


def _why(e: Exception) -> str:
    if isinstance(e, Setup):
        return str(e)
    if pgstore.url() and isinstance(e, OSError):
        return "Veritabanına bağlanılamıyor. SCORD_DATABASE_URL değerini kontrol edin."
    if isinstance(e, urllib.error.HTTPError):
        return {401: "GitHub anahtarı geçersiz ya da süresi dolmuş. SCORD_BACKUP_TOKEN değerini yenileyin.",
                403: "GitHub anahtarının yazma izni yok ya da istek sınırı doldu. Anahtara Contents: Read and write izni verin.",
                404: "Yedek deposu bulunamadı. SCORD_BACKUP_REPO değerini ve anahtarın bu depoya erişimini kontrol edin."}.get(e.code, f"GitHub yanıtı: {e.code}.")
    if isinstance(e, (OSError, ValueError)):
        return "GitHub'a ulaşılamıyor."
    return "Yedek geri alınamadı."


async def start(open_app):
    """Veriyi geri alıp uygulamayı açar. Olmazsa boş veritabanıyla devam ETMEZ: sebebi gösterir, arka planda yeniden dener."""
    global problem, _saved, _total, _saved_at
    while True:
        try:
            if enabled():
                await asyncio.to_thread(_claim)
                await asyncio.to_thread(_restore)
            open_app()
            (_saved, _total), _saved_at = _marks() if enabled() and await asyncio.to_thread(assets, "db-") else (-1, -1), time.monotonic()
            problem = None
            return
        except Exception as e:
            if not enabled():
                raise
            problem = _why(e)
            log.exception("Açılamadı, 15 sn sonra yeniden denenecek")
            await asyncio.sleep(15)


async def keeper():
    """Kaydeder ve yeni bir sunucu devralmak isterse çekilir."""
    global problem, failing
    from . import hub
    at = -EVERY
    while enabled():
        await asyncio.sleep(POLL)
        if pgstore.url() and not hub.conns and _marks()[0] == _saved:
            continue  # kimse yokken sorulmaz: ücretsiz veritabanı uyusun, aylık süresi bitmesin
        try:
            newer = any(n > me for n, _ in await asyncio.to_thread(assets, "kilit-"))
            if time.monotonic() - at >= EVERY:
                at = time.monotonic()
                await save()
                failing = False
            if newer:
                problem = "Yeni sürüme geçiliyor"
                await stop()
                await asyncio.sleep(180)
                os.kill(os.getpid(), signal.SIGTERM)  # yenisi açılamadıysa barındırma bizi baştan başlatsın
                return
        except Exception as e:
            failing = True
            log.warning("Yedek kaydedilemedi, yeniden denenecek: %s", e)


async def stop():
    """Son kayıt ve kilidin bırakılması. Birden çok çağrılabilir."""
    global me
    if not enabled() or not me or not db.con:
        return
    from . import hub
    await asyncio.gather(*(c.close(1012) for s in list(hub.conns.values()) for c in list(s)))
    for _ in range(3):
        try:
            await save(last=True)
            await asyncio.to_thread(lambda: _drop([a for a in assets("kilit-") if a[0] == me]))
            me = ""
            return
        except Exception:
            log.exception("Son kayıt yapılamadı")
            await asyncio.sleep(1)


# ── Yüklenen dosyalar ─────────────────────────────────────────────────────
async def fetch(id_: str) -> bool:
    """Yerelde olmayan dosyayı getirir."""
    if not enabled():
        return False
    try:
        data = await asyncio.to_thread(pgstore.get, _path(id_)) if pgstore.url() else \
            await asyncio.to_thread(_call, "GET", f"/contents/{_path(id_)}", None, "application/vnd.github.raw+json", 120)
    except (OSError, ValueError):
        return False
    part = db.UPLOAD_DIR / f"{id_}.{time.time_ns()}.part"
    part.write_bytes(data)
    os.replace(part, db.UPLOAD_DIR / id_)
    return True


def forget(ids: list[str]):
    """Silinen dosyaları arka planda buluttan da siler."""
    if enabled() and ids:
        def work():
            for id_ in ids:
                try:
                    if pgstore.url():
                        pgstore.drop([_path(id_)])
                        continue
                    sha = json.loads(_call("GET", f"/contents/{_path(id_)}"))["sha"]
                    _commit("DELETE", id_, sha=sha)
                except (OSError, ValueError) as e:
                    log.warning("Dosya yedekten silinemedi: %s %s", id_, e)
        asyncio.get_running_loop().run_in_executor(None, work)
