// Yazma kutusuna takılan eklentiler.
import { S, emit, on } from "../store.js";
import { h, icon } from "../ui.js";
import { format } from "../format.js";
import { startEdit } from "../views/message.js";
import { ayar, hook } from "../kanca.js";
import { applyRules, cleanLinks } from "./saf.js";

export const temizBaglanti = () => hook("send", cleanLinks);
export const metinDegistir = () => hook("send", text => applyRules(text, ayar("rules", [])));

/** Ctrl+↑↓ yanıtlanacak mesajı, Ctrl+Shift+↑↓ düzenlenecek kendi mesajını seçer. */
export function hizliYanit() {
  let at = null, edit = false; const unmark = () => { at?.classList.remove("picked"); at = null; };
  const key = e => {
    const box = e.target.closest?.(".composer, .msg.editing"); if (e.key === "Enter" || e.key === "Escape") return unmark();
    if (!box || !(e.ctrlKey || e.metaKey) || e.altKey || !/^Arrow(Up|Down)$/.test(e.key) || document.querySelector(".ac:popover-open")) return;
    const root = box.closest(".thread-panel, .chat-col"), up = e.key === "ArrowUp"; if (!root) return;
    if (at && (!at.isConnected || !root.contains(at)) || edit !== e.shiftKey) unmark(); edit = e.shiftKey;
    const list = [...root.querySelectorAll(".msgs > .msg:not(.k-system, .pending, .blocked)")].filter(r => !edit || r.m.author.id === S.me.id && r.m.kind === "text"), i = at ? list.indexOf(at) + (up ? -1 : 1) : up ? list.length - 1 : list.length;
    e.preventDefault(); e.stopPropagation(); if (i < 0) return; // boş kutuda ↑ son mesajı düzenlerdi
    const next = list[i], input = root.querySelector(".composer textarea");
    if (edit) { at?.querySelector(".msg-edit textarea")?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); unmark(); at = next || null; if (next) startEdit(next); else input?.focus(); return; }
    unmark(); at = next || null;
    if (!next) return root.querySelector(".composer .reply-bar:not([hidden], .offer, .clash) .icon-btn:last-child")?.click(); // en alttan da aşağı: yanıtlamayı bırak
    next.classList.add("picked"); next.scrollIntoView({ block: "nearest" }); emit("chat:reply", { m: next.m, thread: next.inThread });
  };
  document.addEventListener("keydown", key, true); const off = on("chat:pending route", unmark);
  return () => { document.removeEventListener("keydown", key, true); off(); unmark(); };
}

/** Biçim, bağlantı ya da kod varsa yazarken görünüşünü gösterir. */
export function onizleme() {
  const MARKS = /[*_~`|]{1,3}\S|^[>#-] |^\d+\. |\]\(https?:/m, boxes = new Set();
  const draw = e => {
    const input = e.target.closest?.(".composer .composer-input"); if (!input) return;
    const root = input.closest(".composer"); let box = root.querySelector(":scope > .live-preview");
    if (!MARKS.test(input.value) || input.value.startsWith("/")) { box?.remove(); return; }
    if (!box) { box = h("div.live-preview", { role: "region", "aria-label": "Mesajın önizlemesi" }, h("small", null, icon("eye", 13), "Önizleme"), h("div.msg-text")); root.querySelector(".composer-box").before(box); boxes.add(box); }
    box.lastChild.replaceChildren(format(input.value, { channelId: S.route.channelId }));
  };
  const clear = () => { for (const b of boxes) b.remove(); boxes.clear(); };
  document.addEventListener("input", draw); const off = on("chat:pending route", clear);
  return () => { document.removeEventListener("input", draw); off(); clear(); };
}
