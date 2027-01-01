// Sokak: isteğe bağlı ikinci arayüz. Sunucu bina, kanal penceredir. Satırlar shell.js'ten olduğu gibi gelir, burada yalnızca başka dizilir.
import { S, channel, channelName, dmPeer, emit, focusHour, isMuted, isUnread, pref, user } from "./store.js";
import { avatar, fill, h, icon, iconButton, oops, serverIcon, statusName } from "./ui.js";
import { activeServer, dmLink, dmUnread, dragsServer, favRow, frame, homeHead, homeItems, item, meParts, mentionsOf, openServer, paint, ref, serverHead, serverItems, serverMenu } from "./shell.js";
import { keyed, userSig } from "./keyed.js";
import { animate, flip, lite, spot, still } from "./motion.js";
import { go, goChannel } from "./router.js";
import { V, voiceStage } from "./views/voice.js";
import { watching } from "./voice/watch.js";
import { board as drawing } from "./voice/board.js";
import { openProfile, userMenu } from "./views/profile.js";
import { pinged } from "./views/message.js";
import { createServerFlow } from "./lazy.js";
import { focusMode, setFocusMode } from "./look.js";
import { ambSlot } from "./together.js";

const html = document.documentElement, FACES = 24, WAITS = 6, CHATS = 40, VISIT = 6000;
const scale = () => pref("zoom") / 100;
const count = (n, what) => n > 0 && `${n} ${what}`;
/** Penceredeki konuk: yazan ya da benden bahseden kişi. kanal → kimlik */
const typers = new Map(), callers = new Map();
const guestOf = c => c.server_id && c.id !== S.route.channelId && !isMuted(c.id) ? typers.get(c.id)?.id || callers.get(c.id) || 0 : 0;

/** Rengin söylediğini sözle de söyler. */
function labelOf(c) {
  const inside = S.voice.get(c.id) || [], peer = c.kind === "dm" && user(dmPeer(c).id), typer = typers.get(c.id)?.id, caller = callers.get(c.id);
  return [channelName(c), peer && statusName(peer.status), c.kind === "voice" && "ses odası", isMuted(c.id) ? "sessizde" : isUnread(c) && "okunmamış", count(c.mentions, "bahsetme"), caller && `çağıran ${user(caller).name}`, typer && `${user(typer).name} yazıyor`,
    inside.length > 0 && `içeride ${inside.map(s => user(s.user.id).name + (s.screen ? " (yayında)" : "")).join(", ")}`].filter(Boolean).join(", ");
}
const stateOf = v => [user(v.user.id).name, v.screen && "yayında", v.video && "kamerası açık", v.deaf ? "sesi kapalı" : v.muted && "mikrofonu kapalı"].filter(Boolean).join(", ");
/** shell.js satırlarını pencereye çevirir: ses odasındakiler pencerenin içine girer, konuk yüzler ve ekran okuyucu adı eklenir. */
export function windows(items, { max = 5, me = false } = {}) {
  const out = [];
  for (const i of items.flat().filter(Boolean)) {
    const key = String(i.key), before = out.at(-1);
    if (/^v\d/.test(key) && before) {
      const make = before.make; before.sig += i.sig;
      before.make = () => {
        const row = make(), box = i.make(), states = S.voice.get(+key.slice(1)) || [], people = [...box.querySelectorAll(".voice-person")].sort((a, b) => !!b.querySelector(".live-tag") - !!a.querySelector(".live-tag"));
        people.forEach((p, n) => { p.hidden = n >= max; const v = states.find(v => v.user.id === +p.dataset.id); if (v) { p.dataset.tip = stateOf(v); p.setAttribute("aria-label", p.dataset.tip); } /* müzik botunun adı kendindedir */ p.classList.toggle("speaking", V.speaking.has(+p.dataset.id)); box.append(p); });
        if (people.length > max) box.append(h("span.more", { "aria-hidden": "true" }, `+${people.length - max}`));
        box.onclick = box.oncontextmenu = e => e.stopPropagation(); // yüze basmak odaya girmek değildir
        row.querySelector(".name").after(box); return row;
      };
      continue;
    }
    const c = channel(+key.replace(/^k/, "")), guest = c && guestOf(c), { make } = i;
    out.push(c ? { ...i, sig: i.sig + guest + me + !!typers.get(c.id), make() {
      const row = make(), at = row.matches(".side-link") ? row : row.querySelector(".side-link");
      at.setAttribute("aria-label", labelOf(c)); if (c.id === S.route.channelId) { at.setAttribute("aria-current", "page"); if (me && !(S.voice.get(c.id) || []).some(v => v.user.id === S.me.id)) at.append(h("span.ben", { "aria-hidden": "true" }, avatar(user(S.me.id), 20))); }
      if (guest) at.append(h("span.guest", { class: typers.has(c.id) ? "writes" : "", "aria-hidden": "true" }, avatar(user(guest), 20)));
      return row;
    } } : me ? { ...i, make() { const row = make(); if (row.matches(".active")) row.append(h("span.ben", { "aria-hidden": "true" }, avatar(user(S.me.id), 20))); return row; } } : i);
  }
  return out;
}

