// Küçük arayüz takımı: öğe kurma, ikon, avatar, modal, menü, balon, bildirim.
import { S, on } from "./store.js";
import { flip, slide, spot, still } from "./motion.js";
import { dress } from "./decor.js";
import { dragClose, onBack, phone, touchy } from "./touch.js";

/** Öğe kurar. props: class, dataset, style (nesne), on* (dinleyici), html yoktur; metin her zaman güvenlidir. */
export function h(tag, props, ...children) {
  const [name, ...classes] = tag.split(".");
  const el = document.createElement(name || "div");
  if (classes.length) el.className = classes.join(" ");
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === "class") el.className = [el.className, v].filter(Boolean).join(" ");
    else if (k === "style" && typeof v === "object") for (const [p, x] of Object.entries(v)) p.startsWith("--") ? el.style.setProperty(p, x) : (el.style[p] = x);
    else if (k === "dataset") Object.assign(el.dataset, v);
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k in el && !["list", "form", "type", "width", "height"].includes(k)) el[k] = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  add(el, children);
  return el;
}
export function add(el, ...children) {
  for (const c of children.flat(Infinity)) if (c !== null && c !== undefined && c !== false && c !== "") el.append(c);
  return el;
}
export const fill = (el, ...children) => { el.replaceChildren(); return add(el, children); };
export const $ = (sel, root = document) => root.querySelector(sel);

// Simgeler sayfaya bir kez gömülür: her <use> ayrı istek yapmaz, sunucu kapalıyken de görünür.
const xlink = name => `#i-${name}`;
fetch(new URL("../icons.svg", import.meta.url)).then(r => r.text()).then(t => {
  const sheet = document.importNode(new DOMParser().parseFromString(t, "image/svg+xml").documentElement, true);
  for (const s of sheet.children) s.id = `i-${s.id}`;
  sheet.style.display = "none";
  document.body.prepend(sheet);
}).catch(console.error);
export const setIcon = (el, name) => { const use = el.querySelector("use"); use.setAttribute("href", xlink(name)); use.parentElement.dataset.i = name; };

/** static/icons.svg içindeki simge (Lucide adları). */
export function icon(name, size = 20) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", "icon"); svg.setAttribute("width", size); svg.setAttribute("height", size); svg.setAttribute("aria-hidden", "true"); svg.setAttribute("data-i", name); // data-i: simgenin kendi hareketi, css/motion.css
  const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
  use.setAttribute("href", xlink(name));
  svg.append(use);
  return svg;
}

/** Kanalın yöneticinin seçtiği simgesi; yoksa türünü gösteren çizgi simge. */
export const channelIcon = (c, name, size) => c.server_id && c.icon ? h("img", { src: c.icon, width: size, height: size, alt: "", draggable: false }) : icon(name, size);

export function button(label, onclick, { kind = "", icon: ic, ...props } = {}) {
  return h("button.btn", { type: "button", class: kind, onclick, ...props }, ic && icon(ic, 18), label && h("span", null, label));
}
/** Yalnızca ikonlu düğme; label hem erişilebilir ad hem ipucudur. */
export function iconButton(ic, label, onclick, props = {}) {
  return h("button.icon-btn", { type: "button", "aria-label": label, "data-tip": label, onclick, ...props }, icon(ic));
}

const STATUS = { online: "Çevrimiçi", idle: "Boşta", dnd: "Rahatsız etme", offline: "Çevrimdışı", invisible: "Görünmez" };
export const statusName = s => STATUS[s] || STATUS.offline;

