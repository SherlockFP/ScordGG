// Yazma kutusunda metin seçilince beliren biçim çubuğu. Tek öğedir, seçim hangi kutudaysa onu izler.
import { on, pref } from "../store.js";
import { h, icon } from "../ui.js";

let owner = null, timer;
const act = (ic, label, run) => h("button.icon-btn", { type: "button", tabIndex: -1, "aria-label": label, "data-tip": label, onclick: () => { const o = owner; run(o); if (o === owner) show(); } }, icon(ic, 17));
const bar = h("div.fmt-bar", { popover: "manual", role: "toolbar", "aria-label": "Biçim", onpointerdown: e => e.preventDefault() }, // kutu odağını ve seçimini yitirmesin
  act("bold", "Kalın (Ctrl+B)", o => o.wrap("**")), act("italic", "İtalik (Ctrl+I)", o => o.wrap("*")), act("underline", "Altı çizili (Ctrl+U)", o => o.wrap("__")), act("strikethrough", "Üstü çizili (Ctrl+Shift+X)", o => o.wrap("~~")),
  act("code", "Kod (Ctrl+E)", o => o.code()), act("quote", "Alıntı", o => o.quote()), act("eye-off", "Gizli metin", o => o.wrap("||")), act("link", "Bağlantı (Ctrl+Shift+K)", o => o.link()));
document.body.append(bar);

export function hideFormat() { clearTimeout(timer); owner = null; if (bar.matches(":popover-open")) bar.hidePopover(); }
function show() {
  const input = owner?.input;
  if (!input?.isConnected || document.activeElement !== input || input.selectionStart === input.selectionEnd || !input.value.slice(input.selectionStart, input.selectionEnd).trim()) return hideFormat();
  const layer = input.closest("dialog[open]") || document.body; if (bar.parentElement !== layer) layer.append(bar);
  if (!bar.matches(":popover-open")) bar.showPopover();
  const r = (input.closest(".composer-box, .msg-edit") || input).getBoundingClientRect();
  bar.style.left = `${Math.max(8, Math.min(innerWidth - bar.offsetWidth - 8, r.left + 8))}px`;
  bar.style.top = `${Math.max(8, r.top - bar.offsetHeight - 6)}px`;
}
/** api: {input, wrap, code, quote, link} */
export function formatBar(api) {
  const look = () => { if (!pref("formatBar")) return; clearTimeout(timer); timer = setTimeout(() => { owner = api; show(); }, 120); };
  for (const e of ["select", "keyup", "pointerup"]) api.input.addEventListener(e, look);
  api.input.addEventListener("blur", hideFormat); api.input.addEventListener("input", () => owner && look());
}
on("route", hideFormat);
