// Arkadaşlar: liste, istekler, ekleme, şu an aktif olanlar, doğum günleri ve yeni sohbet.
import * as api from "../api.js";
import { S, channel, channelName, dmPeer, emit, on, pref, putUser, relation, user } from "../store.js";
import { add, avatar, button, busy, copy, empty, fill, h, icon, iconButton, modal, oops, segmented, serverIcon, spinner, statusName, toast } from "../ui.js";
import { goChannel, registerView } from "../router.js";
import { openServer, subline, topbar } from "../shell.js";
import { confetti, scene, sticker } from "../art.js";
import { batch, keyed, userSig } from "../keyed.js";
import { statusModal } from "../lazy.js";
import { V, joinVoice } from "./voice.js";
import { accept, activityMeta, birthdayText, callUser, friendButton, openProfile, userMenu } from "./profile.js";

const byName = new Intl.Collator("tr", { sensitivity: "base", numeric: true }).compare;
const friendIds = (kind = "friend") => [...S.relations].filter(([, r]) => r.kind === kind).map(([id]) => id);
const online = u => u.status !== "offline";
const fold = s => s.toLocaleLowerCase("tr");
const matches = (u, q) => !q || fold(u.name).includes(q) || u.username.toLowerCase().includes(q);

// ── Özel sohbet açma ──
/** Var olan sohbeti bulur ya da açar, oraya gitmez → Channel */
export async function openDM(userIds) {
  const ids = [userIds].flat();
  const known = ids.length === 1 && [...S.dms.values()].find(c => c.kind === "dm" && dmPeer(c)?.id === ids[0]);
  if (known) return known;
  const ch = await api.post("/dms", { user_ids: ids });
  if (!S.dms.has(ch.id)) { S.dms.set(ch.id, ch); ch.members.forEach(putUser); emit("dms"); } // channel_create olayından önce gidilebilsin
  return S.dms.get(ch.id);
}
export async function startDM(userIds) {
  try { const ch = await openDM(userIds); goChannel(ch.id); return ch; } catch (e) { oops(e); }
}

/** Arkadaş seçtirir: bir kişi özel mesaj, daha çoğu grup açar. group verilirse o gruba ekler. */
export function newDmModal(group = null) {
  const picked = new Set(), inside = new Set(group?.members.map(m => m.id)), room = group ? 10 - inside.size : 9;
  const all = friendIds().filter(id => !inside.has(id)).map(user).sort((a, b) => online(b) - online(a) || byName(a.name, b.name));
  const chips = h("div.ppl-chips"), list = h("div.ppl-list", { role: "listbox", "aria-label": "Arkadaşlar", "aria-multiselectable": "true" }), sync = keyed(list);
  const search = h("input", { placeholder: "Arkadaşlarında ara", "aria-label": "Arkadaşlarında ara", oninput: () => draw(), onkeydown: e => {
    if (e.key === "Enter") { e.preventDefault(); list.querySelector("button")?.click(); }
    if (e.key === "Backspace" && !search.value && picked.size) { picked.delete([...picked].at(-1)); draw(); }
  } });
  const toggle = id => { if (picked.has(id)) picked.delete(id); else if (picked.size < room) picked.add(id); else return toast(`En fazla ${room} kişi seçebilirsin.`); if (search.value) search.value = ""; draw(); search.focus(); };
  const draw = () => {
    fill(chips, [...picked].map(id => h("button.chip", { type: "button", "aria-label": `${user(id).name} seçimini kaldır`, onclick: () => toggle(id) }, avatar(user(id), 20), user(id).name, icon("x", 13))), search);
    const q = fold(search.value.trim()), shown = all.filter(u => matches(u, q));
    sync(shown, { key: u => u.id, sig: u => String(picked.has(u.id)), make: u => h("button.ppl", { type: "button", role: "option", "aria-selected": String(picked.has(u.id)), onclick: () => toggle(u.id) },
      avatar(u, 36, { status: true }), h("span.grow", null, h("b.ellipsis", null, u.name), h("small.ellipsis", null, "@", u.username)), h("i.check", null, icon("check", 14))) });
    none.hidden = !!shown.length;
    const label = m.el.querySelector("footer .btn.primary");
    label.disabled = !picked.size;
    label.querySelector("span").textContent = group ? "Gruba ekle" : picked.size > 1 ? `Grup oluştur (${picked.size + 1} kişi)` : "Sohbeti aç";
  };
  const none = h("p.muted.ppl-none", { hidden: true }, all.length ? "Bu adla bir arkadaşın yok." : group ? "Eklenebilecek arkadaşın kalmadı." : "Sohbet başlatmak için önce bir arkadaş ekle.");
  const m = modal({ title: group ? "Gruba kişi ekle" : "Yeni sohbet", subtitle: group ? `En fazla ${room} kişi daha ekleyebilirsin.` : "Bir kişi seçersen özel mesaj, daha fazlasını seçersen grup açılır.", size: "ppl-modal", body: [chips, list, none],
    actions: [{ label: "Vazgeç" }, { label: "Sohbeti aç", kind: "primary", run: async () => {
      if (!picked.size) return false;
      if (group) await api.post(`/dms/${group.id}/members`, { user_ids: [...picked] });
      else goChannel((await openDM([...picked])).id);
    } }] });
  draw(); search.focus();
}

