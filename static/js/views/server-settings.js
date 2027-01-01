// Sunucu ayarları penceresi: solda bölümler, sağda içerik, altta kaydedilmemiş değişiklik çubuğu.
import * as api from "../api.js";
import { PERM, S, display, memberOf, on, crowd, named } from "../store.js";
import { loadMembers } from "../socket.js";
import { slide, spot } from "../motion.js";
import { add, avatar, busy, button, confirmBox, copy, dayOf, empty, field, fill, fullTime, h, icon, iconButton, menu, modal, oops, pickFile, popover, promptBox, select, serverIcon, spinner, timeOf, toast, toggle, botTag } from "../ui.js";
import { scene } from "../art.js";
import { openProfile } from "./profile.js";
import { serverCard } from "./discover.js";
import { channelSettings, createChannelModal, createServerFlow, dropFiles, imagePick, inviteModal, loadError, uploadImage } from "./server-modals.js";
import { automod } from "./automod.js";
import { serverSounds } from "../voice/soundboard.js";
import { reports, warnModal } from "./moderation.js";
import { backup } from "./server-backup.js";
import { rolePanelModal } from "./role-panel.js";
import { discord } from "./discord.js";
import { serverThemeField } from "./server-theme.js";
import { miniTheme } from "./theme-studio.js";
export { channelSettings, createChannelModal, createServerFlow, inviteModal };

const num = n => n.toLocaleString("tr-TR");
const fold = v => v.toLocaleLowerCase("tr");
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const rankOf = (s, uid, roles) => s.owner_id === uid || uid === S.me.id && S.me.site_admin ? Infinity : Math.max(0, ...s.roles.filter(r => roles.includes(r.id)).map(r => r.position));
const myRank = s => rankOf(s, S.me.id, s.my_roles);
const PEOPLE = PERM.MANAGE_ROLES | PERM.KICK | PERM.BAN | PERM.TIMEOUT | PERM.MANAGE_SERVER;

// [anahtar, ad, simge, görme koşulu, çizici]
const SECTIONS = [
  ["genel", "Genel", "settings", s => s.perms & PERM.MANAGE_SERVER, general],
  ["roller", "Roller", "shield", s => s.perms & PERM.MANAGE_ROLES, roles],
  ["uyeler", "Üyeler", "users", s => s.perms & PEOPLE, people],
  ["kanallar", "Kanallar", "hash", s => s.perms & PERM.MANAGE_CHANNELS, channels],
  ["emojiler", "Emoji ve çıkartmalar", "smile", s => s.perms & PERM.MANAGE_SERVER, emojis],
  ["sesler", "Ses ve efektler", "audio-lines", s => s.perms & (PERM.MANAGE_SERVER | PERM.TIMEOUT), serverSounds],
  ["raporlar", "Raporlar", "flag", s => s.perms & PERM.MANAGE_MESSAGES, reports],
  ["yasaklar", "Yasaklar", "ban", s => s.perms & PERM.BAN, ctx => { bans(ctx); ctx.on("member_remove", () => bans(ctx)); }],
  ["koruma", "Otomatik koruma", "shield-check", s => s.perms & PERM.MANAGE_SERVER, automod],
  ["discord", "Discord köprüsü", "arrow-right-left", s => s.perms & PERM.MANAGE_SERVER, discord],
  ["kayitlar", "Denetim kaydı", "scroll-text", s => s.perms & PERM.MANAGE_SERVER, auditLog],
  ["istatistik", "Bilgiler ve istatistik", "chart-column", () => true, stats],
  ["yedek", "Yedek", "database-backup", s => s.owner_id === S.me.id, backup],
  ["tehlike", "Sahiplik ve silme", "triangle-alert", s => s.owner_id === S.me.id || S.me.site_admin, danger],
];

export function openServerSettings(id, section) {
  if (!S.servers.has(id)) return;
  const nav = h("nav.ss-nav", { "aria-label": "Sunucu ayarları" }), body = h("div.ss-body"), title = h("h2");
  const bar = h("div.ss-save", { hidden: true, role: "status" }, h("span.grow", null, "Kaydedilmemiş değişikliklerin var"),
    button("Sıfırla", () => ctx.dirty?.reset(), { kind: "ghost" }), button("Kaydet", busy(() => ctx.dirty?.save()), { kind: "primary" }));
  let offs = [], current = null;
  const ctx = {
    id, el: null, dirty: null,
    get server() { return S.servers.get(id); },
    on: (ev, fn) => offs.push(on(ev, d => { if ((d?.server_id ?? d?.id ?? d) === id) fn(d); })),
    cleanup: fn => offs.push(fn),
    setDirty(d) { ctx.dirty = d; bar.hidden = !d; if (!d) bar.classList.remove("nudge"); },
    /** Kaydedilmemiş değişiklik varken ayrılmayı engeller. */
    blocked() { if (!ctx.dirty) return false; bar.classList.remove("nudge"); void bar.offsetWidth; bar.classList.add("nudge"); return true; },
    close: () => box.close(),
  };
  const allowed = () => SECTIONS.filter(x => x[3](ctx.server));
  function drawNav() {
    fill(nav, h("div.ss-server", null, serverIcon(ctx.server, 34), h("b.ellipsis", null, ctx.server.name)),
      allowed().map(([key, label, ic]) => h("button.side-link", { type: "button", dataset: { key }, class: key === current ? "active" : "", "aria-current": key === current ? "page" : null, onclick: () => show(key) }, icon(ic, 18), h("span", null, label), key === "raporlar" && ctx.server.reports > 0 && h("span.badge", null, ctx.server.reports))));
  }
  function show(key) {
    if (ctx.blocked()) return;
    offs.forEach(f => f()); offs = [];
    const next = allowed().find(x => x[0] === key) || allowed()[0];
    current = next[0]; title.textContent = next[1];
    ctx.el = h("div.ss-page"); fill(body, ctx.el); body.scrollTop = 0;
    next[4](ctx);
    const from = spot(nav.querySelector(".active"), "::after");
    drawNav();
    nav.querySelector(".active").scrollIntoView({ block: "nearest", inline: "center" }); slide(from, nav.querySelector(".active"), "::after");
  }
  const close = () => { if (!ctx.blocked()) box.close(); };
  const watch = [
    on("server_remove", d => { if (d.id === id) { ctx.setDirty(null); box.close(); } }),
    on("server_update server_refresh ready", d => {
      if (d.id !== undefined && d.id !== id) return;
      if (!ctx.server) return box.close();
      drawNav();
      if (!allowed().some(x => x[0] === current)) { ctx.setDirty(null); show(); }
    })];
  const box = modal({ title: "Sunucu ayarları", bare: true, size: "full ss", onclose: () => { offs.forEach(f => f()); watch.forEach(f => f()); },
    body: [nav, h("section.ss-main", null, h("header.ss-head", null, title, iconButton("x", "Kapat", close)), body, bar)] });
  // Esc ve dışarı tıklama da kaydedilmemiş değişikliği sormadan atmasın
  const guard = e => { if (e.target === box.el && ctx.blocked()) { e.preventDefault(); e.stopImmediatePropagation(); } };
  box.el.addEventListener("cancel", guard, true); box.el.addEventListener("pointerdown", guard, true);
  show(section);
}

