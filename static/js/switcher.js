// Ctrl+K paleti ve genel klavye kısayolları.
import * as api from "./api.js";
import { PERM, S, can, channel, channelName, dmPeer, focusHour, isMuted, isUnread, on, pref, relation, serverOf, user, named } from "./store.js";
import { add, avatar, fill, h, icon, modal, oops, serverIcon, statusName, toast } from "./ui.js";
import { fold } from "./emoji.js";
import { go, goChannel } from "./router.js";
import { openServer, toggleMuted, toggleStreet } from "./shell.js";
import { SECTIONS } from "./views/settings-nav.js";
import { createChannelModal, createServerFlow, focusHours, inviteModal, openCatchup, openSettings, setTheme, statusModal } from "./lazy.js";
import { newDmModal, startDM } from "./views/friends.js";
import { activeTheme, allThemes, arayuz, focusMode, setArayuz, setFocusMode } from "./look.js";
import { openProfile } from "./views/profile.js";
import { goMessage, jumpMark, jumpMention, jumpUnread } from "./views/chat.js";
import { summary } from "./views/message.js";
import { V, joinVoice, leaveVoice, toggleDeaf, toggleMute } from "./views/voice.js";
import { canMini, micCheck, toggleMini } from "./voice/stage.js";
import { takeClip } from "./voice/clip.js";
import { replayLast } from "./voice/replay.js";
import { pressed } from "./hotkeys.js";

const mac = /Mac|iPhone|iPad/.test(navigator.platform), CTRL = mac ? "⌘" : "Ctrl", ALT = mac ? "⌥" : "Alt";
/** Ayarlardaki kısayol listesi: [[başlık, [[tuşlar, açıklama]]]]. "PTT" yerine seçili bas konuş tuşu, "HK:eylem" yerine seçili ses kısayolu yazılır. */
export const SHORTCUTS = [
  ["Gezinme", [[[CTRL, "K"], "Ara ve geç"], [[ALT, "↑"], "Önceki kanal"], [[ALT, "↓"], "Sonraki kanal"], [[ALT, "Shift", "↑"], "Önceki okunmamış"], [[ALT, "Shift", "↓"], "Sonraki okunmamış"], [[ALT, "U"], "İlk okunmamış mesaj"], [[ALT, "B"], "En eski okunmamış bahsetme"], [[ALT, "K"], "Kaldığın yer"], [[ALT, "G"], "Sokağa çık ya da odaya dön (Sokak arayüzünde)"], [["Esc"], "Pencereyi kapat"]]],
  ["Sohbet", [[[CTRL, "F"], "Kanalda ara"], [["Shift", "Enter"], "Alt satıra geç"], [["↑"], "Kutu boşken son mesajını düzenle"], [[CTRL, "B"], "Kalın"], [[CTRL, "I"], "İtalik"], [[CTRL, "U"], "Altı çizili"], [[CTRL, "Shift", "X"], "Üstü çizili"], [[CTRL, "E"], "Kod"], [[CTRL, "Shift", "K"], "Seçili yazıya bağlantı ekle"], [[CTRL, "Z"], "Kutu boşken az önce gönderdiğini geri al"], [["Esc"], "Kanalı okundu say"], [["R"], "Seçili mesajı yanıtla"], [["E"], "Seçili mesajını düzenle"], [["Delete"], "Seçili mesajı sil"]]],
  ["Ses", [[["HK:mute"], "Mikrofonu aç ya da kapat"], [["HK:deaf"], "Sağırlaştır ya da sesi aç"], [["HK:replay"], "Ne dedi? Son sesleri tekrar dinle"], [["HK:clip"], "Klip al"], [[ALT, "V"], "Sese katıl ya da ayrıl"], [["PTT"], "Bas konuş (açıksa)"], [["M"], "Mikrofon (tek tuş açıksa)"], [["V"], "Sese katıl ya da ayrıl (tek tuş açıksa)"]]],
  ["Uygulama", [[[CTRL, "Shift", "F"], "Odak modu"], [[CTRL, ","], "Ayarlar"], [[CTRL, "/"], "Bu liste"]]],
];

