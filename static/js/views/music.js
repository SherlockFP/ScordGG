// Müzik botunun arayüzü: başka kanallarda gezerken de açık kalan çalar, kanal listesindeki bot, sahne kartı ve sohbet komutları.
import * as api from "../api.js";
import { S, channel, emit, on, pref, setPref, user } from "../store.js";
import { button, busy, confirmBox, duration, field, fill, h, icon, iconButton, menu, modal, oops, pickFile, popover, promptBox, range, segmented, spinner, toast, toggle } from "../ui.js";
import { keyed } from "../keyed.js";
import { V } from "../voice/engine.js";
import { M, act, addFiles, addItems, addList, addPlaylist, addText, attach, botOf, hide, hush, isDj, isLink, listOf, mayControl, mineNow, position, silent, togglePlay, unblock, uploads } from "../music.js";

const cur = () => M.state?.current || null;
const listening = () => !!M.state && M.channelId === V.channelId;
const hue = s => [...s].reduce((a, c) => (a * 31 + c.codePointAt(0)) % 360, 7);
/** Kapak: YouTube küçük resmi ya da addan türeyen renkli plak. */
const art = (t, cls = "") => h("span.mp-art", { class: cls, style: { "--hue": hue(t.title) } }, icon("disc-3", 20), t.kind === "yt" && h("img", { src: `https://i.ytimg.com/vi/${t.id}/mqdefault.jpg`, alt: "", loading: "lazy", draggable: false, onerror: e => e.target.remove() }));
const bars = () => h("i.mp-bars", { "aria-hidden": "true" }, h("i"), h("i"), h("i"), h("i"));
const same = t => `${t.kind}:${t.id}`;

// ── Eylemler ──
const inRoom = () => V.channelId ? true : (toast("Önce bir ses kanalına katıl.", { title: "Müzik botu" }), false);
const nothing = () => { toast("Şu an çalan bir şey yok. Başlatmak için !çal yazıp şarkının adını ya da bağlantısını ekle.", { title: "Müzik botu" }); };
function report(r) {
  toast(r.started ? `${r.title} çalıyor` : r.added > 1 ? `${r.added} şarkı sıraya eklendi` : `${r.title} sıraya eklendi`, { kind: "ok", title: "Müzik botu", ms: 3000 });
  if (r.skipped) toast(`Sıra dolduğu için ${r.skipped} şarkı eklenmedi.`);
}
/** Şarkı adı ya da bağlantısı çalar. */
export async function playText(q, where = "end") {
  if (!inRoom()) return false;
  const done = toast(listOf(q) ? "Çalma listesi okunuyor…" : isLink(q) ? "Şarkı ekleniyor…" : `Şarkı aranıyor: “${q}”`, { title: "Müzik botu", ms: 15000 });
  try {
    report(await addText(q, where));
    if (listOf(q) && isLink(q) && !/list=RD/.test(q) && /[?&]v=|youtu\.be\/[\w-]/.test(q)) toast("Bağlantı bir çalma listesine ait.", { action: { label: "Tamamını ekle", run: () => addList(listOf(q)).then(report, oops) } });
  } finally { done(); }
}
export async function playItems(items, where) { if (inRoom()) await addItems(items, where).then(report, oops); }
async function playFiles(files, where) { if (inRoom() && files.length) await addFiles(files, where).then(report, oops); }
const stopHere = () => { hush(true); toast("Müzik yalnızca sende durduruldu. Kanaldaki yayını başlatan kişi ya da yetkili bir rol durdurabilir.", { title: "Müzik botu", action: { label: "Devam et", run: () => hush(false) } }); };
const stopAll = () => act("stop");
const skip = () => mayControl() || mineNow() ? act("next", { key: cur().key }) : act("vote", { key: cur().key });
function skipOrVote() {
  if (mayControl() || mineNow()) return skip();
  const voted = M.state.votes.includes(S.me.id); if (voted) return toast("Oyun zaten sayıldı.");
  const left = M.state.need - M.state.votes.length - 1; skip();
  if (left > 0) toast(`Geçme oyun sayıldı, ${left} oy daha gerekiyor.`, { title: "Müzik botu" });
}
const REPEAT = { off: ["repeat", "Tekrar kapalı", "all"], all: ["repeat", "Sıra tekrarlanıyor", "one"], one: ["repeat-1", "Şarkı tekrarlanıyor", "off"] };
const setVolume = v => setPref("musicVolume", Math.max(0, Math.min(100, v)));

