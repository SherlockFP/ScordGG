// Tema verisi ve renk hesabı. Arayüz içermez, başka modül çağırmaz (tests/theme.mjs doğrudan çalıştırır).

/** Özel bir temayı tanımlayan yedi renk, kodda da bu sırayla durur. Kalan bütün tonlar base.css içinde bunlardan türer. */
export const PARTS = [["bg", "Arka plan", "En sol şerit ve kenarlar"], ["side", "Kenar çubuğu", "Kanal ve üye listeleri"], ["main", "Sohbet alanı", "Mesajların arkası"], ["raise", "Kutular", "Yazma alanı, kartlar"],
  ["text", "Yazı", "Mesajlar ve başlıklar"], ["soft", "Soluk yazı", "Saat, açıklama, pasif kanal"], ["accent", "Vurgu", "Düğme, seçim, bağlantı"]];
const KEYS = PARTS.map(p => p[0]);

/** css/base.css içinde tanımlı temalar: [kimlik, ad, açıklama] */
export const THEMES = [["klasik", "Klasik", "Gece laciverti, indigo"], ["gun", "Gün", "Açık ve sıcak"], ["gece", "Gece", "Koyu gri, kehribar"], ["okyanus", "Okyanus", "Koyu mavi, turkuaz"],
  ["orman", "Orman", "Koyu yeşil, filiz"], ["gunbatimi", "Gün batımı", "Bordo, mercan"], ["karanlik", "Zifiri", "OLED için tam siyah"]];
/** Yedi renkle tanımlı hazır temalar: [kimlik, ad, renkler]. Hepsi tests/theme.mjs içinde kontrast denetiminden geçer. */
export const PRESETS = [
  ["safir", "Safir", "0f172a 172136 1e293b 334155 f8fafc a9b6ca 3b82f6"],
  ["zumrut", "Zümrüt", "043b2d 054a39 065a45 076a51 ecfdf5 90f0c9 10b981"],
  ["yakut", "Yakut", "4c0f12 5f1518 6f191c 8a2125 fef2f2 ffc4c4 fb5a5a"],
  ["altin", "Altın", "341402 451a03 54230a 78350f fef3c7 fcd34d f59e0b"],
  ["geceyarisi", "Gece yarısı", "0d0a1a 15112b 1a1533 2d2554 e8e0ff a79ade 8b5cf6"],
  ["siber", "Siberpunk", "0a0a0f 140a1f 1a0a2e 2a0a4e 00ffcc a0a0c4 ff00ff"],
  ["ios", "iOS", "1c1c1e 242426 2c2c2e 3a3a3c f5f5f7 aeaeb5 0a84ff"],
  ["uyari", "İkaz", "1a1a00 222200 2a2a00 3a3a00 ffffcc cccc00 ffcc00"],
  ["komur", "Kömür", "000000 141414 1a1a1a 2d2d2d ffffff a3a3a3 6366f1"],
  ["aurora", "Aurora", "050814 0a1024 0f1733 1a2548 eef2ff a3b3ea 8b5cf6"],
  ["kor", "Kor", "0c0404 1a0a0a 241010 3d1c1c fff5f5 dda5a5 f97316"],
  ["arduvaz", "Arduvaz", "0f1114 161a20 1c222b 2a3340 f1f5f9 9fb0c6 0ea5e9"],
  ["kuzey", "Kuzey", "242933 2b303b 2e3440 3b4252 eceff4 b4bfd1 88c0d0"],
  ["kahve", "Kahve", "1b1210 241916 2b1e1a 3e2c26 f6e9df cbae9c d9a066"],
  ["kar", "Kar", "e3e5e9 eff0f3 ffffff f3f4f6 0b0b0c 5c6068 3b82f6"],
  ["kagit", "Kağıt", "e6dac0 eee3cd faf4e6 efe5cf 382c1d 6b573a b4532a"],
  ["sakura", "Sakura", "f3d5de f8e3e9 fff7f9 fae8ed 40202c 7d4f60 d6336c"],
  ["lavanta", "Lavanta", "ded6f2 e9e3f8 fbf9ff efeafb 2a1f47 625688 7048e8"],
].map(([id, name, hex]) => [id, name, Object.fromEntries(hex.split(" ").map((c, i) => [KEYS[i], `#${c}`]))]);
/** Karakterli temalar: renkleri buradan, biçimi (köşe, kenar, yazı tipi, zemin çizimi, süs) css/themes.css içindeki [data-char="kimlik"] kurallarından gelir.
 *  [kimlik, ad, açıklama, renkler, yazının altına gelebilecek en zor zemin rengi, arama sözcükleri]. */
