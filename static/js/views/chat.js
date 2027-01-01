// Kanal görünümü: üst çubuk, mesaj listesi (iki yöne sayfalama, kaydırma sabitleme, okundu), yan paneller.
import * as api from "../api.js";
import { PERM, S, can, channel, channelName, dmPeer, emit, isUnread, on, pref, relation, serverOf, setPref, user, named } from "../store.js";
import { loadMembers } from "../socket.js";
import { add, avatar, button, channelIcon, dayOf, empty, fill, h, icon, iconButton, modal, oops, popover, segmented, select, spinner, toast } from "../ui.js";
import { format } from "../format.js";
import { go, goChannel, registerView } from "../router.js";
import { topbar } from "../shell.js";
import { scene } from "../art.js";
import { composer, outbox } from "./composer.js";
import { canReact, canReply, choose, hideToolbar, markOf, messageEl, messageKey, messageMenu, pinged, react, paintReactions, paintThread, refreshReply, showToolbar, startEdit, stopAudio, togglePin, traceOf, updateMessage } from "./message.js";
import { membersPanel } from "./members.js";
import { newDmModal, startDM } from "./friends.js";
import { directDock } from "./direct.js";
import { gallery } from "./gallery.js";
import { flame } from "../streaks.js";
import { arayuz, dress, focusMode, setFocusMode } from "../look.js";
import { phone } from "../touch.js";
import { resizer } from "../resize.js";
import { animate, flip, melt, still } from "../motion.js";
import { gestures } from "../gestures.js";
import { startCall, toggleCamera, voiceStage, V } from "./voice.js";
import { acik } from "../kanca.js";
import { bridgePop } from "../lazy.js";

const PAGE = 50, KEEP = 300, LIVE = 150, GROUP = 5 * 60_000;
const cache = new Map(); // kanal → son sayfa; geri dönünce ağ beklenmeden çizilir, sonra eşitlenir
on("channel_history", d => cache.delete(d.channel_id));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ── Okunmadı işareti ── Sunucudaki işaret yalnızca ileri gider; geri alınanlar hesap ayarında saklanır.
const unreadMarks = () => S.me?.settings?.unread || {};
let reconnecting = false;
on("ready", () => { reconnecting = true; for (const [id, last] of Object.entries(unreadMarks())) { const c = channel(+id); if (c) c.last_read_id = Math.min(c.last_read_id || 0, last); } });
function setUnreadMark(id, last) {
  const marks = { ...unreadMarks() };
  if (last === null ? !(id in marks) : false) return;
  if (last === null) delete marks[id]; else marks[id] = last;
  setPref("unread", marks);
}
export async function markRead(id, upto) {
  const c = channel(id); if (!c) return;
  const last = Math.max(upto || 0, c.last_message_id);
  setUnreadMark(id, null);
  const s = await api.post(`/channels/${id}/read`, { message_id: last });
  const now = channel(id); if (!now) return;
  now.last_read_id = Math.max(now.last_read_id || 0, s.last_read_id, last); now.mentions = s.mentions; // son mesaj silinmişse sunucu daha küçük değer döndürür
  emit("read", { channel_id: id, last_read_id: now.last_read_id, mentions: s.mentions });
}

