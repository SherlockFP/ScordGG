"""Curcuna: 2-8 kişilik elindekini bitirme oyunu. Lobi, pencere, izleyici ve sonuç party.py'den gelir; eller yalnızca sahibine gönderilir.

Kart metni: takım harfi + değer. Takım: n nar, c çay, y yaprak, a ay. Değer: 1-9, d (Dur), o (Dön), i (İkram: +2).
Takımsızlar: "*h" (Harman: takım seç) ve "*k" (Kıyamet: takım seç, +4).
"""
import secrets

from . import party, progress
from .core import fail, limit, now
from .ws import on

SUITS, HAND = "ncya", 7
SECONDS = {"turn": 30, "away": 6, "lonely": 60, "over": 9}
GRACE = 1200  # ms: "tek kart" diyecek olana tanınan süre, bundan önce yakalanmaz
MAX_TURNS = 600  # bir elde; kimsenin bitiremediği el sonsuza dek sürmesin
DECK = [s + v for s in SUITS for v in "123456789doi" for _ in (0, 1)] + ["*h", "*k"] * 4


def worth(card: str) -> int:
    return 40 if card[0] == "*" else 20 if card[1] in "doi" else int(card[1])


def fits(card: str, top: str, suit: str, pending: int) -> bool:
    """İkramın üstüne İkram ya da Kıyamet, Kıyametin üstüne yalnızca Kıyamet konur."""
    if pending:
        return card == "*k" or card[1] == "i" and top[1] == "i"
    return card[0] in ("*", suit) or card[1] == top[1]


