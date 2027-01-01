"""Canlı bağlantılar. push() beklemez: her bağlantının kendi kuyruğu vardır,
yavaş bir istemci diğerlerini geciktirmez."""
import asyncio
import json

from . import db
from .core import can_view

QUEUE = 512


class Conn:
    def __init__(self, uid: int, ws, session: str):
        self.uid, self.ws, self.session, self.queue, self.idle = uid, ws, session, asyncio.Queue(QUEUE), False
        self.dead = False

    def send(self, t: str, d=None):
        self.put(json.dumps({"t": t, "d": d}, ensure_ascii=False))

    def put(self, data: str):
        if self.dead:
            return
        try:
            self.queue.put_nowait(data)
        except asyncio.QueueFull:  # yetişemeyen istemci koparılır, yeniden bağlanınca durumu baştan alır
            self.dead = True
            asyncio.ensure_future(self.close())

    async def close(self, code=1013):
        self.dead = True
        try:
            await self.ws.close(code)
        except Exception:
            pass

    async def writer(self):
        while True:
            await self.ws.send_text(await self.queue.get())


conns: dict[int, set[Conn]] = {}
# Canlı demo (bots.py doldurur; kapalıyken boştur)
bots: dict[int, str] = {}   # bot → görünen durumu
demo: dict[int, str] = {}   # demo sunucusu → anahtarı
looked: dict[int, int] = {}  # demo kanalı → bir insanın onu son okuduğu an


def push(uids, t: str, d=None, skip: int | None = None):
    data = None
    for uid in set(uids):
        if uid == skip or uid not in conns:
            continue
        data = data or json.dumps({"t": t, "d": d}, ensure_ascii=False)
        for c in list(conns[uid]):
            c.put(data)


def server_users(server_id: int) -> list[int]:
    """Sunucunun çevrimiçi üyeleri."""
    if not conns:
        return []
    return [r[0] for r in db.rows("SELECT user_id FROM members WHERE server_id=? AND user_id IN (SELECT value FROM json_each(?))", server_id, json.dumps(list(conns)))]


def channel_users(ch) -> list[int]:
    """Kanalı görebilen çevrimiçi kullanıcılar."""
    if ch["server_id"] is None:
        return [r[0] for r in db.rows("SELECT user_id FROM channel_members WHERE channel_id=?", ch["id"])]
    users = server_users(ch["server_id"])
    return users if ch["view_roles"] == "[]" else [u for u in users if can_view(ch, u)]


def acquaintances(uid: int) -> set[int]:
    """Durum değişikliğini görmesi gereken çevrimiçi kişiler: arkadaşlar, ortak sunucular, özel sohbetler."""
    ids = {r[0] for r in db.rows("""
        SELECT target_id FROM relations WHERE user_id=?1 AND kind='friend'
        UNION SELECT user_id FROM members WHERE server_id IN (SELECT server_id FROM members WHERE user_id=?1)
        UNION SELECT user_id FROM channel_members WHERE channel_id IN (SELECT channel_id FROM channel_members WHERE user_id=?1)""", uid)}
    return (ids | {uid}) & conns.keys()


def presence(uid: int, chosen: str) -> str:
    """Başkalarının gördüğü durum."""
    if uid in bots:
        return bots[uid]
    if uid not in conns or chosen == "invisible":
        return "offline"
    if chosen == "online" and all(c.idle for c in conns[uid]):
        return "idle"
    return chosen