// ── Komutlar ── "!çal", "/play", "@müzik p" aynı şeydir; mesaj olarak gönderilmez
const need = fn => (c, a) => listening() ? fn(a, c) : (nothing(), undefined);
export const MUSIC_COMMANDS = [
  { name: "play", alias: ["p", "çal", "cal"], args: "şarkı ya da bağlantı", text: "Müzik çal", icon: "disc-3", top: true, run: (c, a) => { if (a) return playText(a); if (inRoom()) { if (M.state && (silent() || !M.state.playing)) togglePlay(); openMusic("ekle"); } } },
  { name: "skip", alias: ["geç", "gec"], args: "yeni şarkı", text: "Şarkıyı geç", icon: "skip-forward", run: need(a => a ? playText(a, "now") : skipOrVote()) },
  { name: "stop", alias: ["dur"], text: "Müziği durdur", icon: "square", run: need(() => mayControl() ? stopAll() : stopHere()) },
  { name: "pause", alias: ["duraklat"], text: "Müziği duraklat", icon: "pause", run: need(() => mayControl() ? act("pause") : stopHere()) },
  { name: "resume", alias: ["devam"], text: "Müziği sürdür", icon: "play", run: need(() => { if (silent()) hush(false); if (!M.state.playing) act("play"); }) },
  { name: "queue", alias: ["q", "sira", "sıra", "kuyruk"], text: "Müzik sırasını aç", icon: "list-music", run: () => { if (inRoom()) openMusic("sira"); } },
  { name: "loop", alias: ["repeat", "tekrar"], args: "kapalı, şarkı ya da sıra", text: "Tekrarı değiştir", icon: "repeat", run: need(a => {
    const mode = { "": REPEAT[M.state.repeat][2], off: "off", kapali: "off", kapalı: "off", one: "one", şarkı: "one", sarki: "one", all: "all", queue: "all", sıra: "all", sira: "all" }[a.toLocaleLowerCase("tr")] || { ONE: "one", QUEUE: "all" }[a.toUpperCase()];
    if (!mode) return toast("Tekrar için kapalı, şarkı ya da sıra yaz."), false;
    act("repeat", { mode }); if (mayControl()) toast(REPEAT[mode][1], { title: "Müzik botu", ms: 2500 });
  }) },
  { name: "shuffle", alias: ["karıştır", "karistir"], text: "Müzik sırasını karıştır", icon: "shuffle", run: need(() => act("shuffle")) },
  { name: "volume", alias: ["vol", "ses"], args: "0-100", text: "Müziğin sendeki sesini ayarla", icon: "volume-2", run: (c, a) => {
    if (!a) return void toast(`Müziğin sesi sende %${pref("musicVolume")}.`, { title: "Müzik botu" });
    if (!/^%?\d{1,3}%?$/.test(a)) return toast("0 ile 100 arasında bir sayı yaz."), false;
    setVolume(+a.replace(/%/g, "")); toast(`Müziğin sesi sende %${pref("musicVolume")} oldu.`, { title: "Müzik botu", ms: 2500 });
  } },
  { name: "np", alias: ["çalan", "calan"], text: "Şu an çalanı göster", icon: "audio-lines", run: need(() => void toast(`${cur().title} · ${duration(position())}${M.length ? ` / ${duration(M.length)}` : ""} · ekleyen ${cur().by.name}`, { title: "Şu an çalıyor", ms: 7000 })) },
  { name: "kickmusic", alias: ["stopmusic", "müziğiçıkar"], text: "Müzik botunu kanaldan çıkar", icon: "log-out", run: need(stopAll) },
  { name: "music", alias: ["müzik", "muzik"], args: "play, skip, stop…", text: "Müzik botu", icon: "music", hidden: true, run: (c, a) => {
    const [, sub, rest] = /^(\S*)\s*([^]*)$/.exec(a), cmd = find(sub);
    if (cmd && cmd.name !== "music") return cmd.run(c, rest.trim());
    if (!sub) return void (inRoom() && openMusic("ekle"));
    toast("Kullanım: !p şarkı, !skip [şarkı], !stop, !pause, !resume, !queue, !loop, !shuffle, !volume 40, !np", { title: "Müzik botu", ms: 9000 }); return false;
  } },
].map(c => ({ ...c, bang: true }));
const find = word => { const w = word.toLocaleLowerCase("tr"), e = word.toLowerCase(); return MUSIC_COMMANDS.find(c => c.name === e || c.alias.includes(w) || c.alias.includes(e)); };
/** Yazılan metin müzik komutuysa {run, args}. "müzik çok güzel" gibi sıradan cümleler komut sayılmaz. */
export function musicCommand(text) {
  let m = /^[!/](\S+)\s*([^]*)$/u.exec(text), cmd = m && find(m[1]);
  if (!cmd && (m = /^@(?:music|muzik|müzik)\s+(\S+)\s*([^]*)$/iu.exec(text))) cmd = find(m[1]);
  if (!cmd && (m = /^(?:music|muzik|müzik)\s+(p|play|stop|stopmusic|skip)(?:\s+([^]*))?$/iu.exec(text))) cmd = find(m[1]);
  return cmd ? { run: cmd.run, args: (m[2] || "").trim() } : null;
}

