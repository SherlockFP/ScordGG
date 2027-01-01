// Maskot çizimleri: logodaki kedi ve arkadaşları (gece, tekir, van, duman, siyam); sahneler, çıkartmalar, konfeti. Bütün işaretleme bu dosyadaki sabitlerden kurulur, dışarıdan metin girmez.
// Hareket sınıfları (a-*) css/settings.css içindedir; transform niteliği ile animasyon aynı <g> üzerinde kullanılmaz.
const INK = "#1d1740", PROP = "#6a62a8", WHITE = "#fff", CREAM = "#fff3d6", CORAL = "#ff7a59", TEAL = "#2fbfa7", MINT = "#72ffe3", SKY = "#4ea8f5", AMBER = "#ffc145", ROSE = "#f2557f", LILAC = "#c9c4e6";
/** Tüy: üst ve alt renk, kenar ışığı, açık yerler, kulak içi, yüz (göz), gözün içi, gülüş, kulaklık minderi ve gölgesi. */
const COATS = {
  violet: { fur: ["#40358a", "#1b1748"], rim: "#8f7cf5", pale: "#5c4fae", ear: "#8d68e8", face: WHITE, anti: "#1b1748", lip: "#ffb693", cup: MINT, deep: "#35cdb4" },
  coral: { fur: ["#ffab63", "#ec7038"], rim: "#b94a1f", pale: "#ffe0bd", ear: "#ffd0b0", face: INK, anti: WHITE, lip: "#7a2a1d", cup: "#9a7bff", deep: "#6c4ee0", mark: "#d9591f" },
  teal: { fur: [WHITE, "#ddd6f6"], rim: "#8d80c9", pale: WHITE, ear: "#ffc4cf", face: INK, anti: WHITE, lip: "#5a3f6e", cup: MINT, deep: "#35cdb4", mark: "#f2a765" },
  sky: { fur: ["#a5b5ec", "#6477c2"], rim: "#43539c", pale: "#dbe3ff", ear: "#f4b8cf", face: INK, anti: WHITE, lip: "#2b2f66", cup: "#ffb693", deep: "#ef8a62" },
  amber: { fur: ["#fff0cf", "#eec48a"], rim: "#a8703a", pale: "#fff8e8", ear: "#b98672", face: INK, anti: WHITE, lip: "#5a3030", cup: "#ff8fab", deep: "#e0597f", mark: "#8a5a44" },
};

// ── Çizim parçaları ──
const at = (x, y, s, inner, r = 0) => `<g transform="translate(${x} ${y})${r ? ` rotate(${r})` : ""}${s === 1 ? "" : ` scale(${s})`}">${inner}</g>`;
const flip = inner => `<g transform="scale(-1 1)">${inner}</g>`;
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