export function avatar(u, size = 36, { status = false } = {}) {
  const el = h("span.avatar", { style: { "--size": `${size}px`, "--accent-user": u.accent || "#8a8f98" }, "data-user": u.id, "aria-hidden": "true" },
    u.avatar ? h("img", { alt: "", loading: "lazy", decoding: "async", draggable: false, src: u.avatar, onerror: e => e.target.replaceWith(h("b", null, initials(u.name))) }) : h("b", null, initials(u.name)));
  dress(el, u);
  if (status) el.append(h("i.status-dot", { class: u.status || "offline" }));
  return el;
}
/** Bot rozeti; bot değilse null. Kişinin adı geçen her yere, adın hemen ardına konur. */
export const botTag = u => u?.discord ? h("span.bot-tag.dc", { role: "img", "aria-label": u.bot ? "Discord'dan yazan bot" : "Discord'dan yazıyor", "data-tip": "Bu kişi Discord'dan yazıyor" }, u.bot ? "DISCORD BOTU" : "DISCORD") : u?.bot ? h("span.bot-tag", { role: "img", "aria-label": "bot, gerçek kişi değil" }, "BOT") : null;
/** Botların konuştuğu tanıtım sunucusunun etiketi. */
export const demoTag = s => s?.demo ? h("span.demo-tag", null, "Canlı demo") : null;
export const initials = name => ([...(name || "?").trim()].filter((c, i, a) => i === 0 || a[i - 1] === " ").slice(0, 2).join("") || "?").toLocaleUpperCase("tr");
export function serverIcon(s, size = 48) {
  return h("span.server-icon", { style: { "--size": `${size}px`, "--hue": (s.id >> 0) % 360 } }, s.icon ? h("img", { alt: "", decoding: "async", draggable: false, src: s.icon }) : h("b", null, initials(s.name)));
}
// Avatar üzerindeki durum noktaları yerinde güncellenir; görünümlerin bunun için yeniden çizmesi gerekmez.
on("user_update", u => document.querySelectorAll(`.avatar[data-user="${u.id}"] > .status-dot`).forEach(d => { d.className = `status-dot ${u.status}`; }));

// ── Bildirim balonu ──
const toasts = h("div.toasts", { popover: "manual", role: "status", "aria-live": "polite" });
document.body.append(toasts);
const topLayer = () => [...document.querySelectorAll("dialog[open]")].at(-1) || document.body;
/** Balonları en üstteki pencerenin içine alır: açık modal dışındaki her şey tarayıcıca tıklanamaz kılınır. */
function liftToasts() {
  if (toasts.parentElement !== topLayer()) { for (const t of toasts.children) t.style.animation = "none"; topLayer().append(toasts); } // giriş canlandırması yinelenmesin
  if (toasts.matches(":popover-open")) toasts.hidePopover();
  if (toasts.children.length) toasts.showPopover();
}
/** Yığın değişince duran balonlar yeni yerine kayar. */
const stack = change => flip(() => [...toasts.children].filter(t => !t.classList.contains("out")), change);
export function toast(message, { kind = "info", action, ms = 4500, avatar: u, title } = {}) {
  const el = h("div.toast", { class: kind },
    u ? avatar(u, 36) : icon({ info: "info", ok: "circle-check", error: "triangle-alert" }[kind] || "info"),
    h("div.toast-text", null, title && h("strong", null, title), h("span", null, message)));
  const close = () => { if (el.classList.contains("out")) return; el.classList.add("out"); setTimeout(() => stack(() => el.remove()), 200); };
  if (action) {
    if (action.whole) { el.classList.add("clickable"); el.onclick = () => { close(); action.run(); }; }
    else el.append(button(action.label, () => { close(); action.run(); }, { kind: "small" }));
  }
  el.append(iconButton("x", "Kapat", e => { e.stopPropagation(); close(); }, { class: "small" }));
  stack(() => { toasts.append(el); liftToasts(); while (toasts.children.length > 4) toasts.firstChild.remove(); });
  setTimeout(close, ms);
  return close;
}
export const oops = e => { console.error(e); toast(e?.message || "Bir şeyler ters gitti.", { kind: "error" }); };
/** Düğme işini sarar: beklerken kilitler, hatayı gösterir. */
export const busy = fn => async function (e) {
  const b = e?.currentTarget;
  if (b?.disabled) return;
  if (b) { b.disabled = true; b.classList.add("loading"); }
  try { return await fn(e); } catch (err) { oops(err); } finally { if (b) { b.disabled = false; b.classList.remove("loading"); } }
};