/** Taslak: read() sunucudaki hali, save(farklar) kaydeder, redraw(taslak) alanları baştan çizer. */
export function draftOf(ctx, read, save, redraw) {
  let base = read(), draft = structuredClone(base);
  const diff = () => Object.fromEntries(Object.entries(draft).filter(([k, v]) => !same(v, base[k])));
  const sync = () => ctx.setDirty(Object.keys(diff()).length ? form : null);
  const reset = () => { base = read(); draft = structuredClone(base); redraw(draft); sync(); };
  const form = {
    set(k, v) { draft[k] = v; sync(); }, reset,
    async save() { await save(diff()); base = structuredClone(draft); sync(); toast("Değişiklikler kaydedildi.", { kind: "ok", ms: 1600 }); },
    /** Sunucudan yeni hal gelince: kullanıcının dokunmadığı alanlar güncellenir. */
    refresh() { const next = read(); if (same(next, base)) return; const mine = diff(); base = next; Object.assign(draft, structuredClone(base), mine); if (!Object.keys(mine).length) redraw(draft); sync(); },
  };
  redraw(draft);
  return form;
}

// ── Genel ──
function general(ctx) {
  const read = () => { const { name, icon, banner, description, public: open, welcome, welcome_channel } = ctx.server; return { name, icon, banner, description, public: open, welcome, welcome_channel }; };
  const preview = h("div.ss-preview", { inert: true }), themeBox = serverThemeField(ctx, miniTheme);
  let d;
  const paint = () => fill(preview, serverCard({ ...ctx.server, ...d, online: null }));
  const form = draftOf(ctx, read, diff => api.patch(`/servers/${ctx.id}`, diff), draft => {
    d = draft;
    const text = (key, tag, props) => h(tag, { value: d[key], ...props, oninput: e => { form.set(key, e.target.value); paint(); } });
    const pics = h("div.ss-pics", null,
      imagePick("Kapak görseli seç", d.banner, { ready: "kapak", max: 1280, class: "wide", onchange: v => { form.set("banner", v); paint(); }, draw: url => url ? h("img", { src: url, alt: "" }) : h("span.img-empty", null, icon("image", 20), "Kapak ekle") }),
      imagePick("Sunucu simgesi seç", d.icon, { ready: "sunucu", max: 512, class: "round", onchange: v => { form.set("icon", v); paint(); }, draw: url => serverIcon({ ...ctx.server, name: d.name, icon: url }, 76) }));
    const channels = ctx.server.channels.filter(c => c.kind === "text").map(c => [c.id, `#${c.name}`]);
    fill(ctx.el, h("div.ss-cols", null,
      h("div.col", null, pics,
        field("Sunucu adı", text("name", "input.input", { maxLength: 50 })),
        field("Açıklama", text("description", "textarea.input", { maxLength: 300, rows: 3, placeholder: "Burada neler oluyor, kimler gelmeli?" })),
        h("div.srv-boxed", null, toggle("Keşfette göster", d.public, v => { form.set("public", v); }, "Herkes sunucuyu Keşfet sayfasında bulup davetsiz katılabilir.")),
        themeBox,
        h("h3", null, "Karşılama"),
        field("Karşılama kanalı", select([["", "Kapalı"], ...channels], d.welcome_channel ?? "", v => form.set("welcome_channel", v ? +v : null)), "Katılanlar ve yeni etkinlikler bu kanalda duyurulur."),
        field("Karşılama mesajı", text("welcome", "input.input", { maxLength: 300, placeholder: "{ad} sunucuya katıldı." }), "{ad} katılan kişinin, {sunucu} sunucunun adıyla değişir.")),
      h("aside", null, h("span.field-label", null, "Keşfetteki görünümü"), preview)));
    paint();
  });
  ctx.on("server_update server_refresh", form.refresh);
}

// ── Roller ──
const GROUPS = [
  ["Yönetim", [
    ["ADMIN", "Yönetici", "Bütün yetkileri verir ve özel kanalları açar. Yalnızca güvendiğin kişilere ver."],
    ["MANAGE_SERVER", "Sunucuyu yönet", "Ad, görseller, emojiler, davet bağlantısı, takma adlar ve denetim kaydı."],
    ["MANAGE_ROLES", "Rolleri yönet", "Kendi rolünün altındaki rolleri düzenler ve dağıtır."],
    ["MANAGE_CHANNELS", "Kanalları yönet", "Kanal açar, düzenler, sıralar ve siler."],
    ["MANAGE_EVENTS", "Etkinlikleri yönet", "Etkinlik oluşturur, düzenler ve siler."],
    ["INVITE", "Davet et", "Davet bağlantısını görür ve paylaşır."]]],
  ["Üyeler", [
    ["TIMEOUT", "Sustur", "Bir üyenin yazmasını ve konuşmasını geçici olarak kapatır."],
    ["KICK", "At", "Üyeyi çıkarır. Davetle geri dönebilir."],
    ["BAN", "Yasakla", "Üyeyi çıkarır ve geri dönmesini engeller."]]],
  ["Yazı kanalları", [
    ["SEND", "Mesaj gönder", "Yazı kanallarına mesaj yazar, oyun ve anket başlatır."],
    ["ATTACH", "Dosya gönder", "Görsel, video, ses ve dosya paylaşır."],
    ["MENTION_ALL", "Herkese seslen", "@everyone ve @here ile herkese bildirim gönderir."],
    ["MANAGE_MESSAGES", "Mesajları yönet", "Başkalarının mesajlarını siler, sabitler. Yavaş mod uygulanmaz."]]],
  ["Ses kanalları", [
    ["CONNECT", "Bağlan", "Ses kanallarına girer."],
    ["SPEAK", "Konuş", "Mikrofonunu açabilir."],
    ["STREAM", "Yayın aç", "Kamerasını ve ekranını paylaşır."],
    ["MOVE", "Üyeleri taşı", "Üyeleri başka ses kanalına taşır ya da sesten çıkarır."],
    ["MUSIC", "Müzik kontrolü", "Müzik botunu herkes için yönetir, DJ modunu açar, botu çıkarır. Üyeleri taşıma yetkisi olanlar da yapabilir."]]],
];
const COLORS = ["", "#f0605a", "#ff8a4c", "#f5a524", "#a3c955", "#3fb984", "#2fbfa7", "#45c4d6", "#5aa9f0", "#7c83ff", "#a978f5", "#e36bb8", "#a8adb8"];
const roleDot = r => h("i.srv-role-dot", { style: { background: r.color || "var(--text-3)" } });

