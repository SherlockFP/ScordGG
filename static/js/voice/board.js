// Çizim tahtası: çizgiler sunucuya uğramadan ses bağlantılarının veri kanalından gider. Ortak durum board-model.js içindedir.
import { PERM, S, can, canSend, emit, on, user } from "../store.js";
import { confirmBox, h, icon, iconButton, menu, popover, toast } from "../ui.js";
import { goChannel } from "../router.js";
import { V, boardSend } from "./engine.js";
import { Board, H, MAX_STROKE, W, authorOf, px, units, valid } from "./board-model.js";

const PAPER = "#181b34"; // bütün temalarda aynı: herkes aynı renkleri görsün
const COLORS = [["#f4f4fb", "Beyaz"], ["#8b8cf9", "İndigo"], ["#f472b6", "Pembe"], ["#fb7185", "Kırmızı"], ["#fbbf24", "Sarı"], ["#4ade80", "Yeşil"], ["#38bdf8", "Mavi"]];
const SIZES = [[4, "İnce"], [10, "Orta"], [24, "Kalın"]], BATCH = 48_000;
const uid = () => `${S.me.id}-${Math.random().toString(36).slice(2, 12) || "0"}`;

// ── Eşitleme ──
/** open: tahta bende açık mı · others: başkasında açık mı */
export const board = { open: false, digest: () => model.digest(), get others() { return [...mates.values()].some(m => m.open); } };
let model = new Board(), room = null, pullTimer = 0, invite = null;
const mates = new Map(); // kişi → {d: bilinen özeti, asked, open, live: süren çizgileri, cursor}; yalnızca tahtayı bilen uygulamalar burada olur
const say = (d, to, light) => boardSend(d, to, light);

function reset() { model = new Board(); mates.clear(); clearTimeout(pullTimer); board.open = false; emit("voice:board-open"); emit("board", { reset: true }); }
on("voice:me", () => { if (room !== V.channelId) { room = V.channelId; reset(); } });

/** Özeti bizimkinden farklı olanlardan sırayla tam durumu ister; hepsinden aynı anda aynı kopya gelmez. */
function pullSoon(ms = 200) {
  clearTimeout(pullTimer);
  pullTimer = setTimeout(() => {
    const mine = model.digest(), from = [...mates].find(([, m]) => m.d !== mine && m.asked !== m.d);
    if (from) { from[1].asked = from[1].d; say({ k: "want" }, from[0]); pullSoon(4000); }
  }, ms);
}
function sendAll(to) {
  say({ k: "s", c: model.cleared, g: [...model.gone] }, to);
  let list = [], size = 0;
  for (const i of model.sorted()) { list.push(i); size += i.p.length * 6 + 120; if (size > BATCH) { say({ k: "i", list }, to); list = []; size = 0; } }
  say({ k: "i", list, d: model.digest() }, to);
}
function hello(to) { say({ k: "hi", d: model.digest(), o: board.open }, to); }