// ── Bulanık eşleşme ──
/** Türkçe karakter farkını yok sayar → {score, at:[eşleşen harf sıraları]} | null */
export function match(query, text) {
  const chars = [...text].map(c => fold(c)[0] || c), hay = chars.join(""), q = [...fold(query)].filter(c => c !== " ").join("");
  if (!q) return { score: 0, at: [] };
  for (let i = hay.indexOf(q); i >= 0; i = hay.indexOf(q, i + 1)) {
    const word = i === 0 || !/[\p{L}\p{N}]/u.test(hay[i - 1]);
    if (word || hay.indexOf(q, i + 1) < 0) return { score: (i === 0 ? 100 : word ? 80 : 60) + (hay.length === q.length ? 20 : 0) - hay.length / 50, at: [...q].map((_, k) => i + k) };
  }
  const at = [];
  for (let i = 0; i < hay.length && at.length < q.length; i++) if (hay[i] === q[at.length]) at.push(i);
  const gap = at.length === q.length ? at.at(-1) - at[0] + 1 - q.length : Infinity;
  return gap <= q.length * 2 ? { score: 40 - gap * 2 - hay.length / 50, at } : null;
}
/** Bütün sözcükler adla ya da alt bilgiyle eşleşmelidir: "genel oyun" → Oyun sunucusundaki #genel. */
function rank(item, words) {
  let score = 0; const at = [];
  for (const w of words) {
    const a = match(w, item.label), b = match(w, `${item.sub || ""} ${item.keys || ""}`);
    if (a && (!b || a.score >= b.score * .6)) { score += a.score; at.push(...a.at); } else if (b && b.score > 40) score += b.score * .5; else return null;
  }
  return { ...item, score: score / words.length + (item.boost || 0), at };
}