/** Liste değişirken öğeleri eski yerlerinden kaydırır. */
function flip(list, change) {
  const old = new Map([...list.children].map(c => [c.dataset.id, c.offsetTop]));
  change();
  if (!+getComputedStyle(document.documentElement).getPropertyValue("--speed")) return;
  for (const c of list.children) { const d = old.get(c.dataset.id) - c.offsetTop; if (d) c.animate([{ translate: `0 ${d}px` }, { translate: "0 0" }], { duration: 260, easing: "cubic-bezier(.2,.8,.2,1)" }); }
}
const personRow = (u, serverId, ...right) => h("div.sel-row", null, avatar(u, 34, { status: true }), h("span.grow", null, h("b.ellipsis", { style: { color: display(u, serverId).color } }, display(u, serverId).name), h("small.ellipsis", null, `@${u.username}`)), right);

function roles(ctx) {
  let picked = null, tab = "yetki", form = null, dragged = null, order = null;
  const list = h("div.role-list", { role: "list" }), editor = h("div.role-editor"), count = new Map();
  const wrap = h("div.ss-roles", null, h("div.role-side", null, button("Rol oluştur", busy(async () => {
    if (ctx.blocked()) return;
    const r = await api.post(`/servers/${ctx.id}/roles`, { name: "Yeni rol", color: "", perms: 0, hoist: false });
    if (!ctx.server.roles.some(x => x.id === r.id)) { picked = r.id; form = null; return; } // server_update gelince açılır
    pick(r.id);
  }), { icon: "plus", kind: "wide" }), button("Rol seçme paneli", () => { if (!ctx.blocked()) rolePanelModal(ctx.id); }, { icon: "list-checks", kind: "wide", "data-tip": "Üyeler rollerini bir mesajdan kendileri alsın" }), h("p.muted", null, "Üstteki rol alttakileri yönetir. Sürükleyerek ya da oklarla sırala."), list), editor);
  add(ctx.el, wrap);
  const all = () => order ? order.map(id => ctx.server.roles.find(r => r.id === id)).filter(Boolean) : ctx.server.roles.filter(r => !r.is_default);
  const editable = r => r.position < myRank(ctx.server);

  async function reorder(ids) {
    order = ids; drawList();
    try { await api.put(`/servers/${ctx.id}/roles/order`, { ids }); } catch (e) { oops(e); }
    order = null; drawList();
  }
  const move = (id, to) => { const ids = all().map(r => r.id).filter(x => x !== id); ids.splice(to, 0, id); return reorder(ids); };

  function drawList() {
    count.clear();
    for (const m of S.members.get(ctx.id)?.values() || []) m.roles.forEach(r => count.set(r, (count.get(r) || 0) + 1));
    flip(list, () => fill(list, [...all(), ctx.server.roles.find(r => r.is_default)].map(r => {
      const free = editable(r) && !r.is_default;
      const row = h("div.role-row", { role: "listitem", dataset: { id: r.id }, class: r.id === picked ? "active" : "", draggable: free },
        h("button.role-pick", { type: "button", "aria-current": r.id === picked ? "true" : null, onclick: () => pick(r.id) }, icon(free ? "grip-vertical" : r.is_default ? "users" : "lock", 15), roleDot(r), h("span.grow.ellipsis", null, r.is_default ? "Herkes" : r.name), h("small", null, r.is_default ? ctx.server.member_count : count.get(r.id) || 0)));
      row.ondragstart = e => { dragged = r.id; e.dataTransfer.effectAllowed = "move"; };
      row.ondragend = () => { dragged = null; };
      row.ondragover = e => { if (dragged && dragged !== r.id && (free || r.is_default)) { e.preventDefault(); row.classList.add("drop-before"); } };
      row.ondragleave = () => row.classList.remove("drop-before");
      row.ondrop = e => { e.preventDefault(); if (dragged) { const ids = all().map(x => x.id), from = ids.indexOf(dragged), to = r.is_default ? ids.length : ids.indexOf(r.id); move(dragged, from < to ? to - 1 : to); } };
      return row;
    })));
    const arrows = editor.querySelectorAll("[data-move]"), ids = all(), at = ids.findIndex(r => r.id === picked);
    arrows.forEach(b => { const to = ids[at + +b.dataset.move]; b.disabled = !to || !editable(to); });
  }
  function pick(id) {
    if (ctx.blocked()) return;
    picked = id; wrap.classList.add("picked"); form = null;
    drawEditor(); drawList();
  }
  function drawEditor() {
    const role = () => ctx.server.roles.find(r => r.id === picked), r0 = role();
    if (!r0) { fill(editor, empty(null, "Bir rol seç", "Rengini, yetkilerini ve üyelerini buradan düzenlersin.")); return; }
    const locked = !editable(r0), page = h("div.role-page"), name = h("h3.ellipsis");
    const tabs = h("div.tabs", { role: "tablist" });
    const drawTabs = () => fill(tabs, [["yetki", "Yetkiler"], !r0.is_default && ["gorunum", "Görünüm"], !r0.is_default && ["uye", `Üyeler (${count.get(picked) || 0})`]].filter(Boolean).map(([k, l]) => h("button", { type: "button", role: "tab", "aria-selected": String(k === tab), onclick: () => { const on = () => tabs.querySelector("[aria-selected=true]"), from = spot(on(), "::after"); tab = k; drawTabs(); slide(from && { ...from, h: on().offsetHeight }, on(), "::after"); drawTab(); } }, l)));
    if (r0.is_default) tab = "yetki";
    fill(editor, h("header.role-head", null, iconButton("arrow-left", "Rol listesi", () => { if (!ctx.blocked()) { wrap.classList.remove("picked"); picked = null; drawEditor(); drawList(); } }, { class: "role-back" }), name,
      !r0.is_default && !locked && [h("span.grow"), iconButton("arrow-up", "Yukarı taşı", () => move(picked, all().findIndex(r => r.id === picked) - 1), { "data-move": -1 }), iconButton("arrow-down", "Aşağı taşı", () => move(picked, all().findIndex(r => r.id === picked) + 1), { "data-move": 1 }),
        iconButton("trash-2", "Rolü sil", async () => {
          if (!await confirmBox({ title: `${role().name} rolü silinsin mi?`, body: `Bu role sahip ${count.get(picked) || 0} kişi rolün yetkilerini kaybeder.`, label: "Rolü sil", danger: true })) return;
          try { ctx.setDirty(null); await api.del(`/roles/${picked}`); } catch (e) { oops(e); }
        })]),
      locked && h("p.ss-note", null, icon("lock", 16), "Bu rol seninkine eşit ya da daha yüksek. Yalnızca görüntüleyebilirsin."), tabs, page);
    let d;
    function drawTab() {
      if (!d) return;
      name.textContent = r0.is_default ? "Herkes" : d.name || "Adsız rol";
      if (tab === "uye") return fill(page, holders());
      if (tab === "gorunum") return fill(page, h("fieldset.role-fields", { disabled: locked },
        field("Rol adı", h("input.input", { value: d.name, maxLength: 32, oninput: e => { form.set("name", e.target.value); name.textContent = e.target.value; } })),
        h("div.field", null, h("span.field-label", null, "Renk"), swatches(d.color, v => form.set("color", v))),
        h("div.srv-boxed", null, toggle("Üye listesinde ayrı göster", d.hoist, v => form.set("hoist", v), "Bu roldekiler üye listesinde kendi başlığı altında toplanır."))));
      const mine = ctx.server.perms;
      fill(page, r0.is_default && h("p.muted", null, "Buradaki yetkiler sunucudaki herkese verilir. Roller bunların üzerine ekler."),
        h("fieldset.role-fields", { disabled: locked }, GROUPS.map(([title, items]) => h("section.srv-boxed", null, h("h4", null, title), items.map(([key, label, text]) => {
          const bit = PERM[key], row = toggle(label, !!(d.perms & bit), v => { form.set("perms", v ? d.perms | bit : d.perms & ~bit); if (bit === PERM.ADMIN) drawTab(); }, text), input = row.querySelector("input");
          if (!(mine & bit)) { input.disabled = true; row.dataset.tip = "Sende olmayan bir yetkiyi değiştiremezsin"; }
          else if (bit !== PERM.ADMIN && d.perms & PERM.ADMIN) { input.disabled = true; input.checked = true; row.dataset.tip = "Yönetici yetkisi bunu zaten içerir"; }
          return row;
        })))));
    }
    function holders() {
      const members = S.members.get(ctx.id), set = (uid, has) => { const m = members.get(uid); return api.patch(`/servers/${ctx.id}/members/${uid}`, { roles: has ? [...m.roles, picked] : m.roles.filter(r => r !== picked) }); };
      if (!members) return spinner();
      const inside = [...members.values()].filter(m => m.roles.includes(picked));
      const can = m => !locked && (m.user.id === S.me.id || myRank(ctx.server) > rankOf(ctx.server, m.user.id, m.roles));
      return [!locked && button("Üye ekle", e => personPicker(e.currentTarget, [...members.values()].filter(m => !m.roles.includes(picked) && can(m)).map(m => m.user), ctx.id, u => set(u.id, true).catch(oops)), { icon: "user-plus", kind: "at-start" }),
        inside.length ? h("div.sel-list", null, inside.slice(0, 200).map(m => personRow(m.user, ctx.id, can(m) && iconButton("x", `${m.user.name} üyesinden rolü al`, busy(() => set(m.user.id, false)), { class: "small" }))), inside.length > 200 && h("p.muted", null, `ve ${inside.length - 200} kişi daha. Üyeler bölümünden role göre süzebilirsin.`))
          : h("p.muted", null, "Bu rolde henüz kimse yok.")];
    }
    form = draftOf(ctx, () => { const r = role() || r0; return { name: r.name, color: r.color, hoist: r.hoist, perms: r.perms }; }, diff => api.patch(`/roles/${picked}`, diff), draft => { d = draft; drawTabs(); drawTab(); });
    ctx.redrawHolders = () => { drawTabs(); if (tab === "uye") drawTab(); };
  }
  ctx.on("server_update server_refresh", d => {
    if (!d.roles) return;
    drawList();
    if (picked && !form) return pick(picked);
    if (picked && !ctx.server.roles.some(r => r.id === picked)) { picked = null; ctx.setDirty(null); wrap.classList.remove("picked"); drawEditor(); drawList(); }
    else form?.refresh();
  });
  ctx.on("member_update member_add member_remove members", () => { drawList(); ctx.redrawHolders?.(); });
  drawEditor(); drawList();
  loadMembers(ctx.id).then(() => { drawList(); ctx.redrawHolders?.(); }).catch(oops);
}
function swatches(value, onchange) {
  const el = h("div.role-swatches", { role: "radiogroup", "aria-label": "Renk" });
  const custom = h("input", { type: "color", value: value || "#7c83ff", "aria-label": "Özel renk", oninput: e => { paint(e.target.value); onchange(e.target.value); } });
  const wrap = h("label.role-swatch.custom", { "data-tip": "Özel renk" }, icon("palette", 16), custom);
  const paint = v => { el.querySelectorAll("button").forEach(b => b.setAttribute("aria-checked", String(b.dataset.value === v))); const own = !COLORS.includes(v); wrap.classList.toggle("on", own); wrap.style.background = own ? v : ""; };
  add(el, COLORS.map(c => h("button.role-swatch", { type: "button", role: "radio", "aria-label": c || "Renksiz", dataset: { value: c }, style: { background: c }, class: c ? "" : "none", onclick: () => { paint(c); onchange(c); } }, icon("check", 15))), wrap);
  paint(value);
  return el;
}
function personPicker(anchor, users, serverId, run) {
  const list = h("div.sel-list"), input = h("input.input", { type: "search", placeholder: "Üye ara", "aria-label": "Üye ara", oninput: () => draw() });
  const draw = () => {
    const q = fold(input.value.trim()), found = users.filter(u => fold(`${display(u, serverId).name} ${u.name} ${u.username}`).includes(q)).slice(0, 30);
    fill(list, found.length ? found.map(u => h("button.sel-button", { type: "button", onclick: () => { p.close(); run(u); } }, personRow(u, serverId))) : h("p.muted.sel-none", null, users.length ? "Kimse bulunamadı." : "Eklenebilecek üye yok."));
  };
  draw();
  const p = popover(anchor, h("div.person-picker", null, input, list));
  input.focus();
}

