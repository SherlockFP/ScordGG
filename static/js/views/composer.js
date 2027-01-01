// Mesaj yazma alanı: metin girişi ve otomatik tamamlama, komutlar, dosyalar, ses kaydı, ifadeler, gönderme kuyruğu.
import * as api from "../api.js";
import { PERM, S, can, canSend, channel, channelName, display, dmPeer, emit, memberOf, on, pref, relation, user, named } from "../store.js";
import { loadMembers, send } from "../socket.js";
import { avatar, busy, button, duration, field, fileSize, fill, h, icon, iconButton, menu, modal, oops, pickFile, popover, promptBox, segmented, select, timeOf, toast, toggle, botTag } from "../ui.js";
import { go } from "../router.js";
import { emojiByCode, emojiPanel, fold, loadEmoji, searchEmoji, useEmoji } from "../emoji.js";
import { STICKERS, sticker } from "../art.js";
import { startGameModal } from "./games.js";
import { editImage, statusModal } from "../lazy.js";
import { summary } from "./message.js";
import { parseWhen } from "../when.js";
import { remindText, scheduleMenu, whenText } from "./saved.js";
import { rolePanelModal } from "./role-panel.js";
import { sendDirect } from "./direct.js";
import { MUSIC_COMMANDS, musicCommand } from "./music.js";
import { plain } from "../format.js";
import { clashOf, readDraft, settle, writeDraft } from "../drafts.js";
import { toggleGif } from "../favs.js";
import { EXT, LANGS, codeLang, isLong, loneUrl, tableOf, toMarkdown } from "../paste.js";
import { formatBar, hideFormat } from "./format-bar.js";
import { TOGETHER } from "../together.js";
import { EFFECTS, effectCommand, effectGrid, matchEffects } from "../fx.js";
import { langName, translate, translating, typingPop } from "./translate.js";
import { acik, hooks, tint } from "../kanca.js";