// ── Satır, menü ──
function trackMenu(e, t, queued) {
  const i = queued ? M.state.queue.findIndex(x => x.key === t.key) : -1, may = queued && mayControl(), move = to => act("move", { key: t.key, to });
  menu(e, [
    may && { label: "Şimdi çal", icon: "play", run: () => act("jump", { key: t.key }) },
    may && i > 0 && { label: "Sıradaki yap", icon: "corner-down-right", run: () => move(0) },
    may && i > 0 && { label: "Yukarı taşı", icon: "arrow-up", run: () => move(i - 1) },
    may && i >= 0 && i < M.state.queue.length - 1 && { label: "Aşağı taşı", icon: "arrow-down", run: () => move(i + 1) },
    !queued && listening() && mayControl() && { label: "Şimdi çal", icon: "play", run: () => playItems([t], "now") },
    !queued && listening() && mayControl() && { label: "Sıradaki yap", icon: "corner-down-right", run: () => playItems([t], "next") },
    { label: "Listeye ekle", icon: "list-plus", run: () => saveTo(e, [t]) },
    t.kind === "yt" && { label: "YouTube'da aç", icon: "external-link", run: () => open(`https://www.youtube.com/watch?v=${t.id}`, "_blank", "noopener") },
  ]);
}
function row(t, { sub, queued, ...tools } = {}) {
  const more = iconButton("ellipsis", "Seçenekler", e => trackMenu(e.currentTarget, t, queued), { class: "small" });
  return h("div.mp-row", { oncontextmenu: e => trackMenu(e, t, queued) }, tools.lead, art(t), h("span.grow", null, h("b.ellipsis", null, t.title), h("small.ellipsis", null, sub ?? t.artist)), t.length ? h("time", null, duration(t.length)) : null, tools.tail, more);
}
const adder = t => iconButton("plus", "Sıraya ekle", busy(() => playItems([t])), { class: "small" });

// ── Çalma listeleri ──
let lists = null, listsFor;
const serverId = () => channel(V.channelId)?.server_id || null;
async function loadLists(force) {
  const sid = serverId();
  if (force || !lists || listsFor !== sid) { lists = await api.get("/music/playlists", { server_id: sid }); listsFor = sid; }
  return lists;
}
const slim = items => items.map(({ kind, id, title, artist, length }) => ({ kind, id, title, artist, length }));
async function newList(items) {
  const name = h("input.input", { maxLength: 60, placeholder: "Gece sürüşü" }); let scope = "me";
  modal({ title: "Yeni çalma listesi", subtitle: items.length ? `${items.length} şarkı kaydedilecek.` : "", size: "small", body: [field("Liste adı", name),
    serverId() && h("div.field", null, h("span.field-label", null, "Kimler kullanabilir?"), segmented([["me", "Yalnızca ben"], ["server", "Bu sunucu"]], scope, v => { scope = v; }, "Kimler kullanabilir?"))],
  actions: [{ label: "Vazgeç" }, { label: "Kaydet", kind: "primary", run: async () => {
    if (!name.value.trim()) { name.focus(); return false; }
    await api.post("/music/playlists", { name: name.value, server_id: scope === "server" ? serverId() : null, items: slim(items) });
    toast("Çalma listesi kaydedildi.", { kind: "ok" }); await loadLists(true); emit("music:lists");
  } }] });
  name.focus();
}
async function editList(p, body) { await api.patch(`/music/playlists/${p.id}`, body); await loadLists(true); emit("music:lists"); }
async function saveTo(anchor, items) {
  const all = await loadLists().catch(oops); if (!all) return;
  menu(anchor instanceof Event && !(anchor.clientX) ? document.querySelector(".mp") : anchor, [{ title: "Listeye ekle" }, ...all.filter(p => p.editable).map(p => ({ label: p.name, icon: p.server_id ? "users" : "user", run: () => {
    const fresh = items.filter(t => !p.items.some(x => same(x) === same(t)));
    if (!fresh.length) return toast("Bu şarkı listede zaten var.");
    editList(p, { items: slim([...p.items, ...fresh]) }).then(() => toast(`${p.name} listesine eklendi.`, { kind: "ok" }), oops);
  } })), { label: "Yeni liste", icon: "plus", run: () => newList(items) }]);
}

// ── Ayarlar kutusu ──
function settingsPop(anchor) {
  const eq = { ...pref("musicEq") }, isYt = cur()?.kind === "yt", band = (key, label) => range(label, eq[key], { min: -12, max: 12, unit: " dB", oninput: v => { eq[key] = v; setPref("musicEq", { ...eq }); } });
  const bands = h("fieldset.mp-eq", { disabled: isYt }, band("bass", "Bas"), band("mid", "Orta"), band("treble", "Tiz"));
  const p = popover(anchor, h("div.mp-settings", null, h("h3", null, "Müzik ayarları"),
    duckOptions(),
    isDj() && toggle("DJ modu", !!M.state?.dj, v => act("dj", { on: v }), "Müziği yalnızca Müzik kontrolü yetkisi olanlar yönetir ve ekler. Diğerleri geçmek için oy verebilir."),
    h("h4", null, "Ekolayzer"), isYt ? h("p.muted", null, "YouTube, sesinin işlenmesine izin vermez. Ekolayzer yüklediğin ses dosyalarında çalışır.") : null, bands,
    !isYt && button("Düz yap", () => { setPref("musicEq", { bass: 0, mid: 0, treble: 0 }); p.close(); }, { kind: "small ghost" })), { side: "top" });
}

