"""Doğrudan dosya gönderimi: iki kişilik özel sohbette tarafları tanıştırır. Dosyanın kendisi buradan hiç geçmez."""
import json
import re

from . import db, hub, views, ws
from .core import SEND, channel, fail, limit

DATA_MAX = 16 * 1024
OPEN_MAX = 40  # kişi başına aynı anda
# (sohbet, aktarım) → {kullanıcı → konuştuğu bağlantı}. Alıcının hangi sekmesinin yanıt vereceği ilk yanıtına dek belli değildir.
links: dict[tuple[int, str], dict[int, hub.Conn]] = {}


def _alive(c) -> bool:
    return c in hub.conns.get(c.uid, ())


@ws.on("dm_rtc")
def dm_rtc(c, d):
    cid, sid, data = d["channel_id"], d["sid"], d["data"]
    if type(cid) is not int or not re.fullmatch(r"[a-z0-9]{8,32}", sid) or type(data) is not dict:
        raise ValueError
    ch, _ = channel(cid, c.uid, SEND)  # üye değilse 404, engel varsa 403
    if ch["kind"] != "dm":
        fail(404, "Sohbet bulunamadı.")
    peer = db.val("SELECT user_id FROM channel_members WHERE channel_id=? AND user_id<>?", cid, c.uid)
    if not peer:
        fail(404, "Sohbet bulunamadı.")
    link = links.get((cid, sid))
    head = {"from": c.uid, "channel_id": cid, "sid": sid}
    raw = json.dumps({"t": "dm_rtc", "d": head | {"data": data}}, ensure_ascii=False)
    if len(raw) > DATA_MAX:
        fail(413, "Bağlantı verisi çok büyük.")
    if link is None:
        limit(f"p2p:{c.uid}", 30, 60)
        if sum(c.uid in x for x in links.values()) >= OPEN_MAX:
            fail(429, "Aynı anda çok fazla aktarım açtın. Önce birkaçını bitir.")
        link = links[cid, sid] = {}
        if db.run("UPDATE channel_members SET closed=0 WHERE channel_id=? AND user_id=? AND closed=1", cid, peer).rowcount:
            hub.push([peer], "channel_create", views.channel(ch, peer))  # gizlediği sohbet, mesaj gelmiş gibi geri açılır
    mine = link.get(c.uid)
    if mine is not c:
        if mine and _alive(mine):  # başka sekmem yanıtladı
            return c.send("dm_rtc", head | {"data": {"taken": True}})
        link[c.uid] = c
        if mine is None and peer in link:
            for other in hub.conns[c.uid] - {c}:
                other.send("dm_rtc", head | {"data": {"taken": True}})
    for target in [link[peer]] if peer in link else list(hub.conns.get(peer, ())):
        target.put(raw)
    if data.get("end"):
        del links[cid, sid]


@ws.closers.append
def _closed(c):
    for (cid, sid), link in list(links.items()):
        if link.get(c.uid) is not c:
            continue
        rest = [x for u, x in link.items() if u != c.uid]
        peer = None if rest else db.val("SELECT user_id FROM channel_members WHERE channel_id=? AND user_id<>?", cid, c.uid)
        for x in rest or hub.conns.get(peer, ()):
            x.send("dm_rtc", {"from": c.uid, "channel_id": cid, "sid": sid, "data": {"gone": True}})
        if not any(_alive(x) for x in rest):
            del links[cid, sid]