const MAX = 4000, MAX_FILES = 10;
const CODE = /(```[^]*?```|`[^`\n]*`)/;
const escapeRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const people = ch => ch.server_id ? [...(S.members.get(ch.server_id)?.values() || [])].map(m => ({ ...user(m.user.id), nick: m.nick })) : ch.members || [];

// ── Görünen metin ↔ protokol metni ── (kutuda "@Ada" görünür, sunucuya "<@12>" gider)
const outside = (text, fn) => text.split(CODE).map((part, i) => i % 2 ? part : fn(part)).join("");
function label(tokens, raw, wanted, fallback = wanted) {
  const text = tokens.has(wanted) && tokens.get(wanted) !== raw ? fallback : wanted;
  tokens.set(text, raw);
  return text;
}
const personLabel = (tokens, u, serverId) => label(tokens, `<@${u.id}>`, `@${display(u, serverId).name}`, `@${u.username}`);
function decode(text, tokens, ch) {
  return outside(text, part => part.replace(/<@(\d+)>/g, (raw, id) => personLabel(tokens, user(+id), ch?.server_id))
    .replace(/<@&(\d+)>/g, (raw, id) => { const r = S.servers.get(ch?.server_id)?.roles.find(r => r.id === +id); return r ? label(tokens, raw, `@${r.name}`) : raw; })
    .replace(/<#(\d+)>/g, (raw, id) => { const c = channel(+id); return c ? label(tokens, raw, `#${c.name}`) : raw; })
    .replace(/<:([a-z0-9_]+):\d+>/g, (raw, name) => label(tokens, raw, `:${name}:`)));
}
function encode(text, tokens, ch) {
  const known = [...tokens.keys()].sort((a, b) => b.length - a.length).map(escapeRe), s = S.servers.get(ch?.server_id);
  const custom = name => { for (const x of [s, ...S.servers.values()]) { const e = x?.emojis.find(e => e.name === name); if (e) return `<:${e.name}:${e.id}>`; } return null; };
  return outside(text, part => {
    if (known.length) part = part.replace(new RegExp(`(?:${known.join("|")})(?![\\p{L}\\p{N}_])`, "gu"), m => tokens.get(m));
    return part.replace(/(?<![\w<:]):([a-z0-9_+-]{2,40}):(?!\d)/g, (raw, name) => custom(name) || emojiByCode(name) || raw)
      .replace(/(?<![\p{L}\p{N}<@/])@([a-z0-9._]{3,24})(?![\p{L}\p{N}])/gu, (raw, name) => { const u = people(ch || {}).find(u => u.username === name); return u ? `<@${u.id}>` : raw; })
      .replace(/(?<![\p{L}\p{N}<&/#])#([\p{L}\p{N}_-]{1,50})/gu, (raw, name) => { const c = s?.channels.find(c => c.name === name); return c ? `<#${c.id}>` : raw; });
  });
}

const FACES = { ":D": "😄", ":)": "😊", ":(": "😢", ":P": "😛", ":p": "😛", ";)": "😉", ":/": "😕", ":|": "😐", ":O": "😮", ":*": "😘", "<3": "❤️", ":'(": "😢", XD: "😆", xD: "😆", xDD: "😂", "B)": "😎", ">:(": "😠", ":))": "😂", "^^": "😊", "-_-": "😑", O_o: "🤔" };
const FACE = new RegExp(`(?<=^|\\s)(?:${Object.keys(FACES).sort((a, b) => b.length - a.length).map(escapeRe).join("|")})(?=$|\\s)`, "gm");
/** Boşlukla ayrılmış ifadeleri emojiye çevirir; bağlantıya, koda ve satır başındaki "B)" maddesine dokunmaz. */
export const emoticons = text => outside(text, part => part.replace(FACE, (f, at) => f === "B)" && (!at || part[at - 1] === "\n") ? f : FACES[f]));

const SHRUG = "¯\\\\\\_(ツ)\\_/¯", TABLE = "(╯°□°)╯︵ ┻━┻";
export const COMMANDS = [
  { name: "anket", args: "soru", text: "Anket aç", icon: "chart-column", top: true, run: (c, a) => pollModal(c.id, a) },
  { name: "oyun", args: "adı", text: "Oyun başlat", icon: "gamepad-2", top: true, run: (c, a) => startGameModal(c.id, null, a) },
  { name: "zar", args: "yüz sayısı", text: "Zar at", icon: "dices", top: true, run: (c, a) => api.post(`/channels/${c.id}/roll`, { type: "dice", sides: Math.max(2, Math.min(1000, parseInt(a) || 6)) }) },
  { name: "yazitura", text: "Yazı tura at", icon: "coins", top: true, run: c => api.post(`/channels/${c.id}/roll`, { type: "coin" }) },
  { name: "rolsec", text: "Rol seçme paneli gönder", icon: "list-checks", top: true, when: c => c.server_id && can(c.server_id, PERM.MANAGE_ROLES), run: c => rolePanelModal(c.server_id, { channelId: c.id }) },
  { name: "durum", args: "metin", text: "Özel durumunu değiştir", icon: "smile", run: async (c, a) => {
    if (!a) return statusModal();
    const e = /^(\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier}|\u200D\p{Extended_Pictographic})*|\p{Regional_Indicator}{2})\s*/u.exec(a)?.[0] || "";
    await api.patch("/me", { custom: { emoji: e.trim(), text: a.slice(e.length) } }); toast("Durumun güncellendi.", { kind: "ok" });
  } },
  { name: "hatirlat", args: "20 dk not", text: "Kendine hatırlatıcı kur", icon: "alarm-clock", run: (c, a) => remindText(parseWhen(a), a) },
  { name: "sessiz", args: "mesaj", text: "Bildirim ve ses çıkarmadan gönder", icon: "bell-off" },
  { name: "efekt", args: "konfeti mesaj", text: "Mesajı efektle gönder", icon: "wand-sparkles" },
  { name: "omuz", args: "mesaj", text: "Mesajın sonuna ¯\\_(ツ)_/¯ ekle", icon: "circle-help", say: a => `${a} ${SHRUG}`.trim() },
  { name: "tablo", args: "mesaj", text: `Mesajın sonuna ${TABLE} ekle`, icon: "flame", say: a => `${a} ${TABLE}`.trim() },
  { name: "spoiler", args: "mesaj", text: "Mesajı tıklanana kadar gizle", icon: "eye-off", say: a => a && `||${a}||` },
  ...TOGETHER, ...MUSIC_COMMANDS,
];

/** Büyüyen metin kutusu + @ # : / tamamlama. value() protokol metnini verir. */
export function textInput(channelId, { value = "", label: name = "Mesaj", placeholder = "", onsubmit, onescape, onchange, onup, commands = [], always = false } = {}) {
  const ch = () => channel(channelId), tokens = new Map();
  const input = h("textarea.composer-input", { rows: 1, placeholder, "aria-label": name, "aria-autocomplete": "list", "aria-expanded": "false", autocomplete: "off", spellcheck: true, value: decode(value, tokens, ch()) });
  const list = h("div.ac", { popover: "manual", role: "listbox", "aria-label": "Öneriler" });
  const el = h("div.text-input", null, input, list);
  let items = [], sel = 0, from = 0;

  const grow = CSS.supports("field-sizing", "content") ? () => {} : () => { input.style.height = "auto"; input.style.height = `${input.scrollHeight}px`; }; // bilen tarayıcıda kutuyu CSS büyütür, her tuşta iki kez ölçülmez
  const type = text => { input.focus(); if (!document.execCommand("insertText", false, text)) { input.setRangeText(text, input.selectionStart, input.selectionEnd, "end"); input.dispatchEvent(new Event("input", { bubbles: true })); } }; // execCommand geri al geçmişini korur
  const close = () => { if (!items.length) return; items = []; if (list.matches(":popover-open")) list.hidePopover(); input.setAttribute("aria-expanded", "false"); input.removeAttribute("aria-activedescendant"); };

  function suggest() {
    const c = ch(), before = input.value.slice(0, input.selectionStart), s = S.servers.get(c?.server_id);
    if (!c || input.selectionStart !== input.selectionEnd) return close();
    let m, found = [];
    if ((m = /^(?:\/[\p{L}]*|![\p{L}]+)$/u.exec(before))) found = commands.filter(x => !x.hidden && (m[0][0] === "/" || x.bang) && [x.name, ...x.alias || []].some(n => fold(n).startsWith(fold(m[0].slice(1))))).map(x => ({ node: icon(x.icon, 18), title: `${m[0][0]}${x.name}${x.args ? ` ${x.args}` : ""}`, hint: x.text, text: `${m[0][0]}${x.name} ` }));
    else if (commands.length && (m = /^\/efekt (\p{L}*)$/u.exec(before))) found = matchEffects(m[1]).map(([id, name, ic]) => ({ node: icon(ic, 18), title: name, hint: `/efekt ${id}`, text: `/efekt ${id} ` }));
    else if ((m = /(?:^|[\s(])@([\p{L}\p{N}._]*(?: [\p{L}\p{N}._]*)?)$/u.exec(before))) {
      if (c.server_id && !S.members.has(c.server_id)) loadMembers(c.server_id).then(() => document.activeElement === input && suggest()).catch(() => {});
      const q = fold(m[1]), hit = t => fold(t || "").split(/[\s._]+/).some(w => w.startsWith(q)) || fold(t || "").startsWith(q);
      found = people(c).filter(u => u.id !== S.me.id && (hit(u.nick) || hit(u.name) || hit(u.username))).sort((a, b) => (a.status === "offline") - (b.status === "offline") || a.name.localeCompare(b.name, "tr")).slice(0, 8)
        .map(u => ({ node: avatar(u, 26, { status: true }), title: display(u, c.server_id).name, hint: u.username, user: u }));
      if (s) found.push(...s.roles.filter(r => !r.is_default && hit(r.name)).slice(0, 4).map(r => ({ node: h("i.role-dot", { style: { background: r.color || "var(--text-3)" } }), title: `@${r.name}`, hint: "Rol", raw: `<@&${r.id}>`, label: `@${r.name}` })));
      if (c.kind !== "dm" && can(c.server_id, PERM.MENTION_ALL)) found.push(...[["everyone", "Herkese bildirim gönderir"], ["here", "Çevrimiçi olanlara bildirim gönderir"]].filter(([n]) => q && n.startsWith(q)).map(([n, hint]) => ({ node: icon("megaphone", 18), title: `@${n}`, hint, text: `@${n} ` })));
      if (m[1].includes(" ") && !found.length) return close();
    } else if (s && (m = /(?:^|[\s(])#([\p{L}\p{N}_-]*)$/u.exec(before))) found = s.channels.filter(x => fold(x.name).includes(fold(m[1]))).slice(0, 8).map(x => ({ node: icon(x.kind === "voice" ? "volume-2" : "hash", 18), title: x.name, hint: x.category, raw: `<#${x.id}>`, label: `#${x.name}` }));
    else if ((m = /(?:^|\s);([\p{L}\p{N}_-]*)$/u.exec(before))) found = pref("snippets").filter(x => fold(x.k).startsWith(fold(m[1]))).slice(0, 8).map(x => ({ node: icon("type", 18), title: `;${x.k}`, hint: x.t.split("\n")[0], text: x.t }));
    else if ((m = /(?:^|[\s(]):([\p{L}\p{N}_+-]{2,})$/u.exec(before))) found = searchEmoji(m[1]).slice(0, 8).map(e => ({ node: e.url ? h("img.emoji", { src: e.url, alt: "" }) : h("span.ac-emoji", null, e.value), title: `:${e.name}:`, hint: e.url ? "" : e.label, emoji: e }));
    if (!found.length) return close();
    items = found; sel = 0; from = m.index + m[0].search(/[@#:/!;]/);
    fill(list, items.map((x, i) => h("button.ac-item", { type: "button", role: "option", id: `ac-${i}`, tabIndex: -1, onpointerdown: e => { e.preventDefault(); accept(i); }, onpointermove: () => mark(i) }, x.node, h("b.ellipsis", null, x.title), botTag(x.user), x.hint && h("span.ellipsis", null, x.hint))));
    if (!list.matches(":popover-open")) list.showPopover();
    const r = (el.closest(".composer-box") || el).getBoundingClientRect(), high = list.offsetHeight;
    list.style.left = `${r.left}px`; list.style.width = `${Math.min(r.width, 480)}px`; list.style.top = `${r.top - high - 8 > 4 ? r.top - high - 8 : r.bottom + 8}px`;
    input.setAttribute("aria-expanded", "true"); mark(0);
  }
  function mark(i) { sel = i; [...list.children].forEach((c, n) => c.setAttribute("aria-selected", String(n === i))); list.children[i]?.scrollIntoView({ block: "nearest" }); input.setAttribute("aria-activedescendant", `ac-${i}`); }
  function accept(i) {
    const x = items[i], c = ch(), next = input.value[input.selectionStart] === " " ? "" : " ";
    const text = x.text || (x.user ? personLabel(tokens, x.user, c?.server_id) : x.emoji ? emojiText(x.emoji.value) : label(tokens, x.raw, x.label)) + next;
    if (x.emoji) useEmoji(x.emoji.value);
    input.setSelectionRange(from, input.selectionStart); close(); type(text); close();
    if (/^[/!]/.test(x.text || "")) suggest();
  }
  /** Seçicinin ":ad:id:" değerini kutuda ":ad:" olarak gösterir. */
  const emojiText = v => { const m = /^:([a-z0-9_]+):(\d+):$/.exec(v); return m ? label(tokens, `<:${m[1]}:${m[2]}>`, `:${m[1]}:`) : v; };
  function wrap(mark) {
    const { selectionStart: a, selectionEnd: b, value: v } = input, n = mark.length;
    if (v.slice(a - n, a) === mark && v.slice(b, b + n) === mark) { input.setSelectionRange(a - n, b + n); type(v.slice(a, b)); input.setSelectionRange(a - n, b - n); }
    else { type(mark + v.slice(a, b) + mark); input.setSelectionRange(a + n, b + n); }
  }
  /** ";adres " yazılınca metne açılır. Ctrl+Z kısa haline döndürür. */
  function expand() {
    const end = input.selectionStart, m = /(?:^|\s);([\p{L}\p{N}_-]+) $/u.exec(input.value.slice(Math.max(0, end - 40), end)), hit = m && pref("snippets").find(x => fold(x.k) === fold(m[1]));
    if (hit) { input.setSelectionRange(end - m[1].length - 2, end); type(`${hit.t} `); }
  }
  const quoteLines = () => { const v = input.value, a = v.lastIndexOf("\n", input.selectionStart - 1) + 1, b = input.selectionEnd, lines = v.slice(a, b).split("\n"), off = lines.every(l => l.startsWith("> ")), next = lines.map(l => off ? l.slice(2) : `> ${l}`).join("\n"); input.setSelectionRange(a, b); type(next); input.setSelectionRange(a, a + next.length); };
  const codeWrap = () => { const a = input.selectionStart, b = input.selectionEnd, v = input.value.slice(a, b); if (!v.includes("\n")) return wrap("`"); type(`\`\`\`\n${v}\n\`\`\``); input.setSelectionRange(a + 4, b + 4); };
  async function linkUp() {
    const a = input.selectionStart, b = input.selectionEnd, v = input.value.slice(a, b); if (!v.trim() || /[[\]\n]/.test(v)) return toast("Önce tek satırlık bir yazı seç.");
    const url = await promptBox({ title: "Bağlantı ekle", label: "Adres", placeholder: "https://", max: 2000, ok: "Ekle" }), ok = url && loneUrl(/^[a-z]+:/i.test(url) ? url : `https://${url}`);
    input.focus(); input.setSelectionRange(a, b); if (url && !ok) return toast("Bu adres geçerli değil. https:// ile başlamalı.", { kind: "error" });
    if (ok) type(`[${v}](${ok})`);
  }
  input.addEventListener("input", e => { if (e.data === " " && !e.isComposing) expand(); grow(); suggest(); onchange?.(true); });
  input.addEventListener("paste", e => {
    const url = loneUrl(e.clipboardData.getData("text/plain")), v = input.value.slice(input.selectionStart, input.selectionEnd);
    if (url && v.trim() && !/[[\]\n]/.test(v) && !loneUrl(v) && pref("smartPaste")) { e.preventDefault(); e.stopImmediatePropagation(); type(`[${v}](${url})`); } // adres, seçili yazının bağlantısı olur
  });
  formatBar({ input, wrap, code: codeWrap, quote: quoteLines, link: linkUp });
  input.addEventListener("blur", close);
  input.addEventListener("click", () => items.length && suggest());
  input.addEventListener("keydown", e => {
    if (e.isComposing) return;
    if (items.length) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); return mark((sel + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length); }
      if (e.key === "Enter" && /^[/!]/.test(input.value) && (items[sel].text?.trim() === input.value.trim() || musicCommand(input.value.trim()))) close(); // komut tam yazılmışsa Enter çalıştırır
      else if (e.key === "Tab" || e.key === "Enter" && !e.shiftKey && !e.ctrlKey) { e.preventDefault(); return accept(sel); }
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); return close(); }
    }
    const mod = e.ctrlKey || e.metaKey, wrapWith = mod && !e.altKey && (e.shiftKey ? { x: "~~" } : { b: "**", i: "*", u: "__" })[e.key.toLowerCase()];
    if (wrapWith) { e.preventDefault(); return wrap(wrapWith); }
    if (mod && !e.altKey && e.key.toLowerCase() === (e.shiftKey ? "k" : "e")) { e.preventDefault(); return e.shiftKey ? linkUp() : codeWrap(); }
    if (e.key === "Enter" && !e.shiftKey && (mod || always || pref("enterSends") && !matchMedia("(pointer: coarse) and (hover: none)").matches)) { e.preventDefault(); onsubmit?.(); }
    else if (e.key === "Escape" && onescape) { e.preventDefault(); e.stopPropagation(); onescape(); }
    else if (e.key === "ArrowUp" && !input.value && onup) { e.preventDefault(); onup(); }
  });
  requestAnimationFrame(grow);
  return {
    el, input, tokens, grow, wrap,
    value: () => encode(input.value, tokens, ch()),
    set(text) { tokens.clear(); input.value = decode(text, tokens, ch()); close(); grow(); onchange?.(); },
    focus(end) { input.focus({ preventScroll: true }); if (end) input.setSelectionRange(input.value.length, input.value.length); },
    insert(text) { type(emojiText(text)); }, type, insertRaw(text) { type(decode(text, tokens, ch())); },
    mention(id) { const v = input.value.slice(0, input.selectionStart); type(`${v && !/\s$/.test(v) ? " " : ""}${personLabel(tokens, user(id), ch()?.server_id)} `); },
    destroy() { close(); hideFormat(); list.remove(); },
  };
}

// ── Gönderme ── İletiler gönderilene kadar burada durur; kanal değişip geri gelinse de kaybolmaz.
export const outbox = new Map();
on("message", d => { if (d.nonce) outbox.delete(d.nonce); });
on("ready", async () => { for (const m of [...outbox.values()]) if (m.lost) await m.retry(); }); // aynı nonce ile gider, sunucu ikinci kez yazmaz
addEventListener("beforeunload", e => { if (outbox.size) e.preventDefault(); }); // gönderilmemiş mesaj sayfayla birlikte gitmesin

/** p: {content, reply_to?: Message, thread_id?, files?: [yükleme], attachments?: [yüklenmiş dosya], voice?}. silent: listede bekleyen satır göstermez, hatayı fırlatır. */
export async function sendMessage(channelId, { content = "", reply_to = null, thread_id = null, files = [], attachments = [], voice, effect, hush, draft = false }, silent = false) {
  const nonce = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  const deliver = async () => {
    const sent = [...attachments, ...await Promise.all(files.map(f => f.ready()))].map(a => ({ url: a.url, w: a.w || undefined, h: a.h || undefined }));
    return api.post(`/channels/${channelId}/messages`, { content, reply_to: reply_to?.id, thread_id, attachments: sent, nonce, voice, effect, silent: hush || undefined, draft });
  };
  if (silent) return deliver();
  const m = { id: `p${nonce}`, nonce, channel_id: channelId, thread_id, author: user(S.me.id), content, kind: voice ? "voice" : "text", reply_to: reply_to && { ...reply_to, attachments: reply_to.attachments.length }, attachments: files.map(f => ({ url: f.preview, name: f.file.name, size: f.file.size, type: f.file.type || "application/octet-stream", w: f.w, h: f.h })), meta: { ...voice, ...(effect && { effect }) }, reactions: [], thread: null, pinned: false, edited_at: null, created_at: Date.now(), pending: true };
  outbox.set(nonce, m);
  files.forEach(f => { f.onprogress = () => emit("chat:progress", { nonce, p: files.reduce((n, x) => n + x.p, 0) / files.length }); });
  m.retry = async () => {
    m.failed = null; m.lost = false; m.pending = true; emit("chat:pending", m);
    try { const message = await deliver(); outbox.delete(nonce); emit("chat:sent", { nonce, message }); setTimeout(() => files.forEach(f => f.dispose()), 30000); return message; }
    catch (e) { if (!outbox.has(nonce)) return; m.pending = false; m.failed = e.message; m.lost = !e.status; emit("chat:failed", m); if (S.route.channelId !== channelId) toast(`Mesajın gönderilemedi. ${e.message}`, { kind: "error" }); }
  };
  m.discard = () => { outbox.delete(nonce); files.forEach(f => f.dispose()); emit("chat:discard", m); };
  return m.retry();
}

/** Seçilir seçilmez yüklenmeye başlayan dosya. ready() biten yüklemeyi verir, başarısızsa yeniden dener. */
function uploadItem(file, onchange) {
  const item = { file, preview: URL.createObjectURL(file), p: 0, error: null, w: 0, h: 0, task: null, dispose: () => URL.revokeObjectURL(item.preview) };
  const measure = () => new Promise(resolve => {
    const kind = file.type.split("/")[0], el = kind === "image" ? new Image() : kind === "video" ? document.createElement("video") : null;
    if (!el) return resolve();
    const done = () => { const w = el.naturalWidth || el.videoWidth, hgt = el.naturalHeight || el.videoHeight; if (w && w <= 1e4 && hgt <= 1e4) Object.assign(item, { w, h: hgt }); resolve(); };
    el.onload = el.onloadedmetadata = el.onerror = done; setTimeout(done, 4000); el.src = item.preview;
  });
  item.ready = () => item.task ||= Promise.all([api.photo(file).then(f => api.upload(acik("dosyaAdi") && !/^sesli-mesaj\./.test(f.name) ? new File([f], `${crypto.randomUUID().slice(0, 8)}${/\.[a-z0-9]{1,8}$/i.exec(f.name)?.[0] || ""}`, { type: f.type }) : f, p => { item.p = p; item.onprogress?.(); onchange?.(); })), measure()])
    .then(([up]) => { item.p = 1; item.error = null; onchange?.(); return { ...up, w: item.w, h: item.h }; }).catch(e => { item.task = null; item.error = e.message; onchange?.(); throw e; });
  item.ready().catch(() => {});
  return item;
}

// ── Anket penceresi ──
function pollModal(channelId, question = "") {
  const q = h("input.input", { value: question, maxLength: 300, placeholder: "Bu akşam ne oynuyoruz?" }), rows = h("div.col.poll-rows"); let multi = false, hours = "24";
  const sync = () => { [...rows.children].forEach((r, i) => { r.firstChild.placeholder = `${i + 1}. seçenek`; r.lastChild.disabled = rows.children.length <= 2; }); add.hidden = rows.children.length >= 10; };
  const row = () => { const r = h("div.row", null, h("input.input", { maxLength: 100, "aria-label": "Seçenek", onkeydown: e => { if (e.key === "Enter") { e.preventDefault(); (r.nextSibling || (rows.children.length < 10 && (row(), r.nextSibling)))?.firstChild.focus(); } } }), iconButton("x", "Seçeneği kaldır", () => { r.remove(); sync(); })); rows.append(r); sync(); return r; };
  const add = button("Seçenek ekle", () => row().firstChild.focus(), { kind: "small ghost", icon: "plus" });
  row(); row();
  modal({ title: "Anket aç", body: [field("Soru", q), h("div.field", null, h("span.field-label", null, "Seçenekler"), rows, add), toggle("Birden çok seçim", false, v => { multi = v; }),
    field("Süre", select([["", "Süresiz"], ["1", "1 saat"], ["8", "8 saat"], ["24", "1 gün"], ["72", "3 gün"], ["168", "1 hafta"]], hours, v => { hours = v; }))],
    actions: [{ label: "Vazgeç" }, { label: "Anketi gönder", kind: "primary", run: async () => {
      const options = [...rows.children].map(r => r.firstChild.value.trim()).filter(Boolean);
      if (!q.value.trim() || options.length < 2) { toast("Bir soru ve en az iki seçenek yaz.", { kind: "error" }); return false; }
      try { await api.post(`/channels/${channelId}/polls`, { question: q.value, options, multi, hours: hours ? +hours : null }); } catch (e) { oops(e); return false; }
    } }] });
  q.focus();
}

// ── Emoji, çıkartma, GIF ──
function stickerPane(pick) { const own = [...S.servers.values()].filter(s => s.stickers?.length); return { el: h("div.sticker-pane", null, own.map(s => [h("h4", null, s.name), h("div.sticker-grid", null, s.stickers.map(x => h("button", { type: "button", "aria-label": `${x.name}, ${s.name}`, "data-tip": x.name, onclick: () => pick(`<sticker:s${x.id}>`) }, h("img", { src: x.url, alt: "", width: 84, height: 84, loading: "lazy" }))))]), own.length > 0 && h("h4", null, "SCORD"), h("div.sticker-grid", null, STICKERS.map(s => h("button", { type: "button", "aria-label": s.label, "data-tip": s.label, onclick: () => pick(`<sticker:${s.id}>`) }, sticker(s.id, 84))))) }; }
function gifPane(pick) {
  const grid = h("div.gif-grid"), q = h("input.input", { type: "search", placeholder: "GIPHY'de ara", "aria-label": "GIF ara" }); let timer, turn = 0;
  const own = () => acik("favoriGif") && !q.value.trim() ? pref("gifFavs") : [];
  const tile = (g, kept) => h("div.gif-item", null, h("button", { type: "button", "aria-label": g.title || "GIF", onclick: () => pick(g.url) }, h("img", { src: g.preview || g.url, alt: "", loading: "lazy", referrerPolicy: "no-referrer" })),
    acik("favoriGif") && iconButton(kept || pref("gifFavs").includes(g.url) ? "star-off" : "star", kept || pref("gifFavs").includes(g.url) ? "Favorilerden çıkar" : "Favorilere ekle", () => { toggleGif(g.url); load(); }, { class: "small" }));
  const load = async () => {
    if (!S.config.gifs) { q.hidden = true; return fill(grid, own().map(u => tile({ url: u }, true))); }
    const mine = ++turn; fill(grid, Array.from({ length: 6 }, (_, i) => h("div.skeleton", { style: { height: `${90 + i % 3 * 30}px` } })));
    try { const list = await api.get("/gifs", { q: q.value.trim() }); if (mine === turn) fill(grid, own().map(u => tile({ url: u }, true)), list.length ? list.filter(g => !own().includes(g.url)).map(g => tile(g)) : h("p.ep-none", null, "Sonuç çıkmadı.")); }
    catch (e) { if (mine === turn) fill(grid, h("div.ep-none", null, e.message, button("Tekrar dene", load, { kind: "small" }))); }
  };
  q.oninput = () => { clearTimeout(timer); timer = setTimeout(load, 350); };
  return { el: h("div.gif-pane", null, q, grid), start: () => { load(); q.focus({ preventScroll: true }); }, destroy: () => clearTimeout(timer) };
}
function expressions(anchor, tab, onemoji, onsend) {
  const body = h("div.expr-body"); let pane, pop;
  const send = v => { pop.close(); onsend(v); };
  const show = t => { pane?.destroy?.(); pane = t === "emoji" ? emojiPanel({ onpick: (v, keep) => { onemoji(v); if (!keep) pop.close(); } }) : t === "sticker" ? stickerPane(send) : gifPane(send); fill(body, pane.el); pane.start?.(); };
  const head = segmented([["emoji", "Emoji"], ["sticker", "Çıkartma"], ...(S.config.gifs || acik("favoriGif") && pref("gifFavs").length ? [["gif", "GIF"]] : [])], tab, show, "İfade türü");
  pop = popover(anchor, h("div.expr-tabs", null, head, body), { side: "top", class: "expr", onclose: () => pane?.destroy?.() });
  show(tab);
  return pop;
}

// ── Ses kaydı ──
async function record(onfinish, onclose) {
  if (!navigator.mediaDevices || !window.MediaRecorder) return toast("Bu tarayıcı ses kaydını desteklemiyor.", { kind: "error" });
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: pref("micId") || undefined, noiseSuppression: pref("noise"), echoCancellation: pref("echo"), autoGainControl: pref("gain") } }); }
  catch (e) { return toast(e.name === "NotAllowedError" ? "Mikrofon izni verilmedi. Tarayıcının site ayarlarından izin verebilirsin." : "Mikrofona ulaşılamadı.", { kind: "error" }); }
  const mime = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus"].find(t => MediaRecorder.isTypeSupported(t)), rec = new MediaRecorder(stream, { mimeType: mime, audioBitsPerSecond: 96000 });
  const ctx = new AudioContext(), an = ctx.createAnalyser(), data = new Uint8Array(an.fftSize = 1024), chunks = [], levels = [], began = Date.now();
  ctx.createMediaStreamSource(stream).connect(an);
  const time = h("time", null, "0:00"), wave = h("div.rec-wave", { "aria-hidden": "true" }); let keep = false, length = 0;
  const tick = setInterval(() => {
    an.getByteTimeDomainData(data);
    const peak = Math.min(1, Math.max(...data.map(v => Math.abs(v - 128))) / 90);
    levels.push(peak); wave.append(h("i", { style: { "--l": Math.max(.08, peak) } })); if (wave.children.length > 90) wave.firstChild.remove();
    const s = (Date.now() - began) / 1000; time.textContent = duration(s); if (s >= 600) stop(true);
  }, 80);
  const stop = send => { if (rec.state === "inactive") return; keep = send; length = (Date.now() - began) / 1000; rec.stop(); };
  rec.ondataavailable = e => e.data.size && chunks.push(e.data);
  rec.onstop = () => {
    clearInterval(tick); stream.getTracks().forEach(t => t.stop()); ctx.close(); onclose();
    if (!keep) return;
    if (length < .6) return toast("Kayıt çok kısa.");
    const type = mime.split(";")[0], n = Math.min(56, levels.length), size = levels.length / n, top = Math.max(.05, ...levels);
    const wave = Array.from({ length: n }, (_, i) => Math.round(Math.max(...levels.slice(Math.floor(i * size), Math.max(Math.floor(i * size) + 1, Math.floor((i + 1) * size)))) / top * 100));
    onfinish(new File(chunks, `sesli-mesaj.${type.split("/")[1]}`, { type }), { duration: Math.round(length * 10) / 10, wave });
  };
  rec.start();
  const el = h("div.recorder", { role: "group", "aria-label": "Ses kaydı" }, iconButton("trash-2", "Kaydı sil", () => stop(false)), h("i.rec-dot"), time, wave, iconButton("send", "Sesli mesajı gönder", () => stop(true), { class: "send" }));
  return { el, cancel: () => stop(false) };
}

