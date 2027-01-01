"""Sohbet içi oyunlar. Hamleleri yalnızca sunucu işler; durum mesajın meta alanında yaşar."""
import json
from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel

from . import core, db, hub, messages, progress, social, views
from .core import Me, fail, limit

api = APIRouter(prefix="/api")

NAMES = {"xox": "XOX", "connect4": "Dörtle", "rps": "Taş, kağıt, makas"}
GRID = {"xox": (3, 3, 3), "connect4": (7, 6, 4)}  # sütun, satır, yan yana gereken
BEATS = {"tas": "makas", "kagit": "tas", "makas": "kagit"}
RPS_TARGET = 3


def winning_line(board: list, w: int, h: int, k: int, cell: int) -> list[int] | None:
    """Son oynanan hücreden geçen, en az k uzunlukta aynı oyuncuya ait çizgi."""
    x0, y0 = cell % w, cell // w
    for dx, dy in ((1, 0), (0, 1), (1, 1), (1, -1)):
        line = [cell]
        for s in (1, -1):
            x, y = x0 + s * dx, y0 + s * dy
            while 0 <= x < w and 0 <= y < h and board[y * w + x] == board[cell]:
                line.append(y * w + x)
                x, y = x + s * dx, y + s * dy
        if len(line) >= k:
            return sorted(line)
    return None


def _start(ch, me, game: str, players: list) -> dict:
    ready = None not in players
    meta = {"game": game, "players": players, "state": "playing" if ready else "waiting", "winner": None,
            "turn": players[0] if ready and game in GRID else None}
    if game in GRID:
        w, h, _ = GRID[game]
        meta["board"] = [None] * (w * h)
    else:
        meta |= {"board": [], "chosen": [False, False], "score": [0, 0], "rounds": []}
    msg = messages.create(ch, me["id"], f"{NAMES[game]} oyunu", "game", meta)
    for p in players:
        _notify(p, me["id"], msg["channel_id"], msg["id"], game)
    return msg


def _notify(uid, actor: int, channel_id: int, message_id: int, game: str, joined=False):
    if uid and uid != actor:
        social.notify(uid, "game", actor, {"channel_id": channel_id, "message_id": message_id, "game": game, "joined": joined})


def _load(message_id: int, uid: int):
    m, ch, _ = messages.find(message_id, uid)
    meta = json.loads(m["meta"])
    if m["kind"] != "game" or meta["game"] not in NAMES:  # topluca oynananlar party.py'dedir
        fail(422, "Bu mesaj iki kişilik bir oyun değil.")
    return m, ch, meta


def _save(ch, m, meta) -> dict:
    db.update("messages", m["id"], meta=json.dumps(meta, ensure_ascii=False))
    return messages.publish_update(ch, m["id"])


class NewGame(BaseModel):
    game: Literal["xox", "connect4", "rps"]
    opponent: int | None = None


@api.post("/channels/{channel_id}/games")
async def new_game(channel_id: int, body: NewGame, me: Me):
    ch, _ = messages.gate(channel_id, me["id"])
    if body.opponent == me["id"]:
        fail(422, "Kendine karşı oynayamazsın.")
    if body.opponent in hub.bots:
        fail(422, "Botlar oyun oynamıyor. Gerçek bir rakip seç ya da oyunu herkese açık kur.")
    if body.opponent and (not core.can_view(ch, body.opponent) or core.blocked_between(me["id"], body.opponent)):
        fail(422, "Bu kişi burada oynayamaz.")
    return _start(ch, me, body.game, [me["id"], body.opponent or None])


@api.post("/messages/{message_id}/join")
async def join(message_id: int, me: Me):
    m, ch, meta = _load(message_id, me["id"])
    core.channel(ch["id"], me["id"], core.SEND)
    if me["id"] in meta["players"]:
        fail(409, "Zaten bu oyundasın.")
    if meta["state"] != "waiting":
        fail(409, "Bu oyuna başkası katıldı.")
    meta["players"][1] = me["id"]
    meta["state"] = "playing"
    meta["turn"] = meta["players"][0] if meta["game"] in GRID else None
    msg = _save(ch, m, meta)
    _notify(meta["players"][0], me["id"], ch["id"], m["id"], meta["game"], joined=True)
    return msg


class Move(BaseModel):
    move: int | str


@api.post("/messages/{message_id}/move")
async def move(message_id: int, body: Move, me: Me):
    m, ch, meta = _load(message_id, me["id"])
    if me["id"] not in meta["players"]:
        fail(403, "Bu oyunda değilsin.")
    if meta["state"] != "playing":
        fail(409, "Oyun henüz başlamadı." if meta["state"] == "waiting" else "Bu oyun bitti.")
    limit(f"move:{me['id']}", 30, 10)
    side = meta["players"].index(me["id"])
    (_grid_move if meta["game"] in GRID else _rps_move)(meta, side, body.move)
    msg = _save(ch, m, meta)
    if meta["state"] == "done" and meta["winner"] != "draw":
        progress.check(meta["winner"], "galip")
    return msg


def _grid_move(meta: dict, side: int, at):
    if meta["turn"] != meta["players"][side]:
        fail(409, "Sıra rakibinde.")
    w, h, k = GRID[meta["game"]]
    board = meta["board"]
    if type(at) is not int or not 0 <= at < (w * h if meta["game"] == "xox" else w):
        fail(422, "Geçersiz hamle.")
    if meta["game"] == "connect4":  # taş sütundaki en alt boş hücreye düşer
        at = next((c for c in range(at + w * (h - 1), -1, -w) if board[c] is None), at)
    if board[at] is not None:
        fail(409, "Orası dolu.")
    board[at] = side
    line = winning_line(board, w, h, k, at)
    if line or None not in board:
        meta |= {"state": "done", "turn": None, "winner": meta["players"][side] if line else "draw"}
        if line:
            meta["line"] = line
    else:
        meta["turn"] = meta["players"][1 - side]


def _rps_move(meta: dict, side: int, pick):
    if pick not in BEATS:
        fail(422, "Geçersiz hamle.")
    if meta["chosen"][side]:
        fail(409, "Seçimini yaptın, rakibini bekle.")
    secret = meta.setdefault("secret", [None, None])  # views istemciye göndermez
    meta.pop("moves", None)
    secret[side], meta["chosen"][side] = pick, True
    if None in secret:
        return
    a, b = meta["moves"] = meta.pop("secret")
    meta["rounds"].append([a, b])
    meta["chosen"] = [False, False]
    if a != b:
        won = 0 if BEATS[a] == b else 1
        meta["score"][won] += 1
        if meta["score"][won] == RPS_TARGET:
            meta |= {"state": "done", "winner": meta["players"][won]}


@api.post("/messages/{message_id}/rematch")
async def rematch(message_id: int, me: Me):
    m, ch, meta = _load(message_id, me["id"])
    if me["id"] not in meta["players"]:
        fail(403, "Bu oyunda değilsin.")
    if meta["state"] != "done":
        fail(409, "Oyun daha bitmedi.")
    # İki oyuncu da rövanşa basarsa ikincisi ilk açılan oyuna gider
    if meta.get("rematch") and (existing := db.one("SELECT * FROM messages WHERE id=?", meta["rematch"])):
        return views.message(existing)
    players = meta["players"][::-1]
    if not all(core.can_view(ch, p) for p in players):
        fail(409, "Rakibin artık burada değil.")
    messages.gate(ch["id"], me["id"])
    msg = _start(ch, me, meta["game"], players)
    _save(ch, m, meta | {"rematch": msg["id"]})
    return msg
