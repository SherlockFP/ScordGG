// Görsellerle ilgili eklentiler.
import { confirmBox, h, toast } from "../ui.js";
import { hook } from "../kanca.js";
import { pref } from "../store.js";
import { toggleGif } from "../favs.js";
import { urls } from "../format.js";

/** Büyütülmüş görselde basılı tutunca mercek; basılıyken tekerlek ya da + ve - yakınlığı değiştirir. */
export function mercek() {
  let lens = null, img, k = +localStorage.getItem("scord_mercek") || 2.5, timer, last, used = false;
  const SIZE = 220, paint = e => {
    if (!lens) return; last = e; const r = img.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    Object.assign(lens.style, { left: `${e.clientX - SIZE / 2}px`, top: `${e.clientY - SIZE / 2}px`, backgroundImage: `url("${img.src}")`, backgroundSize: `${r.width * k}px ${r.height * k}px`, backgroundPosition: `${SIZE / 2 - x * k}px ${SIZE / 2 - y * k}px` });
  };
  const show = e => { lens = h("div.mercek", { "aria-hidden": "true" }); img.closest("dialog").append(lens); used = true; paint(e); }, hide = () => { clearTimeout(timer); lens?.remove(); lens = null; };
  const zoom = d => { k = Math.max(1.5, Math.min(8, k * (d > 0 ? 1.2 : 1 / 1.2))); localStorage.setItem("scord_mercek", k.toFixed(2)); paint(last); };
  const on = { pointerdown: e => { if (e.button || !e.target.matches?.(".lb-stage:not(.zoom) img")) return; img = e.target; used = false; last = e; clearTimeout(timer); timer = setTimeout(() => show(last), 180); },
    pointermove: e => { last = e; paint(e); }, pointerup: hide, pointercancel: hide,
    wheel: e => { if (lens) { e.preventDefault(); zoom(-e.deltaY); } }, keydown: e => { if (lens && /^[+=-]$/.test(e.key)) { e.preventDefault(); zoom(e.key === "-" ? -1 : 1); } },
    click: e => { if (used && e.target === img) { used = false; e.stopImmediatePropagation(); e.preventDefault(); } }, contextmenu: e => { if (lens) e.preventDefault(); } };
  for (const [k, f] of Object.entries(on)) document.addEventListener(k, f, { capture: true, passive: false });
  return () => { hide(); for (const [k, f] of Object.entries(on)) document.removeEventListener(k, f, { capture: true }); };
}

const picture = m => { const a = m.attachments?.find(a => a.type.startsWith("image/")); return a ? new URL(a.url, location.origin).href : urls(m.content || "").find(u => /\.(png|jpe?g|gif|webp|avif)(\?|$)/i.test(u) || /\.giphy\.com\//.test(u)); };
const gifOf = m => urls(m.content || "").find(u => /^https:\/\/[\w.-]+\.giphy\.com\/|^https:\/\/\S+\.gif(\?|$)/i.test(u));
export const gorselAra = () => hook("menu", m => { const url = picture(m); return url ? [{ label: "Görseli internette ara", icon: "search", run: async () => {
  if (/^https?:\/\/(localhost|127\.|10\.|192\.168\.|\[)/.test(url)) return toast("Arama sitesi bu bilgisayardaki adrese ulaşamaz. SCORD internette çalışırken kullanılabilir.", { ms: 6000 });
  if (await confirmBox({ title: "Görsel internette aransın mı?", body: "Görselin adresi Google Lens'e gönderilir ve Google görseli indirir. Özel bir fotoğrafsa vazgeç.", label: "Ara" })) window.open(`https://lens.google.com/uploadbyurl?url=${encodeURIComponent(url)}`, "_blank", "noopener,noreferrer");
} }] : []; });
export const favoriGif = () => hook("menu", m => { const url = gifOf(m), has = url && pref("gifFavs").includes(url); return url ? [{ label: has ? "GIF'i favorilerden çıkar" : "GIF'i favorilere ekle", icon: has ? "star-off" : "star", run: () => toggleGif(url) }] : []; });

/** Fotoğraf ve videolar tıklanana kadar örtülü durur. */
export function gorselOrt() {
  const root = document.documentElement, open = e => { const t = e.target.closest?.(".msgs .att-img, .msgs .atts video"); if (t && !t.classList.contains("acildi")) { e.preventDefault(); e.stopImmediatePropagation(); t.classList.add("acildi"); } };
  root.dataset.ort = ""; document.addEventListener("click", open, true);
  return () => { delete root.dataset.ort; document.removeEventListener("click", open, true); };
}
