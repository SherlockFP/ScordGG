// Dokunmatik temel: telefon ölçüsü, basılı tutma, aşağı çekilerek kapanan kutu, kenardan kaydırılan çekmece, klavye. Arayüz içermez.
const narrow = matchMedia("(max-width: 860px)"), finger = matchMedia("(hover: none)");
export const phone = () => narrow.matches;
/** Fare yok: üzerine gelme ve sağ tık bekleyen yazılar buna göre değişir. */
export const touchy = () => finger.matches;
/** Çekmece bu kadar içeriden de başlar: en soldaki 20-24 piksel Android'in kendi Geri hareketidir. */
export const EDGE = 48;

/** Geri tuşu (Android) ve Esc önce bunu kapatır. → bırakma işlevi. Pencereler (dialog) tarayıcıda zaten böyledir. */
export function onBack(run) {
  if (!("CloseWatcher" in window)) { // shortcut: Firefox ve eski Safari'de yalnızca Esc; Geri tuşu için CloseWatcher gelmesi beklenir
    const key = e => { if (e.key === "Escape") { e.preventDefault(); off(); run(); } }, off = () => removeEventListener("keydown", key);
    addEventListener("keydown", key); return off;
  }
  const w = new CloseWatcher(); w.onclose = run; return () => { w.onclose = null; w.destroy(); };
}

/** Kutu aşağı çekilince parmağı izler, yeterince çekilince ya da fırlatılınca kapanır. */
export function dragClose(box, close) {
  let from = null, dy = 0, held = false, last = 0, speed = 0;
  box.addEventListener("touchstart", e => {
    from = null; held = false; dy = speed = 0;
    if (e.touches.length > 1 || e.target.closest("input, textarea, select, canvas, iframe, [role=slider]")) return;
    for (let p = e.target; p && p !== box.parentElement; p = p.parentElement) if (p.scrollTop > 0) return; // önce içerik başa dönsün
    from = { x: e.touches[0].clientX, y: e.touches[0].clientY }; last = e.timeStamp;
  }, { passive: true });
  box.addEventListener("touchmove", e => {
    if (!from) return;
    const x = e.touches[0].clientX - from.x, y = e.touches[0].clientY - from.y;
    if (!held && (!e.cancelable || y <= 0 || Math.abs(x) > y)) return from = null;
    if (!held) { held = true; box.style.transition = "none"; }
    e.preventDefault(); const next = Math.max(0, y); speed = (next - dy) / Math.max(1, e.timeStamp - last); last = e.timeStamp; dy = next;
    box.style.transform = `translateY(${dy}px)`;
  }, { passive: false });
  const end = e => {
    if (!held) return from = null;
    from = null; held = false; box.style.transition = box.style.transform = "";
    if (e.type === "touchend" && (dy > Math.min(140, box.offsetHeight * .35) || speed > .5)) close();
  };
  box.addEventListener("touchend", end); box.addEventListener("touchcancel", end);
}

/** Çekmece sol kenardan açılır, açıkken sola itilerek kapanır; yarıda bırakılınca yakın olduğu yere gider. → temizlik */
export function swipeDrawer(root, drawer, scrim, { isOpen, open, close }) {
  let from = null, held = false, was = false, at = 0, last = 0, speed = 0;
  const wide = () => drawer.offsetWidth * (drawer.currentCSSZoom || 1);
  const down = e => {
    from = null; if (e.pointerType !== "touch" || !e.isPrimary || !phone()) return;
    was = isOpen(); if (!was && e.clientX > EDGE || e.target.closest("input[type=range], canvas, [role=slider], .tile, .voice-stage.expanded")) return;
    from = { x: e.clientX, y: e.clientY }; held = false; last = e.timeStamp; speed = 0;
  };
  const move = e => {
    if (!from || !e.isPrimary) return;
    const x = e.clientX - from.x, y = e.clientY - from.y;
    if (!held) { if (Math.abs(y) > 12 && Math.abs(y) > Math.abs(x)) return from = null; if (Math.abs(x) < 10) return; if (x > 0 === was) return from = null; held = true; drawer.classList.add("dragging-nav"); scrim.classList.add("dragging-nav"); }
    const next = Math.max(0, Math.min(1, (was ? 1 : 0) + x / wide())); speed = (next - at) * wide() / Math.max(1, e.timeStamp - last); last = e.timeStamp; at = next;
    drawer.style.translate = `${(at - 1) * 100}%`; scrim.style.opacity = at;
  };
  const end = () => {
    if (!held) return from = null;
    from = null; held = false; for (const el of [drawer, scrim]) { el.classList.remove("dragging-nav"); el.style.translate = el.style.opacity = ""; }
    addEventListener("click", stop, { capture: true, once: true }); setTimeout(() => removeEventListener("click", stop, true), 60);
    (Math.abs(speed) > .4 ? speed > 0 : at > .5) ? open() : close();
  };
  const all = { pointerdown: down, pointermove: move, pointerup: end, pointercancel: end };
  for (const [k, fn] of Object.entries(all)) root.addEventListener(k, fn, { passive: true });
  return () => { for (const [k, fn] of Object.entries(all)) root.removeEventListener(k, fn); };
}
const stop = e => { e.preventDefault(); e.stopPropagation(); };