// ── Kedi ── Yerel uzay: kafanın ortası (0,-9), kulak ucu y=-63, kulaklık x=±58, patiler y≈57. Kafa, kulaklık, göz ve gülüş static/logo.svg ile aynı ölçüdedir (1,08 kat).
const SKULL = "M-45.400-7.800L-43-32Q-25-45 0-45Q25-45 43-32L45.400-7.800Q50 25.600 0 26.700Q-50 25.600-45.400-7.800Z", EAR = "M-45-14L-41-57.500Q-40-63-34.600-59.700L-10-42L-16-14Z";
const TORSO = "M-20 12C-31 24-35 42-30 53Q-28 57-23 57H23Q28 57 30 53C35 42 31 24 20 12Z", TAIL = "M17 49C42 60 62 44 51 27C44 15 54 5 62 11";
const pair = (fn, dx = 22.7) => fn(-dx) + fn(dx);
const gaze = inner => `<g class="look">${inner}</g>`; // imleci izler, js/mascot.js
const pill = (x, y, k, h = 8.600, w = 10.800) => line(`M${x} ${y - h / 2}v${h}`, k.face, w) + (k.face === WHITE ? "" : dot(x - 1.800, y - h / 2 - .5, 2.300, WHITE));
const EYES = {
  ok: ([x, y], k) => gaze(anim("blink", pair(d => pill(d + x, y - 6.700, k)), (x + 20) % 4)),
  wide: ([x, y], k) => gaze(pair(d => dot(d + x, y - 7, 10.500, WHITE) + dot(d + x, y - 7, 5.500, INK) + dot(d + x - 2, y - 9.500, 2, WHITE))),
  happy: (_, k) => pair(d => line(`M${d - 8}-3Q${d}-15 ${d + 8}-3`, k.face, 5.500)),
  closed: (_, k) => pair(d => line(`M${d - 8}-8Q${d} 1 ${d + 8}-8`, k.face, 5)),
  squint: (_, k) => line("M-31-14L-17-7L-31 0M31-14L17-7L31 0", k.face, 5.500),
  wink: ([x, y], k) => pill(-22.700 + x, y - 6.700, k) + line("M14.700-3Q22.700-15 30.700-3", k.face, 5.500),
  heart: () => pair(d => heart(d, -7, 1.150, "#ff6b92")),
  star: () => pair(d => star(d, -7, 1.100, AMBER)),
  angry: ([x, y], k) => pair(d => pill(d + x, y - 4, k, 5)) + line("M-33-19L-15-13M33-19L15-13", k.face, 5),
  sad: ([x, y], k) => gaze(pair(d => pill(d + x, y - 4.500, k, 6.500))) + line("M-33-15Q-26-20-18-22M33-15Q26-20 18-22", k.face, 4),
  sleepy: ([x], k) => pair(d => shape(`M${d - 7 + x}-7H${d + 7 + x}A7 8 0 0 1 ${d - 7 + x}-7Z`, k.face) + line(`M${d - 9 + x}-8H${d + 9 + x}`, k.face, 4)),
};
const open = (d, tongue) => k => shape(d, "#6b1c3c", `stroke="${k.lip}" stroke-width="4" stroke-linejoin="round"`) + shape(tongue, "#ff8d86");
const MOUTH = {
  smile: k => line("M-7.600 4.500Q0 13 7.600 4.500", k.lip, 5.400), tiny: k => line("M-4 7Q0 10 4 7", k.lip, 4.500), flat: k => line("M-7 9H7", k.lip, 5), sad: k => line("M-8 12Q0 4 8 12", k.lip, 5), smirk: k => line("M-7 8Q4 12 10 4", k.lip, 5),
  wavy: k => line("M-10 10Q-6 5-2 9T6 9T11 7", k.lip, 4.500), o: k => dot(0, 9, 5, "#6b1c3c", 6) + `<ellipse cx="0" cy="9" rx="5" ry="6" fill="none" stroke="${k.lip}" stroke-width="3.500"/>`, wow: open("M-8 9A8 9 0 0 1 8 9A8 9 0 0 1-8 9Z", "M-5 13Q0 9 5 13Q3 17 0 17Q-3 17-5 13Z"),
  grin: open("M-11 4Q0 7 11 4Q11 18 0 18Q-11 18-11 4Z", "M-7 15Q0 9 7 15Q4 17.500 0 17.500Q-4 17.500-7 15Z"), laugh: open("M-14 2Q0 6 14 2Q14 21 0 21Q-14 21-14 2Z", "M-9 18Q0 9 9 18Q5 20.500 0 20.500Q-5 20.500-9 18Z"),
  teeth: k => box(-12, 3, 24, 11, 4, WHITE, `stroke="${k.lip}" stroke-width="3.500"`) + line("M-4 3V14M4 3V14", k.lip, 2.500),
  none: () => "",
};
/** Kulakların duruşu (derece): üzgünken düşer, kızınca yatar. */
const DROOP = { sad: -24, angry: -20, sleepy: -12, closed: -7, wide: 5 };
const fur = c => `url(#kd-${c})`;
const limb = (d, c, w = 12) => line(d, COATS[c].rim, w + 4, 'class="limb"') + line(d, fur(c), w, 'class="limb"');
/** Önde duran kol: gövdenin üstünde seçilsin diye açık tüylü. */
const hand = (d, c = "violet") => line(d, COATS[c].rim, 15, 'class="limb"') + line(d, COATS[c].pale, 11, 'class="limb"');
/** Sallanan pati; sol taraf aynanın öteki yüzüdür, dönme noktası hep omuzdur. */
const wave = (left, d = "M20 30Q62 34 71-4") => c => { const paw = anim("wave", limb(d, c) + dot(71, -3, 3.600, COATS[c].ear, 3)); return left ? flip(paw) : paw; };
const DOWN = ["M-21 27Q-38 31-35 46", "M21 27Q38 31 35 46"], UP = ["M-20 30Q-60 32-69-2", "M20 30Q60 32 69-2"], HOLD = ["M-21 26Q-44 32-30 43", "M21 26Q44 32 30 43"];