/** Botun sağ tık menüsü: sesi, bende durdurma, kanaldan çıkarma. */
export function botMenu(e, channelId) {
  const here = channelId === V.channelId && listening();
  menu(e, [
    here ? { label: "Çaları aç", icon: "disc-3", run: () => openMusic() } : { label: "Dinlemek için kanala katıl", icon: "volume-2", run: async () => (await import("./voice.js")).joinVoice(channelId) },
    here && { label: "Müziğin sesi", icon: "volume-2", run: () => popover(document.querySelector(".mp:not([hidden])") || e, h("div.volume-pop", null, range("Müzik botu (yalnızca sende)", pref("musicVolume"), { oninput: setVolume })), { side: "top" }) },
    here && { label: silent() ? "Bende devam ettir" : "Yalnızca bende durdur", icon: silent() ? "play" : "volume-x", run: () => hush(!silent()) },
    here && mayControl() && "-",
    here && mayControl() && { label: "Müzik botunu çıkar", icon: "log-out", danger: true, run: stopAll },
  ]);
}
const botFace = () => h("span.mb-face", { "aria-hidden": "true" }, icon("disc-3", 15));
export const botSig = id => { const b = botOf(id); return b && [b.title, b.playing, id === V.channelId && silent()]; };
/** Kanal listesindeki bot satırı. */
export function botRow(id) {
  const b = botOf(id);
  return h("button.voice-person.mb-row", { type: "button", "aria-label": `Müzik botu, ${b.title}`, "data-tip": b.title, onclick: e => id === V.channelId ? openMusic() : botMenu(e, id), oncontextmenu: e => botMenu(e, id) },
    botFace(), h("span.grow", null, h("b.ellipsis", null, "Müzik botu"), h("small.ellipsis", null, b.title)), id === V.channelId && silent() ? icon("volume-x", 14) : b.playing ? bars() : icon("pause", 14));
}
/** Sahnedeki kart; paint() durumu yeniler. */
export function botTile() {
  const cover = h("div.mb-cover"), title = h("b.ellipsis"), sub = h("small.ellipsis"), name = h("span.tile-name", null, icon("disc-3", 14), h("span", null, "Müzik botu")), state = h("span.mb-state");
  const node = h("div.tile.t-music", { tabIndex: 0, role: "button", "aria-label": "Müzik botu, çaları aç", onclick: () => openMusic(), onkeydown: e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openMusic(); } }, oncontextmenu: e => botMenu(e, V.channelId) }, cover, h("div.mb-now", null, title, sub), state, name);
  let shown = "";
  node.paint = () => {
    const t = cur(); if (!t) return;
    const sig = `${same(t)}|${t.title}|${M.state.playing}|${silent()}`; if (sig === shown) return; shown = sig;
    fill(cover, art(t, "big")); title.textContent = t.title; sub.textContent = silent() ? "Sende durduruldu" : M.state.playing ? t.artist || `Ekleyen: ${t.by.name}` : "Duraklatıldı"; fill(state, M.state.playing && !silent() && bars()); node.classList.toggle("turning", M.state.playing && !silent());
  };
  node.paint();
  return node;
}

// ── Çalar ──
const POS = "scord_music_dock_pos"; // eski sürümle aynı anahtar ve biçim: {left, top}
let dock = null, open = false, tab = "sira";
/** Çaları açar. bolum: sira | ekle | listeler | gecmis */
export function openMusic(section) {
  if (!inRoom()) return;
  dock ||= build();
  open = true; if (section === "ekle") tab = "sira"; else if (section) tab = section;
  if (M.hidden) hide(false);
  dock.draw(true);
  if (section === "ekle") dock.focus();
}

