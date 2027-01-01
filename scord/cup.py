"""Turnuva: sunucu kanalında 4-16 kişilik tek eleme. Ağaç mesajın meta alanında, maçlar o mesajın konusunda sıradan iki kişilik oyunlar olarak yaşar.

Maç: {a, b, winner, message, draws}. a/b/winner: kişi | 0 (boş, gelmedi) | null (daha belli değil).
"""
import json
import random
from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel

from . import core, db, games, messages, progress, referee, social
from .core import Me, fail, limit

api = APIRouter(prefix="/api")
LEAST, MOST = 4, 16
OPEN_MS = 24 * 60 * referee.MINUTE  # başlatılmayan kayıt kapanır
MAX_DRAWS = 2  # ikinci beraberlikten sonra taş, kağıt, makas karar verir


def bracket(players: list[int]) -> list[list[dict]]:
    """Boş yerler ilk turda tek tek dağılır: iki boş yer karşılaşmaz."""
    size, order = 1, [0]
    while size < len(players):
        size *= 2
        order = [x for s in order for x in (s, size - 1 - s)]
    slots = [players[s] if s < len(players) else 0 for s in order]

    def match(a=None, b=None):
        return {"a": a, "b": b, "winner": None, "message": None, "draws": 0}
    rounds = [[match(slots[i], slots[i + 1]) for i in range(0, size, 2)]]
    while len(rounds[-1]) > 1:
        rounds.append([match() for _ in rounds[-1][::2]])
    return rounds


def _load(message_id: int, uid: int, bit: int = 0):
    m, ch, p = messages.find(message_id, uid)
    meta = json.loads(m["meta"])
    if m["kind"] != "game" or meta["game"] != "turnuva":
        fail(422, "Bu mesaj bir turnuva değil.")
    if bit:
        core.channel(ch["id"], uid, bit)
    return m, ch, meta, p


def _save(ch, mid: int, meta: dict) -> dict:
    db.update("messages", mid, meta=json.dumps(meta, ensure_ascii=False))
    return messages.publish_update(ch, mid)