// ── Modal ── (yerel <dialog>: odak tuzağı ve Esc tarayıcıdan gelir)
/** Açar ve {el, body, close} döndürür. actions: [{label, kind, run}] — run false döndürürse açık kalır. onleave: kapanış başlarken çağrılır, süresini (ms) döndürebilir. */
export function modal({ title, subtitle, body, actions = [], size = "", onclose, onleave, bare = false }) {
  const close = () => { if (!dlg.open || dlg.classList.contains("out")) return; const ms = onleave?.() || 160; dlg.classList.add("out"); setTimeout(() => dlg.close(), ms); };
  const first = new Map(); // yazı alanı → pencere açıldığındaki metni
  /** Dışarı tıklama, Esc ve çarpı. Yazılmış metin sorulmadan atılmaz; bare pencereler kendi taslağını yönetir. */
  const dismiss = async () => {
    const typed = !bare && [...first].some(([i, v]) => i.isConnected && i.value.trim() && i.value !== v);
    if (!typed || await confirmBox({ title: "Yazdıkların silinsin mi?", body: "Pencereyi kapatırsan yazdıkların kaybolur.", label: "Sil ve kapat", danger: true })) close();
  };
  const bodyEl = h("div.modal-body", null, body);
  const foot = actions.length ? h("footer", null, actions.map(a => button(a.label, busy(async () => { if (await a.run?.() !== false) close(); }), { kind: a.kind || "", icon: a.icon }))) : null;
  const dlg = h("dialog.modal", { class: size, "aria-label": title || "Pencere",
    oncancel: e => { if (e.target === dlg) { e.preventDefault(); dismiss(); } },
    onclose: e => { if (e.target === dlg) { const held = dlg.contains(toasts); dlg.remove(); if (held) liftToasts(); onclose?.(); } },
    onfocusin: e => { if (!first.has(e.target) && e.target.matches("textarea, input:not([type])")) first.set(e.target, e.target.value); },
    onpointerdown: e => { if (e.target === dlg) dismiss(); } },
    h("div.modal-card", null,
      bare ? null : h("header", null, h("div", null, h("h2", null, title), subtitle && h("p", null, subtitle)), iconButton("x", "Kapat", dismiss)),
      bodyEl, foot));
  document.body.append(dlg);
  dlg.showModal();
  if (toasts.children.length) liftToasts();
  return { el: dlg, body: bodyEl, close };
}
export function confirmBox({ title, body, label = "Onayla", danger = false }) {
  return new Promise(resolve => {
    let ok = false;
    modal({ title, body: h("p", null, body), size: "small", onclose: () => resolve(ok),
      actions: [{ label: "Vazgeç" }, { label, kind: danger ? "danger" : "primary", run: () => { ok = true; } }] });
  });
}
export function promptBox({ title, body, label = "", value = "", placeholder = "", max = 100, ok = "Kaydet", multiline = false }) {
  return new Promise(resolve => {
    let result = null;
    const input = h(multiline ? "textarea.input" : "input.input", { value, placeholder, maxLength: max, "aria-label": label || title });
    const m = modal({ title, size: "small", body: [body && h("p", null, body), field(label, input)], onclose: () => resolve(result),
      actions: [{ label: "Vazgeç" }, { label: ok, kind: "primary", run: () => { result = input.value.trim(); } }] });
    if (!multiline) input.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); result = input.value.trim(); m.close(); } });
    input.focus(); input.select?.();
  });
}