// ── Üyeler ──
const PAGE = 60;
function people(ctx) {
  let q = "", roleId = "", limit = PAGE, found = [];
  const search = h("input.input", { type: "search", placeholder: "Ad ya da kullanıcı adı ara", "aria-label": "Üye ara", oninput: () => { q = fold(search.value.trim()); limit = PAGE; draw(); } });
  const filter = h("div"), info = h("p.muted", { role: "status" }), list = h("div.member-list"), more = h("div");
  const drawFilter = () => fill(filter, select([["", "Bütün roller"], ...ctx.server.roles.filter(r => !r.is_default).map(r => [r.id, r.name]), ["none", "Rolü olmayanlar"], ["quiet", "Susturulanlar"]], roleId, v => { roleId = v; limit = PAGE; draw(); }));
  add(ctx.el, h("div.ss-filter", null, search, filter), info, list, more);
  const seen = new IntersectionObserver(e => { if (e[0].isIntersecting && limit < found.length) { const from = limit; limit += PAGE; add(list, found.slice(from, limit).map(row)); } }, { rootMargin: "300px" });
  seen.observe(more); ctx.cleanup(() => seen.disconnect());

  function draw() {
    const all = S.members.get(ctx.id);
    if (!all) return fill(list, spinner());
    found = [...all.values()].filter(m => (!q || fold(`${m.nick} ${m.user.name} ${m.user.username}`).includes(q)) &&
      (!roleId || (roleId === "none" ? !m.roles.length : roleId === "quiet" ? m.timeout_until > Date.now() : m.roles.includes(+roleId))));
    info.textContent = q || roleId ? `${num(found.length)} sonuç` : crowd(ctx.server);
    fill(list, found.length ? found.slice(0, limit).map(row) : empty(scene("arama-yok"), "Kimse bulunamadı", "Farklı bir ad ya da rol dene."));
  }
  function row(m) {
    const s = ctx.server, u = m.user, self = u.id === S.me.id, above = !self && myRank(s) > rankOf(s, u.id, m.roles), p = s.perms;
    const mine = s.roles.filter(r => m.roles.includes(r.id)), quiet = m.timeout_until > Date.now();
    const assign = p & PERM.MANAGE_ROLES && (above || self), items = [
      (self || above && p & PERM.MANAGE_SERVER) && { label: "Takma adı değiştir", icon: "pencil", run: () => nickname(m) },
      above && p & PERM.TIMEOUT && (quiet ? { label: "Susturmayı kaldır", icon: "mic", run: () => patch(m, { timeout_minutes: 0 }) } : !mine.some(r => r.perms & PERM.ADMIN) && { label: "Sustur", icon: "timer", run: () => timeoutBox(ctx.id, u) }),
      above && p & PERM.TIMEOUT && { label: "Uyar", icon: "triangle-alert", run: () => warnModal(ctx.id, u) },
      { label: "Kullanıcı adını kopyala", icon: "copy", run: () => copy(u.username) },
      (s.owner_id === S.me.id || S.me.site_admin) && s.owner_id !== u.id && { label: "Sahipliği devret", icon: "crown", run: () => transfer(ctx, u) },
      above && p & (PERM.KICK | PERM.BAN) && "-",
      above && p & PERM.KICK && { label: "Sunucudan at", icon: "user-minus", danger: true, run: () => removeBox(ctx.id, u, false) },
      above && p & PERM.BAN && { label: "Yasakla", icon: "ban", danger: true, run: () => removeBox(ctx.id, u, true) }].filter(Boolean);
    return h("div.member-row", { dataset: { id: u.id } }, avatar(u, 38, { status: true }),
      h("div.member-name", null, h("span", null, h("b.ellipsis", { style: { color: display(u, ctx.id).color } }, m.nick || u.name), botTag(u), s.owner_id === u.id && h("span.srv-crown", { "data-tip": "Sunucunun sahibi" }, icon("crown", 14)), quiet && h("span.chip.warn", { "data-tip": `${fullTime(m.timeout_until)} tarihine kadar` }, icon("timer", 13), "Susturuldu")),
        h("small.ellipsis", null, `@${u.username}${m.nick ? ` (${u.name})` : ""}, ${dayOf(m.joined_at).toLocaleLowerCase("tr")} katıldı`)),
      h("div.member-roles", null, mine.slice(0, 3).map(r => h("span.chip", null, roleDot(r), r.name)), mine.length > 3 && h("span.chip", { "data-tip": mine.slice(3).map(r => r.name).join(", ") }, `+${mine.length - 3}`),
        assign && iconButton("plus", `${u.name} rollerini düzenle`, e => rolePopover(ctx, m, e.currentTarget), { class: "small" })),
      iconButton("ellipsis", `${u.name} işlemleri`, e => menu(e.currentTarget, items)));
  }
  const patch = (m, body) => api.patch(`/servers/${ctx.id}/members/${m.user.id}`, body).catch(oops);
  async function nickname(m) {
    const nick = await promptBox({ title: "Takma ad", label: `${m.user.name} bu sunucuda nasıl görünsün?`, value: m.nick, max: 32, placeholder: m.user.name });
    if (nick !== null && nick !== m.nick) patch(m, { nick });
  }
  ctx.on("member_update", d => {
    const old = list.querySelector(`[data-id="${d.member.user.id}"]`);
    if (old) old.replaceWith(row(d.member));
  });
  ctx.on("members member_add member_remove", draw);
  ctx.on("server_update server_refresh", d => { if (d.roles || d.owner_id) { drawFilter(); draw(); } });
  drawFilter(); draw();
  loadMembers(ctx.id).then(draw).catch(e => fill(list, loadError(e, () => { fill(ctx.el); people(ctx); })));
}
function rolePopover(ctx, m, anchor) {
  const s = ctx.server, uid = m.user.id, top = myRank(s), free = s.roles.filter(r => !r.is_default);
  if (!free.length) return toast("Bu sunucuda henüz rol yok.");
  popover(anchor, h("div.role-pop", null, h("div.menu-title", null, "Roller"), free.map(r => h("label.srv-role-check", { style: { "--role": r.color || "var(--text-3)" } },
    h("input", { type: "checkbox", checked: m.roles.includes(r.id), disabled: r.position >= top || (r.perms & ~s.perms) !== 0, onchange: async e => {
      const now = memberOf(ctx.id, uid)?.roles || [];
      try { await api.patch(`/servers/${ctx.id}/members/${uid}`, { roles: e.target.checked ? [...now, r.id] : now.filter(x => x !== r.id) }); }
      catch (err) { e.target.checked = !e.target.checked; oops(err); }
    } }), h("i"), r.name))), { side: "left" });
}
function timeoutBox(id, u) {
  let minutes = 10;
  const options = [[5, "5 dakika"], [10, "10 dakika"], [60, "1 saat"], [1440, "1 gün"], [10080, "1 hafta"], [40320, "4 hafta"]];
  modal({ title: `${u.name} susturulsun`, size: "small", body: [h("p", null, "Süre dolana kadar yazamaz ve ses kanallarına giremez."),
    h("div.opt-grid", { role: "radiogroup", "aria-label": "Süre" }, options.map(([v, l]) => h("label.opt-tile", null, h("input", { type: "radio", name: "sure", checked: v === minutes, onchange: () => { minutes = v; } }), l)))],
    actions: [{ label: "Vazgeç" }, { label: "Sustur", kind: "primary", run: () => api.patch(`/servers/${id}/members/${u.id}`, { timeout_minutes: minutes }).then(() => {}) }] });
}
function removeBox(id, u, ban) {
  const reason = h("input.input", { maxLength: 300, placeholder: "İsteğe bağlı, denetim kaydında görünür" });
  modal({ title: ban ? `${u.name} yasaklansın mı?` : `${u.name} atılsın mı?`, size: "small", body: [h("p", null, ban ? "Sunucudan çıkarılır ve yasağı kaldırana kadar geri dönemez." : "Sunucudan çıkarılır. Yeni bir davetle geri dönebilir."), field("Sebep", reason)],
    actions: [{ label: "Vazgeç" }, { label: ban ? "Yasakla" : "At", kind: "danger", run: async () => {
      if (ban) await api.put(`/servers/${id}/bans/${u.id}`, { reason: reason.value }); else await api.del(`/servers/${id}/members/${u.id}?reason=${encodeURIComponent(reason.value)}`);
      toast(ban ? `${u.name} yasaklandı.` : `${u.name} sunucudan atıldı.`, { kind: "ok" });
    } }] });
}
async function transfer(ctx, u) {
  if (!await confirmBox({ title: "Sahiplik devredilsin mi?", body: `${ctx.server.name} sunucusunun yeni sahibi ${u.name} olur. Bunu senden geri yalnızca o alabilir.`, label: "Devret", danger: true })) return;
  try { await api.post(`/servers/${ctx.id}/owner`, { user_id: u.id }); toast(`Sunucunun yeni sahibi ${u.name}.`, { kind: "ok" }); } catch (e) { oops(e); }
}