export const CHARACTERS = [
  ["geceb", "Gece Boğazı", "Kulaklıklı kedi, erguvan, çay", "0b0928 120f36 17133f 2a2262 f6f1ff cfc4f3 cf8bff", "#54477f", "istanbul deniz köprü kedi mor lila koyu tablo"],
  ["bogaz", "Boğaz Gecesi", "Koyu su, köprü ışıkları", "06121c 0a1c2b 0b2133 15364d eaf3f9 9fbdd0 f6b95a", "#1d4761", "istanbul deniz vapur köprü lacivert koyu"],
  ["cay", "Çay Bahçesi", "İnce belli, kareli örtü", "ead9bd f5e8d0 fdf6e8 f3e2c6 3b1a12 703f31 b3261e", "#eebb9a", "kırmızı krem açık bardak"],
  ["kaset", "Kaset 90'lar", "Kalın çizgi, düz renk", "ffd05c a9e7dc fffaf0 ffe0ea 1c1433 4b4266 e8346f", "#c9bfd6", "retro müzik neşeli açık sarı nane"],
  ["terminal", "Terminal", "Yeşil fosfor, imleç", "040704 070d08 0a100b 132016 c4f7c8 78c584 3dff74", "#12301a", "hacker mono kod siyah koyu"],
  ["defter", "Defter", "Çizgili kağıt, fosforlu kalem", "e2d8c3 f3ecdb fefdf6 f1ecdc 1f2a4d 4e5772 2456c9", "#ccd4e3", "okul el yazısı açık kağıt"],
  ["kapadokya", "Kapadokya", "Gün doğumu, balonlar", "241326 2f1830 3a1f38 54304a fff0e2 e6c0ae ff9d5c", "#70493a", "peri bacası sıcak mor turuncu koyu"],
  ["piksel", "Piksel", "8 bit köşeler, adım adım", "13112b 1b1940 222049 34316d f6f3ff b7b1e4 ffcc33", "#3a3672", "oyun retro atari mor koyu"],
  ["kartanesi", "Kar Tanesi", "Buz mavisi, usul kar", "cfe0ec e2eef6 f6fbfe e4eff7 14283a 3f586e 1d6fc0", "#b9d4e6", "kış buz açık mavi beyaz"],
  ["cini", "Çini", "Kobalt ve turkuaz İznik", "06153a 0a1f52 0c265f 16397f f4f8ff b9cef2 35cfd0", "#1c5a86", "iznik motif lale mavi koyu"],
  ["uzay", "Uzay", "Kayan yıldızlar, yörünge", "04040d 0a0a1c 0c0c22 1d1c42 eeedff b9b7e2 8f9bff", "#4a3f86", "gezegen yıldız koyu siyah mor"],
  ["lunapark", "Lunapark", "Ampul dizisi, dönme dolap", "1e0d1c 2a1428 331a30 4a2944 fff1dd e4bda6 ffb72e", "#6b4a36", "panayır gece sıcak koyu"],
  ["gazete", "Gazete", "Mürekkep, serif, tek kırmızı", "dcd6c8 eae5d9 f7f4ec ebe6d9 151310 544f47 ad1a1f", "#ddd7c9", "siyah beyaz açık basılı"],
].map(([id, name, hint, hex, worst, words]) => [id, name, hint, Object.fromEntries(hex.split(" ").map((c, i) => [KEYS[i], `#${c}`])), worst, words]);
export const character = id => CHARACTERS.find(c => c[0] === id)?.[3] || null;
/** Hazır temanın renkleri; css içinde tanımlı olanda null. */
export const preset = id => PRESETS.find(p => p[0] === id)?.[2] || character(id);

const rgb = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
const hex = v => "#" + v.map(x => Math.round(Math.max(0, Math.min(255, x))).toString(16).padStart(2, "0")).join("");
export const mix = (a, b, k) => { const x = rgb(a), y = rgb(b); return hex(x.map((v, i) => v + (y[i] - v) * k)); };
/** Bağıl parlaklık (WCAG), 0 siyah, 1 beyaz. */
export const luma = c => { const [r, g, b] = rgb(c).map(v => v / 255).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return .2126 * r + .7152 * g + .0722 * b; };
export const contrast = (a, b) => { const [x, y] = [luma(a), luma(b)].sort((p, q) => q - p); return (x + .05) / (y + .05); };
/** Vurgu renginin üstüne yazılacak yazının rengi. */
export const onAccent = c => luma(c) > .18 ? "#15120b" : "#ffffff";
export const isLight = c => luma(c.main) > .3;

