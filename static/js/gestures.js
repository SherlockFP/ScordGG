// Mesaj üzerinde çift tık (sevilen tepki) ve dokunmatikte sağa kaydırma (yanıtla). Liste tek dinleyiciyle çalışır.
import { pref } from "./store.js";
import { icon } from "./ui.js";
import { animate } from "./motion.js";
import { EDGE, phone } from "./touch.js";

const BUSY = "a, button, input, textarea, select, video, audio, iframe, [role=slider], .msg-edit, .poll, .md-table, pre, .game";
/** Nokta gerçekten bir harfin üstünde mi? Öyleyse çift tık sözcük seçer, tepki vermez. */
function onText(e) {
  const box = e.target.closest(".msg-text"); if (!box) return false;
  const r = document.createRange(); r.selectNodeContents(box);
  return [...r.getClientRects()].some(c => c.width && e.clientX >= c.left && e.clientX <= c.right && e.clientY >= c.top && e.clientY <= c.bottom);
}
/** list: .msg öğelerini taşıyan kutu. react(el), reply(el); can(el) yanıtlanabilir mi. */
export function gestures(list, { react, reply, can }) {
  let touch = false;
  list.addEventListener("pointerdown", e => { touch = e.pointerType === "touch"; }, true);
  list.addEventListener("dblclick", e => {
    const el = e.target.closest(".msg"); if (!el || !pref("dblReact") || e.target.closest(BUSY) || !touch && onText(e)) return;
    getSelection().removeAllRanges(); react(el); // boşluğa çift tık da yakındaki sözcüğü seçer
  });

  let start = null, el = null, mark = null, dx = 0;
  const FAR = 56, end = go => {
    if (!el) return start = null;
    const row = el, from = `translateX(${dx}px)`; row.style.transform = ""; mark.remove(); animate(row, [{ transform: from }, { transform: "none" }], { duration: 200 });
    if (go && dx >= FAR) reply(row);
    start = el = null; dx = 0;
  };
  // Kaydırmayı tarayıcı yapar (touch-action: pan-y): dikey harekette pointercancel gelir, dinleyici listeyi bekletmez.
  list.addEventListener("pointerdown", e => {
    end(false); const m = e.pointerType === "touch" && e.isPrimary && e.target.closest(".msg");
    if (m && !(e.clientX <= EDGE && phone() && document.querySelector(".docked")) && pref("swipeReply") && !e.target.closest("video, iframe, textarea, [role=slider], .md-table, pre") && getSelection().isCollapsed && can(m)) start = { m, x: e.clientX, y: e.clientY };
  });
  list.addEventListener("pointermove", e => {
    if (!start || e.pointerType !== "touch") return;
    const x = e.clientX - start.x, y = e.clientY - start.y;
    if (!el) {
      if (Math.abs(y) > 24 || x < -10) return start = null;
      if (x < 12 || Math.abs(y) > x) return;
      el = start.m; mark = icon("reply", 20); mark.classList.add("swipe-mark"); el.append(mark);
    }
    dx = Math.min(84, Math.max(0, x - 12) * .8); el.style.transform = `translateX(${dx}px)`;
    if (dx >= FAR !== mark.classList.contains("ready")) { mark.classList.toggle("ready", dx >= FAR); if (dx >= FAR) navigator.vibrate?.(8); }
  }, { passive: true });
  list.addEventListener("pointerup", () => end(true)); list.addEventListener("pointercancel", () => end(false));
}