// ── Basılı tutma ── Sağ tık menüsü olan her öğe parmakla da açılır. iOS bu olayı hiç üretmez, Android'de süre cihaza göre değişir; ikisinde de biz üretiriz.
let timer = 0, spot = null, fired = 0;
const SKIP = "input, textarea, select, iframe, video, [contenteditable], canvas, .ink, .vc-talk, .send", drop = () => { clearTimeout(timer); timer = 0; };
document.addEventListener("pointerdown", e => {
  drop(); fired = 0; if (e.pointerType !== "touch" || !e.isPrimary || e.target.closest?.(SKIP)) return;
  spot = { x: e.clientX, y: e.clientY };
  const { target, clientX, clientY } = e;
  timer = setTimeout(() => {
    timer = 0; const ev = new PointerEvent("contextmenu", { bubbles: true, cancelable: true, clientX, clientY, pointerType: "touch", button: 2 });
    if (!target.isConnected || target.dispatchEvent(ev)) return;
    fired = performance.now(); navigator.vibrate?.(8);
  }, 420);
}, { capture: true, passive: true });
document.addEventListener("pointermove", e => { if (timer && Math.hypot(e.clientX - spot.x, e.clientY - spot.y) > 9) drop(); }, { capture: true, passive: true });
for (const k of ["pointerup", "pointercancel", "scroll"]) document.addEventListener(k, drop, { capture: true, passive: true });
const recent = ms => fired && performance.now() - fired < ms;
document.addEventListener("contextmenu", e => { if (!e.isTrusted) return; if (recent(1200)) stop(e); else drop(); }, true);
document.addEventListener("dragstart", e => { if (recent(1200)) stop(e); }, true);
let lifted = 0; document.addEventListener("pointerup", () => { lifted = fired ? performance.now() : 0; }, true);
document.addEventListener("click", e => { if (lifted && performance.now() - lifted < 80) stop(e); lifted = 0; }, true); // parmak kalkınca alttaki öğe ayrıca tıklanmasın

// ── Klavye ── Yazarken alt çubuk çekilir. iOS sayfayı küçültmez; görünen yükseklik elle verilir.
const FIELD = "textarea, input:not([type=checkbox], [type=radio], [type=range], [type=file], [type=color], [type=button]), [contenteditable=true]";
let full = innerHeight, turned = innerWidth, shrunk = false;
function typing(on) { document.body.classList.toggle("kb-on", on && phone() && matchMedia("(pointer: coarse)").matches); }
document.addEventListener("focusin", e => { if (e.target.matches(FIELD)) typing(true); });
document.addEventListener("focusout", () => setTimeout(() => { if (!document.activeElement?.matches(FIELD)) typing(false); }, 250)); // bekler: çubuk hemen dönseydi basılan Gönder düğmesi parmağın altından kayardı
document.addEventListener("pointerdown", e => { if (e.target === document.activeElement && e.target.matches(FIELD)) typing(true); }, { capture: true, passive: true });
addEventListener("resize", () => {
  if (innerWidth !== turned) { turned = innerWidth; full = innerHeight; shrunk = false; return; }
  full = Math.max(full, innerHeight); const now = innerHeight < full - 120;
  if (shrunk && !now) typing(false); // Geri tuşu klavyeyi kapatır ama odak alanda kalır
  shrunk = now;
});
window.visualViewport?.addEventListener("resize", () => {
  const v = visualViewport, covered = phone() && v.scale === 1 && innerHeight - v.height > 120;
  document.documentElement.toggleAttribute("data-kb", covered); if (!covered) return;
  document.documentElement.style.setProperty("--seen", `${v.height}px`); scrollTo(0, 0);
});