// ── Kanallar ──
function channels(ctx) {
  const list = h("div.ch-list");
  add(ctx.el, h("div.row", null, button("Yazı kanalı", () => createChannelModal(ctx.id, "", "text"), { icon: "plus" }), button("Ses kanalı", () => createChannelModal(ctx.id, "", "voice"), { icon: "plus" })),
    h("p.muted", null, "Oklarla sırala ya da kenar çubuğunda sürükle. Konu, izinler ve yavaş mod dişli simgesindedir."), list,
    ctx.server.perms & PERM.MANAGE_SERVER && h("div.srv-boxed", null, toggle("Kilitli kanalların adı görünsün", ctx.server.show_locked, v => api.put(`/servers/${ctx.id}/locked`, { show: v }).catch(oops), "Üyeler giremedikleri kanalların yalnızca adını kilit simgesiyle görür. Mesajlar, konu, kimlerin orada olduğu ve yeni mesaj gelip gelmediği görünmez. Kapalıyken bu kanalların varlığı hiç belli olmaz.")));
  const move = busy(async e => {
    const b = e.currentTarget, id = +b.closest("[data-id]").dataset.id, all = groups().flat(), i = all.findIndex(c => c.id === id), to = i + +b.dataset.move;
    const other = all[to], next = all.map(c => ({ id: c.id, category: c.category }));
    if (other.category === all[i].category) [next[i], next[to]] = [next[to], next[i]]; else next[i].category = other.category; // kategori sınırında komşu kategoriye geçer
    await api.put(`/servers/${ctx.id}/channels/order`, { items: next });
  });
  const groups = () => { const g = new Map(); for (const c of ctx.server.channels) (g.get(c.category) || g.set(c.category, []).get(c.category)).push(c); return [...g.values()]; };
  function draw() {
    const all = groups().flat(), had = document.activeElement?.closest?.(".ch-row") && [document.activeElement.closest(".ch-row").dataset.id, document.activeElement.dataset.move];
    fill(list, all.length ? groups().map(g => [h("h3", null, g[0].category || "Kategorisiz"), g.map(c => { const i = all.indexOf(c); return h("div.ch-row", { dataset: { id: c.id } }, icon(c.kind === "voice" ? "volume-2" : c.view_roles.length ? "lock" : c.send_roles.length ? "megaphone" : "hash", 18),
      h("span.grow", null, h("b.ellipsis", null, c.name), c.topic && h("small.ellipsis", null, c.topic)),
      h("span.ch-tools", null, iconButton("arrow-up", `${c.name}: yukarı taşı`, move, { "data-move": -1, disabled: i === 0, class: "small" }), iconButton("arrow-down", `${c.name}: aşağı taşı`, move, { "data-move": 1, disabled: i === all.length - 1, class: "small" }),
      iconButton("pencil", `${c.name}: yeniden adlandır`, async () => { const name = await promptBox({ title: "Kanalı yeniden adlandır", label: "Kanal adı", value: c.name, max: 40 }); if (name && name !== c.name) api.patch(`/channels/${c.id}`, { name }).catch(oops); }, { class: "small" }),
      iconButton("settings", `${c.name} ayarları`, () => channelSettings(c.id), { class: "small" }),
      iconButton("trash-2", `${c.name} kanalını sil`, async () => { if (await confirmBox({ title: `${c.name} silinsin mi?`, body: "Kanal ve içindeki bütün mesajlar kalıcı olarak silinir.", label: "Kanalı sil", danger: true })) api.del(`/channels/${c.id}`).catch(oops); }, { class: "small" }))); })])
      : h("p.muted", null, "Bu sunucuda henüz kanal yok."));
    if (had) { const r = list.querySelector(`[data-id="${had[0]}"]`); (r?.querySelector(`[data-move="${had[1]}"]:not(:disabled)`) || r?.querySelector("button:not(:disabled)"))?.focus(); }
  }
  for (const ev of ["channel_create", "channel_update", "channel_delete", "channels_order", "server_refresh"]) ctx.on(ev, draw);
  draw();
}

