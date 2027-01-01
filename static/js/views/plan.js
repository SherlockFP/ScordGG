// Müsaitlik bulucu: sohbetteki kart, saatlerin boyandığı ortak tablo ve kurma penceresi. Hesap plan-model.js içindedir.
import * as api from "../api.js";
import { PERM, S, can, canSend, channel, display, on } from "../store.js";
import { avatar, button, busy, confirmBox, field, fill, h, icon, modal, oops, select, timeOf, toast } from "../ui.js";
import { HOUR, best, free } from "../plan-model.js";
import { confetti } from "../art.js";

const DAY = 24 * HOUR;
const plans = new Map(); // mesaj → {m, people: Map(kişi → {user, cells}), draws: Set(çizim), load}
const size = m => m.meta.days.length * m.meta.hours, timeAt = (m, i) => m.meta.days[Math.floor(i / m.meta.hours)] + i % m.meta.hours * HOUR;
const dayName = (ms, style = "short") => new Date(ms).toLocaleDateString("tr", { weekday: style }), dayNo = ms => new Date(ms).toLocaleDateString("tr", { day: "numeric", month: "short" });
const spell = (m, r) => `${dayName(timeAt(m, r.at), "long")} ${timeOf(timeAt(m, r.at))}–${timeOf(timeAt(m, r.at) + r.len * HOUR)}`;
const over = m => timeAt(m, size(m) - 1) + HOUR <= Date.now();

function store(m) {
  let p = plans.get(m.id);
  if (!p) plans.set(m.id, p = { people: new Map(), draws: new Set(), load: () => api.get(`/messages/${m.id}/availability`).then(d => { p.people = new Map(d.people.map(x => [x.user.id, x])); paint(p); }) });
  p.m = m; return p;
}
/** Sayfadan kalkan kartın çizimi bir sonraki değişiklikte kendiliğinden düşer. */
const paint = p => p.draws.forEach(d => d.el.isConnected ? d() : p.draws.delete(d));
const watch = (p, el, draw) => { draw.el = el; p.draws.add(draw); draw(); };
on("availability", d => { const p = plans.get(d.message_id); if (!p) return; if (d.cells.includes("1")) p.people.set(d.user.id, d); else p.people.delete(d.user.id); paint(p); });
on("ready", () => plans.forEach(p => { paint(p); if (p.draws.size) p.load().catch(console.warn); }));
const tally = p => { const cells = free([...p.people.values()], size(p.m)); return { cells, counts: cells.map(c => c.length), total: p.people.size }; };
const heat = (n, total) => ({ "--heat": total ? n / total : 0 });
const past = m => i => timeAt(m, i) <= Date.now();
const mayPick = m => { const c = channel(m.channel_id); return m.author.id === S.me.id || (c?.server_id ? can(c.server_id, PERM.MANAGE_MESSAGES | PERM.MANAGE_EVENTS) : c?.owner_id === S.me.id); };

