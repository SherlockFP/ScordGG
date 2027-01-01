// Yayına çizme: izleyenin çizgisi yalnızca yayıncıya gider, izni orada denetlenir ve öteki izleyenlere oradan dağıtılır. Çizim tahtasının veri kanalını kullanır, sunucuya uğramaz.
import { S, on, pref, relation, user } from "../store.js";
import { h, iconButton, toast } from "../ui.js";
import { animate, still } from "../motion.js";
import { V, boardSend } from "./engine.js";
import { COLORS, LIMIT, PINGS, allowed, clean, fit, path, throttle } from "./ink-model.js";

const HOLD = 3200, FADE = 700, NS = "http://www.w3.org/2000/svg";
const layers = new Map(); // yayıncı → Set(katman)
const may = new Set(); // bana izin veren yayıncılar
const strokes = new Map(); // "yayıncı:çizen:çizgi" → {p, c, nodes: Map(katman → yol), timer}
const rate = throttle(60), people = () => (S.voice.get(V.channelId) || []).map(s => s.user.id).filter(id => id !== S.me.id);
const live = id => id === S.me.id ? V.screen : (S.voice.get(V.channelId) || []).some(s => s.user.id === id && s.screen);
const canDraw = id => live(id) && (id === S.me.id || may.has(id));
const grant = id => allowed(pref("streamDraw"), relation(id));

// ── İzin ve dağıtım ──
const tell = to => V.screen && (to ? [to] : people()).forEach(id => boardSend({ k: "yp", v: grant(id) }, id));
const ask = () => people().filter(live).forEach(id => boardSend({ k: "yq" }, id));
on("prefs", k => k === "streamDraw" && tell()); on("relation", () => tell());
let streaming = false; const shared = () => { if (streaming !== V.screen) { streaming = V.screen; tell(); } for (const id of may) if (!live(id)) may.delete(id); if (!V.channelId) { may.clear(); rooms(); } refresh(); };
const rooms = () => { strokes.forEach((s, k) => drop(k)); };
on("voice:me voice", shared);
on("voice:board", ({ from, data, gone }) => {
  if (gone) { may.delete(from); return refresh(); }
  if (data === null) return void setTimeout(() => { tell(from); if (live(from)) boardSend({ k: "yq" }, from); }, 300);
  if (!data.startsWith('{"k":"y')) return;
  let d; try { d = JSON.parse(data); } catch { return; }
  if (d.k === "yq") return tell(from);
  if (d.k === "yp") { d.v ? may.add(from) : may.delete(from); return refresh(); }
  const c = clean(d); if (!c) return;
  if (V.screen && d.y === undefined) { // benim yayınıma çiziliyor
    if (!grant(from) || !rate(from)) return;
    show(S.me.id, from, c);
    for (const id of people()) if (id !== from) boardSend({ ...c, y: from }, id);
  } else if (Number.isInteger(d.y) && live(from) && rate(`y${from}`) && relation(d.y) !== "blocked") show(from, d.y, c);
});
/** Kendi çizdiğim: bende hemen görünür. Kendi yayınımsa herkese, başkasınınkiyse yalnızca ona gider. */
function mine(owner, d) {
  show(owner, S.me.id, d);
  if (owner === S.me.id) people().forEach(id => boardSend({ ...d, y: S.me.id }, id)); else boardSend(d, owner);
}