const ears = (c, k, tilt) => [0, 1].map(i => { const art = `<g transform="rotate(${tilt} -28 -36)">${anim(i ? "ear-b" : "ear", shape(EAR, fur(c), `stroke="${k.rim}" stroke-width="4" stroke-linejoin="round"`) + shape(EAR, c === "amber" ? k.mark : fur(c)) + shape("M-38-33L-36.500-50Q-36-54-32.500-51.500L-18-40Z", k.ear))}</g>`; return i ? flip(art) : art; }).join("");
const phones = k => `<g class="phones">${line("M-48.600-9C-48.600-78 48.600-78 48.600-9", "#fcf5ff", 8.600)}${line("M-37-43C-22-60 22-60 37-43", "#d9cdf5", 2.500)}${[0, 1].map(i => { const cup = box(-58.300, -20, 18.400, 34.600, 8.600, k.deep) + box(-58.300, -20, 14.500, 34.600, 7.250, k.cup) + box(-54.500, -14, 3.600, 15, 1.800, WHITE, 'opacity=".75"'); return i ? flip(cup) : cup; }).join("")}</g>`;
/** Kafa: kulaklar, yüz, kulaklık. cap: kulaklığın üstüne gelen şapka. */
function head({ c, k, eyes, mouth, look, cheeks, face, tilt, set, cap }) {
  const marks = c === "coral" ? line("M0-40V-25M-13-38L-10-27M13-38L10-27", k.mark, 5) + line("M-41 8L-32 9M41 8L32 9", k.mark, 4) : c === "teal" ? shape("M4-45Q25-45 43-32L44.500-16Q20-16 4-45Z", k.mark) : c === "amber" ? shape("M0-27C22-27 34-8 20 10Q0 27-20 10C-34-8-22-27 0-27Z", k.mark, 'opacity=".5"') : shape("M-33-35Q-16-41 2-41Q-18-36-31-25Q-38-24-33-35Z", WHITE, 'opacity=".13"');
  return shape(SKULL, k.rim, `stroke="${k.rim}" stroke-width="4" stroke-linejoin="round"`) + ears(c, k, tilt ?? DROOP[eyes] ?? 0) + shape(SKULL, fur(c)) + marks +
    (cheeks ? pair(d => dot(d, 7, 6.500, "#ff8fa8", 4), 31).replaceAll("/>", ' opacity=".55"/>') : "") + (face || EYES[eyes](look, k)) + MOUTH[mouth](k) + (set ? phones(k) : "") + cap;
}
/** Bir kedi. arms: ["M..."] ya da işlev (wave), arkada; front: gövdenin önünde, kafanın arkasında; top: her şeyin önünde; cap: şapka; tail: 1 sağ, -1 sol, 0 yok; body: kendi gövde çizimi. */
function cat({ x, y, s = 1, c = "violet", rot = 0, eyes = "ok", mouth = "smile", look = [0, 0], arms = DOWN, back = "", front = "", top = "", cap = "", tail = 1, feet = true, move, delay = 0, cheeks = true, face = "", tilt, set = true, body, nod = 0 }) {
  const k = COATS[c], sway = tail && anim("tail", limb(TAIL, c, 10), (x % 7) / 2);
  const trunk = body ?? shape(TORSO, fur(c), `stroke="${k.rim}" stroke-width="4" stroke-linejoin="round" paint-order="stroke"`) + shape("M-11 22Q0 30 11 22Q12 40 0 47Q-12 40-11 22Z", k.pale, c === "violet" ? 'opacity=".55"' : "") +
    (feet ? pair(d => dot(d, 53, 13, k.rim, 8) + dot(d, 53, 11, k.pale, 6) + line(`M${d - 3} 53v3M${d + 3} 53v3`, k.rim, 1.800), 14) : "");
  const skull = head({ c, k, eyes, mouth, look, cheeks, face, tilt, set, cap });
  const art = back + (sway ? tail < 0 ? flip(sway) : sway : "") + arms.map(a => typeof a === "string" ? limb(a, c) : a(c)).join("") + trunk + front + (nod ? at(0, 0, 1, skull, nod) : skull) + top;
  return at(x, y, s, move ? anim(move, art, delay) : art, rot);
}
const bubble = (x, y, w, h, fill, side, inner = "") => `<g transform="translate(${x} ${y})">${shape(`M${-w / 2 + 16} ${-h / 2}H${w / 2 - 16}A16 16 0 0 1 ${w / 2} ${-h / 2 + 16}V${h / 2 - 16}A16 16 0 0 1 ${w / 2 - 16} ${h / 2}H${side * w * .2 + 9}L${side * w * .36} ${h / 2 + 13}L${side * w * .2 - 9} ${h / 2}H${-w / 2 + 16}A16 16 0 0 1 ${-w / 2} ${h / 2 - 16}V${-h / 2 + 16}A16 16 0 0 1 ${-w / 2 + 16} ${-h / 2}Z`, fill)}${inner}</g>`;
const typing = color => [-13, 0, 13].map((x, i) => anim("bob", dot(x, 0, 4.5, color), (3 - i) * .2)).join("");
const partyHat = (fill, band, r = 0) => at(0, -60, 1, shape("M-19 6Q0 13 19 6L2-38Q0-42-2-38Z", fill) + line("M-13-7Q0-1 14-5M-8-20Q0-16 8-20", band, 5) + dot(0, -40, 7, band), r);
const nightCap = (fill, dark) => shape("M-31-42C-24-78 16-84 42-64C60-50 70-26 64-6C56-24 44-36 30-41Z", fill) + line("M-8-68Q-4-60-5-52M20-71Q24-62 24-50", dark, 4) + line("M-33-39Q0-54 33-39", CREAM, 12) + dot(64, -2, 8.500, CREAM);
const tuft = (x, y, s = 1) => at(x, y, s, line("M-8 0Q-9-9-14-12M0 0V-16M8 0Q9-8 15-10", TEAL, 4));
const mug = (x, y, s = 1, fill = CORAL) => at(x, y, s, line("M20-8C36-10 36 14 18 12", fill, 7) + shape("M-20-18H22V8Q22 20 10 20H-8Q-20 20-20 8Z", fill) + dot(1, -18, 21, "#5b3320", 5) + heart(1, 3, .7, CREAM) + anim("steam", line("M-7-30Q-13-37-7-43T-7-56M8-30Q2-37 8-43T8-56", LILAC, 4)));
const pad = (x, y, s = 1, r = 0) => at(x, y, s, shape("M-34-16C-20-22-14-16 0-16S20-22 34-16C46-10 52 18 42 24C32 30 26 12 14 12H-14C-26 12-32 30-42 24C-52 18-46-10-34-16Z", "#f4efff", `stroke="${PROP}" stroke-width="3"`) + line("M-24-8V4M-30-2H-18", PROP, 5) + dot(20, -7, 4, CORAL) + dot(28, 1, 4, TEAL) + dot(12, 1, 4, AMBER), r);
const ground = (w = 100, y = 207) => `<ellipse cx="160" cy="${y}" rx="${w}" ry="8" fill="#0a0726" opacity=".16"/>`;
const blob = (d = "M52 92C62 34 122 18 176 26C236 34 284 66 284 122C284 178 236 210 162 210C92 210 40 160 52 92Z") => `<path d="${d}" fill="url(#kd-gok)"/>`;
const bits = list => list.map(([x, y, r, fill], i) => box(x - 4, y - 7, 8, 14, 2.5, fill, `transform="rotate(${r} ${x} ${y})"`) + (i % 2 ? "" : dot(x + 13, y - 9, 3.5, [SKY, CORAL, TEAL, AMBER][i % 4]))).join("");
/** Yumak gibi kıvrılmış gövde (uyuyan kedi). */
const loaf = c => { const k = COATS[c]; return shape("M-20-4C6-34 84-26 88 22C90 46 74 56 50 56H-24C-50 56-46 20-20-4Z", fur(c), `stroke="${k.rim}" stroke-width="4" stroke-linejoin="round" paint-order="stroke"`) + shape("M26-16Q66-14 76 18Q56-4 24-6Q16-12 26-16Z", WHITE, 'opacity=".1"') + anim("tail", limb("M78 40C64 62 26 58 4 52", c, 13)); };
const face0 = (c, eyes, mouth, s) => at(0, 0, s, cat({ x: 0, y: 10, c, eyes, mouth, arms: [], tail: 0, body: "" }).replace(/ class="a-[\w-]+"/g, ""));

