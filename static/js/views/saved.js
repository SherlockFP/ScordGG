// Kaydedilenler sayfası: kaydedilen mesajlar, hatırlatıcılar, zamanlanmış mesajlar. Zaman seçimi ve hatırlatma menüsü de buradadır.
import { touchy } from "../touch.js";
import * as api from "../api.js";
import { S, channel, on } from "../store.js";
import { add, ago, button, busy, confirmBox, empty, field, fill, h, icon, menu, modal, oops, segmented, spinner, timeOf, toast } from "../ui.js";
import { format } from "../format.js";
import { go, registerView } from "../router.js";
import { topbar } from "../shell.js";
import { scene } from "../art.js";
import { atHour, localInput } from "../when.js";
import { goMessage } from "./chat.js";
import { messageEl, summary, updateMessage } from "./message.js";
import { textInput } from "./composer.js";

/** "bugün 20:15", "yarın 09:00", "5 Mart Perşembe 18:00" */
export function whenText(ms) {
  const days = Math.round((new Date(ms).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 864e5);
  return `${["bugün", "yarın"][days] || new Date(ms).toLocaleDateString("tr-TR", { day: "numeric", month: "long", weekday: days < 0 ? undefined : "long", year: days > 300 ? "numeric" : undefined })} ${timeOf(ms)}`;
}
const capital = s => s[0].toLocaleUpperCase("tr") + s.slice(1);

/** Mesajın yerine gider; listeden kaldırılmış birebir sohbeti yeniden açar. */
export async function openSpot({ channel_id, message_id, thread_id, peer }) {
  if (!channel(channel_id) && peer) {
    await api.post("/dms", { user_ids: [peer] });
    for (let i = 0; i < 30 && !channel(channel_id); i++) await new Promise(r => setTimeout(r, 50)); // sohbet, olay kanalından gelir
  }
  if (!channel(channel_id)) throw new Error("Bu sohbete artık erişemiyorsun.");
  goMessage(channel_id, message_id, thread_id);
}

// ── Kaydet ──
export async function toggleSaved(m) {
  const on = !S.saved.has(m.id);
  try {
    await api[on ? "put" : "del"](`/messages/${m.id}/save`);
    toast(on ? "Mesaj kaydedildi." : "Kayıt kaldırıldı.", { kind: "ok", ms: 3000, action: on ? { label: "Kaydedilenler", run: () => go("kaydedilenler") } : null });
  } catch (e) { oops(e); }
}

// ── Zaman seçimi ──
/** Pencere: tarih, saat ve istenirse bir metin → {at, text} | null. note: metin alanının etiketi. */
export function askTime({ title, ok, at = Date.now() + 36e5, note, text = "", required = false }) {
  return new Promise(resolve => {
    let result = null;
    const time = h("input.input", { type: "datetime-local", value: localInput(at), min: localInput(Date.now()), max: localInput(Date.now() + 365 * 864e5), required: true });
    const input = note && h("input.input", { value: text, maxLength: 200, placeholder: required ? "Neyi hatırlatalım?" : "" });
    const m = modal({ title, size: "small", onclose: () => resolve(result), body: [note && field(note, input), field("Zaman", time)], actions: [{ label: "Vazgeç" }, { label: ok, kind: "primary", run: () => {
      const v = +new Date(time.value);
      if (required && !input.value.trim()) { input.focus(); toast("Neyi hatırlatalım? Kısa bir not yaz.", { kind: "error" }); return false; }
      if (!(v > Date.now())) { time.focus(); toast("Gelecekte bir zaman seç.", { kind: "error" }); return false; }
      result = { at: v, text: input ? input.value.trim() : "" };
    } }] });
    m.el.addEventListener("keydown", e => { if (e.key === "Enter" && e.target.matches("input")) { e.preventDefault(); m.el.querySelector("footer .primary").click(); } });
    (required && !text ? input : time).focus();
  });
}
/** Hazır seçenekli menü. presets: [[etiket, ms]]; run(ms), other(): kendi zamanını seçmek isteyen için. */
function timeMenu(anchor, title, presets, run, other, opts) {
  menu(anchor, [...opts?.first || [], { title }, ...presets.map(([label, at]) => ({ label, hint: /\d:\d/.test(label) ? "" : timeOf(at), run: () => run(at) })), { label: "Başka bir zaman…", icon: "calendar", run: other }], opts);
}

// ── Hatırlatıcılar ──
async function remind(body) {
  try {
    const r = await api.post("/reminders", body);
    toast(`Hatırlatıcı kuruldu: ${whenText(r.at)}.`, { kind: "ok", action: { label: "Vazgeç", run: () => api.del(`/reminders/${r.id}`).catch(oops) } });
  } catch (e) { oops(e); }
}
export const remindMenu = (anchor, m) => timeMenu(anchor, "Bana hatırlat", [["20 dakika sonra", Date.now() + 12e5], ["1 saat sonra", Date.now() + 36e5], ["Yarın 09:00", atHour(9, 1)]],
  at => remind({ at, message_id: m.id }), async () => { const r = await askTime({ title: "Bana hatırlat", ok: "Hatırlat", note: "Not (isteğe bağlı)" }); if (r) remind({ ...r, message_id: m.id }); });
/** /hatirlat komutu ve "Yeni hatırlatıcı": zaman ya da not eksikse pencere sorar. */
export async function remindText(parsed, text) {
  const r = parsed?.rest ? { at: parsed.at, text: parsed.rest.slice(0, 200) } : await askTime({ title: "Yeni hatırlatıcı", ok: "Hatırlat", note: "Not", text: (text || "").slice(0, 200), at: parsed?.at, required: true });
  if (r) await remind(r);
  return !!r;
}

// ── Zamanlama ──
/** Mesajı ne zaman göndereceğini sorar; run(ms). */
export function scheduleMenu(anchor, run, first) {
  const evening = atHour(20);
  timeMenu(anchor, "Mesajı zamanla", [["1 saat sonra", Date.now() + 36e5], ...(evening > Date.now() + 36e5 ? [["Bu akşam 20:00", evening]] : []), ["Yarın 09:00", atHour(9, 1)]],
    run, async () => { const r = await askTime({ title: "Mesajı zamanla", ok: "Zamanla" }); if (r) run(r.at); }, { side: "top", first });
}
function editScheduled(s) {
  const time = h("input.input", { type: "datetime-local", value: localInput(Math.max(s.at, Date.now() + 6e5)), min: localInput(Date.now()), required: true });
  const save = async () => {
    const at = +new Date(time.value), content = text.value().trim();
    if (!(at > Date.now())) { time.focus(); toast("Gelecekte bir zaman seç.", { kind: "error" }); return false; }
    if (!content && !s.attachments.length) { text.focus(); toast("Mesaj boş olamaz.", { kind: "error" }); return false; }
    try { await api.patch(`/scheduled/${s.id}`, { content, at }); } catch (e) { oops(e); return false; }
  };
  const text = textInput(s.channel_id, { value: s.content, label: "Mesaj" });
  modal({ title: "Zamanlanmış mesajı düzenle", subtitle: s.where, onclose: text.destroy, actions: [{ label: "Vazgeç" }, { label: "Kaydet", kind: "primary", run: save }],
    body: [h("div.field", null, h("span.field-label", null, "Mesaj"), h("div.kept-edit", null, text.el)), s.attachments.length > 0 && files(s), field("Zaman", time)] });
  text.focus(true);
}
const files = s => h("div.kept-files", null, s.attachments.map(a => h("span.chip", null, icon(a.type.startsWith("image/") ? "image" : a.type.startsWith("video/") ? "video" : "file", 14), h("span.ellipsis", null, a.name))));

// ── Sayfa ──
const TABS = [["", "Mesajlar", "bookmark"], ["hatirlaticilar", "Hatırlatıcılar", "alarm-clock"], ["zamanlanmis", "Zamanlanmış", "calendar-clock"]];
const small = { kind: "small ghost" };

function messagesTab(box) {
  const q = h("input.input", { type: "search", placeholder: "Kaydettiklerinde ara", "aria-label": "Kaydettiklerinde ara", maxLength: 200 }), list = h("div.kept-list"), tail = h("div");
  let turn = 0, timer, last;
  const card = i => {
    const m = i.message, view = messageEl(m, { preview: true });
    const el = h("article.kept-card", { "data-message": m.id }, h("header", null, icon(i.server_id ? "hash" : "message-circle", 14), h("b.ellipsis", null, i.where.replace(/^#/, "")), h("span.grow"), h("small", null, `${ago(i.saved_at)} kaydedildi`.replace(/^(\d+ (?:dk|sa|gün)) /, "$1 önce "))), view,
      h("footer", null, button("Mesaja git", () => openSpot({ ...i, message_id: m.id, thread_id: m.thread_id }).catch(oops), small), button("Hatırlat", e => remindMenu(e.currentTarget, m), small), button("Kaldır", busy(() => api.del(`/messages/${m.id}/save`)), small)));
    el.view = view; return el;
  };
  async function load(older) {
    const mine = ++turn, text = q.value.trim();
    fill(tail, spinner());
    try {
      const r = await api.get("/saved", { q: text, before: older ? last : null });
      if (mine !== turn) return;
      if (!older) fill(list);
      last = r.items.at(-1)?.id; add(list, r.items.map(card));
      fill(tail, r.more && button("Daha eskiler", () => load(true), { kind: "wide ghost" }));
      none(text);
    } catch (e) { if (mine === turn) fill(tail, empty(scene("hata", 150), "Kaydedilenler açılamadı", e.message, button("Tekrar dene", () => load(older), { kind: "small" }))); }
  }
  function none(text) {
    if (list.children.length || tail.children.length) return;
    fill(tail, text ? empty(scene("arama-yok", 160), "Sonuç yok", "Daha kısa ya da farklı bir kelime dene.") : empty(scene("bos-kanal", 180), "Henüz bir şey kaydetmedin", "Sonra dönmek istediğin mesajın menüsünden Kaydet'i seç. Burayı yalnızca sen görürsün."));
  }
  q.oninput = () => { clearTimeout(timer); timer = setTimeout(load, 250); };
  add(box, h("div.kept-search", null, icon("search", 17), q), list, tail); load();
  const drop = id => { const e = list.querySelector(`[data-message="${id}"]`); if (e) { e.remove(); none(q.value.trim()); } };
  const offs = [on("saved", d => d.saved ? load() : drop(d.message_id)), on("message_delete", d => drop(d.id)), on("message_update", m => { const e = list.querySelector(`[data-message="${m.id}"]`); if (e) updateMessage(e.view, m); })];
  return () => { turn++; clearTimeout(timer); offs.forEach(f => f()); };
}

const row = (cls, ic, at, sub, body, ...acts) => h("article.kept-card.kept-row", { class: cls }, h("header", null, icon(ic, 15), h("b", null, capital(whenText(at))), sub && h("small.ellipsis", null, sub)), body, h("footer", null, acts));
function remindersTab(box) {
  const list = h("div.kept-list");
  const draw = () => fill(list, S.reminders.length ? S.reminders.map(r => row("", "alarm-clock", r.at, r.where,
    h("div.kept-text", null, r.text && h("p", null, r.text), r.message ? h("p", { class: r.text ? "muted" : "" }, `${r.message.author.name}: ${summary(r.message)}`) : r.about && h("p.muted", null, "Mesaj silinmiş ya da artık erişemiyorsun.")),
    r.message && button("Mesaja git", () => openSpot({ ...r, message_id: r.message.id, thread_id: r.message.thread_id }).catch(oops), small), button("İptal et", busy(() => api.del(`/reminders/${r.id}`)), small)))
    : empty(scene("bildirim-yok", 170), "Kurulu hatırlatıcı yok", "Bir mesajın menüsünden Bana hatırlat'ı seç ya da sohbete /hatirlat 20 dk çayı kapat yaz."));
  add(box, h("div.kept-bar", null, h("p.muted.grow", null, "Zamanı gelince SCORD kapalı olsa bile bildirimlerinde seni bekler."), button("Yeni hatırlatıcı", () => remindText(), { icon: "plus" })), list); draw();
  return on("reminders", draw);
}
function scheduledTab(box) {
  const list = h("div.kept-list");
  const draw = () => fill(list, S.scheduled.length ? S.scheduled.map(s => row(s.error ? "failed" : "", s.error ? "triangle-alert" : "calendar-clock", s.at, `${s.where}${s.thread_id ? ", konu içinde" : ""}${s.reply ? ", yanıt" : ""}`,
    [s.error && h("p.kept-error", { role: "alert" }, s.error), s.content && h("div.kept-text.msg-text", null, format(s.content, { channelId: s.channel_id })), s.attachments.length > 0 && files(s)],
    button("Düzenle", () => editScheduled(s), small), button("Şimdi gönder", busy(async () => { await api.post(`/scheduled/${s.id}/send`); toast("Mesaj gönderildi.", { kind: "ok" }); }), small),
    button("Sil", async () => { if (await confirmBox({ title: "Zamanlanmış mesaj silinsin mi?", body: "Mesaj gönderilmeyecek ve içindeki dosyalar silinecek.", label: "Sil", danger: true })) api.del(`/scheduled/${s.id}`).catch(oops); }, small)))
    : empty(scene("etkinlik-yok", 170), "Zamanlanmış mesaj yok", `Mesajını yaz, gönder düğmesine ${touchy() ? "" : "sağ tıkla ya da "}basılı tut; istediğin saatte biz gönderelim.`));
  add(box, list); draw();
  return on("scheduled", draw);
}

registerView("saved", (el, route) => {
  const tab = TABS.some(([t]) => t === route.tab) ? route.tab : "", box = h("div.kept");
  add(el, topbar("bookmark", "Kaydedilenler"), h("div.page", null, h("div.page-inner", null, h("div.kept-tabs", null, segmented(TABS, tab, t => go(`kaydedilenler${t && `/${t}`}`), "Liste")), box)));
  return { "": messagesTab, hatirlaticilar: remindersTab, zamanlanmis: scheduledTab }[tab](box);
});