// ── Mesaj listesi ── (kanal ve konu panelinde aynı bileşen)
function messageList(channelId, { threadId = null, intro } = {}) {
  const ch = () => channel(channelId);
  const seen = h("div.seen-by", { role: "status", hidden: true });
  const top = h("div.list-top"), msgs = h("div.msgs", { role: "log", "aria-label": threadId ? "Konu yanıtları" : "Mesajlar" }), end = h("div.list-end"), inner = h("div.list-in", null, top, msgs, seen, end), scroller = h("div.chat-scroll", { tabIndex: 0, "aria-label": "Mesaj listesi" }, inner);
  const pill = h("button.jump-pill", { type: "button", hidden: true, onclick: () => toBottom(true) }), upPill = h("button.jump-pill up", { type: "button", hidden: true });
  const el = h("div.chat-list", null, upPill, scroller, pill);
  const byId = new Map(), pending = new Map();
  let before = false, after = false, busyUp = false, busyDown = false, stuck = true, anchor = null, anchorY = 0, lastTop = 0, divider = 0, missed = 0, hold = false, dead = false, loaded = false, turn = 0, readTimer;

  const rows = () => msgs.querySelectorAll(":scope > .msg");
  const firstId = () => +msgs.querySelector(":scope > .msg:not(.pending)")?.dataset.id || 0;
  const lastRow = () => { let e = msgs.lastElementChild; while (e && (!e.m || e.m.nonce)) e = e.previousElementSibling; return e; };
  const lastId = () => +lastRow()?.dataset.id || 0;
  const gap = () => scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight;

  // Kaydırma sabitleme: içerik yukarıdan ya da ortadan büyürse görünen ilk mesaj yerinden oynamaz.
  function note() {
    if (stuck && !after) return; // dipteyken dayanak gerekmez, her mesajda onlarca ölçüm yapılmaz
    const y = scroller.scrollTop, kids = msgs.children; let lo = 0, hi = kids.length - 1;
    while (lo < hi) { const mid = lo + hi >> 1; if (kids[mid].offsetTop + kids[mid].offsetHeight > y) hi = mid; else lo = mid + 1; }
    anchor = kids[lo] || null; while (anchor && !anchor.m) anchor = anchor.nextElementSibling; // ayırıcılar yeniden kurulduğu için dayanak olamaz
    anchorY = anchor ? anchor.offsetTop - y : 0;
  }
  function keep() {
    if (stuck && !after) scroller.scrollTop = scroller.scrollHeight;
    else if (anchor?.isConnected) { const d = anchor.offsetTop - scroller.scrollTop - anchorY; if (Math.abs(d) > 1) scroller.scrollTop += d; }
    lastTop = scroller.scrollTop;
  }
  let raf = 0;
  scroller.addEventListener("scroll", () => {
    raf ||= requestAnimationFrame(() => {
      raf = 0; if (dead) return;
      const y = scroller.scrollTop, g = gap();
      stuck = g < 40 || stuck && y >= lastTop - 1; lastTop = y; // yalnızca kullanıcı yukarı çıkınca dipten ayrılır
      note(); more(); paintPill(); if (stuck) { missed = 0; readSoon(); }
    });
  }, { passive: true });
  const ro = new ResizeObserver(() => { keep(); more(); }); ro.observe(inner); ro.observe(scroller);

  /** Grup, gün ve "Yeni" ayırıcılarını tek bir mesaj için yeniden kurar. */
  function link(e) {
    if (!e?.m) return;
    let p = e.previousElementSibling;
    while (p && !p.m) { const q = p.previousElementSibling; p.remove(); p = q; }
    const m = e.m, q = p?.m, day = !q || new Date(q.created_at).toDateString() !== new Date(m.created_at).toDateString();
    const past = line => line && !m.nonce && m.id > line && !(q && !q.nonce && q.id > line) && (q || !before), fresh = past(divider), here = !threadId && q && past(markOf(channelId));
    if (day) e.before(h("div.day", { role: "separator" }, h("span", null, dayOf(m.created_at))));
    if (fresh) e.before(h("div.new-line", { role: "separator" }, h("span", null, "Yeni")));
    if (here) e.before(h("div.new-line.mark-line", { role: "separator" }, h("span", null, "Buraya kadar okudun")));
    e.classList.toggle("compact", !day && !fresh && !here && q.kind !== "system" && m.kind !== "system" && q.author.id === m.author.id && (m.author.id !== 0 || q.author.name === m.author.name) && !m.reply_to && m.created_at - q.created_at < GROUP);
  }
  const next = e => { let n = e?.nextElementSibling; while (n && !n.m) n = n.nextElementSibling; return n; };
  function dropDivider() { const e = next(msgs.querySelector(":scope > .new-line:not(.mark-line)")); divider = 0; if (e) link(e); }
  const relinkAll = () => rows().forEach(link);
  function make(m, opts) { const e = messageEl(m, { thread: !!threadId, ...opts }); if (!m.nonce) byId.set(m.id, e); return e; }
  function drop(e) { const n = next(e); let p = e.previousElementSibling; e.remove(); if (e.m && byId.get(e.m.id) === e) byId.delete(e.m.id); while (p && !p.m) { const q = p.previousElementSibling; p.remove(); p = q; } link(n); }

  function insertPage(list, where) {
    list = list.filter(m => !byId.has(m.id));
    const els = list.map(m => make(m)), old = msgs.firstElementChild && rows()[0];
    if (where === "up") { msgs.prepend(...els); link(old); } else { const p = msgs.querySelector(":scope > .pending"); p ? p.before(...els) : msgs.append(...els); if (p) link(p); }
    els.forEach(link); if (where === "up") link(old);
  }
  function trim(side) {
    const all = [...rows()].filter(e => !e.m.nonce), live = stuck && !after, extra = all.length - (live ? LIVE : KEEP); // dipteyken eskiler daha erken ve toplu bırakılır, yukarı çıkınca yeniden gelir
    if (extra <= (live ? 30 : 0)) return;
    for (const e of side === "up" ? all.slice(0, extra) : all.slice(-extra)) if (!e.editor) { byId.delete(e.m.id); e.remove(); }
    if (side === "up") { before = true; while (msgs.firstElementChild && !msgs.firstElementChild.m) msgs.firstElementChild.remove(); } else after = true;
    link(rows()[0]); paintTop();
  }
  const fetchPage = p => api.get(`/channels/${channelId}/messages`, { limit: PAGE, thread: threadId, ...p });

  async function more() {
    if (!loaded || dead) return;
    if (before && !busyUp && scroller.scrollTop < 900) {
      busyUp = true;
      try { const r = await fetchPage({ before: firstId() }); if (dead) return; note(); before = r.more_before; insertPage(r.messages, "up"); if (!stuck) trim("down"); paintTop(); keep(); }
      catch (e) { fill(top, retryRow(e, () => { busyUp = false; paintTop(); more(); })); return; }
      busyUp = false; requestAnimationFrame(more);
    }
    if (after && !busyDown && gap() < 900) {
      busyDown = true;
      try { const r = await fetchPage({ after: lastId() }); if (dead) return; note(); after = r.more_after; stuck = false; insertPage(r.messages, "down"); trim("up"); fill(end); keep(); paintPill(); }
      catch (e) { fill(end, retryRow(e, () => { busyDown = false; fill(end); more(); })); return; }
      busyDown = false; requestAnimationFrame(more);
    }
  }
  const retryRow = (e, run) => h("div.list-retry", null, h("span", null, e.message), button("Tekrar dene", run, { kind: "small" }));
  const skeleton = n => h("div.list-skeleton", { role: "status", "aria-label": "Mesajlar yükleniyor", style: { containIntrinsicHeight: `${n * 62 - 22}px` } }, Array.from({ length: n }, (_, i) => h("div", null, h("i.skeleton"), h("span", null, h("b.skeleton", { style: { width: `${90 + i * 37 % 60}px` } }), h("b.skeleton", { style: { width: `${35 + i * 29 % 50}%` } })))));
  function paintTop() { fill(top, before ? skeleton(3) : intro?.(byId.size === 0 && !pending.size)); }

  function reset(r) {
    byId.clear(); fill(msgs); before = r.more_before; after = r.more_after;
    insertPage(r.messages, "down");
    for (const m of outbox.values()) if (m.channel_id === channelId && (m.thread_id || null) === threadId && !after) onPending(m);
    loaded = true; paintTop(); seenSoon();
  }
  /** around: gidilecek mesaj. Yoksa son sayfa; okunmamış varsa ayırıcıya konumlanır. */
  async function load(around) {
    const mine = ++turn, old = !around && !threadId && cache.get(channelId);
    if (old && !byId.size) { reset(old); place(); await resync(); if (!dead && divider && stuck) place(); return; }
    const began = performance.now(), bones = !byId.size && skeleton(9); if (bones) fill(top, bones);
    try {
      const r = await fetchPage(around ? { around } : {}); if (dead || mine !== turn) return;
      reset(r); if (bones && performance.now() - began > 260) melt(bones, el, msgs); // daha çabuk gelen sayfada iskelet hiç görünmemiştir
      if (around) { stuck = false; if (byId.has(around)) flash(around); else { stuck = !after; keep(); const root = !threadId && await findThread(around); if (root) emit("chat:thread", { m: { id: root, channel_id: channelId }, at: around }); else toast(threadId ? "Bu yanıt silinmiş." : "Mesaj bulunamadı. Silinmiş olabilir."); } }
      else place();
      paintPill(); more(); readSoon();
    } catch (e) { if (!dead && mine === turn) { fill(msgs); fill(top, empty(scene("hata", 180), "Mesajlar yüklenemedi", e.message, button("Tekrar dene", () => load(around), { icon: "refresh-cw" }))); } }
  }
  function place() {
    stuck = true; keep();
    const line = msgs.querySelector(".new-line:not(.mark-line)");
    if (line && line.offsetTop < scroller.scrollTop) { stuck = false; scroller.scrollTop = line.offsetTop - 60; }
    lastTop = scroller.scrollTop; note();
    const first = firstId(), unseen = divider && before && first > divider;
    upPill.hidden = !unseen;
    if (unseen) fill(upPill, icon("arrow-up", 15), "Okunmamış ilk mesaja git"), upPill.onclick = toUnread;
    const mark = !threadId && !unseen && markOf(channelId), at = mark && byId.get(mark);
    if (mark && (at ? at.offsetTop < scroller.scrollTop : first > mark)) { // işaret görünmüyorsa kısa süre hatırlatılır
      upPill.hidden = false; fill(upPill, icon("book-marked", 15), "Kaldığın yere git"); upPill.onclick = () => { upPill.hidden = true; jump(mark); };
      setTimeout(() => { if (!upPill.querySelector('[href="#i-arrow-up"]')) upPill.hidden = true; }, 8000);
    }
  }
  /** İlk okunmamışa gider; yoksa false. */
  function toUnread() {
    if (!divider) return false;
    const show = () => msgs.querySelector(".new-line:not(.mark-line)")?.scrollIntoView({ block: "center" });
    upPill.hidden = true; stuck = false; if (msgs.querySelector(".new-line:not(.mark-line)")) show(); else load(divider).then(show);
    return true;
  }
  function flash(id) {
    const e = byId.get(id); stuck = false;
    e.scrollIntoView({ block: "center" }); lastTop = scroller.scrollTop; stuck = !after && gap() < 40; note(); readSoon(); // kaydırma gerekmeyen kısa sohbette de okundu sayılsın
    e.classList.remove("flash"); void e.offsetWidth; e.classList.add("flash"); e.addEventListener("animationend", () => e.classList.remove("flash"), { once: true });
  }
  function jump(id) { if (byId.has(id)) flash(id); else return load(id); }
  async function toBottom(smooth) {
    missed = 0;
    if (after) { byId.clear(); await load(); stuck = true; keep(); return; }
    stuck = true;
    if (smooth && gap() < scroller.clientHeight * 2 && !still()) scroller.scrollTo({ top: scroller.scrollHeight, behavior: "smooth" }); else keep();
    paintPill(); readSoon();
  }
  function paintPill() {
    const show = loaded && (after || gap() > 500 || missed > 0 && !stuck), key = `${missed}`;
    if (pill.hidden === !show && pill.dataset.key === key) return;
    pill.hidden = !show; pill.dataset.key = key; pill.classList.toggle("fresh", missed > 0);
    fill(pill, icon("arrow-down", 16), missed ? h("b", null, missed > 99 ? "99+ yeni mesaj" : `${missed} yeni mesaj`) : h("span", null, "En sona git"));
    if (missed > 1) animate(pill.lastChild, [{ transform: "translateY(70%)", opacity: 0 }, {}], { duration: 200 });
  }

  /** Bağlantı koptuktan sonra kaçan ekleme, düzenleme ve silmeleri yalnızca farkı işleyerek tamamlar. */
  async function resync() {
    if (!loaded) return load();
    const at = stuck ? 0 : anchor?.m && !anchor.m.nonce ? anchor.m.id : firstId();
    let r; try { r = await fetchPage(at ? { around: at } : {}); } catch (e) { return; } // bağlantı yeniden kurulunca tekrar denenir
    if (dead) return;
    const list = r.messages, last = lastId();
    if (!list.length) { [...byId.values()].forEach(drop); paintTop(); return; }
    note();
    if (!at && r.more_before && list[0].id > last) { byId.clear(); reset(r); stuck = true; keep(); return readSoon(); }
    const lo = r.more_before ? list[0].id : 0, hi = r.more_after ? list.at(-1).id : Infinity, fresh = new Map(list.map(m => [m.id, m]));
    for (const [id, e] of [...byId]) if (id >= lo && id <= hi) { const m = fresh.get(id); if (!m) drop(e); else if (!same(e.m, m)) updateMessage(e, m); }
    insertPage(list.filter(m => m.id > last), "down");
    after = r.more_after; paintTop(); keep(); paintPill(); readSoon(); more();
  }

  // ── Canlı olaylar ──
  const here = (c, t) => c === channelId && (t || null) === threadId;
  const present = () => document.visibilityState === "visible" && document.hasFocus() && !document.querySelector(".voice-stage.expanded, .sokak-view"); // büyütülmüş sahne ya da açık sokak sohbeti örter
  function onPending(m) {
    if (pending.has(m.nonce)) { const old = pending.get(m.nonce), e = pendingEl(m); old.replaceWith(e); pending.set(m.nonce, e); link(e); return; }
    const e = pendingEl(m); pending.set(m.nonce, e); msgs.append(e); link(e); enter(e);
  }
  function pendingEl(m) {
    const e = make(m); e.classList.add("pending"); e.classList.toggle("failed", !!m.failed);
    e.append(m.failed ? h("div.msg-failed", { role: "alert" }, icon("triangle-alert", 15), h("span.grow", null, `Gönderilemedi. ${m.failed}`), button("Tekrar dene", () => m.retry(), { kind: "small" }), button("Vazgeç", () => m.discard(), { kind: "small ghost" }))
      : m.attachments.length ? h("i.msg-progress", { role: "progressbar", "aria-label": "Yükleniyor" }) : "");
    return e;
  }
  /** Yeni mesaj: kendisi belirir, dipteyken liste onun boyu kadar yukarı kayar. Mesaj yağmurunda canlandırılmaz, akış okunur kalır. */
  let entered = 0;
  function enter(e) {
    const now = performance.now(), calm = now - entered > 180; entered = now;
    if (!calm || document.hidden) return;
    e.classList.add("arrive");
    if (stuck && !after && loaded && !still()) animate(inner, [{ transform: `translateY(${Math.min(120, e.offsetHeight + 14)}px)` }, { transform: "none" }], { duration: 220 });
  }
  function settle(nonce, m) {
    const old = pending.get(nonce); pending.delete(nonce);
    if (!old) return false;
    if (byId.has(m.id)) { drop(old); return true; }
    const e = make(m, { fresh: true }), was = old.querySelectorAll(".att-img img");
    e.querySelectorAll(".att-img img").forEach((img, i) => { if (was[i]) img.style.backgroundImage = `url("${was[i].src}")`; }); // yerel önizleme, asıl görsel inene kadar altta kalır
    old.replaceWith(e); link(e); link(next(e));
    return true;
  }
  function arrive(m) {
    if (byId.has(m.id)) return;
    const own = m.author.id === S.me.id, watching = stuck && present();
    if (after) { missed++; return paintPill(); }
    if (!own && !watching && !divider && !threadId) divider = lastId();
    const e = make(m, { fresh: true }), p = msgs.querySelector(":scope > .pending");
    p ? p.before(e) : msgs.append(e);
    link(e); if (p) link(p);
    if (top.querySelector(".chat-empty")) paintTop();
    enter(e);
    if (stuck) { trim("up"); keep(); } else if (!own) missed++;
    paintPill(); if (watching) readSoon();
  }
  const each = fn => rows().forEach(fn);
  // "Görüldü": yalnızca özel sohbette, son mesaj benimse
  const paintSeen = () => {
    const c = ch(), last = [...rows()].at(-1)?.m;
    const who = !threadId && c?.members && !after && last?.author.id === S.me.id && !last.nonce && last.kind !== "system" ? c.members.filter(u => u.id !== S.me.id && (c.seen?.[u.id] || 0) >= last.id) : [];
    seen.hidden = !who.length;
    if (who.length) { fill(seen, c.kind === "dm" ? ["Görüldü", icon("check-check", 14)] : [who.map(u => avatar(user(u.id), 16)), h("span", null, `${who.map(u => user(u.id).name).join(", ")} gördü`)]); if (stuck) keep(); }
  };
  const seenSoon = () => requestAnimationFrame(() => dead || paintSeen());
  const offs = [
    on("message chat:sent chat:pending message_delete dm_read ready", seenSoon),
    on("message", ({ message: m, nonce }) => {
      if (here(m.channel_id, m.thread_id)) { if (!(nonce && settle(nonce, m))) arrive(m); }
      else if (!threadId && m.channel_id === channelId) { const e = byId.get(m.thread_id); if (e) { e.m.thread = { count: (e.m.thread?.count || 0) + 1, last_id: m.id }; paintThread(e); } }
    }),
    on("message_update", m => { const e = byId.get(m.id); if (e) { note(); updateMessage(e, m); keep(); } if (m.channel_id === channelId) each(r => { if (r.m.reply_to?.id === m.id) refreshReply(r, { id: m.id, author: m.author, content: m.content, kind: m.kind, meta: m.meta, attachments: m.attachments.length }); }); }),
    on("message_delete", d => {
      if (d.channel_id !== channelId) return;
      const e = byId.get(d.id);
      if (e && acik("silinenIz") && e.m.author.id !== S.me.id && !ch()?.expire) { // kendi sildiğimi ve süresi dolanı bilmek gerekmez
        note(); const p = e.previousElementSibling, more = p?.m?.meta?.event === "trace" ? p : null, t = traceOf(e, (more?.m.meta.n || 0) + 1);
        e.editor?.destroy(); byId.delete(d.id); if (anchor === e || anchor === more) anchor = t; more?.remove(); e.replaceWith(t); link(t); link(next(t)); keep();
      } else if (e) { note(); if (anchor === e) { anchor = next(e); anchorY = anchor ? e.offsetTop - scroller.scrollTop : 0; } if (S.route.name === "channel" && !document.hidden) collapse(e, () => { drop(e); paintTopIfEmpty(); seenSoon(); }); else drop(e); byId.delete(d.id); }
      const root = !threadId && d.thread_id && byId.get(d.thread_id); if (root?.m.thread) { root.m.thread.count--; paintThread(root); }
      each(r => { if (r.m.reply_to?.id === d.id) refreshReply(r, { id: d.id, deleted: true }); });
    }),
    on("channel_history", d => { if (d.channel_id === channelId && !threadId && stuck) load(); }), // Discord'dan eski mesajlar araya girdi
    on("reaction", d => { const e = byId.get(d.message_id); if (e) { note(); e.m.reactions = d.reactions; paintReactions(e); keep(); } }),
    on("chat:pending", async m => { if (!here(m.channel_id, m.thread_id)) return; if (pending.has(m.nonce)) return onPending(m); if (after) await toBottom(); else onPending(m); if (!threadId) { dropDivider(); } if (top.querySelector(".chat-empty")) paintTop(); stuck = true; keep(); }),
    on("chat:sent", ({ nonce, message: m }) => { if (here(m.channel_id, m.thread_id) && !settle(nonce, m) && !after) arrive(m); }),
    on("chat:failed", m => pending.has(m.nonce) && onPending(m)),
    on("chat:discard", m => { const e = pending.get(m.nonce); pending.delete(m.nonce); if (e) drop(e); }),
    on("chat:progress", d => pending.get(d.nonce)?.style.setProperty("--p", d.p)),
    on("relation", d => each(e => { if (e.m.author.id === d.user.id && !e.m.nonce && e.classList.contains("blocked") !== (d.kind === "blocked")) { const n = make(e.m); e.replaceWith(n); link(n); } })),
    on("prefs", k => { if (k === "bookmarks") relinkAll(); if (k === "embeds" || k === "clock24") { each(e => { if (e.m.nonce) return; const n = make(e.m); e.replaceWith(n); }); relinkAll(); } }),
    on("offline", () => clearTimeout(readTimer)), on("voice:stage voice:me", () => focus()),
  ];
  const paintTopIfEmpty = () => { if (!byId.size && !before) paintTop(); };
  function collapse(e, done) {
    const fade = animate(e, [{ opacity: 1 }, { opacity: 0, transform: "translateX(18px) scale(.94)" }], { duration: 130, easing: "ease-out", fill: "forwards" });
    if (!fade) return done();
    fade.onfinish = fade.oncancel = () => { fade.onfinish = fade.oncancel = null; if (!dead) flip(() => msgs.children, () => { done(); keep(); }); }; // boşluğu ötekiler kayarak kapatır
  }

  // ── Okundu ──
  function readSoon() { if (hold) return; clearTimeout(readTimer); readTimer = setTimeout(readNow, 500); }
  function readNow() {
    const c = ch(); if (dead || !c || hold || !loaded || after || !stuck || !present() || !S.online) return;
    if (threadId ? isUnread(c) || !c.mentions : !isUnread(c) && !c.mentions) return; // konu, kanalın okunmamışını silmez; yalnızca kendi bahsetme rozetini düşürür
    markRead(channelId, threadId ? 0 : lastId()).catch(() => {}); // sıradaki mesajda ya da odakta yeniden denenir
  }
  const focus = () => { if (stuck) readSoon(); };
  addEventListener("focus", focus); document.addEventListener("visibilitychange", focus);

  function unreadFrom(m) {
    const c = ch(), p = byId.get(m.id)?.previousElementSibling; let q = p; while (q && !q.m) q = q.previousElementSibling;
    const last = q && !q.m.nonce ? q.m.id : m.id - 1;
    hold = true; clearTimeout(readTimer); divider = last; c.last_read_id = last; setUnreadMark(channelId, last);
    relinkAll(); emit("read", { channel_id: channelId, last_read_id: last, mentions: c.mentions || 0 });
    toast("Bu mesajdan sonrası okunmadı sayılacak.", { kind: "ok", ms: 2500 });
  }

  gestures(msgs, { can: e => canReply(e.m), reply: e => emit("chat:reply", { m: e.m, thread: !!threadId }), react: e => { if (canReact(e.m)) react(e.m, pref("dblReact")); } });
  // Araç çubuğu ve klavye: liste tek dinleyiciyle çalışır
  msgs.addEventListener("pointerover", e => { const m = e.target.closest(".msg"); if (m && !(e.pointerType === "touch" && phone()) && !document.querySelector(".popover")) showToolbar(m); }); // telefonda yeri basılı tutma menüsüdür
  scroller.addEventListener("pointerleave", e => { if (e.pointerType !== "touch" && !document.querySelector(".popover")) hideToolbar(); });
  msgs.addEventListener("contextmenu", e => { const m = e.target.closest(".msg"); if (m && !e.target.closest("a, textarea, .msg-name, .msg-avatar") && !e.defaultPrevented) messageMenu(e, m); });
  scroller.addEventListener("keydown", e => {
    const cur = e.target.closest?.(".msg");
    if (e.target !== scroller && e.target !== cur) { if (e.key === "Escape" && cur && !e.defaultPrevented) cur.focus(); return; }
    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      const all = [...rows()], i = cur ? all.indexOf(cur) + (e.key === "ArrowUp" ? -1 : 1) : all.length - 1;
      if (all[i]) { e.preventDefault(); all[i].focus(); showToolbar(all[i]); }
    } else if (cur) messageKey(e, cur);
  });
  // Uygulama içi bağlantılar yeni sekme açmaz
  scroller.addEventListener("click", e => { const a = e.target.closest("a[href]"); if (a && !e.ctrlKey && !e.metaKey && a.origin === location.origin && a.pathname === "/" && a.hash) { e.preventDefault(); go(a.hash.slice(2)); } });

  return {
    el, scroller, load, jump, toBottom, resync, unreadFrom, keep,
    has: id => byId.has(id), get: id => byId.get(id),
    toUnread, pings: () => [...rows()].map(e => e.m).filter(m => !m.nonce && divider && m.id > divider && pinged(m)),
    setDivider(id) { divider = id; }, release() { hold = false; },
    editLast() { const e = [...rows()].reverse().find(e => e.m.author.id === S.me.id && e.m.kind === "text" && !e.m.nonce); if (e) startEdit(e); },
    clearDivider() { dropDivider(); hold = false; toBottom(); },
    destroy() {
      if (loaded && !threadId && !after) { const list = [...rows()].filter(e => !e.m.nonce).slice(-PAGE).map(e => e.m); cache.delete(channelId); cache.set(channelId, { messages: list, more_before: before || byId.size > list.length, more_after: false }); if (cache.size > 20) cache.delete(cache.keys().next().value); }
      dead = true; offs.forEach(f => f()); ro.disconnect(); clearTimeout(readTimer); cancelAnimationFrame(raf); removeEventListener("focus", focus); document.removeEventListener("visibilitychange", focus);
      rows().forEach(e => e.editor?.destroy());
    },
  };
}