// ── Gösterme ──
const name = id => id === S.me.id ? "Sen" : user(id).name;
function tag(x, y, who, mark) { return h("span.ink-who", { class: mark ? "ping" : "", style: { left: `${x / 10}%`, top: `${y / 10}%`, "--ink": user(who).accent || "#8b8cf9" } }, mark && h("i", null, mark), h("b", null, name(who))); }
function fade(el, wait, done) { const a = animate(el, [{ opacity: 1 }, { opacity: 1, offset: wait / (wait + FADE) }, { opacity: 0 }], { duration: wait + FADE, easing: "linear" }), end = () => { el.remove(); done?.(); }; if (a) a.onfinish = a.oncancel = end; else setTimeout(end, wait); }
function drop(key) { const s = strokes.get(key); if (!s) return; clearTimeout(s.timer); strokes.delete(key); s.nodes.forEach(n => n.box.remove()); }
function show(owner, who, d) {
  const set = layers.get(owner); if (!set?.size) return;
  if (d.k === "ye") return set.forEach(l => { const t = tag(...d.p, who, PINGS[d.e]); l.append(t); animate(t.firstChild, [{ transform: "scale(.2)", opacity: 0 }, { transform: "scale(1.5)", opacity: 1, offset: .5 }, { transform: "none" }], { duration: 380 }); fade(t, 2200); while (l.querySelectorAll(".ping").length > 12) l.querySelector(".ping").remove(); });
  const key = `${owner}:${who}:${d.n}`; let s = strokes.get(key);
  if (!s) { if (strokes.size > 60) drop(strokes.keys().next().value); strokes.set(key, s = { p: [], c: d.c, nodes: new Map() }); }
  if (s.p.length + d.p.length > LIMIT) return;
  s.p.push(...d.p);
  for (const l of set) {
    let n = s.nodes.get(l);
    if (!n) {
      const svg = document.createElementNS(NS, "svg"), lines = ["under", "ink"].map(c => { const e = document.createElementNS(NS, "path"); e.setAttribute("class", c); svg.append(e); return e; });
      svg.setAttribute("viewBox", "0 0 1000 1000"); svg.setAttribute("preserveAspectRatio", "none"); lines[1].style.stroke = COLORS[s.c][0];
      n = { box: h("div.ink-stroke", null, svg, tag(s.p[0], s.p[1], who)), lines }; s.nodes.set(l, n); l.append(n.box);
    }
    const line = path(s.p); n.lines.forEach(e => e.setAttribute("d", line));
  }
  clearTimeout(s.timer); s.timer = setTimeout(() => { strokes.delete(key); s.nodes.forEach(n => fade(n.box, still() ? 1 : 0)); }, HOLD); // kalem durunca sayılır: çizerken sönmez
}

