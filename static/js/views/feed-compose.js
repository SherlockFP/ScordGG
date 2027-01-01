// Gönderi yazma: metin, @ ve # önerileri, fotoğraf/video, anket, alıntı, dış bağlantı, taslak.
import * as api from "../api.js";
import { S, user } from "../store.js";
import { avatar, button, busy, fileSize, fill, h, icon, iconButton, menu, modal, pickFile, select, toast } from "../ui.js";
import { animate } from "../motion.js";
import { fold, pickEmoji } from "../emoji.js";
import { linkCard, quoteCard } from "./post-card.js";

export const VISIBILITY = { friends: ["users", "Yalnızca arkadaşlar"], public: ["globe", "Herkes"] };
const MAX = 2000;
export function checkFile(f) {
  if (!/^(image|video)\//.test(f.type)) return toast("Yalnızca fotoğraf ve video ekleyebilirsin.", { kind: "error" }), false;
  if (f.size > S.config.max_upload) return toast(`Dosya çok büyük. En fazla ${fileSize(S.config.max_upload)} olabilir.`, { kind: "error" }), false;
  return true;
}
/** Emojiyi imlecin yerine yazar; sunucu emojisi mesaj biçimine çevrilir. */
export function insertEmoji(input, value) {
  input.setRangeText(value.replace(/^:(\w+):(\d+):$/, "<:$1:$2>"), input.selectionStart, input.selectionEnd, "end");
  input.focus(); input.dispatchEvent(new Event("input", { bubbles: true }));
}
export const emojiButton = input => iconButton("smile", "Emoji ekle", async e => { const v = await pickEmoji(e.currentTarget, { custom: true }); if (v) insertEmoji(input, v); });

/** Metin kutusuna @kişi ve #etiket önerisi ekler. Dönen kutu metin kutusunun hemen ardına konur. */
export function suggest(input) {
  const list = h("div.ac", { popover: "manual", role: "listbox", "aria-label": "Öneriler" }); let items = [], sel = 0, turn = 0, timer;
  const close = () => { turn++; clearTimeout(timer); items = []; if (list.matches(":popover-open")) list.hidePopover(); };
  const mark = i => { sel = (i + items.length) % items.length; [...list.children].forEach((c, n) => c.setAttribute("aria-selected", String(n === sel))); };
  const word = () => /(?:^|[\s(])([@#])([\p{L}\p{N}_.]*)$/u.exec(input.value.slice(0, input.selectionStart));
  const take = i => { const m = word(), end = input.selectionStart; if (m) { input.setRangeText(`${items[i].text} `, end - m[2].length - 1, end, "end"); input.dispatchEvent(new Event("input", { bubbles: true })); } close(); input.focus(); };
  const draw = found => {
    if (!found.length || document.activeElement !== input) return close();
    items = found; fill(list, found.map((x, i) => h("button.ac-item", { type: "button", role: "option", tabIndex: -1, onpointerdown: e => { e.preventDefault(); take(i); }, onpointermove: () => mark(i) }, x.node, h("b.ellipsis", null, x.title), h("span.ellipsis", null, x.hint))));
    if (!list.matches(":popover-open")) list.showPopover();
    const r = input.getBoundingClientRect(), high = list.offsetHeight, below = r.bottom + 6 + high < innerHeight; // kutu en üst katmandadır, ekran pikseliyle yerleşir
    Object.assign(list.style, { left: `${Math.max(8, r.left)}px`, width: `${Math.min(r.width, 360)}px`, top: `${below ? r.bottom + 6 : Math.max(8, r.top - high - 6)}px` }); mark(0);
  };
  const person = u => ({ id: u.id, node: avatar(u, 26), title: u.name, hint: `@${u.username}`, text: `@${u.username}` });
  input.addEventListener("input", () => {
    const m = word(), mine = ++turn; clearTimeout(timer); if (!m) return close();
    if (m[1] === "#") { timer = setTimeout(() => api.get("/akis/etiketler", { q: m[2] }).then(all => mine === turn && draw(all.slice(0, 6).map(t => ({ node: icon("hash", 18), title: t.label, hint: `${t.people} kişi`, text: `#${t.label}` })))).catch(() => {}), 180); return; }
    const q = fold(m[2]), near = [...S.relations].filter(([, r]) => r.kind === "friend").map(([id]) => user(id)).filter(u => fold(u.name).includes(q) || u.username.toLowerCase().startsWith(q)).slice(0, 6).map(person);
    draw(near);
    if (/^[a-z0-9_.]{2,24}$/i.test(m[2]) && near.length < 6) { const now = turn; timer = setTimeout(() => api.get("/users/find", { q: m[2] }).then(all => now === turn && draw([...near, ...all.filter(u => !near.some(n => n.id === u.id)).map(person)].slice(0, 6))).catch(() => {}), 220); }
  });
  input.addEventListener("keydown", e => {
    if (!items.length) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") mark(sel + (e.key === "ArrowDown" ? 1 : -1)); else if (e.key === "Enter" && !e.ctrlKey && !e.metaKey || e.key === "Tab") take(sel); else if (e.key === "Escape") close(); else return;
    e.preventDefault(); e.stopImmediatePropagation();
  });
  input.addEventListener("blur", () => setTimeout(close, 120));
  return list;
}

const fresh = () => ({ text: "", files: [], visibility: "friends", poll: null });
const keyOf = () => `scord_akis_taslak_${S.me.id}`;
let draft = null, owner = 0; // görünüm değişse de taslak kaybolmaz; yazı sayfa yenilense de durur
function kept() {
  if (!draft || owner !== S.me.id) { owner = S.me.id; draft = fresh(); try { const d = JSON.parse(localStorage.getItem(keyOf())); if (d) { draft.text = String(d.text || ""); if (VISIBILITY[d.visibility]) draft.visibility = d.visibility; draft.poll = d.poll || null; } } catch { /* bozuk taslak yok sayılır */ } }
  return draft;
}

/** quote: alıntılanan gönderi, link: gündem öğesi. Bunlardan biri varsa ana taslağa dokunulmaz. */
export function postComposer({ quote, link, onsent } = {}) {
  const side = !!(quote || link), d = side ? fresh() : kept();
  const store = () => { if (side) return; try { if (d.text || d.poll) localStorage.setItem(keyOf(), JSON.stringify({ text: d.text, visibility: d.visibility, poll: d.poll })); else localStorage.removeItem(keyOf()); } catch { /* depo kapalıysa taslak yalnızca bellekte */ } };
  const input = h("textarea", { rows: side ? 3 : 1, maxLength: MAX, value: d.text, placeholder: quote ? "Alıntına bir şey yaz" : link ? "Ne düşünüyorsun?" : "Neler oluyor?", "aria-label": quote ? "Alıntı metni" : link ? "Yorumun" : "Yeni gönderi",
    oninput: () => { d.text = input.value; paint(); store(); }, onpaste: e => { if (e.clipboardData.files.length) { e.preventDefault(); take([...e.clipboardData.files]); } } });
  const list = suggest(input); // Enter önce öneriye gitsin diye kısayoldan önce bağlanır
  input.addEventListener("keydown", e => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); submit.click(); } });
  const thumbs = h("div.pc-media"), pollBox = h("div"), left = h("span.pc-left", { "aria-live": "polite" }), ring = h("i.pc-ring", { "aria-hidden": "true" });
  const send = busy(async () => {
    const media = [];
    for (const f of d.files) media.push(f.url ||= (await api.upload(await api.photo(f.file), p => f.bar.style.setProperty("scale", `${p} 1`))).url);
    const p = await api.post("/posts", { content: input.value, media, visibility: d.visibility, quote: quote?.id, link: link?.id, poll: d.poll && { options: d.poll.options.filter(o => o.trim()), days: d.poll.days } });
    d.files.forEach(f => URL.revokeObjectURL(f.src)); Object.assign(d, { files: [], text: "", poll: null }); input.value = ""; store(); drawThumbs(); drawPoll(); onsent?.(p);
  });
  const submit = button("Paylaş", async e => { el.inert = true; await send(e); el.inert = false; paint(); }, { kind: "primary small" }); // yazmak düğmeyi yeniden açıp ikinci kez göndermesin
  const paint = () => {
    const n = MAX - input.value.length, text = input.value.trim();
    submit.disabled = d.poll ? !text || d.poll.options.filter(o => o.trim()).length < 2 : !text && !d.files.length;
    ring.style.setProperty("--p", `${input.value.length / MAX * 100}%`); ring.hidden = !input.value; left.textContent = n < 200 ? n : ""; left.classList.toggle("low", n < 40); left.setAttribute("aria-label", n < 200 ? `${n} karakter kaldı` : "");
    photo.disabled = !!d.poll; vote.disabled = d.files.length > 0; el.classList.toggle("filled", !submit.disabled);
  };
  const drawThumbs = () => fill(thumbs, d.files.map(f => h("div.pc-thumb", null, f.file.type.startsWith("video/") ? h("video", { src: f.src, muted: true }) : h("img", { src: f.src, alt: f.file.name }), f.bar = h("i.pc-bar", { style: { scale: f.url ? "1 1" : "0 1" } }), iconButton("x", "Kaldır", () => { URL.revokeObjectURL(f.src); d.files.splice(d.files.indexOf(f), 1); drawThumbs(); paint(); }, { class: "small" }))));
  const take = files => {
    if (d.poll) return toast("Ankete fotoğraf ya da video eklenemez.");
    for (const file of files.filter(checkFile)) { if (d.files.length === 4) { toast("Bir gönderiye en fazla 4 dosya ekleyebilirsin."); break; } d.files.push({ file, src: URL.createObjectURL(file) }); }
    drawThumbs(); paint();
  };
  const drawPoll = focus => {
    if (!d.poll) return fill(pollBox);
    const days = select([[1, "1 gün"], [3, "3 gün"], [7, "1 hafta"]], d.poll.days, v => { d.poll.days = +v; store(); }); days.setAttribute("aria-label", "Anket süresi");
    const rows = d.poll.options.map((o, i) => h("div.pc-option", null, h("input.input", { value: o, maxLength: 40, placeholder: i > 1 ? `${i + 1}. seçenek (isteğe bağlı)` : `${i + 1}. seçenek`, "aria-label": `${i + 1}. seçenek`, oninput: e => { d.poll.options[i] = e.target.value; paint(); store(); } }), i > 1 && iconButton("x", "Seçeneği kaldır", () => { d.poll.options.splice(i, 1); drawPoll(); paint(); store(); })));
    fill(pollBox, h("div.pc-poll", null, rows, h("div.row", null, d.poll.options.length < 4 && button("Seçenek ekle", () => { d.poll.options.push(""); drawPoll(d.poll.options.length - 1); store(); }, { kind: "small ghost", icon: "plus" }), h("span.grow"), days, button("Anketi kaldır", () => { d.poll = null; drawPoll(); paint(); store(); input.focus(); }, { kind: "small ghost" }))));
    if (focus !== undefined) pollBox.querySelectorAll("input")[focus]?.focus();
  };
  const photo = iconButton("images", "Fotoğraf ya da video", async () => take(await pickFile("image/*,video/*", true))), vote = iconButton("chart-column", "Anket", () => { if (d.poll) return; d.poll = { options: ["", ""], days: 1 }; drawPoll(0); paint(); store(); });
  const who = h("button.pc-who", { type: "button", "aria-haspopup": "menu", onclick: () => menu(who, [["public", "Herkes", "SCORD'daki herkes görür, yeniden paylaşabilir"], ["friends", "Yalnızca arkadaşlar", "Başka kimse açamaz"]].map(([v, l, hint]) => ({ label: h("span.pc-who-item", null, l, h("small", null, hint)), icon: VISIBILITY[v][0], run: () => { d.visibility = v; store(); drawWho(); } }))) });
  const drawWho = () => { const [ic, l] = VISIBILITY[d.visibility]; fill(who, icon(ic, 16), h("span", null, d.visibility === "friends" ? "Arkadaşlar" : l), icon("chevron-down", 14)); who.dataset.v = d.visibility; who.setAttribute("aria-label", `Kimler görebilir: ${l}`); animate(who, [{ transform: "scale(.96)" }, {}]); };
  const el = h("section.post-new", { class: side ? "side" : "", "aria-label": "Gönderi yaz", ondragover: e => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); el.classList.add("drop"); } }, ondragleave: e => { if (!el.contains(e.relatedTarget)) el.classList.remove("drop"); }, ondrop: e => { e.preventDefault(); el.classList.remove("drop"); take([...e.dataTransfer.files]); } },
    h("div.pc-top", null, avatar(user(S.me.id), 42), input), list, thumbs, pollBox, quote && quoteCard(quote), link && linkCard(link),
    h("div.pc-foot", null, photo, vote, emojiButton(input), h("span.grow"), left, ring, who, submit));
  drawWho(); drawThumbs(); drawPoll(); paint();
  el.focusText = () => input.focus();
  return el;
}

/** Alıntı ya da gündem yorumu penceresi. */
export function composeModal(opts) {
  const box = postComposer({ ...opts, onsent: p => { m.close(); toast("Paylaşıldı.", { kind: "ok", ms: 2200 }); opts.onsent?.(p); } });
  const m = modal({ title: opts.quote ? "Gönderiyi alıntıla" : "Yorumunla paylaş", size: "compose", body: box });
  box.focusText();
}