function build() {
  const cover = h("div.mp-cover"), slot = h("div.mp-slot"), video = h("div.mp-video", null, slot, cover); attach(slot);
  const face = h("span.mp-face"), title = h("b.ellipsis"), sub = h("small.ellipsis");
  const swap = (b, ic, label) => { if (b.dataset.sig === ic + label) return; b.dataset.sig = ic + label; b.dataset.tip = label; b.setAttribute("aria-label", label); b.replaceChildren(icon(ic, +b.dataset.size || 20)); };
  const mPlay = iconButton("pause", "", togglePlay), mNext = iconButton("skip-forward", "", skipOrVote);
  const grow = iconButton("chevron-up", "", () => { open = !open; draw(true); }), close = iconButton("x", "Çaları gizle", () => {
    open = false;
    if (cur()?.kind === "yt" && !M.hushed) toast("YouTube videosu gizliyken çalamaz, bu yüzden sende durdu.", { action: { label: "Geri aç", run: () => openMusic() } });
    hide(true);
  });
  const head = h("header.mp-head", null, face, h("span.grow", null, title, sub), h("span.mp-quick", null, mPlay, mNext), h("span.mp-win", null, grow, close));

  const time = h("time", null, "0:00"), left = h("time", null, "0:00");
  const seek = h("input.range", { type: "range", min: 0, max: 1, step: 1, value: 0, "aria-label": "Konum" }); let dragging = false;
  const paint = el => el.style.setProperty("--p", `${(el.value - el.min) / (el.max - el.min || 1) * 100}%`);
  seek.oninput = () => { dragging = true; paint(seek); time.textContent = duration(+seek.value); };
  seek.onchange = () => { dragging = false; act("seek", { pos: +seek.value }); };
  const shuffle = iconButton("shuffle", "Sırayı karıştır", () => act("shuffle")), prev = iconButton("skip-back", "Önceki", () => act("prev")), play = h("button.mp-play", { type: "button", onclick: togglePlay, dataset: { size: 24 } }), next = iconButton("skip-forward", "", skipOrVote), repeat = iconButton("repeat", "", () => act("repeat", { mode: REPEAT[M.state.repeat][2] }));
  const vol = h("input.range", { type: "range", min: 0, max: 100, "aria-label": "Müziğin sesi, yalnızca sende", oninput: () => { setVolume(+vol.value); paint(vol); } }), mute = iconButton("volume-2", "", () => { const v = pref("musicVolume"); if (v) { mute.last = v; setVolume(0); } else setVolume(mute.last || 50); });
  const more = iconButton("sliders-horizontal", "Müzik ayarları", e => settingsPop(e.currentTarget));
  const votes = h("p.mp-votes", { role: "status" });
  const deck = h("div.mp-deck", null, h("div.mp-seek", null, time, seek, left), h("div.mp-ctl", null, shuffle, prev, play, next, repeat), votes, h("div.mp-vol", null, mute, vol, more));

  // Arama ve ekleme
  const input = h("input.input", { type: "search", placeholder: "Şarkı adı ya da YouTube bağlantısı", "aria-label": "Şarkı ara ya da bağlantı yapıştır", maxLength: 300, enterKeyHint: "search" });
  const add = h("form.mp-add", { onsubmit: async e => { e.preventDefault(); const q = input.value.trim(); if (!q) return; if (isLink(q)) { input.value = ""; found = null; return void playText(q).catch(oops); } search(q); } }, input,
    iconButton("file-up", "Bilgisayardan ses dosyası ekle", async () => playFiles(await pickFile("audio/*,.mp3,.ogg,.opus,.m4a,.aac,.wav,.flac", true)), { type: "button" }));
  input.addEventListener("input", () => { if (!input.value.trim() && found) { found = null; panel(); } });
  let found = null, turn = 0;
  async function search(q) {
    const mine = ++turn; found = { q, busy: true }; panel();
    try { const r = await api.get(`/music/${V.channelId}/search`, { q }); if (mine === turn && found) { found = { q, ...r }; panel(); } }
    catch (e) { if (mine === turn) { found = { q, items: [], error: e.message }; panel(); } }
  }
  const tabs = segmented([["sira", "Sıra"], ["listeler", "Listeler"], ["gecmis", "Geçmiş"]], tab, v => { tab = v; found = null; input.value = ""; panel(); }, "Müzik bölümleri");
  const body = h("div.mp-panel"), up = h("div.mp-ups"), full = h("div.mp-body", null, deck, add, up, tabs, body);
  const el = h("aside.mp", { hidden: true, "aria-label": "Müzik çalar" }, head, video, full);
  document.body.append(el);

  // ── Bölümler ──
  let syncQueue = null, view = "";
  const reset = (name, ...nodes) => { view = name; syncQueue = null; fill(body, nodes); };
  function panel() {
    if (!open) return;
    tabs.querySelectorAll("button").forEach(b => b.setAttribute("aria-checked", String(!found && b.dataset.value === tab)));
    if (found) return results();
    if (tab === "sira") return queue();
    if (tab === "listeler") return playlists();
    reset("gecmis", spinner());
    const id = V.channelId;
    api.get(`/music/${id}/history`).then(list => { if (view !== "gecmis") return; reset("gecmis", list.length ? list.map(t => row(t, { sub: `${t.plays} kez çaldı`, tail: adder(t) })) : h("p.muted", null, "Bu kanalda çalan şarkılar burada birikir. Birini tek dokunuşla yeniden sıraya ekleyebilirsin.")); })
      .catch(e => view === "gecmis" && reset("gecmis", h("p.muted", null, e.message)));
  }
  function results() {
    if (found.busy) return reset("ara", spinner());
    reset("ara", h("div.mp-sect", null, h("b.ellipsis", null, `“${found.q}”`), button("Kapat", () => { found = null; input.value = ""; panel(); }, { kind: "small ghost" })),
      found.error && h("p.mp-note", null, icon("info", 16), h("span", null, `${found.error} ${found.items.length ? "Aşağıdakiler daha önce çalınanlar ve kayıtlı listeler." : "Yalnızca önceki şarkılara ve listelere bakıldı, eşleşen yok. YouTube bağlantısını yapıştırabilir ya da ses dosyası seçebilirsin."}`)),
      !found.items.length && !found.error && h("p.muted", null, "Sonuç çıkmadı. Başka sözcüklerle dene ya da bağlantıyı yapıştır."),
      found.items.map(t => row(t, { sub: [t.artist, t.from === "local" && found.youtube && "daha önce çalındı"].filter(Boolean).join(" · "), tail: adder(t) })));
  }
  function queue() {
    const s = M.state, list = s?.queue || [];
    if (!list.length) return reset("bos", h("p.muted", null, s ? "Sırada başka şarkı yok. Yukarıdan arayarak ya da ses dosyası seçerek ekleyebilirsin." : "Bot henüz kanalda değil. Bir şarkı ekleyince gelir ve kanaldaki herkes aynı anda dinler."));
    if (view !== "sira") { const box = h("div.mp-list"), info = h("span"), clear = button("Temizle", async () => { if (await confirmBox({ title: "Sıra temizlensin mi?", body: "Bekleyen bütün şarkılar çıkarılır, çalan şarkı sürer.", label: "Temizle", danger: true })) act("clear"); }, { kind: "small ghost" });
      reset("sira", h("div.mp-sect", null, info, button("Kaydet", () => newList([cur(), ...M.state.queue].filter(Boolean)), { kind: "small ghost", icon: "list-plus" }), clear), box); syncQueue = Object.assign(keyed(box, { move: true }), { info, clear }); }
    const may = mayControl(), total = list.reduce((n, t) => n + t.length, 0);
    syncQueue.info.textContent = `${list.length} şarkı bekliyor${total ? `, ${duration(total)}` : ""}`; syncQueue.clear.hidden = !may;
    syncQueue(list, { key: t => t.key, sig: t => `${t.title}|${t.length}|${may}`, make: t => {
      const mine = t.by.id === S.me.id && !M.state.dj;
      const el = row(t, { queued: true, sub: `Ekleyen: ${user(t.by.id).name === "Bilinmeyen" ? t.by.name : user(t.by.id).name}`, lead: may && h("span.mp-grip", { "aria-hidden": "true" }, icon("grip-vertical", 15)), tail: (may || mine) && iconButton("x", "Sıradan çıkar", () => act("remove", { key: t.key }), { class: "small" }) });
      if (may) { el.draggable = true; el.dataset.key = t.key; el.ondblclick = e => { if (!e.target.closest("button")) act("jump", { key: t.key }); }; }
      return el;
    } });
  }
  let dragKey = null;
  const mark = to => body.querySelectorAll(".mp-row").forEach(r => { r.classList.toggle("drop-before", r === to?.row && !to.after); r.classList.toggle("drop-after", r === to?.row && to.after); });
  const target = e => { const r = e.target.closest?.(".mp-row"); if (!r) return null; const b = r.getBoundingClientRect(); return { row: r, after: e.clientY > b.top + b.height / 2 }; };
  body.addEventListener("dragstart", e => { dragKey = +e.target.dataset?.key || null; if (dragKey) { e.dataTransfer.effectAllowed = "move"; requestAnimationFrame(() => e.target.classList.add("dragging")); } });
  body.addEventListener("dragover", e => { if (dragKey) { e.preventDefault(); mark(target(e)); } });
  body.addEventListener("dragleave", e => { if (!body.contains(e.relatedTarget)) mark(null); });
  body.addEventListener("dragend", e => { dragKey = null; mark(null); e.target.classList?.remove("dragging"); });
  body.addEventListener("drop", e => {
    if (!dragKey) return; e.preventDefault(); e.stopPropagation();
    const t = target(e), keys = M.state?.queue.map(x => x.key).filter(k => k !== dragKey) || [];
    if (t && +t.row.dataset.key !== dragKey) act("move", { key: dragKey, to: keys.indexOf(+t.row.dataset.key) + t.after });
    dragKey = null; mark(null);
  });
  async function playlists() {
    if (view !== "listeler") reset("listeler", spinner());
    try { await loadLists(); } catch (e) { return view === "listeler" && reset("listeler", h("p.muted", null, e.message)); }
    if (view !== "listeler" || tab !== "listeler") return;
    const shown = new Set([...body.querySelectorAll("details[open]")].map(d => +d.dataset.id));
    const one = p => h("details.mp-pl", { open: shown.has(p.id), dataset: { id: p.id } },
      h("summary", null, icon("chevron-right", 15), h("span.grow", null, h("b.ellipsis", null, p.name), h("small.ellipsis", null, `${p.items.length} şarkı${p.server_id ? `, kaydeden ${p.owner}` : ""}`)),
        p.items.length > 0 && iconButton("play", "Listeyi sıraya ekle", busy(async e => { e.preventDefault(); if (inRoom()) report(await addPlaylist(p.id)); }), { class: "small" }),
        iconButton("ellipsis", "Liste seçenekleri", e => { e.preventDefault(); menu(e.currentTarget, [
          p.items.length > 0 && listening() && mayControl() && { label: "Sıradaki yap", icon: "corner-down-right", run: () => addPlaylist(p.id, "next").then(report, oops) },
          p.editable && cur() && { label: "Çalan şarkıyı ekle", icon: "list-plus", run: () => editList(p, { items: slim([...p.items, cur()]) }).catch(oops) },
          p.editable && { label: "Adını değiştir", icon: "pencil", run: async () => { const name = await promptBox({ title: "Liste adı", value: p.name, max: 60 }); if (name) editList(p, { name }).catch(oops); } },
          p.editable && { label: "Listeyi sil", icon: "trash-2", danger: true, run: async () => { if (await confirmBox({ title: `${p.name} silinsin mi?`, body: "Liste kalıcı olarak silinir.", label: "Sil", danger: true })) api.del(`/music/playlists/${p.id}`).then(() => loadLists(true)).then(() => emit("music:lists"), oops); } },
        ]); }, { class: "small" })),
      p.items.map((t, i) => row(t, { tail: [adder(t), p.editable && iconButton("x", "Listeden çıkar", () => editList(p, { items: slim(p.items.filter((_, n) => n !== i)) }).catch(oops), { class: "small" })] })));
    const own = lists.filter(p => !p.server_id), shared = lists.filter(p => p.server_id);
    fill(body, h("div.mp-sect", null, h("span", null, "Kişisel listelerin"), button("Yeni liste", () => newList([]), { kind: "small ghost", icon: "plus" })), own.length ? own.map(one) : h("p.muted", null, "Sıradaki şarkıları Kaydet ile liste yapabilir, istediğin zaman geri çağırabilirsin."),
      serverId() && [h("div.mp-sect", null, h("span", null, "Sunucunun listeleri")), shared.length ? shared.map(one) : h("p.muted", null, "Henüz yok. Liste oluştururken Bu sunucu seçilirse herkes kullanabilir.")]);
  }

  // ── Çizim ──
  let had = false;
  function draw(all) {
    if (had && !M.state && !el.contains(document.activeElement)) open = false; // müzik bitti, çaları kullanan yoksa toplanır
    had = !!M.state;
    const t = cur(), s = M.state, on = listening() || open && !!V.channelId, yt = t?.kind === "yt";
    el.hidden = !on || M.hidden && !!s;
    if (!on) { open = false; return place(); }
    el.classList.toggle("open", open); el.dataset.kind = t?.kind || "bos";
    const quiet = silent(), playing = !!s?.playing && !quiet, may = mayControl();
    if (face.dataset.sig !== (t ? same(t) + t.title : "")) { face.dataset.sig = t ? same(t) + t.title : ""; fill(face, t ? art(t) : botFace()); }
    title.textContent = t?.title || "Müzik botu"; title.title = t?.title || "";
    sub.textContent = !t ? channel(V.channelId)?.name || "Arama" : quiet ? "Sende durduruldu" : !s.playing ? "Duraklatıldı" : open ? `Kontrol: ${s.dj ? "DJ'ler" : user(s.host).name}` : t.artist || `Ekleyen: ${t.by.name}`;
    el.classList.toggle("playing", playing);
    for (const b of [mPlay, play]) { b.hidden = !t && b === mPlay; b.disabled = !t; swap(b, playing ? "pause" : "play", playing ? may ? "Duraklat" : "Yalnızca bende durdur" : quiet ? "Sende devam ettir" : may ? "Sürdür" : "Duraklatıldı"); }
    const direct = may || mineNow(), voted = s?.votes.includes(S.me.id);
    for (const b of [mNext, next]) { b.hidden = !t && b === mNext; b.disabled = !t; b.classList.toggle("on", !!voted); swap(b, direct ? "skip-forward" : "vote", direct ? "Sonraki" : voted ? "Oyun sayıldı" : "Geçmek için oy ver"); }
    prev.disabled = shuffle.disabled = repeat.disabled = seek.disabled = !t || !may;
    if (t) swap(repeat, REPEAT[s.repeat][0], REPEAT[s.repeat][1]); repeat.classList.toggle("on", !!t && s.repeat !== "off"); shuffle.hidden = false;
    votes.hidden = !s?.votes.length; votes.textContent = s?.votes.length ? `Geçmek için ${s.votes.length} / ${s.need} oy` : "";
    swap(grow, open ? "chevron-down" : "chevron-up", open ? "Küçült" : "Genişlet");
    volume();
    video.hidden = !yt;
    const why = !yt && M.trouble !== "blocked" ? "" : quiet ? "quiet" : M.trouble;
    if (cover.dataset.why !== why) { cover.dataset.why = why; cover.classList.toggle("on", !!why); fill(cover, why === "loading" ? spinner() : why === "quiet" ? [h("p", null, M.trouble && M.trouble !== "loading" ? M.trouble : "Sende durduruldu"), button("Devam et", () => hush(false), { kind: "primary", icon: "play" })] : why === "blocked" ? [h("p", null, "Tarayıcı sesi beklemeye aldı."), button("Sesi aç", unblock, { kind: "primary", icon: "volume-2" })] : why && h("p", null, why)); }
    video.classList.toggle("bare", !yt && !!why); if (!yt && why) video.hidden = false;
    drawUps(); tick();
    if (all || view !== "ara") if (all || tab === "sira" && !found) panel();
    place();
  }
  const volume = () => { if (document.activeElement !== vol || +vol.value !== pref("musicVolume")) vol.value = pref("musicVolume"); paint(vol); const v = pref("musicVolume"); swap(mute, v ? v < 40 ? "volume-1" : "volume-2" : "volume-x", v ? "Müziği sustur" : "Müziğin sesini aç"); };
  function tick() {
    if (dragging) return;
    if (!cur()) { seek.max = 1; seek.value = 0; paint(seek); time.textContent = left.textContent = "0:00"; return; }
    const len = M.length, at = Math.min(position(), len || Infinity);
    seek.max = Math.max(1, Math.floor(len)); seek.value = at; paint(seek); time.textContent = duration(at); left.textContent = len ? duration(len) : "";
    el.style.setProperty("--done", len ? at / len : 0);
  }
  function drawUps() { fill(up, uploads.map(u => h("div.mp-up", { style: { "--p": `${Math.round(u.p * 100)}%` } }, icon("upload", 15), h("span.grow.ellipsis", null, u.name), h("small", null, `%${Math.round(u.p * 100)}`)))); up.hidden = !uploads.length; }

  // ── Konum ──
  const small = matchMedia("(max-width: 860px)");
  let pos = JSON.parse(localStorage.getItem(POS) || "null");
  function place() {
    const docked = !pos || small.matches && open;
    if (el.hidden || !docked) delete document.body.dataset.mp; else document.body.dataset.mp = open ? "open" : "on"; // kendi görüntünün penceresi yer açsın; :has(body) her DOM değişiminde bütün sayfayı yeniden hesaplatıyordu
    if (el.hidden) return;
    if (docked) { el.style.left = el.style.top = ""; return; }
    el.style.left = `${Math.max(8, Math.min(pos.left, innerWidth - el.offsetWidth - 8))}px`; el.style.top = `${Math.max(8, Math.min(pos.top, innerHeight - el.offsetHeight - 8))}px`;
  }
  head.addEventListener("pointerdown", e => {
    if (e.button || e.target.closest("button") || small.matches && open) return;
    const r = el.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top; let moved = false;
    head.setPointerCapture(e.pointerId);
    head.onpointermove = m => { if (!moved && Math.hypot(m.clientX - e.clientX, m.clientY - e.clientY) < 5) return; moved = true; el.classList.add("moving"); pos = { left: m.clientX - dx, top: m.clientY - dy }; place(); };
    head.onpointerup = head.onpointercancel = () => { head.onpointermove = head.onpointerup = head.onpointercancel = null; el.classList.remove("moving"); if (moved) { pos = { left: el.offsetLeft, top: el.offsetTop }; localStorage.setItem(POS, JSON.stringify(pos)); } };
  });
  head.addEventListener("dblclick", e => { if (!e.target.closest("button")) { pos = null; localStorage.removeItem(POS); place(); } }); // çift tıklama yerine döndürür
  addEventListener("resize", place);
  new ResizeObserver(place).observe(el);
  el.addEventListener("dragover", e => { if ([...e.dataTransfer.types].includes("Files")) { e.preventDefault(); el.classList.add("over"); } });
  el.addEventListener("dragleave", e => { if (!el.contains(e.relatedTarget)) el.classList.remove("over"); });
  el.addEventListener("drop", e => { el.classList.remove("over"); if (e.dataTransfer.files.length) { e.preventDefault(); playFiles([...e.dataTransfer.files]); } });
  el.addEventListener("keydown", e => { if (e.key === "Escape" && open) { e.stopPropagation(); open = false; draw(true); grow.focus(); } });

  on("music:tick", tick); on("music:upload", drawUps);
  on("music:lists", () => { if (tab === "listeler" && !found) panel(); });
  on("prefs", k => k === "musicVolume" && volume());
  on("server_refresh ready voice:me", () => draw());
  return { draw, focus: () => input.focus() };
}
on("voice:music", () => { if (M.state && !dock) dock = build(); dock?.draw(); });
on("music_note", d => { if (d.channel_id === V.channelId) toast(d.text, { title: "Müzik botu" }); });
