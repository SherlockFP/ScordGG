// Maskot çizimleri: sahneler, çıkartmalar, konfeti. Bütün işaretleme bu dosyadaki sabitlerden kurulur, dışarıdan metin girmez.
// Hareket sınıfları (a-*) css/settings.css içindedir; transform niteliği ile animasyon aynı <g> üzerinde kullanılmaz.
const INK = "#1a1a2e", PROP = "#565a86", WHITE = "#fff", CREAM = "#fff3d6", CORAL = "#ff7a59", TEAL = "#2fbfa7", SKY = "#4ea8f5", AMBER = "#ffc145", ROSE = "#f2557f";
const BODY = { violet: ["#7350ee", "#5838cf"], coral: [CORAL, "#de5b3c"], teal: [TEAL, "#209681"], sky: [SKY, "#3483cb"], amber: [AMBER, "#e39d1c"] };

// ── Çizim parçaları ──
const at = (x, y, s, inner, r = 0) => `<g transform="translate(${x} ${y})${r ? ` rotate(${r})` : ""}${s === 1 ? "" : ` scale(${s})`}">${inner}</g>`;
const anim = (name, inner, delay = 0) => `<g class="a-${name}"${delay ? ` style="animation-delay:-${delay}s"` : ""}>${inner}</g>`;
const line = (d, color = INK, w = 4, more = "") => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" ${more}/>`;
const shape = (d, fill, more = "") => `<path d="${d}" fill="${fill}" ${more}/>`;
const dot = (x, y, r, fill, ry = r) => `<ellipse cx="${x}" cy="${y}" rx="${r}" ry="${ry}" fill="${fill}"/>`;
const box = (x, y, w, h, r, fill, more = "") => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" ${more}/>`;
const heart = (x, y, s, fill = ROSE, r = 0) => at(x, y, s, shape("M0 9C-14 0-11-11-4.500-11C-1.500-11 0-8.500 0-7C0-8.500 1.500-11 4.500-11C11-11 14 0 0 9Z", fill), r);
const star = (x, y, s, fill = AMBER, r = 0) => at(x, y, s, `<path d="M0-10L2.900-3.600L9.800-2.800L4.700 1.900L6 8.700L0 5.300L-6 8.700L-4.700 1.900L-9.800-2.800L-2.900-3.600Z" fill="${fill}" stroke="${fill}" stroke-width="2.500" stroke-linejoin="round"/>`, r);
const spark = (x, y, s, fill = AMBER) => at(x, y, s, shape("M0-10Q1.500-1.500 10 0Q1.500 1.500 0 10Q-1.500 1.500-10 0Q-1.500-1.500 0-10Z", fill));
const note = (x, y, s, fill, r = 0) => at(x, y, s, `${line("M-3 9V-11L11-14V6", fill, 3.5)}${dot(-7, 9.5, 5, fill, 4)}${dot(7, 6.5, 5, fill, 4)}`, r);
const zed = (x, y, s, fill) => at(x, y, s, line("M-6-7H6L-6 7H6", fill, 4));

const eye = (x, y, r = 6.5) => dot(x, y, r, INK) + dot(x - r * .32, y - r * .38, r * .34, WHITE);
const pair = (fn, dx = 13.5) => fn(-dx) + fn(dx);
const gaze = inner => `<g class="look">${inner}</g>`; // imleci izler, js/mascot.js
const EYES = {
  ok: ([x, y]) => gaze(anim("blink", pair(d => eye(d + x, y - 2)), (x + 20) % 4)),
  wide: ([x, y]) => gaze(pair(d => eye(d + x, y - 2, 8.5))),
  happy: () => pair(d => line(`M${d - 7} 1Q${d}-9 ${d + 7} 1`, INK, 4.5)),
  closed: () => pair(d => line(`M${d - 7}-3Q${d} 4 ${d + 7}-3`, INK, 4)),
  squint: () => line("M-20-8L-9-2L-20 4M20-8L9-2L20 4", INK, 4.5),
  wink: ([x, y]) => eye(-13.5 + x, y - 2) + line("M6.500 1Q13.500-9 20.500 1", INK, 4.5),
  heart: () => pair(d => heart(d, -1, .92)),
  star: () => pair(d => star(d, -2, .95, "#e8a400")),
  angry: ([x, y]) => pair(d => eye(d + x, y + 1, 6)) + line("M-23-12L-7-6M23-12L7-6", INK, 5),
  sad: ([x, y]) => gaze(pair(d => eye(d + x, y + 1))) + line("M-22-7Q-16-12-9-13M22-7Q16-12 9-13", INK, 3.5),
  sleepy: ([x]) => pair(d => shape(`M${d - 7 + x}-3H${d + 7 + x}A7 7 0 0 1 ${d - 7 + x}-3Z`, INK) + line(`M${d - 8.5 + x}-3H${d + 8.5 + x}`, INK, 3)),
};
const MOUTH = {
  smile: line("M-8 26Q0 34 8 26"), tiny: line("M-4 28Q0 31 4 28", INK, 3.5), flat: line("M-7 29H7"), sad: line("M-8 32Q0 24 8 32"), smirk: line("M-6 29Q4 32 9 25"),
  wavy: line("M-10 30Q-6 25-2 29T6 29T11 27", INK, 3.5), o: dot(0, 31, 5, INK, 6.5), wow: dot(0, 33, 8, INK, 10) + dot(0, 39, 5, "#ff8d86", 3),
  grin: shape("M-13 24Q0 27 13 24Q13 41 0 41Q-13 41-13 24Z", INK) + shape("M-8 37Q0 30 8 37Q5 41 0 41Q-5 41-8 37Z", "#ff8d86"),
  laugh: shape("M-16 23Q0 27 16 23Q16 45 0 45Q-16 45-16 23Z", INK) + shape("M-10 41Q0 31 10 41Q6 45 0 45Q-6 45-10 41Z", "#ff8d86"),
  teeth: box(-12, 24, 24, 11, 4, WHITE, `stroke="${INK}" stroke-width="3.500"`) + line("M-4 24V35M4 24V35", INK, 2.5),
  none: "",
};
const MASK = "M-31-16C-18-26 18-26 31-16L33 8C18 20-18 20-33 8Z";

