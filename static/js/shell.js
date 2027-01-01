// Ray, kenar çubuğu, kullanıcı çubuğu ve görünüm değiştirme.
import * as api from "./api.js";
import { PERM, S, can, canSend, channel, channelName, crowd, dmPeer, emit, focusHour, isMuted, isUnread, memberOf, on, pref, relation, setLevel, user } from "./store.js";
import { loadMembers } from "./socket.js";
import { avatar, channelIcon, confirmBox, demoTag, copy, copyLink, fill, h, icon, iconButton, menu, modal, oops, promptBox, serverIcon, statusName, timeOf } from "./ui.js";
import { emojiNode } from "./format.js";
import { flame, streakOf, streakSig } from "./streaks.js";
import { keyed, userSig } from "./keyed.js";
import { slide, spot } from "./motion.js";
import { getView, go, goChannel } from "./router.js";
import { voiceDock, joinVoice, startCall, toggleDeaf, toggleMute, V } from "./views/voice.js";
import { send } from "./socket.js";
import { netChip } from "./views/connection.js";
import { channelSettings, createChannelModal, createServerFlow, focusHours, inviteModal, openServerSettings, openSettings, statusModal } from "./lazy.js";
import { openProfile, userMenu } from "./views/profile.js";
import { newDmModal, startDM } from "./views/friends.js";
import { favItem, isFav } from "./favs.js";
import { levelMenu } from "./views/notify-level.js";
import { botOf } from "./music.js";
import { botRow, botSig } from "./views/music.js";
import { focusMode, setFocusMode } from "./look.js";
import { serverThemeItem } from "./views/server-theme.js";
import { resizer } from "./resize.js";
import { ambSlot } from "./together.js";
import { named } from "./decor.js";
import { enterFrom } from "./fx.js";
import { face } from "./art.js";
import { onBack, phone, swipeDrawer } from "./touch.js";
import { phoneDock } from "./views/phone.js";
import { tint } from "./kanca.js";

const closed = new Set(JSON.parse(localStorage.getItem("scord_closed") || "[]"));
let offs = [];
const LAST = "scord_last";
const last = JSON.parse(localStorage.getItem(LAST) || "{}");

/** Sık tekrar eden yenilemeleri tek kareye toplar. */
export const frame = fn => { let q = false; return () => { if (!q) { q = true; requestAnimationFrame(() => { q = false; fn(); }); } }; };

// Ray ve kenar çubuğu her olayda yeniden hesaplanır ama yalnızca imzası değişen satır yeniden kurulur: odak, kaydırma ve sürükleme bozulmaz.
const seen = new WeakMap(); let count = 0;
/** Nesnenin kimliği: satır işlevleri nesneyi tuttuğu için, sunucu yeni nesne gönderince satır da yenilenmelidir. */
export const ref = o => { if (!seen.has(o)) seen.set(o, ++count); return seen.get(o); };
export const item = (key, sig, make) => ({ key, sig: JSON.stringify(sig), make });
export const paint = (sync, items) => sync(items.flat().filter(Boolean), { key: i => i.key, sig: i => i.sig, make: i => i.make() });
let syncRail, syncSide, drawMe, headSig, drawRail, drawSide;
/** Seçili satır değiştiyse göstergesi eskisinden yenisine kayar. Aynı satır yeniden çizilince oynamaz. */
function glide(box, sel, pseudo, draw, opts) {
  const at = location.hash; if (box.dataset.at === at) return draw();
  box.dataset.at = at; const from = spot(box.querySelector(sel), pseudo); draw(); slide(from, box.querySelector(sel), pseudo, opts);
}

export const activeServer = () => S.route.serverId || channel(S.route.channelId)?.server_id || null;
export const unreadOf = s => s.channels.some(c => isUnread(c) && !isMuted(c.id)) && !isMuted(s.id);
export const mentionsOf = s => s.channels.reduce((n, c) => n + (c.mentions || 0), 0);
export const dmUnread = c => isUnread(c) && !isMuted(c.id) ? Math.max(1, c.mentions || 0) : 0;

export const openServer = id => {
  const s = S.servers.get(id); if (!s) return;
  const ch = s.channels.find(c => c.id === last[id]) || s.demo && s.channels.find(c => c.kind === "text" && canSend(c)) || s.channels.find(c => c.kind === "text") || s.channels[0];
  ch ? goChannel(ch.id) : go(`s/${id}`);
};

