"""Hakem: iki kişilik oyunların saati. Süre sunucuda tutulur; vakti dolan oyun kimse istekte bulunmasa da biter.

meta.deadline: sıradakinin son anı (ms), meta.at: yazıldığı an, meta.clock: [ms, ms] kalan toplam süre (saatli oyunda).
"""
import asyncio
import json
import logging

from . import db
from .core import now

log = logging.getLogger("scord")
MINUTE = 60_000
IDLE = 24 * 60 * MINUTE  # saatsiz oyunda bir hamle için
FIRST = 10 * MINUTE  # saat, iki taraf da ilk hamlesini yapınca işler; o zamana dek bu kadar beklenir
MATCH = 10 * MINUTE  # turnuva maçında bir hamle için

due: dict[int, int] = {}  # mesaj kimliği → son an
expired = None  # fn(mesaj kimliği): games.py verir
jobs = []  # dakikada bir çağrılır


def waiting(meta: dict) -> list[int]:
    """Beklenen taraflar."""
    return [meta["players"].index(meta["turn"])] if meta.get("turn") else [i for i in (0, 1) if not meta["chosen"][i]]


def running(meta: dict) -> bool:
    return bool(meta.get("clock")) and meta["ply"] >= 2


def charge(meta: dict):
    """Geçen süreyi sıradakinin saatinden düşer; hamle uygulanmadan önce çağrılır."""
    if running(meta):
        side = waiting(meta)[0]
        meta["clock"][side] = max(0, meta["clock"][side] - (now() - meta["at"]))


def arm(mid: int, meta: dict):
    """Durum yazılmadan önce yeni son anı kurar."""
    meta["at"], step = now(), [meta.get("turn"), meta.get("ply")]
    same, meta["step"] = meta.get("turn") and meta.get("step") == step, step
    if meta["state"] != "playing" or not (wait := meta.get("pace")):
        due.pop(mid, None)
        meta["deadline"] = None
        return
    if meta.get("clock"):
        wait = meta["clock"][waiting(meta)[0]] if running(meta) else min(wait, FIRST)
    if not same or meta.get("clock") and meta["ply"] >= 2:  # beraberlik teklifi ya da geri alma saatsiz hamlenin süresini uzatmaz
        meta["deadline"] = meta["at"] + wait
    if mid:  # henüz yazılmamış mesajınkini games._start ekler
        due[mid] = meta["deadline"]


def recover():
    due.clear()
    for r in db.rows("""SELECT id, json_extract(meta, '$.deadline') AS at FROM messages
                        WHERE kind='game' AND json_extract(meta, '$.winner') IS NULL AND json_extract(meta, '$.state')='playing'"""):
        if r["at"]:
            due[r["id"]] = r["at"]


async def ticker():
    turn = 0
    while True:
        await asyncio.sleep(.5)
        turn += 1
        try:
            t = now()
            for mid in [m for m, at in due.items() if at <= t]:
                due.pop(mid)
                try:
                    expired(mid)
                except Exception:  # bozuk bir oyun ötekilerin saatini durdurmasın
                    log.exception("Oyun kapatılamadı: %s", mid)
            if turn % 120 == 0:
                for job in jobs:
                    job()
        except Exception:
            log.exception("Oyun saati")


def load(mid: int):
    """Sayacı dolan oyun; silinmiş, bitmiş ya da uzamışsa None."""
    m = db.one("SELECT * FROM messages WHERE id=?", mid)
    meta = json.loads(m["meta"]) if m else {}
    if meta.get("state") != "playing" or not meta.get("deadline"):
        return None
    if meta["deadline"] > now():
        due[mid] = meta["deadline"]
        return None
    return m, meta
