// Mesaj raporlama penceresi, sunucu ayarlarındaki rapor kuyruğu ve üye uyarıları.
import * as api from "../api.js";
import { PERM, S, can, user } from "../store.js";
import { ago, avatar, busy, button, confirmBox, empty, field, fill, fullTime, h, icon, iconButton, modal, oops, segmented, select, spinner, toast } from "../ui.js";
import { format } from "../format.js";
import { goMessage } from "./chat.js";
import { messageEl, summary } from "./message.js";
import { loadError } from "./server-modals.js";

const REASONS = [["spam", "Spam ya da istenmeyen içerik"], ["harassment", "Taciz ya da nefret söylemi"], ["safety", "Güvenlik riski"], ["other", "Diğer"]];
export const reasonText = id => REASONS.find(r => r[0] === id)?.[1] || "Rapor";

/** Başkasının sunucu mesajını yetkililere bildirir. */
export function reportModal(m) {
  let reason = "spam";
  const note = h("textarea.input", { maxLength: 500, rows: 3, placeholder: "Yetkililerin bilmesi gereken bir şey varsa yaz" });
  modal({ title: "Mesajı raporla", subtitle: `${m.author.name}: ${summary(m).slice(0, 90)}`, body: [
    field("Neden", select(REASONS, reason, v => { reason = v; })), field("Açıklama (isteğe bağlı)", note),
    h("p.muted", null, "Sunucunun mesajları yönetebilen yetkilileri raporu ve senin adını görür. Mesajın yazarına haber verilmez.")],
    actions: [{ label: "Vazgeç" }, { label: "Raporu gönder", kind: "primary", icon: "flag", run: async () => {
      await api.post(`/messages/${m.id}/report`, { reason, note: note.value });
      toast("Raporun yetkililere iletildi. Sonuçlanınca bildirim alırsın.", { kind: "ok" });
    } }] });
}