// ── Çıkartmalar ──
const STICKER_MAX = 30;
function stickerSection(ctx) {
  const info = h("p.muted", { role: "status" }), grid = h("div.sticker-manage");
  const draw = () => {
    const list = ctx.server.stickers || []; info.textContent = `${list.length}/${STICKER_MAX} çıkartma. Üyeler özel mesajda ve başka sunucularda da kullanabilir. Hareketli GIF olur.`;
    fill(grid, list.map(x => h("figure.emoji-card.big", null, h("img", { src: x.url, alt: "", loading: "lazy" }), h("figcaption.ellipsis", null, x.name), iconButton("trash-2", `${x.name} çıkartmasını sil`, async () => { if (await confirmBox({ title: `${x.name} silinsin mi?`, body: "Eski mesajlarda çıkartmanın yerine kısa bir not görünür.", label: "Sil", danger: true })) api.del(`/stickers/${x.id}`).catch(oops); }, { class: "small" }))));
  };
  const more = button("Çıkartma ekle", busy(async () => {
    for (const file of (await pickFile("image/png,image/jpeg,image/webp,image/gif", true)).slice(0, STICKER_MAX)) await api.post(`/servers/${ctx.id}/stickers`, { name: file.name.replace(/\.[^.]+$/, "").slice(0, 24) || "Çıkartma", url: await uploadImage(file, 320) });
  }), { icon: "plus" });
  ctx.on("server_update server_refresh", draw); draw();
  return h("section.ss-stickers", null, h("h3", null, "Çıkartmalar"), info, h("div.row", null, more), grid);
}