// ── Sahneler (320×240) ──
const SCENES = {
  giris: () => blob() + ground(122) +
    anim("float", bubble(74, 56, 70, 42, CORAL, 1, typing(WHITE))) + anim("float", bubble(250, 62, 58, 44, TEAL, -1, heart(0, 1, 1.15, WHITE)), 1.4) +
    cat({ x: 58, y: 166, s: .71, c: "coral", eyes: "happy", mouth: "grin", rot: -4, tail: -1 }) +
    cat({ x: 270, y: 166, s: .71, c: "teal", look: [-3, 0], rot: 4 }) +
    cat({ x: 158, y: 150, s: 1, mouth: "grin", tail: 0, arms: [DOWN[0], wave()] }),

  "bos-kanal": () => blob() + shape("M238 28A25 25 0 1 0 262 66A21 21 0 0 1 238 28Z", AMBER) + star(76, 54, .6, LILAC) + star(112, 34, .4, LILAC) + star(278, 104, .45, LILAC) + ground(122, 212) +
    shape("M50 194C40 168 70 158 96 166C140 154 190 154 228 166C254 158 284 168 272 194C278 212 252 217 232 211H90C70 217 44 212 50 194Z", CORAL) + line("M84 186Q160 174 238 186", "#de5b3c", 4) +
    cat({ x: 136, y: 134, s: .96, eyes: "closed", mouth: "tiny", move: "breathe", body: loaf("violet"), arms: [], tail: 0, set: false, cap: nightCap(TEAL, "#209681"), nod: -7, top: hand("M-26 52H-14") + hand("M4 54H14") }) +
    at(245, 178, .44, phones(COATS.violet), 76) + anim("drift", zed(216, 84, .9, WHITE)) + anim("drift", zed(238, 96, 1.2, MINT), 1),

  "arkadas-yok": () => blob() + ground(118) +
    at(226, 156, .84, `<path d="M-45-8L-41-57Q-40-63-34-59L-14-44Q0-46 14-44L34-59Q40-63 41-57L45-8Q48 16 24 24Q34 42 30 57H-30Q-34 42-24 24Q-48 16-45-8Z" fill="#fff" fill-opacity=".1" stroke="#fff" stroke-width="4.500" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="1 11.500"/>` + line("M-8-16Q-8-25 0-25T8-16Q8-9 0-7V-2M0 9V9.100", WHITE, 6, 'opacity=".7"')) +
    cat({ x: 108, y: 148, s: 1.04, look: [4, 0], tail: -1, arms: [DOWN[0], wave()] }) + anim("float", bubble(180, 50, 62, 42, CREAM, -1, heart(0, 1, 1.1, ROSE))) + anim("pulse", dot(266, 118, 14, MINT) + line("M266 112V124M260 118H272", INK, 4.500)),

  "akis-bos": () => blob() + ground(112) + line("M40 40Q160 74 284 34", LILAC, 3) +
    anim("sway", at(82, 52, 1, box(-22, 0, 44, 52, 4, WHITE) + box(-17, 5, 34, 32, 2, "#2a2366") + shape("M2 9A7 7 0 1 0 11 18A6 6 0 0 1 2 9Z", AMBER) + shape("M-17 37V30L-6 24L4 31L11 27L17 31V37Z", TEAL) + box(-3, -6, 6, 13, 2, CORAL), -4)) +
    anim("sway", at(242, 48, 1, box(-22, 0, 44, 52, 4, WHITE) + box(-17, 5, 34, 32, 2, "#ffd9b8") + at(0, 25, 1, face0("coral", "happy", "smile", .27)) + box(-3, -6, 6, 13, 2, TEAL), 5), 1.2) +
    cat({ x: 160, y: 148, s: 1.04, eyes: "wink", arms: HOLD, top: at(0, 42, .82, box(-32, -20, 64, 42, 9, "#f4efff", `stroke="${PROP}" stroke-width="3"`) + box(-12, -28, 24, 12, 4, PROP) + box(17, -14, 9, 6, 2, AMBER) + dot(0, 2, 15, PROP) + dot(0, 2, 10, SKY) + dot(-3, -2, 3, WHITE)) + hand("M-34 38V45") + hand("M34 38V45") }) + anim("twinkle", spark(200, 158, 1.1, CREAM)),

  "bildirim-yok": () => blob() + ground(66, 222) +
    anim("float", shape("M70 196C44 196 42 162 68 160C70 138 100 134 110 150C122 132 150 134 158 150C168 132 200 134 208 152C222 138 250 146 250 164C276 166 274 196 250 196Z", "#d3c9f7") +
      cat({ x: 160, y: 134, s: 1, eyes: "closed", feet: false, arms: ["M-21 27Q-44 32-38 46", "M21 27Q44 32 38 46"], cap: at(0, -76, .94, shape("M-24 14C-18 8-19-2-18-10C-16-26 16-26 18-10C19-2 18 8 24 14Q26 19 20 19H-20Q-26 19-24 14Z", AMBER) + dot(0, 22, 7, "#e39d1c", 5) + dot(0, -24, 4.5, "#e39d1c") + line("M-11 0Q-7 4-3 0M3 0Q7 4 11 0", INK, 3)) }) +
      shape("M84 208C58 208 56 182 82 182C86 168 112 168 120 179C132 168 156 170 162 181C174 170 198 170 206 182C230 177 246 208 220 208Z", WHITE)) +
    anim("twinkle", spark(62, 96, .9, MINT)) + anim("twinkle", spark(262, 84, 1.1, CORAL), 1) + dot(270, 124, 4, SKY) + dot(54, 134, 3.5, CORAL),

  "sunucu-yok": () => blob() + ground(124) +
    shape("M118 200L196 66L274 200Z", CORAL) + shape("M196 66L274 200H236Z", "#de5b3c") + shape("M196 104L222 200H170Z", INK) + shape("M196 104L170 200H156Z", "#ffa287") + line("M196 68V34", LILAC, 4) + anim("flag", shape("M196 34L226 43L196 53Z", MINT)) +
    tuft(286, 203) + tuft(40, 204, .8) + star(70, 48, .6) + star(112, 74, .4) + star(262, 62, .45) +
    cat({ x: 92, y: 151, s: .96, look: [4, 1], tail: -1, arms: [DOWN[0]], top: line("M34 40L122 0", "#9a6a3c", 5) + box(106, -10, 19, 16, 5, WHITE, 'transform="rotate(-24 115 -2)"') + hand("M20 32Q30 42 42 37") }) +
    at(206, 202, 1, line("M-20 4L20-6M-20-6L20 4", "#9a6a3c", 8) + anim("flame", shape("M0-46C14-30 18-22 15-10Q10 0 0 0Q-12 0-15-11C-17-22-6-24 0-46Z", AMBER) + shape("M1-25C8-17 9-11 6-5Q3-1 0-1Q-6-1-7-7C-8-13-2-15 1-25Z", CORAL))),

  "etkinlik-yok": () => blob() + ground(116) + at(208, 122, 1, box(-54, -58, 108, 112, 12, LILAC, 'transform="translate(5 6)"') + box(-54, -58, 108, 112, 12, WHITE) + shape("M-54-46A12 12 0 0 1-42-58H42A12 12 0 0 1 54-46V-30H-54Z", CORAL) + line("M-28-66V-48M28-66V-48", PROP, 6) +
    [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map(i => box(-42 + (i % 4) * 22, -18 + (i >> 2) * 22, 16, 15, 4, "#e6e1f8")).join("") + anim("pulse", at(12, 13, 1, dot(0, 4, 7, CORAL, 6) + dot(-9, -2, 3.200, CORAL) + dot(-3.500, -7, 3.200, CORAL) + dot(3.500, -7, 3.200, CORAL) + dot(9, -2, 3.200, CORAL))), 5) +
    cat({ x: 100, y: 148, s: 1.02, look: [4, -1], mouth: "grin", tail: -1, arms: [DOWN[0]], top: at(62, 22, 1, box(-5, -30, 10, 42, 2, AMBER) + shape("M-5-30H5L0-42Z", CREAM) + shape("M-2-37L0-42L2-37Z", INK) + box(-5, 8, 10, 9, 3, ROSE), 38) + hand("M20 32Q36 42 52 32") }) + dot(62, 58, 4, TEAL) + anim("twinkle", spark(96, 50, .9, SKY)),

  "arama-yok": () => blob() + ground(114) + star(60, 58, .55) + star(150, 34, .5) + star(112, 50, .35) + anim("twinkle", spark(276, 110, .8, AMBER)) +
    anim("float", dot(258, 48, 17, SKY) + line("M232 56C240 66 276 50 284 38", "#ffb693", 5)) +
    line("M190 138L170 206M190 138L212 206M190 138V204", LILAC, 6) +
    cat({ x: 96, y: 149, s: 1.02, eyes: "wink", mouth: "o", tail: -1, arms: [DOWN[0]] }) +
    at(182, 120, 1, box(-54, -11, 32, 22, 6, PROP) + box(-28, -14, 50, 28, 5, TEAL) + box(14, -19, 52, 38, 7, "#209681") + box(58, -23, 12, 46, 5, CREAM) + dot(4, 14, 9, PROP), -32) + at(96, 149, 1.02, hand("M20 32Q50 38 60 11")),

  "ses-bos": () => blob() + ground(108) + cat({ x: 134, y: 146, s: 1.1, eyes: "happy", mouth: "laugh", move: "groove", tail: -1, arms: [UP[0], "M20 30Q50 40 62 22"] }) +
    at(240, 206, 1, line("M-22 0H22M0 0V-74", LILAC, 7) + `<g transform="rotate(-22 0 -78)">${box(-14, -124, 28, 46, 14, CREAM)}${line("M-13-108H13M-13-98H13", "#d8c79e", 3)}${box(-9, -80, 18, 14, 4, PROP)}</g>`) +
    anim("float", note(56, 74, 1.1, TEAL, -8)) + anim("float", note(206, 46, 1, CORAL, 10), 1.3) + anim("float", note(82, 36, .7, SKY, 6), .7),

  davet: () => blob() + ground(104, 212) +
    shape("M76 120L160 76L244 120V200H76Z", "#e8d6a8") +
    anim("peek", cat({ x: 160, y: 118, s: .98, eyes: "happy", mouth: "grin", tail: 0, feet: false, arms: [wave(true), "M20 30Q56 26 66-4"], top: at(74, -24, 1, box(-22, -17, 44, 34, 5, WHITE) + heart(0, 1, 1), 10) })) +
    shape("M76 120L160 176L244 120V196Q244 206 234 206H86Q76 206 76 196Z", CREAM) + shape("M80 204L148 162Q160 172 172 162L240 204Q237 206 234 206H86Q83 206 80 204Z", "#f3e0b2") +
    anim("float", heart(70, 62, 1.1, CORAL, -14)) + anim("float", heart(276, 62, .8, ROSE, 12), 1.2) + anim("twinkle", spark(104, 30, .8)) + dot(52, 104, 4, MINT),

  hata: () => blob() + ground(116) + line("M30 196C60 214 74 186 58 168C46 150 70 142 88 158", LILAC, 6) + line("M292 192C270 212 246 200 262 176C274 156 250 144 232 160", LILAC, 6) +
    cat({ x: 160, y: 148, s: 1.06, eyes: "sad", mouth: "wavy", tail: 0, arms: ["M-21 27Q-46 36-58 18", "M21 27Q46 36 58 18"] }) +
    at(93, 158, 1, box(-12, -11, 24, 22, 6, CORAL) + line("M13-5H22M13 5H22", CREAM, 4), -24) + at(228, 158, 1, box(-13, -13, 25, 26, 6, TEAL) + box(-18, -9, 8, 18, 3, "#209681"), 22) +
    anim("twinkle", line("M76 128L66 116M90 124V110M62 142L48 138", AMBER, 5)) + anim("twinkle", line("M244 128L254 116M230 124V110M258 142L272 138", AMBER, 5), .5) + bubble(160, 46, 52, 44, CORAL, 0, line("M0-10V2M0 11V11.100", WHITE, 6)),

  kayip: () => blob() + star(62, 58, .6) + star(112, 30, .4) + star(290, 112, .5) + star(44, 150, .35) + anim("twinkle", spark(222, 26, .9, AMBER)) +
    at(278, 50, .9, dot(0, 0, 25, CORAL) + dot(-8, -7, 6, "#ffa287") + dot(9, 8, 4, "#de5b3c") + line("M-38 11C-20 22 24 4 38-12", "#ffb693", 5)) + ground(92, 222) +
    at(84, 206, 1, line("M0 6V-76", LILAC, 8) + shape("M-46-84H30L44-69L30-54H-46Z", AMBER) + line("M-32-76V-67H-20M-20-77V-61M-8-77H0V-61H-8ZM12-76V-67H24M24-77V-61", INK, 4) + shape("M46-44H-22L-36-31L-22-18H46Z", CREAM) + line("M-12-31H-11.900M4-31H4.100M20-31H20.100", INK, 6), -5) +
    anim("float", cat({ x: 194, y: 152, s: .98, rot: 7, eyes: "wide", mouth: "wavy", arms: [UP[0], DOWN[1]] }) + line("M168 50Q170 40 178 42T176 56V60M176 69V69.100", MINT, 6)),

  oyun: () => blob() + ground(126) + at(160, 56, 1, box(-42, -38, 84, 84, 14, WHITE) + line("M-14-28V36M14-28V36M-34-10H34M-34 18H34", LILAC, 4) + line("M-31-27L-21-17M-21-27L-31-17M-5-1L5 9M5-1L-5 9M21 23L31 33M31 23L21 33", CORAL, 5) + `<circle cx="26" cy="-22" r="6" fill="none" stroke="${TEAL}" stroke-width="5"/><circle cx="-26" cy="4" r="6" fill="none" stroke="${TEAL}" stroke-width="5"/>`) +
    cat({ x: 88, y: 153, s: .94, mouth: "grin", look: [3, 2], rot: -3, tail: -1, arms: HOLD, top: pad(0, 44, .68) + hand("M-31 38V46") + hand("M31 38V46") }) +
    cat({ x: 232, y: 153, s: .94, c: "coral", eyes: "angry", mouth: "teeth", look: [-3, 1], rot: 3, arms: HOLD, top: pad(0, 44, .68) + hand("M-31 38V46", "coral") + hand("M31 38V46", "coral") }),

  kutlama: () => blob() + ground(122) + bits([[50, 60, 20, CORAL], [98, 28, -30, TEAL], [206, 24, 12, AMBER], [232, 46, 60, SKY], [274, 62, -20, CORAL], [292, 124, 35, TEAL], [32, 120, -40, SKY]]) +
    cat({ x: 266, y: 168, s: .67, c: "sky", eyes: "happy", mouth: "laugh", move: "jump", delay: .4, arms: UP, cap: partyHat(CORAL, CREAM, 8) }) +
    cat({ x: 52, y: 168, s: .67, c: "amber", eyes: "star", mouth: "grin", move: "jump", delay: .8, tail: -1, arms: UP, cap: partyHat(SKY, CREAM, -8) }) +
    cat({ x: 160, y: 152, s: .98, eyes: "happy", mouth: "laugh", move: "jump", tail: 0, arms: UP, cap: partyHat(AMBER, CORAL) }),
};

// ── Çıkartmalar (160×160) ──
const STICKER_ART = {
  selam: ["Selam", () => cat({ x: 74, y: 92, mouth: "grin", tail: -1, arms: [DOWN[0], wave()] }) + line("M150 60Q156 70 152 81M124 62Q126 54 133 51", CORAL, 5)],
  kahkaha: ["Kahkaha", () => cat({ x: 80, y: 88, rot: -8, eyes: "squint", mouth: "laugh", move: "giggle", c: "coral", tail: -1, arms: HOLD, top: shape("M-34 1Q-47 10-42 18Q-34 22-30 12Z", SKY) + shape("M34 1Q47 10 42 18Q34 22 30 12Z", SKY) })],
  aglama: ["Ağlama", () => shape("M16 140C12 126 40 126 50 130H110C124 124 150 128 144 142C140 154 22 154 16 140Z", SKY) + cat({ x: 80, y: 86, eyes: "sad", mouth: "wavy", top: anim("bob", shape("M-27 2Q-35 22-32 44Q-25 50-19 44Q-17 22-19 2Z", SKY) + shape("M27 2Q35 22 32 44Q25 50 19 44Q17 22 19 2Z", SKY)) })],
  kalp: ["Kalp", () => cat({ x: 78, y: 82, eyes: "heart", arms: HOLD, top: anim("pulse", heart(0, 42, 2.1)) + hand("M-29 38Q-28 46-19 48") + hand("M29 38Q28 46 19 48") }) + heart(142, 26, .9, CORAL, 14) + heart(16, 30, .7, ROSE, -16)],
  kizgin: ["Kızgın", () => anim("steam", shape("M26 36C14 36 12 22 24 20C26 8 44 10 44 22C54 24 50 36 42 36Z", LILAC) + shape("M116 36C106 36 106 24 116 22C116 10 134 8 136 20C148 22 146 36 134 36Z", LILAC)) + cat({ x: 80, y: 94, s: .96, c: "coral", eyes: "angry", mouth: "teeth", move: "shake", cheeks: false })],
  onay: ["Onay", () => cat({ x: 66, y: 90, eyes: "wink", mouth: "grin", tail: 0, arms: [DOWN[0]], top: hand("M20 32Q36 44 56 34") }) + at(136, 108, 1, shape("M-8-4L0-30Q10-32 9-20L7-8H16Q21-6 19 0L15 18Q14 21 9 21H-8Z", AMBER) + box(-17, -6, 11, 28, 4, CREAM) + line("M9-1H17M8 7H16M7 14H14", "#e39d1c", 3), 6)],
  sok: ["Şok", () => line("M80 18V6M52 22L44 10M108 22L116 10", CORAL, 6) + cat({ x: 80, y: 94, c: "sky", eyes: "wide", mouth: "wow", cheeks: false, arms: [], top: hand("M-20 34Q-40 34-31 18", "sky") + hand("M20 34Q40 34 31 18", "sky") })],
  uyku: ["Uyku", () => cat({ x: 64, y: 96, s: .9, eyes: "closed", mouth: "tiny", move: "breathe", body: loaf("violet"), arms: [], tail: 0, set: false, cap: nightCap(TEAL, "#209681"), nod: -7, top: hand("M-26 52H-14") + hand("M4 54H14") }) + zed(132, 52, 1.1, SKY) + zed(150, 28, .8, SKY)],
  kahve: ["Kahve", () => cat({ x: 66, y: 88, eyes: "sleepy", tail: -1, arms: [DOWN[0]], top: hand("M20 32Q34 44 48 36") }) + mug(126, 120, .95, CORAL)],
  parti: ["Parti", () => bits([[14, 46, 20, TEAL], [144, 34, -24, CORAL], [150, 84, 50, SKY], [8, 92, -40, AMBER]]) + cat({ x: 76, y: 100, s: .9, eyes: "happy", mouth: "none", tail: 0, arms: [wave(true), DOWN[1]], cap: partyHat(CORAL, CREAM, -8), top: shape("M2 5L46-6L50 11L3 14Z", TEAL) + dot(48, 2, 6, CREAM, 9) + line("M57 2Q66 4 69-2", AMBER, 5) })],
  dogumgunu: ["Doğum günü", () => cat({ x: 80, y: 70, s: .9, eyes: "happy", mouth: "grin", feet: false, tail: 0 }) + at(80, 130, 1, line("M-20-22V-32M0-24V-36M20-22V-32", SKY, 5) + anim("flame", [-20, 0, 20].map((x, i) => shape(`M${x} ${i === 1 ? -51 : -47}q6 8 0 13q-6-5 0-13Z`, AMBER)).join("")) + box(-46, -22, 92, 38, 8, "#f7a8c0") + shape("M-46-14A8 8 0 0 1-38-22H38A8 8 0 0 1 46-14V-6Q38 4 30-4Q22 6 14-4Q6 6-2-4Q-10 6-18-4Q-26 6-34-4Q-42 4-46-6Z", CREAM) + box(-56, 14, 112, 9, 4.5, SKY) + dot(-26, 7, 3.5, CORAL) + dot(0, 9, 3.5, TEAL) + dot(26, 7, 3.5, CORAL))],
  dusunme: ["Düşünme", () => cat({ x: 66, y: 94, mouth: "smirk", look: [4, -3], tail: -1, arms: [DOWN[0]], top: line("M15-24Q24-30 32-22", WHITE, 4) + hand("M21 34Q34 44 12 24") }) + dot(112, 40, 4.500, CREAM) + dot(122, 29, 6, CREAM) + dot(138, 14, 15, CREAM) + line("M133 10Q134 4 140 5T140 14V16M140 23V23.100", INK, 4)],
  havali: ["Havalı", () => cat({ x: 78, y: 90, mouth: "smirk", rot: -5, arms: ["M-21 27Q-46 32-28 44", "M21 27Q46 32 28 44"], face: line("M-42-15H42", "#0b0924", 6) + shape("M-38-17H-5Q-3 8-21 8Q-39 8-38-17Z", "#0b0924") + shape("M38-17H5Q3 8 21 8Q39 8 38-17Z", "#0b0924") + line("M-31-10L-22-1M11-10L20-1", MINT, 4, 'opacity=".8"') }) + spark(140, 30, 1.3) + spark(18, 34, .8)],
  alkis: ["Alkış", () => cat({ x: 80, y: 86, c: "teal", eyes: "happy", mouth: "grin", tail: 0, arms: HOLD, top: anim("clap", `<g>${hand("M-26 42L-9 36", "teal")}</g><g>${hand("M26 42L9 36", "teal")}</g>`) }) + line("M28 140L18 148M132 140L142 148M80 152V158", AMBER, 6)],
  kacis: ["Kaçış", () => line("M6 66H26M2 88H22M8 110H26", SKY, 6) + shape("M18 142C10 142 10 130 20 130C24 120 40 122 40 132C48 134 46 142 40 142Z", LILAC) + cat({ x: 90, y: 86, rot: 13, eyes: "wide", mouth: "teeth", look: [-3, 0], feet: false, move: "giggle", tail: -1, arms: ["M-20 26Q-46 24-52 40", "M20 28Q48 34 54 20"], back: limb("M-16 48L-30 62L-44 56", "violet") + limb("M16 48L30 62L44 54", "violet") })],
  gg: ["GG", () => cat({ x: 80, y: 78, s: .92, eyes: "star", mouth: "grin", feet: false, tail: 0, arms: UP }) + at(80, 136, 1, shape("M-60-20L56-26L62 18L-54 24Z", AMBER) + line("M-12-9Q-34-16-34 1T-14 13V3H-23M32-10Q10-17 10 0T30 12V2H21", INK, 7), -3)],
  muzik: ["Müzik", () => cat({ x: 78, y: 94, eyes: "closed", move: "groove" }) + note(144, 30, 1.2, TEAL, 8) + note(16, 36, .9, CORAL, -10)],
  misir: ["Patlamış mısır", () => cat({ x: 80, y: 76, look: [0, 2], mouth: "grin", feet: false, tail: 0, arms: ["M-21 26Q-46 34-40 50", "M21 26Q46 34 40 50"] }) + dot(56, 116, 9, CREAM) + dot(72, 110, 10, CREAM) + dot(90, 110, 10, WHITE) + dot(105, 116, 9, CREAM) + shape("M44 116H116L108 156H52Z", WHITE) + shape("M44 116H58L63 156H52ZM73 116H87L85 156H75ZM102 116H116L108 156H97Z", CORAL) + hand("M40 124Q42 136 52 136") + hand("M120 124Q118 136 108 136")],
  sarilma: ["Sarılma", () => cat({ x: 44, y: 98, s: .77, rot: 6, eyes: "closed", tail: -1, arms: [DOWN[0]] }) + cat({ x: 116, y: 98, s: .77, rot: -6, c: "coral", eyes: "closed", arms: [DOWN[1]] }) + anim("pulse", heart(80, 128, 1.5)) + hand("M60 124Q64 134 73 135") + hand("M100 124Q96 134 87 135", "coral") + heart(80, 26, 1, CORAL)],
  olmaz: ["Olmaz", () => cat({ x: 78, y: 90, c: "amber", eyes: "sleepy", mouth: "flat", cheeks: false, tail: 0, arms: [], top: hand("M-28 48L20 30", "amber") + hand("M28 48L-20 30", "amber") }) + line("M132 18L148 34M148 18L132 34", ROSE, 7)],
};

export const STICKERS = Object.entries(STICKER_ART).map(([id, [label]]) => ({ id, label }));

/** Tüylerin ve gökyüzünün geçişleri sayfada bir kez durur: her çizim aynı kimliği kullanır, gizli bir kutuda kalan kopya ötekileri renksiz bırakmaz. */
const DEFS = `<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0" style="position:absolute" aria-hidden="true">${Object.entries(COATS).map(([c, { fur: [a, b] }]) => `<linearGradient id="kd-${c}" gradientUnits="userSpaceOnUse" x1="0" y1="-60" x2="0" y2="56"><stop stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>`).join("")}<linearGradient id="kd-gok" x2=".8" y2="1"><stop style="stop-color:oklch(from var(--accent) calc(l + .07) c h)"/><stop offset="1" style="stop-color:oklch(from var(--accent) calc(l - .11) c calc(h + 6))"/></linearGradient></svg>`;
const parsed = text => document.importNode(new DOMParser().parseFromString(text, "image/svg+xml").documentElement, true);
const cache = new Map(); let defs = null;
function build(key, viewBox, markup) {
  if (!defs) document.body.append(defs = parsed(DEFS));
  if (!cache.has(key)) cache.set(key, parsed(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}">${markup()}</svg>`));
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
  const svg = build(`f:${eyes}`, "-62 -68 124 100", () => cat({ x: 0, y: 0, eyes, mouth: eyes === "sad" ? "wavy" : "grin", arms: [], tail: 0, body: "" }));
  svg.setAttribute("class", "face"); svg.setAttribute("width", size); svg.setAttribute("height", size); svg.setAttribute("aria-hidden", "true");
  return svg;
}
/** Çıkartma; kenarındaki beyaz kesim payı aynı çizimin kalın beyaz kopyasıdır. Bilinmeyen kimlikte null. */
export function sticker(id, size = 140) {
  if (!Object.hasOwn(STICKER_ART, id)) return null;
  const [label, draw] = STICKER_ART[id];
  const svg = build(`c:${id}`, "-8 -8 176 176", () => `<g class="cut">${draw().replace(/ class="a-[\w-]+"/g, "")}</g>${draw()}`);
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