// ── Katman: kutucuğun içinde, görüntünün tam üstünde ──
let color = 0;
function layer(host, owner, tools) {
  const video = host.querySelector("video"), box = h("div.ink", { class: tools ? "" : "small" }), set = layers.get(owner) || layers.set(owner, new Set()).get(owner); set.add(box);
  const place = () => { if (!host.isConnected && box.placed) { ro.disconnect(); set.delete(box); return; } box.placed = host.isConnected; const r = fit(host.clientWidth, host.clientHeight, video.videoWidth, video.videoHeight); Object.assign(box.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` }); };
  const ro = new ResizeObserver(place); ro.observe(host); video.addEventListener("resize", place); video.addEventListener("loadedmetadata", place);
  host.append(box); if (!tools) return;

  let on_ = false, armed = -1, stroke = null, queue = [], timer = 0, aim = [500, 500];
  const cross = h("i.ink-aim", { hidden: true }), pen = iconButton("pen-line", "Yayına çiz", () => toggle(), { class: "small ink-pen", hidden: true });
  const bar = h("div.ink-bar", { role: "toolbar", "aria-label": "Yayına çizme", hidden: true, onclick: e => e.stopPropagation() }, COLORS.map(([c, label], i) => h("button.ink-color", { type: "button", "aria-label": label, "data-tip": label, style: { "--ink": c }, onclick: () => { color = i; armed = -1; paint(); } })), h("i.vs-sep"),
    PINGS.map((e, i) => h("button.ink-emoji", { type: "button", "aria-label": `${e} bırak`, onclick: () => { armed = armed === i ? -1 : i; paint(); } }, e)), iconButton("x", "Çizmeyi bitir", () => toggle(false), { class: "small" }));
  const paint = () => [...bar.querySelectorAll(".ink-color, .ink-emoji")].forEach((b, i) => b.setAttribute("aria-pressed", String(i < COLORS.length ? armed < 0 && i === color : armed === i - COLORS.length)));
  function toggle(v = !on_) {
    on_ = v; box.classList.toggle("on", v); bar.hidden = !v; pen.classList.toggle("on", v); pen.setAttribute("aria-pressed", String(v)); cross.hidden = true; lift();
    if (v) { Object.assign(box, { tabIndex: 0, ariaLabel: "Yayının üstü. Ok tuşlarıyla hedefi taşı, Enter ile emoji bırak." }); box.setAttribute("role", "application"); paint(); box.focus({ preventScroll: true }); } else { box.removeAttribute("tabindex"); box.removeAttribute("role"); }
  }
  host.querySelector(".tile-tools").prepend(pen); box.append(cross); host.append(bar);
  box.sync = () => { const ok = canDraw(owner); pen.hidden = !ok; if (!ok && on_) { toggle(false); toast(live(owner) ? "Yayıncı çizmeyi kapattı." : "Yayın bitti."); } };
  const at = e => { const r = box.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height].map(v => Math.round(Math.max(0, Math.min(1, v)) * 1000)); };
  const flush = () => { clearTimeout(timer); timer = 0; while (queue.length && stroke) mine(owner, { k: "yc", n: stroke.n, c: stroke.c, p: queue.splice(0, 200) }); };
  const lift = () => { flush(); stroke = null; };
  const start = p => { stroke = { n: Math.random().toString(36).slice(2, 10) || "a", c: color, count: 0, last: p }; queue = [...p]; flush(); };
  box.addEventListener("click", e => on_ && e.stopPropagation());
  box.addEventListener("pointerdown", e => {
    if (!on_ || e.button) return; e.preventDefault(); box.focus({ preventScroll: true }); cross.hidden = true;
    const p = at(e); if (armed >= 0) return mine(owner, { k: "ye", e: armed, p });
    box.setPointerCapture(e.pointerId); start(p);
  });
  box.addEventListener("pointermove", e => {
    if (!stroke) return;
    for (const x of e.getCoalescedEvents?.() || [e]) { const p = at(x); if (Math.hypot(p[0] - stroke.last[0], p[1] - stroke.last[1]) < 4) continue; stroke.last = p; queue.push(...p); stroke.count += 2; }
    if (stroke.count > LIMIT - 210) { const p = stroke.last; lift(); return start(p); } // çok uzun çizgi yenisiyle sürer
    if (queue.length) timer ||= setTimeout(flush, 40);
  });
  for (const t of ["pointerup", "pointercancel"]) box.addEventListener(t, lift);
  box.addEventListener("keydown", e => {
    if (!on_ || e.target !== box) return;
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key], n = PINGS[+e.key - 1] && +e.key - 1;
    if (step) { aim = aim.map((v, i) => Math.max(0, Math.min(1000, v + step[i] * (e.shiftKey ? 100 : 30)))); cross.hidden = false; cross.style.left = `${aim[0] / 10}%`; cross.style.top = `${aim[1] / 10}%`; }
    else if (Number.isInteger(n)) { armed = n; paint(); } else if (e.key === "Enter" || e.key === " ") mine(owner, { k: "ye", e: Math.max(0, armed), p: aim });
    else if (e.key === "Escape") { toggle(false); pen.focus(); } else return;
    e.preventDefault(); e.stopPropagation();
  });
  box.sync();
}
const refresh = () => layers.forEach(set => set.forEach(l => l.sync?.()));
on("voice:tile", ({ node, id }) => layer(node, id, true));
document.querySelectorAll(".tile.t-screen").forEach(n => layer(n, parseInt(n.dataset.key), true));
const self = document.querySelector(".self-open"); if (self) layer(self, S.me.id, false); // başka sayfadayken kendi yayınının küçük penceresi
streaming = V.screen; tell(); ask();
