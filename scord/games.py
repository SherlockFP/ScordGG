"""Sohbet içi oyunlar. Hamleleri yalnızca sunucu işler; durum mesajın meta alanında yaşar."""
import json
from typing import Literal

from fastapi import APIRouter, Request
from pydantic import BaseModel

from . import chess, core, db, hub, messages, progress, referee, social, tavla, views
from .core import Me, fail, limit

api = APIRouter(prefix="/api")

NAMES = {"xox": "XOX", "connect4": "Dörtle", "rps": "Taş, kağıt, makas", "satranc": "Satranç", "tavla": "Tavla"}
GRID = {"xox": (3, 3, 3), "connect4": (7, 6, 4)}  # sütun, satır, yan yana gereken
BEATS = {"tas": "makas", "kagit": "tas", "makas": "kagit"}
RPS_TARGET = 3
ENGINES = {"satranc": chess, "tavla": tavla}  # kendi dosyasında kuralı olanlar: begin, move, end, timeout
finished = []  # oyun bitince çağrılır: fn(kanal, mesaj kimliği, meta)
changed = []  # oyun kurulunca ve durumu her değişince çağrılır: fn(kanal, mesaj kimliği, meta)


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


def _start(ch, me, game: str, players: list, options: dict | None = None, thread=None) -> dict:
    """options: minutes (kişi başına saat), target (tavlada kaça oynanır), cup ve pace (turnuva maçı)."""
    ready, options = None not in players, options or {}
    meta = {"game": game, "players": players, "state": "playing" if ready else "waiting", "winner": None, "turn": None}
    if hub.bots.keys() & players:
        meta["bot"] = True  # rozet, görev ve özet saymaz
    if "cup" in options:
        meta["legacy_author"] = "Turnuva"  # yazarı yoktur: oyuncu kendi maçını silip sonucu bozamasın
    if game in GRID:
        w, h, _ = GRID[game]
        meta["board"] = [None] * (w * h)
    elif game == "rps":
        meta |= {"board": [], "chosen": [False, False], "score": [0, 0], "rounds": []}
    else:
        meta |= {"options": {k: options[k] for k in (("minutes", "target") if game == "tavla" else ("minutes",)) if options.get(k)}, "pace": referee.IDLE}
    meta |= {k: options[k] for k in ("cup", "pace") if k in options}
    if ready:
        _begin(meta)
    msg = messages.create(ch, me["id"], f"{NAMES[game]} oyunu", "game", meta, thread_id=thread)
    if meta.get("deadline"):
        referee.due[msg["id"]] = meta["deadline"]
    for p in players if "cup" not in meta else ():  # turnuva kendisi haber verir
        _notify(p, me["id"], msg["channel_id"], msg["id"], game)
    for fn in changed:
        fn(ch, msg["id"], meta)
    return msg


def _begin(meta: dict, mid: int = 0):
    """İki oyuncu da belli: taşlar dizilir, ilk sıra ve süre kurulur."""
    if engine := ENGINES.get(meta["game"]):
        if minutes := meta["options"].get("minutes"):
            meta["clock"] = [minutes * referee.MINUTE] * 2
        engine.begin(meta, meta["options"])
    elif meta["game"] in GRID:
        meta["turn"] = meta["players"][0]
    referee.arm(mid, meta)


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
    referee.arm(m["id"], meta)
    msg = _write(ch, m, meta)
    for fn in changed:
        fn(ch, m["id"], meta)
    return msg


def _write(ch, m, meta) -> dict:
    db.update("messages", m["id"], meta=json.dumps(meta, ensure_ascii=False))
    return messages.publish_update(ch, m["id"])


class NewGame(BaseModel):
    game: Literal["xox", "connect4", "rps", "satranc", "tavla"]
    opponent: int | None = None
    minutes: Literal[0, 3, 5, 10] = 0
    target: Literal[1, 3, 5] = 1


@api.post("/channels/{channel_id}/games")
async def new_game(channel_id: int, body: NewGame, me: Me):
    ch, _ = messages.gate(channel_id, me["id"])
    if body.opponent == me["id"]:
        fail(422, "Kendine karşı oynayamazsın.")
    if body.opponent in hub.bots and ch["server_id"] not in hub.demo:
        fail(422, "Botlar yalnızca demo sunucularında oynar.")
    if body.opponent and (not core.can_view(ch, body.opponent) or core.blocked_between(me["id"], body.opponent)):
        fail(422, "Bu kişi burada oynayamaz.")
    return _start(ch, me, body.game, [me["id"], body.opponent or None], body.model_dump())


@api.post("/messages/{message_id}/join")
async def join(message_id: int, me: Me):
    return sit(message_id, me["id"])