/** Doğum günü kutlaması: çıkartma + düzenlenebilir mesaj, özel sohbete gider. */
export function birthdayModal(u, days) {
  const cake = sticker("dogumgunu", 132);
  const text = h("textarea.input", { maxLength: 500, "aria-label": "Mesajın", value: days ? `${u.name.split(" ")[0]}, doğum günün şimdiden kutlu olsun! 🎂` : `İyi ki doğdun ${u.name.split(" ")[0]}! 🎂 Nice mutlu yaşlara.` });
  const art = h("div.bday-art", null, cake);
  modal({ title: `${u.name} için kutlama`, subtitle: days ? `Doğum gününe ${days} gün var.` : "Bugün onun günü.", size: "small", body: [art, text], actions: [{ label: "Vazgeç" }, { label: "Gönder", icon: "party-popper", kind: "primary", run: async () => {
    const ch = await openDM(u.id);
    await api.post(`/channels/${ch.id}/messages`, { content: "<sticker:dogumgunu>" });
    if (text.value.trim()) await api.post(`/channels/${ch.id}/messages`, { content: text.value });
    goChannel(ch.id); confetti();
  } }] });
  confetti(art);
}

// ── Şu an aktif + doğum günleri (arkadaşlar ve akış sayfasının sağ sütunu) ──
export function activePanel() {
  const now = h("div.now-list"), sync = keyed(now, { move: true }), quiet = h("div.now-empty"), days = h("section.now-days");
  const el = h("aside.now", { "aria-label": "Şu an aktif" }, h("h2", null, "Şu an aktif"), now, quiet, days);
  const people = ids => ids.length === 1 ? user(ids[0]).name : ids.length === 2 ? `${user(ids[0]).name} ve ${user(ids[1]).name}` : `${user(ids[0]).name} ve ${ids.length - 1} kişi daha`;
  const draw = () => {
    const rooms = new Map(), cards = [];
    for (const id of friendIds()) {
      const a = user(id).activity; if (!a) continue;
      if (a.type === "voice" && a.channel_id && channel(a.channel_id)) (rooms.get(a.channel_id) || rooms.set(a.channel_id, []).get(a.channel_id)).push(id);
      else { const at = a.type === "server" && cards.find(c => c.key === `s${a.server_id}`); at ? at.ids.push(id) : cards.push({ key: a.type === "server" ? `s${a.server_id}` : `u${id}`, ids: [id], a }); } // aynı sunucudakiler tek kartta
    }
    for (const [cid, ids] of rooms) cards.unshift({ key: `c${cid}`, ids, ch: channel(cid), a: { type: "voice", name: channelName(channel(cid)) }, all: (S.voice.get(cid) || []).map(v => v.user.id) });
    sync(cards, { key: c => c.key, sig: c => JSON.stringify([c.a, c.all, c.ids.map(i => userSig(user(i))), V.channelId === c.ch?.id]), make: c => h("article.now-card", null,
      h("button.now-who", { type: "button", onclick: e => openProfile(c.ids[0], e.currentTarget) }, avatar(user(c.ids[0]), 38, { status: true }), h("span.grow", null, h("b.ellipsis", null, people(c.ids)), h("small.ellipsis", null, activityMeta(c.a)[1], c.ch || c.a.type === "server" ? "" : `: ${c.a.name}`))),
      c.a.type === "server" && S.servers.has(c.a.server_id) && h("div.now-room", null, serverIcon(S.servers.get(c.a.server_id), 24), h("b.grow.ellipsis", null, c.a.name), c.ids.length > 1 && h("span.faces", { "aria-label": `${c.ids.length} kişi` }, c.ids.slice(0, 4).map(i => avatar(user(i), 24))), button("Git", () => openServer(c.a.server_id), { kind: "small", "aria-label": `${c.a.name} sunucusuna git` })),
      c.ch && h("div.now-room", null, icon("volume-2", 17), h("span.grow", null, h("b.ellipsis", null, c.a.name), c.ch.server_id && h("small.ellipsis", null, S.servers.get(c.ch.server_id).name)),
        h("span.faces", { "aria-label": `${c.all.length} kişi` }, c.all.slice(0, 4).map(i => avatar(user(i), 24))),
        V.channelId === c.ch.id ? h("small", null, "Buradasın") : button("Katıl", () => { joinVoice(c.ch.id); goChannel(c.ch.id); }, { kind: "small" }))) });
    if (cards.length) fill(quiet); else if (!quiet.childNodes.length) fill(quiet, h("p", null, "Ortalık sakin. Bir arkadaşın ortak bir sunucuya ya da sese girince, ya da ne yaptığını paylaşınca burada görünür."), button("Ne yaptığını paylaş", () => statusModal(), { kind: "small", icon: "activity" }));
  };
  const loadDays = () => api.get("/birthdays").then(list => fill(days, list.length > 0 && [h("h2", null, "Yaklaşan doğum günleri"), list.map(b => h("div.now-day", { class: b.days ? "" : "today" },
    avatar(b.user, 36), h("span.grow", null, h("b.ellipsis", null, b.user.name), h("small", null, b.days === 0 ? "Bugün" : b.days === 1 ? "Yarın" : `${birthdayText(b.date)}, ${b.days} gün sonra`)),
    button("Kutla", () => birthdayModal(b.user, b.days), { kind: "small", icon: b.days ? null : "cake" })))])).catch(e => console.warn(e)); // doğum günleri olmadan da sütun tamdır
  const later = batch(draw);
  const offs = [on("voice voice:me ready", later), on("user_update", u => { if (relation(u.id) === "friend") later(); }), on("relation", d => { later(); if (d.kind === "friend" || !d.kind) loadDays(); })];
  draw(); loadDays();
  return { el, destroy: () => { offs.forEach(f => f()); later.cancel(); } };
}