/** Bir maskot. Yerel uzay: gövde yarıçapı 50, merkez (0,0), ayaklar y≈52. arms: ["M..."] arkada, front: önde çizilen işaretleme. */
function bot({ x, y, s = 1, c = "violet", rot = 0, eyes = "ok", mouth = "smile", look = [0, 0], arms = [], back = "", front = "", feet = true, move, delay = 0, cheeks = true, face = "" }) {
  const [main, dark] = BODY[c];
  const art = back + arms.map(a => typeof a === "string" ? line(a, dark, 13, 'class="limb"') : anim(a[1], line(a[0], dark, 13, 'class="limb"'))).join("") +
    (feet ? dot(-19, 49, 14, dark, 7.5) + dot(19, 49, 14, dark, 7.5) : "") +
    dot(0, 0, 50, main) + shape("M47-17A50 50 0 0 1-30 40A66 66 0 0 0 47-17Z", dark, 'opacity=".55"') + `<ellipse cx="-24" cy="-35" rx="10" ry="4.500" fill="#fff" opacity=".35" transform="rotate(-36 -24 -35)"/>` +
    (face || shape(MASK, WHITE, `stroke="#fff" stroke-width="3" stroke-linejoin="round"`) + EYES[eyes](look)) + (cheeks ? pair(d => dot(d, 24, 6, "#ffb3c7", 3.8), 27) : "") + MOUTH[mouth] + front;
  return at(x, y, s, move ? anim(move, art, delay) : art, rot);
}
/** Önde duran kol. */
const hand = (d, c = "violet") => line(d, INK, 17, 'class="limb" opacity=".22"') + line(d, BODY[c][1], 13, 'class="limb"');
const bubble = (x, y, w, h, fill, side, inner = "") => `<g transform="translate(${x} ${y})">${shape(`M${-w / 2 + 16} ${-h / 2}H${w / 2 - 16}A16 16 0 0 1 ${w / 2} ${-h / 2 + 16}V${h / 2 - 16}A16 16 0 0 1 ${w / 2 - 16} ${h / 2}H${side * w * .2 + 9}L${side * w * .36} ${h / 2 + 13}L${side * w * .2 - 9} ${h / 2}H${-w / 2 + 16}A16 16 0 0 1 ${-w / 2} ${h / 2 - 16}V${-h / 2 + 16}A16 16 0 0 1 ${-w / 2 + 16} ${-h / 2}Z`, fill)}${inner}</g>`;
const typing = color => [-13, 0, 13].map((x, i) => anim("bob", dot(x, 0, 4.5, color), (3 - i) * .2)).join("");
const partyHat = (fill, band, r = 0) => at(0, -46, 1, shape("M-19 6Q0 13 19 6L2-38Q0-42-2-38Z", fill) + line("M-13-7Q0-1 14-5M-8-20Q0-16 8-20", band, 5) + dot(0, -40, 7, band), r);
const nightCap = (fill, dark) => shape("M-38-32C-30-62 18-72 48-46C62-34 66-16 62-4C56-22 40-34 30-34C10-44-16-42-38-32Z", fill) + line("M-39-30C-16-44 14-44 35-30", CREAM, 11) + dot(61, 0, 8, CREAM) + line("M-12-56Q-8-50-8-46M12-60Q16-54 17-46", dark, 4);
const headphones = (cup = CORAL) => line("M-47-2C-54-66 54-66 47-2", PROP, 8) + box(-59, -14, 19, 34, 9, cup) + box(40, -14, 19, 34, 9, cup) + box(-59, -14, 7, 34, 3.5, PROP) + box(52, -14, 7, 34, 3.5, PROP);
const tuft = (x, y, s = 1) => at(x, y, s, line("M-8 0Q-9-9-14-12M0 0V-16M8 0Q9-8 15-10", TEAL, 4));
const mug = (x, y, s = 1, fill = CORAL) => at(x, y, s, line("M20-8C36-10 36 14 18 12", fill, 7) + shape("M-20-18H22V8Q22 20 10 20H-8Q-20 20-20 8Z", fill) + dot(1, -18, 21, "#5b3320", 5) + heart(1, 3, .7, CREAM) + anim("steam", line("M-7-30Q-13-37-7-43T-7-56M8-30Q2-37 8-43T8-56", "#c9c4e6", 4)));
const pad = (x, y, s = 1, r = 0) => at(x, y, s, shape("M-34-16C-20-22-14-16 0-16S20-22 34-16C46-10 52 18 42 24C32 30 26 12 14 12H-14C-26 12-32 30-42 24C-52 18-46-10-34-16Z", PROP) + line("M-24-8V4M-30-2H-18", WHITE, 5) + dot(20, -7, 4, CORAL) + dot(28, 1, 4, TEAL) + dot(12, 1, 4, AMBER), r);
const ground = (w = 100, y = 207) => `<ellipse cx="160" cy="${y}" rx="${w}" ry="8" fill="var(--text)" opacity=".1"/>`;
const blob = (d = "M52 92C62 34 122 18 176 26C236 34 284 66 284 122C284 178 236 210 162 210C92 210 40 160 52 92Z") => `<path d="${d}" fill="var(--accent)" opacity=".13"/>`;
const bits = list => list.map(([x, y, r, fill], i) => box(x - 4, y - 7, 8, 14, 2.5, fill, `transform="rotate(${r} ${x} ${y})"`) + (i % 2 ? "" : dot(x + 13, y - 9, 3.5, [SKY, CORAL, TEAL, AMBER][i % 4]))).join("");

