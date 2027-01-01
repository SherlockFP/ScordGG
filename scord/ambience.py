"""Oda havası: ses kanalında herkese ortak ortam sesi karışımı. Sesi tarayıcı üretir, sunucu yalnızca düzeyleri tutar (bellekte)."""
from . import views, voice
from .core import MOVE, MUSIC, fail, limit, perms
from .ws import on

KINDS = ("yagmur", "somine", "kafe", "tren", "deniz")
moods: dict[int, dict] = {}  # kanal → {"levels": {ses: 0-100}, "by": User}


@on("ambience")
def ambience(c, d):
    """{levels: {ses: 0-100} | null}. Başkasının ayarladığını, o odadayken yalnızca müzik yetkisi olan değiştirir; özel aramada herkes."""
    cid, s = voice._mine(c)
    if not s:
        fail(403, "Oda havası için önce bir ses kanalına katıl.")
    limit(f"ambience:{c.uid}", 20, 10)
    old, levels = moods.get(cid), d["levels"]
    if s["force_muted"]:
        fail(403, "Mikrofonun kapatılmışken oda havasını değiştiremezsin.")
    if s["server_id"] and old and old["by"]["id"] != c.uid and old["by"]["id"] in voice.rooms[cid] and not perms(s["server_id"], c.uid) & (MUSIC | MOVE):
        fail(403, f"Oda havasını {old['by']['name']} ayarladı. İstersen sesini yalnızca kendinde kısabilirsin.")
    if levels is not None:
        if any(type(levels.get(k, 0)) is not int or not 0 <= levels.get(k, 0) <= 100 for k in KINDS):
            raise ValueError
        levels = {k: levels[k] for k in KINDS if levels.get(k)}
    if levels:
        moods[cid] = {"levels": levels, "by": views.user(c.uid)}
    elif not moods.pop(cid, None):
        return
    voice._room_send(cid, "ambience", {"channel_id": cid, "state": moods.get(cid)})


def joined(c, cid: int):
    if cid in moods:
        c.send("ambience", {"channel_id": cid, "state": moods[cid]})
