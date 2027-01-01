// Web Audio ile QuietStack CC0 örnekleri ve yerleşik sentez.
import { S, on, pref } from "./store.js";
import { ac, panner } from "./voice/ctx.js";

let bus, hiss, target = null; // target: ses panosunda çalınan sesin kendi düzeyi
function output() {
  const ctx = ac();
  if (!bus) {
    bus = new GainNode(ctx, { gain: (pref("soundVolume") / 100) ** 1.5 });
    bus.connect(new DynamicsCompressorNode(ctx, { threshold: -14, ratio: 6, release: .15 })).connect(ctx.destination);
  }
  const level = (pref("soundVolume") / 100) ** 1.5;
  if (bus.gain.value !== level) bus.gain.setTargetAtTime(level, ctx.currentTime, .012);
  return ctx;
}
function noiseBuffer(ctx) {
  if (!hiss) {
    hiss = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = hiss.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  return hiss;
}
/** Yumuşak girip üstel sönen zarf. */
function shape(ctx, node, at, len, gain, attack) {
  const g = new GainNode(ctx, { gain: 0 });
  if (node instanceof OscillatorNode) node.onended = () => g.disconnect();
  g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(gain, at + attack); g.gain.exponentialRampToValueAtTime(.0001, at + len);
  node.connect(g).connect(target || bus);
}
function tone(freq, { at = 0, len = .2, to, type = "sine", gain = .3, attack = .006, wobble, detune = 0 } = {}) {
  const ctx = output(), t = ctx.currentTime + at + .01, o = new OscillatorNode(ctx, { type, frequency: freq, detune });
  if (to) { o.frequency.setValueAtTime(freq, t); o.frequency.exponentialRampToValueAtTime(to, t + len); }
  if (wobble) { const l = new OscillatorNode(ctx, { frequency: wobble[0] }), g = new GainNode(ctx, { gain: wobble[1] }); l.connect(g).connect(o.frequency); l.start(t); l.stop(t + len); }
  shape(ctx, o, t, len, gain, attack);
  o.start(t); o.stop(t + len + .02);
}
function noise({ at = 0, len = .2, freq = 1000, to, q = 1, type = "bandpass", gain = .4, attack = .002 } = {}) {
  const ctx = output(), t = ctx.currentTime + at + .01, n = new AudioBufferSourceNode(ctx, { buffer: noiseBuffer(ctx), loop: true }), f = new BiquadFilterNode(ctx, { type, frequency: freq, Q: q });
  if (to) { f.frequency.setValueAtTime(freq, t); f.frequency.exponentialRampToValueAtTime(to, t + len); }
  n.connect(f); shape(ctx, f, t, len, gain, attack);
  n.start(t, Math.random()); n.stop(t + len + .02);
}
/** Karakterli temanın çalgısı. Ezgi değişmez, yalnızca tınısı: hangi olay olduğu yine tanınır. */
const VOICES = {
  geceb: (f, at, g, len) => velvet(f, at, g, len),
  bogaz: (f, at, g, len) => { tone(f / 2, { at, len: len * 1.5, gain: g, attack: .03 }); tone(f, { at, len: len * 1.2, gain: g * .4, attack: .02, wobble: [5, 3] }); noise({ at, len: len * 1.6, freq: 500, to: 260, q: .5, gain: g * .18, attack: .08 }); },
  cay: (f, at, g, len) => { for (const [k, v] of [[1, .7], [2.76, .5], [5.4, .22]]) tone(f * k, { at, len: len * 1.5 / Math.sqrt(k), gain: g * v, attack: .001 }); },
  kaset: (f, at, g, len) => { for (const d of [-9, 9]) tone(f, { at, len, gain: g * .36, type: "triangle", detune: d, wobble: [6, 5] }); tone(f / 2, { at, len, gain: g * .5, type: "triangle" }); },
  terminal: (f, at, g, len) => { tone(f, { at, len: Math.min(.09, len), gain: g * .32, type: "square", attack: .001 }); noise({ at, len: .018, freq: 3200, gain: g * .5 }); },
  defter: (f, at, g, len) => { noise({ at, len: .07, freq: 2600, to: 4200, q: .8, gain: g * .45, attack: .012 }); tone(f, { at, len: len * .6, gain: g * .75, type: "triangle", attack: .004 }); },
  kapadokya: (f, at, g, len) => { tone(f, { at, len: len * 1.4, gain: g * .8, attack: .05, wobble: [4.5, 6] }); noise({ at, len: len * 1.1, freq: f * 2, q: 6, gain: g * .5, attack: .05 }); },
  piksel: (f, at, g, len) => { tone(f, { at, len: Math.min(.06, len), gain: g * .3, type: "square", attack: .001 }); tone(f * 1.5, { at: at + .045, len: len * .6, gain: g * .26, type: "square", attack: .001 }); },
  kartanesi: (f, at, g, len) => { tone(f * 2, { at, len: len * 1.6, gain: g * .55, attack: .002 }); tone(f * 6.02, { at, len: len * .7, gain: g * .18, attack: .001 }); tone(f * 4, { at: at + .05, len, gain: g * .16, attack: .002 }); },
  cini: (f, at, g, len) => { for (const [k, v] of [[1, .6], [2, .34], [3, .2], [4, .1]]) tone(f * k, { at, len: len * 1.3 / k ** .6, gain: g * v, type: "triangle", attack: .001 }); tone(f, { at: at + .07, len: len * .8, gain: g * .3, type: "triangle", attack: .001 }); },
  uzay: (f, at, g, len) => [1, .45, .2].forEach((v, i) => tone(f, { at: at + i * .13, len: len * 1.2, gain: g * v * .8, attack: .01, wobble: [9, f * .012] })),
  lunapark: (f, at, g, len) => { tone(f, { at, len, gain: g * .42, type: "triangle", attack: .02, wobble: [7, 7] }); tone(f * 2, { at, len, gain: g * .34, attack: .02 }); tone(f * 3, { at, len: len * .5, gain: g * .1, attack: .01 }); },
  gazete: (f, at, g, len) => { noise({ at, len: .035, freq: 1900, q: 1.2, gain: g * 1.3, attack: .001 }); noise({ at: at + .03, len: .03, freq: 700, gain: g * .8 }); tone(f * 2, { at, len: len * .9, gain: g * .28, attack: .001 }); },
};
function velvet(f, at, gain, len) {
  tone(f, { at, gain: gain * .78, len, attack: .009 });
  tone(f / 2, { at, gain: gain * .36, len: len * 1.25, attack: .016 });
  tone(f * 2.01, { at, gain: gain * .12, len: len * .42, attack: .004 });
}
const mallet = (freq, at, gain = .28, len = .45) => (VOICES[document.documentElement.dataset.sound] || velvet)(freq, at, gain, len);
const kick = at => tone(150, { at, len: .3, to: 42, gain: .9, attack: .002 });
const snare = at => { noise({ at, len: .16, freq: 2200, q: .6, gain: .5 }); tone(190, { at, len: .1, gain: .3, type: "triangle" }); };

const UI = {
  message: () => { mallet(784, 0, .2, .22); mallet(1047, .07, .16, .26); },
  mention: () => { mallet(880, 0, .3, .3); mallet(1175, .09, .3, .3); mallet(1568, .18, .26, .45); },
  join: () => { mallet(523, 0, .24, .3); mallet(784, .09, .26, .42); },
  leave: () => { mallet(784, 0, .22, .28); mallet(523, .09, .24, .42); },
  mute: () => tone(440, { len: .1, to: 300, gain: .26, type: "triangle" }),
  unmute: () => tone(360, { len: .1, to: 540, gain: .26, type: "triangle" }),
  deafen: () => { tone(330, { len: .12, to: 180, gain: .28, type: "triangle" }); tone(180, { at: .09, len: .14, to: 110, gain: .24, type: "triangle" }); },
  undeafen: () => { tone(180, { len: .1, to: 300, gain: .24, type: "triangle" }); tone(300, { at: .09, len: .14, to: 520, gain: .26, type: "triangle" }); },
  dm: () => { mallet(988, 0, .22, .24); mallet(1319, .08, .2, .22); mallet(988, .16, .12, .3); },
  stream: () => { tone(330, { len: .14, to: 520, gain: .2, attack: .02 }); mallet(784, .12, .2, .28); mallet(1175, .2, .22, .5); },
  streamEnd: () => { mallet(1175, 0, .18, .24); mallet(784, .08, .18, .26); tone(420, { at: .16, len: .2, to: 240, gain: .18, attack: .02 }); },
  friend: () => { mallet(659, 0, .22, .2); mallet(880, .08, .22, .2); mallet(1109, .16, .24, .5); },
  friendYes: () => { mallet(523, 0, .24, .3); mallet(659, .08, .24, .3); mallet(784, .16, .24, .3); mallet(1047, .26, .26, .6); },
  serverJoin: () => { mallet(440, 0, .24, .25); mallet(554, .08, .24, .25); mallet(659, .16, .26, .5); },
  serverLeave: () => { mallet(659, 0, .22, .25); mallet(554, .08, .2, .25); mallet(440, .16, .22, .5); },
  error: () => { tone(220, { len: .13, gain: .2, type: "triangle" }); tone(175, { at: .15, len: .2, gain: .2, type: "triangle" }); },
  success: () => [523, 659, 784, 1047].forEach((f, i) => mallet(f, i * .075, .24, .4)),
  call: () => [[659, 0], [784, .16], [988, .32], [784, .48], [659, .9], [784, 1.06], [988, 1.22], [1319, 1.38]].forEach(([f, t]) => mallet(f, t, .3, .5)),
  ring: () => { for (const at of [0, .5]) { tone(440, { at, len: .42, gain: .1, attack: .03 }); tone(554, { at, len: .42, gain: .08, attack: .03 }); } },
  place: () => { noise({ len: .03, freq: 900, q: 1.5, gain: .35, attack: .001 }); tone(210, { len: .07, to: 130, gain: .3, type: "triangle", attack: .001 }); },
  capture: () => { noise({ len: .05, freq: 1500, q: 1, gain: .5, attack: .001 }); tone(260, { len: .09, to: 110, gain: .36, type: "triangle", attack: .001 }); noise({ at: .06, len: .03, freq: 800, gain: .3 }); },
  check: () => { mallet(932, 0, .22, .16); mallet(698, .1, .24, .34); },
  dice: () => { for (const at of [0, .09, .2, .34, .52]) noise({ at, len: .035, freq: 1700 - at * 1400, q: 2.2, gain: .5 - at * .5, attack: .001 }); tone(170, { at: .55, len: .08, to: 120, gain: .2, type: "triangle", attack: .001 }); },
  card: () => noise({ len: .09, freq: 2600, to: 5200, q: .7, gain: .22, attack: .012 }),
  end: () => { tone(420, { len: .16, gain: .22 }); tone(310, { at: .17, len: .28, gain: .22 }); },
};
const sampleUrl = file => new URL("../sfx/" + file + ".wav", import.meta.url).href;
const PACK = {
  message: ["ui-click-04", .82], dm: ["ui-notification-04", 1.14],
  mention: ["ui-notification-01", 1.08], join: ["power-up-01", 1.16],
  leave: ["whoosh-01", 1.22], mute: ["ui-click-01", .78],
  unmute: ["ui-click-01", 1.22], stream: ["power-up-05", 1],
  streamEnd: ["whoosh-03", 1.25], friend: ["ui-notification-04", .86],
  friendYes: ["power-up-01", .9], error: ["glitch-02", .94]
};
function sample(name) {
  const [file, rate] = PACK[name], ctx = output();
  let done = false;
  const enabled = () => pref("effectPack") === "pulse" && pref("sounds") && pref("soundVolume");
  // İlk indirme uzarsa aynı olayı iki kere duyurmadan senteze dön.
  const fallback = () => {
    if (!done && enabled()) UI[name]?.();
    done = true;
  };
  const timer = setTimeout(fallback, 160);
  decoded(sampleUrl(file)).then(buffer => {
    clearTimeout(timer);
    if (done || !enabled()) return;
    const src = new AudioBufferSourceNode(ctx, { buffer, playbackRate: rate });
    src.connect(bus); src.onended = () => src.disconnect(); src.start();
    done = true;
  }).catch(() => { clearTimeout(timer); fallback(); });
}
/** Arayüz sesi çalar. Bilinmeyen adlar sessizce geçilir. */
let lastMessage = -Infinity;
export function play(name) {
  if (!pref("sounds") || !pref("soundVolume")) return;
  if (name === "message" || name === "dm") {
    const now = performance.now();
    if (now - lastMessage < 320) return;
    lastMessage = now;
  }
  if (pref("effectPack") === "pulse" && Object.hasOwn(PACK, name)) sample(name); else UI[name]?.();
}
on("server_add", () => play("serverJoin")); on("server_remove", () => play("serverLeave")); on("error", () => S.me && play("error"));

const BOARD = {
  parazit: ["Parazit", "zap", "glitch-06"],
  darbe: ["Darbe", "drum", "impact-02"],
  tokvurus: ["Tok vuruş", "drum", "impact-04"],
  ucus: ["Uçuş", "rocket", "whoosh-03"],
  sarj: ["Şarj", "sparkles", "power-up-05"],
  davul: ["Davul", "drum", () => { snare(0); snare(.14); kick(.28); noise({ at: .42, len: .9, freq: 7500, q: .4, gain: .35, type: "highpass" }); kick(.42); }],
  alkis: ["Alkış", "hand", () => { for (let i = 0; i < 70; i++) { const at = Math.random() * 2.1; noise({ at, len: .035 + Math.random() * .03, freq: 900 + Math.random() * 1500, q: 1.4, gain: .3 * Math.min(1, at * 4 + .2, (2.3 - at) * 1.4) }); } }],
  korna: ["Korna", "megaphone", () => { for (const [at, len] of [[0, .16], [.22, .8]]) for (const f of [349, 440, 523]) { tone(f, { at, len, type: "sawtooth", gain: .16, attack: .015 }); tone(f, { at, len, type: "square", gain: .05, detune: 9 }); } }],
  zil: ["Zil", "bell", () => { for (const [r, g] of [[1, .4], [2.01, .22], [2.8, .16], [4.1, .1], [5.4, .06]]) tone(830 * r, { len: 1.8 / Math.sqrt(r), gain: g, attack: .002 }); }],
  dusus: ["Düşüş", "arrow-down", () => { tone(1100, { len: 1.15, to: 90, gain: .3, wobble: [7, 24] }); noise({ at: 1.15, len: .3, freq: 160, q: .5, gain: 1, type: "lowpass" }); kick(1.15); }],
  lazer: ["Lazer", "zap", () => [0, .13, .26].forEach(at => tone(1900, { at, len: .15, to: 160, type: "sawtooth", gain: .2, attack: .002 }))],
  bip: ["Bip", "radio", () => tone(1000, { len: .6, gain: .32, attack: .004 })],
  husran: ["Hüsran", "frown", () => [[466, 0, .3], [440, .32, .3], [415, .64, .3], [392, .96, 1]].forEach(([f, at, len]) => { tone(f, { at, len, type: "sawtooth", gain: .16, attack: .03, wobble: len > .5 ? [6, 9] : null }); tone(f / 2, { at, len, type: "triangle", gain: .22, attack: .03 }); })],
  zafer: ["Zafer", "trophy", () => [[523, 0, .13], [523, .14, .13], [523, .28, .13], [698, .42, .4], [622, .7, .16], [698, .86, .9]].forEach(([f, at, len]) => { tone(f, { at, len, type: "square", gain: .11 }); tone(f * 1.26, { at, len, type: "square", gain: .07 }); tone(f / 2, { at, len, type: "triangle", gain: .22 }); })],
  jeton: ["Jeton", "coins", () => { tone(988, { len: .08, type: "square", gain: .16 }); tone(1319, { at: .08, len: .55, type: "square", gain: .16 }); }],
  cirtcirt: ["Cırcır", "moon", () => { for (let k = 0; k < 3; k++) for (let i = 0; i < 6; i++) tone(4300, { at: k * .5 + i * .04, len: .032, gain: .16, attack: .008 }); }],
  roket: ["Roket", "rocket", () => { noise({ len: 1.7, freq: 180, to: 4200, q: .8, gain: .55, attack: .5 }); tone(70, { len: 1.7, to: 520, type: "sawtooth", gain: .1, attack: .4 }); }],
};
export const SOUNDBOARD = Object.entries(BOARD).map(([id, [label, icon]]) => ({ id, label, icon }));
/** Ses panosundaki bir sesin bendeki düzeyi (0-100). */
export const soundLevel = id => pref("soundLevels")[id] ?? 100;
const files = new Map(); // adres → çözülmüş ses; en son kullanılan 30 tanesi
async function decoded(url) {
  const kept = files.get(url) || fetch(url).then(r => { if (!r.ok) throw new Error("Ses dosyasına ulaşılamadı."); return r.arrayBuffer(); }).then(b => ac().decodeAudioData(b));
  files.delete(url); files.set(url, kept); kept.catch(() => files.delete(url));
  if (files.size > 30) files.delete(files.keys().next().value);
  return kept;
}
/** Ses panosundan çalar. url verilirse yüklenmiş sestir ve en çok 10 saniye sürer. at: masada çalanın yönü. */
export async function playSound(id, url, at) {
  const level = soundLevel(id) / 100 * pref("boardVolume") / 100;
  if (!pref("sounds") || !pref("soundVolume") || !level || !url && !BOARD[id]) return;
  const clip = BOARD[id]?.[2];
  if (!url && typeof clip === "string") url = sampleUrl(clip);
  const buffer = url && await decoded(url);
  if (!pref("sounds") || !pref("soundVolume")) return;
  const ctx = output(), mix = new GainNode(ctx, { gain: level ** 1.5 });
  if (at) mix.connect(panner(at)).connect(bus); else mix.connect(bus);
  if (!buffer) { target = mix; try { BOARD[id][2](); } finally { target = null; } return; }
  const src = new AudioBufferSourceNode(ctx, { buffer });
  src.connect(mix); src.start(0, 0, 10);
}