// ── Kanal görünümü ──
let current = null, wantThread = null;
const threadOf = new Map(); // bu oturumda gelen konu mesajları: bildirim bağlantısı yalnızca mesajın kimliğini taşır
on("message", ({ message: m }) => { if (m.thread_id) { threadOf.set(m.id, m.thread_id); if (threadOf.size > 500) threadOf.delete(threadOf.keys().next().value); } });
const findThread = async id => threadOf.get(id) ?? (await api.get("/notifications").catch(() => null))?.items.find(n => n.data.message_id === id)?.data.thread_id;
const isWide = () => innerWidth / (pref("zoom") / 100) > 1100;

/** Sokak arayüzünde üye listesi kapalı başlar ve ayrı hatırlanır. */
const membersKey = () => arayuz() === "sokak" ? "scord_members_sokak" : "scord_members";

function chatView(id) {
  const ch = () => channel(id), c0 = ch(), isDm = !c0.server_id;
  const col = h("div.chat-col"), row = h("div.chat-row", null, col), head = h("div.chat-head"), root = h("div.chat", null, head, row);
  let panel = null, stage = null;
  const list = messageList(id, { intro });
  const box = composer(c0, { onup: list.editLast }), dock = c0.kind === "dm" && directDock(id);
  if (isUnread(c0) && c0.last_read_id) list.setDivider(c0.last_read_id);

  function intro(bare) {
    const c = ch(); if (!c) return null;
    const peer = c.kind === "dm" && user(dmPeer(c).id), art = bare ? scene("bos-kanal", 200) : peer ? avatar(peer, 72) : h("span.intro-icon", null, channelIcon(c, c.kind === "voice" ? "volume-2" : c.kind === "group" ? "users" : c.view_roles?.length ? "lock" : c.send_roles?.length ? "megaphone" : "hash", 30));
    return h("div.chat-intro", { class: bare ? "chat-empty" : "" }, art, h("h2", null, peer ? peer.name : c.kind === "group" ? channelName(c) : `${c.kind === "voice" ? "" : "#"}${c.name}`),
      h("p", null, peer ? `${peer.name} ile sohbetinin başlangıcı.` : c.kind === "group" ? "Grubun başlangıcı. İlk mesaj senden gelsin." : c.topic || (c.expire ? `Buraya yazılanlar ${c.expire % 60 ? `${c.expire} dakika` : `${c.expire / 60} saat`} sonra kendiliğinden silinir.` : "Kanalın başlangıcı. Söze ilk sen başla.")));
  }

  function paintHead() {
    const c = ch(); if (!c) return;
    const peer = c.kind === "dm" && user(dmPeer(c).id), s = serverOf(c), ic = c.kind === "voice" ? "volume-2" : c.view_roles?.length ? "lock" : c.send_roles?.length ? "megaphone" : "hash";
    const calling = S.voice.has(id);
    const membersBtn = iconButton(peer ? "user-round" : "users", peer ? "Profil" : "Üyeler", () => { const hidden = focusMode(); if (hidden) setFocusMode(false); if (!hidden || panel?.kind !== "members") toggleMembers(); }, { "aria-pressed": String(panel?.kind === "members" && !focusMode()) });
    const bar = topbar(isDm ? null : ic, channelName(c),
      isDm && V.channelId !== id && relation(peer?.id) !== "blocked" && [iconButton("phone", calling ? "Aramaya katıl" : "Sesli ara", () => startCall(id), { class: calling ? "ringing" : "" }), iconButton("video", "Görüntülü ara", async () => { await startCall(id); if (V.channelId === id && !V.video) toggleCamera(); })],
      isDm && iconButton("user-plus", c.kind === "dm" ? "Grup oluştur" : "Kişi ekle", addPeople, { class: "wide-only" }),
      iconButton("messages-square", "Konular", e => pinsPop(e.currentTarget, "threads"), { class: "wide-only" }), iconButton("images", "Medya", () => panel?.kind === "media" ? closePanel() : openGallery(), { class: "wide-only", "aria-pressed": String(panel?.kind === "media") }), iconButton("pin", "Sabitlenenler", e => pinsPop(e.currentTarget, "pins")),
      membersBtn, iconButton(focusMode() ? "minimize" : "focus", focusMode() ? "Odak modundan çık" : "Odak modu", () => setFocusMode(!focusMode()), { class: "wide-only", "aria-pressed": String(focusMode()) }), iconButton("search", "Ara", () => panel?.kind === "search" ? closePanel() : openSearch(), { "aria-pressed": String(panel?.kind === "search") }));
    const title = bar.querySelector("h1");
    if (!isDm && c.icon) bar.querySelector(":scope > .icon").replaceWith(channelIcon(c, ic, 22));
    if (peer) { title.before(avatar(peer, 28, { status: true })); title.replaceWith(h("button.dm-title.ellipsis", { type: "button", "data-profile": peer.id }, h("h1.ellipsis", null, peer.name)), flame(peer.id, { label: true }) || ""); }
    else if (c.kind === "group") title.before(c.icon ? h("img.group-icon", { src: c.icon, alt: "" }) : icon("users"));
    if (c.topic) title.after(h("button.topic.ellipsis", { type: "button", onclick: () => modal({ title: `#${c.name}`, body: h("p.topic-full", null, format(c.topic, { channelId: id })) }) }, c.topic));
    if (c.discord) bar.querySelector(".topic, h1").after(h("button.dc-chip", { type: "button", class: c.discord.paused ? "paused" : "", "aria-label": "Discord köprüsü", "aria-haspopup": "dialog", onclick: e => bridgePop(e.currentTarget, c.discord) }, h("span.bot-tag.dc", null, "DISCORD")));
    fill(head, bar);
    root.classList.toggle("voice", c.kind === "voice");
    col.classList.toggle("pictured", !!c.background);
    col.style.setProperty("--ch-bg", !dress(col, c.background) && c.background ? `url("${c.background.url}")` : "none"); col.style.setProperty("--ch-dim", `${c.background?.dim || 88}%`);
  }

  // ── Ses sahnesi ──
  function paintStage() {
    const c = ch(), want = c && (c.kind === "voice" || S.voice.has(id) || V.channelId === id);
    if (want && !stage) { stage = voiceStage(c); stage.el.classList.add("chat-stage"); row.prepend(stage.el); root.classList.add("has-stage"); }
    else if (!want && stage) { stage.destroy(); stage.el.remove(); stage = null; root.classList.remove("has-stage"); }
  }

  // ── Yan panel ── (üyeler, konu, arama; aynı anda biri)
  function closePanel(refocus) { if (!panel) return; panel.destroy(); panel.el.remove(); panel = null; root.classList.remove("has-panel"); paintHead(); if (refocus) box.focus(); }
  function openPanel(p) { closePanel(); panel = p; p.el.classList.add("side-panel"); row.append(p.el); root.classList.add("has-panel"); paintHead();
    const members = p.kind === "members", dm = members && c0.kind === "dm"; // profil kartı ile üye listesi ayrı genişlik ister
    p.el.prepend(resizer({ key: members ? dm ? "scord_profile_panel_w" : "scord_members_panel_w" : "scord_side_panel_w", min: members ? 180 : 280, max: members ? 560 : 720, label: "Panel genişliği", from: "left", width: () => p.el.offsetWidth, apply: px => px ? p.el.style.setProperty("--panel-w", `${px}px`) : p.el.style.removeProperty("--panel-w") }));
  }
  function toggleMembers(show = panel?.kind !== "members") {
    if (isWide() && c0.kind !== "dm") localStorage.setItem(membersKey(), show ? "1" : "0");
    if (!show) return closePanel();
    const m = membersPanel(ch()); m.el.addEventListener("close", () => toggleMembers(false)); openPanel({ kind: "members", el: m.el, destroy: m.destroy });
  }
  const restoreMembers = () => { if (c0.kind !== "dm" && c0.kind !== "voice" && isWide() && (localStorage.getItem(membersKey()) ?? (arayuz() === "sokak" ? "0" : "1")) !== "0") { toggleMembers(true); panel.el.style.animation = "none"; } }; // görünümle birlikte gelir, ayrıca kaymaz
  const panelHead = (title, sub) => h("header.panel-head", null, h("span.grow", null, h("h3.ellipsis", null, title), sub && h("small.ellipsis", null, sub)), iconButton("x", "Kapat", () => { closePanel(true); restoreMembers(); }));

  function openThread(rootId, jumpTo) {
    if (panel?.threadId === rootId) { if (jumpTo) panel.list.jump(jumpTo); return panel.box.focus(); }
    const top = h("div.thread-root", null, spinner()), tl = messageList(id, { threadId: rootId, intro: () => top }), tb = composer(ch(), { threadId: rootId, onup: tl.editLast });
    const el = h("aside.thread-panel", { "aria-label": "Konu" }, panelHead("Konu", channelName(ch())), tl.el, tb.el);
    openPanel({ kind: "thread", threadId: rootId, el, list: tl, box: tb, destroy() { offs.forEach(f => f()); tl.destroy(); tb.destroy(); } });
    const show = m => { const e = messageEl(m, { thread: true }); e.addEventListener("pointerenter", ev => ev.pointerType === "touch" && phone() || showToolbar(e)); e.addEventListener("contextmenu", ev => !ev.defaultPrevented && messageMenu(ev, e)); fill(top, e); };
    const offs = [
      on("message_update", m => m.id === rootId && top.firstChild.m && updateMessage(top.firstChild, m)),
      on("reaction", d => { const e = top.firstChild; if (d.message_id === rootId && e.m) { e.m.reactions = d.reactions; paintReactions(e); } }),
      on("message_delete", d => { if (d.id === rootId) { closePanel(); toast("Bu konu silindi."); } }),
    ];
    const known = list.get(rootId)?.m;
    if (known) show({ ...known });
    else api.get(`/channels/${id}/messages`, { around: rootId, limit: 1 }).then(r => { const m = r.messages.find(m => m.id === rootId); if (m) show(m); else { closePanel(); toast("Bu konu silinmiş."); } }).catch(e => fill(top, h("p.muted", null, e.message)));
    tl.load(jumpTo); tb.focus();
  }

  function openSearch() {
    const c = ch(), s = serverOf(c), q = h("input.input", { type: "search", placeholder: "Mesajlarda ara", "aria-label": "Mesajlarda ara", maxLength: 200 }), results = h("div.search-results"); let has = "", from = "", scope = "channel", turn = 0, timer;
    const who = c.server_id ? [...(S.members.get(c.server_id)?.values() || [])].map(m => m.user) : c.members;
    const hint = () => fill(results, empty(scene("arama-yok", 160), "Ne arıyorsun?", "Bir kelime yaz ya da yukarıdaki türlerden birini seç."));
    const terms = new Set();
    async function run(beforeId) {
      const mine = ++turn, text = q.value.trim();
      if (!text && !has && !from) return hint();
      if (!beforeId) fill(results, spinner());
      try {
        const r = await api.get("/search", { q: text, has, from, before: beforeId, ...(scope === "channel" ? { channel_id: id } : { server_id: s.id }) });
        if (mine !== turn) return;
        const els = r.messages.map(m => {
          const cn = channel(m.channel_id), e = messageEl(m, { preview: true });
          return h("div.result", { role: "link", tabIndex: 0, onclick: ev => { if (!ev.target.closest("a, button, video, .wave")) goMessage(m.channel_id, m.id, m.thread_id); }, onkeydown: ev => { if (ev.key === "Enter" && ev.target === ev.currentTarget) goMessage(m.channel_id, m.id, m.thread_id); } }, (scope !== "channel" || m.thread_id) && h("small.result-where", null, scope !== "channel" ? `#${cn?.name || "kanal"}` : "", m.thread_id && " Konu içinde"), e);
        });
        if (beforeId) results.lastChild.remove(); else fill(results);
        add(results, els.length || beforeId ? els : empty(scene("arama-yok", 160), "Sonuç yok", "Daha kısa ya da farklı bir kelime dene."), r.more && button("Daha eski sonuçlar", () => run(r.messages.at(-1).id), { kind: "wide ghost" }));
        if (!beforeId) terms.clear();
        paintTerms(results, text);
      } catch (e) { if (mine === turn) fill(results, empty(null, "Arama yapılamadı", e.message, button("Tekrar dene", () => run(), { kind: "small" }))); }
    }
    q.oninput = () => { clearTimeout(timer); timer = setTimeout(run, 300); };
    q.onkeydown = e => { if (e.key === "Enter") { clearTimeout(timer); run(); } if (e.key === "Escape") { closePanel(true); restoreMembers(); } };
    const chips = h("div.chips", { role: "group", "aria-label": "İçerik türü" }, [["image", "Görsel", "image"], ["file", "Dosya", "file"], ["link", "Bağlantı", "link"], ["voice", "Ses", "mic"]].map(([v, l, ic]) => h("button.chip", { type: "button", "aria-pressed": "false", onclick: e => { has = has === v ? "" : v; [...chips.children].forEach(b => { const on = b === e.currentTarget && !!has; b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); }); run(); } }, icon(ic, 14), l)));
    const el = h("aside.search-panel", { "aria-label": "Arama" }, panelHead("Ara"), h("div.search-form", null, q, s && segmented([["channel", "Bu kanal"], ["server", "Bütün sunucu"]], scope, v => { scope = v; run(); }, "Arama yeri"), chips,
      select([["", "Herkesten"], ...who.map(u => [u.id, named(user(u.id))]).sort((a, b) => a[1].localeCompare(b[1], "tr"))], "", v => { from = v; run(); })), results);
    el.querySelector("select").setAttribute("aria-label", "Gönderen");
    openPanel({ kind: "search", el, destroy() { turn++; clearTimeout(timer); CSS.highlights?.delete("arama"); } });
    hint(); q.focus();
  }

  function openGallery() {
    const g = gallery(id, (mid, thread) => goMessage(id, mid, thread));
    openPanel({ kind: "media", el: h("aside.media-panel", { "aria-label": "Medya" }, panelHead("Medya", channelName(ch())), g.body), destroy: g.destroy });
  }

  // ── Sabitlenenler ve konular ──
  function pinsPop(anchor, tab) {
    const body = h("div.pins-body"); let turn = 0, oldest;
    const card = (m, ...extra) => h("div.pin-card", null, messageEl(m, { preview: true }), h("footer", null, extra));
    const go = m => button("Mesaja git", () => { pop.close(); goMessage(id, m.id, m.thread_id); }, { kind: "small ghost" });
    async function pins() {
      const mine = ++turn; fill(body, spinner());
      try {
        const r = await api.get(`/channels/${id}/pins`); if (mine !== turn) return;
        const may = isDm || can(c0.server_id, PERM.MANAGE_MESSAGES);
        fill(body, r.length ? r.map(m => card(m, go(m), may && button("Kaldır", e => { togglePin(m); e.currentTarget.closest(".pin-card").remove(); if (!body.children.length) pins(); }, { kind: "small ghost" }))) : empty(null, "Sabitlenmiş mesaj yok", "Önemli mesajları menüsünden sabitle, burada dursun."));
      } catch (e) { if (mine === turn) fill(body, empty(null, "Sabitlenenler açılamadı", e.message, button("Tekrar dene", pins, { kind: "small" }))); }
    }
    // Sunucuda konu listesi ucu yok; geçmiş sayfalar halinde taranır
    async function threads(older) {
      const mine = ++turn; if (older) body.lastChild.remove(); else { fill(body); oldest = undefined; } body.append(spinner());
      try {
        let more = true, found = [];
        for (let i = 0; i < 4 && more && found.length < 10; i++) { const r = await api.get(`/channels/${id}/messages`, { limit: 100, before: oldest }); if (mine !== turn) return; oldest = r.messages[0]?.id; more = r.more_before; found.push(...r.messages.filter(m => m.thread).reverse()); }
        body.lastChild.remove();
        add(body, found.map(m => card(m, h("small.grow", null, `${m.thread.count} yanıt`), button("Konuyu aç", () => { pop.close(); openThread(m.id); }, { kind: "small ghost" }))));
        if (!body.children.length) fill(body, empty(null, more ? "Son mesajlarda konu yok" : "Henüz konu yok", more ? "Daha eski mesajlara da bakabilirsin." : "Bir mesajın menüsünden konu açarak sohbeti ayırabilirsin."));
        if (more) body.append(button("Daha eskilere bak", () => threads(true), { kind: "small ghost wide" }));
      } catch (e) { if (mine === turn) fill(body, empty(null, "Konular açılamadı", e.message, button("Tekrar dene", () => threads(), { kind: "small" }))); }
    }
    const show = t => { if (t === "media") { pop.close(); openGallery(); } else t === "pins" ? pins() : threads(); };
    const pop = popover(anchor, h("div.pins", null, segmented([["pins", "Sabitlenenler", "pin"], ["threads", "Konular", "messages-square"], ["media", "Medya", "images"]], tab, show, "Liste"), body), { onclose: () => { turn++; } });
    show(tab);
  }

  async function addPeople() {
    const c = ch(); if (c.kind === "group") return newDmModal(c);
    const peer = dmPeer(c), free = [...S.relations].filter(([uid, r]) => r.kind === "friend" && uid !== peer.id).map(([uid]) => user(uid));
    if (!free.length) return toast("Grup kurmak için başka bir arkadaşın olmalı.");
    const ids = await choose({ title: "Grup oluştur", subtitle: `${channelName(c)} ile birlikte kimler olsun?`, items: free.map(u => ({ id: u.id, name: u.name, hint: u.username, node: avatar(u, 32, { status: true }) })), label: "Grubu kur", max: 8, none: "Bu adla bir arkadaşın yok." });
    if (ids) startDM([peer.id, ...ids]);
  }

  // ── Sürükle bırak, klavye ──
  // Genişlik sınıfı: kapsayıcı sorgusunun işi, mesajların stilini her düzende yeniden hesaplatmadan
  const size = new ResizeObserver(() => { const w = root.clientWidth, v = !w ? "" : w <= 760 ? "dar" : w >= 900 ? "genis" : "orta"; if (v && root.dataset.w !== v) root.dataset.w = v; }); size.observe(root);
  const dropEl = h("div.drop-zone", { hidden: true }, icon("upload", 30), h("b", null, "Bırak, sohbete ekleyelim")); let depth = 0;
  const hasFiles = e => [...e.dataTransfer?.types || []].includes("Files"), target = e => panel?.kind === "thread" && panel.el.contains(e.target) ? panel.box : box;
  root.addEventListener("dragenter", e => { if (hasFiles(e)) { depth++; dropEl.hidden = false; } });
  root.addEventListener("dragleave", e => { if (hasFiles(e) && --depth <= 0) { depth = 0; dropEl.hidden = true; } });
  root.addEventListener("dragover", e => { if (hasFiles(e)) { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; } });
  root.addEventListener("drop", e => { if (!hasFiles(e)) return; e.preventDefault(); depth = 0; dropEl.hidden = true; target(e).addFiles([...e.dataTransfer.files]); });
  const onkey = e => {
    if (e.defaultPrevented || document.querySelector("dialog[open], .popover")) return;
    const typing = e.target.closest?.("input, textarea, select, [contenteditable]");
    if (e.key === "Escape" && !typing) { if (panel && panel.kind !== "members") { closePanel(true); restoreMembers(); } else { list.clearDivider(); markRead(id).catch(oops); } }
    else if (e.key.toLowerCase() === "f" && (e.ctrlKey || e.metaKey) && !e.shiftKey) { e.preventDefault(); openSearch(); }
    else if (!typing && e.key.length === 1 && e.key !== " " && !e.ctrlKey && !e.metaKey && !e.altKey && !e.target.closest?.("button, a, .msg, [role=slider]") && !(pref("voiceKeys") && /^Key[MV]$/.test(e.code)) && box.wantsText()) box.focus(); // yazmaya başlayınca kutu odaklanır
  };
  document.addEventListener("keydown", onkey);

  const inThread = t => t && panel?.kind === "thread";
  const offs = [
    on("chat:reply", ({ m, thread }) => m.channel_id === id && (inThread(thread) ? panel.box : box).setReply(m)),
    on("chat:quote", ({ m, thread, text }) => m.channel_id === id && (inThread(thread) ? panel.box : box).quote(m, text)),
    on("chat:thread", ({ m, at }) => m.channel_id === id && openThread(m.id, at)),
    on("chat:unread", ({ m }) => m.channel_id === id && list.unreadFrom(m)),
    on("chat:jump", ({ id: mid, el }) => { if (!root.contains(el)) return goMessage(el.m.channel_id, mid, null); if (panel?.kind === "thread" && panel.el.contains(el) && panel.list.has(mid)) panel.list.jump(mid); else if (panel?.threadId !== mid) list.jump(mid); }),
    on("chat:focus", ({ thread }) => (inThread(thread) ? panel.box : box).focus()),
    on("ready", () => { paintHead(); paintStage(); if (c0.server_id) loadMembers(c0.server_id).catch(() => {}); list.resync(); if (panel?.list) panel.list.resync(); }),
    on("channel_update server_refresh server_update channels_order", () => paintHead()),
    on("user_update relation", d => { if (c0.kind === "dm" && (d.id || d.user?.id) === dmPeer(ch() || c0)?.id) paintHead(); }),
    on("focus-mode", () => paintHead()),
    on("streak", () => { if (c0.kind === "dm") paintHead(); }),
    on("voice", d => { if (d.channel_id === id) { paintStage(); if (isDm) paintHead(); } }), on("voice:me", () => { paintStage(); if (isDm) paintHead(); }),
  ];
  col.append(...[list.el, dock.el, box.el].filter(Boolean)); root.append(dropEl);
  paintHead(); paintStage(); restoreMembers();
  if (c0.server_id) loadMembers(c0.server_id).catch(() => {}); // sunucu adları ve rol renkleri

  let top = 0, focused = null;
  return {
    id, root,
    park() { top = list.scroller.scrollTop; focused = root.contains(document.activeElement) ? document.activeElement : null; },
    /** Aynı kanala yeni adresle dönüş (mesaja atlama ya da yeniden bağlanma): DOM korunur. */
    resume() { list.scroller.scrollTop = top; list.keep(); focused?.focus({ preventScroll: true }); },
    open(messageId) {
      list.release();
      const thread = wantThread; wantThread = null;
      if (messageId && !thread && panel && getComputedStyle(panel.el).position === "absolute") closePanel(); // dar ekranda panel mesajın üstünü örter
      if (messageId) list.jump(thread || messageId); else if (!list.scroller.querySelector(".msg")) list.load();
      if (thread) openThread(thread, messageId !== thread ? messageId : undefined);
      else if (matchMedia("(hover: hover)").matches && !document.querySelector("dialog[open]")) box.focus();
    },
    box, list, showChat() { stage?.shrink(); },
    destroy() { stopAudio(); offs.forEach(f => f()); document.removeEventListener("keydown", onkey); size.disconnect(); panel?.destroy(); list.destroy(); box.destroy(); dock && dock.destroy(); stage?.destroy(); },
  };
}

