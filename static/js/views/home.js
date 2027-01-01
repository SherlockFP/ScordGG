// Ana sayfa: yeni gelene karşılama, sunucusu ya da arkadaşı olana o an ilgisini bekleyenler.
import * as api from "../api.js";
import { S, channelName, crowd, dmPeer, isMuted, isUnread, on, relation, user } from "../store.js";
import { add, ago, avatar, busy, button, demoTag, empty, fill, h, icon, iconButton, serverIcon, timeOf } from "../ui.js";
import { go, goChannel, registerView } from "../router.js";
import { openNav, openServer } from "../shell.js";
import { batch, keyed, userSig } from "../keyed.js";
import { scene } from "../art.js";
import { flame, streakHint, streakOf } from "../streaks.js";
import { inviteCode } from "../format.js";
import { createServerFlow, enterServer, openCatchup } from "../lazy.js";
import { activePanel, newDmModal, startDM } from "./friends.js";
import { summary } from "./message.js";
import { pulse } from "./pulse.js";

const friends = () => [...S.relations].filter(([, r]) => r.kind === "friend").map(([id]) => id);
const settled = () => S.servers.size > 0 || friends().length > 0;
const LIVE = 3 * 3600_000; // başlayan etkinlik bu süre "şu an" sayılır (events.js ile aynı)

registerView("home", el => {
  const page = h("div.home-in"), root = h("div.home-page", null, page);
  add(el, root);
  let live = null, was = null; const line = pulse();
  const draw = () => {
    if (settled() === was) return;
    was = settled(); live?.destroy(); live = null;
    root.classList.toggle("lively", was);
    if (was) { live = dashboard(); fill(page, nav(), !S.servers.size && demo(), live.el, servers(), line.el, codeForm(), discover()); } else fill(page, nav(), hero(), codeForm(), demo(), cards(), line.el, discover());
  };
  const servers = () => {
    const box = h("section.home-list"), paint = () => fill(box, S.servers.size > 0 && [h("h3", null, "Sunucuların"), h("div.grid", null, [...S.servers.values()].map(s => tile(s, () => openServer(s.id), crowd(s))))]);
    paint(); live.offs.push(on("ready server_add server_remove server_update server_refresh member_add member_remove", paint));
    return box;
  };
  draw();
  const off = on("ready server_add server_remove relation", draw);
  return () => { off(); line.destroy(); live?.destroy(); };
});

const nav = () => iconButton("menu", "Menü", openNav, { class: "nav-toggle", style: { justifySelf: "start" } });
const tile = (s, run, text) => h("button.home-server", { type: "button", onclick: run }, serverIcon(s, 42), h("span.grow", null, h("b.ellipsis", null, s.name), h("small", null, demoTag(s), " ", text)));
const actions = () => h("div.home-actions", null, button("Sunucu oluştur", () => createServerFlow(), { kind: "primary", icon: "plus" }), button("Arkadaş ekle", () => go("arkadaslar/ekle"), { icon: "user-plus" }));
const hero = () => h("header.home-hero", null, h("img", { src: "/static/logo.svg", width: 80, height: 80, alt: "" }), h("h1", null, "İyi sohbetler burada başlar."),
  h("p", null, "Arkadaşlarını bir araya getir. Kendine bir sunucu kur ya da bir davetle sohbete katıl."), actions());