// ── Form parçaları ──
export function field(label, control, hint) {
  return h("label.field", null, label && h("span.field-label", null, label), control, hint && h("small", null, hint));
}
export function toggle(label, checked, onchange, hint) {
  return h("label.toggle-row", null, h("span", null, h("b", null, label), hint && h("small", null, hint)),
    h("input.switch", { type: "checkbox", role: "switch", checked, onchange: e => onchange(e.target.checked) }));
}
export function range(label, value, { min = 0, max = 100, step = 1, unit = "%", onchange, oninput } = {}) {
  const out = h("output", null, `${value}${unit}`);
  const input = h("input.range", { type: "range", min, max, step, value, "aria-label": label });
  const paint = () => input.style.setProperty("--p", `${(input.value - min) / (max - min) * 100}%`);
  input.addEventListener("input", () => { out.textContent = `${input.value}${unit}`; paint(); oninput?.(+input.value); });
  input.addEventListener("change", () => onchange?.(+input.value));
  paint();
  return h("label.range-row", null, h("span", null, h("b", null, label), out), input);
}
export function select(options, value, onchange) {
  return h("select.input", { onchange: e => onchange?.(e.target.value) }, options.map(([v, l]) => h("option", { value: v, selected: String(v) === String(value) }, l)));
}
/** Bölmeli seçim: options [[değer, etiket, ikon?]] */
export function segmented(options, value, onchange, label = "Seçim") {
  const el = h("div.segmented", { role: "radiogroup", "aria-label": label });
  const on = () => el.querySelector('[aria-checked="true"]');
  const paint = v => { const from = spot(on(), "::before"); for (const b of el.children) b.setAttribute("aria-checked", String(b.dataset.value === String(v))); slide(from, on(), "::before"); };
  add(el, options.map(([v, l, ic]) => h("button", { type: "button", role: "radio", dataset: { value: v }, onclick: () => { paint(v); onchange(v); } }, ic && icon(ic, 16), l)));
  paint(value);
  return el;
}
/** Dosya seçtirir → File | null */
export function pickFile(accept = "image/*", multiple = false) {
  return new Promise(resolve => {
    const input = h("input", { type: "file", accept, multiple });
    input.onchange = () => resolve(multiple ? [...input.files] : input.files[0] || null);
    input.oncancel = () => resolve(multiple ? [] : null);
    input.click();
  });
}
export const empty = (artEl, title, text, ...actions) => h("div.empty", null, artEl, h("h3", null, title), text && h("p", null, text), actions.length ? h("div.row", null, actions) : null);
export const spinner = () => h("div.spinner", { role: "status", "aria-label": "Yükleniyor" });

// ── Menü ve açılır kutu ── (popover API: üst katman, dışarı tıklayınca kapanır)
function place(el, x, y, { above = false } = {}) {
  const r = { width: el.offsetWidth, height: el.offsetHeight }, pad = 8; // offset*: açılış canlandırmasının ölçeği ölçüyü bozmaz
  if (above) y -= r.height;
  el.style.left = `${Math.max(pad, Math.min(x, innerWidth - r.width - pad))}px`;
  el.style.top = `${Math.max(pad, Math.min(y, innerHeight - r.height - pad))}px`;
}
const sheets = [];
/** Telefonda açılır kutu: alttan çıkar, aşağı çekilince, dışına dokununca ya da Geri tuşuyla kapanır.
    popover="manual": "auto" kutu, basılı tutarken açılırsa parmak kalktığı anda "dışarı dokunuldu" sayılıp kapanır. */
function sheet(anchor, content, { class: cls = "", onclose }) {
  const from = anchor instanceof Element ? anchor : anchor.target, back = document.activeElement;
  for (const s of [...sheets]) if (!s.el.contains(from)) s.close();
  const box = h("div.popover.sheet", { popover: "manual", class: cls, role: "dialog", tabIndex: -1 }, h("i.sheet-grip", { "aria-hidden": "true" }), content), scrim = h("div.sheet-scrim", { popover: "manual", onclick: e => { e.stopPropagation(); close(); } });
  const close = () => {
    const i = sheets.indexOf(me); if (i < 0) return; sheets.splice(i, 1); free();
    if (box.contains(document.activeElement)) back?.focus?.({ preventScroll: true });
    for (const el of [box, scrim]) if (el.matches(":popover-open")) el.hidePopover();
    onclose?.(); setTimeout(() => { box.remove(); scrim.remove(); }, still() ? 0 : 300);
  };
  const me = { el: box, close }, free = onBack(close);
  box.addEventListener("toggle", e => e.newState === "closed" && close());
  topLayer().append(scrim, box); scrim.showPopover(); box.showPopover(); sheets.push(me); dragClose(box, close);
  return me;
}
on("route", () => { for (const s of [...sheets]) s.close(); });