on("voice:board", ({ from, data, gone }) => {
  if (gone) { if (mates.delete(from)) { emit("board", { live: true, cursor: from }); emit("voice:board-open"); } return; }
  if (data === null) return hello(from);
  let d; try { d = JSON.parse(data); } catch { return; }
  let m = mates.get(from);
  if (!m) mates.set(from, m = { d: "", asked: null, open: false, live: new Map(), cursor: null });
  const own = id => typeof id === "string" && authorOf(id) === from;
  if (d.k === "hi" || d.k === "o") {
    const was = board.others;
    m.open = !!d.o; if (d.k === "hi") { m.d = String(d.d); pullSoon(); }
    if (!was && m.open && !board.open && V.channelId) invite = toast(`${user(from).name} çizim tahtasını açtı.`, { action: { label: "Katıl", run: () => { if (board.open || !V.channelId) return; goChannel(V.channelId); toggleBoard(); } }, ms: 8000 });
    emit("voice:board-open"); emit("board", { people: true });
  } else if (d.k === "want") sendAll(from);
  else if (d.k === "s") {
    let changed = model.clear(d.c);
    if (Array.isArray(d.g)) for (const g of d.g) if (Array.isArray(g)) changed = model.remove(String(g[0]), g[1]) || changed;
    if (changed) emit("board", { all: true });
  } else if (d.k === "i" && Array.isArray(d.list)) {
    let how = null;
    for (const i of d.list) { m.live.delete(i?.id); const r = model.add(i); if (r) how = how === "mid" || r === "mid" ? "mid" : r; }
    if (d.d !== undefined) { m.d = String(d.d); m.asked = m.d === model.digest() ? null : m.d; pullSoon(50); }
    emit("board", how === "end" && d.list.length === 1 ? { item: d.list[0] } : { all: !!how, live: true });
  } else if (d.k === "a") {
    if (!own(d.id) || !Array.isArray(d.p)) return;
    let i = m.live.get(d.id);
    if (!i) { if (d.n || m.live.size > 3) return; m.live.set(d.id, i = { id: d.id, t: d.t, k: d.i, c: d.c, w: d.w, p: [] }); } // başını kaçırdığımız çizgi bitince bütün olarak gelir
    const next = { ...i, p: [...i.p, ...d.p] };
    if (!valid(next)) return void m.live.delete(d.id);
    m.live.set(d.id, next); emit("board", { live: true });
  } else if (d.k === "x") { m.live.delete(d.id); emit("board", { live: true }); }
  else if (d.k === "d") { if (own(d.id) && model.remove(d.id, d.t)) emit("board", { all: true }); }
  else if (d.k === "c") { if (model.clear(d.t)) { emit("board", { all: true }); toast(`${user(from).name} tahtayı temizledi.`); } }
  else if (d.k === "m") { m.cursor = Array.isArray(d.p) && d.p.length === 2 && d.p.every(Number.isFinite) ? d.p : null; emit("board", { cursor: from }); }
});

export function toggleBoard() {
  if (!V.channelId) return;
  board.open = !board.open; invite?.(); invite = null;
  say({ k: "o", o: board.open }); emit("voice:board-open");
}
function commit(item) {
  if (!model.add(item)) return false;
  say({ k: "i", list: [item] }); emit("board", { item });
  return true;
}
function undo() {
  const last = model.lastOf(S.me.id);
  if (!last) return toast("Geri alınacak çizimin yok.", { ms: 2000 });
  model.remove(last.id, last.t); say({ k: "d", id: last.id, t: last.t }); emit("board", { all: true });
}
async function clearAll() {
  if (!model.items.size) return toast("Tahta zaten boş.", { ms: 2000 });
  if (!await confirmBox({ title: "Tahta temizlensin mi?", body: "Herkesin çizdikleri silinir ve geri alınamaz.", label: "Temizle", danger: true })) return;
  const t = model.tick(); model.clear(t); say({ k: "c", t }); emit("board", { all: true });
}

