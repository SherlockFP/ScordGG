// Sunucu etkinlikleri: kartlar, katılım, oluşturma/düzenleme ve takvim dosyası.
import * as api from "../api.js";
import { PERM, S, can, display, on, user } from "../store.js";
import { loadMembers } from "../socket.js";
import { add, avatar, busy, button, confirmBox, copyLink, empty, field, fill, fullTime, h, icon, iconButton, menu, modal, oops, spinner, timeOf, toast } from "../ui.js";
import { scene } from "../art.js";
import { registerView } from "../router.js";
import { topbar } from "../shell.js";
import { imagePick, loadError } from "./server-modals.js";

const LIVE = 3 * 3600_000; // bitiş saati tutulmaz; başlayan etkinlik bu süre listede kalır
const HOUR = 3600_000, DAY = 24 * HOUR;

function countdown(at) {
  const left = at - Date.now(), m = Math.ceil(left / 60_000);
  if (left <= 0) return -left < LIVE ? "Başladı" : "Bitti";
  if (m < 60) return `${m} dakika kaldı`;
  if (left < DAY) return `${Math.floor(m / 60)} sa ${m % 60} dk kaldı`;
  return `${Math.floor(left / DAY)} gün ${Math.floor(left % DAY / HOUR)} sa kaldı`;
}