function paintTerms(root, text) {
  if (!window.CSS?.highlights || !window.Highlight) return;
  const words = text.toLocaleLowerCase("tr").split(/\s+/).filter(Boolean), ranges = [], walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (words.length && walk.nextNode()) { const n = walk.currentNode; if (!n.parentElement.closest(".msg-text")) continue; const t = n.data.toLocaleLowerCase("tr"); for (const w of words) for (let i = t.indexOf(w); i >= 0 && i + w.length <= n.length; i = t.indexOf(w, i + w.length)) { const r = new Range(); r.setStart(n, i); r.setEnd(n, i + w.length); ranges.push(r); } }
  CSS.highlights.set("arama", new Highlight(...ranges));
}

/** Mesaja gider; konu içindeyse konuyu yanda açar. */
export function goMessage(channelId, messageId, threadId = null) { wantThread = threadId; goChannel(channelId, messageId); }
const visited = new Set(); // Alt+B ile bu oturumda gidilen bahsetmeler
export const jumpUnread = () => !!current?.root.isConnected && current.list.toUnread();
export function jumpMark() {
  const c = S.route.name === "channel" && S.route.channelId, mark = c && markOf(c);
  if (!mark) return toast("Bu sohbette kaldığın yer işareti yok. Mesajın menüsünden \"Buraya kadar okudum\" seçebilirsin.", { ms: 5000 });
  current.list.jump(mark);
}
/** En eski okunmamış bahsetme: önce açık sohbet (açılınca okundu sayıldığı için ekrandaki ayırıcıdan), sonra ötekiler. */
export async function jumpMention() {
  const here = current?.root.isConnected && current.list.pings().find(m => !visited.has(m.id));
  if (here) { visited.add(here.id); return current.list.jump(here.id); }
  const { message: m } = await api.get("/me/next-mention", { skip: [...visited].slice(-100).join(",") });
  if (!m) return toast(visited.size ? "Başka bahsetme yok." : "Okunmamış bahsetme yok.", { kind: "ok", ms: 2000 });
  visited.add(m.id); goMessage(m.channel_id, m.id, m.thread_id);
}
export const insertMention = id => current?.box.mention(id);

registerView("channel", (el, route) => {
  if (current?.id !== route.channelId) { current?.destroy(); current = chatView(route.channelId); el.append(current.root); current.open(route.messageId); }
  else { el.append(current.root); current.resume(); if (!reconnecting) { current.showChat(); current.open(route.messageId); } }
  reconnecting = false;
  const view = current;
  // Kabuk her adres değişiminde temizler; aynı kanala dönülüyorsa görünüm hemen geri takılır
  return () => { view.park(); queueMicrotask(() => { if (!view.root.isConnected && current === view) { view.destroy(); current = null; } }); };
});
