"""Satranç kuralları. Veritabanı ve ağ bilmez: konum FEN metnidir, hamle "e2e4" ya da "e7e8q" biçimindedir.
Kare numarası FEN sırasındadır: 0 = a8, 63 = h1."""
from .core import fail

START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"
STEPS = {"n": ((1, 2), (2, 1), (2, -1), (1, -2), (-1, -2), (-2, -1), (-2, 1), (-1, 2)),
         "b": ((1, 1), (1, -1), (-1, 1), (-1, -1)), "r": ((1, 0), (-1, 0), (0, 1), (0, -1))}
STEPS["q"] = STEPS["k"] = STEPS["b"] + STEPS["r"]


def _ray(sq: int, dx: int, dy: int, far: bool) -> tuple:
    x, y, out = sq % 8 + dx, sq // 8 + dy, []
    while 0 <= x < 8 and 0 <= y < 8:
        out.append(y * 8 + x)
        if not far:
            break
        x, y = x + dx, y + dy
    return tuple(out)


RAYS = {k: [tuple(r for dx, dy in STEPS[k] if (r := _ray(sq, dx, dy, k in "brq"))) for sq in range(64)] for k in STEPS}
# Piyonun vurduğu kareler: [beyaz mı][kare]
HITS = [[tuple(s for dx in (-1, 1) for s in _ray(sq, dx, dy, False)) for sq in range(64)] for dy in (1, -1)]
# Bu kareden çıkılınca ya da bu kareye girilince düşen rok hakları
RIGHTS = {60: "KQ", 63: "K", 56: "Q", 4: "kq", 7: "k", 0: "q"}