function codeForm() {
  const code = h("input.input", { placeholder: "Davet kodu", "aria-label": "Davet kodu", maxLength: 200, spellcheck: false });
  return h("form.home-code", { onsubmit: e => { e.preventDefault(); const c = inviteCode(code.value); if (c) go(`davet/${encodeURIComponent(c)}`); else code.focus(); } }, code, h("button.btn", { type: "submit" }, "Katıl"));
}
function cards() {
  const card = (ic, title, text, path) => h("button.home-card", { type: "button", onclick: () => go(path) }, icon(ic), h("h3", null, title), h("span", null, text));
  return h("div.home-cards", null,
    card("users", "Çevreni bir araya getir", "Arkadaş ekle, özel mesajlaş, grup kur.", "arkadaslar"),
    card("newspaper", "Neler oluyor?", "Gönderiler ve 24 saatlik hikâyeler akışta.", "akis"),
    card("compass", "Yeni yerler keşfet", "Herkese açık topluluklara göz at.", "kesfet"));
}
/** Sunucusu olmayana davet: botların konuştuğu demo sunucuları. Keşfet de kullanır; demo yoksa boş kalır. */
export function demo(list = api.get("/discover")) {
  const box = h("section.demo-card", { hidden: true });
  Promise.resolve(list).then(all => {
    const demos = all.filter(s => s.demo).sort((a, b) => b.bots - a.bots); if (!demos.length || S.servers.size) return;
    const join = s => busy(async () => { const r = await api.post(`/servers/${s.id}/join`); await enterServer(r.id); });
    box.hidden = false;
    fill(box, h("div.grow", null, demoTag(demos[0]), h("h2", null, "SCORD'u boş bir sunucuda değil, akan sohbette dene"), h("p", null, "Bu sunucularda botlar gün boyu kendi aralarında konuşur. Yaz, tepki ver, ayarları kurcala. Botların hepsi BOT rozeti taşır, gerçek kişi sayılmaz.")),
      h("div.demo-go", null, button("Canlı demoya göz at", join(demos[0]), { kind: "primary", icon: "sparkles" }), demos.slice(1).map(s => button(`${s.name}, ${s.bots} bot`, join(s)))));
  }).catch(() => {}); // kart olmadan da sayfa tamdır
  return box;
}
function discover() {
  const box = h("section.home-list");
  api.get("/discover").then(list => {
    const others = list.filter(s => !s.joined && (S.servers.size || !s.demo)).slice(0, 6); // sunucusu olmayana demolar yukarıdaki kartta gösterilir
    if (others.length) fill(box, h("h3", null, "Aktif sunucular"), h("div.grid", null, others.map(s => tile(s, () => go("kesfet"), `${crowd(s)}, ${s.online} çevrimiçi`))));
  }).catch(() => {}); // öneriler olmadan da sayfa tamdır
  return box;
}

