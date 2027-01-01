// Masanın sahneleri: çizimler bu dosyadaki sabitlerden kurulur, dışarıdan metin girmez. Renkler css/table.css değişkenlerindedir (--s-*), temaya ve gün/gece tonuna uyar.
const f = (c, o) => `fill="var(--s-${c})"${o ? ` opacity="${o}"` : ""}`;
const box = (x, y, w, h, c, r = 0, o) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" ${f(c, o)}/>`;
const oval = (x, y, rx, ry, c, o) => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" ${f(c, o)}/>`;
const shape = (d, c, o) => `<path d="${d}" ${f(c, o)}/>`;
const line = (d, c, w = 4, o) => `<path d="${d}" fill="none" stroke="var(--s-${c})" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"${o ? ` opacity="${o}"` : ""}/>`;
const times = (n, fn) => Array.from({ length: n }, (_, i) => fn(i)).join("");
/** Her açılışta aynı dağılım. */
const dice = seed => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const fade = (id, a, b, x2 = 0, y2 = 1) => `<linearGradient id="${id}" x2="${x2}" y2="${y2}"><stop stop-color="var(--s-${a})"/><stop offset="1" stop-color="var(--s-${b})"/></linearGradient>`;
const glow = (x, y, r, c, o = .5) => `<circle cx="${x}" cy="${y}" r="${r}" fill="url(#m-glow-${c})" opacity="${o}"/>`;
const halo = c => `<radialGradient id="m-glow-${c}"><stop stop-color="var(--s-${c})" stop-opacity=".9"/><stop offset=".35" stop-color="var(--s-${c})" stop-opacity=".32"/><stop offset="1" stop-color="var(--s-${c})" stop-opacity="0"/></radialGradient>`;
/** Uzağa daralan döşeme çizgileri. */
const boards = (y, c, n = 15, o = .5) => times(n, i => { const k = (i - (n - 1) / 2) / n; return line(`M${800 + k * 1500} ${y}L${800 + k * 10600} 1700`, c, 3, o); }) + [.05, .13, .25, .42, .66].map(k => line(`M0 ${y + (1700 - y) * k}H1600`, c, 2, o * .6)).join("");
const stars = (seed, n, h) => { const r = dice(seed); return times(n, () => `<circle cx="${(r() * 1600).toFixed()}" cy="${(r() * h).toFixed()}" r="${(.8 + r() * 1.9).toFixed(1)}" fill="#fff" opacity="${(.3 + r() * .65).toFixed(2)}"/>`); };
/** Pencereleri yanan yapılar. */
function skyline(seed, base, x0, x1, c, lit, high, dense = .45) {
  const r = dice(seed); let out = "", x = x0;
  while (x < x1) {
    const w = 46 + r() * 62, h = high * (.35 + r() * .65), y = base - h;
    out += box(x, y, w + 1, h, c); if (r() > .7) out += box(x + w * .4, y - 20, 5, 22, c);
    for (let wy = y + 14; wy < base - 16; wy += 22) for (let wx = x + 9; wx < x + w - 12; wx += 17) if (r() < dense) out += box(wx, wy, 8, 11, lit, 1, (.45 + r() * .5).toFixed(2));
    x += w;
  }
  return out;
}
const pine = (x, y, s, c) => `<g transform="translate(${x} ${y}) scale(${s})">${box(-7, -30, 14, 34, "trunk")}${shape("M0-330L46-232H24L68-148H38L92-28H-92L-38-148H-68L-24-232H-46Z", c)}</g>`;
const jar = (x, y, c, h = 44) => box(x, y - h, 30, h, c, 6) + box(x + 3, y - h - 8, 24, 9, "wood2", 3);
const cup = (x, y, c, s = 1) => `<g transform="translate(${x} ${y}) scale(${s})">${shape("M-17-26H17L13 0H-13Z", c)}<path d="M15-21q16-1 12 9q-3 7-14 6" fill="none" stroke="var(--s-${c})" stroke-width="5"/></g>`;
const leaf = (x, y, a, l, c) => `<path transform="translate(${x} ${y}) rotate(${a})" d="M0 0Q${l * .28}-${l * .5} 0-${l}Q-${l * .28}-${l * .5} 0 0Z" ${f(c)}/>`;
const plant = (x, y, s, pot = "pot") => `<g transform="translate(${x} ${y}) scale(${s})">${[-62, -38, -17, 4, 26, 47, 68].map((a, i) => leaf(0, -58, a, 120 + (i * 37) % 60, i % 2 ? "leaf" : "leaf2")).join("")}${shape("M-38-66H38L29 0H-29Z", pot)}${box(-43, -74, 86, 16, pot, 4)}</g>`;
const lamp = (x, y) => line(`M${x} 0V${y}`, "dark", 4) + glow(x, y + 46, 230, "lamp", .55) + shape(`M${x - 54} ${y + 44}Q${x - 46} ${y - 4} ${x} ${y - 6}Q${x + 46} ${y - 4} ${x + 54} ${y + 44}Z`, "shade") + oval(x, y + 45, 54, 9, "lamp");

