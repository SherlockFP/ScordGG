// Ortam seslerinin üretimi: dosya yok, her ses kusursuz dönen kısa bir kayıt olarak hesaplanır (saf, node tests/ambience.mjs). Tarayıcıda Worker olarak çalışır.
export const RATE = 24000, SECONDS = 24, JOIN = 1.5; // JOIN: sonun başa karıştığı süre
const TAU = Math.PI * 2, rnd = (a = 0, b = 1) => a + Math.random() * (b - a);

function pink() { let a = 0, b = 0, c = 0; return () => { const w = Math.random() * 2 - 1; a = .99765 * a + w * .099; b = .963 * b + w * .2965; c = .57 * c + w * 1.0527; return (a + b + c + w * .1848) * .22; }; }
function brown() { let v = 0; return () => (v = v * .996 + (Math.random() * 2 - 1) * .06); }
/** Tek kutuplu alçak geçiren; kesim her örnekte verilebilir. */
const low = () => { let v = 0; return (x, f) => (v += Math.min(1, TAU * f / RATE) * (x - v)); };
const high = () => { const l = low(); return (x, f) => x - l(x, f); };
/** İki kanala yerleştirilmiş, sönen kısa bir olay ekler. */
function ping(out, at, len, pan, make) { const s = Math.round(at * RATE), n = Math.round(len * RATE); for (let i = 0; i < n && s + i < out[0].length; i++) { const v = make(i / RATE, i / n); out[0][s + i] += v * Math.sqrt(1 - pan); out[1][s + i] += v * Math.sqrt(pan); } }
/** Rastgele aralıklı olaylar: saniyede ortalama rate tane. */
function scatter(total, rate, fn) { for (let t = rnd(0, 2 / rate); t < total; t += -Math.log(1 - Math.random()) / rate) fn(t); }
const each = (out, make) => out.forEach((ch, c) => { const f = make(c); for (let i = 0; i < ch.length; i++) ch[i] += f(i / RATE); });

export const SYNTH = {
  yagmur(out, total) {
    each(out, c => { const n = pink(), h = high(), l = low(); return t => l(h(n(), 500), 6500) * (.8 + .12 * Math.sin(TAU * t / 12 + c) + .08 * Math.sin(TAU * t / 4.8)); });
    scatter(total, 26, at => { const f = rnd(900, 3600), g = rnd(.01, .07); ping(out, at, rnd(.015, .05), Math.random(), (t, k) => Math.sin(TAU * f * t * (1 + k * .4)) * g * (1 - k) ** 3); });
  },
  somine(out, total) {
    each(out, c => { const n = brown(), l = low(), air = pink(); return t => l(n(), 240) * (.95 + .3 * Math.sin(TAU * t / 3 + c * 2) * Math.sin(TAU * t / 1.6)) + air() * .05; });
    scatter(total, 9, at => { const g = rnd(.03, .3) ** 1.3, h = high(), pan = rnd(.2, .8); ping(out, at, rnd(.003, .02), pan, (t, k) => h(Math.random() * 2 - 1, 1800) * g * (1 - k) ** 4); });
    scatter(total, .7, at => { const g = rnd(.3, .6), f = rnd(260, 520); ping(out, at, .07, rnd(.3, .7), (t, k) => (Math.sin(TAU * f * t) * .5 + (Math.random() - .5)) * g * (1 - k) ** 6); }); // kütük çatlaması
  },
  kafe(out, total) {
    each(out, () => { const n = pink(), l = low(); return () => l(n(), 480) * .55; });
    for (let v = 0; v < 11; v++) { // uzaktan gelen konuşma uğultusu: sözcük seçilmez, yalnızca hece ritmi
      const f0 = v % 2 ? rnd(165, 230) : rnd(95, 140), pan = rnd(.08, .92), l = low(), l2 = low(), loud = rnd(.05, .12); let phase = 0;
      for (let t = rnd(0, 2); t < total;) {
        for (let w = rnd(3, 14) | 0; w > 0 && t < total; w--) { const len = rnd(.09, .24), form = rnd(350, 1100), lift = rnd(.9, 1.2);
          ping(out, t, len, pan, (x, k) => { phase += f0 * lift * (1 - k * .08) / RATE; const buzz = (phase % 1) * 2 - 1; return l2(l(buzz, form), 1400) * loud * Math.sin(Math.PI * k); }); t += len + rnd(0, .05); }
        t += rnd(.4, 3.2);
      }
    }
    scatter(total, .45, at => { const f = rnd(2300, 4300), g = rnd(.015, .05), pan = Math.random(); for (const [m, a] of [[1, 1], [2.32, .6], [3.9, .25]]) ping(out, at, .2, pan, (t, k) => Math.sin(TAU * f * m / 1.6 * t) * g * a * (1 - k) ** 5); }); // fincan, kaşık
  },
  tren(out, total) {
    each(out, c => { const n = brown(), l = low(), air = pink(), h = low(); return t => l(n(), 160) * 1.1 * (1 + .18 * Math.sin(TAU * t * 1.5 + c)) + h(air(), 900) * .16 * (1 + .3 * Math.sin(TAU * t / 6)); });
    for (let at = .1; at < total; at += 1.5) for (const [d, g] of [[0, 1], [.17, .8], [.62, .55], [.79, .45]]) { // ray ekleri: ta-tam, ta-tam
      const l = low(); ping(out, at + d, .13, d < .5 ? .42 : .58, (t, k) => (Math.sin(TAU * (88 - 30 * k) * t) * .42 + l(Math.random() * 2 - 1, 700) * .5) * g * .5 * (1 - k) ** 3);
    }
  },
  deniz(out) {
    const swell = (t, p, at) => { const k = ((t / p + at) % 1 + 1) % 1; return k < .35 ? Math.sin(k / .35 * Math.PI / 2) ** 2 : Math.cos((k - .35) / .65 * Math.PI / 2) ** 2; }; // hızlı gelir, yavaş çekilir
    each(out, c => { const a = pink(), b = pink(), deep = brown(), la = low(), lb = low(), ld = low(); return t => { const x = swell(t, 8, c * .03), y = swell(t, 12, .5 - c * .05); return la(a(), 350 + 3600 * x) * (.1 + x) + lb(b(), 280 + 2200 * y) * (.05 + y * .8) + ld(deep(), 130) * .35; }; });
  },
};
/** → [sol, sağ] tam SECONDS uzunlukta, sonu başına dikişsiz bağlanan örnekler. */
export function render(kind) {
  const n = RATE * SECONDS, j = Math.round(RATE * JOIN), raw = [0, 1].map(() => new Float32Array(n + j));
  SYNTH[kind](raw, SECONDS + JOIN);
  const out = raw.map(r => { const o = r.slice(0, n); for (let i = 0; i < j; i++) { const k = i / j * Math.PI / 2; o[i] = r[i] * Math.sin(k) + r[n + i] * Math.cos(k); } return o; });
  let sum = 0; for (const o of out) for (let i = 0; i < n; i += 7) sum += o[i] * o[i];
  const gain = .09 / Math.sqrt(sum / (2 * Math.ceil(n / 7))); // hepsi aynı kaydırıcı düzeyinde benzer yükseklikte
  for (const o of out) for (let i = 0; i < n; i++) o[i] = Math.tanh(o[i] * gain * 1.1) / 1.1;
  return out;
}
if (typeof WorkerGlobalScope !== "undefined" && self instanceof WorkerGlobalScope) self.onmessage = e => { const out = render(e.data); self.postMessage({ kind: e.data, out }, out.map(o => o.buffer)); };