/** İkinci arayüz (street.js) takılıysa onun denetimleri: {before, after, draw, open, destroy}. Klasikte null. */
let nav = null;
/** layout: ray ile kenar çubuğunun yerini alan düzen; verilmezse klasik. */
export function mountShell(root, layout) {
  offs.forEach(f => f()); offs = []; nav?.destroy(); nav = null;
  const main = h("main.main"), listen = (ev, fn) => offs.push(on(ev, fn));
  if (layout) nav = layout({ root, main, listen }); else classic(root, main, listen);

  let cleanup = null, shownKey = null, bar = null;
  const show = () => {
    let r = S.route; const ch = r.name === "channel" && channel(r.channelId);
    if (ch?.server_id) { last[ch.server_id] = ch.id; last.son = ch.server_id; localStorage.setItem(LAST, JSON.stringify(last)); }
    const known = r.name === "channel" ? ch : (r.name === "events" || r.name === "leaderboard" || r.name === "server") ? S.servers.has(r.serverId) : true;
    if (!known) r = S.route = { name: "lost", what: r.name };
    nav?.before(r);
    cleanup?.(); cleanup = null;
    const key = `${r.name}:${r.channelId || r.serverId || ""}`, fresh = key !== shownKey;
    const el = h("section.view", { class: fresh ? "enter" : "" });
    if (fresh && !nav) enterFrom(el, root.querySelector(".sidebar"), r);
    shownKey = key;
    fill(main, el, bar);
    const render = getView(r.name) || getView("home");
    cleanup = render(el, r) || null;
    if (nav) nav.after(fresh); else { closeNav(); drawRail(); drawSide(); }
  };
  listen("route", show);
  listen("server_remove channel_delete", d => {
    if (S.route.serverId === d.id || S.route.channelId === d.id || (S.route.channelId && !channel(S.route.channelId))) go("");
  });
  listen("offline", () => { bar?.remove(); bar = h("div.conn-bar", { role: "status" }, face("sad", 30), "Yeniden bağlanıyor…"); main.append(bar); });
  listen("ready", () => { const b = bar; if (!b) return; b.classList.add("back"); fill(b, face("happy", 30), "Yeniden bağlandık"); setTimeout(() => { b.remove(); if (bar === b) bar = null; }, 1700); });

  // Metindeki @bahsetme ve [data-profile] öğeleri her yerde profil açar
  const click = e => { const t = e.target.closest("[data-profile]"); if (t) openProfile(+t.dataset.profile, t); };
  root.addEventListener("click", click);
  offs.push(() => { root.removeEventListener("click", click); cleanup?.(); });
  show();
  return () => { offs.forEach(f => f()); offs = []; nav?.destroy(); nav = null; };
}

function classic(root, main, listen) {
  const rail = h("nav.rail", { "aria-label": "Sunucular" }), side = h("aside.sidebar");
  const drawer = h("div.drawer", null, rail, side);
  const scrim = h("div.scrim", { onclick: closeNav });
  fill(root, drawer, scrim, main, phoneDock(listen), resizer({ key: "scord_sidebar_w", min: 200, max: 420, label: "Kenar çubuğu genişliği", from: "right", width: () => side.offsetWidth, apply: px => px ? root.style.setProperty("--side-w", `${px}px`) : root.style.removeProperty("--side-w") }));

  document.body.classList.add("docked");
  const unswipe = swipeDrawer(root, drawer, scrim, { isOpen: navOpen, open: () => navOpen() || openNav(), close: closeNav });
  offs.push(() => { unswipe(); closeNav(); document.body.classList.remove("docked", "strip-on"); });
  syncRail = keyed(rail, { move: true }); headSig = null;
  drawRail = frame(() => glide(rail, ".rail-item.active", "::before", renderRail, { size: false })); drawSide = frame(() => renderSide(side));
  listen("ready server_add server_remove server_update server_refresh channel_delete channel_update channel_create message message_delete read mention prefs dms voice relation notification seen", drawRail);
  listen("ready server_add server_remove server_update server_refresh channel_create channel_update channel_delete channels_order message message_delete read mention prefs dms voice voice:me voice:music relation notification seen scheduled me_update user_update member_add member_remove member_update members streak typers", drawSide);
  listen("voice:level", ({ userId, speaking }) => side.querySelectorAll(`.voice-person[data-id="${userId}"]`).forEach(e => e.classList.toggle("speaking", speaking)));

  listen("focus-mode", drawRail);
}

export const navOpen = () => document.body.classList.contains("nav-open");
// Telefonda çekmece gezdirir: sunucuya dokununca kanalları gelir, kanala dokununca gidilir. 0: ana sayfa
let peek = 0, unback = null;
const shown = () => phone() ? peek : activeServer();
const browse = id => { peek = id; drawRail(); drawSide(); };
export function openNav(at) {
  if (nav) return nav.open();
  browse(typeof at === "number" ? at : activeServer() || 0); document.body.classList.add("nav-open"); unback ||= onBack(closeNav); emit("nav");
}
/** Çekmeceyi son gezilen sunucuyla açar. */
export const openServers = () => openNav(activeServer() || S.servers.has(last.son) && last.son || S.servers.keys().next().value || 0);
/** Sokağı açar ya da kapatır; klasik arayüzde false. */
export const toggleStreet = () => !!nav && (nav.toggle(), true);
export const closeNav = () => { if (!navOpen()) return; document.body.classList.remove("nav-open"); unback?.(); unback = null; emit("nav"); };
/** Her görünümün üst çubuğu: (ikon, başlık, sağdaki öğeler) — mobilde menü düğmesi içerir. */
export const topbar = (ic, title, ...right) => h("header.topbar", null, iconButton("menu", "Menü", openNav, { class: "nav-toggle" }), ic && icon(ic), h("h1.ellipsis", null, title), h("span.grow"), right);

