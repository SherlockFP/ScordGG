"""Yüklenen dosyaların bakımı: kişi başı kota ve artık hiçbir yerde geçmeyen dosyaların silinmesi.

Silme geri alınamaz, bu yüzden kural tersten işler: neyin silineceği değil, neyin durduğu aranır. Veritabanındaki
bütün tabloların bütün metinleri "/uploads/..." için taranır; yeni eklenen tablolar da kendiliğinden kapsanır.
"""
import asyncio
import logging
import os
import re
import sqlite3
import time

from fastapi import APIRouter

from . import cloud, core, db
from .core import Me, fail, now

api = APIRouter(prefix="/api")
log = logging.getLogger("scord")
FRESH_MS = 86400_000  # yazma kutusunda bekleyen, henüz gönderilmemiş dosya olabilir
EVERY = 6 * 3600
_REF = re.compile(r"/uploads/([A-Za-z0-9_-]+\.[a-z0-9]{1,8})")
_tasks = set()


# ── Kota ──────────────────────────────────────────────────────────────────
def quota() -> int:
    return int(os.environ.get("SCORD_USER_QUOTA_MB", "").strip() or (100 if cloud.enabled() else 1024)) * 1024 * 1024


def used(uid: int) -> int:
    return db.val("SELECT coalesce(sum(size), 0) FROM uploads WHERE user_id=?", uid)


def room(uid: int, size: int):
    if used(uid) + size > quota():
        fail(413, f"Dosya alanın doldu ({quota() // 1024 // 1024} MB). Dosya içeren eski mesajlarını silerek yer açabilirsin.")


@api.get("/me/storage")
async def my_storage(me: Me):
    return {"used": used(me["id"]), "quota": quota()}


# ── Temizlik ──────────────────────────────────────────────────────────────
def unreferenced(ids: set[str]) -> set[str]:
    """Verilen dosyalardan veritabanında hiç geçmeyenler. Ayrı bağlantıyla, başka bir iş parçacığında çalışır."""
    left = set(ids)
    con = sqlite3.connect(db.val("SELECT file FROM pragma_database_list WHERE name='main'"), isolation_level=None)
    con.text_factory = lambda b: b.decode("utf-8", "replace")
    try:
        con.execute("PRAGMA query_only=ON")
        con.execute("BEGIN")  # tek görüntü: tarama sürerken bir tablodan ötekine taşınan dosya gözden kaçmasın
        tables = con.execute("SELECT name, sql FROM sqlite_master WHERE type='table'").fetchall()
        virtual = [name for name, sql in tables if (sql or "").upper().startswith("CREATE VIRTUAL")]
        for name, _ in tables:
            if name == "uploads" or name.startswith("sqlite_") or any(name == v or name.startswith(v + "_") for v in virtual):
                continue  # arama dizinleri asıl tablonun kopyasıdır
            for col in con.execute(f'PRAGMA table_info("{name}")').fetchall():
                if col[2].upper() == "INTEGER":
                    continue
                c = f'"{col[1]}"'
                for (value,) in con.execute(f'SELECT {c} FROM "{name}" WHERE {c} LIKE \'%/uploads/%\' OR {c} IN (SELECT id FROM uploads)'):
                    value = value if isinstance(value, str) else bytes(value).decode("utf-8", "replace")
                    left.discard(value)
                    left.difference_update(_REF.findall(value))
                if not left:
                    return left
    finally:
        con.close()
    return left


def _remove(ids, since: int) -> int:
    """since: tarama başlarken alınan core.new_id(). Ondan sonra kullanılan dosya (bkz. core.asset) durur."""
    gone = []
    for id_ in ids:
        if core.touched.get(id_, 0) >= since:
            continue
        try:
            (db.UPLOAD_DIR / id_).unlink(missing_ok=True)
        except OSError:  # Windows'ta indirilmekte olan dosya silinemez; kayıt durur, sonraki temizlikte denenir
            continue
        db.run("DELETE FROM uploads WHERE id=?", id_)
        gone.append(id_)
    cloud.forget(gone)
    return len(gone)


async def _drop(ids: set[str], since: int):
    try:
        _remove(await asyncio.to_thread(unreferenced, ids), since)
    except Exception:
        log.exception("Dosyalar silinemedi, sonraki temizliğe kaldı")


def release(*texts: str):
    """Silinen kayıtların metinlerindeki (ör. ekler) dosyaları, başka yerde geçmiyorsa hemen siler. Silme kaydedildikten SONRA çağırın."""
    ids = {i for t in texts for i in _REF.findall(t or "")}
    if ids:
        task = asyncio.get_running_loop().create_task(_drop(ids, core.new_id()))
        _tasks.add(task)
        task.add_done_callback(_tasks.discard)


async def sweep() -> int:
    """Bir günden eski olup hiçbir yerde kullanılmayan dosyaları siler: silinen kanallar, değişen avatarlar, vazgeçilen yüklemeler."""
    since = core.new_id()
    db.run("DELETE FROM stories WHERE expires_at<=?", now())
    old = {r[0] for r in db.rows("SELECT id FROM uploads WHERE created_at<?", now() - FRESH_MS)}
    n = _remove(await asyncio.to_thread(unreferenced, old), since) if old else 0
    for part in db.UPLOAD_DIR.glob("*.part"):  # sunucu yükleme ortasında kapandıysa kalan yarım dosya
        if time.time() - part.stat().st_mtime > FRESH_MS / 1000:
            part.unlink(missing_ok=True)
    return n


async def sweeper():
    await asyncio.sleep(600)
    while True:
        try:
            if n := await sweep():
                log.info("Kullanılmayan %d dosya silindi", n)
        except Exception:
            log.exception("Dosya temizliği tamamlanamadı")
        await asyncio.sleep(EVERY)
