// Rol seçme paneli: sohbetteki düğmeli kart ve yöneticinin hazırladığı pencere.
import * as api from "../api.js";
import { PERM, S, can, canSend, channel, on } from "../store.js";
import { busy, button, field, fill, h, icon, iconButton, menu, modal, oops, segmented, select, toast } from "../ui.js";
import { emojiNode } from "../format.js";
import { pickEmoji } from "../emoji.js";
import { assignable } from "./profile.js";
import { openServerSettings } from "./server-settings.js";

const ORDINARY = PERM.SEND | PERM.ATTACH | PERM.CONNECT | PERM.SPEAK | PERM.STREAM | PERM.INVITE; // sunucudaki DEFAULT_PERMS
const safe = r => !(r.perms & ~ORDINARY);
const MAX = 20;

export function roleCard(m) {
  const sid = channel(m.channel_id)?.server_id, el = h("section.role-card");
  const pick = role => busy(async () => {
    const s = S.servers.get(sid), has = s.my_roles.includes(role.id);
    const d = await api[has ? "del" : "put"](`/messages/${m.id}/roles/${role.id}`);
    if (S.servers.has(sid)) S.servers.get(sid).my_roles = d.roles;
    el.update(m);
  });
  el.update = (next = m) => {
    m = next;
    const s = S.servers.get(sid), g = m.meta, focused = el.contains(document.activeElement) && document.activeElement.dataset.role, count = new Map();
    el.setAttribute("aria-label", `Rol seçimi: ${g.title}`);
    for (const x of S.members.get(sid)?.values() || []) x.roles.forEach(r => count.set(r, (count.get(r) || 0) + 1));
    const rows = g.options.map(o => ({ o, r: s?.roles.find(r => r.id === o.role_id) })).filter(x => x.r);
    fill(el, h("header", null, icon("list-checks", 19), h("h3", null, g.title)), g.text && h("p", null, g.text),
      rows.length ? h("div.role-picks", { role: g.multi ? "group" : "radiogroup", "aria-label": g.title }, rows.map(({ o, r }) => h("button.role-opt", { type: "button", role: g.multi ? "checkbox" : "radio", "aria-checked": String(s.my_roles.includes(r.id)), disabled: !safe(r), "data-tip": safe(r) ? null : "Bu role yönetim yetkisi verilmiş, buradan alınamaz.", dataset: { role: r.id }, style: { "--role": r.color || "var(--text-3)" }, onclick: pick(r) },
        h("span.role-face", { "aria-hidden": "true" }, o.emoji ? emojiNode(o.emoji) : h("i")), h("span.grow", null, o.label || r.name), count.has(r.id) && h("small", { "aria-label": `${count.get(r.id)} kişi` }, count.get(r.id)), h("i.role-mark", null, icon("check", 13))))) : h("p.muted", null, "Bu paneldeki roller silinmiş."),
      h("footer", null, h("span", null, g.multi ? "İstediğin kadar seç, bırakmak için yeniden dokun." : "Yalnızca birini seçebilirsin, bırakmak için yeniden dokun."), can(sid, PERM.MANAGE_ROLES) && h("button.linkish", { type: "button", onclick: () => rolePanelModal(sid, { message: m }) }, "Düzenle")));
    if (focused) el.querySelector(`[data-role="${focused}"]`)?.focus({ preventScroll: true });
  };
  el.update();
  return el;
}
on("ready server_refresh server_update members member_update member_remove", () => document.querySelectorAll(".role-card").forEach(c => c.update()));