// ── Ray ──
function railItem(label, content, onclick, { active, unread, quiet, badge, live, cls = "", ...props } = {}) {
  return h("div.rail-item", { class: [active && "active", unread && "unread", quiet && "quiet"].filter(Boolean).join(" ") },
    h("button", { type: "button", class: cls, "aria-label": label + (badge ? `, ${badge} bildirim` : ""), "aria-current": active ? "page" : null, "data-tip": label, "data-tip-side": "right", onclick, ...props }, content),
    live && h("span.live", { "aria-hidden": "true" }, icon("volume-2", 12)), badge ? h("span.badge", { "aria-hidden": "true" }, badge > 99 ? "99+" : badge) : null);
}
let dragServer = null;
/** Sunucuyu sürükleyip sıralama: öğeye işleyicileri takar. */
export const dragsServer = (el, s) => Object.assign(el, {
  ondragstart() { dragServer = s.id; requestAnimationFrame(() => el.classList.add("dragging")); },
  ondragover(e) { if (dragServer && dragServer !== s.id) { e.preventDefault(); el.classList.add("drop"); } },
  ondragleave: () => el.classList.remove("drop"),
  ondragend() { dragServer = null; el.classList.remove("dragging"); },
  ondrop(e) {
    e.preventDefault();
    const ids = [...S.servers.keys()], from = ids.indexOf(dragServer); if (from < 0) return;
    ids.splice(from, 1); ids.splice(ids.indexOf(s.id), 0, dragServer); orderServers(ids);
  } });
function orderServers(ids) { S.servers = new Map(ids.map(id => [id, S.servers.get(id)])); nav ? nav.draw() : renderRail(); api.put("/me/servers", { ids }).catch(oops); }
/** Parmakla sürüklenemediği için telefonda menüden bir sıra kaydırılır. */
function moveServer(id, by) { const ids = [...S.servers.keys()], i = ids.indexOf(id); [ids[i], ids[i + by]] = [ids[i + by], ids[i]]; orderServers(ids); }
const canMove = (id, by) => { const i = [...S.servers.keys()].indexOf(id) + by; return i >= 0 && i < S.servers.size; };
function renderRail() {
  const sid = shown(), home = !sid && S.route.name !== "discover", visit = (id, go) => phone() && shown() !== id ? browse(id) : go();
  const dms = [...S.dms.values()].filter(c => dmUnread(c) && c.id !== S.route.channelId).sort((a, b) => b.last_message_id - a.last_message_id).slice(0, 5);
  const requests = [...S.relations.values()].filter(r => r.kind === "in").length;
  paint(syncRail, [
    focusMode() && innerWidth > 860 && item("focus", 0, () => railItem("Odak modundan çık", icon("minimize", 22), () => setFocusMode(false))),
    item("home", [home, requests, S.unseen], () => railItem("Ana sayfa", icon("home", 22), () => visit(0, () => go("")), { active: home, badge: requests + S.unseen, cls: "home" })),
    dms.map(c => item(`k${c.id}`, [channelName(c), dmUnread(c), c.kind === "dm" && userSig(user(dmPeer(c).id))], () => railItem(channelName(c), c.kind === "dm" ? avatar(user(dmPeer(c).id), 48) : icon("users"), () => goChannel(c.id), { badge: dmUnread(c) }))),
    item("hr", 0, () => h("hr")),
    [...S.servers.values()].map(s => { const state = { active: s.id === sid, unread: unreadOf(s), quiet: s.demo, badge: mentionsOf(s), live: s.channels.some(c => S.voice.has(c.id)) }; return item(s.id, [ref(s), s.name, s.icon, state], () => {
      const item = railItem(s.demo ? `${s.name}, canlı demo` : s.name, serverIcon(s, 48), () => visit(s.id, () => openServer(s.id)), { ...state, oncontextmenu: e => serverMenu(e, s), draggable: true });
      return dragsServer(item, s);
    }); }),
    item("add", 0, () => railItem("Sunucu ekle", icon("plus", 22), () => createServerFlow())),
    item("find", S.route.name, () => railItem("Keşfet", icon("compass", 22), () => go("kesfet"), { active: S.route.name === "discover" })),
  ]);
}