/** Kutuyu anchor (öğe ya da olay) yanında açar; telefonda alttan çıkar. side: bottom|top|right|left. {el, close} döndürür. */
export function popover(anchor, content, options = {}) {
  if (phone()) return sheet(anchor, content, options);
  const { side = "bottom", class: cls = "", onclose } = options;
  const box = h("div.popover", { popover: "auto", class: cls }, content);
  ((anchor instanceof Element && anchor.closest("dialog[open], .popover:popover-open")) || topLayer()).append(box);
  box.addEventListener("toggle", e => { if (e.newState === "closed") { box.remove(); onclose?.(); } });
  box.showPopover();
  const b = { width: box.offsetWidth, height: box.offsetHeight };
  if (anchor instanceof Element) {
    const r = anchor.getBoundingClientRect();
    if (side === "right") place(box, r.right + 8 + b.width > innerWidth ? r.left - b.width - 8 : r.right + 8, r.top);
    else if (side === "left") place(box, r.left - b.width - 8 < 0 ? r.right + 8 : r.left - b.width - 8, r.top);
    else if (side === "top" || r.bottom + b.height + 8 > innerHeight) place(box, r.left, r.top - 8, { above: true });
    else place(box, r.left, r.bottom + 6);
  } else place(box, anchor.clientX, anchor.clientY);
  const from = anchor instanceof Element ? anchor.getBoundingClientRect() : { left: anchor.clientX, top: anchor.clientY, width: 0, height: 0 }, at = (p, start, size) => `${Math.max(0, Math.min(size, p - parseFloat(start)))}px`;
  box.style.transformOrigin = `${at(from.left + from.width / 2, box.style.left, b.width)} ${at(from.top + from.height / 2, box.style.top, b.height)}`; // düğmeden büyüyerek açılır
  return { el: box, close: () => box.isConnected && box.hidePopover() };
}
/** Menüde en çok seçilen üç eylem (en az üç kez) başa geçer. Tehlikeli eylem yer değiştirmez: alışılan yerde yanlışlıkla silinmesin. */
const USED = "scord_used", usage = () => { try { return JSON.parse(localStorage.getItem(USED)) || {}; } catch { return {}; } };
function usedFirst(key, items) {
  const used = usage()[key] || {}, top = S.me?.settings?.usedFirst === false ? [] : items.filter(i => i.label && !i.danger && !i.disabled && used[i.label] > 2).sort((a, b) => used[b.label] - used[a.label]).slice(0, 3);
  const rest = items.filter(i => !top.includes(i));
  return (top.length ? [...top, "-", ...rest] : rest).filter((i, n, a) => i !== "-" || n && a[n - 1] !== "-" && n < a.length - 1);
}
function countUse(key, label) { const all = usage(); (all[key] ||= {})[label] = (all[key][label] || 0) + 1; localStorage.setItem(USED, JSON.stringify(all)); }
/** items: [{label, icon, run, danger, checked, disabled} | "-" | {title} | hazır öğe] ; anchor: öğe ya da fare olayı ; opts.key: menünün adı, sık kullanılan eylemleri öne alır */
export function menu(anchor, items, opts = {}) {
  items = items.filter(Boolean); if (opts.key) items = usedFirst(opts.key, items);
  if (anchor instanceof Event) { anchor.preventDefault(); anchor.stopPropagation(); }
  const list = h("div.menu", { role: "menu" });
  let p;
  add(list, items.map(i => i instanceof Node ? i : i === "-" ? h("hr") : i.title ? h("div.menu-title", null, i.title)
    : h("button", { type: "button", role: i.checked === undefined ? "menuitem" : "menuitemcheckbox", "aria-checked": i.checked === undefined ? null : String(i.checked),
        class: i.danger ? "danger" : "", disabled: i.disabled, onclick: () => { p.close(); if (opts.key) countUse(opts.key, i.label); i.run?.(); } }, i.icon && icon(i.icon, 17), h("span", null, i.label),
        i.checked !== undefined && h("i.check", null, i.checked && icon("check", 15)), i.hint && h("kbd", null, i.hint))));
  list.addEventListener("keydown", e => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const btns = [...list.querySelectorAll("button:not(:disabled)")];
    btns.at((btns.indexOf(document.activeElement) + (e.key === "ArrowDown" ? 1 : -1)) % btns.length)?.focus();
  });
  p = popover(anchor, list, { class: "menu-pop", ...opts });
  (phone() ? p.el : list.querySelector("button:not(:disabled)"))?.focus({ preventScroll: true });
  return p;
}

