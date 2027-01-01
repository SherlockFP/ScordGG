// Hareket: kesilebilir yay geçişleri, kayan seçim göstergesi, FLIP. Yalnızca transform ve opacity canlandırılır; girişi hiçbir zaman bekletmez.
const root = document.documentElement, calmly = matchMedia("(prefers-reduced-motion: reduce)");
/** css/base.css içindeki --spring ile aynı eğri. */
export const SPRING = "linear(0, .009, .035 2.1%, .141, .281 6.7%, .723 12.9%, .938 16.7%, 1.017, 1.077, 1.121, 1.149 24.3%, 1.159, 1.163, 1.161, 1.154 29.9%, 1.129 32.8%, 1.051 39.6%, 1.017 43.1%, .991, .977 51%, .974 53.8%, .975 57.1%, .997 69.8%, 1.003 76.9%, 1.004 83.8%, 1)";
/** Taşmadan yerine oturan yay: yer değiştirmelerde. */
export const GLIDE = "cubic-bezier(.2, .9, .25, 1)";
/** Azaltılmış hareket (ayar ya da sistem). */
export const still = () => root.dataset.motion === "az" || calmly.matches;
/** Performans modu: geçişler kalır, süs canlandırmaları oynatılmaz. */
export const lite = () => root.hasAttribute("data-lite");

/** Hareket azaltılmışsa null döner; bitince iz bırakmaz. */
export function animate(el, frames, opts = {}) {
  if (still() || !el.animate) return null;
  try { return el.animate(frames, { duration: 240, easing: GLIDE, ...opts }); }
  catch { return el.animate(frames, { duration: 240, ...opts, easing: "ease-out" }); } // linear() bilmeyen tarayıcı
}

/** Öğenin (ya da sözde öğesinin) o an ekranda durduğu yer; süren canlandırmanın ortasındaysa orası. */
export function spot(el, pseudo) {
  if (!el?.isConnected || still()) return null;
  const r = el.getBoundingClientRect(); if (!r.width) return null;
  if (!pseudo) return { x: r.left, y: r.top, w: r.width, h: r.height };
  const m = new DOMMatrix(getComputedStyle(el, pseudo).transform), z = el.currentCSSZoom || 1;
  return { x: r.left + m.e * z, y: r.top + m.f * z, w: r.width * m.a, h: r.height * m.d };
}
/** Seçim göstergesini eski yerinden yenisine kaydırır. from: spot() sonucu. */
export function slide(from, el, pseudo, { size = true } = {}) {
  if (!from || !el) return;
  const r = el.getBoundingClientRect(), z = el.currentCSSZoom || 1, dx = (from.x - r.left) / z, dy = (from.y - r.top) / z;
  if (!r.width || Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
  animate(el, [{ transformOrigin: "0 0", transform: `translate(${dx}px, ${dy}px)${size ? ` scale(${from.w / r.width}, ${from.h / r.height})` : ""}` }, { transformOrigin: "0 0", transform: "none" }], { duration: 260, pseudoElement: pseudo });
}

const moving = new WeakMap();
/** change() listeyi değiştirir; yeri değişen görünür öğeler eski yerlerinden kayar. Süren kaymanın ortasında yeniden çağrılabilir. */
export function flip(items, change) {
  if (still()) return change();
  const seen = r => r.bottom > -60 && r.top < innerHeight + 60 && r.height, was = new Map();
  for (const el of items()) { const r = el.getBoundingClientRect(); if (seen(r)) was.set(el, r); }
  const out = change(), moves = [];
  for (const el of items()) { // önce bütün okumalar, sonra yazmalar
    const a = was.get(el); if (!a) continue;
    moving.get(el)?.cancel();
    const b = el.getBoundingClientRect(), z = el.currentCSSZoom || 1, dx = (a.left - b.left) / z, dy = (a.top - b.top) / z;
    if (seen(b) && Math.hypot(dx, dy) > 1) moves.push([el, dx, dy]);
  }
  if (moves.length < 60) for (const [el, dx, dy] of moves) { const m = animate(el, [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], { duration: 260 }); if (m) { moving.set(el, m); m.onfinish = () => moving.delete(el); } }
  return out;
}

/** Tepki eklendiğinde çevreye saçılan küçük kopyalar. */
export function burst(host, make, n = 6) {
  if (still() || lite() || document.hidden) return;
  for (let i = 0; i < n; i++) {
    const a = Math.PI * 2 * (i / n + Math.random() * .1), far = 24 + Math.random() * 14, bit = document.createElement("i");
    bit.className = "burst"; bit.setAttribute("aria-hidden", "true"); bit.append(make()); host.append(bit);
    const m = animate(bit, [{ transform: "translate(-50%, -50%) scale(.4)", opacity: 1 }, { transform: `translate(calc(-50% + ${Math.cos(a) * far}px), calc(-50% + ${Math.sin(a) * far - 8}px)) scale(.9)`, opacity: 1, offset: .6 }, { transform: `translate(calc(-50% + ${Math.cos(a) * far * 1.2}px), calc(-50% + ${Math.sin(a) * far * 1.2}px)) scale(.3)`, opacity: 0 }], { duration: 420, easing: "ease-out" });
    if (m) m.onfinish = m.oncancel = () => bit.remove(); else bit.remove();
  }
}

/** İskelet, yerini alan içeriğin üstünde eriyip gider. skeleton: sayfadan yeni çıkmış iskelet; host: konumlu kutu. */
export function melt(skeleton, host, content) {
  const a = animate(skeleton, [{ opacity: 1 }, { opacity: 0 }], { duration: 200, easing: "ease-out", fill: "forwards" }); if (!a) return;
  skeleton.classList.add("melting"); skeleton.inert = true; host.append(skeleton); a.onfinish = a.oncancel = () => skeleton.remove();
  animate(content, [{ opacity: 0 }, {}], { duration: 200 });
}
/** Değişen sayı: eskisinin yerine yenisi artıyorsa alttan, azalıyorsa üstten kayarak gelir. n: karşılaştırılan değer, text: yazılan. */
export function roll(el, n, text = String(n)) {
  const was = el.dataset.n; if (el.textContent === text) return;
  el.dataset.n = n; el.textContent = text;
  if (was !== undefined && +was !== +n) animate(el, [{ transform: `translateY(${+n > +was ? 70 : -70}%)`, opacity: 0 }, {}], { duration: 240 });
}