// ── Öğeler ──
const chIcon = c => c.kind === "voice" ? "volume-2" : c.view_roles?.length ? "lock" : "hash";
const tile = (ic, cls = "") => h("span.sw-icon", { class: cls }, icon(ic, 18));
function places() {
  const out = [];
  for (const c of S.dms.values()) { const p = c.kind === "dm" && user(dmPeer(c).id); out.push({ key: `k${c.id}`, type: "@", label: channelName(c), sub: p ? "@" + p.username : `${c.members.length} kişilik grup`, art: () => p ? avatar(p, 32, { status: true }) : tile("users"), unread: isUnread(c) && !isMuted(c.id), mentions: c.mentions, boost: 6, run: () => goChannel(c.id) }); }
  for (const s of S.servers.values()) {
    out.push({ key: `s${s.id}`, type: "", label: s.name, sub: "Sunucu", art: () => serverIcon(s, 32), boost: 3, run: () => openServer(s.id) });
    for (const c of s.channels) out.push({ key: `k${c.id}`, type: "#", label: c.name, sub: s.name, art: () => tile(chIcon(c)), unread: isUnread(c) && !isMuted(c.id) && !isMuted(s.id), mentions: c.mentions, run: () => goChannel(c.id) });
  }
  const seen = new Set([...S.dms.values()].filter(c => c.kind === "dm").map(c => dmPeer(c).id));
  for (const u of S.users.values()) if (u.id !== S.me.id && !seen.has(u.id) && u.username && relation(u.id) !== "blocked") {
    const friend = relation(u.id) === "friend";
    out.push({ key: `u${u.id}`, type: "@", label: u.name, sub: `${u.bot ? "Bot, " : ""}@${u.username}`, art: () => avatar(u, 32, { status: true }), boost: friend ? 4 : -4, run: () => friend ? startDM(u.id) : openProfile(u.id) });
  }
  return out;
}
function actions() {
  const c = channel(S.route.channelId), s = serverOf(c) || S.servers.get(S.route.serverId), a = (id, label, ic, run, keys = "") => ({ key: `>${id}`, type: ">", label, sub: "", keys, art: () => tile(ic, "act"), boost: -2, run });
  return [
    a("mic", V.muted ? "Mikrofonu aç" : "Mikrofonu kapat", V.muted ? "mic" : "mic-off", () => toggleMute(), "ses sustur"),
    a("deaf", V.deaf ? "Sesi aç" : "Sağırlaştır", V.deaf ? "headphones" : "headphone-off", () => toggleDeaf(), "kulaklık"),
    V.channelId && a("leave", "Sesten ayrıl", "phone-off", () => leaveVoice(), "kapat arama"), V.channelId && a("replay", "Ne dedi? Son sesleri tekrar dinle", "history", () => replayLast(), "tekrar geri sar duymadım"), V.channelId && a("clip", "Klip al", "scissors", () => takeClip(), "yayın kaydet son 30 saniye"),
    V.channelId && canMini && a("mini", "Mini pencere", "picture-in-picture-2", () => toggleMini(), "üstte oyun küçük"), a("micheck", "Mikrofon kontrolü", "ear", () => micCheck(), "dene test ses gelmiyor"),
    a("server", "Yeni sunucu oluştur", "plus", () => createServerFlow(), "ekle kur"), a("dm", "Yeni sohbet başlat", "message-circle", () => newDmModal(), "grup mesaj"), a("status", "Özel durumunu ayarla", "smile", () => statusModal(), "emoji etkinlik oynuyor"),
    c && a("mutech", `${c.server_id ? "#" : ""}${channelName(c)}: ${isMuted(c.id) ? "sesini aç" : "sessize al"}`, isMuted(c.id) ? "bell" : "bell-off", () => toggleMuted(c.id), "bildirim kanal sustur"),
    s && a("mutesv", `${s.name}: ${isMuted(s.id) ? "sesini aç" : "sessize al"}`, isMuted(s.id) ? "bell" : "bell-off", () => toggleMuted(s.id), "bildirim sunucu sustur"),
    s && a("read", `${s.name}: tümünü okundu say`, "check-check", () => api.post(`/servers/${s.id}/read`).catch(oops)),
    s && can(s.id, PERM.INVITE) && a("invite", `${s.name}: davet et`, "user-plus", () => inviteModal(s.id), "arkadaş çağır"),
    s && can(s.id, PERM.MANAGE_CHANNELS) && a("channel", `${s.name}: kanal oluştur`, "hash", () => createChannelModal(s.id)),
    ...[["", "Ana sayfa", "home"], ["arkadaslar", "Arkadaşlar", "users"], ["akis", "Akış", "newspaper"], ["kesfet", "Keşfet", "compass"], ["bildirimler", "Bildirimler", "bell"], ["kelime", "Günün kelimesi", "spell-check"], ["kaydedilenler", "Kaydedilenler", "bookmark"]].map(([p, l, ic]) => a(`go${p}`, l, ic, () => go(p), "git sayfa")),
    ...["online", "idle", "dnd", "invisible"].map(v => a(`st${v}`, `Durum: ${statusName(v)}`, "circle-dot", () => api.patch("/me", { status: v }).catch(oops))),
    a("catchup", "Kaçırdıkların", "history", () => openCatchup(), "özet okunmamış neler oldu"), a("unread", "İlk okunmamış mesaja git", "arrow-up", firstUnread, "atla"), a("mention", "En eski bahsetmeye git", "at-sign", () => jumpMention(), "atla"), a("mark", "Kaldığın yere git", "book-marked", () => jumpMark(), "buraya kadar okudum işaret"),
    focusHour() ? a("quiet", "Odağı bitir", "moon-star", () => api.del("/me/focus").catch(oops), "odak saati") : a("quiet", "Odak saati başlat", "moon-star", () => focusHours(), "rahatsız etme süre pomodoro"),
    arayuz() === "sokak" && a("street", "Sokağa çık", "building-2", () => toggleStreet(), "bütün sunucular binalar harita"), a("layout", `Arayüzü değiştir: ${arayuz() === "sokak" ? "Klasik" : "Sokak"}`, "panel-left", () => setArayuz(arayuz() === "sokak" ? "klasik" : "sokak"), "görünüm düzen sokak klasik yeni"),
    a("focus", focusMode() ? "Odak modundan çık" : "Odak modu", focusMode() ? "minimize" : "focus", () => setFocusMode(!focusMode()), "üyeleri kenar çubuğunu gizle sade"),
    ...allThemes().filter(([id]) => id !== activeTheme()).map(([id, n]) => a(`th${id}`, `Tema: ${n}`, "palette", () => setTheme(id), "tema değiştir görünüm")),
    ...SECTIONS.filter(([id]) => id !== "site" || S.me.site_admin).map(([id, n, ic]) => a(`set${id}`, `Ayarlar: ${n}`, ic, () => openSettings(id))),
    a("logout", "Çıkış yap", "log-out", async () => (await import("./main.js")).logout().catch(oops), "oturum kapat"),
  ].filter(Boolean);
}
const RECENT = "scord_recent", recent = () => { try { return JSON.parse(localStorage.getItem(RECENT)) || []; } catch { return []; } };
const remember = key => localStorage.setItem(RECENT, JSON.stringify([key, ...recent().filter(k => k !== key)].slice(0, 40)));
on("route", r => { if (r?.name === "channel" && channel(r.channelId)) remember(`k${r.channelId}`); });

