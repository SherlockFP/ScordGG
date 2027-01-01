"""Demo botlarının yüzleri ve demo sunucularının simge ile kapakları. Çizim static/js/art.js maskotunun küçük, hareketsiz halidir; aynı tohum hep aynı yüzü verir."""
import random
from functools import lru_cache

INK = "#1a1a2e"
BODY = [("#7350ee", "#5838cf"), ("#ff7a59", "#de5b3c"), ("#2fbfa7", "#209681"), ("#4ea8f5", "#3483cb"), ("#ffc145", "#e39d1c"),
        ("#f2557f", "#cf3a63"), ("#7fb83d", "#64952c"), ("#8a93ad", "#6b7490"), ("#b46cf0", "#9450cf"), ("#e98a3a", "#c66f25")]
BACK = ["#e7e0ff", "#ffe3d9", "#d5f4ee", "#dcedff", "#fff0cc", "#ffdde7", "#e6f3d3", "#e3e7f1", "#1f2340", "#2b1f3d", "#14302f", "#3a2420"]


def _line(d, color=INK, w=4):
    return f'<path d="{d}" fill="none" stroke="{color}" stroke-width="{w}" stroke-linecap="round" stroke-linejoin="round"/>'


def _fill(d, color):
    return f'<path d="{d}" fill="{color}"/>'


def _dot(x, y, r, color, ry=None):
    return f'<ellipse cx="{x}" cy="{y}" rx="{r}" ry="{ry or r}" fill="{color}"/>'


def _box(x, y, w, h, r, color):
    return f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{r}" fill="{color}"/>'


def _eye(x, y=-2, r=6.5):
    return _dot(x, y, r, INK) + _dot(x - r * .32, y - r * .38, round(r * .34, 2), "#fff")


def _pair(draw, dx=13.5):
    return draw(-dx) + draw(dx)


EYES = [
    _pair(_eye), _pair(lambda d: _eye(d + 3)), _pair(lambda d: _eye(d - 3, 0)), _pair(lambda d: _eye(d, -2, 8.5)),
    _pair(lambda d: _line(f"M{d - 7} 1Q{d}-9 {d + 7} 1", w=4.5)), _pair(lambda d: _line(f"M{d - 7}-3Q{d} 4 {d + 7}-3")),
    _eye(-13.5) + _line("M6.5 1Q13.5-9 20.5 1", w=4.5), _pair(lambda d: _box(d - 6, -9, 12, 13, 3, INK) + _box(d - 3.5, -6.5, 4, 4, 1, "#7ef0d4")),
    _pair(lambda d: _fill(f"M{d - 7}-3H{d + 7}A7 7 0 0 1 {d - 7}-3Z", INK) + _line(f"M{d - 8.5}-3H{d + 8.5}", w=3)),
    _box(-23, -8, 46, 12, 6, INK) + _pair(lambda d: _dot(d, -2, 3.6, "#ffc145")),
]
MOUTHS = [
    _line("M-8 26Q0 34 8 26"), _line("M-4 28Q0 31 4 28", w=3.5), _line("M-7 29H7"), _line("M-6 29Q4 32 9 25"), _line("M-10 30Q-6 25-2 29T6 29T11 27", w=3.5),
    _dot(0, 31, 5, INK, 6.5), _fill("M-13 24Q0 27 13 24Q13 41 0 41Q-13 41-13 24Z", INK) + _fill("M-8 37Q0 30 8 37Q5 41 0 41Q-5 41-8 37Z", "#ff8d86"),
    _box(-12, 24, 24, 11, 4, INK) + _box(-9.5, 26.5, 5, 6, 1, "#fff") + _box(-2.5, 26.5, 5, 6, 1, "#fff") + _box(4.5, 26.5, 5, 6, 1, "#fff"),
]