class Curcuna(party.Room):
    late = False

    def __init__(self, mid, meta):
        super().__init__(mid, meta)
        self.round = 0
        self.hands: dict[int, list[str]] = {}
        self.deck, self.pile = [], []
        self.suit, self.pending, self.way, self.now_up = "n", 0, 1, None
        self.drawn = None  # sıradakinin bu turda çektiği kart
        self.called: set[int] = set()  # "tek kart" diyenler
        self.risk: tuple[int, int] | None = None  # (kişi, an): söylemeden tek karta düşen
        self.missed: dict[int, int] = {}  # üst üste kaçırılan tur
        self.event, self.step, self.last = None, 0, None

    # ── El ──
    def advance(self):
        """Kartlar dağıtılır. Herkesin gelmesi beklenmez: gelmeyenin turu kendiliğinden geçer."""
        if not self.channel():
            return self.close()
        if len(self.players) < 2 or self.round >= self.meta["rounds"]:
            return self.finish()
        self.round += 1
        for p in self.players.values():
            p |= {"gained": 0, "done": False}
        deck = DECK[:]
        secrets.SystemRandom().shuffle(deck)
        self.hands = {p: [deck.pop() for _ in range(HAND)] for p in self.players}
        first = next(i for i in range(len(deck) - 1, -1, -1) if deck[i][1].isdigit())
        self.pile = [deck.pop(first)]
        self.deck, self.suit, self.pending, self.way = deck, self.pile[0][0], 0, 1
        self.called, self.risk, self.missed, self.turn, self.last = set(), None, {}, 0, None
        order = list(self.players)
        self.now_up = order[(self.round - 1) % len(order)]
        self.say("deal")
        self.begin_turn()

    def say(self, kind: str, uid: int | None = None, **more):
        """Son olay: istemci neyi canlandıracağını buradan bilir."""
        self.step += 1
        self.event = {"n": self.step, "kind": kind, "user": uid, **more}

    def begin_turn(self):
        self.turn += 1
        self.drawn = None
        if self.turn > MAX_TURNS:
            return self.over(None)
        here = self.here()
        if not here:  # pencere açık kimse yok: dönen olmazsa oyun kapanır
            self.enter("lonely", SECONDS["lonely"], self.finish)
            return self.sync()
        away = self.now_up not in here or self.missed.get(self.now_up, 0) >= 2
        self.enter("turn", SECONDS["away" if away else "turn"], self.skip_slow)
        self.sync()

    def skip_slow(self):
        uid = self.now_up
        self.missed[uid] = self.missed.get(uid, 0) + 1
        if self.drawn is None:
            self.take(uid, slow=True)
        if self.phase == "turn" and self.now_up == uid:
            self.pass_on()

    def after_me(self, steps=1):
        order = list(self.players)
        return order[(order.index(self.now_up) + self.way * steps) % len(order)]

    def pass_on(self, steps=1):
        self.now_up = self.after_me(steps)
        self.begin_turn()

    def pull(self, uid: int, count: int) -> list[str]:
        got = []
        for _ in range(count):
            if not self.deck:
                self.deck, self.pile = self.pile[:-1], self.pile[-1:]
                secrets.SystemRandom().shuffle(self.deck)
            if not self.deck:
                break  # bütün kartlar ellerde
            got.append(self.deck.pop())
        self.hands[uid] += got
        self.called.discard(uid)
        return got

    # ── Oyuncunun yaptıkları ──
    def play(self, uid: int, card: str, suit: str | None):
        self.mine(uid)
        hand = self.hands[uid]
        if card not in hand:
            fail(422, "Bu kart elinde yok.")
        if self.drawn is not None and card != self.drawn:
            fail(409, "Çektikten sonra yalnızca çektiğin kartı oynayabilirsin.")
        if not fits(card, self.pile[-1], self.suit, self.pending):
            fail(422, "Bu kart şimdi oynanmaz.")
        if card[0] == "*" and suit not in tuple(SUITS):
            fail(422, "Takım seç.")
        self.missed[uid] = 0
        hand.remove(card)
        self.pile.append(card)
        self.suit = suit if card[0] == "*" else card[0]
        self.pending += {"i": 2, "k": 4}.get(card[1], 0)
        self.risk = (uid, now()) if len(hand) == 1 and uid not in self.called else None
        self.say("play", uid, card=card)
        if not hand:
            return self.over(uid)
        if card[1] == "o" and len(self.players) > 2:
            self.way = -self.way
        self.pass_on(2 if card[1] == "d" or card[1] == "o" and len(self.players) == 2 else 1)

    def take(self, uid: int, slow=False):
        """Kart çeker; birikmiş ceza varsa hepsini alır ve sırası geçer."""
        self.mine(uid)
        if self.drawn is not None:
            fail(409, "Bu turda kart çektin.")
        if not slow:
            self.missed[uid] = 0
        self.risk = None
        punished = self.pending
        got = self.pull(uid, punished or 1)
        self.pending = 0
        self.say("take", uid, count=len(got), punished=bool(punished))
        if punished or not got or slow or not fits(got[0], self.pile[-1], self.suit, 0):
            return self.pass_on()
        self.drawn = got[0]
        self.sync()

    def mine(self, uid: int):
        if self.phase != "turn" or self.now_up != uid:
            fail(409, "Sıra sende değil.")

    def call(self, uid: int):
        """Tek karta inerken (sıra sendeyken iki kartla) ya da hemen ardından söylenir."""
        size = len(self.hands.get(uid, ()))
        if self.phase != "turn" or uid in self.called or not (size == 1 or size == 2 and self.now_up == uid):
            return
        self.called.add(uid)
        if self.risk and self.risk[0] == uid:
            self.risk = None
        self.say("call", uid)
        self.sync()

    def catch(self, uid: int):
        if self.phase != "turn" or not self.risk or self.risk[0] == uid or now() - self.risk[1] < GRACE:
            return
        slow, self.risk = self.risk[0], None
        got = self.pull(slow, 2)
        self.say("catch", slow, by=uid, count=len(got))
        self.sync()

    def over(self, winner: int | None):
        """El bitti: bitiren 100, ötekiler elindeki kart puanı kadar 50'den eksilerek alır."""
        self.last = {p: h[:] for p, h in self.hands.items()}
        for p, h in self.hands.items():
            self.award(p, 100 if p == winner else max(0, 50 - sum(map(worth, h))))
        self.risk, self.pending = None, 0
        if winner:
            self.players[winner]["done"] = True
        self.say("win", winner)
        self.enter("over", SECONDS["over"], self.advance)
        self.sync()

    def finish(self):
        """Yarım kalan elin puanı yoktur; tek başına birinci olan rozet sayımına girer."""
        top = sorted((p["score"] for p in self.players.values()), reverse=True)
        best = [u for u, p in self.players.items() if p["score"] == top[0]] if top and top[0] else []
        if len(best) == 1:
            self.meta["winner"] = best[0]
        super().finish()
        if len(best) == 1:
            progress.check(best[0], "galip")

    def missing(self, uid: int):
        """Kopanın turu kısalır, ayrılanın kartları desteye döner."""
        if uid in self.players or uid not in self.hands:
            if self.phase == "turn" and uid == self.now_up and uid not in self.here():
                turn = self.turn
                self.after(SECONDS["away"] * 2, lambda: self.turn == turn and uid not in self.here() and self.skip_slow())
            return
        order, was = list(self.hands), self.now_up
        self.deck[:0] = self.hands.pop(uid)
        self.risk = None if self.risk and self.risk[0] == uid else self.risk
        if len(self.players) < 2:
            return self.finish()
        if self.phase in ("turn", "lonely") and was == uid:  # sıra, ayrılanın ardındaki ilk oyuncuya geçer
            i = order.index(uid)
            self.now_up = order[(i + self.way) % len(order)]
            self.begin_turn()

    def back(self):
        if self.phase == "lonely" and self.here():
            self.begin_turn()

    def complete(self):
        pass

    def view(self, uid):
        mine = self.hands.get(uid, [])
        up = self.phase == "turn" and self.now_up == uid
        return {"round": self.round, "rounds": self.meta["rounds"], "counts": {p: len(h) for p, h in self.hands.items()}, "hand": mine,
                "can": [c for c in dict.fromkeys(mine) if up and (self.drawn in (None, c)) and fits(c, self.pile[-1], self.suit, self.pending)],
                "drawn": self.drawn if up else None, "up": self.now_up, "top": self.pile[-3:], "suit": self.suit, "pending": self.pending, "way": self.way,
                "deck": len(self.deck), "called": list(self.called), "risk": self.risk and self.risk[0], "event": self.event,
                "shown": self.last if self.phase == "over" else None}


party.KINDS["curcuna"], party.NAMES["curcuna"], party.SEATS["curcuna"] = Curcuna, "Curcuna", (2, 8)


def _room(c, d):
    limit(f"curcuna:{c.uid}", 20, 5)
    return party._playing(c, d, Curcuna)


@on("curcuna_play")
def curcuna_play(c, d):
    if room := _room(c, d):
        room.play(c.uid, str(d["card"]), d.get("suit"))


@on("curcuna_take")
def curcuna_take(c, d):
    if room := _room(c, d):
        room.take(c.uid)


@on("curcuna_pass")
def curcuna_pass(c, d):
    if room := _room(c, d):
        room.mine(c.uid)
        if room.drawn is None:
            fail(409, "Geçmeden önce kart çek.")
        room.pass_on()


@on("curcuna_call")
def curcuna_call(c, d):
    if room := _room(c, d):
        room.call(c.uid)


@on("curcuna_catch")
def curcuna_catch(c, d):
    if room := _room(c, d):
        room.catch(c.uid)