// ── Karttaki küçük tablo ──
export function card(el, m) {
  const p = store(m), mini = h("div.av-mini", { "aria-hidden": "true" }), top = h("p.av-top"), faces = h("span.av-faces"), foot = h("footer");
  fill(el, h("section.av-card", { "aria-label": `Ortak zaman: ${m.meta.title}` }, h("header", null, icon("calendar-clock", 18), h("span.grow", null, h("b", null, m.meta.title), h("small", null, `${dayNo(m.meta.days[0])}${m.meta.days.length > 1 ? ` – ${dayNo(m.meta.days.at(-1))}` : ""}, ${timeOf(timeAt(m, 0))}–${timeOf(timeAt(m, m.meta.hours - 1) + HOUR)}`))), mini, top, foot));
  const draw = () => {
    const now = p.m, { counts, total } = tally(p), pick = now.meta.picked, first = best(counts, now.meta.hours, past(now), 1)[0];
    mini.style.gridTemplateColumns = `repeat(${now.meta.days.length}, 1fr)`;
    fill(mini, now.meta.days.map((d, di) => h("span.av-col", null, h("small", null, dayName(d)), counts.slice(di * now.meta.hours, (di + 1) * now.meta.hours).map((n, hi) => h("i", { class: pick?.start === timeAt(now, di * now.meta.hours + hi) ? "pick" : "", style: heat(n, total) })))));
    top.classList.toggle("picked", !!pick);
    fill(top, pick ? [icon("circle-check", 17), h("b", null, `${dayName(pick.start, "long")} ${dayNo(pick.start)}, ${timeOf(pick.start)}`)] : first ? [icon("sparkles", 16), h("span", null, "En uygun: ", h("b", null, spell(now, first)), total > 1 ? `, ${first.count}/${total} kişi` : "")] : h("span.muted", null, over(now) ? "Bu günler geçti." : "Henüz kimse saatlerini işaretlemedi."));
    fill(faces, [...p.people.values()].slice(0, 5).map(x => avatar(x.user, 22)), total > 0 && h("small", null, `${total} kişi`));
    fill(foot, faces, h("span.grow"), pick ? [pick.event_id && h("a.btn.small", { href: `#/s/${channel(now.channel_id)?.server_id}/etkinlikler` }, icon("calendar", 16), h("span", null, "Etkinliğe bak")), pick.start > Date.now() + 20 * 6e4 && button("Hatırlat", busy(() => remind(now)), { kind: "small", icon: "alarm-clock" })]
      : button(over(now) ? "Tabloyu aç" : p.people.has(S.me.id) ? "Saatlerimi düzenle" : "Saatlerimi işaretle", () => openPlan(now), { kind: `small ${p.people.has(S.me.id) || over(now) ? "" : "primary"}`, icon: "pencil" }));
  };
  el.update = next => { const was = p.m.meta.picked; p.m = next; paint(p); if (!was && next.meta.picked && el.isConnected) confetti(el.firstChild); };
  watch(p, el, draw); p.load().catch(e => fill(top, h("span.muted", null, e.message)));
}
async function remind(m) {
  await api.post("/reminders", { at: m.meta.picked.start - 15 * 6e4, text: m.meta.title });
  toast(`${timeOf(m.meta.picked.start - 15 * 6e4)} için hatırlatıcı kuruldu.`, { kind: "ok" });
}

