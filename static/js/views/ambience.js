// Ortam sesleri: yağmur, şömine, kafe, tren, deniz. Yalnızca bende ya da (ses kanalında) oda havası olarak herkeste çalar; kapalıyken ses bağlamı da yoktur.
import { S, channel, on, pref, setPref } from "../store.js";
import { send } from "../socket.js";
import { button, fill, h, icon, iconButton, modal, range, segmented, toast } from "../ui.js";
import { ambSlot } from "../together.js";
import { V } from "../voice/engine.js";
import { duckOptions, ducked } from "../voice/duck.js";
import { RATE } from "../voice/ambience-synth.js";

const KINDS = [["yagmur", "Yağmur", "cloud-rain"], ["somine", "Şömine", "flame"], ["kafe", "Kafe", "coffee"], ["tren", "Tren", "train-front"], ["deniz", "Deniz", "waves"]];
const SETS = [["Yağmurlu kafe", { kafe: 60, yagmur: 45 }], ["Gece treni", { tren: 65, yagmur: 25 }], ["Kamp ateşi", { somine: 70, deniz: 15 }], ["Sahil", { deniz: 70 }]];
const some = l => !!l && Object.values(l).some(v => v > 0);
let playing = false, room = null, hushed = false, draw = null; // playing: kendi karışımım açık; room: {levels, by}; hushed: oda havası bende kapalı
const levels = () => room && !hushed ? room.levels : playing ? pref("ambMix") : null;

// ── Çalma ── ses bağlamı ilk seste açılır, son ses susunca kapatılır
let ctx = null, master = null, worker = null, closing = 0;
const parts = new Map(); // ses → {gain, source}
function volume() { master?.gain.setTargetAtTime((pref("ambVolume") / 100) ** 1.5 * 1.6 * ducked(), ctx.currentTime, .12); }
function stopAll() {
  if (!ctx || closing) return;
  master.gain.setTargetAtTime(0, ctx.currentTime, .1);
  closing = setTimeout(() => { closing = 0; ctx.close(); ctx = master = null; parts.clear(); worker?.terminate(); worker = null; apply(); }, 450);
}
function apply() {
  const want = levels(), quiet = V.channelId && V.deaf;
  if (!some(want) || quiet) stopAll();
  else if (!closing) {
    if (!ctx) { ctx = new AudioContext({ latencyHint: "playback" }); master = new GainNode(ctx, { gain: 0 }); master.connect(ctx.destination); ctx.setSinkId?.(pref("speakerId") || "").catch(() => {}); volume(); }
    if (ctx.state !== "running") ctx.resume().catch(() => {});
    for (const [id] of KINDS) {
      const v = (want[id] || 0) / 100, p = parts.get(id);
      if (p) p.gain.gain.setTargetAtTime(v ** 1.4, ctx.currentTime, .2);
      else if (v) { parts.set(id, { gain: new GainNode(ctx, { gain: 0 }), source: null }); parts.get(id).gain.connect(master); make(id); }
    }
  }
  paintSlot(); draw?.();
}
function make(id) {
  if (!worker) {
    const mine = worker = new Worker(new URL("../voice/ambience-synth.js", import.meta.url), { type: "module" });
    worker.onmessage = ({ data: { kind, out } }) => {
      const p = parts.get(kind); if (!p || worker !== mine) return;
      const buffer = new AudioBuffer({ numberOfChannels: 2, length: out[0].length, sampleRate: RATE }); out.forEach((o, c) => buffer.copyToChannel(o, c));
      p.source = new AudioBufferSourceNode(ctx, { buffer, loop: true }); p.source.connect(p.gain); p.source.start(0, Math.random() * 20); apply();
    };
    worker.onerror = () => toast("Ortam sesi hazırlanamadı. Tarayıcını güncelleyip yeniden dene.", { kind: "error" });
  }
  worker.postMessage(id);
}
/** Sesler gerçekten çalıyor mu (ölçüm ve test için). */
export const state = () => ({ context: ctx?.state || null, parts: [...parts].filter(([, p]) => p.source).map(([k]) => k), gain: master?.gain.value || 0, room, hushed, playing });
on("voice:duck", volume);
on("prefs", k => { if (k === "ambVolume") volume(); if (k === "speakerId") ctx?.setSinkId?.(pref("speakerId") || "").catch(() => {}); if (k === "ambMix") apply(); });
let was = V.channelId;
on("voice:me", () => { if (was !== V.channelId) { was = V.channelId; room = null; hushed = false; } apply(); });
addEventListener("pointerdown", () => { if (ctx?.state === "suspended") ctx.resume().catch(() => {}); }, true); // tarayıcı dokunuş bekliyorduysa

/** Sunucudan gelen oda havası. */
export function roomMood(d) {
  if (d.channel_id !== V.channelId) return;
  const first = !room && d.state; was = V.channelId; room = d.state; if (!room) hushed = false; apply();
  if (first && room.by.id !== S.me.id && !draw) toast(`Oda havası: ${names(room.levels)}. Ayarlayan: ${room.by.name}`, { ms: 7000, action: { label: "Bende kapat", run: () => { hushed = true; apply(); } } });
}
const names = l => KINDS.filter(([id]) => l?.[id]).map(([, name]) => name.toLocaleLowerCase("tr")).join(", ");