// ── Sahneler (320×240) ──
const SCENES = {
  giris: () => blob() + ground(120) +
    anim("float", bubble(96, 42, 70, 42, CORAL, 1, typing(WHITE))) + anim("float", bubble(230, 50, 58, 44, TEAL, -1, heart(0, 1, 1.15, WHITE)), 1.4) +
    bot({ x: 76, y: 156, s: .8, c: "coral", eyes: "happy", mouth: "grin", rot: -5, arms: ["M-42 14Q-62 22-58 38"] }) +
    bot({ x: 248, y: 160, s: .76, c: "teal", mouth: "smile", look: [-3, -1], rot: 5, arms: ["M42 14Q60 24 54 38"] }) +
    bot({ x: 161, y: 148, s: 1.06, mouth: "grin", arms: ["M-43 16Q-62 24-60 40", ["M42 2Q64-8 66-34", "wave"]] }),

  "bos-kanal": () => blob() + shape("M238 28A25 25 0 1 0 262 66A21 21 0 0 1 238 28Z", AMBER) + star(76, 54, .6, "#c9c4e6") + star(112, 34, .4, "#c9c4e6") + star(278, 104, .45, "#c9c4e6") + ground(118, 210) +
    shape("M62 196C52 172 76 160 100 168C140 158 184 158 220 168C246 160 270 172 258 196C264 212 240 216 222 210H98C80 216 56 212 62 196Z", CORAL) + line("M92 186Q160 176 228 186", "#de5b3c", 4) +
    bot({ x: 158, y: 134, s: 1.02, rot: -8, eyes: "closed", mouth: "o", feet: false, move: "breathe", back: "", front: nightCap(TEAL, "#209681"), arms: ["M-40 26Q-56 38-48 48", "M40 26Q58 34 52 46"] }) +
    anim("drift", zed(222, 86, .9, "var(--accent-text)")) + anim("drift", zed(244, 58, 1.25, "var(--accent-text)"), 1),

  "arkadas-yok": () => blob() + ground(116) +
    `<circle cx="222" cy="154" r="44" fill="var(--text)" fill-opacity=".06" stroke="var(--text-3)" stroke-width="4" stroke-linecap="round" stroke-dasharray="1 11.500"/><path d="M196 141C206 132 238 132 248 141L250 161C238 171 206 171 194 161Z" fill="var(--text)" opacity=".14"/>` + anim("pulse", dot(253, 122, 15, TEAL) + line("M253 115V129M246 122H260", WHITE, 4.5)) +
    bot({ x: 112, y: 148, s: 1.06, look: [4, 0], arms: ["M-43 16Q-60 26-56 40", ["M43 4Q62-4 68-22", "wave"]] }) + anim("float", bubble(172, 52, 62, 42, CREAM, -1, heart(0, 1, 1.1, ROSE))),

  "akis-bos": () => blob() + ground(112) + line("M40 40Q160 74 284 34", "var(--text-3)", 3) +
    anim("sway", at(88, 53, 1, box(-22, 0, 44, 52, 4, WHITE) + box(-17, 5, 34, 32, 2, SKY) + dot(5, 15, 6, AMBER) + shape("M-17 37L-4 22L6 32L11 27L17 33V37Z", TEAL) + box(-3, -6, 6, 13, 2, CORAL), -4)) +
    anim("sway", at(236, 49, 1, box(-22, 0, 44, 52, 4, WHITE) + box(-17, 5, 34, 32, 2, CORAL) + dot(0, 22, 11, CREAM) + line("M-5 20V20.100M5 20V20.100M-5 26Q0 30 5 26", INK, 3) + box(-3, -6, 6, 13, 2, TEAL), 5), 1.2) +
    bot({ x: 160, y: 150, s: 1.04, eyes: "wink", mouth: "smile", look: [0, 0], arms: ["M-42 18Q-60 40-34 42", "M42 18Q60 40 34 42"], front: at(0, 45, 1, box(-32, -20, 64, 42, 9, PROP) + box(-12, -28, 24, 12, 4, PROP) + box(17, -14, 9, 6, 2, AMBER) + dot(0, 2, 15, CREAM) + dot(0, 2, 10, SKY) + dot(-3, -2, 3, WHITE)) + hand("M-44 30Q-42 44-32 46") + hand("M44 30Q42 44 32 46") }) + anim("twinkle", spark(196, 150, 1.1)),

  "bildirim-yok": () => blob() + ground(66, 222) +
    anim("float", shape("M70 196C44 196 42 162 68 160C70 138 100 134 110 150C122 132 150 134 158 150C168 132 200 134 208 152C222 138 250 146 250 164C276 166 274 196 250 196Z", "#dcd8f5") +
      bot({ x: 160, y: 126, s: 1, eyes: "closed", mouth: "smile", feet: false, arms: ["M-40 18Q-68 24-54 46", "M40 18Q68 24 54 46"], front: at(0, -62, .94, shape("M-24 14C-18 8-19-2-18-10C-16-26 16-26 18-10C19-2 18 8 24 14Q26 19 20 19H-20Q-26 19-24 14Z", AMBER) + dot(0, 22, 7, "#e39d1c", 5) + dot(0, -24, 4.5, "#e39d1c") + line("M-11 0Q-7 4-3 0M3 0Q7 4 11 0", INK, 3)) }) +
      shape("M84 206C58 206 56 178 82 178C86 162 112 162 120 174C132 162 156 164 162 176C174 164 198 164 206 178C230 172 246 206 220 206Z", WHITE)) +
    anim("twinkle", spark(66, 92, .9, TEAL)) + anim("twinkle", spark(256, 80, 1.1, CORAL), 1) + dot(268, 120, 4, SKY) + dot(56, 130, 3.5, CORAL),

  "sunucu-yok": () => blob() + ground(124) +
    shape("M118 200L196 66L274 200Z", CORAL) + shape("M196 66L274 200H236Z", "#de5b3c") + shape("M196 104L222 200H170Z", INK) + shape("M196 104L170 200H156Z", "#ffa287") + line("M196 68V34", PROP, 4) + anim("flag", shape("M196 34L226 43L196 53Z", TEAL)) +
    tuft(286, 203) + tuft(44, 204, .8) + star(70, 48, .6) + star(112, 74, .4) + star(262, 62, .45) +
    bot({ x: 92, y: 152, s: .98, mouth: "smile", look: [4, 1], arms: ["M-42 16Q-60 26-56 40"], front: line("M52 30L118-6", "#9a6a3c", 5) + hand("M40 20Q50 30 54 28") + box(104, -14, 19, 16, 5, WHITE, 'transform="rotate(-28 113 -6)"') }) +
    at(200, 200, 1, line("M-20 4L20-6M-20-6L20 4", "#9a6a3c", 8) + anim("flame", shape("M0-46C14-30 18-22 15-10Q10 0 0 0Q-12 0-15-11C-17-22-6-24 0-46Z", AMBER) + shape("M1-25C8-17 9-11 6-5Q3-1 0-1Q-6-1-7-7C-8-13-2-15 1-25Z", CORAL))),

  "etkinlik-yok": () => blob() + ground(116) + at(204, 122, 1, box(-54, -58, 108, 112, 12, "#dcd8f5", 'transform="translate(5 6)"') + box(-54, -58, 108, 112, 12, WHITE) + shape("M-54-46A12 12 0 0 1-42-58H42A12 12 0 0 1 54-46V-30H-54Z", CORAL) + line("M-28-66V-48M28-66V-48", PROP, 6) +
    [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map(i => box(-42 + (i % 4) * 22, -18 + (i >> 2) * 22, 16, 15, 4, "#e9e6f8")).join("") + anim("pulse", star(12, 13, 1.35, AMBER)), 5) +
    bot({ x: 106, y: 150, s: 1.04, look: [4, -1], mouth: "grin", arms: ["M-43 16Q-62 22-58 40"], front: at(66, -12, 1, box(-5, -30, 10, 42, 2, AMBER) + shape("M-5-30H5L0-42Z", CREAM) + shape("M-2-37L0-42L2-37Z", INK) + box(-5, 8, 10, 9, 3, ROSE), 38) + hand("M42 16Q60 14 62-2") }) + dot(62, 60, 4, TEAL) + anim("twinkle", spark(92, 52, .9, SKY)),

  "arama-yok": () => blob() + ground(114) + star(66, 62, .55) + star(150, 34, .5) + star(112, 50, .35) + anim("twinkle", spark(272, 104, .8, CREAM)) +
    anim("float", dot(258, 48, 17, SKY) + line("M232 56C240 66 276 50 284 38", CREAM, 5)) +
    line("M186 142L166 206M186 142L208 206M186 142V204", PROP, 6) +
    at(184, 128, 1, box(-54, -11, 32, 22, 6, PROP) + box(-28, -14, 50, 28, 5, TEAL) + box(14, -19, 52, 38, 7, "#209681") + box(58, -23, 12, 46, 5, CREAM) + dot(0, 14, 9, PROP), -32) +
    bot({ x: 96, y: 152, s: 1.02, eyes: "wink", rot: 4, mouth: "o", arms: ["M-42 16Q-60 26-56 40"], front: hand("M40 20Q62 22 70 4") }),

  "ses-bos": () => blob() + ground(108) + bot({ x: 136, y: 146, s: 1.14, eyes: "happy", mouth: "grin", move: "groove", arms: ["M-43 16Q-62 14-68-2", "M43 16Q58 18 66 6"], front: headphones() }) +
    at(236, 206, 1, line("M-22 0H22M0 0V-74", PROP, 7) + `<g transform="rotate(-22 0 -78)">${box(-14, -124, 28, 46, 14, CREAM)}${line("M-13-108H13M-13-98H13", "#d8c79e", 3)}${box(-9, -80, 18, 14, 4, PROP)}</g>`) +
    anim("float", note(62, 66, 1.1, TEAL, -8)) + anim("float", note(204, 48, 1, CORAL, 10), 1.3) + anim("float", note(84, 34, .7, SKY, 6), .7),

  davet: () => blob() + ground(104, 212) +
    shape("M76 120L160 62L244 120V200H76Z", "#e8d6a8") +
    anim("peek", bot({ x: 160, y: 122, s: .98, eyes: "happy", mouth: "grin", feet: false, arms: [["M-40 0Q-66-10-68-34", "wave"], "M40 4Q62 0 68-20"], front: at(76, -34, 1, box(-22, -17, 44, 34, 5, WHITE) + heart(0, 1, 1), 10) })) +
    shape("M76 120L160 176L244 120V196Q244 206 234 206H86Q76 206 76 196Z", CREAM) + shape("M80 204L148 162Q160 172 172 162L240 204Q237 206 234 206H86Q83 206 80 204Z", "#f3e0b2") +
    anim("float", heart(76, 62, 1.1, CORAL, -14)) + anim("float", heart(270, 70, .8, ROSE, 12), 1.2) + anim("twinkle", spark(108, 34, .8)) + dot(52, 104, 4, TEAL),

  hata: () => blob() + ground(116) + line("M30 196C60 214 74 186 58 168C46 150 76 140 90 158", PROP, 6) + line("M292 192C270 212 246 200 262 176C274 156 244 142 232 160", PROP, 6) +
    bot({ x: 160, y: 148, s: 1.1, eyes: "sad", mouth: "wavy", look: [0, 0], arms: ["M-42 12Q-56 22-58 12", "M42 12Q56 22 58 12"] }) +
    at(93, 152, 1, box(-12, -11, 24, 22, 6, CORAL) + line("M13-5H22M13 5H22", PROP, 4), -24) + at(228, 152, 1, box(-13, -13, 25, 26, 6, TEAL) + box(-18, -9, 8, 18, 3, "#209681"), 22) +
    anim("twinkle", line("M110 122L104 108M122 118L122 102M98 130L84 124", AMBER, 5)) + anim("twinkle", line("M210 122L216 108M198 118L198 102M222 130L236 124", AMBER, 5), .5) + bubble(160, 46, 52, 44, CORAL, 0, line("M0-10V2M0 11V11.100", WHITE, 6)),

  kayip: () => blob() + star(62, 58, .6) + star(112, 30, .4) + star(282, 92, .5) + star(44, 150, .35) + anim("twinkle", spark(250, 34, .9, CREAM)) +
    at(246, 92, 1, dot(0, 0, 25, CORAL) + dot(-8, -7, 6, "#ffa287") + dot(9, 8, 4, "#de5b3c") + line("M-38 11C-20 22 24 4 38-12", CREAM, 5)) + ground(92, 220) +
    at(92, 206, 1, line("M0 6V-76", PROP, 8) + shape("M-46-84H30L44-69L30-54H-46Z", AMBER) + line("M-32-76V-67H-20M-20-77V-61M-8-77H0V-61H-8ZM12-76V-67H24M24-77V-61", INK, 4) + shape("M46-44H-22L-36-31L-22-18H46Z", CREAM) + line("M-12-31H-11.900M4-31H4.100M20-31H20.100", INK, 6), -5) +
    anim("float", bot({ x: 196, y: 154, s: 1, rot: 7, eyes: "wide", mouth: "wavy", arms: ["M42 16Q60 26 56 40"], front: hand("M-38 22Q-66 8-42-34") }) + line("M168 64Q170 54 178 56T176 70V74M176 83V83.100", "var(--accent-text)", 6)),

  oyun: () => blob() + ground(124) + at(160, 58, 1, box(-44, -40, 88, 88, 14, WHITE) + line("M-14-30V38M14-30V38M-34-10H34M-34 18H34", "#c9c4e6", 4) + line("M-31-27L-21-17M-21-27L-31-17M-5-1L5 9M5-1L-5 9M21 23L31 33M31 23L21 33", CORAL, 5) + `<circle cx="26" cy="-22" r="6" fill="none" stroke="${TEAL}" stroke-width="5"/><circle cx="-26" cy="4" r="6" fill="none" stroke="${TEAL}" stroke-width="5"/>`) +
    bot({ x: 92, y: 154, s: .98, mouth: "grin", look: [3, -2], rot: -4, arms: ["M-42 14Q-58 32-36 42", "M42 14Q58 32 36 42"], front: pad(0, 53, .74) + hand("M-46 30Q-44 42-35 42") + hand("M46 30Q44 42 35 42") }) +
    bot({ x: 230, y: 156, s: .94, c: "coral", eyes: "angry", mouth: "teeth", look: [-3, -2], rot: 4, arms: ["M-42 14Q-58 32-36 42", "M42 14Q58 32 36 42"], front: pad(0, 53, .74) + hand("M-46 30Q-44 42-35 42", "coral") + hand("M46 30Q44 42 35 42", "coral") }),

  kutlama: () => blob() + ground(118) + bits([[54, 60, 20, CORAL], [98, 28, -30, TEAL], [160, 24, 12, AMBER], [214, 40, 60, SKY], [270, 62, -20, CORAL], [288, 124, 35, TEAL], [38, 120, -40, SKY]]) +
    bot({ x: 236, y: 160, s: .74, c: "teal", eyes: "happy", mouth: "laugh", move: "jump", delay: .4, arms: ["M-42 4Q-62-8-62-30", "M42 4Q62-8 62-30"], front: partyHat(CORAL, CREAM, 8) }) +
    bot({ x: 76, y: 160, s: .74, c: "amber", eyes: "star", mouth: "grin", move: "jump", delay: .8, arms: ["M-42 4Q-62-8-62-30", "M42 4Q62-8 62-30"], front: partyHat(SKY, CREAM, -8) }) +
    bot({ x: 156, y: 148, s: 1.08, eyes: "happy", mouth: "laugh", move: "jump", arms: ["M-43 0Q-64-14-60-38", "M43 0Q64-14 60-38"], front: partyHat(AMBER, CORAL) }),
};

// ── Çıkartmalar (160×160) ──
const STICKER_ART = {
  selam: ["Selam", () => bot({ x: 76, y: 90, mouth: "grin", arms: ["M-43 16Q-58 26-54 40", ["M42 0Q62-12 58-44", "wave"]] }) + line("M149 36Q155 46 151 57M118 32Q120 24 127 21", CORAL, 5)],
  kahkaha: ["Kahkaha", () => bot({ x: 80, y: 84, rot: -10, eyes: "squint", mouth: "laugh", move: "giggle", c: "coral", arms: ["M-42 18Q-58 34-34 40", "M42 18Q58 34 34 40"], front: shape("M-38 2Q-52 12-46 20Q-38 24-34 14Z", SKY) + shape("M38 2Q52 12 46 20Q38 24 34 14Z", SKY) })],
  aglama: ["Ağlama", () => shape("M22 136C18 122 46 122 56 126H108C122 120 146 124 138 138C134 150 28 150 22 136Z", SKY) + bot({ x: 80, y: 80, eyes: "sad", mouth: "wavy", arms: ["M-42 18Q-54 30-50 42", "M42 18Q54 30 50 42"], front: anim("bob", shape("M-19 9Q-28 26-26 50Q-18 56-13 50Q-11 28-13 9Z", SKY) + shape("M19 9Q28 26 26 50Q18 56 13 50Q11 28 13 9Z", SKY)) })],
  kalp: ["Kalp", () => bot({ x: 80, y: 78, eyes: "heart", mouth: "smile", arms: ["M-42 16Q-58 34-32 42", "M42 16Q58 34 32 42"], front: anim("pulse", heart(0, 46, 2.5)) + hand("M-46 30Q-44 48-30 50") + hand("M46 30Q44 48 30 50") }) + heart(136, 28, .9, CORAL, 14) + heart(24, 34, .7, ROSE, -16)],
  kizgin: ["Kızgın", () => bot({ x: 80, y: 90, c: "coral", eyes: "angry", mouth: "teeth", move: "shake", cheeks: false, arms: ["M-42 14Q-62 14-62 32", "M42 14Q62 14 62 32"] }) + anim("steam", shape("M34 40C22 40 20 26 32 24C34 12 52 14 52 26C62 28 58 40 50 40Z", "#c9c4e6") + shape("M108 40C98 40 98 28 108 26C108 14 126 12 128 24C140 26 138 40 126 40Z", "#c9c4e6"))],
  onay: ["Onay", () => bot({ x: 70, y: 86, eyes: "wink", mouth: "grin", arms: ["M-42 16Q-56 28-52 40"], front: hand("M36 22Q54 30 62 18") }) + at(136, 88, 1, shape("M-8-4L0-30Q10-32 9-20L7-8H16Q21-6 19 0L15 18Q14 21 9 21H-8Z", AMBER) + box(-17, -6, 11, 28, 4, CREAM) + line("M9-1H17M8 7H16M7 14H14", "#e39d1c", 3), 6)],
  sok: ["Şok", () => bot({ x: 80, y: 90, c: "sky", eyes: "wide", mouth: "wow", cheeks: false, arms: ["M-42 20Q-64 20-46 2", "M42 20Q64 20 46 2"], front: hand("M-54 12Q-52-2-42 6", "sky") + hand("M54 12Q52-2 42 6", "sky") }) + line("M80 28V14M54 34L46 20M106 34L114 20", CORAL, 6)],
  uyku: ["Uyku", () => bot({ x: 76, y: 96, rot: -8, eyes: "closed", mouth: "o", move: "breathe", arms: ["M-42 20Q-54 32-46 42", "M42 20Q54 30 48 42"], front: nightCap(TEAL, "#209681") }) + zed(128, 44, 1.1, SKY) + zed(146, 22, .8, SKY)],
  kahve: ["Kahve", () => bot({ x: 74, y: 86, eyes: "sleepy", mouth: "smile", arms: ["M-42 16Q-58 26-54 40"], front: hand("M40 20Q50 30 58 26") }) + mug(124, 114, 1, CORAL)],
  parti: ["Parti", () => bits([[18, 40, 20, TEAL], [142, 34, -24, CORAL], [146, 88, 50, SKY], [12, 92, -40, AMBER]]) + bot({ x: 78, y: 96, s: .94, eyes: "happy", mouth: "none", arms: [["M-42 4Q-64-6-62-32", "wave"]], front: partyHat(CORAL, CREAM, -8) + shape("M3 24L46 12L50 28L4 34Z", TEAL) + dot(48, 20, 6, CREAM, 9) + line("M58 20Q66 22 68 16", AMBER, 5) })],
  dogumgunu: ["Doğum günü", () => bot({ x: 80, y: 60, s: .9, eyes: "happy", mouth: "grin", feet: false, arms: ["M-42 14Q-64 22-54 50", "M42 14Q64 22 54 50"] }) + at(80, 126, 1, line("M-20-22V-32M0-24V-36M20-22V-32", SKY, 5) + anim("flame", [-20, 0, 20].map((x, i) => shape(`M${x} ${i === 1 ? -51 : -47}q6 8 0 13q-6-5 0-13Z`, AMBER)).join("")) + box(-46, -22, 92, 38, 8, "#f7a8c0") + shape("M-46-14A8 8 0 0 1-38-22H38A8 8 0 0 1 46-14V-6Q38 4 30-4Q22 6 14-4Q6 6-2-4Q-10 6-18-4Q-26 6-34-4Q-42 4-46-6Z", CREAM) + box(-56, 14, 112, 9, 4.5, SKY) + dot(-26, 7, 3.5, CORAL) + dot(0, 9, 3.5, TEAL) + dot(26, 7, 3.5, CORAL))],
  dusunme: ["Düşünme", () => bot({ x: 72, y: 94, mouth: "smirk", look: [4, -4], arms: ["M-42 16Q-58 24-54 40"], front: line("M6-17Q14-24 22-17", INK, 3.5) + hand("M44 22Q50 48 18 44") }) + dot(114, 48, 5, CREAM) + dot(122, 36, 6.5, CREAM) + dot(136, 18, 15, CREAM) + line("M131 14Q132 8 138 9T138 18V20M138 27V27.100", INK, 4)],
  havali: ["Havalı", () => bot({ x: 80, y: 86, mouth: "smirk", rot: -6, arms: ["M-42 14Q-62 24-44 38", "M42 14Q62 24 44 38"], face: line("M-46-14L46-14", INK, 6) + shape("M-38-17H-4Q-2 9-20 9Q-38 9-38-17Z", INK) + shape("M38-17H4Q2 9 20 9Q38 9 38-17Z", INK) + line("M-31-10L-22-1M11-10L20-1", WHITE, 4, 'opacity=".55"') }) + spark(136, 34, 1.3) + spark(24, 38, .8)],
  alkis: ["Alkış", () => bot({ x: 80, y: 82, c: "teal", eyes: "happy", mouth: "grin", arms: ["M-42 14Q-60 30-36 42", "M42 14Q60 30 36 42"], front: anim("clap", `<g>${dot(-9, 48, 11, CREAM, 14)}</g><g>${dot(9, 48, 11, "#f3e0b2", 14)}</g>`) + hand("M-48 28Q-42 46-20 48", "teal") + hand("M48 28Q42 46 20 48", "teal") }) + line("M34 142L24 150M126 142L136 150M80 150V156", AMBER, 6)],
  kacis: ["Kaçış", () => line("M10 66H34M4 88H28M14 110H32", SKY, 6) + shape("M22 138C14 138 14 126 24 126C28 116 44 118 44 128C52 130 50 138 44 138Z", "#c9c4e6") + bot({ x: 92, y: 82, rot: 14, eyes: "wide", mouth: "teeth", look: [-3, 0], feet: false, move: "giggle", arms: ["M-40 10Q-62 6-62-12", "M42 8Q58-4 56-18"], back: line("M-18 42L-34 58L-48 52M18 42L32 58L46 50", BODY.violet[1], 13, 'class="limb"') })],
  gg: ["GG", () => bot({ x: 80, y: 74, s: .94, eyes: "star", mouth: "grin", feet: false, arms: ["M-42 2Q-62-10-58-34", "M42 2Q62-10 58-34"] }) + at(80, 136, 1, shape("M-60-20L56-26L62 18L-54 24Z", AMBER) + line("M-12-9Q-34-16-34 1T-14 13V3H-23M32-10Q10-17 10 0T30 12V2H21", INK, 7), -3)],
  muzik: ["Müzik", () => bot({ x: 78, y: 92, eyes: "closed", mouth: "smile", move: "groove", arms: ["M-42 16Q-58 26-54 40", "M42 16Q58 26 54 40"], front: headphones(CORAL) }) + note(136, 32, 1.2, TEAL, 8) + note(24, 34, .9, CORAL, -10)],
  misir: ["Patlamış mısır", () => bot({ x: 80, y: 74, eyes: "ok", look: [0, -3], mouth: "grin", feet: false, arms: ["M-42 16Q-60 34-40 48", "M42 16Q60 34 40 48"] }) + dot(56, 110, 9, CREAM) + dot(72, 104, 10, CREAM) + dot(90, 104, 10, WHITE) + dot(105, 110, 9, CREAM) + shape("M44 112H116L108 154H52Z", WHITE) + shape("M44 112H58L63 154H52ZM73 112H87L85 154H75ZM102 112H116L108 154H97Z", CORAL) + hand("M34 116Q34 132 48 132") + hand("M126 116Q126 132 112 132")],
  sarilma: ["Sarılma", () => bot({ x: 52, y: 88, s: .84, rot: 8, eyes: "closed", mouth: "smile", arms: ["M-42 16Q-58 26-52 40"] }) + bot({ x: 110, y: 90, s: .84, rot: -8, c: "coral", eyes: "closed", mouth: "smile", arms: ["M42 16Q58 26 52 40"] }) + line("M92 112Q74 124 58 114", BODY.coral[1], 11, 'class="limb"') + line("M68 100Q88 112 104 102", BODY.violet[1], 11, 'class="limb"') + anim("pulse", heart(81, 24, 1.4))],
  olmaz: ["Olmaz", () => bot({ x: 80, y: 86, c: "amber", eyes: "sleepy", mouth: "flat", cheeks: false, arms: ["M-43 12Q-60 24-40 36", "M43 12Q60 24 40 36"], front: line("M-34 52L30 18", BODY.amber[1], 14, 'class="limb"') + line("M34 52L-30 18", "#c98507", 14, 'class="limb"') }) + line("M126 20L142 36M142 20L126 36", ROSE, 7)],
};

export const STICKERS = Object.entries(STICKER_ART).map(([id, [label]]) => ({ id, label }));

const cache = new Map();
function build(key, viewBox, markup) {
  if (!cache.has(key)) cache.set(key, document.importNode(new DOMParser().parseFromString(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}">${markup()}</svg>`, "image/svg+xml").documentElement, true));
  return cache.get(key).cloneNode(true);
}

/** Boş durum ve karşılama çizimi; boyut genişliktir (oran 4:3). */
export function scene(name, size = 220) {
  const svg = build(`s:${name}`, "0 0 320 240", SCENES[name] || SCENES.hata);
  svg.setAttribute("class", "art"); svg.setAttribute("width", size); svg.setAttribute("height", size * .75); svg.setAttribute("aria-hidden", "true");
  return svg;
}
/** Küçük maskot yüzü: happy, sad, ok… */
export function face(eyes, size = 28) {
  const svg = build(`f:${eyes}`, "-54 -54 108 112", () => bot({ x: 0, y: 0, eyes, mouth: eyes === "sad" ? "wavy" : "grin" }));
  svg.setAttribute("class", "face"); svg.setAttribute("width", size); svg.setAttribute("height", size); svg.setAttribute("aria-hidden", "true");
  return svg;
}
/** Çıkartma; kenarındaki beyaz kesim payı aynı çizimin kalın beyaz kopyasıdır. Bilinmeyen kimlikte null. */
export function sticker(id, size = 140) {
  if (!Object.hasOwn(STICKER_ART, id)) return null;
  const [label, draw] = STICKER_ART[id];
  const svg = build(`c:${id}`, "-8 -8 176 176", () => `<g class="cut">${draw().replace(/ class="a-\w+"/g, "")}</g>${draw()}`);
  svg.setAttribute("class", "sticker"); svg.setAttribute("width", size); svg.setAttribute("height", size); svg.setAttribute("role", "img"); svg.setAttribute("aria-label", `Çıkartma: ${label}`);
  return svg;
}

/** Kısa konfeti patlaması; el verilirse ondan, verilmezse ekranın ortasından. Azaltılmış harekette çalışmaz. */
export function confetti(el) {
  if (getComputedStyle(document.documentElement).getPropertyValue("--speed").trim() === "0" || document.documentElement.hasAttribute("data-lite")) return;
  const canvas = document.createElement("canvas"), g = canvas.getContext("2d"), dpr = Math.min(2, devicePixelRatio || 1);
  canvas.className = "confetti"; canvas.popover = "manual"; canvas.setAttribute("aria-hidden", "true");
  canvas.width = innerWidth * dpr; canvas.height = innerHeight * dpr;
  document.body.append(canvas); canvas.showPopover(); // açık pencerelerin de üstünde
  const r = el?.getBoundingClientRect?.(), x = r ? r.left + r.width / 2 : innerWidth / 2, y = r ? r.top + r.height / 2 : innerHeight * .45;
  const colors = ["#7350ee", CORAL, TEAL, SKY, AMBER, ROSE];
  const parts = Array.from({ length: 90 }, (_, i) => {
    const a = -Math.PI / 2 + (Math.random() - .5) * 2.4, v = 380 + Math.random() * 620;
    return { x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, r: Math.random() * 6, vr: (Math.random() - .5) * 14, w: 6 + Math.random() * 5, c: colors[i % colors.length], round: i % 4 === 0 };
  });
  let last = performance.now(), t = 0;
  const frame = now => {
    const dt = Math.min(.04, (now - last) / 1000); last = now; t += dt;
    if (t > 2.4) return canvas.remove();
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, innerWidth, innerHeight); g.globalAlpha = Math.min(1, (2.4 - t) * 2);
    for (const p of parts) {
      p.vx *= 1 - 1.6 * dt; p.vy += (1100 - p.vy * 1.6) * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.r += p.vr * dt;
      g.save(); g.translate(p.x, p.y); g.rotate(p.r); g.scale(1, p.round ? 1 : Math.cos(t * 9 + p.w)); g.fillStyle = p.c;
      if (p.round) { g.beginPath(); g.arc(0, 0, p.w / 2, 0, 7); g.fill(); } else g.fillRect(-p.w / 2, -p.w * .75, p.w, p.w * 1.5);
      g.restore();
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
