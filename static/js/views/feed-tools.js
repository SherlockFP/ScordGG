// Akışın yardımcı pencereleri: takip düğmesi, kimler beğendi, sessize alma, rapor, akış ayarları.
import * as api from "../api.js";
import { S, emit, pref, putUser, setPref } from "../store.js";
import { avatar, botTag, button, busy, confirmBox, empty, field, fill, h, icon, iconButton, modal, oops, promptBox, select, spinner, toast, toggle } from "../ui.js";
import { REASONS, reasonText } from "../format.js";
import { ago, fullTime } from "../ui.js";
import { openProfile } from "./profile.js";

export const SOURCE_NAMES = { bluesky: "Bluesky", shiftdelete: "ShiftDelete.Net", evrimagaci: "Evrim Ağacı", vikipedi: "Vikipedi" };

/** Takip etmek arkadaşlıktan bağımsızdır: yalnızca herkese açık gönderileri "Takip" sekmesine getirir. */
export async function setFollow(id, on) {
  const d = await (on ? api.put : api.del)(`/users/${id}/follow`); // sunucu arkadaşlığı, engeli ve botları denetler
  emit("follow", { id, ...d }); return d;
}
export function followButton(id, following, { small = true } = {}) {
  const el = button("", busy(async () => { following = !following; draw(); try { await setFollow(id, following); } catch (e) { following = !following; draw(); throw e; } }), { kind: small ? "small" : "" });
  const draw = () => { fill(el, icon(following ? "check" : "plus", 16), following ? "Takiptesin" : "Takip et"); el.setAttribute("aria-pressed", String(following)); el.dataset.tip = following ? "Takibi bırak" : "Herkese açık gönderileri Takip sekmesine gelsin"; };
  draw(); return el;
}
export const followRow = (u, following, note) => { putUser(u); return h("div.ppl", null, h("button.ppl-open", { type: "button", onclick: e => openProfile(u.id, e.currentTarget) }, avatar(u, 36), h("span.grow", null, h("b.ellipsis", null, u.name, " ", botTag(u)), h("small.ellipsis", null, note || `@${u.username}`))), u.id !== S.me.id && !u.bot && followButton(u.id, following)); };

export function peopleModal(postId, kind) {
  const list = h("div.ppl-list", null, spinner()), liked = kind === "begeni";
  modal({ title: liked ? "Beğenenler" : "Yeniden paylaşanlar", size: "ppl-modal", body: list });
  api.get(`/posts/${postId}/people`, { kind }).then(all => fill(list, all.length ? all.map(x => followRow(x.user, x.following)) : h("p.muted.ppl-none", null, liked ? "Henüz kimse beğenmedi." : "Henüz kimse yeniden paylaşmadı."))).catch(e => fill(list, h("p.muted", null, e.message)));
}

export const muteWord = async () => {
  const value = await promptBox({ title: "Kelime sessize al", body: "Bu kelimeyle başlayan sözcüklerin geçtiği gönderiler akışında ve gündemde görünmez. Yalnızca seni etkiler.", placeholder: "örneğin: dizi adı", max: 40, ok: "Sessize al" });
  if (!value?.trim()) return;
  await api.put("/akis/sessiz", { kind: "kelime", value }); emit("feed_mute"); toast(`“${value.trim()}” akışında sessize alındı.`, { kind: "ok" });
};
export const mutePerson = async u => {
  await api.put("/akis/sessiz", { kind: "kisi", value: String(u.id) }); emit("feed_mute", { person: u.id });
  toast(`${u.name} akışında sessize alındı.`, { kind: "ok", action: { label: "Geri al", run: () => api.del("/akis/sessiz", { kind: "kisi", value: String(u.id) }).then(() => emit("feed_mute")).catch(oops) } });
};