// ── Kenar çubuğundaki satır ──
let slotSig = "";
function paintSlot() {
  const l = levels(), live = some(l), shown = live || room && hushed, sig = `${live}|${names(l || room?.levels)}|${!!room}`;
  ambSlot.hidden = !shown; if (sig === slotSig) return; slotSig = sig;
  fill(ambSlot, shown && [h("button.amb-open", { type: "button", "aria-label": "Ortam seslerini aç", onclick: openAmbience }, icon("waves", 17), h("span.ellipsis", null, h("b", null, room ? "Oda havası" : "Ortam sesi"), h("small", null, live ? names(l) : "sende kapalı"))),
    iconButton(live ? "pause" : "play", live ? "Bende durdur" : "Bende çal", () => { if (room) hushed = live; else playing = !live; apply(); })]);
}

// ── Pencere ──
export function openAmbience() {
  if (draw) return;
  let shared = !!room && !hushed, timer = 0, sent = null;
  const view = h("div.amb-scene", { "aria-hidden": "true" }, h("div.l-deniz", null, h("i"), h("i"), h("i")), h("div.l-tren", null, h("i")), h("div.l-kafe", null, h("i"), h("i"), h("i")), h("div.l-somine", null, h("i"), h("i"), h("i"), h("i")), h("div.l-yagmur", null, Array.from({ length: 16 }, (_, i) => h("i", { style: { left: `${i * 6.4 + 1}%`, "--d": `${-(i * 37 % 100) / 100}s` } }))));
  const note = h("p.muted.amb-note", { role: "status" }), play = button("", () => { if (shared) { if (room) push(null); else push(pref("ambMix")); } else if (room && !hushed) { hushed = true; playing = some(pref("ambMix")); apply(); } else { playing = !playing; if (playing && !some(pref("ambMix"))) setPref("ambMix", SETS[0][1]); apply(); } }, { kind: "primary wide", icon: "play" });
  const source = () => shared ? sent || room?.levels || pref("ambMix") : pref("ambMix");
  function push(l) { sent = l; clearTimeout(timer); timer = setTimeout(() => { sent = null; draw?.(); }, 1500); send("ambience", { levels: l && some(l) ? Object.fromEntries(KINDS.map(([id]) => [id, Math.round(l[id] || 0)])) : null }); hushed = false; }
  let lag = 0;
  const change = (l, now) => { if (shared) { sent = l; clearTimeout(lag); lag = setTimeout(push, now ? 0 : 250, l); } else { setPref("ambMix", l); if (!playing && some(l)) { playing = true; if (room) hushed = true; apply(); } } draw(); };
  const rows = KINDS.map(([id, name, ic]) => { const r = range(name, 0, { oninput: v => change({ ...source(), [id]: v }) }); r.querySelector("b").prepend(icon(ic, 17)); return [id, r]; });
  const tabs = h("div"), sets = h("div.row.amb-sets", null, SETS.map(([name, l]) => button(name, () => change(l, true), { kind: "small" })));
  let tabbed = null;
  draw = () => {
    const c = channel(V.channelId), l = source();
    if (!c && shared) shared = false;
    if (tabbed !== !!c) { tabbed = !!c; fill(tabs, c && segmented([["bende", "Yalnızca bende", "headphones"], ["oda", "Odada herkes", "users"]], shared ? "oda" : "bende", v => { shared = v === "oda"; draw(); }, "Kimler duysun")); }
    for (const [id, r] of rows) { const input = r.querySelector("input"), v = l[id] || 0; if (+input.value !== v && document.activeElement !== input || input.value === "50" && !v) input.value = v; r.querySelector("output").textContent = v ? `${v}%` : "Kapalı"; input.style.setProperty("--p", `${v}%`); view.querySelector(`.l-${id}`).style.opacity = (shared ? room : some(levels())) ? Math.min(1, v / 60) : Math.min(.35, v / 200); }
    const live = shared ? !!room : some(levels()) && !(room && !hushed);
    play.replaceChildren(icon(live ? "pause" : "play", 18), h("span", null, shared ? live ? "Odada durdur" : "Odada başlat" : live ? "Durdur" : "Çal"));
    note.textContent = shared ? room ? `${room.by.id === S.me.id ? "Oda havasını sen ayarladın" : `Oda havasını ${room.by.name} ayarladı`}. Herkes kendinde kısabilir ya da kapatabilir.` : "Kaydırdığın an odadaki herkes duyar." : V.channelId && V.deaf ? "Sesin kapalıyken ortam sesi de durur." : room && !hushed ? "Şu an oda havası çalıyor. Kendi karışımına geçersen yalnızca sende değişir." : "Yalnızca sen duyarsın, başka sayfadayken de çalar.";
  };
  modal({ title: "Ortam sesleri", body: [view, tabs, sets, h("div.amb-rows", null, rows.map(r => r[1]), range("Bendeki ses düzeyi", pref("ambVolume"), { oninput: v => setPref("ambVolume", v) })), play, note, duckOptions()], size: "amb-win", onclose: () => { clearTimeout(timer); draw = null; } });
  draw(); play.focus({ preventScroll: true });
}