// ── Çizim ──
const fontOf = w => 20 + w * 3; // yazı boyu kalınlık seçimine bağlıdır
/** g'nin ölçeği tahta birimine ayarlıdır. */
function paint(g, i) {
  g.globalCompositeOperation = i.k === "erase" ? "destination-out" : "source-over";
  const p = i.p, x = n => px(p[n * 2]), y = n => px(p[n * 2 + 1]), count = p.length / 2;
  if (i.k === "text") { g.fillStyle = i.c; g.font = `600 ${fontOf(i.w)}px Onest, system-ui, sans-serif`; g.textBaseline = "middle"; g.fillText(i.s, x(0), y(0)); return; }
  g.strokeStyle = i.c; g.lineWidth = i.w; g.lineCap = g.lineJoin = "round";
  g.beginPath(); g.moveTo(x(0), y(0));
  if (count < 3) g.lineTo(x(count - 1), y(count - 1));
  else { for (let n = 1; n < count - 1; n++) g.quadraticCurveTo(x(n), y(n), (x(n) + x(n + 1)) / 2, (y(n) + y(n + 1)) / 2); g.lineTo(x(count - 1), y(count - 1)); } // orta noktalardan geçen eğri: köşe kalmaz
  g.stroke();
}
async function picture() {
  await document.fonts.load("600 40px Onest", "ığşİ").catch(() => {});
  const zoom = 1.5, ink = new OffscreenCanvas(W * zoom, H * zoom), g = ink.getContext("2d");
  g.scale(zoom, zoom); model.sorted().forEach(i => paint(g, i));
  const c = h("canvas"); c.width = ink.width; c.height = ink.height;
  const out = c.getContext("2d"); out.fillStyle = PAPER; out.fillRect(0, 0, c.width, c.height); out.drawImage(ink, 0, 0); // silgi kağıdı değil yalnızca mürekkebi siler
  return new Promise((resolve, reject) => c.toBlob(b => b ? resolve(new File([b], `cizim-${new Date().toLocaleDateString("sv")}.png`, { type: "image/png" })) : reject(new Error("Görsel hazırlanamadı.")), "image/png"));
}
async function download() {
  const f = await picture(), a = h("a", { href: URL.createObjectURL(f), download: f.name });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 30_000);
}
async function share(ch) {
  const [f, api, { sendMessage }] = await Promise.all([picture(), import("../api.js"), import("../views/composer.js")]);
  await sendMessage(ch.id, { attachments: [{ ...await api.upload(f), w: W * 1.5, h: H * 1.5 }] }, true);
  toast("Çizim sohbete gönderildi.", { kind: "ok", ms: 2500 });
}

let tool = "pen", color = COLORS[0][0], size = 4; // seçim tahta kapanıp açılınca korunur