const spots = box => [...box.querySelectorAll("button:not(:disabled), [tabindex]")].filter(e => e.offsetParent && !e.closest("[hidden]"));
/** Bir Tab durağı; oklar yerine göre gezer, Home ve End uçlara gider. → durakları tazeleyen işlev */
export function rove(box) {
  let stop = null;
  const refresh = () => {
    const all = [...box.querySelectorAll("button, [tabindex]")]; if (!all.includes(stop)) stop = all.find(e => e.getAttribute("aria-current")) || all[0];
    for (const e of all) { const v = e === stop ? 0 : -1; if (e.tabIndex !== v) e.tabIndex = v; }
  };
  const move = to => { if (!to) return; stop = to; refresh(); to.focus(); to.scrollIntoView({ block: "nearest", inline: "nearest" }); };
  box.addEventListener("focusin", e => { const t = e.target.closest("button, [tabindex]"); if (t && t !== stop && box.contains(t)) { stop = t; refresh(); } });
  box.addEventListener("keydown", e => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
    if (e.key === "Home" || e.key === "End") { e.preventDefault(); return move(spots(box).at(e.key === "Home" ? 0 : -1)); }
    const dir = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] }[e.key]; if (!dir) return;
    e.preventDefault(); const a = e.target.getBoundingClientRect(); let best = null, least = Infinity;
    for (const t of spots(box)) { if (t === e.target) continue; const b = t.getBoundingClientRect(), dx = b.left - a.left + (dir[0] ? 0 : (b.width - a.width) / 2), dy = b.top + b.height / 2 - a.top - a.height / 2, ahead = dx * dir[0] + dy * dir[1], off = Math.abs(dir[0] ? dy : dx); if (ahead > 3 && ahead + off * 3 < least) { least = ahead + off * 3; best = t; } }
    move(best);
  });
  return refresh;
}
/** Kapalı binanın küçük pencereleri tek öğedir: elli sunucuda yüzlerce düğüm olmasın. */
function panes(s) {
  const mute = isMuted(s.id) || s.demo, of = c => !mute && isUnread(c) && !isMuted(c.id) ? 2 : S.voice.has(c.id) ? 1 : 0;
  const list = s.channels.map(of); return (list.length > 8 ? list.sort((a, b) => b - a).slice(0, 8) : list).join("");
}
const PANE = ["var(--line-strong)", "var(--ok)", "var(--isik)"];
const paneArt = code => [...code].map((v, i) => `linear-gradient(${PANE[v]} 0 0) ${i % 4 * 8}px ${(i >> 2) * 8}px / 6px 6px no-repeat`).join(", ");
export const homeSign = () => { const head = homeHead(); head.querySelector("h1").textContent = "Evin"; return h("div", null, head); };
/** Ev satırları; yüzlerce sohbeti olanda en yeni CHATS tanesi, gerisi tek düğmede. */
export function homeRows(more) {
  const all = homeItems().flat().filter(Boolean), end = all.findIndex(i => i.key === "dms") + 1 + CHATS, rest = all.length - end; if (rest < 2) return all;
  const shown = all.slice(0, end), here = all.slice(end).find(i => i.key === S.route.channelId); if (here) shown.push(here);
  return [...shown, item("rest", [rest], () => h("button.side-link", { type: "button", onclick: more }, icon("ellipsis", 18), h("span.name", null, `${rest} sohbet daha`)))];
}
export const roof = id => Math.floor(id / 7) % 5;
export const hueOf = id => (id >> 0) % 360;
const requests = () => [...S.relations.values()].filter(r => r.kind === "in").length;