// ── Emojiler ──
const EMOJI_MAX = 50;
const emojiName = file => (file.toLocaleLowerCase("tr").replace(/\.[^.]+$/, "").replace(/[çğışöü]/g, c => ({ ç: "c", ğ: "g", ı: "i", ş: "s", ö: "o", ü: "u" })[c]).normalize("NFD").replace(/[^a-z0-9_]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 24) || "emoji").padEnd(2, "_");
function emojis(ctx) {
  let staged = [];
  const info = h("p.muted", { role: "status" }), stage = h("div.emoji-stage"), grid = h("div.emoji-grid");
  const zone = h("button.emoji-drop", { type: "button", onclick: async () => choose(await pickFile("image/png,image/jpeg,image/webp,image/gif", true)) }, icon("upload", 22), h("b", null, "Görselleri seç ya da buraya bırak"), h("small", null, "PNG, JPG, WebP ya da GIF. Kare görseller en iyi sonucu verir."));
  dropFiles(zone, choose);
  add(ctx.el, info, zone, stage, grid, stickerSection(ctx));
  const drop = x => { URL.revokeObjectURL(x.url); staged = staged.filter(y => y !== x); };
  ctx.cleanup(() => staged.forEach(x => URL.revokeObjectURL(x.url)));
  function choose(files) {
    const room = EMOJI_MAX - ctx.server.emojis.length - staged.length, used = new Set([...ctx.server.emojis, ...staged].map(e => e.name));
    const ok = files.filter(f => /^image\//.test(f.type));
    if (ok.length > room) toast(`En fazla ${EMOJI_MAX} emoji eklenebilir. ${Math.max(0, room)} yer kaldı.`, { kind: "error" });
    for (const file of ok.slice(0, Math.max(0, room))) {
      const base = emojiName(file.name); let name = base;
      for (let i = 2; used.has(name); i++) name = base.slice(0, 21) + i;
      used.add(name); staged.push({ file, name, url: URL.createObjectURL(file) });
    }
    drawStage();
  }
  function drawStage() {
    fill(stage, staged.length ? [h("h3", null, "Eklenecekler"), staged.map(x => h("div.stage-row", null, h("img", { src: x.url, alt: "" }),
      h("input.input", { value: x.name, maxLength: 24, "aria-label": "Emoji adı", spellcheck: false, oninput: e => { x.name = e.target.value = e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, "_"); } }), x.error && h("small.sel-error", null, x.error), iconButton("x", "Vazgeç", () => { drop(x); drawStage(); }))),
      h("div.row", null, button(`${staged.length} emojiyi ekle`, busy(upload), { kind: "primary", icon: "upload" }), button("Temizle", () => { staged.forEach(drop); drawStage(); }, { kind: "ghost" }))] : null);
  }
  async function upload() {
    for (const x of [...staged]) {
      try { await api.post(`/servers/${ctx.id}/emojis`, { name: x.name, url: x.uploaded ||= await uploadImage(x.file, 128) }); drop(x); }
      catch (e) { x.error = e.message; }
    }
    drawStage();
  }
  function draw() {
    const list = ctx.server.emojis;
    info.textContent = list.length ? `${list.length}/${EMOJI_MAX} emoji. Mesajda :ad: yazarak ya da emoji seçiciden kullanılır.` : `Bu sunucunun henüz emojisi yok. ${EMOJI_MAX} taneye kadar ekleyebilirsin.`;
    fill(grid, list.map(e => h("figure.emoji-card", null, h("img", { src: e.url, alt: "", loading: "lazy" }), h("figcaption.ellipsis", { title: `:${e.name}:` }, `:${e.name}:`), iconButton("trash-2", `${e.name} emojisini sil`, async () => {
      if (await confirmBox({ title: `:${e.name}: silinsin mi?`, body: "Eski mesajlarda emojinin yerine adı görünür.", label: "Sil", danger: true })) api.del(`/emojis/${e.id}`).catch(oops);
    }, { class: "small" }))));
  }
  ctx.on("emojis server_refresh", draw);
  draw();
}

// ── Yasaklar ──
async function bans(ctx) {
  const el = ctx.el;
  fill(el, spinner());
  try {
    const list = await api.get(`/servers/${ctx.id}/bans`);
    if (!el.isConnected) return;
    const none = () => fill(el, empty(icon("shield-check", 44), "Yasaklı kimse yok", "Yasakladığın kişiler burada listelenir."));
    if (!list.length) return none();
    fill(el, h("div.sel-list", null, list.map(b => {
      const row = personRow(b.user, null, h("div.ban-why", null, h("span", null, b.reason || "Sebep yazılmamış"), h("small", null, `${b.by.name}, ${dayOf(b.created_at).toLocaleLowerCase("tr")}`)), button("Yasağı kaldır", busy(async () => {
        await api.del(`/servers/${ctx.id}/bans/${b.user.id}`);
        toast(`${b.user.name} artık geri dönebilir.`, { kind: "ok" });
        row.remove(); if (!el.querySelector(".sel-row")) none();
      }), { kind: "small" }));
      row.classList.add("ban-row");
      return row;
    })));
  } catch (e) { if (el.isConnected) fill(el, loadError(e, () => bans(ctx))); }
}

