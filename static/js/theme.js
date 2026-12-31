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
export const preset = id => PRESETS.find(p => p[0] === id)?.[2] || null;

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
