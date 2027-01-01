"""Kanalda topluca oynanan oyunlar: Çiz Bakalım (`ciz`) ve bilgi yarışması (`bilgi`).

Lobi ve sonuç mesajın meta alanında, süren oyun bellekte (`rooms`) yaşar. Süreyi, puanı ve gizli bilgiyi yalnızca sunucu tutar;
her oyuncuya kendi görebileceği hal gönderilir.
"""
import asyncio
import json
import random
import re
import unicodedata
from pathlib import Path
from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel, Field

from . import core, db, hub, messages, views, ws
from .core import Me, fail, limit, now
from .ws import on

api = APIRouter(prefix="/api")

NAMES = {"ciz": "Çiz Bakalım", "bilgi": "Bilgi yarışması"}  # curcuna.py kendini ekler
SEATS = {"ciz": (2, 10), "bilgi": (1, 30)}  # en az, en çok oyuncu
SECONDS = {"ready": 5, "wait": 12, "choose": 15, "draw": 80, "drawn": 6, "away": 12, "question": 15, "answer": 6}
QUESTIONS = 10

DATA = Path(__file__).parent / "data"
WORDS = DATA.joinpath("ciz.txt").read_text("utf-8").split("\n")[:-1]
QUIZ = json.loads(DATA.joinpath("bilgi.json").read_text("utf-8"))  # {kategori: [[soru, doğru, yanlış, yanlış, yanlış]]}

rooms: dict[int, "Room"] = {}  # mesaj kimliği → süren oyun
_recent: dict[tuple, list] = {}  # (kanal, oyun) → son sorulanlar: art arda oyunlarda aynısı gelmesin