export function serverMenu(e, s) {
  menu(e, [
    { label: "Tümünü okundu say", icon: "check-check", run: () => api.post(`/servers/${s.id}/read`).catch(oops) },
    { label: "Bildirimler", icon: isMuted(s.id) ? "bell-off" : "bell", run: () => levelMenu(e, s.id) }, serverThemeItem(s), "-",
    ...(phone() ? [["Yukarı taşı", "arrow-up", -1], ["Aşağı taşı", "arrow-down", 1]].map(([label, icon, d]) => ({ label, icon, disabled: !canMove(s.id, d), run: () => moveServer(s.id, d) })) : []),
    can(s.id, PERM.INVITE) && { label: "Davet et", icon: "user-plus", run: () => inviteModal(s.id) },
    { label: "Etkinlikler", icon: "calendar", run: () => go(`s/${s.id}/etkinlikler`) },
    { label: "Seviye sıralaması", icon: "trophy", run: () => go(`s/${s.id}/siralama`) },
    { label: "Sunucu bilgileri", icon: "chart-column", run: () => openServerSettings(s.id, "istatistik") },
    can(s.id, PERM.MANAGE_CHANNELS) && { label: "Kanal oluştur", icon: "plus", run: () => createChannelModal(s.id) },
    { label: "Takma adımı değiştir", icon: "pencil", run: async () => { await loadMembers(s.id).catch(oops); const nick = await promptBox({ title: "Takma ad", label: "Bu sunucuda görünen adın", value: memberOf(s.id, S.me.id)?.nick || "", max: 32, placeholder: S.me.name }); if (nick !== null) api.patch(`/servers/${s.id}/members/${S.me.id}`, { nick }).catch(oops); } },
    s.perms & (PERM.MANAGE_SERVER | PERM.MANAGE_ROLES | PERM.MANAGE_CHANNELS | PERM.MANAGE_MESSAGES | PERM.BAN | PERM.KICK | PERM.TIMEOUT) && { label: "Sunucu ayarları", icon: "settings", run: () => openServerSettings(s.id) }, "-",
    s.owner_id === S.me.id ? { label: "Sunucuyu sil", icon: "trash-2", danger: true, run: () => openServerSettings(s.id, "tehlike") }
      : { label: "Sunucudan ayrıl", icon: "log-out", danger: true, run: async () => { if (await confirmBox({ title: "Sunucudan ayrıl", body: `${s.name} sunucusundan ayrılacaksın. Tekrar girmek için davet gerekebilir.`, label: "Ayrıl", danger: true })) api.post(`/servers/${s.id}/leave`).catch(oops); } },
  ], { key: "server" });
}
export const toggleMuted = id => setLevel(id, isMuted(id) ? null : "none");

// ── Kenar çubuğu ──
let dock, chip;
/** Kullanıcı satırı, ses paneli ve ping satırı. Son ikisi bir kez kurulur: dinleyicilerini bırakmazlar. */
export function meParts() {
  const el = h("div"), sync = keyed(el);
  return { el, dock: dock ||= voiceDock(), chip: chip ||= netChip(), draw: () => paint(sync, [item("me", [userSig(user(S.me.id)), S.me.name, S.me.status, V.muted, V.deaf, S.me.focus?.until], meRow)]) };
}
function renderSide(el) {
  if (!el.isConnected) return; // arayüz değişirken sırada kalan çizim ses panelini geri almasın
  const s = S.servers.get(shown()), sig = s ? JSON.stringify([ref(s), s.name, s.banner, can(s.id, PERM.INVITE), s.demo && crowd(s)]) : "home";
  if (sig !== headSig) {
    const old = el.querySelector(".side-scroll"), scroll = el.dataset.for === String(s?.id || 0) ? old?.scrollTop : 0, list = h("div.side-scroll", { class: el.dataset.for && el.dataset.for !== String(s?.id || 0) ? "enter" : "" }), me = meParts();
    el.dataset.for = s?.id || 0; headSig = sig; syncSide = keyed(list, { move: true }); drawMe = me.draw;
    fill(el, s ? serverHead(s) : homeHead(), list, h("div.me-bar", null, ambSlot, me.dock, me.chip, me.el));
    paint(syncSide, s ? serverItems(s) : homeItems()); list.scrollTop = scroll || 0; list.dataset.at = location.hash;
  } else glide(el.querySelector(".side-scroll"), ".side-link.active", "::after", () => paint(syncSide, s ? serverItems(s) : homeItems()));
  drawMe();
}

const link = (ic, label, path, { active, badge } = {}) => item(path, [active, badge], () => h("button.side-link", { type: "button", class: active ? "active" : "", "aria-current": active ? "page" : null, onclick: () => go(path) }, icon(ic, 19), h("span.name", null, label), badge ? h("span.badge", null, badge) : null));