/** Öneri satırları; kapsayıcıya doldurur. */
export async function suggestions(box, max = 20) {
  const list = (await api.get("/friends/suggestions")).slice(0, max);
  list.forEach(s => putUser(s.user));
  fill(box, list.length > 0 && [h("h2", null, "Tanıyor olabilirsin"), h("div.fr-list", null, list.map(s => personRow(s.user, [s.mutual_friends && `${s.mutual_friends} ortak arkadaş`, s.mutual_servers && `${s.mutual_servers} ortak sunucu`].filter(Boolean).join(", "))))]);
}
function personRow(u, note) {
  const row = h("div.fr-row", { "data-row": u.id });
  const draw = () => fill(row, h("button.fr-main", { type: "button", onclick: e => openProfile(u.id, e.currentTarget) }, avatar(user(u.id), 42, { status: true }), h("span.grow", null, h("b.ellipsis", null, u.name), h("small.ellipsis", null, note || `@${u.username}`))), friendButton(u.id, { small: true }));
  row.redraw = draw; draw();
  return row;
}

// ── Arkadaş bağlantısı ── /u/kullanici.adi
export async function shareMe() {
  const url = `${location.origin}/u/${S.me.username}`;
  if (navigator.share && matchMedia("(pointer: coarse)").matches) return navigator.share({ title: "SCORD", text: "Beni SCORD'da ekle", url }).catch(() => {});
  copy(url, "Arkadaş bağlantın kopyalandı").catch(oops);
}
registerView("add-friend", (el, { username }) => {
  const box = h("div.add-card", null, spinner());
  add(el, topbar("user-plus", "Arkadaş ekle"), h("div.page.add-page", null, box));
  let u;
  const draw = () => fill(box, avatar(user(u.id), 104, { status: true }), h("h2", null, u.name), h("p.muted", null, "@", u.username),
    u.id === S.me.id ? [h("p", null, "Bu senin bağlantın. Arkadaşına gönder, açınca seni ekleyebilsin."), button("Bağlantını paylaş", shareMe, { kind: "primary", icon: "link" })]
      : h("div.row", null, friendButton(u.id), relation(u.id) !== "blocked" && button("Mesaj yaz", busy(() => startDM(u.id)), { icon: "message-circle" })));
  api.get("/users/find", { q: username }).then(list => {
    u = username.toLowerCase() === S.me.username ? S.me : list.find(x => x.username === username.toLowerCase()) || [...S.users.values()].find(x => x.username === username.toLowerCase() && relation(x.id) === "blocked"); // arama engellileri döndürmez
    if (!u) return fill(box, empty(scene("arama-yok", 180), "Kullanıcı bulunamadı", `@${username} adında bir hesap yok. Bağlantıyı kontrol et.`));
    putUser(u); draw();
  }).catch(e => fill(box, empty(scene("hata", 160), "Yüklenemedi", e.message)));
  return on("relation", d => { if (d.user.id === u?.id) draw(); });
});