// ── Boyama tablosu ──
export function openPlan(m) {
  const p = store(m), n = size(m), { hours, days } = m.meta, closed = () => !!p.m.meta.picked || over(p.m) || !canSend(channel(m.channel_id) || {});
  let mine = Array.from(p.people.get(S.me.id)?.cells || "0".repeat(n), c => c === "1"), touched = false, timer = 0, sent = mine.map(Number).join(""), at = 0, info = -1;
  const grid = h("div.av-grid", { role: "grid", "aria-label": "Boş saatler", style: { "--days": days.length } }), tell = h("p.av-info", { role: "status" }), picks = h("div.av-best"), saved = h("small.av-saved", { role: "status" });
  const cells = Array.from({ length: n }, (_, i) => h("button.av-cell", { type: "button", role: "gridcell", tabIndex: i ? -1 : 0, dataset: { i } }, h("b"), icon("check", 13)));
  const head = days.map((d, di) => h("button.av-day", { type: "button", role: "columnheader", "aria-label": `${dayName(d, "long")} ${dayNo(d)}, bütün günü işaretle`, onclick: () => flipAll(cells.map((_, i) => i).filter(i => Math.floor(i / hours) === di)) }, h("b", null, dayName(d)), h("small", null, dayNo(d))));
  fill(grid, h("div.av-row", { role: "row" }, h("span"), head), Array.from({ length: hours }, (_, hi) => h("div.av-row", { role: "row" }, h("button.av-hour", { type: "button", role: "rowheader", "aria-label": `${timeOf(timeAt(m, hi))}, bütün günlerde işaretle`, onclick: () => flipAll(days.map((_, di) => di * hours + hi)) }, timeOf(timeAt(m, hi))), days.map((_, di) => cells[di * hours + hi]))));

  function draw() {
    if (!touched && !timer) mine = Array.from(p.people.get(S.me.id)?.cells || "0".repeat(n), c => c === "1");
    const others = [...p.people.values()].filter(x => x.user.id !== S.me.id), list = mine.includes(true) ? [...others, { user: S.me, cells: mine.map(Number).join("") }] : others, free_ = free(list, n), gone = past(m), shut = closed();
    cells.forEach((c, i) => {
      const k = free_[i].length;
      c.style.setProperty("--heat", list.length ? k / list.length : 0); c.firstChild.textContent = k || ""; c.setAttribute("aria-pressed", String(mine[i])); c.disabled = gone(i) || shut;
      c.classList.toggle("full", k > 1 && k === list.length); c.setAttribute("aria-label", `${dayName(timeAt(m, i), "long")} ${timeOf(timeAt(m, i))}, ${mine[i] ? "boşum, " : ""}${k} kişi boş`);
    });
    const who = i => { const yes = free_[i].map(id => id === S.me.id ? "sen" : display({ id }, channel(m.channel_id)?.server_id).name), no = list.filter(x => !free_[i].includes(x.user.id)).map(x => x.user.id === S.me.id ? "sen" : x.user.name); return [h("b", null, `${dayName(timeAt(m, i), "long")} ${timeOf(timeAt(m, i))}: `), yes.length ? `${yes.join(", ")} boş` : "kimse boş değil", no.length && yes.length ? `; ${no.join(", ")} değil` : "", "."]; };
    fill(tell, info >= 0 ? who(info) : shut ? "Tablo kapandı, yalnızca bakabilirsin." : "Boş olduğun saatlerin üzerinde sürükle. Gün adına ya da saate basınca hepsi işaretlenir.");
    const found = best(free_.map(x => x.length), hours, gone), may = mayPick(p.m) && !p.m.meta.picked;
    fill(picks, found.length > 0 && h("h3", null, "En uygun zamanlar"), found.map((r, i) => h("div.av-pick", { style: { "--i": i } }, h("span.av-bar", { "aria-hidden": "true" }, h("i", { style: { "--heat": r.count / list.length } })), h("span.grow", null, h("b", null, spell(m, r)), h("small", null, `${list.length} kişiden ${r.count} kişi`)),
      may && button("Bunu seç", busy(() => choose(r)), { kind: `small ${i ? "" : "primary"}`, icon: "calendar-plus" }))));
  }
  async function save() {
    timer = 0; const cells = mine.map(Number).join(""); if (cells === sent) { touched = false; return; }
    try { await api.put(`/messages/${m.id}/availability`, { cells }); sent = cells; saved.textContent = "Kaydedildi"; if (mine.map(Number).join("") === cells) touched = false; }
    catch (e) { saved.textContent = "Kaydedilemedi"; oops(e); }
  }
  const change = () => { touched = true; saved.textContent = ""; clearTimeout(timer); timer = setTimeout(save, 600); draw(); };
  const set = (i, v) => { if (!cells[i].disabled) mine[i] = v; };
  function flipAll(list) { const open = list.filter(i => !cells[i].disabled); if (!open.length) return; const v = open.some(i => !mine[i]); open.forEach(i => set(i, v)); change(); }

  // Basılan hücreden parmağın altındakine kadar olan dikdörtgen boyanır
  let from = -1, base = null, value = false;
  const under = e => { const c = document.elementFromPoint(e.clientX, e.clientY)?.closest?.(".av-cell"); return c && grid.contains(c) ? +c.dataset.i : -1; };
  function rect(to) {
    mine = [...base]; const [d1, d2] = [from, to].map(i => Math.floor(i / hours)).sort((a, b) => a - b), [h1, h2] = [from, to].map(i => i % hours).sort((a, b) => a - b);
    for (let d = d1; d <= d2; d++) for (let x = h1; x <= h2; x++) set(d * hours + x, value);
    info = to; change();
  }
  grid.addEventListener("pointerdown", e => { const c = e.target.closest(".av-cell"); if (!c || e.button) return; e.preventDefault(); const i = +c.dataset.i; if (c.disabled) { info = i; return draw(); } grid.setPointerCapture(e.pointerId); from = i; base = [...mine]; value = !mine[i]; move(i); rect(i); });
  grid.addEventListener("pointermove", e => { const i = under(e); if (i < 0) return; if (from >= 0) { if (i !== info) rect(i); } else if (e.pointerType === "mouse" && i !== info) { info = i; draw(); } });
  for (const t of ["pointerup", "pointercancel"]) grid.addEventListener(t, () => { from = -1; });
  grid.addEventListener("pointerleave", () => { if (from < 0) { info = -1; draw(); } });
  const move = i => { cells[at].tabIndex = -1; at = i; cells[i].tabIndex = 0; cells[i].focus({ preventScroll: from >= 0 }); };
  grid.addEventListener("keydown", e => {
    if (!e.target.classList.contains("av-cell")) return;
    const step = { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -hours, ArrowRight: hours }[e.key];
    if (step) { e.preventDefault(); const to = at + step; if (to < 0 || to >= n || Math.abs(step) === 1 && Math.floor(to / hours) !== Math.floor(at / hours) || cells[to].disabled) return; const v = mine[at]; move(to); info = to; if (e.shiftKey) { set(to, v); change(); } else draw(); }
    else if (e.key === " " || e.key === "Enter") { e.preventDefault(); set(at, !mine[at]); info = at; change(); }
  });

  async function choose(r) {
    clearTimeout(timer); await save();
    const c = channel(m.channel_id), event = c?.server_id && can(c.server_id, PERM.MANAGE_EVENTS);
    if (!await confirmBox({ title: "Bu zaman seçilsin mi?", body: `${spell(m, r)}. ${event ? `"${m.meta.title}" etkinliği açılır ve sunucudaki herkes görür${c.view_roles?.length ? " (bu kanalı göremeyenler de)" : ""}.` : "Sohbete haber düşer ve tablo kapanır."}`, label: event ? "Etkinliği oluştur" : "Zamanı seç" })) return;
    await api.post(`/messages/${m.id}/availability/pick`, { start: timeAt(m, r.at) });
    toast(event ? "Etkinlik oluşturuldu." : "Zaman seçildi.", { kind: "ok" }); win.close();
  }
  const win = modal({ title: m.meta.title, subtitle: "Saatler senin saat dilimine göredir.", size: "large av-win", body: [grid, tell, h("div.av-key", { "aria-hidden": "true" }, h("span", null, "Kimse"), [0, .25, .5, .75, 1].map(v => h("i", { style: { "--heat": v } })), h("span", null, "Herkes"), h("span.grow"), saved), picks], onclose: () => { if (timer) { clearTimeout(timer); save(); } } });
  const first = cells.findIndex((_, i) => !past(m)(i)); if (first > 0) { cells[0].tabIndex = -1; cells[at = first].tabIndex = 0; }
  watch(p, win.el, draw); p.load().catch(oops);
}