// ── Palet ──
let pal = null;
const FILTERS = [["", "Hepsi"], ["#", "Kanallar"], ["@", "Kişiler"], ["?", "Mesajlar"], [">", "Eylemler"]];
/** Görebildiğim bütün sohbetlerde arar; en yeniler önce. */
async function findMessages(q) {
  const { messages } = await api.get("/search", { q });
  return messages.map(m => { const c = channel(m.channel_id), where = !c ? "Sohbet" : c.server_id ? `${serverOf(c).name} / #${c.name}` : channelName(c), text = summary(m);
    const i = fold(text).indexOf(fold(q)), from = i > 40 ? i - 30 : 0, label = (from ? "…" : "") + text.slice(from, from + 90);
    return { key: `?${m.id}`, type: "?", label, at: null, sub: `${where}, ${named(m.author)}`, art: () => m.author.id ? avatar(user(m.author.id).username === "?" ? m.author : user(m.author.id), 32) : tile("message-circle"), run: () => goMessage(m.channel_id, m.id, m.thread_id) }; });
}
export function openSwitcher(start = "") {
  if (pal) return pal.close();
  let rows = [], active = 0, found = { q: "", list: [], busy: false, error: "" }, timer;
  const all = [...places(), ...actions()], byKey = new Map(all.map(i => [i.key, i]));
  const list = h("div.sw-list", { role: "listbox", id: "sw-list", "aria-label": "Sonuçlar" });
  const input = h("input", { placeholder: "Kanal, kişi, mesaj ya da eylem ara", "aria-label": "Ara ve geç", role: "combobox", "aria-expanded": "true", "aria-controls": "sw-list", autocomplete: "off", spellcheck: false, maxLength: 80, value: start });
  const chips = h("div.sw-chips", null, FILTERS.map(([p, l]) => h("button.chip", { type: "button", dataset: { p }, tabIndex: -1, onclick: () => setPrefix(p) }, p && h("kbd", null, p), l)));
  const prefix = () => FILTERS.some(([p]) => p && p === input.value[0]) ? input.value[0] : "";
  const setPrefix = p => { input.value = p + input.value.slice(prefix().length).trimStart(); input.focus(); draw(); };
  const mark = (text, at) => { if (!at?.length) return text; const set = new Set(at); return [...text].map((c, i) => set.has(i) ? h("mark", null, c) : c); };
  const run = i => { const item = rows[i]; if (!item) return; if (!/^[>?]/.test(item.key)) remember(item.key); m.close(); Promise.resolve(item.run()).catch(oops); };
  const select = (i, scroll = true) => {
    if (!rows.length) return input.removeAttribute("aria-activedescendant");
    active = (i + rows.length) % rows.length;
    const opts = list.querySelectorAll("[role=option]");
    opts.forEach((o, k) => o.setAttribute("aria-selected", String(k === active)));
    input.setAttribute("aria-activedescendant", `sw-${active}`);
    if (scroll) active ? opts[active].scrollIntoView({ block: "nearest" }) : (list.scrollTop = 0);
  };
  const row = (item, i) => h("button.sw-row", { type: "button", role: "option", id: `sw-${i}`, tabIndex: -1, onclick: () => run(i), onpointermove: () => i !== active && select(i, false) },
    item.art(), h("span.sw-name.ellipsis", null, mark(item.label, item.at)), item.sub && h("small.ellipsis", null, item.sub), h("span.grow"), item.mentions ? h("span.badge", null, item.mentions) : item.unread && h("i.sw-dot", { role: "img", "aria-label": "Okunmamış" }), h("span.sw-enter", null, icon("corner-down-right", 15)));
  function draw() {
    const p = prefix(), words = input.value.slice(p.length).trim().split(/\s+/).filter(Boolean), pool = p ? all.filter(i => i.type === p) : all, here = `k${S.route.channelId}`;
    chips.childNodes.forEach(c => c.setAttribute("aria-pressed", String(c.dataset.p === p)));
    let groups;
    const text = input.value.slice(p.length).trim(), wants = (!p || p === "?") && text.length >= (p ? 2 : 3);
    if (wants && found.q !== text) {
      found = { q: text, list: [], busy: true, error: "" }; clearTimeout(timer);
      const mine = found; timer = setTimeout(() => findMessages(text).then(l => { mine.list = l; }, e => { mine.error = e.message; }).then(() => { mine.busy = false; if (pal && found === mine) { const at = active; draw(); if (at < rows.length) select(at); } }), 300);
    }
    if (p === "?") groups = [["", wants ? found.list : []]];
    else if (words.length) groups = [["", pool.map(i => rank(i, words)).filter(Boolean).sort((a, b) => b.score - a.score).slice(0, 40)], ["Mesajlar", wants ? found.list.slice(0, 6) : []]];
    else if (p) groups = [["", pool.sort((a, b) => !!b.unread - !!a.unread || (b.boost || 0) - (a.boost || 0)).slice(0, 80)]];
    else {
      const unread = all.filter(i => i.unread && i.key !== here).sort((a, b) => (b.mentions || 0) - (a.mentions || 0)).slice(0, 6), taken = new Set([here, ...unread.map(i => i.key)]);
      const been = recent().map(k => byKey.get(k)).filter(Boolean), past = been.filter(i => !taken.has(i.key)), home = i => i.key[0] === "s" ? i.key : i.type === "#" && `s${channel(+i.key.slice(1))?.server_id}`, now = `s${serverOf(channel(S.route.channelId))?.id || S.route.serverId}`;
      const servers = [...new Set(been.map(home))].filter(k => k && k !== now).map(k => byKey.get(k)).filter(Boolean);
      groups = [["Okunmamış", unread], ["Son gittiklerin", past.filter(i => i.type === "#").slice(0, 5)], ["Son konuştukların", past.filter(i => i.type === "@").slice(0, 5)], ["Son sunucuların", servers.slice(0, 4)], ["Hızlı eylemler", actions().slice(0, 6)]];
    }
    rows = groups.flatMap(g => g[1]);
    let i = 0;
    fill(list, rows.length ? groups.map(([title, items]) => items.length ? [title && h("div.sw-title", { role: "presentation" }, title), items.map(item => row(item, i++))] : null)
      : h("div.sw-empty", null, icon("search", 26), h("b", null, wants && found.busy ? "Mesajlarda aranıyor…" : wants && found.error ? "Mesajlarda aranamadı" : p === "?" && !wants ? "Bütün mesajlarında ara" : "Sonuç yok"), h("span", null, wants && found.busy ? "" : wants && found.error ? found.error : p === "?" ? "En az iki harf yaz. Görebildiğin bütün kanallar ve özel sohbetler taranır." : p ? "Filtreyi kaldırıp yeniden dene." : "Yazımı kontrol et ya da daha kısa yaz.")));
    select(0);
  }
  input.oninput = draw;
  input.onkeydown = e => {
    if (e.isComposing) return;
    const step = { ArrowDown: 1, ArrowUp: -1, PageDown: 8, PageUp: -8 }[e.key];
    if (step) { e.preventDefault(); select(Math.abs(step) === 1 ? active + step : Math.max(0, Math.min(rows.length - 1, active + step))); }
    else if (e.key === "Enter") { e.preventDefault(); run(active); }
    else if (e.key === "Tab") { e.preventDefault(); const k = FILTERS.findIndex(([p]) => p === prefix()); setPrefix(FILTERS.at((k + (e.shiftKey ? -1 : 1)) % FILTERS.length)[0]); }
    else if (e.key === "Escape" && input.value) { e.preventDefault(); input.value = ""; draw(); }
  };
  const m = modal({ title: "Ara ve geç", bare: true, size: "sw-modal", onclose: () => { pal = null; } });
  add(m.body, h("div.sw-top", null, icon("search", 20), input, h("kbd", null, "Esc")), chips, list, h("div.sw-foot", null, h("span", null, h("kbd", null, "↑"), h("kbd", null, "↓"), " gez"), h("span", null, h("kbd", null, "Enter"), " aç"), h("span", null, h("kbd", null, "Tab"), " filtre")));
  pal = m; draw(); input.focus();
}
document.addEventListener("scord:switcher", () => S.me && openSwitcher());

