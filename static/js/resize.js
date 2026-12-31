// Panel genişletme tutamacı: fareyle sürükle, ok tuşlarıyla ayarla, çift tıklayınca varsayılana döner. Genişlik cihaza özeldir.
import { h } from "./ui.js";

/** apply(px|null) genişliği uygular (null: varsayılan). from "left": panelin sol kenarındadır, sola çekince büyür. width(): şu anki genişlik. */
export function resizer({ key, min, max, label, from, apply, width }) {
  const saved = +localStorage.getItem(key);
  const set = (px, keep = true) => {
    px = Math.round(Math.max(min, Math.min(max, px))); apply(px); el.setAttribute("aria-valuenow", px);
    if (keep) localStorage.setItem(key, px);
  };
  const reset = () => { localStorage.removeItem(key); apply(null); el.removeAttribute("aria-valuenow"); };
  const el = h("div.resizer", { class: from, role: "separator", tabIndex: 0, "aria-orientation": "vertical", "aria-label": label, "aria-valuemin": min, "aria-valuemax": max, "data-tip": "Sürükle, çift tıkla sıfırla", ondblclick: reset });
  el.onpointerdown = e => {
    if (e.button) return;
    const start = width(), x = e.clientX, zoom = el.currentCSSZoom || 1; let px = start;
    e.preventDefault(); el.setPointerCapture(e.pointerId); el.classList.add("on"); document.body.classList.add("resizing");
    el.onpointermove = m => { px = start + (m.clientX - x) / zoom * (from === "left" ? -1 : 1); set(px, false); };
    el.onpointerup = el.onpointercancel = () => { el.onpointermove = el.onpointerup = el.onpointercancel = null; el.classList.remove("on"); document.body.classList.remove("resizing"); if (px !== start) set(px); };
  };
  el.onkeydown = e => {
    const d = { ArrowLeft: -16, ArrowRight: 16 }[e.key];
    if (d) set(width() + (from === "left" ? -d : d)); else if (e.key === "Home") set(min); else if (e.key === "End") set(max); else if (e.key === "Enter") reset(); else return;
    e.preventDefault(); e.stopPropagation();
  };
  if (saved) set(saved, false);
  return el;
}