// ── İpucu: [data-tip] ──
const tipEl = h("div.tip", { popover: "manual", role: "tooltip" });
document.body.append(tipEl);
let tipTimer, touched = -1e4;
const hideTip = () => { clearTimeout(tipTimer); if (tipEl.matches(":popover-open")) tipEl.hidePopover(); };
document.addEventListener("pointerover", e => {
  const t = e.target.closest?.("[data-tip]");
  hideTip();
  if (!t || e.pointerType === "touch" || touchy() || performance.now() - touched < 1000) return; // dokunuştan sonra tarayıcı sahte fare olayı üretir
  tipTimer = setTimeout(() => {
    if (!t.isConnected) return;
    tipEl.textContent = t.dataset.time ? timeTip(+t.dataset.time) : t.dataset.tip;
    tipEl.showPopover();
    const r = t.getBoundingClientRect(), b = tipEl.getBoundingClientRect();
    if (t.dataset.tipSide === "right") { tipEl.style.left = `${r.right + 10}px`; tipEl.style.top = `${r.top + (r.height - b.height) / 2}px`; return; }
    tipEl.style.left = `${Math.max(6, Math.min(innerWidth - b.width - 6, r.left + (r.width - b.width) / 2))}px`;
    tipEl.style.top = `${r.top - b.height - 8 < 4 ? r.bottom + 8 : r.top - b.height - 8}px`;
  }, 350);
});
document.addEventListener("pointerdown", e => { if (e.pointerType === "touch") touched = performance.now(); hideTip(); }, true);
on("route", hideTip); // sayfa değişince ipucu sahipsiz kalmasın

// ── Zaman ──
const TZ = "tr-TR";
const hour12 = () => S.me?.settings?.clock24 === false;
/** Biçimleyici kurmak biçimlemekten yüz kat pahalıdır: her seçenek kümesi bir kez kurulur. */
const formats = new Map(), format = (name, options) => { const k = `${name}${hour12()}`; return formats.get(k) || formats.set(k, new Intl.DateTimeFormat(TZ, { ...options, hour12: options.dateStyle || options.hour ? hour12() : undefined })).get(k); };
export const timeOf = ms => format("time", { hour: "2-digit", minute: "2-digit" }).format(ms);
const dayStart = d => new Date(d).setHours(0, 0, 0, 0);
export function dayOf(ms) {
  const diff = Math.round((dayStart(Date.now()) - dayStart(ms)) / 864e5);
  if (diff === 0) return "Bugün"; if (diff === 1) return "Dün";
  return new Date(ms).toLocaleDateString(TZ, { day: "numeric", month: "long", weekday: diff < 7 ? "long" : undefined, year: diff > 300 ? "numeric" : undefined });
}
export const fullTime = ms => format("full", { dateStyle: "long", timeStyle: "short" }).format(ms);
export function ago(ms) {
  const s = Math.max(0, (Date.now() - ms) / 1000);
  if (s < 60) return "az önce"; if (s < 3600) return `${Math.floor(s / 60)} dk`; if (s < 86400) return `${Math.floor(s / 3600)} sa`;
  if (s < 604800) return `${Math.floor(s / 86400)} gün`;
  return new Date(ms).toLocaleDateString(TZ, { day: "numeric", month: "short" });
}
/** Saatin üzerine gelince: tam tarih ve ne kadar önce olduğu. Öğeye data-tip ile birlikte data-time (ms) verilir. */
export const timeTip = ms => { const a = ago(ms), old = Date.now() - ms > 6048e5; return `${fullTime(ms)}${old ? "" : `, ${a}${a === "az önce" ? "" : " önce"}`}`; };
/** h() özellikleri: hazır saat ipucu. */
export const timed = ms => ({ "data-tip": fullTime(ms), "data-time": ms });
export const fileSize = n => n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(0)} KB` : n < 1073741824 ? `${(n / 1048576).toFixed(1)} MB` : `${(n / 1073741824).toFixed(2)} GB`;
export const duration = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
/** SCORD bağlantısını kopyalar; yazı nereye götürdüğünü söyler. */
export const copyLink = (path, what = "Bağlantı") => copy(`${location.origin}/#/${path}`, `${what} kopyalandı`);
export const copy = async (value, message = "Kopyalandı") => {
  try { await navigator.clipboard.writeText(value); } catch { return void toast(value, { title: "Tarayıcı kopyalamaya izin vermedi", kind: "error", ms: 9000 }); } // https dışında pano kapalıdır
  toast(message, { kind: "ok", ms: 2000 });
};