def _extra(kind: int, a: str, b: str) -> str:
    """Antenin yanında taşıdığı eşya."""
    return [
        "", "",
        _line("M-47-2C-54-66 54-66 47-2", "#565a86", 7) + _box(-58, -14, 18, 34, 9, a) + _box(40, -14, 18, 34, 9, a),
        _fill("M-19-40Q0-33 19-40L2-82Q0-86-2-82Z", a) + _line("M-13-53Q0-47 14-51M-8-66Q0-62 8-66", b, 5),
        _fill("M-41-27C-38-66 38-66 41-27Q0-42-41-27Z", a) + _line("M-43-28Q0-43 43-28", b, 9) + _dot(0, -60, 8, b),
        _pair(lambda d: f'<circle cx="{d}" cy="-2" r="12" fill="none" stroke="{INK}" stroke-width="3.5"/>', 14.5) + _line("M-3-3Q0-5 3-3", w=3.5),
        _fill("M0-46L-18-57V-35ZM0-46L18-57V-35Z", a) + _dot(0, -46, 5, b),
        _fill("M-40-29C-34-62 34-62 40-29Z", a) + _fill("M10-36H58Q60-26 48-26H10Z", b),
        _line("M-8-48Q-9-60-16-64M0-48V-68M8-48Q9-60 17-62", "#3aa76d", 5),
        _pair(lambda d: _fill(f"M{d - 13}-38L{d * 1.25}-66L{d + 13}-38Z", a), 27),
    ][kind]


def _mascot(r: random.Random) -> str:
    main, dark = r.choice(BODY)
    a, b = r.sample([c[0] for c in BODY if c[0] != main] + ["#fff3d6"], 2)
    kind = r.randrange(10)
    lamp = "" if kind in (3, 4, 7) else _line(f"M0-48V-62", dark, 5) + _dot(0, -65, 6, r.choice((a, b)))
    return (lamp + _dot(-19, 49, 14, dark, 7.5) + _dot(19, 49, 14, dark, 7.5) + _pair(lambda d: _box(d - 6, -12, 12, 24, 5, dark), 49) + _dot(0, 0, 50, main)
            + f'<path d="M47-17A50 50 0 0 1-30 40A66 66 0 0 0 47-17Z" fill="{dark}" opacity=".55"/>'
            + _fill("M-31-16C-18-26 18-26 31-16L33 8C18 20-18 20-33 8Z", "#fff") + r.choice(EYES)
            + (_pair(lambda d: _dot(d, 24, 6, "#ffb3c7", 3.8), 27) if r.random() < .6 else "") + r.choice(MOUTHS) + _extra(kind, a, b))


def _svg(w, h, inner) -> str:
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="{w}" height="{h}">{inner}</svg>'


@lru_cache(1200)
def face(seed: int) -> str:
    r = random.Random(seed)
    return _svg(160, 160, _box(0, 0, 160, 160, 0, r.choice(BACK)) + f'<g transform="translate(80 92) scale(.98) rotate({r.randint(-7, 7)})">{_mascot(r)}</g>')


# anahtar: (üst renk, alt renk, yüzlerin tohumları)
SCENES = {"meydan": ("#3b1a12", "#b3261e", (3, 14, 27, 31, 52, 68, 75)), "oyun": ("#13112b", "#4c3fa8", (5, 12, 21, 44, 59, 83, 90)),
          "kod": ("#06120a", "#1f6b3c", (8, 17, 29, 36, 47, 71, 96))}


@lru_cache
def sign(key: str, wide: bool) -> str:
    """Sunucu simgesi ya da (wide) kapağı."""
    top, low, seeds = SCENES[key]
    w, h = (960, 320) if wide else (160, 160)
    back = f'<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop stop-color="{top}"/><stop offset="1" stop-color="{low}"/></linearGradient></defs>' + _box(0, 0, w, h, 0, "url(#g)")
    spots = [(70 + i * 137, 215 + (i % 2) * 38, .95 + (i % 3) * .2) for i in range(7)] if wide else [(40, 78, .5), (120, 78, .5), (80, 108, .82)]
    return _svg(w, h, back + "".join(f'<g transform="translate({x} {y}) scale({s:.2f})">{_mascot(random.Random(seed))}</g>' for (x, y, s), seed in zip(spots, seeds)))