// ── Yazma alanı ──
export function composer(ch0, { threadId = null, onup, ondraft } = {}) {
  const id = ch0.id, ch = () => channel(id) || ch0, key = threadId ? `${id}:${threadId}` : String(id);
  let reply = null, files = [], undo = null, recorder = null, slowUntil = 0, slowTimer, draftTimer, lastTyping = 0, shown = null; const typing = new Map();
  const commands = COMMANDS.filter(c => (!threadId || !(c.top || c.group)) && (!c.when || c.when(ch0)));
  const el = h("div.composer"), replyBar = h("div.reply-bar", { hidden: true }), offer = h("div.reply-bar.offer", { hidden: true, role: "status" }), clashBar = h("div.reply-bar.clash", { hidden: true, role: "status" }), undoBtn = h("button.undo-send", { type: "button", hidden: true, "aria-label": "Gönderilen mesajı geri al", onclick: () => undoSend() }), sched = h("button.sched-bar", { type: "button", hidden: true, onclick: () => go("kaydedilenler/zamanlanmis") }), tray = h("div.tray", { hidden: true }), box = h("div.composer-box"), foot = h("div.composer-foot"), typingEl = h("span.typing", { role: "status" }), note = h("span.composer-note");
  const title = threadId ? "Konuya yanıt yaz" : ch0.server_id ? `${ch0.kind === "voice" ? "" : "#"}${ch0.name} kanalına yaz` : `${channelName(ch0)} ${ch0.kind === "dm" ? "kişisine" : "grubuna"} yaz`;

  const text = textInput(id, { label: title, placeholder: title, commands, onsubmit: submit, onup, onescape: () => { if (!offer.hidden) hideOffer(); else if (reply) setReply(null); else text.input.blur(); }, onchange(typed) {
    const v = text.input.value;
    sync();
    if (typed && v && !v.startsWith("/") && Date.now() - lastTyping > 4000 && !acik("sessizYazma")) { lastTyping = Date.now(); send("typing", { channel_id: id, thread_id: threadId }); }
    clearTimeout(draftTimer); draftTimer = setTimeout(saveDraft, 300);
  } });
  text.input.maxLength = MAX * 2; // görünen ad kimlikten uzun ya da kısa olabilir; asıl sınır gönderirken denetlenir
  function saveDraft() {
    clearTimeout(draftTimer); base = text.value().trim(); writeDraft(key, base); ondraft?.();
  }

  const plus = iconButton("plus", "Ekle", e => menu(e.currentTarget, [
    mayAttach() && { label: "Dosya yükle", icon: "upload", run: async () => addFiles(await pickFile("", true)) },
    ch().kind === "dm" && { label: "Doğrudan gönder", icon: "route", run: async () => sendDirect(id, await pickFile("", true)) }, mayAttach() && !threadId && "-",
    ...commands.filter(c => c.top).map(c => ({ label: c.text, icon: c.icon, run: () => run(c, "") })),
    commands.some(c => c.group) && { label: "Çark, plan, kapsül, albüm…", icon: "sparkles", run: () => menu(plus, commands.filter(c => c.group).map(c => ({ label: c.text, icon: c.icon, run: () => run(c, "") })), { side: "top" }) }, "-", // dört satır birden menüyü boğuyordu
    { label: "Efektle gönder", icon: "wand-sparkles", run: () => text.input.value.trim() || files.length ? schedule(plus) : text.type("/efekt ") }, // boşken efekt adlarını önerir
    { label: "Mesajı zamanla", icon: "calendar-clock", run: () => schedule(plus) },
    { label: translating(id) ? "Yazarken çevir: açık" : "Yazarken çevir", icon: "languages", run: () => typingPop(plus, id, sync) },
  ], { side: "top" }), { class: "plus" });
  const openExpr = (e, tab) => expressions(e.currentTarget, tab, v => text.insert(v), v => deliver({ content: v }));
  let busyLang = false, dead = false;
  const langBtn = iconButton("languages", "Yazarken çevir", e => typingPop(e.currentTarget, id, sync), { class: "wide-only", "aria-pressed": "false" });
  const stickerBtn = iconButton("sticker", "Çıkartma", e => openExpr(e, "sticker"), { class: "wide-only" }), smile = iconButton("smile", "Emoji", e => openExpr(e, "emoji"));
  const mic = iconButton("mic", "Sesli mesaj kaydet", busy(async () => {
    recorder = await record((file, voice) => deliver({ files: [uploadItem(file)], voice }), () => { recorder = null; layout(); });
    layout();
  }), { class: "mic" });
  const sendBtn = iconButton("send", "Gönder", () => { if (!held) submit(); }, { class: "send", "data-tip": "Gönder. Efekt ve zamanlama için sağ tıkla ya da basılı tut.", oncontextmenu: e => { e.preventDefault(); if (e.pointerType === "touch") hold(); else schedule(sendBtn); },
    onpointerdown: e => { held = false; if (e.pointerType !== "mouse") press = setTimeout(hold, 500); }, onpointerup: () => release(), onpointercancel: () => release(), onpointerleave: () => clearTimeout(press) });
  // Menü parmak kalkınca açılır: basılıyken açılan kutuyu tarayıcı, parmak kalktığı anda "dışarı dokunuldu" sayıp kapatır
  let held = false, press; const hold = () => { clearTimeout(press); if (!held) { held = true; navigator.vibrate?.(8); } }, release = () => { clearTimeout(press); if (held) setTimeout(() => { held = false; schedule(sendBtn); }, 30); };
  const mayAttach = () => !!can(ch().server_id, PERM.ATTACH);

  function sync() {
    const some = !!text.input.value.trim() || files.length > 0, shownLength = text.input.value.length, left = MAX - (shownLength > MAX - 900 ? text.value().length : shownLength); // yaklaşınca sunucuya gidecek hali sayılır: "@Ada" orada daha uzundur
    plus.hidden = !!threadId && !mayAttach(); sendBtn.hidden = !some; mic.hidden = some || !mayAttach();
    sendBtn.disabled = slowUntil > Date.now() || busyLang; langBtn.setAttribute("aria-pressed", String(translating(id))); el.classList.toggle("translating", translating(id));
    note.className = `composer-note${left < 0 ? " over" : ""}`;
    note.textContent = slowUntil > Date.now() ? `Yavaş mod: ${Math.ceil((slowUntil - Date.now()) / 1000)} sn` : busyLang ? "Çevriliyor…" : left < 400 ? `${left} karakter kaldı` : translating(id) ? `Google ile çevrilip gönderilecek: ${langName(pref("translateTo"))}` : ch().slowmode && !can(ch().server_id, PERM.MANAGE_MESSAGES) ? `Yavaş mod açık, ${ch().slowmode} saniyede bir mesaj` : ch().expire ? `Yazdıkların ${ch().expire % 60 ? `${ch().expire} dakika` : `${ch().expire / 60} saat`} sonra silinir` : "";
  }
  function why() {
    const c = ch();
    if (c.kind === "dm" && relation(dmPeer(c).id) === "blocked") return ["Bu kişiyi engelledin, mesaj gönderemezsin.", button("Engeli kaldır", busy(() => api.del(`/blocks/${dmPeer(c).id}`)), { kind: "small" })];
    if (canSend(c)) return null;
    const until = memberOf(c.server_id, S.me.id)?.timeout_until;
    if (until > Date.now()) return [`Bu sunucuda susturuldun. ${timeOf(until)} sonrasında yeniden yazabilirsin.`];
    if (c.send_roles.length) { const names = c.send_roles.map(r => S.servers.get(c.server_id).roles.find(x => x.id === r)?.name).filter(Boolean); return [names.length ? `Bu kanalda yalnızca şu roller yazabilir: ${names.join(", ")}.` : "Bu kanala yalnızca yöneticiler yazabilir."]; }
    return ["Bu sunucuda mesaj yazma yetkin yok."];
  }
  function layout() {
    const reason = why(), had = document.activeElement === text.input;
    el.classList.toggle("locked", !!reason);
    const mode = reason?.[0] || (recorder ? "kayıt" : "yazı"); // aynı durumda kutuya dokunma: odak ve imleç korunur
    if (mode === shown) return sync();
    shown = mode;
    if (reason) { recorder?.cancel(); fill(box, icon("lock", 17), h("span.grow", null, reason[0]), reason[1]); }
    else fill(box, recorder ? recorder.el : [plus, text.el, langBtn, stickerBtn, smile, h("span.send-slot", null, mic, sendBtn)]);
    sync(); text.grow(); if (had) text.focus();
  }

  // ── Öteki cihazın taslağı ──
  let base = ""; // kutuya en son kendimizin koyduğu taslak: kutudaki bundan farklıysa kullanıcı değiştirmiştir
  function paintClash() {
    const other = clashOf(key); clashBar.hidden = !other; if (!other) return;
    fill(clashBar, icon("smartphone", 16), h("span.ellipsis", null, h("b", null, "Başka cihazında: "), plain(other)), button("Onu getir", () => { const mine = text.value().trim(); settle(key); text.input.select(); text.insertRaw(other); paintClash(); if (mine) toast("Buradaki metnin değişti. Geri almak için Ctrl+Z.", { ms: 4000 }); }, { kind: "small" }),
      iconButton("x", "Buradakini tut", () => { settle(key); paintClash(); text.focus(); }, { class: "small" }));
  }
  // ── Yapıştırılanı düzenleme önerisi ── Yapıştırma beklemez; öneri kabul edilirse metin yerinde değişir ve Ctrl+Z geri alır.
  let offerTimer;
  const hideOffer = () => { clearTimeout(offerTimer); offer.hidden = true; };
  function showOffer(ic, label, ...actions) {
    fill(offer, icon(ic, 16), h("span.ellipsis", null, label), actions, iconButton("x", "Olduğu gibi kalsın", () => { hideOffer(); text.focus(); }, { class: "small" }));
    offer.hidden = false; clearTimeout(offerTimer); offerTimer = setTimeout(hideOffer, 20_000);
  }
  /** Yapıştırılan parçayı kutuda bulup değiştirir. */
  function swap(raw, next) {
    const v = text.input.value, at = v.lastIndexOf(raw); hideOffer(); if (at < 0) return;
    text.input.focus(); text.input.setSelectionRange(at, at + raw.length); if (next) text.type(next); else document.execCommand("delete");
  }
  const asFile = (raw, full, lang) => { if (raw) swap(raw, ""); else hideOffer(); addFiles([new File([full], `metin.${EXT[lang] || "txt"}`, { type: "text/plain" })]); };
  function inspect(full) {
    const src = full.replace(/\r\n?/g, "\n"), raw = src; if (dead || !pref("smartPaste") || !src.trim()) return;
    const rows = tableOf(src), lang = rows ? null : codeLang(src), long = isLong(src) && mayAttach(), toFile = () => button("Dosya yap", () => asFile(raw, full, lang), { kind: "small", icon: "file-text" });
    if (rows) return showOffer("table", `${rows.length} satırlık tablo yapıştırdın.`, button("Tablo yap", () => swap(raw, `${toMarkdown(rows)}\n`), { kind: "small soft" }));
    if (lang !== null) {
      let pick = lang; const s = select(LANGS, lang, v => { pick = v; }); s.ariaLabel = "Kodun dili";
      return showOffer("code", "Kod gibi duruyor.", s, button("Kod bloğu yap", () => swap(raw, `\`\`\`${pick}\n${src.replace(/^\n+|\s+$/g, "")}\n\`\`\`\n`), { kind: "small soft" }), long && toFile());
    }
    if (long) showOffer("file-text", `Uzun bir metin: ${src.length.toLocaleString("tr")} karakter.`, toFile());
  }
  // ── Geri al ── Mesaj hemen gider; süre içinde tek tıkla silinip yanıtı ve dosyalarıyla kutuya döner.
  function offerUndo(job, back) {
    clearUndo(); const wait = +pref("undoSend"); if (!wait) return;
    const mine = undo = { job, back, left: wait, timer: 0 }, paint = () => { undoBtn.hidden = undo !== mine; fill(undoBtn, icon("undo-2", 14), `Geri al (${mine.left})`); };
    paint();
    job.then(m => { if (undo !== mine) return; if (!m) return clearUndo(); mine.timer = setInterval(() => { if (--mine.left <= 0) clearUndo(); else paint(); }, 1000); });
  }
  function clearUndo() { clearInterval(undo?.timer); undo = null; undoBtn.hidden = true; }
  async function undoSend() {
    const u = undo; if (!u) return; clearUndo();
    const m = await u.job; if (!m || dead) return; // gönderilemediyse satırında kendi "Vazgeç" düğmesi vardır
    const c = ch(), readers = threadId ? [] : (c.members || []).filter(p => p.id !== S.me.id && (c.seen?.[p.id] || 0) >= m.id).map(p => user(p.id).name);
    try { await api.del(`/messages/${m.id}`); } catch (e) { return oops(e); }
    if (dead) return;
    if (u.back.content) { text.focus(); text.input.setSelectionRange(0, 0); text.insertRaw(u.back.content + (text.input.value.trim() ? "\n" : "")); }
    if (u.back.reply && !reply) setReply(u.back.reply);
    if (u.back.files.length) addFiles(u.back.files.map(f => f.file)); // sunucudaki kopyası mesajla silindi, yeniden yüklenir
    text.focus(); toast(readers.length ? `Mesaj geri alındı ama ${readers.join(", ")} çoktan görmüştü.` : "Mesaj geri alındı.", { kind: readers.length ? "info" : "ok", ms: readers.length ? 5000 : 2000 });
  }

  // ── Dosyalar ──
  function addFiles(list) {
    if (!list?.length) return;
    if (why()) return toast("Buraya yazma yetkin yok.", { kind: "error" });
    if (!mayAttach()) return toast("Bu sunucuda dosya gönderme yetkin yok.", { kind: "error" });
    const big = [];
    for (const f of list) {
      if (f.size > S.config.max_upload && ch().kind === "dm") { big.push(f); continue; }
      if (files.length >= MAX_FILES) { toast(`Bir mesaja en fazla ${MAX_FILES} dosya ekleyebilirsin.`, { kind: "error" }); break; }
      if (f.size > S.config.max_upload) { toast(`${f.name} çok büyük. Sınır ${fileSize(S.config.max_upload)}.`, { kind: "error" }); continue; }
      if (!f.size) { toast(`${f.name} boş ya da bir klasör.`, { kind: "error" }); continue; }
      const item = trayItem(f); files.push(item); tray.append(item.el);
    }
    tray.hidden = !files.length; sync(); text.focus();
    if (big.length) sendDirect(id, big, true);
  }
  function trayItem(f) { const item = uploadItem(f, () => paintFile(item)); item.el = fileEl(item); paintFile(item); return item; }
  /** Vazgeçilen dosya sunucuda da kalmasın: düzenlemeden önceki hali gizli bir şey gösteriyor olabilir. */
  const discard = item => { item.dispose(); item.task?.then(a => api.del(`/uploads/${a.url.split("/").at(-1)}`)).catch(() => {}); };
  async function edit(item) {
    const out = await editImage(item.file); text.focus();
    if (!out || dead || !files.includes(item)) return;
    const next = trayItem(out); files[files.indexOf(item)] = next; item.el.replaceWith(next.el); discard(item); sync();
  }
  function fileEl(item) {
    const kind = item.file.type.split("/")[0];
    return h("figure.tray-item", null, h("div.tray-view", null, kind === "image" ? h("img", { src: item.preview, alt: "" }) : kind === "video" ? h("video", { src: item.preview, muted: true, preload: "metadata" }) : icon(kind === "audio" ? "audio-lines" : "file-text", 26)),
      h("figcaption", null, h("b.ellipsis", null, item.file.name), h("small")), h("i.tray-bar"),
      /^image\/(png|jpeg|webp|avif)$/.test(item.file.type) && iconButton("pencil", `${item.file.name}: kırp, çiz ya da gizle`, () => edit(item).catch(oops), { class: "small edit" }),
      iconButton("x", `${item.file.name} dosyasını çıkar`, () => { files = files.filter(f => f !== item); discard(item); item.el.remove(); tray.hidden = !files.length; sync(); text.focus(); }, { class: "small" }));
  }
  function paintFile(item) {
    if (!item.el) return;
    item.el.style.setProperty("--p", item.p); item.el.classList.toggle("done", item.p === 1 && !item.error); item.el.classList.toggle("error", !!item.error);
    const small = item.el.querySelector("small");
    if (item.error) fill(small, item.error, " ", h("button.linkish", { type: "button", onclick: () => { item.error = null; item.p = 0; paintFile(item); item.ready().catch(() => {}); } }, "Tekrar dene"));
    else small.textContent = item.p < 1 ? `%${Math.round(item.p * 100)}` : fileSize(item.file.size);
  }

  // ── Gönder ──
  function deliver(p, back = {}) {
    if (slowUntil > Date.now()) { box.animate?.([{ translate: "0" }, { translate: "-5px" }, { translate: "5px" }, { translate: "0" }], { duration: 220 }); return false; }
    offerUndo(sendMessage(id, { ...p, reply_to: reply, thread_id: threadId }), { content: back.content || "", files: p.files || [], reply });
    hideOffer(); setReply(null); lastTyping = 0;
    return true;
  }
  async function run(cmd, args) { try { await cmd.run(ch(), args); } catch (e) { oops(e); return false; } }
  // ── Zamanla ──
  function schedule(anchor) {
    if (why()) return;
    clearTimeout(press);
    const content = text.value().trim();
    if (!content && !files.length) { text.focus(); return toast("Önce mesajını yaz, sonra efektini ya da zamanını seç."); }
    if (content.length > MAX) return toast(`Mesaj en fazla ${MAX} karakter olabilir, şu an ${content.length}.`, { kind: "error" });
    const grid = effectGrid(effect => { grid.closest(".popover").hidePopover(); submit(effect); });
    scheduleMenu(anchor, async at => {
      const sent = files;
      try {
        const attachments = (await Promise.all(sent.map(f => f.ready()))).map(a => ({ url: a.url, w: a.w || undefined, h: a.h || undefined }));
        await api.post(`/channels/${id}/scheduled`, { content, at, reply_to: reply?.id, thread_id: threadId, attachments });
      } catch (e) { return oops(e); }
      files = files.filter(f => !sent.includes(f)); sent.forEach(f => f.dispose()); fill(tray, files.map(f => f.el)); tray.hidden = !files.length;
      if (text.value().trim() === content) { text.set(""); saveDraft(); }
      setReply(null); sync(); toast(`Mesajın ${whenText(at)} için sıraya alındı.`, { kind: "ok" });
    }, [{ title: "Efektle gönder" }, grid, "-"]);
  }
  function paintSched() {
    const list = S.scheduled.filter(s => s.channel_id === id && (s.thread_id || null) === threadId), bad = list.filter(s => s.error).length;
    sched.hidden = !list.length; sched.classList.toggle("failed", bad > 0);
    if (list.length) fill(sched, icon(bad ? "triangle-alert" : "calendar-clock", 15), h("span.ellipsis", null, bad ? `${bad} zamanlanmış mesaj gönderilemedi` : list.length > 1 ? `${list.length} mesaj zamanlandı, ilki ${whenText(list[0].at)}` : `Mesajın ${whenText(list[0].at)} için zamanlandı`), icon("chevron-right", 14));
  }
  /** Alıntıyı kutuya koyar ve mesajı yanıtlar. Alıntıdaki @everyone yeniden bildirim göndermez. */
  function quote(m, part) {
    setReply(m);
    const v = text.input.value.slice(0, text.input.selectionStart);
    text.type(`${v && !v.endsWith("\n") ? "\n" : ""}${part.replace(/@(everyone|here)\b/g, "@\u200b$1").split("\n").map(l => `> ${l}`).join("\n")}\n`);
  }
  async function submit(effect) {
    let content = text.value().trim(); const written = content, spell = effect ? null : effectCommand(content);
    if (spell) {
      if (!spell.effect) return toast(`Efekt adı yaz: ${EFFECTS.map(e => e[0]).join(", ")}. Örnek: /efekt kalp günaydın`, { ms: 7000 });
      if (!spell.text && !files.length) return toast("Efektten sonra mesajını da yaz.");
      effect = spell.effect; content = spell.text;
    }
    const hush = /^\/sessiz(?:\s+([^]*))?$/u.exec(content);
    if (hush) { content = (hush[1] || "").trim(); if (!content && !files.length) return toast("/sessiz yazdıktan sonra mesajını da yaz."); }
    const song = musicCommand(content);
    if (song) { const old = content; text.set(""); saveDraft(); if (await run(song, song.args) === false) text.set(old); return; }
    const c = /^\/(\p{L}+)(?:\s+([^]*))?$/u.exec(content), cmd = c && commands.find(x => x.name === fold(c[1]));
    if (cmd?.run) { const old = content; text.set(""); saveDraft(); if (await run(cmd, (c[2] || "").trim()) === false) text.set(old); return; }
    if (cmd) content = cmd.say((c[2] || "").trim());
    else if (pref("emoticons")) content = emoticons(content);
    for (const f of hooks.send) content = f(content);
    if (translating(id) && content) {
      if (busyLang) return;
      const typed = text.input.value; busyLang = true; sync();
      try { content = (await translate(content, pref("translateTo"))).text; }
      catch (e) { return oops(new Error(`Mesajın gönderilmedi. ${e.message}`)); }
      finally { busyLang = false; sync(); }
      if (text.input.value !== typed || dead) return; // çeviri sürerken yazmaya devam etti ya da sohbetten çıktı
    }
    if (!content && !files.length) return;
    if (content.length > MAX) return toast(`Mesaj en fazla ${MAX} karakter olabilir, şu an ${content.length}.`, { kind: "error" });
    if (!deliver({ content, files, effect, hush: !!hush, draft: true }, { content: written })) return;
    files = []; fill(tray); tray.hidden = true; text.set(""); saveDraft(); text.focus();
  }
  function setReply(m) {
    reply = m; replyBar.hidden = !m;
    if (m) { fill(replyBar, icon("reply", 16), h("span.ellipsis", null, h("b", null, display(m.author, ch().server_id).name), " ", botTag(m.author), " ", summary(m)), iconButton("x", "Yanıtlamayı bırak", () => { setReply(null); text.focus(); }, { class: "small" })); text.focus(); }
  }
  function slow(until) {
    slowUntil = until; clearInterval(slowTimer); sync();
    slowTimer = setInterval(() => { sync(); if (slowUntil <= Date.now()) clearInterval(slowTimer); }, 500);
  }
  function paintTyping() {
    const ids = [...typing.keys()], n = ids.map(u => named(display(user(u), ch().server_id))), who = i => h("span", { style: tint(ids[i], ch().server_id) }, n[i]);
    typingEl.classList.toggle("on", n.length > 0);
    fill(typingEl, n.length ? [h("span.typing-faces", null, [...typing.keys()].slice(0, 3).map(id => avatar(user(id), 16))), h("i.dots", { "aria-hidden": "true" }, h("i"), h("i"), h("i")), h("span.ellipsis", null, n.length > 3 ? "Birkaç kişi yazıyor" : [n.map((_, i) => [i ? i === n.length - 1 ? " ve " : ", " : "", who(i)]), " yazıyor"])] : null);
  }
  const stopTyping = uid => { clearTimeout(typing.get(uid)); if (typing.delete(uid)) paintTyping(); };

  const offs = [
    on("typing", d => { if (d.channel_id !== id || (d.thread_id || null) !== threadId || relation(d.user.id) === "blocked") return; clearTimeout(typing.get(d.user.id)); const fresh = !typing.has(d.user.id); typing.set(d.user.id, setTimeout(() => stopTyping(d.user.id), 6000)); if (fresh) paintTyping(); }),
    on("message", ({ message: m }) => {
      if (m.channel_id !== id) return;
      if ((m.thread_id || null) === threadId) stopTyping(m.author.id);
      if (m.author.id === S.me.id && m.kind !== "system" && ch().slowmode && !can(ch().server_id, PERM.MANAGE_MESSAGES)) slow(Date.now() + ch().slowmode * 1000);
    }),
    on("chat:failed", m => { const s = m.channel_id === id && /Yavaş mod.*?(\d+) saniye/.exec(m.failed); if (s) slow(Date.now() + s[1] * 1000); }),
    on("ready server_refresh server_update channel_update relation member_update members", d => { if (!d?.server_id || d.server_id === ch().server_id) layout(); }),
  ];
  // Pano: dosya varsa ek olur, düz metin tarayıcıya kalır
  offs.push(on("ready scheduled", paintSched)); paintSched();
  offs.push(on("draft:clash", k => k === key && paintClash()), on("draft:remote", d => {
    if (d.key !== key || text.value().trim() === d.text) return;
    if (text.value().trim() === base && !recorder) { const had = document.activeElement === text.input; text.set(d.text); base = d.text; clearTimeout(draftTimer); if (had) text.focus(true); }
  }));
  text.input.addEventListener("paste", e => {
    const list = [...e.clipboardData.files], full = e.clipboardData.getData("text/plain"), cells = tableOf(full); // Excel hücreleri panoya resim olarak da koyar
    if (list.length && !cells) { e.preventDefault(); return addFiles(list); }
    const room = text.input.maxLength - text.input.value.length + (text.input.selectionEnd - text.input.selectionStart);
    if (full.length > room && mayAttach()) { e.preventDefault(); return showOffer("file-text", `Metin buraya sığmıyor: ${full.length.toLocaleString("tr")} karakter.`, button("Dosya yap", () => asFile("", full, codeLang(full)), { kind: "small soft", icon: "file-text" }), button("Sığanı yapıştır", () => { hideOffer(); text.type(full.slice(0, room)); }, { kind: "small" })); }
    if (full) setTimeout(inspect, 0, full);
  });
  text.input.addEventListener("input", () => { if (!offer.hidden && !text.input.value) hideOffer(); });
  text.input.addEventListener("keydown", e => { if (undo && !text.input.value && (e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === "z") { e.preventDefault(); undoSend(); } });

  fill(foot, typingEl, h("span.grow"), undoBtn, note); fill(el, sched, clashBar, offer, replyBar, tray, box, foot);
  if (readDraft(key)) text.set(base = readDraft(key));
  paintClash();
  layout();
  if (ch0.server_id) loadMembers(ch0.server_id).catch(() => {}); // @tamamlama ve adlar için
  loadEmoji().catch(() => {}); // ":ad:" yazımı için
  return {
    el, focus: () => text.focus(), insert: v => text.insert(v), mention: uid => text.mention(uid), setReply, quote, addFiles, wantsText: () => !why() && !recorder,
    destroy() { dead = true; saveDraft(); offs.forEach(f => f()); clearInterval(slowTimer); clearTimeout(draftTimer); clearTimeout(offerTimer); clearUndo(); typing.forEach(clearTimeout); recorder?.cancel(); files.forEach(f => f.dispose()); text.destroy(); },
  };
}