export function reportPost(p, done) {
  let reason = "spam"; const note = h("textarea.input", { maxLength: 500, rows: 3, placeholder: "Eklemek istediğin bir şey varsa yaz" });
  modal({ title: "Gönderiyi raporla", subtitle: `${p.author.name} tarafından paylaşıldı`, body: [field("Neden", select(REASONS, reason, v => { reason = v; })), field("Açıklama (isteğe bağlı)", note),
    h("p.muted", null, "Raporu ve adını site yöneticisi görür, yazana haber verilmez. Gönderi senin akışından hemen kalkar.")],
  actions: [{ label: "Vazgeç" }, { label: "Raporu gönder", kind: "primary", icon: "flag", run: async () => { await api.post(`/posts/${p.id}/report`, { reason, note: note.value }); toast("Raporun kaydedildi, gönderi akışından kaldırıldı.", { kind: "ok" }); done(); } }] });
}

/** Sıralama, gündem kaynakları ve sessize alınanlar. */
export function feedSettings() {
  const muted = h("div.fs-mutes", null, spinner()); let changed = false;
  const off = () => pref("gundemKapali");
  const drop = (kind, value, label) => h("span.chip", null, label, iconButton("x", "Sessizden çıkar", busy(async () => { draw(await api.del("/akis/sessiz", { kind, value })); changed = true; }), { class: "small" }));
  const draw = d => fill(muted, d.words.map(w => drop("kelime", w, w)), d.people.map(u => drop("kisi", String(u.id), h("span.fs-person", null, avatar(u, 20), u.name))), !d.words.length && !d.people.length && h("p.muted", null, "Sessize aldığın kimse ya da kelime yok."));
  const load = () => api.get("/akis/sessiz").then(draw).catch(e => fill(muted, h("p.muted", null, e.message)));
  modal({ title: "Akış ayarları", size: "fs", onclose: () => changed && emit("feed_mute"), body: [
    toggle("Senin için sekmesini tarihe göre sırala", pref("akisSira") === "tarih", v => { setPref("akisSira", v ? "tarih" : "ilgi"); changed = true; }, "Kapalıyken yeni gönderiler yine öndedir, çok etkileştiğin kişiler biraz öne çıkar."),
    h("h3", null, "Gündem kaynakları"), h("div", null, Object.entries(SOURCE_NAMES).map(([id, name]) => toggle(name, !off().includes(id), v => { setPref("gundemKapali", v ? off().filter(x => x !== id) : [...off(), id]); changed = true; }))),
    h("div.fs-head", null, h("h3", null, "Sessize aldıkların"), button("Kelime ekle", () => muteWord().then(load).catch(oops), { kind: "small", icon: "plus" })), muted], actions: [{ label: "Tamam", kind: "primary" }] });
  load();
}

/** Ayarlar > Site yönetimi: raporlanan gönderiler. */
export function postReports(box) {
  const load = () => api.get("/admin/post-reports").then(all => fill(box, all.length ? all.map(r => {
    const settle = remove => busy(async () => { if (remove && !await confirmBox({ title: "Gönderi kaldırılsın mı?", body: "Beğenileri ve yorumlarıyla birlikte kalıcı olarak silinir.", label: "Kaldır", danger: true })) return; await api.post(`/admin/post-reports/${r.id}`, { remove }); load(); });
    return h("article.rp", null, h("header", null, h("span.chip.warn", null, icon("flag", 13), reasonText(r.reason)), h("b.ellipsis", null, r.author.name), h("span.grow"), h("time.muted", { title: fullTime(r.created_at) }, ago(r.created_at))),
      h("p", null, r.content || "Yazısız gönderi"), r.media.length > 0 && h("div.fs-mutes", null, r.media.map(f => h("a", { href: f.url, target: "_blank", rel: "noopener" }, f.name))), h("small", null, `Raporlayan: ${r.reporter.name}${r.note ? `: ${r.note}` : ""}`),
      h("div.row", null, button("Gönderiyi kaldır", settle(true), { kind: "small danger" }), button("Sorun yok", settle(false), { kind: "small" })));
  }) : empty(icon("shield-check", 40), "Bekleyen rapor yok"))).catch(e => fill(box, h("p.muted", null, e.message)));
  fill(box, spinner()); load();
}