export const homeHead = () => h("div.side-head", null, h("h1.grow", null, "SCORD"), iconButton("search", "Ara (Ctrl+K)", () => document.dispatchEvent(new CustomEvent("scord:switcher"))));
/** Birebir sohbetin favorisi kişinin kendisidir: sohbet listeden kaldırılsa da kişi başta kalır. */
const favKey = c => c.kind === "dm" ? `u${dmPeer(c).id}` : `k${c.id}`;
export function favRow(key) {
  const id = +key.slice(1);
  if (key[0] === "u") {
    const c = [...S.dms.values()].find(c => c.kind === "dm" && dmPeer(c).id === id), u = user(id); if (c) return dmLink(c);
    return u.username !== "?" && item(key, [userSig(u)], () => h("button.side-link.dm", { type: "button", onclick: () => startDM(id), oncontextmenu: e => userMenu(e, id) }, avatar(u, 34, { status: true }), h("span.name.ellipsis", null, u.name, subline(u))));
  }
  const c = channel(id), s = c && S.servers.get(c.server_id); if (!c) return null; if (!s) return dmLink(c);
  const unread = isUnread(c) && !isMuted(c.id);
  return item(key, [c.name, c.icon, s.name, unread, c.mentions], () => h("button.side-link.fav", { type: "button", class: unread ? "unread" : "", onclick: () => goChannel(c.id), oncontextmenu: e => menu(e, [favItem(key)]) }, channelIcon(c, c.kind === "voice" ? "volume-2" : c.view_roles.length ? "lock" : "hash", 18), h("span.name.ellipsis", null, c.name, h("small.ellipsis", null, s.name)), c.mentions ? h("span.badge", null, c.mentions) : null));
}
/** Ana sayfadaki sayfa satırları; telefonda Sen sekmesinde de dizilir. */
export function pageLinks() {
  const r = S.route.name, requests = [...S.relations.values()].filter(r => r.kind === "in").length;
  return [
    link("home", "Ana sayfa", "", { active: r === "home" }),
    link("users", "Arkadaşlar", "arkadaslar", { active: r === "friends", badge: requests }),
    link("newspaper", "Akış", "akis", { active: r === "feed" }),
    link("compass", "Keşfet", "kesfet", { active: r === "discover" }),
    link("spell-check", "Günün kelimesi", "kelime", { active: r === "word" }),
    link("list-checks", "Görevler", "gorevler", { active: r === "quests" }),
    link("bell", "Bildirimler", "bildirimler", { active: r === "inbox", badge: S.unseen }),
    link("bookmark", "Kaydedilenler", "kaydedilenler", { active: r === "saved", badge: S.scheduled.filter(x => x.error).length }),
  ];
}
/** Favoriler ve özel mesajlar; telefonda Mesajlar sekmesinde de dizilir. */
export function chatItems() {
  const favs = pref("favs").map(favRow).filter(Boolean);
  const dms = [...S.dms.values()].sort((a, b) => Math.max(b.last_message_id, b.id) - Math.max(a.last_message_id, a.id));
  return [
    favs.length > 0 && [item("favs", 0, () => h("div.side-group", null, h("span", null, "Favoriler"))), ...favs],
    item("dms", 0, () => h("div.side-group", null, h("span", null, "Özel mesajlar"), iconButton("plus", "Yeni sohbet", () => newDmModal(), { class: "small" }))),
    dms.length ? dms.filter(c => !isFav(favKey(c))).map(dmLink) : item("none", 0, () => h("p.muted", { style: { padding: "6px 10px" } }, "Bir arkadaşına yazdığında sohbetiniz burada görünür.")),
  ];
}
export const homeItems = () => [...pageLinks(), ...chatItems()];
export function dmLink(c) {
  const peer = c.kind === "dm" ? user(dmPeer(c).id) : null, n = dmUnread(c), callable = V.channelId !== c.id && !(peer && relation(peer.id) === "blocked");
  return item(c.id, [ref(c), peer && userSig(peer), peer && streakSig(peer.id), channelName(c), c.icon, c.members.length, S.route.channelId === c.id, n, isMuted(c.id), S.voice.has(c.id), peer && relation(peer.id), V.channelId === c.id], () => h("div.dm-row", null, h("button.side-link.dm", { type: "button", class: [S.route.channelId === c.id && "active", n && "unread", isMuted(c.id) && "muted-ch"].filter(Boolean).join(" "), onclick: () => goChannel(c.id),
    oncontextmenu: e => menu(e, [
      peer && { label: "Profili aç", icon: "user", run: () => openProfile(peer.id, el(c.id)) }, favItem(favKey(c)),
      callable && { label: "Ara", icon: "phone", run: () => startCall(c.id) }, callable && { label: "Görüntülü ara", icon: "video", run: () => startCall(c.id, { video: true }) },
      { label: "Bildirimler", icon: isMuted(c.id) ? "bell-off" : "bell", run: () => levelMenu(e, c.id) },
      c.kind === "group" && { label: "Grubu adlandır", icon: "pencil", run: async () => { const name = await promptBox({ title: "Grup adı", value: c.name, max: 50 }); if (name !== null) api.patch(`/dms/${c.id}`, { name }).catch(oops); } }, "-",
      { label: c.kind === "group" ? "Gruptan ayrıl" : "Listeden kaldır", icon: c.kind === "group" ? "log-out" : "x", danger: c.kind === "group", run: async () => { if (c.kind === "dm" || await confirmBox({ title: "Gruptan ayrıl", body: "Tekrar katılmak için bir üyenin seni eklemesi gerekir.", label: "Ayrıl", danger: true })) api.del(`/dms/${c.id}`).catch(oops); } }], { key: "dm" }),
    "data-dm": c.id },
    peer ? avatar(peer, 34, { status: true }) : c.icon ? h("img", { src: c.icon, alt: "", width: 34, height: 34, style: { borderRadius: "50%", objectFit: "cover" } }) : h("span.avatar", { style: { "--size": "34px", "--accent-user": "#8fb7d9" } }, h("b", null, icon("users", 17))),
    h("span.name.ellipsis", null, peer ? h("span", named(peer), channelName(c)) : channelName(c), peer && streakOf(peer.id)?.ending ? h("small.ellipsis.streak-warn", null, "Bugün bitiyor") : peer ? subline(peer) : h("small.ellipsis", null, `${c.members.length} kişi`)),
    peer && flame(peer.id), S.voice.has(c.id) && icon("phone", 15), n ? h("span.badge", null, n) : null),
    callable && iconButton("phone", `${channelName(c)}: sesli ara`, () => startCall(c.id), { class: "small dm-call" })));
}
const el = id => document.querySelector(`[data-dm="${id}"]`);
/** Kişinin alt satırı: etkinlik > özel durum. */
export function subline(u, here) { // here: içinde bulunulan sunucunun listesi, "Sunucuda" orada yinelenmez
  if (u.quiet_until > Date.now()) return h("small.ellipsis.focus-line", null, icon("moon-star", 12), ` Odakta, bitiş ${timeOf(u.quiet_until)}`);
  const note = u.custom?.text || u.custom?.emoji; // açık sunucu, kişinin kendi yazdığı durumun önüne geçmez
  if (u.activity && !(u.activity.type === "server" && (note || u.activity.server_id === here))) return h("small.ellipsis", null, { voice: "Seste: ", server: "Sunucuda: ", game: "Oynuyor: ", listen: "Dinliyor: ", watch: "İzliyor: " }[u.activity.type] || "", u.activity.name, u.activity.details && `, ${u.activity.details}`);
  return note ? h("small.ellipsis", null, u.custom.emoji && emojiNode(u.custom.emoji), " ", u.custom.text) : null;
}

