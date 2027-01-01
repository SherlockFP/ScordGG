"""Demo botlarının yüzleri, demo sunucularının simgesi, kapağı ve emojileri.
Yüz türleri: kendi maskotumuz (static/js/art.js'in küçük, hareketsiz hali), static/hazir çizimleri, baş harfler ve botdata/yuzler.json.xz
içindeki açık lisanslı çizimler (kaynak ve lisans: botdata/yuzler-lisans.txt). Aynı ad hep aynı çizimi verir."""
import json
import lzma
import random
import re
from functools import lru_cache
from pathlib import Path
from urllib.parse import quote

HERE = Path(__file__).parent
HAZIR = HERE.parent / "static" / "hazir"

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


# ── Topluluk: hangi bot hangi yüzü taşır ──────────────────────────────────
# Konuşan karakterlerin yüzü huyuna göre elle seçildi; "/" geçen static/hazir çizimidir. Burada olmayan karakter kalabalık gibi havuzdan alır.
CHOSEN = dict(p.split("=") for p in """
@meydan=7 @oyun=5 @kod=3 defne=kisi-129 kerem=kisi-155 sevim=kisi-136 tolga=nesne-51 melis=kisi-75 okan=kisi-99 naz=cizgi-14 baran=sunucu/gitar yagmur=avatar/baykus
cemal=kisi-226 ece=sunucu/film ufuk=defter-12 gizem=nesne-4 hakan=sunucu/top irmak=kedi-16 selin=kisi-68 burak=kisi-47 nihat=kisi-23 pelin=sunucu/kitap emir=kisi-46 dilara=kisi-213
serkan=nesne-54 asya=filiz-33 volkan=peep-76 feride=nesne-57 mert=kisi-35 zeyno=kedi-12 ilker=kisi-76 sude=kisi-166 tarik=manzara-29 nevra=nesne-5 kaan=avatar/uzayli deniz=sunucu/gemi
gulsah=kisi-179 onur=avatar/ay beste=nesne-41 arda=avatar/havali cinar=avatar/sovalye tuna=voksel-10 lara=manzara-14 poyraz=kisi-229 mina=avatar/tavsan berk=piksel-15 sarp=avatar/kurbaga
eylul=avatar/hayalet rustu=piksel-12 ayaz=avatar/penguen ada=sunucu/zar kuzey=kopek-56 nil=sunucu/satranc gokhan=ayi-10 simge=yaratik-2 batu=sunucu/kilic melike=sunucu/araba can=kisi-22
elif=kisi-204 murat=kisi-92 ipek=cizgi-28 yusuf=peep-41 nehir=sekil-9 taha=12 derya=kisi-80 efe=nesne-45 ozge=kisi-228 rauf=defter-62 cansu=peep-19 kivanc=avatar/robot hilal=kopek-9
alper=kisi-12 sena=piksel-29 doruk=kopek-20 esin=bilye-7""".split())
TONES = ["#5838cf", "#b3452b", "#12705f", "#1f66ad", "#8a5a00", "#b02a54", "#456b1b", "#4e5672", "#7d3fb8"]


@lru_cache(1)
def _drawn() -> dict[str, str]:
    """İlk yüz istenince açılır (yaklaşık 5 MB metin)."""
    return json.loads(lzma.decompress((HERE / "botdata" / "yuzler.json.xz").read_bytes()))


def _initials(text: str, tone: int) -> str:
    # img içindeki SVG sayfanın yazı tipini göremez, sistemin yazı tipiyle çizilir
    return _svg(160, 160, _box(0, 0, 160, 160, 0, TONES[tone % len(TONES)]) + f'<text x="80" y="{104 if len(text) < 2 else 101}" text-anchor="middle" font-family="system-ui,-apple-system,Segoe UI,Roboto,sans-serif" font-size="{70 if len(text) < 2 else 60}" font-weight="600" fill="#fff">{text}</text>')


def faces(people: list[dict], base: str) -> list[str]:
    """Botların yüz adresleri, sırayla. people: {key, name}."""
    r, free = random.Random(7), [n for n in _drawn() if not n.startswith("simge-")]
    free += [f"{d}/{f.stem}" for d in ("avatar", "sunucu") for f in sorted((HAZIR / d).glob("*.svg"))] + [str(n) for n in range(100, 170)] + [""] * 60
    free = [n for n in free if n not in CHOSEN.values()]
    r.shuffle(free)
    out = []
    for i, p in enumerate(people):
        name = CHOSEN.get(p["key"]) or (free.pop() if free else str(1000 + i % 9000))
        if not name:
            words = re.findall(r"[^\W\d_]+", p["name"])
            letters = "".join(w[0] for w in words[:2]).replace("i", "İ").upper() or "B"
            name = f"harf-{quote(letters)}-{r.randrange(len(TONES))}"
        out.append(f"/static/hazir/{name}.svg" if "/" in name else f"{base}/{name}.svg")
    return out


# ── Sunucular ─────────────────────────────────────────────────────────────
# anahtar: (üst renk, alt renk, kapaktaki maskotların tohumları, öndeki static/hazir çizimi, emojileri)
SCENES = {"meydan": ("#35205c", "#f07a4a", (3, 14, 27, 31, 52, 68, 75), "avatar/cay", "cay simit nazar lale kedi_guldu misir zar sicak kalp parti uyku"),
          "oyun": ("#2a1a6e", "#c04fb8", (5, 12, 21, 44, 59, 83, 90), "sunucu/oyun-kolu", "kol kupa kilic kalkan hedef kazma canavar kale elmas yuz hayalet"),
          "kod": ("#0c1b2b", "#1d7a68", (8, 17, 29, 36, 47, 71, 96), "sunucu/kahve", "kahve klavye laptop disket hata paket gecti kaldi ampul disli beyin roket")}


