// Telefon: alt sekmeler, üstündeki ses şeridi, Mesajlar ve Sen sayfaları, ana ekrana ekleme önerisi. Stil css/phone.css; yalnızca klasik arayüzde takılır.
import { S, channel, channelName, focusHour, on, user } from "../store.js";
import { avatar, botTag, button, fill, h, icon, iconButton, statusName, timeOf, toast } from "../ui.js";
import { keyed, userSig } from "../keyed.js";
import { go, goChannel, registerView } from "../router.js";
import { phone } from "../touch.js";
import { V } from "../voice/engine.js";
import { focusHours, openSettings, statusModal } from "../lazy.js";
import { chatItems, closeNav, dmUnread, frame, mentionsOf, navOpen, openServers, pageLinks, paint, setStatus, subline, topbar, unreadOf } from "../shell.js";
import { leaveVoice, toggleDeaf, toggleMute } from "./voice.js";
import { newDmModal } from "./friends.js";
import { openProfile } from "./profile.js";

const CHATS = "ready message message_delete read mention prefs dms relation user_update channel_update channel_delete streak voice voice:me";
const isDM = () => S.route.name === "dms" || S.route.name === "friends" || S.route.name === "channel" && !channel(S.route.channelId)?.server_id;
/** Hangi sekmedeyiz? Ana sayfa ve keşfet çekmeceden açıldığı için Sunucular'dadır. */
const here = () => navOpen() ? "servers" : S.route.name === "inbox" ? "inbox" : isDM() ? "dms" : ["me", "quests", "saved", "feed", "word"].includes(S.route.name) ? "me" : "servers";

// ── Alt çubuk ──
export function phoneDock(listen) {
  const tab = (key, label, ic, run) => { const mark = h("span.tab-mark"), b = h("button.tab", { type: "button", dataset: { tab: key }, onclick: run }, h("span.tab-icon", null, ic, mark), h("span", null, label)); return { key, label, b, mark }; };
  const face = h("span.tab-face"), tabs = [tab("servers", "Sunucular", icon("layout-grid", 22), () => navOpen() ? closeNav() : openServers()), tab("dms", "Mesajlar", icon("message-circle", 22), () => go("mesajlar")), tab("inbox", "Bildirimler", icon("bell", 22), () => go("bildirimler")), tab("me", "Sen", face, () => go("sen"))];
  const faces = h("span.strip-faces"), room = h("b.ellipsis"), sub = h("small.ellipsis"), mic = iconButton("mic", "", () => toggleMute());
  const strip = h("div.voice-strip", { role: "region", "aria-label": "Ses odası", hidden: true }, h("button.strip-main", { type: "button", onclick: () => goChannel(V.channelId) }, faces, h("span.grow", null, room, sub)), mic, iconButton("phone-off", "Sesten ayrıl", () => leaveVoice(), { class: "strip-leave" }));
  const el = h("div.dock", null, strip, h("nav.tabs", { "aria-label": "Sekmeler" }, tabs.map(t => t.b)));
  const count = { servers: () => [...S.servers.values()].reduce((n, s) => n + mentionsOf(s), 0) || [...S.servers.values()].some(s => !s.demo && unreadOf(s)) && ".", dms: () => [...S.dms.values()].reduce((n, c) => n + dmUnread(c), 0), inbox: () => S.unseen, me: () => 0 };
  const sig = new Map(), changed = (k, v) => sig.get(k) !== v && (sig.set(k, v), true);
  const draw = frame(() => {
    if (!el.isConnected || !S.me) return;
    const now = here();
    for (const { key, label, b, mark } of tabs) {
      const n = count[key]() || 0; if (!changed(key, `${n}${now === key}`)) continue;
      now === key ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current");
      b.setAttribute("aria-label", label + (n === "." ? ", okunmamış var" : n ? `, ${n} yeni` : "")); mark.className = n === "." ? "tab-mark dot" : "tab-mark badge"; mark.hidden = !n; mark.textContent = n === "." ? "" : n > 99 ? "99+" : n;
    }
    const me = { ...user(S.me.id), status: S.me.status }; if (changed("face", userSig(me) + me.status)) fill(face, avatar(me, 26, { status: true }));
    const c = channel(V.channelId), list = S.voice.get(V.channelId) || []; document.body.classList.toggle("stage-full", !!document.querySelector(".voice-stage.expanded"));
    strip.hidden = !c || S.route.channelId === c.id; document.body.classList.toggle("strip-on", !strip.hidden); if (strip.hidden) return;
    room.textContent = channelName(c);
    sub.textContent = [V.status === "connected" ? list.length < 2 ? "Tek başınasın" : `${list.length} kişi` : V.status === "connecting" ? "Bağlanıyor…" : "Yeniden bağlanıyor…", V.screen && "yayındasın", V.video && "kameran açık", V.deaf && "sağırsın"].filter(Boolean).join(", ");
    if (changed("faces", list.slice(0, 3).map(s => userSig(user(s.user.id))).join())) fill(faces, list.slice(0, 3).map(s => h("span.strip-face", { "data-id": s.user.id }, avatar(user(s.user.id), 30))));
    if (changed("mic", V.muted)) { const label = V.muted ? "Mikrofonu aç" : "Mikrofonu kapat"; mic.setAttribute("aria-label", label); mic.classList.toggle("off", V.muted); mic.replaceChildren(icon(V.muted ? "mic-off" : "mic")); }
  });
  listen("ready route nav message message_delete read mention prefs dms relation notification seen me_update user_update server_add server_remove server_refresh channel_update voice voice:me voice:stats voice:stage", draw);
  listen("voice:level", ({ userId, speaking }) => faces.querySelector(`[data-id="${userId}"]`)?.classList.toggle("speaking", speaking));
  draw(); return el;
}

