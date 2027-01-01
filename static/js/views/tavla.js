// Tavla tahtası: pullar eski hanesinden kayar, zarlar üç boyutlu yuvarlanır. Zarı ve yapılabilecek hamleleri sunucu verir.
import { button, h, iconButton } from "../ui.js";
import { animate, still } from "../motion.js";
import { play } from "../sfx.js";
import { dragger } from "./tables.js";

/** Kahve ağzıyla zarların adı; büyük zar önce. */
const NAMES = { 11: "Hep yek", 22: "Dubara", 33: "Dü se", 44: "Dört cihar", 55: "Dü beş", 66: "Dü şeş", 65: "Şeş beş", 64: "Şeş cihar", 63: "Şeş ü se", 62: "Şeş ü dü", 61: "Şeş ü yek", 54: "Cihar ı penç", 53: "Penç ü se", 52: "Penç ü dü", 51: "Penç ü yek", 43: "Cihar ı se", 42: "Cihar ı dü", 41: "Cihar ı yek", 32: "Seba i dü", 31: "Se ü yek", 21: "Dü ü yek" };
export const diceName = ([a, b]) => NAMES[Math.max(a, b) * 10 + Math.min(a, b)];
const FACE = { 1: [0, 0], 2: [0, -90], 3: [-90, 0], 4: [90, 0], 5: [0, 90], 6: [0, 180] }; // o yüzü öne getiren dönüş
const PIPS = { 1: [5], 2: [1, 9], 3: [1, 5, 9], 4: [1, 3, 7, 9], 5: [1, 3, 5, 7, 9], 6: [1, 3, 4, 6, 7, 9] };
const W = 14, H = 11; // pul eni biriminde tahta: 6 hane, orta çubuk, 6 hane, toplama yeri

