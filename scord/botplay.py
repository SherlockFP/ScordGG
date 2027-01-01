"""Bot rakipler: veritabanı ve ağ bilmez, oyunun meta alanından tek hamle seçer. Kurallar oyunun kendi dosyasındadır (games, chess, tavla).
Bilerek kusurludur: iyi oynayan kişi yener. choose() üreteçtir, uzun hesapta arada yield eder; döngü hiçbir dilimde birkaç milisaniyeden çok beklemez."""
import random

from . import chess, games, tavla

WORTH = {"p": 100, "n": 310, "b": 325, "r": 500, "q": 900, "k": 20000, " ": 0}


def choose(meta: dict, side: int, rng=random):
    """Hamleyi StopIteration değeriyle döndürür: move = yield from choose(...)"""
    game = meta["game"]
    if game == "satranc":
        return (yield from _chess(meta, side, rng))
    if game == "tavla":
        return _tavla(meta, side, rng) if meta["left"] else "zar"
    if game == "rps":
        return rng.choice(tuple(games.BEATS))  # rakibin gizli seçimine bakmaz
    return (yield from _grid(meta, side, rng))


# ── XOX ve Dörtle ──
def _spots(board, game) -> dict[int, int]:
    """hamle → taşın düşeceği hücre"""
    if game == "xox":
        return {i: i for i, v in enumerate(board) if v is None}
    return {c: next(i for i in range(35 + c, -1, -7) if board[i] is None) for c in range(7) if board[c] is None}


def _wins(board, game, side) -> list[int]:
    out = []
    for move, at in _spots(board, game).items():
        board[at] = side
        if games.winning_line(board, *games.GRID[game], at):
            out.append(move)
        board[at] = None
    return out


def _grid(meta, side, rng):
    game, board = meta["game"], meta["board"][:]
    sharp = rng.random() > (.18 if game == "xox" else .1)  # arada bir tehdidi görmez
    if sharp:
        if found := _wins(board, game, side) or _wins(board, game, 1 - side):
            return rng.choice(found)
    score = {}
    for move, at in _spots(board, game).items():
        board[at] = side
        if game == "xox":
            score[move] = (1.5 if at == 4 else 1 if at % 2 == 0 else .4) + len(_wins(board, game, side)) * 2
        else:
            threats, danger = len(_wins(board, game, side)), len(_wins(board, game, 1 - side))
            score[move] = 3 - abs(move - 3) + min(threats, 2) * 6 - bool(danger) * 40 * sharp - (danger > 1) * 20
            yield
        score[move] += rng.random() * 1.6
        board[at] = None
    return max(score, key=score.get)


# ── Satranç ── kendi hamlesi, rakibin en iyi cevabı ve aynı karede geri alma
def _seat(piece: str, at: int, late: bool) -> float:
    """Taşın durduğu yerin küçük değeri."""
    x, y, kind = at % 8, at // 8, piece.lower()
    middle = 3.5 - max(abs(x - 3.5), abs(y - 3.5))
    row = 7 - y if piece.isupper() else y  # kendi tarafından uzaklık
    if kind == "p":
        return row * (9 if late else 3) + (middle * 7 if x in (2, 3, 4, 5) else 0)
    if kind == "k":
        return middle * 9 if late else -row * 12 + (12 if x in (1, 2, 6) else 0)
    return middle * (9 if kind in "nb" else 2) - (14 if kind in "nb" and row == 0 else 0)


def material(p: chess.Position) -> int:
    """Beyazın üstünlüğü."""
    return sum(WORTH[c.lower()] * (1 if c.isupper() else -1) for c in p.cells if c not in " Kk")


def _gain(p: chess.Position, m: tuple, late: bool) -> float:
    a, b, q = m
    piece, taken = p.cells[a], p.cells[b]
    gain = WORTH[taken.lower()] + _seat(piece, b, late) - _seat(piece, a, late)
    if piece in "Pp" and b == p.ep:
        gain += 100
    if piece in "Kk" and abs(a - b) == 2:
        gain += 40
    return gain + (WORTH[q] - 100 if q else 0)


def _chess(meta, side, rng):
    p = chess.Position(meta["fen"])
    ahead = material(p) * (1 if p.white else -1)
    late = sum(WORTH[c.lower()] for c in p.cells if c not in " KkPp") < 2600
    best, seen = [], meta["moves"]
    for text in meta["legal"]:
        m = (chess.square(text[:2]), chess.square(text[2:4]), text[4:])
        n, gain = p.play(*m), _gain(p, m, late)
        worst = -1e9
        for r in n._pseudo():
            if n.cells[r[1]] in "Kk":
                continue
            hit = _gain(n, r, late)
            if n.cells[r[1]] != " " and hit > worst:  # yenilen taş korunuyorsa geri alınır
                taker = n.cells[r[0]].lower()
                if WORTH[taker] > 100 and n.play(*r).attacked(r[1], p.white):
                    hit -= WORTH[taker]
            worst = max(worst, hit)
        if n.check():
            gain += 15
            if not n.legal():
                return text
        elif worst == -1e9:
            worst = 0
        if not n.check() and len(n.cells) - n.cells.count(" ") < 8 and not n.legal():  # pat: öndeyken kaçın
            worst = ahead
        if len(seen) > 3 and text[:2] == seen[-2][2:4] and text[2:4] == seen[-2][:2]:
            gain -= 25  # aynı taşı ileri geri oynatıp durma
        best.append((gain - worst + rng.gauss(0, 22), text))
        yield
    best.sort(reverse=True)
    return best[min(len(best) - 1, rng.choice((1, 1, 2)))][1] if rng.random() < .1 else best[0][1]  # ara sıra ikinci, üçüncü iyi


def gives_up(meta: dict, side: int) -> bool:
    """Umutsuz satranç konumu: uzatıp kişiyi bekletmez."""
    if meta["game"] != "satranc" or meta["ply"] < 30:
        return False
    return material(chess.Position(meta["fen"])) * (-1 if side else 1) < -1400


def takes_draw(meta: dict, side: int) -> bool:
    return meta["ply"] >= 20 and material(chess.Position(meta["fen"])) * (-1 if side else 1) < 150


# ── Tavla ── her adım ayrı seçilir
def _tavla(meta, side, rng) -> str:
    sign, best = 1 if side == 0 else -1, None
    for a, b, _ in tavla.legal(meta["points"], meta["bar"], side, meta["left"]):
        points, bars, hit = tavla.step(meta["points"], meta["bar"], side, a, b)
        score = 14 * hit + 9 * (b is None) + rng.random() * 3
        foes = [i for i in range(24) if points[i] * sign < 0] + ([-1 if side == 0 else 24] if bars[1 - side] else [])
        for i, n in enumerate(points):
            if n * sign == 1:  # açık pul: önünde rakip varsa vurulabilir
                near = sum(0 < (i - f) * sign < 12 for f in foes)
                road = (i + 1 if side else 24 - i) / 24
                score -= near * (2 + 6 * road)
            elif n * sign > 1:
                inner = i < 6 if side == 0 else i > 17
                score += 3 + 3 * inner - max(0, n * sign - 4)
        if best is None or score > best[0]:
            best = score, tavla.text(a, b)
    return best[1]
