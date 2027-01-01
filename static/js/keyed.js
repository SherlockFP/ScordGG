// Anahtarlı liste eşitleme: imzası değişmeyen satırın DOM'una dokunulmaz, odak ve kaydırma korunur.
import { flip } from "./motion.js";

/** keyed(kutu, {move}) → (öğeler, {key, sig, make}) => Map(anahtar → düğüm). move: satır eklenince, silinince ya da sıra değişince ötekiler yeni yerine kayar. */
export function keyed(el, { move = false } = {}) {
  let rows = null;
  const sync = (items, { key, sig, make }) => {
    const first = !rows, old = rows || new Map(), next = new Map(), keys = new Set(items.map(key));
    for (const [k, r] of old) if (!keys.has(k)) r.node.remove();
    let focus = el.contains(document.activeElement) && document.activeElement;
    let at = el.firstElementChild;
    for (const item of items) {
      const k = key(item), s = sig(item), was = old.get(k);
      let node = was?.node;
      if (was?.s !== s) {
        node = make(item);
        const badge = node.querySelector(".badge"); // rozet yalnızca sayısı değişince zıplar
        if (badge && (first || badge.textContent === was?.node.querySelector(".badge")?.textContent)) badge.style.animation = "none";
        if (!was) { if (!first) node.classList.add("soc-in"); }
        else {
          const focused = was.node.contains(document.activeElement);
          if (at === was.node) at = node;
          was.node.replaceWith(node);
          if (focused) focus = node.matches("button, [tabindex]") ? node : node.querySelector("button");
        }
      }
      if (node === at) at = at.nextElementSibling; else el.insertBefore(node, at);
      next.set(k, { s, node });
    }
    if (focus?.isConnected && document.activeElement !== focus) focus.focus({ preventScroll: true }); // değişen ya da taşınan satır odağını yitirir
    rows = next;
    return new Map([...next].map(([k, r]) => [k, r.node]));
  };
  if (!move) return sync;
  return (items, how) => {
    const keys = items.map(how.key), same = !rows?.size || keys.length === rows.size && [...rows.keys()].every((k, i) => k === keys[i]);
    return same ? sync(items, how) : flip(() => el.children, () => sync(items, how));
  };
}
/** Kartta görünen her şeyin imzası. */
export const userSig = u => `${u.name}|${u.bot || ""}|${u.avatar}|${u.accent}|${u.status}|${u.quiet_until || ""}|${u.color || ""}|${u.custom?.emoji}|${u.custom?.text}|${u.activity?.type}|${u.activity?.name}|${u.activity?.details}|${u.activity?.channel_id}`;
/** Art arda gelen olayları tek çizime toplar; cancel() ile iptal edilir. */
export function batch(fn, ms = 60) {
  let t = 0;
  const run = () => { t ||= setTimeout(() => { t = 0; fn(); }, ms); };
  run.cancel = () => { clearTimeout(t); t = 0; };
  return run;
}