export const serverHead = s => [
  s.banner && h("div.side-banner", { class: s.demo ? "demo" : "", style: { backgroundImage: `url("${s.banner}")` } }),
  h("header.side-head", null, h("button.side-title", { type: "button", onclick: e => serverMenu(e, s) }, s.demo ? h("span.grow", null, h("h1.ellipsis", null, s.name), h("small", null, demoTag(s), " ", h("span", { style: { whiteSpace: "nowrap" } }, crowd(s)))) : h("h1.ellipsis", null, s.name), icon("chevron-down", 17)), can(s.id, PERM.INVITE) && iconButton("user-plus", "Davet et", () => inviteModal(s.id))),
];
export function serverItems(s) {
  const manage = can(s.id, PERM.MANAGE_CHANNELS), groups = new Map();
  const favs = pref("favs").map(k => k[0] === "k" && s.channels.find(c => c.id === +k.slice(1))).filter(Boolean);
  for (const c of s.channels) if (!favs.includes(c)) (groups.get(c.category) || groups.set(c.category, []).get(c.category)).push(c);
  return [
    link("calendar", "Etkinlikler", `s/${s.id}/etkinlikler`, { active: S.route.name === "events" }),
    link("trophy", "Sıralama", `s/${s.id}/siralama`, { active: S.route.name === "leaderboard" }),
    s.reports > 0 && item("reports", [s.reports], () => h("button.side-link", { type: "button", onclick: () => openServerSettings(s.id, "raporlar") }, icon("flag", 19), h("span.name", null, "Raporlar"), h("span.badge", null, s.reports))),
    favs.length > 0 && [item("favs", 0, () => h("div.side-group", null, h("span", null, "Favoriler"))), ...favs.flatMap(c => channelLink(s, c, manage))],
    [...groups].flatMap(([name, list]) => {
      const key = `${s.id}:${name}`, shut = closed.has(key);
      return [name && item(key, [shut, manage], () => h("div.side-group", { class: shut ? "closed" : "" }, h("button", { type: "button", "aria-expanded": String(!shut), onclick: () => { shut ? closed.delete(key) : closed.add(key); localStorage.setItem("scord_closed", JSON.stringify([...closed])); nav ? nav.draw() : renderSide(document.querySelector(".sidebar")); } }, icon("chevron-down", 14), h("span.ellipsis", null, name)),
        manage && iconButton("plus", "Kanal oluştur", () => createChannelModal(s.id, name), { class: "small" }))),
      ...list.filter(c => !shut || c.id === S.route.channelId || isUnread(c) || S.voice.has(c.id)).flatMap(c => channelLink(s, c, manage)), ...(shut ? [] : lockedRows(s, name))];
    }),
    // içinde görebildiğim kanal olmayan kategoriler
    ...[...new Set((s.locked || []).map(c => c.category))].filter(n => !groups.has(n)).flatMap(n => [n && item(`${s.id}:${n}`, 0, () => h("div.side-group", null, h("span.ellipsis", null, n))), ...lockedRows(s, n)]),
  ];
}
/** Sunucu izin verdiyse göremediğim kanalların adı: içeriği ve etkinliği gelmez (scord/eklentiler.py). */
const lockedRows = (s, category) => (s.locked || []).filter(c => c.category === category).map(c => item(`l${c.id}`, [c.name, c.kind], () => h("button.side-link.muted-ch", { type: "button", "aria-label": `${c.name}, kilitli`, onclick: () => modal({ title: `${c.kind === "voice" ? "" : "#"}${c.name}`, size: "small", body: [h("p", null, `Bu ${c.kind === "voice" ? "ses" : "yazı"} kanalı belirli rollere açık ve senin rollerin arasında onlardan biri yok.`), h("p.muted", null, "Yöneticiler kilitli kanalların adının görünmesine izin vermiş. İçindeki mesajları, kimlerin orada olduğunu ya da yeni bir şey yazılıp yazılmadığını göremezsin. Girmek istiyorsan bir yöneticiye sor.")], actions: [{ label: "Tamam", kind: "primary" }] }) }, icon("lock", 18), h("span.name.ellipsis", null, c.name))));
let dragChannel = null, dragPerson = null; // dragPerson: {id, from}
function channelLink(s, c, manage) {
  const unread = isUnread(c) && !isMuted(c.id), people = S.voice.get(c.id) || [], typing = S.typers?.get(c.id)?.size > 0, active = S.route.channelId === c.id;
  const ic = c.kind === "voice" ? "volume-2" : c.view_roles.length ? "lock" : c.send_roles.length ? "megaphone" : "hash";
  const make = () => { const row = h("div.side-link", { class: [active && "active", unread && "unread", s.demo && "quiet", c.mentions && "pinged", isMuted(c.id) && "muted-ch"].filter(Boolean).join(" "), role: "link", tabIndex: 0,
    onclick: () => { if (c.kind === "voice" && V.channelId !== c.id) joinVoice(c.id); goChannel(c.id); },
    onkeydown: e => { if (e.key === "Enter" && e.target === row) row.click(); },
    oncontextmenu: e => menu(e, [
      { label: "Okundu say", icon: "check", disabled: !isUnread(c), run: () => api.post(`/channels/${c.id}/read`, { message_id: c.last_message_id }).catch(oops) },
      { label: "Bildirimler", icon: isMuted(c.id) ? "bell-off" : "bell", run: () => levelMenu(e, c.id) },
      { label: "Bağlantıyı kopyala", icon: "link", run: () => copyLink(`k/${c.id}`, `${c.kind === "voice" ? "" : "#"}${c.name} bağlantısı`) }, favItem(`k${c.id}`),
      manage && "-", manage && { label: "Kanal ayarları", icon: "settings", run: () => channelSettings(c.id) },
      manage && { label: "Kanalı sil", icon: "trash-2", danger: true, run: async () => { if (await confirmBox({ title: `#${c.name} silinsin mi?`, body: "Kanal ve içindeki bütün mesajlar kalıcı olarak silinir.", label: "Kanalı sil", danger: true })) api.del(`/channels/${c.id}`).catch(oops); } }], { key: "channel" }),
    draggable: manage,
    ondragstart: e => { e.stopPropagation(); dragChannel = c.id; requestAnimationFrame(() => row.classList.add("dragging")); }, ondragend: () => { dragChannel = null; row.classList.remove("dragging"); },
    ondragover: e => { if (dragPerson && c.kind === "voice" && dragPerson.from !== c.id) { e.preventDefault(); row.classList.add("drop-into"); } else if (dragChannel && dragChannel !== c.id) { e.preventDefault(); row.classList.add("drop-before"); } }, ondragleave: () => row.classList.remove("drop-before", "drop-into"),
    ondrop: e => {
      e.preventDefault(); row.classList.remove("drop-into");
      if (dragPerson) { dragPerson.id === S.me.id ? joinVoice(c.id) : send("voice_mod", { user_id: dragPerson.id, action: "move", channel_id: c.id }); dragPerson = null; return; }
      if (!dragChannel) return;
      const list = s.channels.filter(x => x.id !== dragChannel), moved = s.channels.find(x => x.id === dragChannel); if (!moved) return;
      list.splice(list.findIndex(x => x.id === c.id), 0, { ...moved, category: c.category });
      api.put(`/servers/${s.id}/channels/order`, { items: list.map(x => ({ id: x.id, category: x.category })) }).catch(oops);
    } },
    channelIcon(c, ic, 18), h("span.name.ellipsis", null, c.name), typing && h("span.ch-typing", { role: "img", "aria-label": "yazıyor", "data-tip": [...S.typers.get(c.id).keys()].map(id => user(id).name).join(", ") + " yazıyor" }, h("i"), h("i"), h("i")),
    c.mentions ? h("span.badge", null, c.mentions) : null,
    h("span.tools", null, manage && iconButton("settings", "Kanal ayarları", e => { e.stopPropagation(); channelSettings(c.id); }, { class: "small" })));
    return row; };
  return [item(c.id, [ref(s), ref(c), c.name, ic, active, unread, isMuted(c.id), c.mentions, manage, typing], make), people.length ? item(`v${c.id}`, [can(s.id, PERM.MOVE), ...people].map(v => v.user && [userSig(user(v.user.id)), tint(v.user.id, s.id).color, v.screen, v.video, v.muted, v.deaf, v.replay]).concat(botSig(c.id)), () => h("div.voice-people", null, botOf(c.id) && botRow(c.id), people.map(v => h("button.voice-person", { type: "button", "data-id": v.user.id, draggable: v.user.id === S.me.id || can(s.id, PERM.MOVE), ondragstart: e => { e.stopPropagation(); e.dataTransfer.effectAllowed = "move"; dragPerson = { id: v.user.id, from: c.id }; }, ondragend: () => { dragPerson = null; }, onclick: e => openProfile(v.user.id, e.currentTarget), oncontextmenu: e => userMenu(e, v.user.id, s.id) },
    avatar(user(v.user.id), 22), h("span.grow.ellipsis", null, h("span", { ...named(user(v.user.id)), style: tint(v.user.id, s.id) }, user(v.user.id).name)), v.screen && h("span.live-tag", null, "YAYINDA"), v.video && icon("video", 14), v.muted && icon("mic-off", 14), v.deaf && icon("headphone-off", 14), v.replay && icon("history", 14))))) : null];
}