export function street({ root, main, listen }) {
  html.dataset.arayuz = "sokak";
  // ── Öğeler ──
  const row = h("div.row-of"), ben = h("span.ben", { hidden: true, "aria-hidden": "true" }), roll = h("div.roll-x", null, row, ben), edge = dir => h("button.edge", { type: "button", class: dir < 0 ? "left" : "right", hidden: true, tabIndex: -1, onclick: () => jump(dir) });
  const left = edge(-1), right = edge(1), band = h("nav.band", { "aria-label": "Sokak" }, roll, left, right);
  const me = meParts(), folk = h("div.folk"), crew = h("div.crew"), goOut = h("button.go-out", { type: "button", "data-tip": "Alt+G", onclick: () => toggle() }, icon("building-2", 18), h("span", null, "Sokağa çık")), calm = iconButton("minimize", "Odak modundan çık", () => setFocusMode(false), { hidden: true });
  const walk = h("section.pavement", { "aria-label": "Kaldırım" }, me.el, h("div.in-voice", null, crew, ambSlot, me.dock), folk, h("div.pave-end", null, calm, me.chip, iconButton("search", "Ara (Ctrl+K)", () => document.dispatchEvent(new CustomEvent("scord:switcher"))), goOut));
  fill(root, band, main, walk);
  const syncRow = keyed(row), syncFolk = keyed(folk), syncCrew = keyed(crew), stops = rove(row);
  let syncHead, syncGrid, grid, openId, at, dead = false, view = null, loading = false, fresh = true, lit = null, order = [];

  // ── Bant ──
  const opened = () => { const head = h("div.sign"); grid = h("div.panes"); syncHead = keyed(head); syncGrid = keyed(grid, { move: true }); lit = null; return [head, grid]; };
  function house(open) {
    const n = requests() + S.unseen, quiet = !!focusHour(), label = ["Evin", count(n, "bildirim"), count([...S.dms.values()].filter(dmUnread).length, "okunmamış özel mesaj"), quiet && "odak saati açık"].filter(Boolean).join(", ");
    return open ? item("ev", ["open", quiet], () => h("div.house.home.open", { class: quiet ? "quiet" : "", role: "group", "aria-label": "Evin" }, opened()))
      : item("ev", [n, label], () => h("div.house.home", { class: quiet ? "quiet" : "" }, h("button.gate", { type: "button", "aria-label": label, "data-tip": "Evin", onclick: () => go("") }, h("i.face")), n > 0 && h("span.badge", { "aria-hidden": "true" }, n > 99 ? "99+" : n)));
  }
  function building(s, open) {
    const shape = { dataset: { roof: roof(s.id) }, style: { "--hue": hueOf(s.id) } };
    if (open) return item(s.id, "open", () => h("div.house.open", { ...shape, role: "group", "aria-label": s.name }, opened()));
    const code = panes(s), n = mentionsOf(s), news = [...code].filter(v => v === "2").length && s.channels.filter(c => isUnread(c) && !isMuted(c.id)).length, inside = s.channels.reduce((k, c) => k + (S.voice.get(c.id)?.length || 0), 0);
    return item(s.id, [ref(s), s.name, s.icon, code, n, news, inside], () => dragsServer(h("div.house", { ...shape, "data-lit": news || null },
      h("button.gate", { type: "button", draggable: true, "aria-label": [s.name, s.demo && "canlı demo", count(news, "okunmamış kanal"), count(n, "bahsetme"), inside && `seste ${inside} kişi`].filter(Boolean).join(", "), "data-tip": s.demo ? `${s.name}, canlı demo` : s.name, onclick: () => openServer(s.id), oncontextmenu: e => serverMenu(e, s) }, serverIcon(s, 30), h("i.tiny", { style: { background: paneArt(code) } })),
      n > 0 && h("span.badge", { "aria-hidden": "true" }, n > 99 ? "99+" : n)), s));
  }
  const plot = () => [item("arsa", 0, () => h("div.plot", null, h("button", { type: "button", "aria-label": "Sunucu ekle", "data-tip": "Sunucu ekle", onclick: () => createServerFlow() }, icon("plus", 18)), h("button", { type: "button", "aria-label": "Keşfet", "data-tip": "Keşfet", onclick: () => go("kesfet") }, icon("compass", 18))))];
  const active = () => grid?.querySelector(".side-link.active");

  function draw() {
    if (dead) return;
    const s = S.servers.get(activeServer()), id = s?.id || "ev", moved = id !== openId, here = location.hash, left0 = here !== at && spot(active()), from = here !== at && spot(ben), was = openId; at = here; openId = id;
    const change = () => {
      paint(syncRow, [house(!s), [...S.servers.values()].map(x => building(x, x === s)), plot()]);
      paint(syncHead, [s ? item("head", [ref(s), s.name, s.perms], () => h("div", null, serverHead(s).at(-1))) : item("head", 0, homeSign)]);
      if (s) dragsServer(grid.parentElement, s), grid.previousElementSibling.draggable = true;
      const rows = paint(syncGrid, windows(s ? serverItems(s) : homeRows(open))); shine(rows);
      if (from !== false) reveal();
    };
    moved && was ? flip(() => row.children, change) : change();
    root.classList.toggle("staged", !!V.channelId && (S.route.channelId === V.channelId || !!deck)); // sahne ekrandayken denetimleri iki kez durmasın
    me.draw(); drawFolk(); stops();
    stand(from); edges(); // ölçümler bütün yazmalardan sonra: tek yerleşim
    if (fresh) { fresh = false; if (left0 || from) arrive(from); }
    view?.draw();
  }
  /** Yeni yanan pencere yumuşak yanar; adımı ilk kez geçen pencere bir kez sallanır, çağıranın yüzü yukarıdan iner. */
  function shine(rows) {
    const now = new Map([...rows].filter(([, e]) => e.matches(".unread") || e.querySelector(":scope > .unread")).map(([k, e]) => [k, e.matches(".pinged")]));
    if (lit) for (const [k, ping] of now) {
      const e = rows.get(k); if (!lit.has(k)) animate(e.querySelector(".icon"), [{ opacity: .15 }, { opacity: 1 }], { duration: 160 });
      if (ping && !lit.get(k)) { animate(e, [{ transform: "none" }, { transform: "translateX(-3px)" }, { transform: "translateX(3px)" }, { transform: "none" }], { duration: 240, easing: "ease-out" }); const g = e.querySelector(".guest"); if (g) animate(g, [{ transform: "translateY(-12px)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 240 }); }
    }
    lit = now;
  }
  /** İçinde olduğum pencere görünür kalsın; binanın başı da sığıyorsa görünsün. */
  function reveal() {
    const w = active(), b = grid.parentElement, wide = roll.clientWidth; if (!w) { roll.scrollLeft = b.offsetLeft - 60; return; }
    const a = b.offsetLeft + w.offsetLeft, z = a + w.offsetWidth, now = roll.scrollLeft;
    if (a < now + 40 || z > now + wide - 60 || b.offsetLeft < now) roll.scrollLeft = Math.max(0, Math.min(b.offsetLeft - 60, a - 60), z + 60 - wide);
  }
  /** Küçük kendim: bulunduğum pencerenin üstünde durur, yeni pencereye alçak bir yay çizerek yürür. */
  function stand(from) {
    const w = active(), sig = userSig(user(S.me.id)); ben.hidden = !w; if (!w) return;
    if (ben.dataset.sig !== sig) { ben.dataset.sig = sig; fill(ben, avatar(user(S.me.id), 20)); }
    const z = ben.currentCSSZoom || 1, r = w.getBoundingClientRect(), b = roll.getBoundingClientRect(), x = Math.round((r.right - b.left) / z + roll.scrollLeft - 24), y = Math.round((r.top - b.top) / z - 6);
    if (ben.dataset.at !== `${x},${y}`) { ben.dataset.at = `${x},${y}`; ben.style.left = `${x}px`; ben.style.top = `${y}px`; }
    ben.style.opacity = w.querySelector(`.voice-person[data-id="${S.me.id}"]`) ? 0 : ""; // yürüyüp odaya girer: içeride yüzüm zaten var
    if (!from) return;
    const now = ben.getBoundingClientRect(), dx = (from.x - now.left) / z, dy = (from.y - now.top) / z; if (Math.abs(dx) < 2 && Math.abs(dy) < 2) return;
    animate(ben, lite() ? [{ opacity: 1, transform: `translate(${dx}px, ${dy}px)` }, { opacity: 1, transform: "none" }] : [{ opacity: 1, transform: `translate(${dx}px, ${dy}px)` }, { transform: `translate(${dx / 2}px, ${Math.min(dy, 0) - 12}px)` }, { opacity: 1, transform: "none" }], { duration: 260 });
  }
  /** Oda, yeni pencerenin olduğu yandan gelir. */
  function arrive(from) {
    const list = main.querySelector(".chat-list") || main.querySelector(".view"), now = ben.getBoundingClientRect(); if (!list) return;
    animate(list, [{ opacity: .2, transform: `translateX(${from && now.width && now.left < from.x ? -24 : 24}px)` }, { opacity: 1, transform: "none" }], { duration: 200 });
  }

  // Görünmeyen ışıklar: kenardaki düğme kaç pencere olduğunu söyler ve en yakınına kaydırır
  const hidden = { "-1": [], 1: [] };
  function edges() {
    const r = roll.getBoundingClientRect(); hidden[-1] = []; hidden[1] = [];
    for (const e of row.querySelectorAll(".panes .side-link.unread, .house[data-lit]")) { const b = e.getBoundingClientRect(); if (b.right < r.left + 12) hidden[-1].push(e); else if (b.left > r.right - 12) hidden[1].push(e); }
    for (const [b, dir, more] of [[left, -1, roll.scrollLeft > 4], [right, 1, roll.scrollLeft + roll.clientWidth < roll.scrollWidth - 4]]) {
      const n = hidden[dir].reduce((k, e) => k + (+e.dataset.lit || 1), 0), sig = `${n}`; b.hidden = !more;
      if (b.dataset.sig !== sig) { b.dataset.sig = sig; b.classList.toggle("lit", n > 0); b.setAttribute("aria-label", n ? `Görünmeyen ${n} ışık, oraya kaydır` : "Kaydır"); fill(b, dir < 0 && icon("chevron-left", 16), n > 0 && h("b", null, n > 99 ? "99+" : n), dir > 0 && icon("chevron-right", 16)); }
    }
  }
  function jump(dir) {
    const list = hidden[dir], e = dir < 0 ? list.at(-1) : list[0], r = roll.getBoundingClientRect(), b = e?.getBoundingClientRect(), z = roll.currentCSSZoom || 1;
    roll.scrollBy({ left: e ? (b.left + b.width / 2 - r.left - r.width / 2) / z : dir * roll.clientWidth * .7, behavior: still() ? "instant" : "smooth" });
  }
  let moving = false;
  roll.addEventListener("scroll", () => { if (moving) return; moving = true; requestAnimationFrame(() => { moving = false; if (!dead) edges(); }); }, { passive: true });
  /** Dikey tekerlek yana kaydırır. */
  const sideways = el => el.addEventListener("wheel", e => { if (e.deltaX || e.ctrlKey || el.scrollWidth <= el.clientWidth) return; e.preventDefault(); el.scrollLeft += e.deltaMode ? e.deltaY * 30 : e.deltaY; }, { passive: false });
  sideways(roll); sideways(folk);

  // ── Kaldırım ── soldan sağa: ben, sesteki oda, beni bekleyenler, yakınlarım
  const nameOf = e => e.querySelector(".name"), tip = b => { const n = nameOf(b), small = n.querySelector("small"); return [small ? n.firstChild.textContent : n.textContent, small?.textContent.trim()].filter(Boolean).join(", "); };
  /** shell.js satırını kaldırımdaki yüze çevirir. wait: okunmamış özel sohbet, adı ve yanıt düğmesi görünür. */
  const face = (i, c, wait) => ({ ...i, sig: `${i.sig}${!!wait}`, make() {
    const el = i.make(), b = el.matches(".side-link") ? el : el.querySelector(".side-link"); b.dataset.tip = tip(b); b.setAttribute("aria-label", c ? labelOf(c) : b.dataset.tip); el.classList.add(wait ? "waiting" : "near");
    if (wait) el.append(iconButton("reply", `${channelName(c)}: buradan yanıtla`, e => reply(c.id, e.currentTarget), { class: "small", "data-tip": "Buradan yanıtla (R)", "data-reply": c.id }));
    return el;
  } });
  const reply = (id, anchor) => import("./views/door.js").then(m => m.door(anchor.closest(".dm-row"), id)).catch(oops);
  function drawFolk() {
    const out = [], had = new Set(), put = i => { if (i && !had.has(i.key) && had.size < FACES) { had.add(i.key); out.push(i); } };
    const dmOf = new Map([...S.dms.values()].filter(c => c.kind === "dm").map(c => [dmPeer(c).id, c]));
    const waiting = [...S.dms.values()].filter(c => dmUnread(c) && c.id !== S.route.channelId).sort((a, b) => b.last_message_id - a.last_message_id);
    for (const c of waiting.slice(0, WAITS)) put(face(dmLink(c), c, true));
    if (waiting.length > WAITS) put(item("waits", [waiting.length], () => h("button.more", { type: "button", "aria-label": `${waiting.length - WAITS} okunmamış özel mesaj daha`, "data-tip": "Hepsi evinde", onclick: () => go("") }, `+${waiting.length - WAITS}`)));
    for (const key of pref("favs")) { const i = favRow(key); put(i && face(i, channel(+String(i.key).replace(/^k/, "")))); }
    if (had.size < FACES) for (const id of [...S.relations].filter(([id, r]) => r.kind === "friend" && user(id).status !== "offline").map(([id]) => id).sort((a, b) => (dmOf.get(b)?.last_message_id || 0) - (dmOf.get(a)?.last_message_id || 0)).slice(0, FACES)) { const i = favRow(`u${id}`); put(i && face(i, dmOf.get(id))); }
    if (walk.matches(":hover, :focus-within")) { const was = k => { const n = order.indexOf(k); return n < 0 ? 1e3 : n; }; out.sort((a, b) => was(a.key) - was(b.key)); } // el altındaki yüz kaçmasın
    order = out.map(i => i.key);
    paint(syncFolk, out);
    const states = S.voice.get(V.channelId) || [], shown = innerWidth > 860 ? 5 : 2; crew.hidden = !states.length || !V.channelId;
    paint(syncCrew, V.channelId ? [...states.slice(0, shown).map(v => { const { user: { id }, screen, muted, deaf, video } = v; return item(id, [userSig(user(id)), screen, muted, deaf, video], () => h("button.voice-person", { type: "button", "data-id": id, class: V.speaking.has(id) ? "speaking" : "", "data-tip": stateOf(v), "aria-label": stateOf(v), onclick: e => openProfile(id, e.currentTarget), oncontextmenu: e => userMenu(e, id, channel(V.channelId)?.server_id) }, avatar(user(id), 28), screen ? h("i.on-air") : (muted || deaf) && icon(deaf ? "headphone-off" : "mic-off", 14))); }), states.length > shown && item("more", [states.length], () => h("button.more", { type: "button", "aria-label": `Odadaki ${states.length} kişi`, onclick: () => goChannel(V.channelId) }, `+${states.length - shown}`))] : []);
    calm.hidden = !focusMode();
  }
  walk.addEventListener("pointerleave", () => soon());
  walk.addEventListener("keydown", e => { const b = e.key.toLowerCase() === "r" && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && e.target.closest(".waiting")?.querySelector("[data-reply]"); if (b) { e.preventDefault(); b.click(); } });

  // ── Balkon ── sesteyken başka yere bakınca görüntü odanın solunda kalır
  let deck = null;
  const showing = () => V.channelId && innerWidth / scale() >= 1100 && !focusMode() && S.route.channelId !== V.channelId && channel(V.channelId)
    && (V.video || V.screen || (S.voice.get(V.channelId) || []).some(s => s.video || s.screen) || watching(V.channelId) || drawing.open);
  function dropDeck() { if (!deck) return; deck.stage.destroy(); deck.box.remove(); deck = null; root.classList.remove("with-deck"); soon(); document.body.classList.remove("balkonlu"); }
  function paintDeck() {
    if (dead) return; const want = showing(); if (!want || deck?.id !== V.channelId) dropDeck(); if (!want || deck) return;
    const stage = voiceStage(channel(V.channelId)); deck = { id: V.channelId, stage, box: h("aside.deck", { "aria-label": "Balkon" }, h("button.deck-room", { type: "button", onclick: () => goChannel(V.channelId) }, icon("volume-2", 15), h("b.ellipsis", null, channelName(channel(V.channelId))), h("span", null, "Odaya dön")), stage.el) };
    root.classList.add("with-deck", "staged"); document.body.classList.add("balkonlu"); main.before(deck.box);
    animate(deck.box, [{ transform: "translateX(-24px)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 220 });
  }
  const deckSoon = () => queueMicrotask(() => { if (deck?.stage.el.classList.contains("expanded")) { const id = V.channelId; dropDeck(); return goChannel(id); } paintDeck(); }); // büyütmek "odaya git" demektir

  // ── Bütün sokak ──
  async function open() {
    if (view || loading) return; loading = true;
    try {
      const m = await import("./street-view.js"); if (dead || view) return;
      const back = document.activeElement; view = m.streetView({ root, main, close }); view.back = back;
      history.pushState({ sokak: true }, "", location.href); goOut.lastChild.textContent = "Odaya dön"; goOut.setAttribute("aria-expanded", "true"); emit("street");
    } catch (e) { oops(e); } finally { loading = false; }
  }
  /** chosen: bir yer seçildi, yeni oda hemen gelecek. */
  function close(chosen) {
    if (!view) return; const v = view; view = null; v.destroy(chosen); goOut.lastChild.textContent = "Sokağa çık"; goOut.setAttribute("aria-expanded", "false"); emit("street"); emit("voice:stage"); // açık sohbet yeniden görülüyor: okundu sayılsın
    if (history.state?.sokak) history.back(); // başka yer seçildiyse kaydın yerini o almıştır (router.js go)
    if (!chosen && v.back?.isConnected) v.back.focus({ preventScroll: true });
  }
  const toggle = () => view ? close() : open(), pop = () => view && !history.state?.sokak && close();
  addEventListener("popstate", pop);

  // ── Olaylar ──
  const soon = frame(draw), fit = () => { const tall = innerHeight / scale(); html.dataset.sira = innerWidth <= 860 || tall < 640 ? 1 : tall < 900 ? 2 : 3; soon(); deckSoon(); };
  listen("ready server_add server_remove server_update server_refresh channel_create channel_update channel_delete channels_order message message_delete read mention prefs dms voice voice:me voice:music relation notification seen scheduled me_update user_update member_update members streak focus-mode typers", soon);
  listen("voice:level", ({ userId, speaking }) => root.querySelectorAll(`.voice-person[data-id="${userId}"]`).forEach(e => e.classList.toggle("speaking", speaking)));
  listen("voice voice:me voice:watch voice:board-open voice:stage focus-mode channel_delete server_remove", deckSoon);
  listen("prefs", k => k === "zoom" && fit());
  const leaves = id => { clearTimeout(typers.get(id)?.timer); if (typers.delete(id)) soon(); };
  listen("typing", d => { if (d.user.id === S.me.id || d.thread_id || !channel(d.channel_id)) return; const was = typers.get(d.channel_id); clearTimeout(was?.timer); typers.set(d.channel_id, { id: d.user.id, timer: setTimeout(leaves, VISIT, d.channel_id) }); if (was?.id !== d.user.id) soon(); });
  listen("message", ({ message: m }) => { if (typers.get(m.channel_id)?.id === m.author.id) leaves(m.channel_id); if (m.channel_id !== S.route.channelId && pinged(m)) callers.set(m.channel_id, m.author.id); });
  listen("read", d => { if (!d.mentions) callers.delete(d.channel_id); });
  addEventListener("resize", fit); fit();

  return {
    before(r) { close(true); if (r.channelId && r.channelId === V.channelId) dropDeck(); }, // aynı oda için iki sahne olmasın
    after(isFresh) { fresh = isFresh; soon(); queueMicrotask(paintDeck); }, // sohbet kendi sahnesini bir sonraki mikro görevde bırakır
    draw, open, toggle,
    destroy() {
      close(true); dead = true; dropDeck(); removeEventListener("resize", fit); removeEventListener("popstate", pop);
      typers.forEach(t => clearTimeout(t.timer)); typers.clear(); root.classList.remove("staged"); delete html.dataset.arayuz; delete html.dataset.sira;
    },
  };
}