def pick(pool: list, count: int, key: tuple) -> list:
    old = _recent.setdefault(key, [])
    found = random.sample([x for x in pool if x not in old] if len(pool) - len(old) >= count else pool, count)
    _recent[key] = (old + found)[-(len(pool) * 3 // 4):]
    return found


def fold(s: str) -> str:
    """Büyük/küçük harf, Türkçe karakter ve noktalama farkını yok sayar: "ÇİÇEK" = "cicek"."""
    s = s.replace("İ", "i").replace("I", "ı").lower().replace("ı", "i")
    s = "".join(c for c in unicodedata.normalize("NFD", s) if not unicodedata.combining(c))
    return " ".join(re.findall(r"[a-z0-9]+", s))


def near(a: str, b: str) -> bool:
    """Bir harf (uzun sözcükte iki) eksik, fazla ya da yanlış; yan yana iki harfin yer değiştirmesi bir sayılır."""
    allowed = 2 if len(b) >= 8 else 1 if len(b) >= 4 else 0
    if abs(len(a) - len(b)) > allowed:
        return False
    before, row = [], list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        older, before, row = before, row, [i]
        for j, y in enumerate(b, 1):
            row.append(min(before[j] + 1, row[j - 1] + 1, before[j - 1] + (x != y)))
            if i > 1 and j > 1 and x == b[j - 2] and a[i - 2] == y:
                row[j] = min(row[j], older[j - 2] + 1)
    return row[-1] <= allowed


class Room:
    """Bir oyunun ortak yanı: oyuncular, bağlı pencereler, süreler, sonuç. Alt sınıflar next() ve view() verir."""
    late = True  # oyun sürerken de katılınır

    def __init__(self, mid: int, meta: dict):
        self.id, self.meta, self.game = mid, meta, meta["game"]
        self.players = {p: {"score": 0, "gained": 0, "done": False} for p in meta["players"]}
        self.conns: set[hub.Conn] = set()
        self.phase, self.turn, self.total, self.ends_at, self.waited = "ready", 0, 0, 0, False
        self.timers: list[asyncio.TimerHandle] = []

    # ── Süre ──
    def after(self, seconds: float, fn):
        self.timers.append(asyncio.get_running_loop().call_later(seconds, fn))

    def enter(self, phase: str, seconds: float, then):
        """Yeni evreye geçer; öncekinin bütün zamanlayıcıları düşer."""
        for t in self.timers:
            t.cancel()
        self.timers.clear()
        self.phase, self.total = phase, int(seconds * 1000)
        self.ends_at = now() + self.total
        self.after(seconds, then)

    def speed_points(self) -> int:
        return 100 + round(200 * max(0, self.ends_at - now()) / self.total)

    def award(self, uid: int, points: int):
        self.players[uid]["gained"] += points
        self.players[uid]["score"] += points

    # ── Yayın ──
    def channel(self):
        return db.one("SELECT c.* FROM messages m JOIN channels c ON c.id=m.channel_id WHERE m.id=?", self.id)

    def here(self) -> list[int]:
        """Oyun penceresi açık oyuncular, sıra düzeninde."""
        watching = {c.uid for c in self.conns}
        return [p for p in self.players if p in watching]

    def send(self, t: str, d, only=None, skip=None):
        """d: veri ya da fn(kişi) → veri. Kanalı artık göremeyenler izleyicilikten düşer."""
        ch = self.channel()
        if not ch:
            return self.close()
        lost = {c for c in self.conns if not core.can_view(ch, c.uid)}
        self.conns -= lost
        for c in list(self.conns):
            if c is not skip and (only is None or c.uid in only):
                c.send(t, d(c.uid) if callable(d) else d)
        for c in lost:
            self.missing(c.uid)

    def state(self, uid: int, full=False) -> dict:
        here = {c.uid for c in self.conns}
        d = {"message_id": self.id, "game": self.game, "phase": self.phase, "turn": self.turn, "host": self.meta["players"][0] if self.meta["players"] else None,
             "ends_at": self.ends_at, "total": self.total, "now": now(),
             "players": [{"id": p, "here": p in here, **v} for p, v in self.players.items()]} | self.view(uid)
        if full:
            d["users"] = [views.user(p) for p in self.players]
        return d

    def sync(self, full=False):
        self.send("party", lambda uid: self.state(uid, full))

    def chat(self, kind: str, uid: int, text: str = "", only=None):
        self.send("party_chat", {"message_id": self.id, "kind": kind, "user_id": uid, "text": text}, only)

    # ── Akış ──
    def advance(self):
        """Sıradaki tur. Yeterli oyuncu yoksa kopanların dönmesi bir kez beklenir."""
        if not self.channel():
            return self.close()
        if len(self.here()) < SEATS[self.game][0]:
            if self.waited:
                return self.finish()
            self.waited = True
            self.enter("wait", SECONDS["wait"], self.advance)
            return self.sync()
        self.waited = False
        for p in self.players.values():
            p |= {"gained": 0, "done": False}
        self.next()

    def finish(self):
        ranked = sorted(self.players, key=lambda p: -self.players[p]["score"])
        scores = [self.players[p]["score"] for p in ranked]
        played = bool(self.turn and any(scores))
        self.meta |= {"state": "done" if played else "cancelled",
                      "results": [{"id": p, "score": s, "rank": scores.index(s) + 1} for p, s in zip(ranked, scores)] if played else []}
        ch = self.channel()
        if ch:
            save(ch, self.id, self.meta)
            self.send("party", ended(self.id, self.meta))
        self.close()

    def close(self):
        for t in self.timers:
            t.cancel()
        rooms.pop(self.id, None)

    def back(self):
        """Biri pencereyi açtı: bekleyen oyun sürebilir."""
        if self.phase == "wait" and len(self.here()) >= SEATS[self.game][0]:
            self.advance()

    def gone(self, c):
        """Pencere kapandı ya da bağlantı koptu."""
        if c in self.conns:
            self.conns.discard(c)
            self.missing(c.uid)
            self.sync()

    def missing(self, uid: int):
        """Ayrılan beklenmez, kopanın dönmesi biraz beklenir; sonra kalanların hepsi bildiyse tur biter."""
        if uid not in self.players:
            return self.complete()
        turn = self.turn
        self.after(SECONDS["away"], lambda: self.turn == turn and self.complete())

    def next(self): raise NotImplementedError
    def view(self, uid: int) -> dict: raise NotImplementedError
    def complete(self): raise NotImplementedError


# ── Çiz Bakalım ───────────────────────────────────────────────────────────
WIDTH, HEIGHT, COLORS, BRUSHES = 1000, 750, 12, 4
MAX_OPS, MAX_POINTS = 600, 40_000


def clean_ops(raw) -> list:
    """Çizim komutları: ["s",renk,kalınlık,x,y,…] yeni çizgi · ["p",x,y,…] sürdür · ["f",renk,x,y] doldur · ["u"] geri al · ["c"] temizle"""
    if not isinstance(raw, list) or not 0 < len(raw) <= 40:
        raise ValueError
    for op in raw:
        if not isinstance(op, list) or not op or any(type(n) is not int for n in op[1:]):
            raise ValueError
        head = {"s": 2, "p": 0, "f": 1, "u": 0, "c": 0}[op[0]]
        points = op[1 + head:]
        if op[0] in ("s", "f") and not 0 <= op[1] < COLORS or op[0] == "s" and not 0 <= op[2] < BRUSHES:
            raise ValueError
        if len(points) % 2 or bool(points) != (op[0] in "spf") or op[0] == "f" and len(points) != 2:
            raise ValueError
        if any(not 0 <= n <= (HEIGHT if i % 2 else WIDTH) for i, n in enumerate(points)):
            raise ValueError
    return raw


class Draw(Room):
    def __init__(self, mid, meta):
        super().__init__(mid, meta)
        self.round, self.drawn, self.drawer = 1, set(), None
        self.word, self.choices, self.shown, self.ops, self.points, self.reason = "", [], set(), [], 0, ""

    def next(self):
        here = self.here()
        queue = [p for p in here if p not in self.drawn]
        if not queue:
            if self.round >= self.meta["rounds"]:
                return self.finish()
            self.round += 1
            self.drawn.clear()
            queue = here
        self.drawer, self.turn = queue[0], self.turn + 1
        self.drawn.add(self.drawer)
        self.word, self.ops, self.points, self.shown = "", [], 0, set()
        self.choices = pick(WORDS, 3, (self.channel()["id"], "ciz"))
        self.enter("choose", SECONDS["choose"], lambda: self.choose(random.randrange(3)))
        self.sync()

    def choose(self, i: int):
        self.word, self.choices = self.choices[i], []
        n = len(self.word.replace(" ", ""))
        hints = 1 if n <= 4 else 2 if n <= 7 else 3
        self.enter("draw", SECONDS["draw"], lambda: self.over("time"))
        for k in range(hints):  # sürenin %45'inden %85'ine yayılır
            self.after(SECONDS["draw"] * (.45 + .4 * k / max(1, hints - 1)), self.hint)
        if self.drawer not in self.here():  # seçerken koptu: evre değişince bekleme süresi de düşmüştü
            self.missing(self.drawer)
        self.sync()

    def hint(self):
        self.shown.add(random.choice([i for i, c in enumerate(self.word) if c != " " and i not in self.shown]))
        self.sync()

    def over(self, reason: str):
        """Tur bitti. reason: time | all | left"""
        others = [p for p in self.players if p != self.drawer]
        right = sum(self.players[p]["done"] for p in others)
        if right and self.drawer in self.players:
            self.award(self.drawer, round(150 * right / len(others)))
        self.reason = reason
        self.enter("drawn", SECONDS["drawn"], self.advance)
        self.sync()

    def complete(self):
        others = [p for p in self.here() if p != self.drawer]
        if self.phase == "draw" and others and all(self.players[p]["done"] for p in others):
            self.over("all")

    def missing(self, uid):
        if uid == self.drawer and self.phase in ("choose", "draw") and uid not in self.here():
            turn = self.turn
            if uid not in self.players:
                return self.over("left")
            self.after(SECONDS["away"], lambda: self.turn == turn and uid not in self.here() and self.over("left"))
        else:
            super().missing(uid)

    def view(self, uid):
        hidden = self.phase in ("choose", "draw") and uid != self.drawer and not self.players.get(uid, {}).get("done")
        return {"round": self.round, "rounds": self.meta["rounds"], "drawer": self.drawer, "reason": self.reason if self.phase == "drawn" else "",
                "word": None if hidden else self.word or None, "choices": self.choices if uid == self.drawer else [],
                "mask": [c if c == " " or i in self.shown else "" for i, c in enumerate(self.word)] if self.phase == "draw" else []}

    def draw(self, c, ops: list):
        if self.phase != "draw" or c.uid != self.drawer:
            return  # tur bittiği anda yolda olan son çizgi
        for op in ops:
            if op[0] == "c":
                self.ops, self.points = [], 0
            elif op[0] == "u":
                self.ops[-1:] = []
            elif op[0] == "p":
                if self.ops and self.ops[-1][0] == "s":
                    self.ops[-1] += op[1:]
            else:
                self.ops.append(list(op))
            self.points += len(op)
        if len(self.ops) > MAX_OPS or self.points > MAX_POINTS:
            self.ops, self.points, ops = [], 0, [["c"]]
            c = None  # çizen de temizlensin
        self.send("party_draw", {"message_id": self.id, "turn": self.turn, "ops": ops}, skip=c)

    def guess(self, uid: int, text: str):
        me = self.players[uid]
        if self.phase != "draw":
            return self.chat("guess", uid, text)
        if uid == self.drawer:
            fail(403, "Çizerken yazamazsın.")
        if me["done"]:  # bilenler kendi aralarında konuşur, sözcük sızmaz
            return self.chat("inner", uid, text, {p for p, v in self.players.items() if v["done"]} | {self.drawer})
        word, said = fold(self.word), fold(text)
        if f" {word} " in f" {said} ":
            me["done"] = True
            self.award(uid, self.speed_points())
            self.chat("correct", uid)
            self.complete()
            return self.phase == "draw" and self.sync()
        self.chat("guess", uid, text)
        if near(said, word):
            self.chat("close", uid, text, {uid})


# ── Bilgi yarışması ───────────────────────────────────────────────────────
class Quiz(Room):
    def __init__(self, mid, meta):
        super().__init__(mid, meta)
        category = meta["category"]
        pool = [(category, *q) for q in QUIZ[category]] if category else [(c, *q) for c, qs in QUIZ.items() for q in qs]
        self.questions = pick(pool, QUESTIONS, (self.channel()["id"], "bilgi", category))
        self.options, self.answer, self.picks = [], None, {}

    def next(self):
        if self.turn == len(self.questions):
            return self.finish()
        right = self.questions[self.turn][2]
        self.options = random.sample(self.questions[self.turn][2:], 4)
        self.answer, self.picks, self.turn = self.options.index(right), {}, self.turn + 1
        self.enter("question", SECONDS["question"], self.reveal)
        self.sync()

    def reveal(self):
        self.enter("answer", SECONDS["answer"], self.advance)
        self.sync()

    def complete(self):
        if self.phase == "question" and self.here() and all(p in self.picks for p in self.here()):
            self.reveal()

    def choose(self, uid: int, turn: int, i: int):
        if self.phase != "question" or turn != self.turn or uid in self.picks:
            return
        self.picks[uid] = i
        self.players[uid]["done"] = True
        if i == self.answer:
            self.award(uid, self.speed_points())
        self.complete()
        if self.phase == "question":
            self.sync()

    def view(self, uid):
        d = {"rounds": len(self.questions), "picked": self.picks.get(uid), "answered": len(self.picks)}
        if self.phase in ("question", "answer"):
            category, text = self.questions[self.turn - 1][:2]
            d["question"] = {"category": category, "text": text, "options": self.options}
        if self.phase == "answer":
            d |= {"answer": self.answer, "counts": [list(self.picks.values()).count(i) for i in range(4)]}
        return d

    def state(self, uid, full=False):
        d = super().state(uid, full)
        if self.phase == "question":  # doğru bilenin puanı, süre bitmeden yanıtı ele verir
            for p in d["players"]:
                p["score"] -= p["gained"]
                p["gained"] = 0
        return d


KINDS = {"ciz": Draw, "bilgi": Quiz}


# ── Lobi ──────────────────────────────────────────────────────────────────
def save(ch, mid: int, meta: dict) -> dict:
    db.update("messages", mid, meta=json.dumps(meta, ensure_ascii=False))
    return messages.publish_update(ch, mid)


def load(message_id: int, uid: int, bit: int = 0):
    m, ch, _ = messages.find(message_id, uid)
    meta = json.loads(m["meta"])
    if m["kind"] != "game" or meta["game"] not in NAMES:
        fail(422, "Bu mesaj topluca oynanan bir oyun değil.")
    if bit:
        core.channel(ch["id"], uid, bit)
    return ch, meta


def ended(mid: int, meta: dict) -> dict:
    return {"message_id": mid, "game": meta["game"], "phase": meta["state"], "results": meta.get("results", []),
            "users": [views.user(r["id"]) for r in meta.get("results", [])]}


def open_lobby(ch, uid: int, game: str, rounds: int, category: str | None) -> dict:
    meta = {"game": game, "players": [uid], "state": "waiting"} | ({"rounds": rounds} if game != "bilgi" else {"category": category})
    return messages.create(ch, uid, f"{NAMES[game]} oyunu", "game", meta)


class NewParty(BaseModel):
    game: Literal["ciz", "bilgi", "curcuna"]
    rounds: int = Field(2, ge=1, le=5)
    category: str | None = None


@api.get("/party/categories")
async def categories(me: Me):
    return list(QUIZ)


@api.post("/channels/{channel_id}/party")
async def new_party(channel_id: int, body: NewParty, me: Me):
    if body.category and body.category not in QUIZ:
        fail(422, "Böyle bir kategori yok.")
    ch, _ = messages.gate(channel_id, me["id"])
    return open_lobby(ch, me["id"], body.game, body.rounds, body.category or None)


@api.post("/messages/{message_id}/party/join")
async def join(message_id: int, me: Me):
    ch, meta = load(message_id, me["id"], core.SEND)
    uid, room = me["id"], rooms.get(message_id)
    if meta["state"] not in ("waiting", "playing"):
        fail(409, "Bu oyun bitti.")
    if uid in meta["players"]:
        fail(409, "Zaten bu oyundasın.")
    if len(meta["players"]) >= SEATS[meta["game"]][1]:
        fail(409, "Oyunda boş yer kalmadı.")
    if room and not room.late:
        fail(409, "Bu oyun başladı, bir sonrakine katılabilirsin.")
    limit(f"party:{uid}", 12, 60)
    meta["players"].append(uid)
    if room:
        room.meta = meta
        room.players[uid] = {"score": 0, "gained": 0, "done": False}
        room.chat("join", uid)
        room.sync(full=True)
    return save(ch, message_id, meta)


@api.post("/messages/{message_id}/party/leave")
async def leave(message_id: int, me: Me):
    ch, meta = load(message_id, me["id"])
    uid, room = me["id"], rooms.get(message_id)
    if uid not in meta["players"] or meta["state"] not in ("waiting", "playing"):
        fail(409, "Bu oyunda değilsin.")
    meta["players"].remove(uid)
    if not meta["players"]:
        meta |= {"state": "cancelled", "results": []}
    msg = save(ch, message_id, meta)
    if room:
        room.meta = meta
        room.chat("leave", uid)
        room.players.pop(uid)
        if not room.players:
            room.send("party", ended(message_id, meta))
            room.close()
        else:
            room.missing(uid)
            room.sync()
    return msg


@api.post("/messages/{message_id}/party/start")
async def start(message_id: int, me: Me):
    ch, meta = load(message_id, me["id"], core.SEND)
    if meta["state"] != "waiting":
        fail(409, "Bu oyun zaten başladı.")
    if meta["players"][:1] != [me["id"]]:
        fail(403, "Oyunu yalnızca kuran kişi başlatabilir.")
    meta["players"] = [p for p in meta["players"] if core.can_view(ch, p)]
    least = SEATS[meta["game"]][0]
    if len(meta["players"]) < least:
        fail(409, f"Başlamak için en az {least} oyuncu gerekli.")
    meta["state"] = "playing"
    room = rooms[message_id] = KINDS[meta["game"]](message_id, meta)
    room.enter("ready", SECONDS["ready"], room.advance)
    msg = save(ch, message_id, meta)
    hub.push(meta["players"], "party_start", {"message_id": message_id, "channel_id": ch["id"], "game": meta["game"], "by": views.user(me["id"])})
    return msg


@api.post("/messages/{message_id}/party/again")
async def again(message_id: int, me: Me):
    """Aynı ayarlarla yeni lobi; başkası açtıysa onu döndürür."""
    ch, meta = load(message_id, me["id"], core.SEND)
    if meta["state"] not in ("done", "cancelled"):
        fail(409, "Oyun daha bitmedi.")
    if meta.get("rematch") and (row := db.one("SELECT * FROM messages WHERE id=?", meta["rematch"])):
        return views.message(row)
    messages.gate(ch["id"], me["id"])
    msg = open_lobby(ch, me["id"], meta["game"], meta.get("rounds", 2), meta.get("category"))
    save(ch, message_id, meta | {"rematch": msg["id"]})
    return msg


# ── Canlı oyun ────────────────────────────────────────────────────────────
@on("party_open")
def party_open(c, d):
    mid = int(d["message_id"])
    _, meta = load(mid, c.uid)
    room = rooms.get(mid)
    for r in list(rooms.values()):  # bir pencere tek oyunu izler
        if r is not room:
            r.gone(c)
    if not room:
        return c.send("party", ended(mid, meta))
    new = c not in room.conns
    room.conns.add(c)
    room.back()
    if mid not in rooms:
        return
    c.send("party", room.state(c.uid, full=True) | {"ops": getattr(room, "ops", [])})
    if new:
        room.send("party", room.state, skip=c)


@on("party_close")
def party_close(c, d):
    _closed(c)


def _closed(c):
    for r in list(rooms.values()):
        r.gone(c)


ws.closers.append(_closed)


def _playing(c, d, kind):
    """Oyuncunun süren oyunu; izleyici ya da kanalda susturulmuş kişi oynayamaz. Oyun az önce bittiyse None."""
    room = rooms.get(int(d["message_id"]))
    if not room or not isinstance(room, kind):
        return None
    ch = room.channel()
    if not ch:
        return room.close()
    core.channel(ch["id"], c.uid, core.SEND)
    if c.uid not in room.players:
        fail(403, "Bu oyunda değilsin.")
    return room


@on("party_pick")
def party_pick(c, d):
    room, i = _playing(c, d, Draw), int(d["index"])
    if room and room.phase == "choose" and room.drawer == c.uid and 0 <= i < 3:
        room.choose(i)


@on("party_draw")
def party_draw(c, d):
    ops = clean_ops(d["ops"])
    if (room := _playing(c, d, Draw)) and d.get("turn") == room.turn:
        room.draw(c, ops)


@on("party_guess")
def party_guess(c, d):
    text = core.text(d["text"], 60, "Tahmin")
    if room := _playing(c, d, Draw):
        limit(f"guess:{c.uid}", 8, 6)
        room.guess(c.uid, text)


@on("party_answer")
def party_answer(c, d):
    i = int(d["index"])
    if 0 <= i < 4 and (room := _playing(c, d, Quiz)):
        room.choose(c.uid, int(d["turn"]), i)


def recover():
    """Sunucu yeniden başlayınca bellekteki oyunlar yiter; kartları "sürüyor" diye kalmasın."""
    db.run("""UPDATE messages SET meta=json_set(meta, '$.state', 'cancelled', '$.results', json('[]'))
              WHERE kind='game' AND json_extract(meta, '$.state')='playing' AND json_extract(meta, '$.game') IN ('ciz', 'bilgi', 'curcuna')""")