export function tavla({ act }) {
  const points = Array.from({ length: 24 }, (_, i) => h("button.tv-point", { type: "button", dataset: { at: i }, class: i % 2 ? "odd" : "" }));
  const bar = h("button.tv-bar", { type: "button", dataset: { at: "bar" } }), tray = h("button.tv-tray", { type: "button", dataset: { at: "off" } });
  const layer = h("div.tv-layer", { "aria-hidden": "true" }), middle = h("div.tv-middle"), tags = h("div.tv-layer", { "aria-hidden": "true" });
  const el = h("div.tv-board", { role: "group", "aria-label": "Tavla tahtası" }, h("div.tv-wood", { "aria-hidden": "true" }), points, bar, tray, layer, tags, middle);
  const men = { 0: [], 1: [] }; // taraf → [{el, at, n}]; n: yığındaki sırası
  let g = null, me = -1, myTurn = false, view = 0, from = null, rolled = "";

  const col = i => { const k = i < 12 ? 11 - i : i - 12; return k + (k > 5); }, low = i => i < 12 !== (view === 1);
  /** Pulun yeri, pul boyu biriminde [x, y]. */
  function spot(side, at, n, total) {
    const down = (side === 0) === (view === 0);
    if (at === "off") return [W - 1, down ? H - 1.05 - n * .34 : .05 + n * .34];
    if (at === "bar") return [6, down ? 6.7 + n * .5 : H - 7.7 - n * .5];
    const gap = total > 5 ? 4 / (total - 1) : 1;
    return [col(at), low(at) ? H - 1.05 - n * gap : .05 + n * gap];
  }
  const shape = ([x, y], at) => `translate(${x * 100}%, ${y * 100}%)${at === "off" ? " scale(.86, .34)" : ""}`;

  function counts(side) {
    const sign = side ? -1 : 1, out = new Map();
    g.points.forEach((n, i) => { if (n * sign > 0) out.set(i, n * sign); });
    if (g.bar[side]) out.set("bar", g.bar[side]); if (g.off[side]) out.set("off", g.off[side]);
    return out;
  }
  function settle(held) {
    for (const side of [0, 1]) {
      const want = counts(side), list = men[side], stay = new Map(), spare = [];
      for (const p of list.sort((a, b) => a.n - b.n)) { const k = stay.get(p.at) || 0; if (k < (want.get(p.at) || 0)) { stay.set(p.at, k + 1); p.n = k; } else spare.push(p); }
      for (const [at, n] of want) for (let k = stay.get(at) || 0; k < n; k++) {
        let p = spare.pop();
        if (!p) { p = { el: h("i.tv-man", { class: `p${side}` }) }; layer.append(p.el); list.push(p); }
        p.at = at; p.n = k; p.moved = true;
      }
      for (const p of spare) { p.el.remove(); list.splice(list.indexOf(p), 1); }
      for (const p of list) {
        const next = shape(spot(side, p.at, p.n, want.get(p.at)), p.at), was = p.el.style.transform;
        if (was === next) { p.moved = false; continue; }
        p.el.style.transform = next;
        if (was) {
          let first = was; if (held?.p === p) { const r = p.el.getBoundingClientRect(), z = p.el.currentCSSZoom || 1; first = `translate(${(held.box.left - r.left) / z}px, ${(held.box.top - r.top) / z}px) ${next}`; }
          p.el.classList.toggle("moving", p.moved); const m = animate(p.el, [{ transform: first }, { transform: next }], { duration: held?.p === p ? 120 : p.moved ? 300 : 180 });
          if (m) m.onfinish = m.oncancel = () => p.el.classList.remove("moving"); else p.el.classList.remove("moving");
        }
        p.moved = false;
      }
    }
    tags.replaceChildren(...[0, 1].flatMap(side => [...counts(side)].filter(([at, n]) => at !== "off" ? n > 5 || at === "bar" && n > 1 : n > 0).map(([at, n]) => { const [x, y] = spot(side, at, n - 1, n); return h("b.tv-count", { class: at === "off" ? "off" : `p${side}`, style: { transform: `translate(${x * 100}%, ${(at === "off" ? (y > H / 2 ? y - .95 : y + .95) : y) * 100}%)` } }, n); })));
  }

  const legal = () => myTurn ? g.legal.map(m => m.split("/")) : [], goals = a => legal().filter(m => m[0] === String(a)).map(m => m[1]);
  function paint() {
    const starts = new Set(legal().map(m => m[0])), ends = new Set(from === null ? [] : goals(from));
    for (const b of [...points, bar, tray]) {
      const at = b.dataset.at, n = at === "bar" ? g.bar[Math.max(me, 0)] : at === "off" ? g.off[Math.max(me, 0)] : g.points[+at], can = starts.has(at) || ends.has(at);
      b.classList.toggle("can", starts.has(at) && from === null); b.classList.toggle("sel", from === at); b.classList.toggle("go", ends.has(at));
      b.tabIndex = can ? 0 : -1; b.setAttribute("aria-disabled", String(!can));
      const no = view ? 24 - +at : +at + 1;
      b.setAttribute("aria-label", `${at === "bar" ? `Kırık pullar, ${n}` : at === "off" ? `Toplanan pullar, ${n}` : `${no}. hane, ${n ? `${Math.abs(n)} ${n > 0 ? "açık renk" : "koyu renk"} pul` : "boş"}`}${ends.has(at) ? ", buraya oynanabilir" : from === at ? ", seçili" : ""}`);
    }
    for (const side of [0, 1]) { const top = new Map(); for (const p of men[side]) { p.el.classList.remove("can", "sel"); if (!top.has(p.at) || top.get(p.at).n < p.n) top.set(p.at, p); } if (side === me) for (const [at, p] of top) { p.el.classList.toggle("can", starts.has(String(at))); p.el.classList.toggle("sel", from === String(at)); } }
  }
  const pick = at => { from = at; paint(); };
  function go(to, held) { const a = from; if (a === null || !goals(a).includes(to)) return false; from = null; landing = held; play("place"); act(`${a}/${to}`); return true; }
  let landing = null, fresh = false;

  /** Parmağın altındaki hane; yanındaki geçerli haneye yarım pul hoşgörü var. */
  function placeAt(x, y, wanted) {
    const r = el.getBoundingClientRect(), u = (x - r.left) / r.width * W, v = (y - r.top) / r.height * H; if (u < -.5 || u > W + .5 || v < -.5 || v > H + .5) return null;
    const center = at => at === "bar" ? 6.5 : at === "off" ? W - .5 : col(+at) + .5, same = at => at === "bar" || at === "off" || low(+at) === v > H / 2;
    const exact = [...Array(24).keys(), "bar", "off"].map(String).find(at => same(at) && Math.abs(center(at) - u) <= .5); if (!wanted || wanted.includes(exact)) return exact;
    return wanted.filter(at => same(at) && Math.abs(center(at) - u) <= 1).sort((a, b) => Math.abs(center(a) - u) - Math.abs(center(b) - u))[0] ?? exact;
  }
  const topMan = at => men[me].filter(p => String(p.at) === at).sort((a, b) => b.n - a.n)[0];
  dragger(el, {
    start(e) {
      if (!myTurn || e.target.closest(".tv-middle button")) return null;
      const starts = [...new Set(legal().map(m => m[0]))], at = placeAt(e.clientX, e.clientY, from === null ? starts : [...goals(from), from]);
      if (from !== null && goals(from).includes(at)) return null;
      const src = placeAt(e.clientX, e.clientY, starts); if (!starts.includes(src)) { pick(null); return null; }
      fresh = from !== src; pick(src); return topMan(src).el;
    },
    drop(x, y, moved, box) { const p = from !== null && topMan(from); if (moved) { if (!go(placeAt(x, y, goals(from)), { p, box }) && p) { const r = p.el.getBoundingClientRect(), z = p.el.currentCSSZoom || 1, t = p.el.style.transform; animate(p.el, [{ transform: `translate(${(box.left - r.left) / z}px, ${(box.top - r.top) / z}px) ${t}` }, { transform: t }], { duration: 180 }); } } else if (!fresh) twice(); },
  });
  /** Seçili pula ikinci dokunuş: gidebileceği en uzak yere oynar. */
  function twice() { const to = goals(from).at(-1); if (to) go(to); }
  el.addEventListener("click", e => {
    const b = e.target.closest("[data-at]"); if (!b || !myTurn) return;
    if (e.detail) { const at = from !== null && placeAt(e.clientX, e.clientY, goals(from)); if (at && at !== from) go(at); return; }
    const at = b.dataset.at; if (from === at) twice(); else if (!(from !== null && go(at)) && goals(at).length) { pick(at); [...points, bar, tray].find(x => x.classList.contains("go"))?.focus(); }
  });
  el.addEventListener("keydown", e => {
    if (e.key === "Escape" && from !== null) { e.preventDefault(); e.stopPropagation(); const at = from; pick(null); [...points, bar].find(b => b.dataset.at === at)?.focus(); return; }
    const d = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 1, ArrowUp: -1 }[e.key]; if (!d || e.ctrlKey || e.metaKey || e.altKey) return;
    const list = [...el.querySelectorAll('[data-at][tabindex="0"]')]; if (!list.length) return;
    e.preventDefault(); list[(list.indexOf(document.activeElement) + d + list.length) % list.length].focus();
  });

  function die(n, used, throwIt, k) {
    const [rx, ry] = FACE[n], turn = `rotateX(${rx}deg) rotateY(${ry}deg)`, cube = h("i.die-cube", { style: { transform: turn } }, [1, 2, 3, 4, 5, 6].map(f => h("i.die-face", { class: `f${f}` }, PIPS[f].map(p => h("i", { style: { gridArea: `${Math.ceil(p / 3)} / ${(p - 1) % 3 + 1}` } })))));
    const box = h("span.tv-die", { class: used ? "used" : "" }, cube);
    if (throwIt) {
      const spin = k ? 1 : -1;
      animate(cube, [{ transform: `rotateX(${rx + 720 + k * 90}deg) rotateY(${ry + spin * 540}deg)` }, { transform: turn }], { duration: 850, easing: "cubic-bezier(.2, .7, .3, 1)", delay: k * 60, fill: "backwards" });
      animate(box, [{ transform: `translate(${g.roller === me ? -50 : 50}px, -46px)` }, { transform: "translate(0, 0)", offset: .45, easing: "ease-out" }, { transform: "translate(0, -12px)", offset: .6, easing: "ease-in" }, { transform: "none" }], { duration: 760, easing: "ease-in", delay: k * 60, fill: "backwards" });
    }
    return box;
  }
  let hush = 0;
  function drawMiddle(throwIt) {
    if (!g.points || g.state !== "playing") return middle.replaceChildren();
    const focused = middle.contains(document.activeElement), left = [...g.left], dice = g.dice.length ? (g.dice[0] === g.dice[1] ? (g.left.length || !g.steps.length ? Array(4).fill(g.dice[0]) : g.dice) : g.dice) : [];
    const used = dice.map(n => { const i = left.indexOf(n); if (i >= 0) { left.splice(i, 1); return false; } return true; }), four = dice.length === 4;
    const waiting = !g.left.length, opening = !g.dice.length && !g.hands.length && g.opening;
    const note = g.stuck ? "Oynayacak yer yok, sıra geçti" : g.dice.length ? diceName(g.dice) : opening ? `Açılış zarı ${g.opening[0]} - ${g.opening[1]}` : g.hands.length ? `${g.score[0]} - ${g.score[1]}, yeni el` : "";
    middle.replaceChildren(...[
      h("div.tv-dice", { class: `${four ? "four" : ""}${waiting && g.dice.length ? " old" : ""}`, "aria-hidden": "true" }, dice.map((n, k) => die(n, used[k] && !waiting, throwIt, k))),
      note && h("b.tv-name", { role: "status", class: throwIt ? "fresh" : "" }, note),
      myTurn && waiting && button("Zar at", () => act("zar"), { kind: "primary small", icon: "dices", class: "tv-roll" }),
      myTurn && !waiting && g.steps.length > 0 && iconButton("undo-2", "Son pulu geri al", () => act("geri"), { class: "tv-undo" })].filter(Boolean));
    if (focused) middle.querySelector("button")?.focus({ preventScroll: true });
  }

  function update(next, old, c) {
    me = c.mine; g = next.points ? next : { ...next, points: [-2, 0, 0, 0, 0, 5, 0, 3, 0, 0, 0, -5, 5, 0, 0, 0, -3, 0, -5, 0, 0, 0, 0, 2], bar: [0, 0], off: [0, 0], dice: [], left: [], steps: [], hands: [], score: [0, 0], legal: [] };
    myTurn = c.myTurn; from = null;
    const turned = view !== (me === 1 ? 1 : 0); view = me === 1 ? 1 : 0;
    points.forEach((b, i) => { b.style.left = `${col(i) * 100 / W}%`; b.classList.toggle("low", low(i)); });
    if (turned) for (const s of [0, 1]) for (const p of men[s]) p.el.style.transform = "";
    const key = `${g.ply}:${g.roller}:${g.dice}:${g.stuck}`, threw = old && g.dice.length && (g.stuck ? old.ply !== g.ply : g.steps.length === 0 && !old.left?.length && g.left.length > 0) && rolled !== key;
    rolled = key;
    const step = old && !threw && (g.steps.length !== old.steps?.length || g.ply !== old.ply), hit = g.steps.at(-1)?.[3];
    el.dataset.me = me; settle(landing); landing = null; paint(); drawMiddle(threw);
    clearTimeout(hush);
    if (threw && !still()) { middle.classList.add("rolling"); hush = setTimeout(() => middle.classList.remove("rolling"), 800); } else middle.classList.remove("rolling");
    if (me >= 0) { if (threw) play("dice"); else if (step && g.roller !== me && g.steps.length) play(hit ? "capture" : "place"); }
  }
  const pips = (g, i) => g.points.reduce((n, v, at) => n + (i ? v < 0 ? -v * (24 - at) : 0 : v > 0 ? v * (at + 1) : 0), g.bar[i] * 25);
  const side = (g, i) => !g.points ? h("i.tv-dot", { class: `p${i}` }) : [h("i.tv-dot", { class: `p${i}` }), g.target > 1 && h("b", null, `${g.score[i]} sayı`), h("span", { "data-tip": "Bütün pulları toplamak için gereken adım" }, `${pips(g, i)} adım`)];
  const say = (g, { myTurn: turn, name }) => turn ? g.left.length ? `${diceName(g.dice)}: pulunu oyna` : "Sıra sende, zar at" : `${name(g.turn)} ${g.left.length ? "oynuyor" : "zar atacak"}`;
  return { el, update, side, say, chip: g => [g.options?.minutes && `${g.options.minutes} dk`, (g.target || g.options?.target) > 1 && `${g.target || g.options.target} sayıya`].filter(Boolean).join(" · ") || null };
}