/** message verilirse var olan paneli düzenler. */
export function rolePanelModal(serverId, { channelId, message } = {}) {
  const s = S.servers.get(serverId), old = message?.meta;
  const free = () => assignable(serverId).filter(r => safe(r) && !(r.perms & ~s.perms));
  if (!free().length && !old) {
    const m = modal({ title: "Rol seçme paneli", size: "small", body: h("p", null, "Önce dağıtılacak bir rol gerekiyor. Rolün seninkinin altında olması ve yönetim yetkisi taşımaması gerekir."), actions: [{ label: "Vazgeç" }, { label: "Rolleri aç", kind: "primary", run: () => openServerSettings(serverId, "roller") }] });
    return m;
  }
  const channels = s.channels.filter(canSend);
  let target = channels.some(c => c.id === channelId) ? channelId : channels[0]?.id, multi = old?.multi ?? true;
  let options = old ? old.options.filter(o => s.roles.some(r => r.id === o.role_id)).map(o => ({ ...o })) : [];
  const title = h("input.input", { value: old?.title || "", maxLength: 100, placeholder: "Hangi oyunları oynuyorsun?" }), text = h("textarea.input", { value: old?.text || "", maxLength: 500, rows: 2, placeholder: "Seçtiğin rollere göre haber alırsın." });
  const rows = h("div.role-build"), add = button("Rol ekle", e => {
    const left = free().filter(r => !options.some(o => o.role_id === r.id));
    menu(e.currentTarget, left.length ? [{ title: "Rol seç" }, ...left.map(r => ({ label: r.name, icon: s.channels.some(c => c.view_roles.includes(r.id)) ? "lock" : "shield", hint: s.channels.some(c => c.view_roles.includes(r.id)) ? "Özel kanal açar" : "", run: () => { options.push({ role_id: r.id, label: "", emoji: "" }); draw(); rows.lastChild.querySelector("input").focus(); } }))]
      : [{ title: "Eklenebilecek başka rol yok" }]);
  }, { icon: "plus", kind: "small at-start" });
  function draw() {
    fill(rows, options.map((o, i) => {
      const r = s.roles.find(r => r.id === o.role_id);
      const face = h("button.role-emoji", { type: "button", "aria-label": `${r.name} için emoji seç`, "data-tip": "Emoji seç", onclick: async () => { const v = await pickEmoji(face); if (v) { o.emoji = v; draw(); } } }, o.emoji ? emojiNode(o.emoji) : icon("smile-plus", 18));
      return h("div.role-line", null, face, h("span.role-name.ellipsis", null, h("i.role-dot", { style: { background: r.color || "var(--text-3)" } }), r.name),
        h("input.input", { value: o.label, maxLength: 60, placeholder: "Düğme yazısı (isteğe bağlı)", "aria-label": `${r.name} düğmesinin yazısı`, oninput: e => { o.label = e.target.value; } }),
        iconButton("x", `${r.name} rolünü panelden çıkar`, () => { options.splice(i, 1); draw(); }));
    }));
    add.disabled = options.length >= MAX;
  }
  draw();
  modal({ title: old ? "Rol panelini düzenle" : "Rol seçme paneli", subtitle: "Üyeler mesajdaki düğmelerle kendi rollerini alır.", body: [
    field("Başlık", title), field("Açıklama", text), h("div.field", null, h("span.field-label", null, "Roller"), rows, add),
    h("div.field.role-mode", null, h("span.field-label", null, "Seçim"), segmented([[1, "Birden çok"], [0, "Yalnızca biri"]], +multi, v => { multi = !!v; }, "Seçim türü")),
    !old && field("Kanal", select(channels.map(c => [c.id, `#${c.name}`]), target, v => { target = +v; }))],
  actions: [{ label: "Vazgeç" }, { label: old ? "Kaydet" : "Paneli gönder", kind: "primary", run: async () => {
    if (!title.value.trim() || !options.length) { toast("Bir başlık yaz ve en az bir rol ekle.", { kind: "error" }); return false; }
    const body = { title: title.value, text: text.value, multi, options };
    try { old ? await api.put(`/messages/${message.id}/role-panel`, body) : await api.post(`/channels/${target}/role-panels`, body); } catch (e) { oops(e); return false; }
    toast(old ? "Panel güncellendi." : "Panel gönderildi.", { kind: "ok", ms: 2000 });
  } }] });
  title.focus();
}