const greeting = () => { const t = new Date().getHours(); return t < 5 ? "İyi geceler" : t < 12 ? "Günaydın" : t < 18 ? "İyi günler" : "İyi akşamlar"; };
/** Sunucusu ya da arkadaşı olanın sayfası → {el, offs, destroy} */
function dashboard() {
  const title = h("h1"), sub = h("p"), side = activePanel(), events = new Map(), last = new Map(); // last: kanal → {id, m} son mesaj özeti
  const block = (ic, name, extra) => { const list = h("div.hl-list"), label = h("span"), head = h("h2", null, icon(ic, 18), label, extra && [h("span.grow"), extra]), box = h("section.hl", { hidden: true }, head, list), sync = keyed(list); return { box, show(items, text, make) { box.hidden = !items.length; label.textContent = text || name; sync(items, make); } }; };
  const unread = block("message-circle", "Okunmamışlar", button("Özet", () => openCatchup(), { kind: "small ghost", icon: "history", "data-tip": "Kaçırdıklarını tek pencerede gör" })), series = block("flame", "Serini koru"), agenda = block("calendar", "Bugün");
  const calm = h("section.hl-calm", { hidden: true }, empty(scene("bildirim-yok", 150), "Kaçırdığın bir şey yok", "Yeni mesajlar, bugünkü etkinlikler ve bitmek üzere olan serilerin burada belirir.",
    button("Birine yaz", () => newDmModal(), { icon: "message-circle" }), button("Akışa göz at", () => go("akis"), { icon: "newspaper" })));
  let ready = false, gone = false;

  const preview = c => {
    const known = last.get(c.id);
    if (known?.id !== c.last_message_id) {
      last.set(c.id, { id: c.last_message_id, m: known?.m });
      api.get(`/channels/${c.id}/messages`, { limit: 1 }).then(r => { last.set(c.id, { id: c.last_message_id, m: r.messages[0] }); later(); }).catch(() => {}); // özet olmadan da satır iş görür
    }
    const m = known?.m; if (!m) return "Yeni mesaj";
    return `${c.kind === "group" && m.kind !== "system" ? `${m.author.name}: ` : ""}${m.kind === "system" ? m.content : summary(m)}`;
  };
  const row = (face, name, text, time, run, badge) => h("button.hl-row", { type: "button", onclick: run }, face, h("span.grow", null, h("b.ellipsis", null, name), h("small.ellipsis", null, text)), time && h("time", null, time), badge && h("span.badge", null, badge));

  function draw() {
    title.textContent = `${greeting()}, ${S.me.name}`;
    const people = friends(), here = people.filter(id => user(id).status !== "offline").length;
    sub.textContent = !people.length ? "Arkadaş ekleyince burası hareketlenir." : here ? `${here} arkadaşın şu an çevrimiçi.` : "Arkadaşların şu an çevrimdışı.";

    const dms = [...S.dms.values()].filter(c => isUnread(c) && !isMuted(c.id)).sort((a, b) => b.last_message_id - a.last_message_id).slice(0, 6);
    const calls = [...S.servers.values()].flatMap(s => s.channels.filter(c => c.mentions > 0).map(c => ({ c, s }))).slice(0, 6);
    unread.show([...dms.map(c => ({ c, text: preview(c), n: Math.max(1, c.mentions || 0) })), ...calls.map(x => ({ ...x, text: `${x.c.mentions} kez senden bahsedildi`, n: x.c.mentions }))], "", {
      key: i => i.c.id, sig: i => JSON.stringify([i.text, i.n, channelName(i.c), i.c.kind === "dm" && userSig(user(dmPeer(i.c).id))]),
      make: i => i.s ? row(serverIcon(i.s, 40), `#${i.c.name}`, `${i.s.name}, ${i.text}`, null, () => goChannel(i.c.id), i.n)
        : row(i.c.kind === "dm" ? avatar(user(dmPeer(i.c).id), 40, { status: true }) : h("span.hl-icon", null, icon("users", 19)), channelName(i.c), i.text, last.get(i.c.id)?.m && ago(last.get(i.c.id).m.created_at), () => goChannel(i.c.id), i.n) });

    const risky = people.map(id => ({ id, s: streakOf(id) })).filter(x => x.s?.count > 1 && !x.s.done).sort((a, b) => a.s.mine - b.s.mine || b.s.count - a.s.count).slice(0, 5);
    series.show(risky, risky.some(x => x.s.ending) ? "Bugün biten serilerin" : "", { key: x => x.id, sig: x => JSON.stringify([x.s, userSig(user(x.id))]), make: x => h("div.hl-row", { class: x.s.ending ? "ending" : "" }, avatar(user(x.id), 40, { status: true }),
      h("span.grow", null, h("b.hl-name", null, h("span.ellipsis", null, user(x.id).name), flame(x.id)), h("small", null, streakHint(x.id, x.s))), button(x.s.mine ? "Sohbeti aç" : "Yaz", busy(() => startDM(x.id)), { kind: `small${x.s.mine ? "" : " soft"}` })) });

    const now = Date.now(), end = new Date().setHours(24, 0, 0, 0), soon = [...events.values()].filter(e => e.starts_at > now - LIVE && S.servers.has(e.server_id)).sort((a, b) => a.starts_at - b.starts_at), day = soon.filter(e => e.starts_at < end), shown = (day.length ? day : soon.slice(0, 3)).slice(0, 6);
    agenda.show(shown, day.length ? "Bugünkü etkinlikler" : "Yaklaşan etkinlikler", { key: e => e.id, sig: e => JSON.stringify([e, e.starts_at < now, S.servers.get(e.server_id).name]), make: e => {
      const going = e.going.includes(S.me.id), began = e.starts_at < now;
      return h("div.hl-row", null, h("button.hl-main", { type: "button", onclick: () => go(`s/${e.server_id}/etkinlikler`) }, h("span.hl-time", { class: began ? "now" : "" }, h("b", null, timeOf(e.starts_at)), h("small", null, began ? "Başladı" : day.length ? "bugün" : dayShort(e.starts_at))),
        h("span.grow", null, h("b.ellipsis", null, e.title), h("small.ellipsis", null, [S.servers.get(e.server_id).name, e.location, e.going.length && `${e.going.length} kişi geliyor`].filter(Boolean).join(", ")))),
      !began && button(going ? "Katılıyorsun" : "Katıl", busy(() => api[going ? "del" : "put"](`/events/${e.id}/rsvp`)), { kind: `small${going ? "" : " soft"}`, icon: going ? "check" : null, "aria-pressed": String(going) }));
    } });
    calm.hidden = !ready || !(unread.box.hidden && series.box.hidden && agenda.box.hidden);
  }
  const dayShort = ms => new Date(ms).toLocaleDateString("tr-TR", { weekday: "short", day: "numeric" });
  const load = () => api.get("/me/events").then(list => { events.clear(); list.forEach(e => events.set(e.id, e)); }).catch(e => console.warn(e)).finally(() => { ready = true; if (!gone) draw(); });
  const later = batch(draw), tick = setInterval(later, 30_000);
  const offs = [on("message message_delete read mention prefs dms channel_create channel_delete streak relation server_remove me_update", later), on("user_update", u => { if (relation(u.id) === "friend") later(); }), on("ready server_add", load),
    on("event_update", d => { if (d.event.starts_at < Date.now() + 7 * 864e5) events.set(d.event.id, d.event); else events.delete(d.event.id); later(); }), on("event_delete", d => { events.delete(d.id); later(); })];
  draw(); load();
  const el = h("div.home-dash", null, h("header.home-hi", null, h("img", { src: "/static/logo.svg", width: 56, height: 56, alt: "" }), h("div.grow", null, title, sub), actions()),
    h("div.home-live", null, h("div.home-main", null, unread.box, series.box, agenda.box, calm), side.el));
  return { el, offs, destroy() { gone = true; offs.forEach(f => f()); later.cancel(); clearInterval(tick); side.destroy(); } };
}