def sit(message_id: int, uid: int) -> dict:
    """Boş yere oturur. Botlar da (bots.py) buradan girer."""
    m, ch, meta = _load(message_id, uid)
    core.channel(ch["id"], uid, core.SEND)
    if uid in meta["players"]:
        fail(409, "Zaten bu oyundasın.")
    if meta["state"] != "waiting":
        fail(409, "Bu oyuna başkası katıldı.")
    meta["players"][1] = uid
    meta["state"] = "playing"
    if uid in hub.bots:
        meta["bot"] = True
    _begin(meta, m["id"])
    msg = _save(ch, m, meta)
    _notify(meta["players"][0], uid, ch["id"], m["id"], meta["game"], joined=True)
    return msg


class Move(BaseModel):
    move: int | str


@api.post("/messages/{message_id}/move")
async def move(message_id: int, body: Move, me: Me):
    return make_move(message_id, me["id"], body.move)


def make_move(message_id: int, uid: int, what) -> dict:
    """Kişinin ve botun tek hamle yolu."""
    m, ch, meta = _load(message_id, uid)
    if uid not in meta["players"]:
        fail(403, "Bu oyunda değilsin.")
    if meta["state"] != "playing":
        fail(409, "Oyun henüz başlamadı." if meta["state"] == "waiting" else "Bu oyun bitti.")
    limit(f"move:{uid}", 30, 10)
    side = meta["players"].index(uid)
    if (meta.get("deadline") or core.now()) < core.now():  # hakem henüz uğramadı
        expire(m["id"])
        fail(409, "Süre doldu.")
    referee.charge(meta)
    if what == "pes" and (meta["game"] in ENGINES or meta.get("cup")):
        meta |= _lost(meta, side, "pes")
    elif engine := ENGINES.get(meta["game"]):
        engine.move(meta, side, what)
    else:
        (_grid_move if meta["game"] in GRID else _rps_move)(meta, side, what)
    return settle(ch, m, meta)


def _lost(meta: dict, side: int, reason: str) -> dict:
    return {"state": "done", "turn": None, "legal": [], "offer": None, "reason": reason, "winner": meta["players"][1 - side]}


def forfeit(mid: int, uid: int | None = None):
    """Turnuvadan çekilenin açık maçını bitirir; uid yoksa turnuva kapanmıştır, maç sonuçsuz kalır."""
    m = db.one("SELECT * FROM messages WHERE id=?", mid)
    meta = json.loads(m["meta"]) if m else {}
    if meta.get("state") == "playing":
        settle(db.one("SELECT * FROM channels WHERE id=?", m["channel_id"]), m, meta | (_lost(meta, meta["players"].index(uid), "terk") if uid else {"state": "cancelled", "turn": None, "legal": [], "reason": "terk"}))


def settle(ch, m, meta: dict) -> dict:
    """Yeni durumu yazar; oyun bittiyse rozete ve turnuvaya haber verir."""
    msg = _save(ch, m, meta)
    if meta["state"] in ("done", "cancelled"):
        if meta["state"] == "done" and meta["winner"] != "draw" and not meta.get("bot"):
            progress.check(meta["winner"], "galip")
        for fn in finished:
            fn(ch, m["id"], meta)
    return msg


def expire(mid: int):
    """Süresi dolan oyun: bekleten kaybeder. Hiç başlamamış dostluk oyunu ve iki tarafın da gelmediği maç sonuçsuz kapanır."""
    found = referee.load(mid)
    if not found or not (ch := db.one("SELECT * FROM channels WHERE id=?", found[0]["channel_id"])):
        return
    m, meta = found
    late = referee.waiting(meta)
    if len(late) > 1 or not meta.get("cup") and meta["ply"] < 2:
        meta |= {"state": "cancelled", "turn": None, "legal": [], "reason": "terk"}
    elif referee.running(meta):
        meta["clock"][late[0]] = 0
        ENGINES[meta["game"]].timeout(meta, late[0])
    else:
        meta |= _lost(meta, late[0], "terk")
    settle(ch, m, meta)


referee.expired = expire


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
async def rematch(message_id: int, me: Me, request: Request):
    m, ch, meta = _load(message_id, me["id"])
    request.state.bot_game = bool(meta.get("bot"))
    if me["id"] not in meta["players"]:
        fail(403, "Bu oyunda değilsin.")
    if meta["state"] not in ("done", "cancelled"):
        fail(409, "Oyun daha bitmedi.")
    if meta.get("cup"):
        fail(409, "Turnuva maçının rövanşı olmaz.")
    # İki oyuncu da rövanşa basarsa ikincisi ilk açılan oyuna gider
    if meta.get("rematch") and (existing := db.one("SELECT * FROM messages WHERE id=?", meta["rematch"])):
        return views.message(existing)
    players = meta["players"][::-1]
    if not all(core.can_view(ch, p) for p in players):
        fail(409, "Rakibin artık burada değil.")
    messages.gate(ch["id"], me["id"])
    msg = _start(ch, me, meta["game"], players, meta.get("options"))
    _write(ch, m, meta | {"rematch": msg["id"]})
    return msg
