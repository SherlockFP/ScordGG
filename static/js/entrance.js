// Sese giriş efektleri: kutucuğun içinde bir kez oynar, bir saniyede biter ve iz bırakmaz. Çağıran: decor.js entrance().
import { h } from "./ui.js";
import { animate } from "./motion.js";

const star = "M0-10Q2-2 10 0Q2 2 0 10Q-2 2-10 0Q-2-2 0-10Z", heart = "M0 8C-12 0-9-9-3.5-8.5C-1-8.3 0-6 0-5C0-6 1-8.3 3.5-8.5C9-9 12 0 0 8Z", dot = "M-7 0a7 7 0 1 0 14 0a7 7 0 1 0-14 0Z", strip = "M-3-7H3V7H-3Z";
const NS = "http://www.w3.org/2000/svg";
function bit(d, fill, size = 20) {
  const svg = document.createElementNS(NS, "svg"), p = document.createElementNS(NS, "path");
  svg.setAttribute("viewBox", "-12 -12 24 24"); svg.setAttribute("width", size); svg.setAttribute("height", size); p.setAttribute("d", d); p.setAttribute("fill", fill); svg.append(p);
  return svg;
}
const rnd = (a, b) => a + Math.random() * (b - a);
/** n parça ortadan dışarı. gravity: sona doğru aşağı düşme (px). */
const burst = (add, R, d, colors, { n = 16, gravity = 0, ms = 950, size = [14, 24], spin = 180 } = {}) => {
  for (let i = 0; i < n; i++) {
    const a = Math.PI * 2 * i / n + rnd(-.2, .2), far = R * rnd(.55, 1.05), x = Math.cos(a) * far, y = Math.sin(a) * far;
    add(bit(d, colors[i % colors.length], rnd(...size)), [{ transform: "scale(.2)", opacity: 1 }, { transform: `translate(${x * .8}px, ${y * .8}px) rotate(${spin / 2}deg) scale(1)`, opacity: 1, offset: .55 }, { transform: `translate(${x}px, ${y + gravity}px) rotate(${spin}deg) scale(.5)`, opacity: 0 }], { duration: ms * rnd(.8, 1.1), easing: "cubic-bezier(.15, .7, .3, 1)" });
  }
};
const rise = (add, R, d, colors, n = 12) => {
  for (let i = 0; i < n; i++) { const x = rnd(-R, R), sway = rnd(-24, 24); add(bit(d, colors[i % colors.length], rnd(14, 30)), [{ transform: `translate(${x}px, ${R}px) scale(.5)`, opacity: 0 }, { opacity: 1, offset: .25 }, { transform: `translate(${x + sway}px, ${-R}px) scale(1)`, opacity: 0 }], { duration: rnd(800, 1300), delay: i * 35, easing: "ease-out" }); }
};
const rings = (add, colors, size) => colors.forEach((c, i) => add(h("i.en-ring", { style: { width: `${size}px`, height: `${size}px`, borderColor: c } }), [{ transform: "scale(.4)", opacity: .95 }, { transform: "scale(2.1)", opacity: 0 }], { duration: 850, delay: i * 130, easing: "ease-out" }));
const flash = (add, c, ms = 380) => add(h("i.en-flash", { style: { background: c } }), [{ opacity: .85 }, { opacity: 0 }], { duration: ms, easing: "ease-out" });

const FX = {
  "g-isik": (add, R) => { flash(add, "radial-gradient(circle, #fff, #8b8fff88 45%, transparent 70%)", 520); rings(add, ["#c9ccff", "#8b8fff", "#ec72c6"], R * .9); },
  "g-balon": (add, R) => rise(add, R, dot, ["#7fe0ffaa", "#a9b7ffaa", "#ffffff99"], 16),
  "g-kalp": (add, R) => { rings(add, ["#ff7aa8"], R * .8); burst(add, R, heart, ["#ff4d84", "#ffb3cd", "#ff7aa8"], { n: 14, spin: 20, size: [16, 28] }); },
  "g-duman": (add, R) => { for (let i = 0; i < 9; i++) { const a = Math.PI * 2 * i / 9; add(h("i.en-puff", { style: { width: `${R * .7}px`, height: `${R * .7}px` } }), [{ transform: "scale(.4)", opacity: .9 }, { transform: `translate(${Math.cos(a) * R * .75}px, ${Math.sin(a) * R * .55}px) scale(1.5)`, opacity: 0 }], { duration: rnd(700, 1000), easing: "ease-out" }); } },
  "g-yildiz": (add, R) => { flash(add, "radial-gradient(circle, #fff6c9, #ffcf5c66 40%, transparent 65%)"); burst(add, R, star, ["#ffcf5c", "#fff3c4", "#ff9f43"], { n: 20 }); },
  "g-simsek": (add, R) => { flash(add, "#dff6ffcc", 160); add(bit("M2-12L-6 2H-1L-3 12L7-3H1L5-12Z", "#ffe45c", R * 1.9), [{ transform: `translateY(${-R * 1.4}px)`, opacity: 0 }, { transform: "none", opacity: 1, offset: .22 }, { opacity: .2, offset: .34 }, { opacity: 1, offset: .42 }, { transform: "none", opacity: 0 }], { duration: 720, easing: "linear" }); burst(add, R, star, ["#aee9ff", "#ffe45c"], { n: 10, size: [10, 16], ms: 700 }); },
  "g-roket": (add, R) => { add(h("i.en-rocket", null, "🚀"), [{ transform: `translate(${-R}px, ${R * 1.3}px) scale(.8)` }, { transform: `translate(${R * 1.2}px, ${-R * 1.5}px) scale(1.2)` }], { duration: 900, easing: "cubic-bezier(.5, 0, .9, .6)" }); for (let i = 0; i < 12; i++) { const k = i / 12; add(bit(dot, ["#ffb52e", "#ff6b35", "#ffffff99"][i % 3], rnd(8, 18)), [{ transform: `translate(${R * (k * 2.2 - 1)}px, ${R * (1.3 - k * 2.8)}px) scale(1)`, opacity: 0 }, { opacity: .9, offset: .1 }, { transform: `translate(${R * (k * 2.2 - 1.2)}px, ${R * (1.6 - k * 2.8)}px) scale(.3)`, opacity: 0 }], { duration: 600, delay: 120 + k * k * 30 + k * 560 }); } },
  "g-konfeti": (add, R) => burst(add, R * 1.15, strip, ["#7350ee", "#ff6b5e", "#2ec4b6", "#ffcf5c", "#ff7ac2"], { n: 30, gravity: R * .7, ms: 1200, spin: 540, size: [12, 22] }),
};

export function enter(tile, fx) {
  const box = h("div.en", { "aria-hidden": "true" }), R = Math.max(44, Math.min(tile.clientWidth || 160, tile.clientHeight || 120) / 2);
  tile.append(box);
  let left = 0;
  const done = () => { if (!--left) box.remove(); };
  FX[fx]?.((el, frames, opts) => { box.append(el); const m = animate(el, frames, { fill: "both", ...opts }); if (!m) return el.remove(); left++; m.onfinish = m.oncancel = done; }, R);
  if (!left) box.remove();
}