def name(sq: int) -> str:
    return "abcdefgh"[sq % 8] + str(8 - sq // 8)


def square(s: str) -> int:
    return (8 - int(s[1])) * 8 + "abcdefgh".index(s[0])


class Position:
    __slots__ = ("cells", "white", "castle", "ep", "half", "full")

    def __init__(self, fen: str = START):
        rows, turn, castle, ep, half, full = fen.split()
        self.cells = [p for c in rows if c != "/" for p in (" " * int(c) if c.isdigit() else c)]
        self.white, self.castle, self.half, self.full = turn == "w", castle.strip("-"), int(half), int(full)
        self.ep = -1 if ep == "-" else square(ep)

    def fen(self) -> str:
        rows = []
        for y in range(8):
            row, gap = "", 0
            for p in self.cells[y * 8:y * 8 + 8]:
                if p == " ":
                    gap += 1
                else:
                    row, gap = row + (str(gap) if gap else "") + p, 0
            rows.append(row + (str(gap) if gap else ""))
        return f"{'/'.join(rows)} {'w' if self.white else 'b'} {self.castle or '-'} {name(self.ep) if self.ep >= 0 else '-'} {self.half} {self.full}"

    def attacked(self, sq: int, by_white: bool) -> bool:
        cells, own = self.cells, (str.upper if by_white else str.lower)
        for k in "nk":
            p = own(k)
            if any(cells[r[0]] == p for r in RAYS[k][sq]):
                return True
        pawn, queen = own("p"), own("q")
        if any(cells[s] == pawn for s in HITS[not by_white][sq]):
            return True
        for k in "br":
            p = own(k)
            for ray in RAYS[k][sq]:
                for s in ray:
                    if (c := cells[s]) != " ":
                        if c == p or c == queen:
                            return True
                        break
        return False

    def check(self) -> bool:
        return self.attacked(self.cells.index("K" if self.white else "k"), not self.white)

    def _pseudo(self):
        cells, white = self.cells, self.white
        for a, p in enumerate(cells):
            if p == " " or p.isupper() != white:
                continue
            k = p.lower()
            if k != "p":
                for ray in RAYS[k][a]:
                    for b in ray:
                        if cells[b] == " ":
                            yield a, b, ""
                            continue
                        if cells[b].isupper() != white:
                            yield a, b, ""
                        break
                continue
            step, last, home = (-8, 0, 6) if white else (8, 7, 1)
            targets = [b for b in HITS[white][a] if b == self.ep or cells[b] != " " and cells[b].isupper() != white]
            if cells[a + step] == " ":
                targets.append(a + step)
                if a // 8 == home and cells[a + 2 * step] == " ":
                    targets.append(a + 2 * step)
            for b in targets:
                for q in "qrbn" if b // 8 == last else ("",):
                    yield a, b, q
        # Rok: aradaki kareler boş, şahın durduğu ve geçtiği kareler tehdit altında değil (vardığı kareye legal() bakar)
        king = 60 if white else 4
        for right, side in (("K", 1), ("Q", -1)):
            if (right if white else right.lower()) in self.castle and all(cells[king + side * i] == " " for i in range(1, 3 if side > 0 else 4)) \
                    and not self.attacked(king, not white) and not self.attacked(king + side, not white):
                yield king, king + 2 * side, ""

    def play(self, a: int, b: int, promote: str = "") -> "Position":
        """Hamleden sonraki konum. Kurala uygunluğuna bakmaz."""
        n = Position.__new__(Position)
        n.cells = cells = self.cells[:]
        p, white = cells[a], self.white
        n.half = 0 if p in "Pp" or cells[b] != " " else self.half + 1
        cells[a], cells[b], n.ep = " ", p, -1
        if p in "Pp":
            if b == self.ep:
                cells[b + (8 if white else -8)] = " "
            elif abs(a - b) == 16 and any(cells[s] == ("p" if white else "P") for s in HITS[white][(a + b) // 2]):
                n.ep = (a + b) // 2
            if promote:
                cells[b] = promote.upper() if white else promote
        elif p in "Kk" and abs(a - b) == 2:
            corner = b + 1 if b > a else b - 2
            cells[corner], cells[(a + b) // 2] = " ", cells[corner]
        lost = RIGHTS.get(a, "") + RIGHTS.get(b, "")
        n.castle = "".join(c for c in self.castle if c not in lost) if lost else self.castle
        n.white, n.full = not white, self.full + (not white)
        return n

    def legal(self) -> list[tuple]:
        out = []
        for m in self._pseudo():
            n = self.play(*m)
            if not n.attacked(n.cells.index("K" if self.white else "k"), n.white):
                out.append(m)
        return out

    def key(self) -> str:
        """Konum tekrarında aynı sayılanlar: taşlar, sıra, rok hakları ve gerçekten yapılabilecek geçerken alma."""
        ep = self.ep if self.ep >= 0 and any(b == self.ep and self.cells[a] in "Pp" for a, b, _ in self.legal()) else -1
        return f"{''.join(self.cells)}{self.white}{self.castle}{ep}"

    def dead(self) -> bool:
        """Mat kurulamayacak kadar az taş: yalnız şahlar, tek at, ya da hepsi aynı renk karedeki filler."""
        rest = [(p.lower(), (i % 8 + i // 8) % 2) for i, p in enumerate(self.cells) if p not in " Kk"]
        return not rest or len(rest) == 1 and rest[0][0] == "n" or all(p == "b" and c == rest[0][1] for p, c in rest)

    def san(self, a: int, b: int, promote: str = "") -> str:
        p, legal = self.cells[a], self.legal()
        after = self.play(a, b, promote)
        end = ("" if not after.check() else "+" if after.legal() else "#")
        if p in "Kk" and abs(a - b) == 2:
            return ("O-O" if b > a else "O-O-O") + end
        takes = self.cells[b] != " " or p in "Pp" and b == self.ep
        if p in "Pp":
            return (name(a)[0] + "x" if takes else "") + name(b) + ("=" + promote.upper() if promote else "") + end
        same = [s for s, t, _ in legal if t == b and s != a and self.cells[s] == p]
        here = name(a)
        which = "" if not same else here[0] if all(s % 8 != a % 8 for s in same) else here[1] if all(s // 8 != a // 8 for s in same) else here
        return p.upper() + which + ("x" if takes else "") + name(b) + end


def uci(m: tuple) -> str:
    return name(m[0]) + name(m[1]) + m[2]


# ── Oyun ── meta: {fen, moves: [uci], san: [..], legal: [uci], check, offer: taraf|null}; beyaz players[0]'dır
def begin(meta: dict, _=None):
    p = Position()
    meta |= {"fen": START, "moves": [], "san": [], "legal": [uci(m) for m in p.legal()], "check": False, "offer": None, "ply": 0, "turn": meta["players"][0]}


def move(meta: dict, side: int, what):
    mine = meta["turn"] == meta["players"][side]
    if what == "berabere":  # teklif; rakibin teklifi duruyorsa kabul
        if meta["offer"] == side:
            fail(409, "Teklifin duruyor, rakibini bekle.")
        if meta["offer"] is None:
            if meta.get("offered", [-9, -9])[side] > meta["ply"] - 6:
                fail(409, "Yeni teklif için birkaç hamle geçsin.")
            meta["offer"] = side
            meta.setdefault("offered", [-9, -9])[side] = meta["ply"]
            return
        return end(meta, None, "anlasma")
    if what == "ret":
        if meta["offer"] != 1 - side:
            fail(409, "Bekleyen bir teklif yok.")
        meta["offer"] = None
        return
    if not mine:
        fail(409, "Sıra rakibinde.")
    if what not in meta["legal"]:
        fail(422, "Bu hamle kurallara uymuyor.")
    p = Position(meta["fen"])
    m = (square(what[:2]), square(what[2:4]), what[4:])
    meta["san"].append(p.san(*m))
    meta["moves"].append(what)
    p = p.play(*m)
    legal = p.legal()
    meta |= {"fen": p.fen(), "check": p.check(), "legal": [uci(x) for x in legal], "ply": meta["ply"] + 1, "turn": meta["players"][1 - side]}
    if meta["offer"] == 1 - side:  # oynamak teklifi geri çevirir
        meta["offer"] = None
    if not legal:
        return end(meta, side, "mat") if meta["check"] else end(meta, None, "pat")
    if p.dead():
        end(meta, None, "malzeme")
    elif p.half >= 100:
        end(meta, None, "elli")
    elif p.half >= 8 and repeats(meta["moves"], p) >= 3:
        end(meta, None, "tekrar")


def repeats(moves: list[str], last: Position) -> int:
    """Son konum oyunda kaçıncı kez görüldü. Geri alınamaz hamleden öncesine bakmak gerekmez."""
    p, seen, target = Position(), 0, last.key()
    first = len(moves) - last.half
    for i, m in enumerate(moves):
        if i >= first and p.white == last.white:
            seen += p.key() == target
        p = p.play(square(m[:2]), square(m[2:4]), m[4:])
    return seen + 1


def end(meta: dict, side: int | None, reason: str):
    meta |= {"state": "done", "turn": None, "legal": [], "offer": None, "reason": reason, "winner": "draw" if side is None else meta["players"][side]}


def timeout(meta: dict, late: int):
    """Süresi biten kaybeder; rakibin mat edecek taşı yoksa berabere sayılır."""
    own = str.isupper if late else str.islower  # rakibin taşları
    bare = not any(own(p) and p not in "Kk" for p in Position(meta["fen"]).cells)
    end(meta, None if bare else 1 - late, "sure")
