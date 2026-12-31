"""Kalıcı diski olmayan barındırma (Render ücretsiz plan) için Supabase Storage yedeği.

SQLite hızlı yerel kopyadır. Değişiklikler birkaç saniyede bir bütün görüntü olarak yüklenir, açılışta en yenisi geri alınır.
Her görüntü ayrı adla yazılır: yarım kalan yükleme sağlam olanı ezemez, CDN eskisini veremez.

Yayında yeni sürüm açılırken eskisi hâlâ çalışır. İkisi birden yazarsa biri kaybolur; bu yüzden devir teslim yapılır: yeni sunucu
"kilit/" altına adını yazar, eskisi bunu görünce son kaydını yapıp kendi kilidini siler ve hizmeti durdurur, yenisi ondan sonra açılır.
shortcut: görüntü en çok 50 MB (Supabase ücretsiz sınırı, sıkıştırılmış); aşılırsa Postgres'e ya da kalıcı diske geçin.
"""
import asyncio
import gzip
import json
import logging
import os
import signal
import sqlite3
import time
import urllib.error
import urllib.request
from pathlib import Path

from . import db

log = logging.getLogger("scord")
BUCKET = "scord"
EVERY = 8.0     # iki kayıt arası en az bekleme (sn)
HANDOVER = 30   # yanıt vermeyen eski sunucu bu kadar beklenir
KEEP = 6        # saklanan görüntü sayısı
me = ""         # bu sürecin kilit adı
problem: str | None = "Açılıyor"  # doluysa uygulama kapalıdır (bkz. app.guard); metin ziyaretçiye gösterilir
_saved = -1


def _env(name: str) -> str:  # eski sürümün SCORD_SUPABASE_* adları bilerek okunmaz: silinmiş projeyi gösterebilir
    return os.environ.get(name, "").strip()


def enabled() -> bool:
    return bool(_env("SCORD_BACKUP_URL") and _env("SCORD_BACKUP_KEY"))


# ── Supabase Storage (engelleyen çağrılar; asyncio.to_thread ile) ─────────
def _call(method: str, path: str, body: bytes | None = None, kind="application/json", timeout=30) -> bytes:
    key = _env("SCORD_BACKUP_KEY")
    req = urllib.request.Request(f"{_env('SCORD_BACKUP_URL').rstrip('/')}/storage/v1/{path}", data=body, method=method, headers={
        "apikey": key, "Authorization": f"Bearer {key}", "Content-Type": kind, "x-upsert": "true", "Cache-Control": "no-store"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()


def put(name: str, data: bytes):
    _call("POST", f"object/{BUCKET}/{name}", data, "application/octet-stream", 120)


def get(name: str) -> bytes:
    return _call("GET", f"object/authenticated/{BUCKET}/{name}", timeout=120)


def delete(*names: str):
    if names:
        _call("DELETE", f"object/{BUCKET}", json.dumps({"prefixes": names}).encode())


def names(folder: str) -> list[str]:
    """Klasördeki adlar, eskiden yeniye (adlar zamanla başlar)."""
    found = json.loads(_call("POST", f"object/list/{BUCKET}", json.dumps({
        "prefix": folder, "limit": 100, "sortBy": {"column": "name", "order": "desc"}}).encode()))
    return sorted(f["name"] for f in found if f.get("id"))


def _bucket():
    try:
        _call("GET", f"bucket/{BUCKET}")
    except urllib.error.HTTPError as e:
        if e.code not in (400, 404):
            raise
        _call("POST", "bucket", json.dumps({"id": BUCKET, "name": BUCKET, "public": False}).encode())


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
    put(f"db/{time.time_ns()}.gz", _snapshot())
    delete(*(f"db/{n}" for n in names("db")[:-KEEP]))


async def save():
    """Son kayıttan beri değişiklik varsa yükler."""
    global _saved
    mark = db.con.total_changes
    if mark != _saved:
        await asyncio.to_thread(_upload)
        _saved = mark


def _restore():
    db.DB_FILE.parent.mkdir(parents=True, exist_ok=True)
    shots = names("db")
    for name in reversed(shots):
        tmp = db.DB_FILE.with_suffix(".gelen")
        try:
            tmp.write_bytes(gzip.decompress(get(f"db/{name}")))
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
        log.info("Veritabanı Supabase'den geri alındı: %s", name)
        return
    if shots:
        raise RuntimeError("Yedeklerin hiçbiri açılamadı.")  # boş başlayıp üstüne yazmayalım


def _claim():
    global me
    _bucket()
    me = me or f"{time.time_ns()}-{os.getpid()}"
    put(f"kilit/{me}", b"1")
    end = time.monotonic() + HANDOVER
    while (others := [n for n in names("kilit") if n < me]) and time.monotonic() < end:
        time.sleep(1)
    delete(*(f"kilit/{n}" for n in others))  # çökmüş sunucudan kalan


def _why(e: Exception) -> str:
    if isinstance(e, urllib.error.HTTPError):
        return f"Supabase isteği reddetti ({e.code}). SCORD_BACKUP_KEY değerini kontrol edin." if e.code in (400, 401, 403) else f"Supabase yanıtı: {e.code}."
    if isinstance(e, (OSError, ValueError)):
        return "Supabase'e ulaşılamıyor. Proje duraklatılmış olabilir ya da SCORD_BACKUP_URL yanlış."
    return "Yedek geri alınamadı."


async def start(open_app):
    """Veriyi geri alıp uygulamayı açar. Olmazsa boş veritabanıyla devam ETMEZ: sebebi gösterir, arka planda yeniden dener."""
    global problem, _saved
    while True:
        try:
            if enabled():
                await asyncio.to_thread(_claim)
                await asyncio.to_thread(_restore)
            open_app()
            _saved = db.con.total_changes if enabled() and await asyncio.to_thread(names, "db") else -1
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
    global problem
    wait = EVERY
    while enabled():
        await asyncio.sleep(wait)
        try:
            began = time.monotonic()
            await save()
            wait = max(EVERY, (time.monotonic() - began) * 10)  # büyük veritabanı hattı doldurmasın
            if any(n > me for n in await asyncio.to_thread(names, "kilit")):
                problem = "Yeni sürüme geçiliyor"
                await stop()
                await asyncio.sleep(180)
                os.kill(os.getpid(), signal.SIGTERM)  # yenisi açılamadıysa barındırma bizi baştan başlatsın
                return
        except Exception as e:
            log.warning("Supabase'e kaydedilemedi, yeniden denenecek: %s", e)


async def stop():
    """Son kayıt ve kilidin bırakılması. Birden çok çağrılabilir."""
    global me
    if not enabled() or not me or not db.con:
        return
    from . import hub
    await asyncio.gather(*(c.close(1012) for s in list(hub.conns.values()) for c in list(s)))
    for _ in range(3):
        try:
            await save()
            await asyncio.to_thread(delete, f"kilit/{me}")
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
        data = await asyncio.to_thread(get, f"dosya/{id_}")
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
            try:
                delete(*(f"dosya/{i}" for i in ids))
            except (OSError, ValueError) as e:
                log.warning("Dosyalar Supabase'den silinemedi: %s", e)
        asyncio.get_running_loop().run_in_executor(None, work)
