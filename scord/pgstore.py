"""Yedek deposu olarak Postgres (Neon gibi ücretsiz servisler). Görüntü, kilit ve dosyalar tek tabloda ad → içerik olarak durur.

Uygulama yine yerel SQLite'tan çalışır, her mesaj uzaktaki veritabanını beklemez; ne zaman yazılacağına cloud.py karar verir.
Her çağrı kendi bağlantısını açıp kapatır: açık kalan bağlantı ücretsiz veritabanının uyumasını engeller.
"""
import os
import re

MAX_FILES = 600 * 1024 * 1024  # ücretsiz 1 GB'ı dosyalar doldurursa mesajlar kaydedilemez


class Full(OSError):
    """Dosyalara ayrılan yer bitti."""


def url() -> str:
    """Neon'un kopyala düğmesi adresi `psql '...'` içinde verir; öyle yapıştırılsa da çalışsın."""
    m = re.search(r"postgres(?:ql)?://[^\s'\"]+", os.environ.get("SCORD_DATABASE_URL", ""))
    return m[0] if m else ""


def _run(sql: str, *args, fetch=False):
    import psycopg
    try:
        with psycopg.connect(url(), autocommit=True, connect_timeout=20) as con:
            cur = con.execute(sql, args)
            return cur.fetchall() if fetch else None
    except psycopg.Error as e:
        raise OSError(str(e).replace(url(), "...")) from None  # adreste parola var, günlüğe düşmesin


def open_():
    _run("CREATE TABLE IF NOT EXISTS scord_yedek(name text PRIMARY KEY, data bytea NOT NULL)")


def names(kind: str) -> list[str]:
    return sorted(r[0] for r in _run("SELECT name FROM scord_yedek WHERE starts_with(name, %s)", kind, fetch=True))


def put(name: str, data: bytes):
    if name.startswith("dosya/") and len(data) + _run("SELECT coalesce(sum(octet_length(data)), 0) FROM scord_yedek WHERE starts_with(name, 'dosya/')", fetch=True)[0][0] > MAX_FILES:
        raise Full("Sitenin dosya alanı doldu.")
    _run("INSERT INTO scord_yedek VALUES(%s, %s) ON CONFLICT(name) DO UPDATE SET data=excluded.data", name, data)


def get(name: str) -> bytes:
    rows = _run("SELECT data FROM scord_yedek WHERE name=%s", name, fetch=True)
    if not rows:
        raise FileNotFoundError(name)
    return bytes(rows[0][0])


def drop(names_: list[str]):
    _run("DELETE FROM scord_yedek WHERE name = ANY(%s)", names_)