// ── Mesajlar ──
registerView("dms", el => {
  const list = h("div.phone-rows.chats"), sync = keyed(list, { move: true });
  const draw = frame(() => list.isConnected && paint(sync, [pageLinks().filter(i => i?.key === "arkadaslar"), chatItems().flat().filter(i => i && i.key !== "dms")]));
  el.append(topbar("message-circle", "Mesajlar", iconButton("pencil", "Yeni sohbet", () => newDmModal())), h("div.page", null, h("div.page-inner", null, list)));
  draw(); return on(CHATS, draw);
});

// ── Sen ──
registerView("me", el => {
  const card = h("button.me-head", { type: "button", onclick: e => openProfile(S.me.id, e.currentTarget) }), state = h("div.me-states", { role: "radiogroup", "aria-label": "Durum" }), voice = h("div.me-voice"), links = h("div.phone-rows.boxed"), mine = h("div.phone-rows.boxed"), sync = keyed(links);
  const row = (ic, label, run, note) => h("button.side-link", { type: "button", onclick: run }, icon(ic, 19), h("span.name", null, label), note && h("small", null, note), icon("chevron-right", 16));
  const draw = frame(() => {
    if (!card.isConnected) return;
    const me = { ...user(S.me.id), status: S.me.status }, until = focusHour()?.until;
    fill(card, avatar(me, 64, { status: true }), h("span.grow", null, h("b.ellipsis", null, me.name, botTag(me)), h("small.secret.ellipsis", null, `@${S.me.username}`), subline(me)), h("span.chip", null, "Profilim"));
    fill(state, ["online", "idle", "dnd", "invisible"].map(s => h("button", { type: "button", role: "radio", "aria-checked": String(S.me.status === s), onclick: () => setStatus(s) }, h("i.status-dot", { class: s }), h("span", null, statusName(s)))));
    fill(voice, button(V.muted ? "Mikrofon kapalı" : "Mikrofon açık", toggleMute, { icon: V.muted ? "mic-off" : "mic", kind: V.muted ? "off" : "", "aria-pressed": String(!V.muted) }), button(V.deaf ? "Ses kapalı" : "Ses açık", toggleDeaf, { icon: V.deaf ? "headphone-off" : "headphones", kind: V.deaf ? "off" : "", "aria-pressed": String(!V.deaf) }));
    fill(mine, row("smile", "Özel durum ve etkinlik", () => statusModal()), row("moon-star", "Odak saati", () => focusHours(), until && `${timeOf(until)} bitiyor`), row("settings", "Ayarlar", () => openSettings()));
    paint(sync, pageLinks());
  });
  el.append(topbar("user", "Sen", iconButton("settings", "Ayarlar", () => openSettings())), h("div.page", null, h("div.page-inner", null, card, state, voice, mine, links)));
  draw(); return on("ready me_update user_update relation notification seen voice:me scheduled prefs", draw);
});

// ── Ana ekrana ekleme ── Bir kez önerilir, Ayarlar > Hakkında'dan her zaman kurulur ya da öneri kapatılır.
const ASKED = "scord_kur";
let prompt = null;
const installed = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const apple = /iP(hone|ad|od)/.test(navigator.userAgent);
addEventListener("beforeinstallprompt", e => { if (!phone()) return; e.preventDefault(); prompt = e; });
addEventListener("appinstalled", () => { prompt = null; });
export const installAsked = () => localStorage.getItem(ASKED) === "1";
export const setInstallAsked = v => v ? localStorage.setItem(ASKED, "1") : localStorage.removeItem(ASKED);
export async function install() {
  if (prompt) { const p = prompt; prompt = null; await p.prompt(); return; }
  toast(apple ? "Safari'de Paylaş düğmesine, ardından \"Ana Ekrana Ekle\" satırına dokun." : "Tarayıcının menüsünden \"Ana ekrana ekle\" ya da \"Uygulamayı yükle\" satırına dokun.", { title: installed() ? "SCORD zaten kurulu" : "Ana ekrana ekle", ms: 12_000 });
}
on("ready", () => setTimeout(() => {
  if (!phone() || installed() || installAsked() || !prompt && !apple || V.channelId || document.hidden || !S.me || !(S.servers.size || S.relations.size) || document.querySelector("dialog[open], .popover:popover-open") || document.body.classList.contains("kb-on")) return;
  setInstallAsked(true); toast("Ana ekranından tek dokunuşla, tam ekran açılır.", { title: "SCORD'u telefonuna ekle", ms: 15_000, action: { label: apple ? "Nasıl?" : "Ekle", run: install } });
}, 25_000));