const ART = {
  kafe: () => halo("lamp") + fade("m-sky", "sky1", "sky2") + fade("m-floor", "floor1", "floor2")
    + box(0, 0, 1600, 560, "wall") + times(20, i => box(i * 84, 0, 3, 430, "wall2", 0, .5)) + box(0, 430, 1600, 132, "wood1") + box(0, 424, 1600, 12, "wood2") + times(13, i => box(i * 130 + 14, 452, 104, 90, "wood2", 6, .45))
    // pencere: Galata ve çatılar
    + box(548, 74, 504, 352, "wood2", 10) + `<rect x="566" y="92" width="468" height="316" fill="url(#m-sky)"/>` + glow(930, 176, 120, "lamp", .35)
    + shape("M566 352l40-26 44 24 36-34 52 30 30-18 46 26 54-30 40 24 46-28 42 26 38-20v82H566Z", "far") + box(742, 236, 46, 150, "far2") + shape("M734 238h62l-31-64Z", "far2") + box(738, 262, 54, 7, "far") + times(3, i => box(752 + i * 10, 282, 5, 12, "lit", 1))
    + shape("M566 390l62-32 58 26 48-22 70 28 64-26 60 24 50-22 56 26v16H566Z", "far3") + times(9, i => box(596 + i * 50, 384 - (i * 31) % 12, 8, 10, "lit", 1, .8)) + box(794, 92, 12, 316, "wood2") + box(566, 214, 468, 10, "wood2") + box(530, 408, 540, 20, "wood3", 5)
    // raflar
    + [150, 286].map(y => box(96, y, 330, 13, "wood3", 3) + box(120, y + 13, 8, 26, "wood2") + box(394, y + 13, 8, 26, "wood2")).join("") + jar(112, 150, "c1") + jar(152, 150, "c2", 54) + jar(192, 150, "c3", 38) + cup(262, 149, "cream") + cup(312, 149, "c1") + leaf(378, 126, -40, 74, "leaf") + leaf(378, 126, 0, 84, "leaf2") + leaf(378, 126, 42, 70, "leaf") + box(358, 118, 40, 32, "pot", 5)
    + [["c2", 66], ["cream", 58], ["c1", 74], ["c3", 62], ["leaf", 70], ["c2", 52]].map(([c, h], i) => box(116 + i * 21, 286 - h, 18, h, c, 2)).join("") + cup(286, 285, "c3") + jar(330, 286, "cream", 50) + jar(370, 286, "c1", 40)
    // kara tahta ve tezgah
    + box(1150, 96, 300, 212, "wood3", 8) + box(1162, 108, 276, 188, "board", 4) + line("M1196 146H1316M1196 176H1284M1196 206H1306M1196 236H1268", "chalk", 5, .75) + line("M1350 196h56v24q0 22-22 22h-12q-22 0-22-22ZM1406 204q22-2 18 14q-4 10-20 8M1364 178q-8-12 0-22M1386 178q-8-12 0-22", "chalk", 5, .85)
    + box(1190, 340, 200, 92, "steel", 12) + box(1206, 356, 168, 22, "dark", 5) + box(1232, 388, 20, 20, "dark", 3) + box(1322, 388, 20, 20, "dark", 3) + cup(1242, 431, "cream", .8) + cup(1332, 431, "cream", .8) + plant(1508, 446, .95) + lamp(484, 120) + lamp(1116, 120)
    + `<rect y="560" width="1600" height="1140" fill="url(#m-floor)"/>` + boards(560, "floorline"),

  kamp: () => halo("lamp") + halo("fire") + fade("m-sky", "sky1", "sky2") + fade("m-floor", "floor1", "floor2")
    + `<rect width="1600" height="620" fill="url(#m-sky)"/><g style="opacity:var(--s-stars)">${stars(11, 170, 400)}</g>` + glow(1240, 130, 190, "moon", .5) + oval(1240, 130, 44, 44, "moon") + oval(1226, 120, 9, 9, "moon2", .5) + oval(1254, 144, 12, 12, "moon2", .4)
    + shape("M0 430L170 262L300 372L470 206L640 380L800 268L980 400L1140 236L1330 388L1470 290L1600 380V620H0Z", "far") + shape("M470 206L518 255L494 250L472 274L452 252L424 258ZM1140 236L1186 273L1160 270L1138 292L1120 270L1096 280Z", "snow", .8) + shape("M0 486Q240 396 470 470T960 462T1600 470V640H0Z", "far2")
    + times(26, i => pine(i * 64 + (i * 29) % 30, 560 + (i * 17) % 16, .42 + ((i * 7) % 5) * .05, "pine1")) + [[36, 1.35], [176, 1.02], [1420, 1.05], [1562, 1.4], [300, .74], [1300, .76]].map(([x, s]) => pine(x, 600, s, "pine2")).join("")
    + `<rect y="570" width="1600" height="1130" fill="url(#m-floor)"/>` + shape("M0 572Q400 546 800 574T1600 566V610H0Z", "floor1")
    // çadır ve kütük
    + glow(1110, 540, 210, "lamp", .5) + shape("M978 612L1108 436L1248 612Z", "tent") + shape("M1108 436L1248 612H1172Z", "tent2") + shape("M1108 470L1146 612H1066Z", "lamp", .9) + line("M1108 436L948 622M1108 436L1282 622", "dark", 3, .5)
    + box(352, 566, 176, 42, "trunk", 20) + oval(526, 587, 15, 21, "wood3") + oval(526, 587, 8, 12, "trunk") + times(48, i => line(`M${(i * 211) % 1600} ${640 + (i * 53) % 800}q3-14-4-20m6 20q2-10 10-16`, "grass", 4, .6)) + glow(800, 640, 560, "fire", .34),

  toplanti: () => halo("lamp") + fade("m-sky", "sky1", "sky2") + fade("m-floor", "floor1", "floor2")
    + `<rect width="1600" height="560" fill="url(#m-sky)"/>` + oval(1010, 170, 130, 20, "cloud", .7) + oval(1080, 188, 110, 16, "cloud", .6) + oval(520, 120, 120, 18, "cloud", .55) + `<g opacity=".65">${skyline(5, 520, 330, 1600, "far", "lit", 230, .3)}</g>` + skyline(9, 560, 330, 1600, "far2", "lit", 190, .38)
    + times(6, i => box(330 + i * 216, 0, 9, 560, "frame")) + box(330, 292, 1270, 7, "frame") + shape("M420 0H560L330 380V150Z", "glass", .12) + shape("M1130 0H1210L880 560H800Z", "glass", .1)
    + box(0, 0, 336, 560, "wall") + times(9, i => box(i * 38, 0, 3, 560, "wall2")) + box(50, 120, 232, 168, "frame", 8) + box(60, 130, 212, 148, "paper", 4) + line("M84 246L120 214L152 226L190 176L246 158", "c1", 7) + [["c2", 84], ["c3", 112], ["c1", 140]].map(([c, x]) => box(x, 146, 20, 20, c, 3)).join("")
    + box(0, 540, 1600, 22, "frame") + `<rect y="560" width="1600" height="1140" fill="url(#m-floor)"/>` + boards(560, "floorline", 9, .45) + plant(1480, 600, 1.55) + plant(372, 590, 1.05)
    + box(470, 40, 660, 15, "dark", 7) + box(480, 52, 640, 9, "lamp", 4) + line("M560 0V40M1040 0V40", "dark", 3) + `<ellipse cx="800" cy="70" rx="560" ry="130" fill="url(#m-glow-lamp)" opacity=".4"/>`,

  uzay: () => halo("lamp") + halo("neb1") + halo("neb2") + fade("m-sky", "sky1", "sky2") + fade("m-floor", "floor1", "floor2") + fade("m-planet", "planet1", "planet2", 1, 1)
    + `<rect width="1600" height="620" fill="url(#m-sky)"/>` + glow(430, 210, 420, "neb1", .55) + glow(1060, 380, 460, "neb2", .5) + stars(23, 240, 560)
    + `<circle cx="1090" cy="214" r="132" fill="url(#m-planet)"/>` + `<g transform="rotate(-16 1090 214)"><ellipse cx="1090" cy="214" rx="226" ry="42" fill="none" stroke="var(--s-ring)" stroke-width="15" opacity=".8"/><ellipse cx="1090" cy="214" rx="196" ry="33" fill="none" stroke="var(--s-ring)" stroke-width="5" opacity=".5"/></g><path d="M958 214a132 132 0 0 1 264 0q-132 44-264 0Z" fill="url(#m-planet)" transform="rotate(-16 1090 214)"/>`
    + oval(470, 150, 34, 34, "moon") + oval(460, 142, 8, 8, "moon2", .6) + oval(482, 160, 6, 6, "moon2", .6)
    // gövde: pencere çerçevesi ve paneller
    + `<path fill-rule="evenodd" d="M0 0H1600V620H0ZM300 64H1300L1420 330L1316 540H284L180 330Z" ${f("hull")}/><path d="M300 64H1300L1420 330L1316 540H284L180 330Z" fill="none" stroke="var(--s-hull2)" stroke-width="16"/><path d="M300 64H1300L1420 330L1316 540H284L180 330Z" fill="none" stroke="var(--s-lamp)" stroke-width="3" opacity=".7"/>`
    + line("M620 64L560 540M980 64L1040 540", "hull2", 11) + times(7, i => box(40, 120 + i * 52, 84 - (i * 23) % 40, 9, i % 3 ? "lamp" : "neb2", 4, .8) + box(1490, 120 + i * 52, 30 + (i * 29) % 50, 9, i % 3 ? "neb2" : "lamp", 4, .8))
    + `<rect y="560" width="1600" height="1140" fill="url(#m-floor)"/>` + boards(560, "floorline", 13, .55) + box(0, 556, 1600, 7, "lamp", 0, .7),

  balkon: () => halo("lamp") + halo("moon") + fade("m-sky", "sky1", "sky2") + fade("m-floor", "floor1", "floor2")
    + `<rect width="1600" height="620" fill="url(#m-sky)"/><g style="opacity:var(--s-stars)">${stars(31, 130, 300)}</g>` + glow(390, 136, 210, "moon", .55) + oval(390, 136, 52, 52, "moon") + oval(374, 122, 10, 10, "moon2", .5) + oval(408, 150, 14, 14, "moon2", .4)
    // karşı kıyı, köprü, su
    + shape("M0 440Q260 372 520 424T1060 410T1600 428V520H0Z", "far") + skyline(41, 460, 0, 560, "far2", "lit", 130, .4) + skyline(47, 460, 1130, 1600, "far2", "lit", 150, .42)
    + box(0, 452, 1600, 110, "water") + times(30, i => box(20 + i * 53, 466 + (i * 37) % 74, 16 + (i * 13) % 34, 3, i % 3 ? "lit" : "moon", 2, .5))
    + line("M430 420H1240", "bridge", 8) + line("M600 462V266M1060 462V266", "bridge", 13) + line("M430 420Q520 380 600 272Q830 506 1060 272Q1140 380 1240 420", "bridge", 5) + times(19, i => { const u = (i + 1) / 20; return line(`M${600 + 460 * u} 420V${(272 + 468 * u * (1 - u)).toFixed()}`, "bridge", 2, .7); }) + times(24, i => `<circle cx="${444 + i * 34}" cy="414" r="3.500" ${f("lit")}/>`)
    + line("M0 60Q270 186 540 74T1080 74T1600 60", "dark", 4) + [[70, 88], [170, 116], [270, 126], [370, 118], [470, 92], [610, 52], [710, 36], [890, 36], [990, 52], [1140, 88], [1240, 108], [1340, 112], [1440, 100], [1540, 76]].map(([x, y]) => glow(x, y + 14, 62, "lamp", .6) + `<circle cx="${x}" cy="${y + 13}" r="10" ${f("lamp")}/>`).join("")
    + box(0, 438, 1600, 15, "rail", 6) + box(0, 548, 1600, 14, "rail") + times(42, i => `<path d="M${18 + i * 38} 452q12 24 0 48t0 50" fill="none" stroke="var(--s-rail)" stroke-width="6"/>`)
    // rayın üstünde kedi, saksılar
    + `<g transform="translate(1262 438)">${shape("M-36 0q-6-46 26-52q-4-22-2-36l14 10h14l14-10q4 16 0 34q20 22 14 54Z", "cat")}${line("M30-6q34 6 30-26", "cat", 9)}</g>` + `<rect y="560" width="1600" height="1140" fill="url(#m-floor)"/>` + boards(560, "floorline", 17, .5)
    + plant(112, 600, 1.25) + plant(232, 596, .8, "pot2") + [[78, 470], [120, 432], [158, 476], [214, 500], [250, 494]].map(([x, y]) => oval(x, y, 13, 12, "c1") + oval(x, y, 5, 5, "lit")).join("") + plant(1508, 600, 1.35, "pot2") + [[1470, 450], [1520, 420], [1560, 466]].map(([x, y]) => oval(x, y, 14, 13, "c2") + oval(x, y, 5, 5, "lit")).join(""),
};
/** Kişinin önündeki eşya, 40×40. */
const THING = {
  kafe: oval(20, 29, 18, 7, "cream") + oval(20, 27, 11, 4, "wall2", .5) + shape("M9 13H31L28 27Q20 31 12 27Z", "cream") + oval(20, 13, 11, 4, "cream") + oval(20, 13.5, 9, 3, "coffee") + `<path d="M30 15q8 0 6 6q-2 4-8 3" fill="none" stroke="var(--s-cream)" stroke-width="2.500"/>`,
  kamp: shape("M10 10H29V28Q19 33 10 28Z", "c1") + oval(19.5, 10, 9.5, 3.6, "cream") + oval(19.5, 10.5, 7.5, 2.6, "coffee") + `<path d="M29 14q8 0 7 6q-1 5-7 4" fill="none" stroke="var(--s-c1)" stroke-width="3"/>`,
  toplanti: shape("M4 24L12 15H31L37 24L30 31H9Z", "paper") + line("M14 20H28M12 24H27", "wall2", 1.5) + shape("M30 12l4 2-9 13-4 2 1-4Z", "c1"),
  uzay: shape("M12 9H28L31 27Q20 33 9 27Z", "hull2") + oval(20, 9, 8, 3, "lamp") + box(10, 17, 20, 3, "lamp", 1),
  balkon: oval(20, 32, 18, 6.500, "cream") + oval(20, 31, 12, 3.800, "c1", .55) + `<path d="M10 2Q10 12 14 17Q9 24 12 30Q20 34 28 30Q31 24 26 17Q30 12 30 2Z" fill="#fff" opacity=".62"/>` + shape("M11 8Q11.500 13 15 17Q10.500 24 13 29Q20 32 27 29Q29.500 24 25 17Q28.500 13 29 8Z", "tea") + oval(20, 8, 9, 2.600, "tea2") + `<path d="M13.500 20Q12.500 24 14 27" stroke="#fff" stroke-width="1.800" fill="none" opacity=".7" stroke-linecap="round"/>`,
};
const draw = (inner, view, cls) => document.importNode(new DOMParser().parseFromString(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${view}" class="${cls}" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${inner}</svg>`, "image/svg+xml").documentElement, true);

/** [kimlik, ad]: kimlikler scord/looks.py Scene ile aynıdır. */
export const SCENES = [["kafe", "Kafe"], ["kamp", "Kamp ateşi"], ["toplanti", "Toplantı"], ["uzay", "Uzay"], ["balkon", "Balkon gece"]];
let uses = 0;
export const sceneArt = id => { const n = ++uses; return draw(ART[id]().replace(/\bm-(sky|floor|planet|glow-\w+)/g, `m${n}-$1`), "0 0 1600 1700", "masa-art"); }; // kimlikler ayrı: küçük önizleme ötekinin geçişini kullanmasın
export const thing = id => draw(THING[id], "0 0 40 40", "masa-thing");