// ── Genel kısayollar ──
/** Kenar çubuğundaki sırayla: kategoriler ilk görüldükleri yerde toplanır. */
function ordered(s) { const g = new Map(); for (const c of s.channels) (g.get(c.category) || g.set(c.category, []).get(c.category)).push(c); return [...g.values()].flat(); }
const dms = () => [...S.dms.values()].sort((a, b) => Math.max(b.last_message_id, b.id) - Math.max(a.last_message_id, a.id));
function step(dir, unreadOnly) {
  const here = S.route.channelId, s = serverOf(channel(here)) || S.servers.get(S.route.serverId);
  let list = unreadOnly ? [...dms(), ...[...S.servers.values()].filter(x => !isMuted(x.id)).flatMap(ordered)] : s ? ordered(s) : dms();
  const at = list.findIndex(c => c.id === here), n = list.length;
  for (let k = 1; k <= n; k++) {
    const c = list[((at < 0 ? (dir > 0 ? -1 : n) : at) + dir * k + n * 2) % n];
    if (c.id !== here && (!unreadOnly || (isUnread(c) && !isMuted(c.id)))) return goChannel(c.id);
  }
  if (unreadOnly) toast("Hepsini okudun.", { kind: "ok", ms: 1800 });
}
const firstUnread = () => { if (!jumpUnread()) step(1, true); }; // açık sohbette yoksa okunmamışı olan sıradaki sohbet
const JUMPS = { KeyG: toggleStreet, KeyU: firstUnread, KeyB: () => jumpMention().catch(oops), KeyK: jumpMark };
/** Sesteyse ayrılır; değilse açık ses kanalına, yoksa sunucunun önce dolu, sonra ilk ses kanalına girer. */
function switchVoice() {
  if (V.channelId) return leaveVoice();
  const here = channel(S.route.channelId), s = serverOf(here) || S.servers.get(S.route.serverId), rooms = s ? ordered(s).filter(c => c.kind === "voice") : [];
  const room = here?.kind === "voice" ? here : rooms.find(c => S.voice.has(c.id)) || rooms[0];
  if (room) joinVoice(room.id); else toast(s ? "Bu sunucuda ses kanalı yok." : "Önce bir sunucu aç.");
}
document.addEventListener("keydown", e => {
  const bare = S.me && pref("voiceKeys") && S.route.name !== "word" && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && !e.isComposing && !e.target.closest?.("input, textarea, select, [contenteditable], .msg") && !document.querySelector("dialog[open], .popover");
  if (bare && (e.code === "KeyM" || e.code === "KeyV") && e.code !== pref("pttKey")) { e.preventDefault(); return e.code === "KeyM" ? toggleMute() : switchVoice(); }
  if (!S.me || e.isComposing || e.repeat && !e.altKey) return;
  if (pressed(e)) return;
  const ctrl = (e.ctrlKey || e.metaKey) && !e.altKey, key = e.key.toLowerCase();
  const run = ctrl && !e.shiftKey && key === "k" ? () => openSwitcher()
    : ctrl && e.shiftKey && key === "f" ? () => setFocusMode(!focusMode())
    : e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.code === "KeyV" && !document.querySelector("dialog[open]") ? switchVoice
    : e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && !document.querySelector("dialog[open]") && JUMPS[e.code] && !(e.repeat && e.code === "KeyG") ? JUMPS[e.code]
    : ctrl && key === "," ? () => openSettings() : ctrl && key === "/" ? () => openSettings("kisayol")
    : e.altKey && !e.ctrlKey && !e.metaKey && (key === "arrowup" || key === "arrowdown") && !document.querySelector("dialog[open]") ? () => step(key === "arrowup" ? -1 : 1, e.shiftKey) : null;
  if (!run) return;
  e.preventDefault(); run();
});