// ── Görünüm ──
let tab = null;
registerView("friends", (el, route) => {
  tab = route.tab || tab || (friendIds("in").length ? "bekleyen" : "cevrimici");
  const counts = { cevrimici: h("i.fr-count"), tumu: h("i.fr-count"), bekleyen: h("i.badge") };
  const tabs = segmented([["cevrimici", ["Çevrimiçi", counts.cevrimici]], ["tumu", ["Tümü", counts.tumu]], ["bekleyen", ["Bekleyen", counts.bekleyen]], ["engellenen", "Engellenen"], ["ekle", "Arkadaş ekle", "user-plus"]], tab, v => { tab = v; open(); }, "Arkadaş listesi");
  const pane = h("div.fr-pane"), aside = activePanel();
  add(el, topbar("users", "Arkadaşlar", iconButton("user-plus", "Arkadaş ekle", () => tabs.querySelector('[data-value="ekle"]').click()), button("Yeni sohbet", () => newDmModal(), { kind: "small", icon: "message-circle" })),
    h("div.fr-page", null, h("div.fr-main-col", null, h("div.fr-tabs", null, tabs), pane), aside.el));
  let draw = () => {}, clean = null;

  const drawCounts = () => {
    const f = friendIds(), n = friendIds("in").length;
    counts.cevrimici.textContent = f.filter(id => online(user(id))).length || ""; counts.tumu.textContent = f.length || "";
    counts.bekleyen.textContent = n; counts.bekleyen.hidden = !n;
  };
  const row = (u, sub, ...actions) => h("div.fr-row", { oncontextmenu: e => userMenu(e, u.id) },
    h("button.fr-main", { type: "button", "aria-label": `${u.name}, ${statusName(u.status)}`, onclick: e => openProfile(u.id, e.currentTarget) }, avatar(u, 42, { status: true }), h("span.grow", null, h("b.ellipsis", null, u.name, h("i", null, `@${u.username}`)), sub)),
    h("div.fr-actions", null, actions));
  const friendRow = u => {
    const room = u.activity?.type === "voice" && channel(u.activity.channel_id);
    return row(u, subline(u) || h("small", null, statusName(u.status)),
      room && V.channelId !== room.id && button("Sese katıl", () => { joinVoice(room.id); goChannel(room.id); }, { kind: "small", icon: "volume-2" }),
      iconButton("message-circle", "Mesaj", busy(() => startDM(u.id))), iconButton("phone", "Ara", busy(() => callUser(u.id))), iconButton("ellipsis-vertical", "Daha fazla", e => userMenu(e, u.id)));
  };
  const pendingRow = ({ u, kind }) => row(u, h("small", null, kind === "in" ? "Arkadaş olmak istiyor" : "Yanıt bekleniyor"),
    kind === "in" ? [button("Kabul et", busy(e => accept(u.id, e.currentTarget)), { kind: "small soft", icon: "check" }), button("Reddet", busy(() => api.del(`/friends/${u.id}`)), { kind: "small" })]
      : button("İptal et", busy(() => api.del(`/friends/${u.id}`)), { kind: "small" }));

  function listPane() {
    const q = h("input.input", { type: "search", placeholder: "Arkadaşlarında ara", "aria-label": "Arkadaşlarında ara", oninput: () => draw() });
    const list = h("div.fr-list"), sync = keyed(list, { move: true }), none = h("div");
    fill(pane, h("div.fr-search", null, icon("search", 17), q), list, none);
    draw = () => {
      const query = fold(q.value.trim().replace(/^@/, "")), all = friendIds().map(user);
      const shown = all.filter(u => (tab === "tumu" || online(u)) && matches(u, query)).sort((a, b) => online(b) - online(a) || byName(a.name, b.name));
      sync(shown, { key: u => u.id, sig: u => userSig(u) + (V.channelId === u.activity?.channel_id) + (u.activity?.channel_id && S.servers.get(channel(u.activity.channel_id)?.server_id)?.name || ""), make: friendRow });
      q.parentElement.hidden = !all.length;
      if (shown.length) return fill(none);
      const toAdd = button("Arkadaş ekle", () => tabs.querySelector('[data-value="ekle"]').click(), { kind: "primary", icon: "user-plus" });
      fill(none, !all.length ? empty(scene("arkadas-yok", 180), "Burası senin çevrenle güzelleşir", "Kullanıcı adıyla bir arkadaşını ekle. Kabul edince burada görünür.", toAdd)
        : query ? empty(null, "Kimse bulunamadı", `Arkadaşların arasında “${q.value.trim()}” yok.`) : empty(scene("arkadas-yok", 150), "Şu an kimse çevrimiçi değil", "Yine de mesaj bırakabilirsin, girince görürler."));
    };
  }
  function relationPane(kinds, make, title, text, art) {
    const list = h("div.fr-list"), sync = keyed(list, { move: true }), none = h("div");
    fill(pane, list, none);
    draw = () => {
      const items = kinds.flatMap(kind => friendIds(kind).map(id => ({ u: user(id), kind })));
      sync(items, { key: i => i.u.id, sig: i => i.kind + userSig(i.u), make });
      fill(none, !items.length && empty(art && scene(art, 160), title, text));
    };
  }
  function addPane() {
    const input = h("input.input", { placeholder: "kullanıcı.adı", "aria-label": "Kullanıcı adı", maxLength: 25, spellcheck: false, autocapitalize: "none", autocomplete: "off", oninput: () => { clearTimeout(timer); error.textContent = ""; timer = setTimeout(find, 180); } });
    const error = h("p.auth-error", { role: "alert" }), found = h("div.fr-list.fr-found"), more = h("section.fr-suggest", null, spinner());
    let timer, turn = 0;
    const find = async () => {
      const q = input.value.trim(), t = ++turn;
      if (!q) return fill(found);
      try {
        const list = await api.get("/users/find", { q });
        if (t !== turn) return;
        list.forEach(putUser);
        fill(found, list.length ? list.map(u => personRow(u)) : h("p.muted", null, "Bu adla başlayan bir kullanıcı yok. Tam kullanıcı adını sor."));
      } catch (e) { if (t === turn) error.textContent = e.message; }
    };
    const submit = busy(async () => {
      if (!input.value.trim()) return input.focus();
      try {
        const d = await api.post("/friends", { username: input.value });
        toast(d.kind === "friend" ? `${d.user.name} ile artık arkadaşsınız.` : `${d.user.name} isteğini görecek.`, { kind: "ok" });
        input.value = ""; fill(found); input.focus();
      } catch (e) { error.textContent = e.message; }
    });
    const go = button("İstek gönder", submit, { kind: "primary" });
    fill(pane, h("section.fr-add", null, h("h2", null, "Arkadaşını ekle"), h("p.muted", null, "Kullanıcı adını yaz ya da kendi bağlantını gönder; açan kişi seni tek dokunuşla ekler."),
      h("form", { onsubmit: e => { e.preventDefault(); go.click(); } }, h("div.fr-at", null, icon("at-sign", 17), input), go), error, found),
      h("div.fr-self", null, avatar(S.me, 36), h("span.grow", null, h("small", null, "Senin kullanıcı adın"), h("b.ellipsis.secret", null, "@", S.me.username)), button("Bağlantını paylaş", shareMe, { kind: "small", icon: "link" })), more);
    input.focus({ preventScroll: true });
    suggestions(more).catch(e => fill(more, h("p.muted", null, e.message)));
    draw = () => {};
    clean = on("relation", d => pane.querySelectorAll(`[data-row="${d.user.id}"]`).forEach(r => r.redraw()));
    const stop = clean; clean = () => { stop(); clearTimeout(timer); };
  }
  function open() {
    clean?.(); clean = null;
    if (tab === "ekle") addPane();
    else if (tab === "bekleyen") relationPane(["in", "out"], pendingRow, "Bekleyen istek yok", "Gelen ve gönderdiğin arkadaşlık istekleri burada durur.", "bildirim-yok");
    else if (tab === "engellenen") relationPane(["blocked"], ({ u }) => row(u, h("small", null, "Engellendi"), button("Engeli kaldır", busy(() => api.del(`/blocks/${u.id}`)), { kind: "small" })), "Kimseyi engellemedin", "Engellediğin kişiler sana yazamaz ve seni arayamaz.");
    else listPane();
    draw(); drawCounts();
  }
  open();
  const later = batch(() => { draw(); drawCounts(); });
  const offs = [on("relation voice:me ready", later), on("user_update", u => { if (S.relations.has(u.id)) later(); })];
  return () => { clean?.(); offs.forEach(f => f()); later.cancel(); aside.destroy(); };
});