function meRow() {
  const me = { ...user(S.me.id), status: S.me.status };
  return h("div.me-row", null,
    h("button.me-card", { type: "button", "aria-label": "Durum ve profil", onclick: e => meMenu(e.currentTarget) }, avatar(me, 34, { status: true }), h("span.grow.ellipsis", null, h("b.ellipsis", null, S.me.name), focusHour() ? h("small.ellipsis.focus-line", null, icon("moon-star", 12), ` Odak saati, bitiş ${timeOf(focusHour().until)}`) : subline(user(S.me.id)) || h("small", null, statusName(S.me.status)))),
    iconButton(V.muted ? "mic-off" : "mic", V.muted ? "Mikrofonu aç" : "Mikrofonu kapat", toggleMute, { class: V.muted ? "off" : "" }),
    iconButton(V.deaf ? "headphone-off" : "headphones", V.deaf ? "Sesi aç" : "Sağırlaştır", toggleDeaf, { class: V.deaf ? "off" : "" }),
    iconButton("settings", "Ayarlar", () => openSettings()));
}
export const setStatus = status => api.patch("/me", { status }).catch(oops);
function meMenu(anchor) {
  menu(anchor, [
    ...["online", "idle", "dnd", "invisible"].map(s => ({ label: statusName(s), checked: S.me.status === s, run: () => setStatus(s) })), "-",
    focusHour() ? { label: "Odağı bitir", icon: "moon-star", run: () => api.del("/me/focus").catch(oops) } : { label: "Odak saati", icon: "moon-star", run: () => focusHours() },
    { label: "Özel durum ve etkinlik", icon: "smile", run: () => statusModal() },
    { label: "Profilimi gör", icon: "user", run: () => openProfile(S.me.id, anchor) },
    { label: "Kullanıcı adını kopyala", icon: "copy", run: () => copy(S.me.username) }], { side: "top" });
}