// ── Kurma ──
export function planModal(channelId, want = "") {
  const today = new Date().setHours(0, 0, 0, 0), dates = Array.from({ length: 14 }, (_, i) => { const d = new Date(today); d.setDate(d.getDate() + i); return +d; });
  const chosen = new Set(), title = h("input.input", { value: want, maxLength: 80, placeholder: "Film gecesi" });
  let start = 18, end = 24;
  const hour = i => `${String(i % 24).padStart(2, "0")}.00`, chips = dates.map((d, i) => h("button.av-chip", { type: "button", "aria-pressed": "false", "aria-label": `${dayName(d, "long")} ${dayNo(d)}`, onclick: () => { if (chosen.has(i)) chosen.delete(i); else if (chosen.size < 7) chosen.add(i); else toast("En fazla 7 gün seçebilirsin."); sync(); } }, h("small", null, i ? dayName(d) : "Bugün"), h("b", null, new Date(d).getDate())));
  const sync = () => chips.forEach((c, i) => c.setAttribute("aria-pressed", String(chosen.has(i))));
  const preset = test => () => { chosen.clear(); dates.forEach((d, i) => { if (chosen.size < 7 && i && test(new Date(d).getDay(), i)) chosen.add(i); }); sync(); };
  const weekend = d => d === 0 || d === 6, to = h("div"), from = select(Array.from({ length: 24 }, (_, i) => [i, hour(i)]), start, v => { start = +v; if (end <= start) end = Math.min(24, start + 4); drawEnd(); });
  const drawEnd = () => fill(to, field("Bitiş", select(Array.from({ length: 24 - start }, (_, i) => [start + i + 1, start + i + 1 === 24 ? "24.00" : hour(start + i + 1)]), end, v => { end = +v; })));
  drawEnd(); preset((_, i) => i < 5)();
  modal({ title: "Ortak zaman bul", subtitle: "Günleri seç, herkes boş saatlerini işaretlesin, en uygun zaman kendiliğinden çıksın.", body: [field("Ne için?", title), h("div.field", null, h("span.field-label", null, "Günler"), h("div.av-chips", null, chips), h("div.row", null, button("Önümüzdeki günler", preset((_, i) => i < 5), { kind: "small" }), button("Hafta sonları", preset(weekend), { kind: "small" }), button("Hafta içi", preset(d => !weekend(d)), { kind: "small" }))), h("div.two-up", null, field("Başlangıç", from), to)],
    actions: [{ label: "Vazgeç" }, { label: "Tabloyu gönder", kind: "primary", icon: "calendar-clock", run: async () => {
      if (!title.value.trim()) { title.focus(); toast("Ne için buluşacağınızı yaz.", { kind: "error" }); return false; }
      if (!chosen.size) { toast("En az bir gün seç.", { kind: "error" }); return false; }
      const days = [...chosen].sort((a, b) => a - b).map(i => new Date(dates[i]).setHours(start));
      openPlan(await api.post(`/channels/${channelId}/availability`, { title: title.value, days, hours: end - start }));
    } }] });
  title.focus();
}
