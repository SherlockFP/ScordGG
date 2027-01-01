// Özel CSS: yalnızca bu hesabın kendi ekranında. Dışarıdan dosya isteyemez (saf.js cssProblem); bozulan ekrandan tek tıkla çıkılır.
import { ac, ayar } from "../kanca.js";
import { on } from "../store.js";
import { toast } from "../ui.js";
import { cssProblem } from "./saf.js";

const sheet = new CSSStyleSheet();
/** Gizlenemeyen kutu: kendi penceresinde, kapalı gölge kökünde ve satır içi !important ile durur; yazılan CSS ona ulaşamaz, açık ayarlar penceresi de onu kilitleyemez. */
function bar(text, actions, onesc) {
  const pin = (el, css) => { for (const [k, v] of Object.entries(css)) el.style.setProperty(k, v, "important"); return el; }, show = { opacity: "1", visibility: "visible", filter: "none", transform: "none", "clip-path": "none", "pointer-events": "auto" };
  const page = document.documentElement, held = { display: "block", ...show }; pin(page, held);
  const box = pin(document.createElement("dialog"), { all: "initial", display: "block", position: "fixed", inset: "0 0 auto 0", width: "100%", "max-width": "none", ...show }), host = pin(document.createElement("div"), { all: "initial", display: "block", ...show }), root = host.attachShadow({ mode: "closed" }), row = document.createElement("div");
  const look = document.createElement("style"); look.textContent = "div{display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:center;padding:10px 14px;background:#111322;color:#fff;font:500 14px/1.4 system-ui;box-shadow:0 2px 14px #000a}button{min-height:38px;padding:0 14px;border:1px solid #8b90b5;border-radius:9px;background:#23263f;color:#fff;font:inherit;cursor:pointer}button:focus-visible{outline:2px solid #fff;outline-offset:2px}"; root.append(look, row);
  const label = document.createElement("span"); label.textContent = text; label.setAttribute("role", "status"); row.append(label);
  for (const [name, run] of actions) { const b = document.createElement("button"); b.textContent = name; b.onclick = run; row.append(b); }
  box.append(host); page.append(box); box.addEventListener("cancel", e => { e.preventDefault(); onesc(); }); box.showModal();
  return { label, close: () => { box.close(); box.remove(); for (const k of Object.keys(held)) page.style.removeProperty(k); } };
}
let asking = null;
const safe = () => { asking?.(); ac("ozelCss", false); toast("Güvenli mod: özel CSS kapatıldı. Metnin duruyor, Ayarlar > Eklentiler'den düzeltebilirsin.", { ms: 8000 }); };
/** Uygular ve sorar; 15 saniye içinde "Kalsın" denmezse eskisine döner. */
export function tryCss(css, keep, back) {
  asking?.(); useCss(css);
  let left = 15; const end = fn => () => { clearInterval(tick); b.close(); asking = null; fn?.(); }, text = () => `Ekran düzgün görünüyor mu? ${left} saniye içinde geri alınacak.`;
  const b = bar(text(), [["Kalsın", end(keep)], ["Geri al", end(() => back())]], end(() => back())), tick = setInterval(() => { if (--left <= 0) end(() => back())(); else b.label.textContent = text(); }, 1000);
  asking = end();
}
export const useCss = css => { sheet.replaceSync(css); document.adoptedStyleSheets = [...document.adoptedStyleSheets.filter(s => s !== sheet), sheet]; };
export const dropCss = () => { document.adoptedStyleSheets = document.adoptedStyleSheets.filter(s => s !== sheet); };

export function ozelCss() {
  const css = ayar("css", "");
  if (new URLSearchParams(location.search).has("guvenli")) { ac("ozelCss", false); toast("Güvenli modda açıldı, özel CSS kapatıldı."); return; }
  if (cssProblem(css)) return toast("Kayıtlı özel CSS izin verilmeyen bir şey içeriyor, uygulanmadı.", { kind: "error" });
  useCss(css);
  const key = e => { if (e.ctrlKey && e.shiftKey && e.code === "Digit0") { e.preventDefault(); safe(); } };
  addEventListener("keydown", key, true);
  // Uygulamanın ana bölümü görünmez olduysa kutu kendiliğinden çıkar
  const check = setTimeout(() => { const main = document.querySelector("#app .main"), r = main?.getBoundingClientRect(); if (main && !asking && (!main.checkVisibility({ opacityProperty: true, visibilityProperty: true }) || r.width < 120 || r.height < 120 || r.right < 60 || r.left > innerWidth - 60)) { const b = bar("Özel CSS uygulamayı görünmez yapmış olabilir.", [["Güvenli moda geç", () => { b.close(); safe(); }], ["Kapat", () => b.close()]], () => b.close()); } }, 2500);
  const off = on("me_update", () => { const next = ayar("css", ""); if (!asking && !cssProblem(next)) sheet.replaceSync(next); });
  return () => { clearTimeout(check); off(); removeEventListener("keydown", key, true); dropCss(); };
}
