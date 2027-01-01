// Yayına çizme kuralları (saf, node tests/ink.mjs). Konumlar görüntünün binde biridir: her ekranda aynı yere düşer.
export const COLORS = [["#ff5c7a", "Kırmızı"], ["#ffd23f", "Sarı"], ["#4ade80", "Yeşil"], ["#4cc9f0", "Mavi"], ["#ffffff", "Beyaz"]], PINGS = ["👀", "👆", "❗", "😂", "❤️", "🔥"];
export const LIMIT = 800; // tek çizgideki sayı (x ve y ayrı)
const points = (p, max) => Array.isArray(p) && p.length >= 2 && p.length <= max && p.length % 2 === 0 && p.every(v => Number.isInteger(v) && v >= 0 && v <= 1000);
/** Gelen ileti geçerliyse temiz hali, değilse null. */
export function clean(d) {
  if (d.k === "yc") return /^[a-z0-9]{1,10}$/.test(d.n) && COLORS[d.c] && points(d.p, 200) ? { k: "yc", n: d.n, c: d.c, p: d.p } : null;
  if (d.k === "ye") return PINGS[d.e] && points(d.p, 2) ? { k: "ye", e: d.e, p: d.p } : null;
  return null;
}
/** who: yayıncının seçimi (kapali | arkadas | herkes). relation: yayıncının o kişiyle ilişkisi. */
export const allowed = (who, relation) => relation !== "blocked" && (who === "herkes" || who === "arkadas" && relation === "friend");
/** Kişi başına saniyede en çok max ileti geçiren süzgeç. */
export function throttle(max) { const seen = new Map(); return (id, now = Date.now()) => { let s = seen.get(id); if (!s || now - s.at >= 1000) seen.set(id, s = { at: now, n: 0 }); return ++s.n <= max; }; }
/** Noktalardan yumuşak eğri. */
export function path(p) {
  let d = `M${p[0]} ${p[1]}`; if (p.length < 6) return `${d}L${p.at(-2)} ${p.at(-1) + (p.length === 2 ? .1 : 0)}`;
  for (let i = 2; i < p.length - 2; i += 2) d += `Q${p[i]} ${p[i + 1]} ${(p[i] + p[i + 2]) / 2} ${(p[i + 1] + p[i + 3]) / 2}`;
  return `${d}L${p.at(-2)} ${p.at(-1)}`;
}
/** Kutunun içinde görüntünün gerçekten kapladığı yer (object-fit: contain). */
export function fit(w, h, vw, vh) { if (!vw || !vh) return { x: 0, y: 0, w, h }; const k = Math.min(w / vw, h / vh); return { x: (w - vw * k) / 2, y: (h - vh * k) / 2, w: vw * k, h: vh * k }; }