def advance(ch, mid: int, meta: dict):
    """Sonuçlananları sonraki tura taşır, iki tarafı belli olan maçları açar."""
    def gone(uid):
        return not uid or uid in meta["gone"] or not core.can_view(ch, uid)
    for r, matches in enumerate(meta["rounds"]):
        for i, g in enumerate(matches):
            if g["winner"] is None and g["a"] is not None and g["b"] is not None and not g["message"]:
                left = [u for u in (g["a"], g["b"]) if not gone(u)]
                if len(left) == 2:
                    _open(ch, mid, meta, r, i)
                else:
                    g["winner"] = left[0] if left else 0
            if g["winner"] is not None and r + 1 < len(meta["rounds"]):
                meta["rounds"][r + 1][i // 2]["ab"[i % 2]] = g["winner"]
    top = meta["rounds"][-1][0]["winner"]
    if top is not None:
        meta |= {"state": "done", "winner": top} if top else {"state": "cancelled"}


def _open(ch, mid: int, meta: dict, r: int, i: int):
    g = meta["rounds"][r][i]
    players = [g["a"], g["b"]] if g["draws"] % 2 == 0 else [g["b"], g["a"]]
    game = meta["of"] if g["draws"] < MAX_DRAWS else "rps"
    msg = games._start(ch, {"id": None}, game, players, meta["options"] | {"pace": referee.MATCH, "cup": {"id": mid, "round": r, "match": i, "draws": g["draws"]}}, mid)
    g["message"] = msg["id"]
    for uid in players:
        social.notify(uid, "game", None, {"channel_id": ch["id"], "message_id": mid, "match": msg["id"], "game": game, "cup": True})


def on_finish(ch, match_id: int, result: dict):
    at = result.get("cup")
    row = at and db.one("SELECT meta FROM messages WHERE id=?", at["id"])
    if not row:
        return
    meta = json.loads(row["meta"])
    g = meta["rounds"][at["round"]][at["match"]]
    if meta["state"] != "playing" or g["message"] != match_id:
        return
    if result["winner"] == "draw":
        g |= {"message": None, "draws": g["draws"] + 1}
    else:
        g["winner"] = result["winner"] or 0
    _proceed(ch, at["id"], meta)


games.finished.append(on_finish)


def _proceed(ch, mid: int, meta: dict) -> dict:
    advance(ch, mid, meta)
    msg = _save(ch, mid, meta)
    if meta["state"] == "done":
        progress.check(meta["winner"], "galip")
    return msg


def mend():
    """Dakikada bir: silinen maç yeniden açılır, unutulan kayıt kapanır."""
    for m in db.rows("""SELECT * FROM messages WHERE kind='game' AND json_extract(meta, '$.winner') IS NULL
                        AND json_extract(meta, '$.game')='turnuva' AND json_extract(meta, '$.state') IN ('waiting', 'playing')"""):
        meta, ch = json.loads(m["meta"]), db.one("SELECT * FROM channels WHERE id=?", m["channel_id"])
        if meta["state"] == "waiting":
            if core.id_time(m["id"]) + OPEN_MS < core.now():
                _save(ch, m["id"], meta | {"state": "cancelled"})
            continue
        lost = [g for r in meta["rounds"] for g in r if g["winner"] is None and g["message"] and not db.one("SELECT 1 FROM messages WHERE id=?", g["message"])]
        for g in lost:
            g["message"] = None
        if lost:
            _proceed(ch, m["id"], meta)


referee.jobs.append(mend)


class NewCup(BaseModel):
    game: Literal["xox", "connect4", "rps", "satranc", "tavla"]
    minutes: Literal[0, 3, 5, 10] = 5
    target: Literal[1, 3, 5] = 1


@api.post("/channels/{channel_id}/cup")
async def new_cup(channel_id: int, body: NewCup, me: Me):
    ch, _ = messages.gate(channel_id, me["id"])
    if not ch["server_id"]:
        fail(422, "Turnuva yalnızca sunucu kanallarında kurulur.")
    limit(f"cup:{me['id']}", 5, 600)
    meta = {"game": "turnuva", "of": body.game, "options": {"minutes": body.minutes, "target": body.target}, "host": me["id"], "players": [me["id"]],
            "state": "waiting", "winner": None, "gone": [], "rounds": []}
    return messages.create(ch, me["id"], f"{games.NAMES[body.game]} turnuvası", "game", meta)


@api.post("/messages/{message_id}/cup/join")
async def join(message_id: int, me: Me):
    m, ch, meta, _ = _load(message_id, me["id"], core.SEND)
    if meta["state"] != "waiting":
        fail(409, "Kayıtlar kapandı.")
    if me["id"] in meta["players"]:
        fail(409, "Zaten kayıtlısın.")
    if len(meta["players"]) >= MOST:
        fail(409, "Turnuvada boş yer kalmadı.")
    limit(f"party:{me['id']}", 12, 60)
    meta["players"].append(me["id"])
    return _save(ch, m["id"], meta)


@api.post("/messages/{message_id}/cup/leave")
async def leave(message_id: int, me: Me):
    """Kayıttayken adını siler; turnuva sürerken çekilir, açık maçını rakibi alır."""
    m, ch, meta, _ = _load(message_id, me["id"])
    uid = me["id"]
    if uid not in meta["players"] or uid in meta["gone"] or meta["state"] not in ("waiting", "playing"):
        fail(409, "Bu turnuvada değilsin.")
    if meta["state"] == "waiting":
        meta["players"].remove(uid)
        if not meta["players"]:
            meta["state"] = "cancelled"
        elif meta["host"] == uid:
            meta["host"] = meta["players"][0]
        return _save(ch, m["id"], meta)
    meta["gone"].append(uid)
    _save(ch, m["id"], meta)
    for g in (g for r in meta["rounds"] for g in r if g["winner"] is None and g["message"] and uid in (g["a"], g["b"])):
        games.forfeit(g["message"], uid)
    return messages.views.message(m["id"])


@api.post("/messages/{message_id}/cup/start")
async def start(message_id: int, me: Me):
    m, ch, meta, p = _load(message_id, me["id"], core.SEND)
    if meta["state"] != "waiting":
        fail(409, "Turnuva zaten başladı.")
    if meta["host"] != me["id"] and not p & core.MANAGE_MESSAGES:
        fail(403, "Turnuvayı kuran kişi başlatabilir.")
    meta["players"] = [u for u in meta["players"] if core.can_view(ch, u)]
    if len(meta["players"]) < LEAST:
        fail(409, f"Başlamak için en az {LEAST} kişi gerekli.")
    drawn = random.sample(meta["players"], len(meta["players"]))
    meta |= {"state": "playing", "rounds": bracket(drawn)}
    return _proceed(ch, m["id"], meta)


@api.post("/messages/{message_id}/cup/cancel")
async def cancel(message_id: int, me: Me):
    m, ch, meta, p = _load(message_id, me["id"])
    if meta["host"] != me["id"] and not p & core.MANAGE_MESSAGES:
        fail(403, "Turnuvayı kuran kişi kapatabilir.")
    if meta["state"] not in ("waiting", "playing"):
        fail(409, "Turnuva bitti.")
    msg = _save(ch, m["id"], meta | {"state": "cancelled"})
    for g in (g for r in meta["rounds"] for g in r if g["winner"] is None and g["message"]):
        games.forfeit(g["message"])
    return msg


@api.get("/messages/{message_id}/game")
async def one_game(message_id: int, me: Me):
    """Tek oyun mesajı ve sunucunun saati: turnuva ağacından maç açmak ve süreyi doğru göstermek için."""
    m, _, _ = messages.find(message_id, me["id"])
    if m["kind"] != "game":
        fail(422, "Bu mesaj bir oyun değil.")
    return {"message": messages.views.message(m), "now": core.now()}