/** Tahtanın görünümü → {el, destroy} */
export function boardView(ch) {
  const paper = h("div.bd-paper"), canvas = h("canvas.bd-canvas", { tabIndex: 0, role: "img", "aria-label": "Çizim tahtası" }), cursors = h("div.bd-cursors", { "aria-hidden": "true" }), hint = h("p.bd-hint"), note = h("p.bd-note", { role: "status" });
  const g = canvas.getContext("2d"), base = document.createElement("canvas"), bg = base.getContext("2d"); // base: biten çizgiler; her karede yalnızca süren çizgiler yeniden çizilir
  const view = { z: 1, x: 0, y: 0 }; let ratio = 1, s = 1, ox = 0, oy = 0, frame = 0, stale = true, stroke = null, sent = 0, lastSend = 0, lastMove = 0, smooth = null, typing = null, flushTimer;
  const pointers = new Map(); let pinch = null;

  // ── Araçlar ──
  const pick = run => b => { run(b); paintTools(); };
  const tools = [["pen", "pencil", "Kalem"], ["erase", "eraser", "Silgi"], ["text", "type", "Yazı"]].map(([v, ic, label]) => iconButton(ic, label, pick(() => { tool = v; }), { dataset: { tool: v } }));
  const palette = () => [h("div.bd-colors", { role: "group", "aria-label": "Renk" }, COLORS.map(([c, name]) => h("button.bd-color", { type: "button", "aria-label": name, "data-tip": name, dataset: { color: c }, style: { "--ink": c }, onclick: pick(() => { color = c; if (tool === "erase") tool = "pen"; }) }))),
    h("div.bd-sizes", { role: "group", "aria-label": "Kalınlık" }, SIZES.map(([w, name]) => h("button.bd-size", { type: "button", "aria-label": name, "data-tip": name, dataset: { size: w }, onclick: pick(() => { size = w; }) }, h("i", { style: { "--w": `${5 + w * .55}px` } }))))];
  const swatch = h("button.icon-btn.bd-swatch", { type: "button", "aria-label": "Renk ve kalınlık", "data-tip": "Renk ve kalınlık", onclick: () => { popover(swatch, h("div.bd-pop", null, palette()), { side: "top" }); paintTools(); } }, h("i"));
  const fit = iconButton("minimize", "Tahtayı sığdır", () => { Object.assign(view, { z: 1, x: 0, y: 0 }); resize(); }, { hidden: true });
  const more = iconButton("ellipsis", "Diğer", e => menu(e.currentTarget, [
    { label: "PNG olarak indir", icon: "download", run: () => download().catch(fail) },
    canSend(ch) && can(ch.server_id, PERM.ATTACH) && { label: "Sohbete gönder", icon: "send", run: () => share(ch).catch(fail) }, "-",
    { label: "Tahtayı temizle", icon: "trash-2", danger: true, run: clearAll }], { side: "top" }));
  const fail = e => { console.error(e); toast(e.message, { kind: "error" }); };
  const bar = h("div.bd-bar", { role: "toolbar", "aria-label": "Çizim araçları" }, tools, h("i.vs-sep"), h("div.bd-wide", null, palette()), swatch, h("i.vs-sep"), iconButton("undo-2", "Geri al", undo), fit, more, iconButton("x", "Tahtayı kapat", () => toggleBoard()));
  const el = h("div.board", { style: { "--paper": PAPER } }, paper, canvas, cursors, hint, note, bar);
  function paintTools() {
    el.dataset.tool = tool;
    for (const b of tools) b.setAttribute("aria-pressed", String(b.dataset.tool === tool));
    for (const b of [...el.querySelectorAll(".bd-color, .bd-size"), ...document.querySelectorAll(".bd-pop button")]) b.setAttribute("aria-pressed", String(b.dataset.color ? b.dataset.color === color && tool !== "erase" : +b.dataset.size === size));
    swatch.style.setProperty("--ink", color); swatch.style.setProperty("--w", `${7 + size * .5}px`);
  }

  // ── Yerleşim ve kareler ──
  function resize() {
    const w = canvas.clientWidth, hh = canvas.clientHeight; if (!w || !hh) return;
    ratio = Math.min(2, devicePixelRatio || 1);
    const pad = el.closest(".focused") ? 12 : 0, foot = pad ? 66 : 0, fitTo = Math.min((w - pad * 2) / W, (hh - pad - foot) / H);
    s = Math.max(.02, fitTo) * view.z;
    const slackX = Math.max(0, W * s - w + pad * 2) / 2, slackY = Math.max(0, H * s - hh + pad + foot) / 2;
    view.x = Math.max(-slackX, Math.min(slackX, view.x)); view.y = Math.max(-slackY, Math.min(slackY, view.y));
    ox = (w - W * s) / 2 + view.x; oy = (hh - foot + pad - H * s) / 2 + view.y;
    for (const c of [canvas, base]) if (c.width !== Math.round(w * ratio) || c.height !== Math.round(hh * ratio)) { c.width = Math.round(w * ratio); c.height = Math.round(hh * ratio); }
    Object.assign(paper.style, { left: `${ox}px`, top: `${oy}px`, width: `${W * s}px`, height: `${H * s}px`, backgroundSize: `${40 * s}px ${40 * s}px` });
    fit.hidden = view.z === 1; stale = true; draw(); for (const id of mates.keys()) moveCursor(id);
  }
  const place = c => { c.setTransform(s * ratio, 0, 0, s * ratio, ox * ratio, oy * ratio); c.save(); c.beginPath(); c.rect(0, 0, W, H); c.clip(); };
  const wipe = c => { c.setTransform(1, 0, 0, 1, 0, 0); c.globalCompositeOperation = "source-over"; c.clearRect(0, 0, base.width, base.height); };
  function draw() { frame ||= requestAnimationFrame(render); }
  function render() {
    frame = 0;
    if (stale) { stale = false; wipe(bg); place(bg); model.sorted().forEach(i => paint(bg, i)); bg.restore(); }
    wipe(g); g.drawImage(base, 0, 0); place(g);
    for (const m of mates.values()) for (const i of m.live.values()) if (i.p.length) paint(g, i);
    if (stroke) paint(g, stroke);
    g.restore();
    const blank = !model.items.size && !stroke && ![...mates.values()].some(m => m.live.size);
    hint.hidden = !blank; Object.assign(hint.style, { left: `${ox}px`, width: `${W * s}px`, top: `${oy + H * s / 2}px` });
  }

  // ── Girdi ──
  const at = e => { const r = canvas.getBoundingClientRect(); return [Math.max(0, Math.min(W, (e.clientX - r.left - ox) / s)), Math.max(0, Math.min(H, (e.clientY - r.top - oy) / s))]; };
  const weight = () => tool === "erase" ? size * 3 : size;
  function begin(e) {
    if (model.full) return toast("Tahta doldu. Çizmeye devam etmek için temizleyin.", { kind: "error" });
    const p = at(e); smooth = p; sent = 0;
    stroke = { id: uid(), t: model.tick(), k: tool, c: color, w: weight(), p: p.map(units) }; draw();
  }
  function extend(e, last) {
    const [x, y] = at(e), k = last ? 1 : .6; // hafif süzme el titremesini alır; bırakınca çizgi parmağın altına varır
    smooth = [smooth[0] + (x - smooth[0]) * k, smooth[1] + (y - smooth[1]) * k];
    const p = stroke.p, q = smooth.map(units);
    if (Math.hypot(q[0] - p.at(-2), q[1] - p.at(-1)) < units(last ? .1 : Math.max(1.2, 1.5 / s))) return;
    p.push(...q);
    if (p.length >= MAX_STROKE) { const rest = p.slice(-2); finish(); stroke = { id: uid(), t: model.tick(), k: tool, c: color, w: weight(), p: rest }; sent = 0; }
  }
  function flush() {
    if (!stroke || sent === stroke.p.length) return;
    say({ k: "a", id: stroke.id, t: stroke.t, i: stroke.k, c: stroke.c, w: stroke.w, n: sent, p: stroke.p.slice(sent) }); sent = stroke.p.length;
  }
  function finish() { const done = stroke; stroke = null; if (done && !commit(done)) say({ k: "x", id: done.id }); draw(); } // çizerken tahta temizlendiyse karşıda yarım çizgi kalmasın
  function abandon() { if (stroke) { say({ k: "x", id: stroke.id }); stroke = null; draw(); } }

  canvas.addEventListener("pointerdown", e => {
    if (e.button) return;
    canvas.focus({ preventScroll: true }); canvas.setPointerCapture(e.pointerId); pointers.set(e.pointerId, [e.clientX, e.clientY]);
    if (pointers.size === 2) { abandon(); const [a, b] = [...pointers.values()]; pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, z: view.z, vx: view.x, vy: view.y }; return; }
    if (pointers.size > 2 || pinch) return;
    if (tool === "text") { e.preventDefault(); return write(at(e)); }
    begin(e); flush();
  });
  canvas.addEventListener("pointermove", e => {
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, [e.clientX, e.clientY]);
    if (pinch) { if (pointers.size === 2) { const [a, b] = [...pointers.values()]; zoom(pinch.z * Math.hypot(a[0] - b[0], a[1] - b[1]) / (pinch.d || 1), pinch, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); } return; }
    const now = performance.now();
    if (stroke) { for (const x of e.getCoalescedEvents?.() || [e]) extend(x); draw(); if (now - lastSend > 40) { lastSend = now; flush(); } else { clearTimeout(flushTimer); flushTimer = setTimeout(flush, 60); } }
    if (now - lastMove > 50) { lastMove = now; say({ k: "m", p: at(e).map(Math.round) }, null, true); }
  });
  const up = e => { if (!pointers.delete(e.pointerId)) return; if (pinch) { if (!pointers.size) pinch = null; return; } if (stroke) { if (e.type === "pointerup") extend(e, true); finish(); } };
  canvas.addEventListener("pointerup", up); canvas.addEventListener("pointercancel", up);
  canvas.addEventListener("pointerleave", () => { if (!stroke) say({ k: "m", p: null }); });
  /** Parmakların ya da imlecin altındaki nokta yerinde kalacak biçimde yakınlaştırır. */
  function zoom(z, from, x, y) {
    const r = canvas.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2; z = Math.max(1, Math.min(6, z));
    view.x = x - cx - (from.x - cx - from.vx) * z / from.z; view.y = y - cy - (from.y - cy - from.vy) * z / from.z; view.z = z; resize();
  }
  canvas.addEventListener("wheel", e => {
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) zoom(view.z * Math.exp(-e.deltaY / 240), { x: e.clientX, y: e.clientY, z: view.z, vx: view.x, vy: view.y }, e.clientX, e.clientY);
    else if (view.z > 1) { view.x -= e.deltaX; view.y -= e.deltaY; resize(); }
  }, { passive: false });
  el.addEventListener("keydown", e => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && !e.shiftKey && e.target.tagName !== "INPUT") { e.preventDefault(); undo(); } });

  function write([x, y]) {
    if (typing) return typing(true); // açık yazıyı bitirir
    const w = size, px2 = fontOf(w) * s, input = h("input.bd-text", { maxLength: 200, "aria-label": "Tahtaya yazı", placeholder: "Yaz", style: { left: `${ox + x * s}px`, top: `${oy + y * s}px`, fontSize: `${Math.max(9, px2)}px`, color } });
    const ink = color;
    typing = keep => { typing = null; const text = input.value.trim(); input.remove(); if (keep && text && !commit({ id: uid(), t: model.tick(), k: "text", c: ink, w, p: [units(x), units(y)], s: text })) toast("Tahta doldu.", { kind: "error" }); };
    input.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === "Escape") { e.preventDefault(); e.stopPropagation(); typing?.(e.key === "Enter"); canvas.focus({ preventScroll: true }); } });
    input.addEventListener("blur", () => typing?.(true));
    el.append(input); input.focus({ preventScroll: true });
  }

  // ── Başkaları ──
  const shown = new Map();
  function moveCursor(id) {
    const p = mates.get(id)?.cursor, old = shown.get(id);
    if (!p) { clearTimeout(old?.timer); old?.el.remove(); return void shown.delete(id); }
    const c = old || { el: h("span.bd-cursor", { style: { "--cursor": user(id).accent || "#8b8cf9" } }, icon("mouse-pointer-2", 18), h("b.ellipsis", null, user(id).name)) };
    c.el.style.translate = `${ox + p[0] * s}px ${oy + p[1] * s}px`;
    clearTimeout(c.timer); c.timer = setTimeout(() => { const m = mates.get(id); if (m) m.cursor = null; moveCursor(id); }, 5000);
    if (!old) { shown.set(id, c); cursors.append(c.el); }
  }
  let noteTimer;
  /** Tahtayı bilmeyen (eski sayfası açık kalmış) kişiler çizimi göremez; bunu saklama. */
  function paintNote() {
    clearTimeout(noteTimer);
    noteTimer = setTimeout(() => { const lost = (S.voice.get(ch.id) || []).map(v => v.user.id).filter(id => id !== S.me.id && !mates.has(id)); note.textContent = lost.length ? `${lost.map(id => user(id).name).join(", ")} tahtaya bağlanamadı. Sayfayı yenilemesi gerekebilir.` : ""; }, 5000);
    if (mates.size) note.textContent = "";
  }

  const offs = [
    on("board", d => {
      if (d.reset) { stroke = null; stale = true; }
      if (d.item && !stale) { place(bg); paint(bg, d.item); bg.restore(); } else if (d.all) stale = true;
      if (d.cursor) moveCursor(d.cursor);
      if (d.people) paintNote();
      if (d.item || d.all || d.live || d.reset) draw();
    }),
    on("voice", d => d.channel_id === ch.id && paintNote()),
  ];
  hint.textContent = "Çizmeye başla, odadakiler anında görür. Herkes odadan çıkınca tahta silinir.";
  const ro = new ResizeObserver(resize); ro.observe(canvas);
  const mo = new MutationObserver(resize); requestAnimationFrame(() => el.parentElement && mo.observe(el.parentElement, { attributeFilter: ["class"] })); // öne gelince araç çubuğuna yer açılır
  document.fonts.load("600 40px Onest", "ığşİ").then(() => { stale = true; draw(); }).catch(() => {});
  paintTools(); paintNote();
  return { el, destroy() { typing?.(true); finish(); say({ k: "m", p: null }); offs.forEach(f => f()); ro.disconnect(); mo.disconnect(); cancelAnimationFrame(frame); clearTimeout(noteTimer); clearTimeout(flushTimer); shown.forEach(c => clearTimeout(c.timer)); } };
}