/** RFC 5545: özel karakterler kaçırılır, satırlar 75 baytı aşmadan bölünür. */
export function ics(e, serverName) {
  const esc = v => v.replace(/[\\;,]/g, "\\$&").replace(/\r?\n/g, "\\n");
  const stamp = ms => new Date(ms).toISOString().replace(/[-:]|\.\d+/g, "");
  const fold = line => { let out = "", n = 0; for (const c of line) { const b = new TextEncoder().encode(c).length; if (n + b > 74) { out += "\r\n "; n = 1; } out += c; n += b; } return out; };
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//SCORD//TR", "BEGIN:VEVENT", `UID:scord-${e.id}@${location.hostname}`, `DTSTAMP:${stamp(Date.now())}`, `DTSTART:${stamp(e.starts_at)}`, "DURATION:PT2H",
    `SUMMARY:${esc(e.title)}`, `DESCRIPTION:${esc(e.description || `${serverName} etkinliği`)}`, e.location && `LOCATION:${esc(e.location)}`, `URL:${location.origin}/#/s/${e.server_id}/etkinlikler`, "BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${esc(e.title)}`, "TRIGGER:-PT15M", "END:VALARM", "END:VEVENT", "END:VCALENDAR", ""].filter((l, i, a) => l || i === a.length - 1).map(fold).join("\r\n");
}
function download(e, serverName) {
  const url = URL.createObjectURL(new Blob([ics(e, serverName)], { type: "text/calendar" }));
  h("a", { href: url, download: `${e.title.replace(/[^\p{L}\p{N} _-]/gu, "").trim() || "etkinlik"}.ics` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

registerView("events", (el, { serverId }) => {
  const manage = () => can(serverId, PERM.MANAGE_EVENTS), create = () => eventModal(serverId);
  const page = h("div.page-inner", null, spinner()), events = new Map(), cards = new Map(), head = h("div");
  let showPast = false, gone = false, keyed = null; // keyed: klavyeyle yanıtlanan etkinlik, kart yenilenince odak geri verilir
  add(el, head, h("div.page", null, page));
  const drawHead = () => head.replaceChildren(topbar("calendar", "Etkinlikler", manage() && button("Etkinlik oluştur", create, { kind: "primary small", icon: "calendar-plus" })));

  function card(e, fresh) {
    const d = new Date(e.starts_at), past = e.starts_at < Date.now(), going = e.going.includes(S.me.id), s = S.servers.get(serverId);
    const faces = e.going.slice(0, 6).map(user).filter(u => u.username !== "?");
    const count = h("span.chip.countdown", { class: past ? "" : "accent", "data-at": e.starts_at }, icon("clock", 13), h("span", null, countdown(e.starts_at)));
    const rsvp = past ? null : button(going ? "Katılıyorsun" : "Katıl", busy(ev => { if (ev.detail === 0) keyed = e.id; return going ? api.del(`/events/${e.id}/rsvp`) : api.put(`/events/${e.id}/rsvp`); }), { kind: going ? "going" : "primary", icon: going ? "check" : "hand", "aria-pressed": String(going) });
    return h("article.event-card", { class: [past && "past", fresh && "fresh"].filter(Boolean).join(" "), dataset: { id: e.id } },
      e.cover && h("img.event-cover", { src: e.cover, alt: "", loading: "lazy" }),
      h("div.event-main", null,
        h("time.date-block", { datetime: d.toISOString() }, h("span", null, d.toLocaleDateString("tr-TR", { month: "short" })), h("b", null, d.getDate()), h("small", null, d.toLocaleDateString("tr-TR", { weekday: "short" }))),
        h("div.event-text", null,
          h("div.event-top", null, h("h3", null, e.title), iconButton("ellipsis", "Etkinlik işlemleri", ev => menu(ev.currentTarget, [
            { label: "Takvime ekle", icon: "calendar-plus", run: () => download(e, s.name) },
            { label: "Bağlantıyı kopyala", icon: "link", run: () => copyLink(`s/${serverId}/etkinlikler`, "Etkinlik bağlantısı") },
            manage() && "-", manage() && { label: "Düzenle", icon: "pencil", run: () => eventModal(serverId, events.get(e.id)) },
            manage() && { label: "Etkinliği sil", icon: "trash-2", danger: true, run: async () => { if (await confirmBox({ title: "Etkinlik silinsin mi?", body: `${e.title} herkes için silinir.`, label: "Sil", danger: true })) api.del(`/events/${e.id}`).catch(oops); } }]))),
          h("div.event-meta", null, h("span", { title: fullTime(e.starts_at) }, icon("clock", 15), `${d.toLocaleDateString("tr-TR", { weekday: "long" })}, ${timeOf(e.starts_at)}`), e.location && h("span", null, icon("map-pin", 15), e.location), count),
          e.description && h("p", null, e.description),
          h("footer", null, h("div.ev-faces", { "aria-hidden": "true" }, faces.map(u => avatar(u, 26))),
            h("span.muted.grow", { "data-tip": e.going.slice(0, 20).map(id => display(user(id), serverId).name).join(", ") || null }, past ? `${e.going.length} kişi katıldı` : e.going.length ? `${e.going.length} kişi geliyor` : "İlk katılan sen ol"),
            !past && button("Takvime ekle", () => download(e, s.name), { kind: "ghost cal", icon: "calendar-plus" }), rsvp))));
  }
  const sorted = () => [...events.values()].sort((a, b) => a.starts_at - b.starts_at);
  function draw(freshId) {
    const now = Date.now(), next = sorted().filter(e => e.starts_at > now - LIVE), past = sorted().filter(e => e.starts_at <= now - LIVE).reverse();
    cards.clear();
    const make = e => { const c = card(e, e.id === freshId); cards.set(e.id, c); return c; };
    fill(page, next.length ? next.map(make) : empty(scene("etkinlik-yok"), "Planlanmış bir şey yok", manage() ? "Oyun gecesi, film akşamı ya da toplantı. İlk etkinliği sen aç." : "Yeni bir etkinlik açıldığında burada görünür.", manage() && button("Etkinlik oluştur", create, { kind: "primary", icon: "calendar-plus" })),
      past.length ? h("button.past-toggle", { type: "button", "aria-expanded": String(showPast), onclick: () => { showPast = !showPast; draw(); } }, icon("chevron-down", 16), `Geçen ay olanlar (${past.length})`) : null, showPast && past.map(make));
  }
  async function load() {
    try {
      const [list] = await Promise.all([api.get(`/servers/${serverId}/events`), loadMembers(serverId)]);
      if (gone) return;
      events.clear(); list.forEach(e => events.set(e.id, e)); draw();
    } catch (e) { if (!gone) fill(page, loadError(e, load)); }
  }
  drawHead(); load();
  const tick = setInterval(() => {
    let moved = false;
    for (const c of page.querySelectorAll(".countdown")) {
      const at = +c.dataset.at;
      c.lastChild.textContent = countdown(at);
      moved ||= at < Date.now() && !c.closest(".past");
    }
    if (moved) draw();
  }, 15_000);
  const offs = [
    on("event_update", d => {
      if (d.server_id !== serverId) return;
      const old = events.get(d.event.id); events.set(d.event.id, d.event);
      const node = cards.get(d.event.id);
      if (old && node?.isConnected && old.starts_at === d.event.starts_at) { const c = card(d.event); cards.set(d.event.id, c); const focus = node.contains(document.activeElement) || keyed === d.event.id; keyed = null; node.replaceWith(c); if (focus) c.querySelector("[aria-pressed]")?.focus(); }
      else draw(old ? null : d.event.id);
    }),
    on("event_delete", d => { if (d.server_id === serverId && events.delete(d.id)) draw(); }),
    on("server_refresh", d => { if (d.id === serverId) { drawHead(); if (events.size || !page.querySelector(".spinner")) draw(); } })];
  return () => { gone = true; clearInterval(tick); offs.forEach(f => f()); };
});

const local = ms => { const d = new Date(ms); return new Date(ms - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16); };
function eventModal(serverId, e) {
  const soon = new Date(Date.now() + DAY); soon.setHours(21, 0, 0, 0);
  const title = h("input.input", { value: e?.title || "", maxLength: 80, required: true, placeholder: "Oyun gecesi" });
  const at = h("input.input", { type: "datetime-local", value: local(e?.starts_at || +soon), min: local(Date.now()), required: true });
  const place = h("input.input", { value: e?.location || "", maxLength: 100, placeholder: "Lobi kanalı ya da bir adres" });
  const about = h("textarea.input", { value: e?.description || "", maxLength: 1000, rows: 4, placeholder: "Ne yapılacak, kim ne getirecek?" });
  let cover = e?.cover || null;
  modal({ title: e ? "Etkinliği düzenle" : "Etkinlik oluştur", body: [
    imagePick("Kapak görseli seç", cover, { ready: "kapak", max: 1280, class: "wide", onchange: v => { cover = v; }, draw: url => url ? h("img", { src: url, alt: "" }) : h("span.img-empty", null, icon("image", 20), "Kapak ekle") }),
    field("Etkinlik adı", title), h("div.two-up", null, field("Başlangıç", at), field("Konum", place)), field("Açıklama", about)],
    actions: [{ label: "Vazgeç" }, { label: e ? "Kaydet" : "Etkinliği oluştur", kind: "primary", run: async () => {
      if (!title.value.trim()) { title.focus(); return false; }
      if (!at.value) { at.focus(); return false; }
      const starts_at = e && at.value === local(e.starts_at) ? e.starts_at : +new Date(at.value);
      const body = { title: title.value, description: about.value, location: place.value, cover, starts_at };
      e ? await api.patch(`/events/${e.id}`, body) : await api.post(`/servers/${serverId}/events`, body);
      toast(e ? "Etkinlik güncellendi." : "Etkinlik oluşturuldu.", { kind: "ok" });
    } }] });
  title.focus();
}
