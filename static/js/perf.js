// Performans modu, kare sayacı ve pencere arkadayken duran canlandırmalar.
import { DEFAULTS, S, emit, on, pref } from "./store.js";
import { h, toast } from "./ui.js";

const root = document.documentElement, AUTO = "scord_perf_auto"; // cihaza özeldir: "1" kendiliğinden açıldı, "0" kullanıcı geri aldı
let slow = localStorage.getItem(AUTO);
/** Şu an geçerli mi? */
export const liteOn = () => { const m = S.me ? pref("perfMode") : DEFAULTS.perfMode; return m === "acik" || m === "oto" && slow === "1"; };
function setAuto(v) { slow = v; v === null ? localStorage.removeItem(AUTO) : localStorage.setItem(AUTO, v); paint(); emit("perf"); }
/** Otomatik yeniden seçilince eski karar unutulur, ölçüm baştan başlar. */
export const forgetAuto = () => { setAuto(null); bad = 0; };
function paint() { root.toggleAttribute("data-lite", liteOn()); meter(); }
on("ready prefs me_update", paint);

// ── Otomatik algılama ── Kendi başına kare üretmez: yalnızca kullanıcı bir şey yaparken yarım saniyelik örnek alır.
let best = Infinity, bad = 0, busy = false, last = 0;
const asleep = () => document.hidden || document.body.classList.contains("asleep");
/** mid: örneğin ortancası (ms). best: bu ekranda görülen en kısa aralık; 30 Hz ekran ya da pil tasarrufu yavaşlık değildir. */
export const isSlow = (mid, best) => mid > Math.max(24, best * 1.5);
function sample(now) {
  if (busy || now - last < 3000 || performance.now() < 10_000 || asleep() || !S.me || pref("perfMode") !== "oto" || slow !== null) return;
  busy = true; last = now;
  const gaps = []; let prev = 0;
  const frame = t => {
    if (prev) gaps.push(t - prev); prev = t;
    if (gaps.length < 30 && !asleep()) return requestAnimationFrame(frame);
    busy = false; if (gaps.length < 30) return;
    gaps.sort((a, b) => a - b); const mid = gaps[15]; best = Math.min(best, gaps[2]);
    bad = isSlow(mid, best) ? bad + 1 : Math.max(0, bad - 1);
    if (bad >= 5) { // en az 15 saniyelik kullanım
      setAuto("1");
      toast("Kareler yavaşladığı için hareketli zemin, gölge ve süslemeler durduruldu.", { title: "Performans modu açıldı", ms: 12_000, action: { label: "Geri al", run: () => setAuto("0") } });
    }
  };
  requestAnimationFrame(frame);
}
for (const e of ["wheel", "pointermove", "keydown", "scroll"]) addEventListener(e, ev => sample(ev.timeStamp), { passive: true, capture: true });

// ── Pencere arkada ── Oyun oynarken SCORD kare harcamasın: süren döngüler durur, dönünce kaldığı yerden sürer.
const KEEP = new Set(["spin", "vs-ripple", "ring", "blink"]); // bekleme, çalan arama ve ses kaydı başka ekrandan da izlenir
const paused = new Set();
const loops = a => a.effect?.getTiming().iterations === Infinity && !KEEP.has(a.animationName);
const pauseAll = () => { for (const a of document.getAnimations()) if (loops(a) && a.playState === "running") { a.pause(); paused.add(a); } };
function sleep(v) {
  document.body.classList.toggle("asleep", v); clearTimeout(settle);
  if (v) pauseAll(); else { for (const a of paused) if (a.playState === "paused") a.play(); paused.clear(); }
  meter();
}
let settle = 0;
addEventListener("focus", () => sleep(false));
addEventListener("blur", () => setTimeout(() => document.hasFocus() || sleep(true))); // YouTube çerçevesine tıklamak pencereden ayrılmak değildir
document.addEventListener("visibilitychange", () => { if (document.hidden) sleep(true); else if (document.hasFocus()) sleep(false); });
addEventListener("animationstart", () => { if (document.body.classList.contains("asleep") && !settle) settle = setTimeout(() => { settle = 0; if (document.body.classList.contains("asleep")) pauseAll(); }, 300); }, true); // arkadayken gelen satırlar

// ── Sayaç ──
let box = null, raf = 0;
function meter() {
  const want = !!S.me && pref("perfMeter") && !asleep();
  if (!S.me || !pref("perfMeter")) { box?.remove(); box = null; } else if (!box) { box = h("div.perf-meter", { role: "status", "aria-live": "off", "aria-label": "Kare hızı ve bellek" }); document.body.append(box); }
  if (!want) { cancelAnimationFrame(raf); raf = 0; if (box) box.textContent = "Beklemede"; return; }
  if (raf) return;
  let n = 0, from = 0, worst = 0, prev = 0;
  const tick = t => {
    raf = requestAnimationFrame(tick);
    if (!from) { from = prev = t; return; }
    n++; worst = Math.max(worst, t - prev); prev = t;
    if (t - from < 500) return;
    const mb = performance.memory?.usedJSHeapSize; // yalnızca Chromium
    box.textContent = `${Math.round(n / (t - from) * 1000)} FPS · en uzun kare ${Math.round(worst)} ms${mb ? ` · ${Math.round(mb / 1048576)} MB` : ""}`;
    n = worst = 0; from = t;
  };
  raf = requestAnimationFrame(tick);
}