const SURFACES = [["side", "kenar çubuğunda"], ["main", "sohbet alanında"], ["raise", "kutularda"]];
/** Okunurluk sorunları, kullanıcıya gösterilecek cümleler halinde. */
export function problems(c) {
  const low = key => SURFACES.filter(([s]) => contrast(c[key], c[s]) < 4.5).map(s => s[1]), join = l => l.length > 1 ? `${l.slice(0, -1).join(", ")} ve ${l.at(-1)}` : l[0], out = [];
  for (const [key, name] of [["text", "Yazı"], ["soft", "Soluk yazı"]]) { const l = low(key); if (l.length) out.push(`${name} ${join(l)} zor okunuyor.`); }
  if (contrast(c.accent, c.main) < 2) out.push("Vurgu rengi sohbet alanından zor ayrılıyor.");
  return out;
}
/** Renkleri olabildiğince az değiştirerek okunur hale getirir. */
export function repair(c) {
  c = { ...c };
  const end = luma(c.main) > .18 ? "#000000" : "#ffffff", back = end === "#000000" ? "#ffffff" : "#000000";
  const bad = (key, need = 4.5) => SURFACES.some(([s]) => contrast(c[key], c[s]) < need);
  for (let i = 0; i < 40 && SURFACES.some(([s]) => contrast(end, c[s]) < 5); i++) for (const [s] of SURFACES) if (contrast(end, c[s]) < 5) c[s] = mix(c[s], back, .08);
  for (const key of ["text", "soft"]) for (let i = 0; i < 80 && bad(key); i++) c[key] = i < 78 ? mix(c[key], end, .06) : end;
  for (let i = 0; i < 40 && contrast(c.accent, c.main) < 2; i++) c.accent = mix(c.accent, end, .06);
  return c;
}

const hsl = (h, s, l) => { const f = n => { const k = (n + h / 30) % 12; return 255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))); }; return hex([f(0), f(8), f(4)]); };
/** Uyumlu, okunur, rastgele bir tema. */
export function surprise(r = Math.random) {
  const h = r() * 360, a = (h + [0, 35, 150, 180, 210, 325][Math.floor(r() * 6)]) % 360, s = .18 + r() * .4;
  return repair(r() < .3 ? { bg: hsl(h, s, .86), side: hsl(h, s, .92), main: hsl(h, s, .98), raise: hsl(h, s, .94), text: hsl(h, .3, .12), soft: hsl(h, .2, .38), accent: hsl(a, .7, .48) }
    : { bg: hsl(h, s, .05), side: hsl(h, s, .08), main: hsl(h, s, .11), raise: hsl(h, s, .18), text: hsl(h, .35, .95), soft: hsl(h, .25, .72), accent: hsl(a, .82, .63) });
}

// ── Paylaşım kodu ── <tema:Ad:42 onaltılık hane>. Sohbete yazılınca kart olarak görünür, bkz. views/theme-studio.js
export const CODE = /^<tema:([^<>:\n]{1,24}):([0-9a-f]{42})>$/i;
export const cleanName = name => name.replace(/[<>:\s]+/g, " ").trim().slice(0, 24) || "Temam";
export const pack = c => KEYS.map(k => c[k].slice(1)).join("").toLowerCase();
export const unpack = s => typeof s === "string" && /^[0-9a-f]{42}$/i.test(s) ? Object.fromEntries(KEYS.map((k, i) => [k, `#${s.slice(i * 6, i * 6 + 6).toLowerCase()}`])) : null;
export const encode = (name, c) => `<tema:${cleanName(name)}:${pack(c)}>`;
/** Metnin içindeki ilk tema kodu → {name, colors} ya da null. */
export function decode(text) {
  const m = /<tema:([^<>:\n]{1,24}):([0-9a-f]{42})>/i.exec(text);
  return m && { name: cleanName(m[1]), colors: unpack(m[2]) };
}

// ── Saate göre tema ──
const minutes = t => { const m = /^(\d\d?):(\d\d)$/.exec(t); return m ? m[1] * 60 + +m[2] : 0; };
/** at, from ile to arasında mı? Gece yarısını aşan aralık da olur. */
export const within = (at, from, to) => { const [a, f, t] = [at, from, to].map(minutes); return f <= t ? a >= f && a < t : a >= f || a < t; };
