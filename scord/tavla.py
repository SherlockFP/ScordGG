"""Tavla kuralları. Veritabanı ve ağ bilmez; zarı burada sunucu atar.
24 hane: artı sayılar players[0]'ın, eksiler players[1]'in pulları. İlki 23'ten 0'a, ikincisi 0'dan 23'e yürür; evleri son altı hanedir.
Adım metni "12/7", "bar/20", "3/off" biçimindedir. Kendi evinde vur-kaç yasağı gibi yöresel kurallar uygulanmaz."""
import secrets

from .core import fail

SETUP = [-2, 0, 0, 0, 0, 5, 0, 3, 0, 0, 0, -5, 5, 0, 0, 0, -3, 0, -5, 0, 0, 0, 0, 2]


def roll() -> int:
    return secrets.randbelow(6) + 1


def singles(points, bar: int, side: int, die: int) -> list[tuple]:
    """Tek zarla oynanabilecek (nereden, nereye); bar ve toplama None ile gösterilir."""
    sign = 1 if side == 0 else -1

    def far(i):  # hanenin dışarıya uzaklığı, 1-24
        return i + 1 if side == 0 else 24 - i

    def at(d):
        return d - 1 if side == 0 else 24 - d
    if bar:
        to = at(25 - die)
        return [(None, to)] if points[to] * sign >= -1 else []
    mine = [i for i in range(24) if points[i] * sign > 0]
    last = max(map(far, mine), default=0)
    out = []
    for i in mine:
        left = far(i) - die
        if left > 0:
            if points[at(left)] * sign >= -1:
                out.append((i, at(left)))
        elif last <= 6 and (left == 0 or far(i) == last):  # büyük zar en arkadaki pulu toplar
            out.append((i, None))
    return out


def step(points, bars, side: int, a, b):
    """(haneler, kırıklar, kırdı mı)"""
    points, bars, sign, hit = list(points), list(bars), 1 if side == 0 else -1, False
    if a is None:
        bars[side] -= 1
    else:
        points[a] -= sign
    if b is not None:
        if points[b] == -sign:
            points[b], hit = 0, True
            bars[1 - side] += 1
        points[b] += sign
    return points, bars, hit


def depth(points, bars, side: int, left: tuple, seen: dict) -> int:
    """Kalan zarlardan en çok kaçı oynanabilir."""
    if not left:
        return 0
    key = (tuple(points), bars[side], left)
    if key not in seen:
        best = 0
        for die in set(left):
            rest = list(left)
            rest.remove(die)
            for a, b in singles(points, bars[side], side, die):
                p, k, _ = step(points, bars, side, a, b)
                best = max(best, 1 + depth(p, k, side, tuple(rest), seen))
                if best == len(left):
                    break
            if best == len(left):
                break
        seen[key] = best
    return seen[key]


def legal(points, bars, side: int, left: list[int]) -> list[list]:
    """[[nereden, nereye, zar]]: iki zar da oynanabiliyorsa bunu engelleyen adım, yalnızca biri oynanabiliyorsa küçüğü verilmez."""
    seen: dict = {}
    best = depth(points, bars, side, tuple(left), seen)
    out = []
    for die in sorted(set(left)):
        rest = list(left)
        rest.remove(die)
        for a, b in singles(points, bars[side], side, die):
            p, k, _ = step(points, bars, side, a, b)
            if 1 + depth(p, k, side, tuple(rest), seen) == best:
                out.append([a, b, die])
    if best == 1 and len(left) == 2 and left[0] != left[1]:
        top = max(d for *_, d in out)
        out = [m for m in out if m[2] == top]
    return out


def text(a, b) -> str:
    return f"{'bar' if a is None else a}/{'off' if b is None else b}"


# ── Oyun ── meta: {points:[24], bar:[2], off:[2], dice:[2]|[], left:[kalan zarlar], roller, steps:[[nereden,nereye,zar,kırdı]], legal:["a/b"],
#                 stuck: atan oynayamadı, opening:[2], score:[2], target, hands:[[kazanan taraf, sayı]], ply}
def begin(meta: dict, options=None):
    a = b = roll()
    while a == b:
        a, b = roll(), roll()
    meta |= {"score": [0, 0], "target": (options or {}).get("target", 1), "hands": [], "opening": [a, b], "ply": 0}
    deal(meta, 0 if a > b else 1)


def deal(meta: dict, first: int):
    meta |= {"points": SETUP[:], "bar": [0, 0], "off": [0, 0], "dice": [], "left": [], "steps": [], "legal": [], "roller": None, "stuck": False,
             "turn": meta["players"][first]}


def move(meta: dict, side: int, what):
    if meta["turn"] != meta["players"][side]:
        fail(409, "Sıra rakibinde.")
    if what == "zar":
        if meta["left"]:
            fail(409, "Zarını attın, pullarını oyna.")
        a, b = roll(), roll()
        meta |= {"dice": [a, b], "left": [a] * 4 if a == b else sorted((a, b), reverse=True), "steps": [], "roller": side}
        meta["stuck"] = not options(meta, side)
        return pass_turn(meta, side) if meta["stuck"] else None
    if what == "geri":
        if not meta["steps"] or not meta["left"]:
            fail(409, "Geri alınacak hamle yok.")
        a, b, die, hit = meta["steps"].pop()
        sign = 1 if side == 0 else -1
        if b is None:
            meta["off"][side] -= 1
        else:
            meta["points"][b] = -sign if hit else meta["points"][b] - sign
            meta["bar"][1 - side] -= hit
        if a is None:
            meta["bar"][side] += 1
        else:
            meta["points"][a] += sign
        meta["left"] = sorted([*meta["left"], die], reverse=True)
        options(meta, side)
        return
    if not meta["left"]:
        fail(409, "Önce zar at.")
    a, b, die = next((m for m in legal(meta["points"], meta["bar"], side, meta["left"]) if text(*m[:2]) == what), (None, None, 0))
    if not die:
        fail(422, "Bu hamle kurallara uymuyor.")
    meta["points"], meta["bar"], hit = step(meta["points"], meta["bar"], side, a, b)
    meta["left"].remove(die)
    meta["steps"].append([a, b, die, hit])
    if b is None:
        meta["off"][side] += 1
        if meta["off"][side] == 15:
            return win(meta, side)
    if not options(meta, side):
        pass_turn(meta, side)


def options(meta: dict, side: int) -> list:
    meta["legal"] = list(dict.fromkeys(text(a, b) for a, b, _ in legal(meta["points"], meta["bar"], side, meta["left"])))
    return meta["legal"]


def pass_turn(meta: dict, side: int):
    meta |= {"left": [], "legal": [], "ply": meta["ply"] + 1, "turn": meta["players"][1 - side]}


def win(meta: dict, side: int):
    points = 1 if meta["off"][1 - side] else 2  # rakip hiç pul toplamadıysa mars
    meta["score"][side] += points
    meta["hands"].append([side, points])
    if meta["score"][side] >= meta["target"]:
        meta |= {"left": [], "legal": []}
        return end(meta, side, "mars" if points == 2 else "toplama")
    meta["ply"] += 1
    deal(meta, side)  # eli alan başlar


def end(meta: dict, side: int | None, reason: str):
    meta |= {"state": "done", "turn": None, "legal": [], "left": [], "reason": reason, "winner": "draw" if side is None else meta["players"][side]}


def timeout(meta: dict, late: int):
    end(meta, 1 - late, "sure")