/** Sunucu ayarları > Raporlar. */
export function reports(ctx) {
  let status = "open", before, turn = 0;
  const list = h("div.rp-list", { "aria-live": "polite" }), foot = h("div");
  const none = { open: ["Bekleyen rapor yok", "Üyeler bir mesajı raporladığında burada görürsün."], resolved: ["Çözülen rapor yok", "Çözüldü dediğin raporlar burada durur."], dismissed: ["Geçersiz rapor yok", "Geçersiz saydığın raporlar burada durur."] };
  const settle = (r, next, card) => busy(async () => {
    await api.patch(`/reports/${r.id}`, { status: next });
    card().remove(); if (!list.children.length) blank();
    toast({ resolved: "Rapor çözüldü olarak kapandı.", dismissed: "Rapor geçersiz sayıldı.", open: "Rapor yeniden açıldı." }[next], { kind: "ok", ms: 2200 });
  });
  const blank = () => fill(list, empty(icon("shield-check", 44), ...none[status]));
  function row(r) {
    const m = r.message, el = h("article.rp", null,
      h("header", null, h("span.chip.warn", null, icon("flag", 13), reasonText(r.reason)), r.channel && h("span.muted.ellipsis", null, `#${r.channel}`), h("span.grow"), h("time.muted", { title: fullTime(r.created_at) }, ago(r.created_at))),
      m ? messageEl(m, { preview: true }) : h("div.rp-gone", null, h("small", null, `${r.author.name} yazmıştı, mesaj artık silinmiş`), h("div.msg-text", null, r.content ? format(r.content, { serverId: ctx.id }) : "Metin yoktu.")),
      h("p.rp-by", null, avatar(r.reporter, 22), h("span", null, h("b", null, r.reporter.name), r.note ? `: ${r.note}` : " raporladı")),
      r.by && h("p.muted", { title: fullTime(r.done_at) }, `${r.by.name} ${r.status === "resolved" ? "çözdü" : "geçersiz saydı"}, ${ago(r.done_at)}`),
      h("footer", null,
        m && button("Mesaja git", () => { ctx.close(); goMessage(m.channel_id, m.id, m.thread_id); }, { kind: "small ghost", icon: "arrow-right" }),
        m && button("Mesajı sil", busy(async e => {
          if (!await confirmBox({ title: "Mesaj silinsin mi?", body: m.thread?.count ? "Konusundaki yanıtlar da silinir." : "Mesaj kalıcı olarak silinir, metni raporda kalır.", label: "Sil", danger: true })) return;
          await api.del(`/messages/${m.id}`); const fresh = row({ ...r, message: null, content: m.content }); el.replaceWith(fresh);
        }), { kind: "small ghost danger-text", icon: "trash-2" }),
        r.author.id !== 0 && can(ctx.id, PERM.TIMEOUT) && button("Uyar", () => warnModal(ctx.id, r.author), { kind: "small ghost", icon: "triangle-alert" }),
        h("span.grow"),
        r.status === "open" ? [button("Geçersiz", settle(r, "dismissed", () => el), { kind: "small" }), button("Çözüldü", settle(r, "resolved", () => el), { kind: "small primary", icon: "check" })]
          : button("Yeniden aç", settle(r, "open", () => el), { kind: "small", icon: "undo-2" })));
    return el;
  }
  async function load(more) {
    const mine = ++turn;
    if (!more) { before = undefined; fill(list, spinner()); fill(foot); }
    try {
      const d = await api.get(`/servers/${ctx.id}/reports`, { status, before });
      if (mine !== turn || !ctx.el.isConnected) return;
      if (!more) list.replaceChildren();
      d.items.forEach(r => list.append(row(r)));
      before = d.next; if (!list.children.length) blank();
      fill(foot, before && button("Daha eskiler", () => load(true), { kind: "wide ghost" }));
    } catch (e) { if (mine === turn) fill(more ? foot : list, loadError(e, () => load(more))); }
  }
  fill(ctx.el, segmented([["open", "Bekleyen"], ["resolved", "Çözülen"], ["dismissed", "Geçersiz"]], status, v => { status = v; load(); }, "Rapor durumu"), list, foot);
  let count = ctx.server.reports;
  ctx.on("server_update", d => { if (d.reports > count && status === "open") load(); count = d.reports ?? count; });
  load();
}

/** Üyeye uyarı gönderir, eski uyarılarını listeler. */
export function warnModal(serverId, u) {
  const past = h("div.warn-list", null, spinner()), reason = h("textarea.input", { maxLength: 300, rows: 2, placeholder: "Örneğin: Sohbette hakaret etme" });
  const box = modal({ title: `${u.name} için uyarılar`, subtitle: "Uyarı üyeye bildirim olarak gider ve denetim kaydına yazılır.", size: "small", body: [field("Yeni uyarı", reason), past],
    actions: [{ label: "Kapat" }, { label: "Uyar", kind: "primary", icon: "triangle-alert", run: async () => {
      if (!reason.value.trim()) { reason.focus(); toast("Uyarının sebebini yaz.", { kind: "error" }); return false; }
      await api.post(`/servers/${serverId}/members/${u.id}/warnings`, { reason: reason.value });
      toast(`${user(u.id).name} uyarıldı.`, { kind: "ok" });
    } }] });
  const paint = list => fill(past, h("h3", null, list.length ? `Önceki uyarılar (${list.length})` : "Daha önce uyarılmamış"), list.map(w => h("div.warn-row", null, icon("triangle-alert", 16), h("span.grow", null, w.reason, h("small", { title: fullTime(w.created_at) }, `${w.by.name}, ${ago(w.created_at)}`)),
    u.id !== S.me.id && iconButton("x", "Uyarıyı kaldır", busy(async () => { await api.del(`/warnings/${w.id}`); paint(list.filter(x => x !== w)); }), { class: "small" }))));
  api.get(`/servers/${serverId}/members/${u.id}/warnings`).then(paint).catch(e => { fill(past, h("p.muted", null, e.message)); oops(e); });
  reason.focus();
  return box;
}