// ── Denetim kaydı ──
const AUDIT_ICONS = [[/otomatik koruma/i, "shield-check"], [/rol panel/i, "list-checks"], [/yasağı/i, "shield-check"], [/yasakla/i, "ban"], [/attı|çıkardı/i, "user-minus"], [/sustur|mikrofon|sesini/i, "timer"], [/rol/i, "shield"], [/kanal/i, "hash"], [/emoji/i, "smile"], [/etkinli/i, "calendar"], [/davet/i, "link"], [/mesaj/i, "trash-2"], [/sahip/i, "crown"], [/takma/i, "pencil"]];
function auditLog(ctx) {
  const list = h("div.audit"), foot = h("div.audit-foot"), el = ctx.el;
  let before, day;
  add(el, list, foot);
  async function load() {
    fill(foot, spinner());
    try {
      const items = await api.get(`/servers/${ctx.id}/audit`, { before });
      if (!el.isConnected) return;
      for (const a of items) {
        const d = dayOf(a.created_at);
        if (d !== day) { day = d; list.append(h("h3", null, d)); }
        list.append(h("div.audit-row", null, h("span.audit-icon", null, icon(AUDIT_ICONS.find(([re]) => re.test(a.action))?.[1] || "settings", 16)),
          h("div.grow", null, h("span", null, h("b", null, a.actor.name), " ", a.action.charAt(0).toLocaleLowerCase("tr") + a.action.slice(1)), a.detail && h("small", null, a.detail)), h("time", { title: fullTime(a.created_at) }, timeOf(a.created_at))));
      }
      before = items.at(-1)?.id;
      fill(foot, items.length === 50 ? button("Daha eskiler", load) : before || day ? h("p.muted", null, "Kaydın başına geldin.") : h("p.muted", null, "Henüz kayıt yok."));
    } catch (e) { if (el.isConnected) fill(foot, loadError(e, load)); }
  }
  load();
}

// ── İstatistik ──
async function stats(ctx) {
  const el = ctx.el;
  fill(el, h("div.stat-tiles", null, [1, 2, 3, 4].map(() => h("div.skeleton", { style: { height: "82px" } }))), h("div.skeleton", { style: { height: "240px" } }));
  try {
    const d = await api.get(`/servers/${ctx.id}/stats`);
    if (!el.isConnected) return;
    const week = d.messages_7d.reduce((n, x) => n + x.count, 0);
    const tile = (label, value, dot) => h("div.stat-tile", null, h("small", null, label), h("strong", null, num(value)), dot && h("i.status-dot.online"));
    const rank = (title, rows, max) => h("section.stat-card", null, h("h3", null, title), rows.length ? h("ol.top-list", null, rows.map(([face, label, count]) => h("li", null, face, h("span.ellipsis", null, label), h("span.top-bar", { "aria-hidden": "true" }, h("i", { style: { width: `${count / max * 100}%` } })), h("b", null, num(count))))) : h("p.muted", null, "Henüz mesaj yok."));
    fill(el, h("div.stat-owner", null, d.owner.id ? h("button.person", { type: "button", onclick: e => openProfile(d.owner.id, e.currentTarget) }, avatar(d.owner, 38, { status: true }), h("span", null, h("small", null, "Sahibi"), h("b.ellipsis", null, d.owner.name))) : h("span.muted", null, "Bu sunucunun sahibi yok"), h("span", null, h("small", null, "Kuruluş"), h("b", null, new Date(d.created_at).toLocaleDateString("tr-TR", { day: "numeric", month: "long", year: "numeric" })))),
      h("div.stat-tiles", null, tile("Üye", d.members), tile("Çevrimiçi", d.online, true), tile("Kanal", d.channels), tile("Rol", d.roles), tile("Son 7 gün mesaj", week), tile("Toplam mesaj", d.messages)),
      h("section.stat-card", null, h("h3", null, "Son 7 günde mesajlar"), barChart(d.messages_7d)),
      h("div.stat-pair", null, rank("En hareketli kanallar", d.top_channels.map(c => [icon("hash", 16), c.name, c.count]), d.top_channels[0]?.count), rank("En çok yazanlar", d.top_members.map(m => [avatar(m.user, 24), named(m.user), m.count]), d.top_members[0]?.count)),
      h("p.muted", null, "Yalnızca görebildiğin kanallar sayılır."));
  } catch (e) { if (el.isConnected) fill(el, loadError(e, () => stats(ctx))); }
}
function barChart(days) {
  const peak = Math.max(...days.map(d => d.count)), step = [1, 2, 5].map(k => k * 10 ** Math.floor(Math.log10(Math.max(1, peak / 2)))).find(k => k * 3 >= peak) || 10 ** Math.ceil(Math.log10(peak / 2)), top = Math.max(1, Math.ceil(peak / step)) * step;
  const ticks = []; for (let v = 0; v <= top; v += step) ticks.push(v);
  const date = d => new Date(`${d.day}T12:00`), long = d => date(d).toLocaleDateString("tr-TR", { day: "numeric", month: "long", weekday: "long" });
  return h("figure.bars", null,
    h("div.bars-plot", { "aria-hidden": "true" }, ticks.map(v => h("div.bars-tick", { style: { bottom: `${v / top * 100}%` } }, h("span", null, num(v)))),
      h("div.bars-cols", null, days.map((d, i) => h("div.bars-col", { "data-tip": `${long(d)}: ${num(d.count)} mesaj`, style: { "--i": i } }, h("i", { style: { height: `${d.count / top * 100}%` } }, d.count === peak && peak > 0 && h("b", null, num(d.count))))))),
    h("div.bars-labels", { "aria-hidden": "true" }, days.map((d, i) => h("span", null, i === 6 ? "Bugün" : date(d).toLocaleDateString("tr-TR", { weekday: "short" })))),
    h("table.sr-only", null, h("caption", null, "Günlere göre mesaj sayısı"), h("tbody", null, days.map(d => h("tr", null, h("th", { scope: "row" }, long(d)), h("td", null, num(d.count)))))));
}

// ── Sahiplik ve silme ──
function danger(ctx) {
  const name = ctx.server.name, input = h("input.input", { placeholder: name, autocomplete: "off", spellcheck: false, oninput: () => { remove.disabled = input.value.trim() !== name; } });
  const remove = button("Sunucuyu kalıcı olarak sil", busy(async () => { await api.del(`/servers/${ctx.id}`); toast(`${name} silindi.`, { kind: "ok" }); }), { kind: "danger", icon: "trash-2" });
  remove.disabled = true;
  add(ctx.el, h("section.stat-card", null, h("h3", null, "Sahipliği devret"), h("p", null, "Yeni sahip her şeyi yönetebilir ve sunucuyu silebilir. Sen üye olarak kalırsın."),
      button("Yeni sahibi seç", busy(async e => { const b = e.currentTarget, m = await loadMembers(ctx.id); personPicker(b, [...m.values()].map(x => x.user).filter(u => u.id !== ctx.server.owner_id), ctx.id, u => transfer(ctx, u)); }), { icon: "crown", kind: "at-start" })),
    h("section.stat-card", null, h("h3", null, "Sunucuyu sil"), h("p", null, "Bütün kanallar, mesajlar, roller ve emojiler herkes için silinir. Geri alınamaz."),
      field(`Onaylamak için sunucunun adını yaz: ${name}`, input), h("div", null, remove)));
}