def _place(key: str, w: int, h: int, r: random.Random) -> str:
    """Arkadaki yer: meydanda evler ve ampuller, oyunda bloklu tepeler, kodda satırlar."""
    out, u = "", h / 160
    if key == "meydan":
        for x in range(0, w, int(26 * u)):
            top = h - r.randint(38, 74) * u
            out += _fill(f"M{x} {h}V{top:.0f}l{13 * u:.0f}-{12 * u:.0f}l{13 * u:.0f} {12 * u:.0f}V{h}Z", r.choice(("#4a2a63", "#5d3069", "#71386c")))
            out += "".join(_box(x + dx * u, top + dy * u, 5 * u, 6 * u, 1, "#ffd98a") for dx in (6, 15) for dy in (8, 20) if r.random() < .6)
        for x in range(0, w, int(80 * u)):
            s = 80 * u
            out += _line(f"M{x} {14 * u:.0f}q{s / 2:.0f} {26 * u:.0f} {s:.0f} 0", "#1a1030", 1.5 * u) + "".join(_dot(round(x + s * k), round((14 + 52 * k * (1 - k)) * u) + 3 * u, 3.4 * u, "#ffe29a") for k in (.12, .37, .63, .88))
    elif key == "oyun":
        b = int(16 * u)
        out += "".join(_box(r.randrange(w // b) * b + b // 3, r.randrange(4) * b + b // 3, b // 4, b // 4, 0, "#ffe9ff") for _ in range(w // b * 2))
        for x in range(0, w, b):
            n = r.randint(2, 4)
            out += _box(x, h - n * b, b, n * b, 0, r.choice(("#3d2a86", "#47309a"))) + _box(x, h - n * b, b, b // 3, 0, "#7be0a0")
    else:
        for y in range(int(14 * u), h, int(15 * u)):
            x = r.choice((10, 22, 34)) * u
            while x < w - 20 * u:
                n = r.randint(8, 34) * u
                out += f'<g opacity=".4">{_box(round(x), y, round(n), round(5 * u), round(2.5 * u), r.choice(("#7ef0d4", "#9b8cff", "#ffc145", "#4ea8f5", "#ff8d86")))}</g>'
                x += n + 7 * u
    return out


def _front(name: str, x: int, y: int, size: int) -> str:
    """static/hazir çiziminin zeminsiz hali."""
    art = (HAZIR / f"{name}.svg").read_text("utf-8")
    return f'<svg x="{x}" y="{y}" width="{size}" height="{size}" viewBox="0 0 128 128">' + re.search(r"<defs>.*?</defs>", art, re.S)[0] + art[art.index('<g transform="translate(64'):]


@lru_cache
def sign(key: str, wide: bool) -> str:
    """Sunucu simgesi ya da (wide) kapağı."""
    top, low, seeds, front, _ = SCENES[key]
    w, h = (960, 320) if wide else (160, 160)
    back = f'<defs><linearGradient id="g" x1="0" y1="0" x2=".4" y2="1"><stop stop-color="{top}"/><stop offset="1" stop-color="{low}"/></linearGradient></defs>' + _box(0, 0, w, h, 0, "url(#g)") + _place(key, w, h, random.Random(key))
    if not wide:
        return _svg(w, h, back + _front(front, 12, 18, 136))
    spots = [(70 + i * 137, 225 + (i % 2) * 38, .95 + (i % 3) * .2) for i in range(7)]
    return _svg(w, h, back + "".join(f'<g transform="translate({x} {y}) scale({s:.2f})">{_mascot(random.Random(seed))}</g>' for (x, y, s), seed in zip(spots, seeds)))


OWN = {"cay": _fill("M6 27H26L23 30H9Z", "#d8dbe8") + _fill("M9 5H23C21 11 25 14 24 20C23 27 9 27 8 20C7 14 11 11 9 5Z", "#dfe9f5") + _fill("M10.2 9H21.8C20.8 12.5 23.3 15 22.6 20C21.7 25 10.3 25 9.4 20C8.7 15 11.2 12.5 10.2 9Z", "#c8321f") + _fill("M12 11C12.4 14 10.8 16 11.4 20", "#ef7a4e"),
       "simit": '<circle cx="16" cy="16" r="9" fill="none" stroke="#b8621b" stroke-width="8"/><circle cx="16" cy="15.4" r="9" fill="none" stroke="#dc8a34" stroke-width="5.5"/>'
                + "".join(f'<ellipse cx="{16 + x}" cy="{15.4 + y}" rx="1.1" ry=".65" fill="#fff0c9" transform="rotate({a} {16 + x} {15.4 + y})"/>' for x, y, a in ((-9, -3, 20), (-8, 3, 70), (-5, 8, 10), (0, 9.5, 50), (5, 7, 120), (9, 3, 30), (8, -3, 80), (6, -8, 15), (1, -9, 100), (-4, -7.5, 40), (-10, 1, 120), (3, 10, 0), (9.8, -.5, 130), (-7, -5.5, 90)))}


def picture(name: str) -> str | None:
    """Adresteki addan çizim; tanınmayan ad None."""
    key = name.removesuffix("-kapak")
    if key in SCENES:
        return sign(key, key != name)
    if re.fullmatch(r"[0-9]{1,4}", name):
        return face(int(name))
    if m := re.fullmatch(r"harf-([^\W\d_]{1,2})-([0-9])", name):
        return _initials(m[1], int(m[2]))
    if name.removeprefix("simge-") in OWN and name.startswith("simge-"):
        return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" width="64" height="64">{OWN[name[6:]]}</svg>'
    return _drawn().get(name)
