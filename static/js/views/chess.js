// Satranç tahtası: çizim, sürükleme, dokunma, klavye. Kural bilmez; yapılabilecek hamleler sunucudan (meta.legal) gelir.
import { h } from "../ui.js";
import { animate } from "../motion.js";
import { play } from "../sfx.js";
import { dragger } from "./tables.js";

const NAMES = { k: "şah", q: "vezir", r: "kale", b: "fil", n: "at", p: "piyon" }, WORTH = { q: 9, r: 5, b: 3, n: 3, p: 1 }, START = { q: 1, r: 2, b: 2, n: 2, p: 8 };
const TR = { K: "Ş", Q: "V", R: "K", B: "F", N: "A" };
/** SAN gösterimi Türkçe taş harfleriyle: Nf3 → Af3. PGN'de İngilizce kalır. */
export const turkish = san => san.replace(/[KQRBN]/g, c => TR[c]);
const BASE = "M12.5 33h20a2.4 2.4 0 0 1 2.4 2.4V38.5H10.1v-3.1A2.4 2.4 0 0 1 12.5 33z";
// Taş başına: gövde parçaları, sonra iç çizgiler. 45×45 kutu.
const SHAPES = {
  p: [["M22.5 20c5.6 0 5 8.4 8.3 13h-16.6c3.3-4.6 2.7-13 8.3-13z", "M22.5 8.7a5.7 5.7 0 1 1 0 11.4a5.7 5.7 0 1 1 0-11.4z", "M16.8 19.3h11.4a1.3 1.3 0 0 1 0 2.7H16.8a1.3 1.3 0 0 1 0-2.7z"], []],
  r: [["M16.7 19h11.6l1.7 14H15z", "M12.3 8.5h4.6v3.3h3.4V8.5h4.4v3.3h3.4V8.5h4.6v7.7l-3.2 3.3H15.5l-3.2-3.3z"], ["M15.5 19.5h14", "M15.6 29h13.8"]],
  n: [["M14.8 33c-.3-7 5.4-9.3 6.3-14.2-2.6 1-4.3 3.9-7.6 4.7-1.9.4-3.6-1.3-3-3.3.9-3.1 4.1-5 5.3-8.4l-.5-4.7 5 2.4c8.3.3 12.9 7.3 12.3 16.5-.2 3-.8 5-.9 7z"], ["M24.3 12.8c4 2.7 5.6 8 4.9 14.2", "M12.8 20.6l.9-.7"]],
  b: [["M22.5 10.8c5.1 4 7.3 7.6 7.3 11.2 0 3.3-2.2 5.3-4.2 6.3h-6.2c-2-1-4.2-3-4.2-6.3 0-3.6 2.2-7.2 7.3-11.2z", "M17.3 28.3h10.4L29.5 33h-14z", "M22.5 6.3a2.5 2.5 0 1 1 0 5a2.5 2.5 0 1 1 0-5z"], ["M22.5 16v7", "M19.4 19h6.2"]],
  q: [["M10.7 14.8l5.3 7.6 2.7-10.8 3.8 9.6 3.8-9.6L29 22.4l5.3-7.6-3.7 14.7H14.4z", "M14.4 29.5h16.2L31.5 33h-18z", "M10.7 11.7a2.1 2.1 0 1 1 0 4.2a2.1 2.1 0 1 1 0-4.2z", "M18.7 8.5a2.1 2.1 0 1 1 0 4.2a2.1 2.1 0 1 1 0-4.2z", "M26.3 8.5a2.1 2.1 0 1 1 0 4.2a2.1 2.1 0 1 1 0-4.2z", "M34.3 11.7a2.1 2.1 0 1 1 0 4.2a2.1 2.1 0 1 1 0-4.2z"], ["M15 26.3h15"]],
  k: [["M22.5 14.3c2.3 0 3.7 1.7 3.5 4 3.2-2.3 8.9-1.7 8.9 3.1 0 3.3-3.3 5.3-4.8 8.1H14.9c-1.5-2.8-4.8-4.8-4.8-8.1 0-4.8 5.7-5.4 8.9-3.1-.2-2.3 1.2-4 3.5-4z", "M14.4 29.5h16.2L31.5 33h-18z", "M21 5.2h3v2.6h2.6v2.9H24v3.8h-3v-3.8h-2.6V7.8H21z"], ["M22.5 20v6", "M15 26.3h15"]],
};
const svg = (tag, attrs, ...kids) => { const el = document.createElementNS("http://www.w3.org/2000/svg", tag); for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v); el.append(...kids); return el; };
export function piece(ch) {
  const [body, lines] = SHAPES[ch.toLowerCase()], white = ch !== ch.toLowerCase();
  return svg("svg", { viewBox: "0 0 45 45", class: `ch-art ${white ? "w" : "b"}`, "aria-hidden": "true" }, ...[...body, BASE].map(d => svg("path", { d })), ...lines.map(d => svg("path", { d, class: "in" })), ...(ch.toLowerCase() === "n" ? [svg("circle", { cx: 18.7, cy: 14.8, r: 1.3, class: "eye" })] : []));
}
export const cellsOf = fen => [...fen.split(" ")[0].replaceAll("/", "")].flatMap(c => +c ? Array(+c).fill("") : [c]);
const square = i => "abcdefgh"[i % 8] + (8 - (i >> 3)), index = s => (8 - +s[1]) * 8 + "abcdefgh".indexOf(s[0]);

/** Standart PGN; ad ve tarih başlıklarıyla. */
export function pgn(g, [white, black], at) {
  const result = g.state !== "done" ? "*" : g.winner === "draw" ? "1/2-1/2" : g.winner === g.players[0] ? "1-0" : "0-1", d = new Date(at), two = n => String(n).padStart(2, "0"), tag = (k, v) => `[${k} "${String(v).replace(/[\\"]/g, "\\$&")}"]`;
  const moves = g.san.map((s, i) => i % 2 ? s : `${i / 2 + 1}. ${s}`), lines = [""];
  for (const w of [...moves, result]) { if (lines.at(-1) && (lines.at(-1) + w).length > 78) lines.push(w); else lines[lines.length - 1] += (lines.at(-1) && " ") + w; }
  return [tag("Event", "SCORD"), tag("Site", "SCORD"), tag("Date", `${d.getFullYear()}.${two(d.getMonth() + 1)}.${two(d.getDate())}`), tag("Round", "-"), tag("White", white), tag("Black", black), tag("Result", result), tag("TimeControl", g.options?.minutes ? g.options.minutes * 60 : "-"), "", ...lines, ""].join("\n");
}

export function chess({ act }) {
  const squares = Array.from({ length: 64 }, (_, i) => h("button.ch-sq", { type: "button", role: "gridcell", tabIndex: -1, dataset: { sq: i }, class: (i + (i >> 3)) % 2 ? "dark" : "light" }));
  const grid = h("div.ch-grid", { role: "grid", "aria-label": "Satranç tahtası. Ok tuşlarıyla gez, Enter ile seç." }, [0, 1, 2, 3, 4, 5, 6, 7].map(r => h("div", { role: "row" }, squares.slice(r * 8, r * 8 + 8))));
  const layer = h("div.ch-layer", { "aria-hidden": "true" }), el = h("div.ch-board", null, grid, layer);
  const men = new Map(); // kare → {el, ch}
  let g = null, me = -1, myTurn = false, flip = false, from = -1, cursor = 60, chooser = null;
  const at = i => flip ? 63 - i : i, spot = i => `translate(${at(i) % 8 * 100}%, ${(at(i) >> 3) * 100}%)`;
  const targets = a => myTurn ? g.legal.filter(m => index(m) === a) : [];

  function put(i, ch) { const p = { ch, el: h("i.ch-man", { style: { transform: spot(i) } }, piece(ch)) }; men.set(i, p); layer.append(p.el); return p; }
  /** start: bırakıldığı yer (sürüklemeden sonra oradan süzülür). */
  function shift(a, b, start) {
    const p = men.get(a), was = p.el.style.transform; men.delete(a);
    const gone = men.get(b); men.set(b, p); p.el.style.transform = spot(b);
    if (gone) { const m = animate(gone.el, [{ opacity: 1 }, { opacity: 0, transform: `${spot(b)} scale(.6)` }], { duration: 200 }); if (m) m.onfinish = () => gone.el.remove(); else gone.el.remove(); }
    let first = was;
    if (start) { const box = p.el.getBoundingClientRect(), z = p.el.currentCSSZoom || 1; first = `translate(${(start.left - box.left) / z}px, ${(start.top - box.top) / z}px) ${spot(b)}`; }
    p.el.classList.add("moving"); const m = animate(p.el, [{ transform: first }, { transform: spot(b) }], { duration: start ? 120 : 260 });
    if (m) m.onfinish = m.oncancel = () => p.el.classList.remove("moving"); else p.el.classList.remove("moving");
  }
  /** Tahtayı istenen dizilişe getirir: aynı taş boşalan kareden dolan kareye kayar. */
  function sync(cells, last) {
    const need = [], spare = [];
    if (last) { const [a, b] = [index(last), index(last.slice(2))], p = men.get(a); if (p && cells[b] && !cells[a] && men.get(b)?.ch !== cells[b]) { shift(a, b); if (p.ch !== cells[b]) { p.ch = cells[b]; p.el.replaceChildren(piece(p.ch)); } } }
    for (let i = 0; i < 64; i++) { const p = men.get(i); if ((p?.ch || "") === cells[i]) continue; if (p) spare.push(i); if (cells[i]) need.push(i); }
    for (const b of need) { const k = spare.findIndex(a => men.get(a)?.ch === cells[b] && a !== b); if (k >= 0) { const [a] = spare.splice(k, 1); const i = spare.indexOf(b); if (i >= 0) spare.splice(i, 1); shift(a, b); } }
    for (const a of spare) { men.get(a)?.el.remove(); men.delete(a); }
    for (const b of need) if (men.get(b)?.ch !== cells[b]) { men.get(b)?.el.remove(); put(b, cells[b]); }
  }

  function paint() {
    const goal = new Set(targets(from).map(m => index(m.slice(2)))), last = g.moves.at(-1), marks = last ? [index(last), index(last.slice(2))] : [];
    const king = g.check ? cellsOf(g.fen).indexOf(g.fen.split(" ")[1] === "w" ? "K" : "k") : -1, can = new Set(myTurn ? g.legal.map(index) : []);
    squares.forEach((b, i) => {
      const p = men.get(i);
      b.classList.toggle("sel", i === from); b.classList.toggle("go", goal.has(i)); b.classList.toggle("take", goal.has(i) && !!p); b.classList.toggle("last", marks.includes(i)); b.classList.toggle("check", i === king); b.classList.toggle("mov", can.has(i));
      b.tabIndex = i === cursor ? 0 : -1;
      b.setAttribute("aria-label", `${square(i)}${p ? `, ${p.ch === p.ch.toLowerCase() ? "siyah" : "beyaz"} ${NAMES[p.ch.toLowerCase()]}` : ""}${goal.has(i) ? ", gidilebilir" : ""}`);
      b.setAttribute("aria-selected", String(i === from));
      b.dataset.file = at(i) >> 3 === 7 ? square(i)[0] : ""; b.dataset.rank = at(i) % 8 === 0 ? square(i)[1] : "";
    });
  }
  const pick = i => { closeChooser(); from = i; paint(); };

  function go(b, start) {
    const list = targets(from).filter(m => index(m.slice(2)) === b), a = from; if (!list.length) return false;
    if (list.length > 1) { choose(a, b, list); return true; }
    send(list[0], start); return true;
  }
  function send(m, start) {
    const a = index(m), b = index(m.slice(2)), took = men.has(b);
    from = -1; closeChooser(); shift(a, b, start); myTurn = false; paint(); play(took ? "capture" : "place");
    act(m);
  }
  const closeChooser = () => { chooser?.remove(); chooser = null; };
  function choose(a, b, list) {
    closeChooser();
    chooser = h("div.ch-choose", { role: "group", "aria-label": "Piyon ne olsun?", class: at(b) >> 3 === 0 ? "" : "low", style: { "--col": Math.min(at(b) % 8, 4) }, onkeydown: e => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); pick(-1); squares[a].focus(); } } },
      list.map(m => h("button", { type: "button", "aria-label": NAMES[m[4]], "data-tip": NAMES[m[4]], onclick: () => send(m) }, piece(me ? m[4] : m[4].toUpperCase()))));
    el.append(chooser); chooser.firstChild.focus();
  }

  const squareAt = (x, y) => { const r = grid.getBoundingClientRect(), c = Math.floor((x - r.left) / r.width * 8), w = Math.floor((y - r.top) / r.height * 8); return c < 0 || c > 7 || w < 0 || w > 7 ? -1 : at(w * 8 + c); };
  let fresh = false;
  dragger(grid, {
    start(e) {
      const i = squareAt(e.clientX, e.clientY); if (chooser) pick(-1);
      if (!myTurn || i < 0) return null;
      if (from >= 0 && from !== i && targets(from).some(m => index(m.slice(2)) === i)) return null; // dokunarak hamle: click karşılar
      if (!targets(i).length) { if (from >= 0) pick(-1); return null; }
      fresh = from !== i; cursor = i; pick(i); return men.get(i).el;
    },
    drop(x, y, moved, start) { const i = squareAt(x, y); if (moved) { if (i === from || !go(i, start)) { if (start && i !== from) glideBack(start); } } else if (!fresh) pick(-1); },
  });
  const glideBack = start => { const p = men.get(from), box = p?.el.getBoundingClientRect(), z = p?.el.currentCSSZoom || 1; if (p) animate(p.el, [{ transform: `translate(${(start.left - box.left) / z}px, ${(start.top - box.top) / z}px) ${spot(from)}` }, { transform: spot(from) }], { duration: 180 }); };
  grid.addEventListener("click", e => {
    const i = +e.target.closest(".ch-sq")?.dataset.sq; if (Number.isNaN(i) || !myTurn || chooser) return;
    if (from >= 0 && from !== i && go(i)) return;
    if (e.detail === 0) { if (targets(i).length && i !== from) pick(i); else pick(-1); } // klavye: fareninki start() içinde
  });
  grid.addEventListener("keydown", e => {
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (e.key === "Escape" && from >= 0) { e.preventDefault(); e.stopPropagation(); return pick(-1); }
    if (!step || e.altKey || e.ctrlKey || e.metaKey) return;
    e.preventDefault(); e.stopPropagation();
    const v = at(+e.target.dataset.sq), x = v % 8 + step[0], y = (v >> 3) + step[1]; if (x < 0 || x > 7 || y < 0 || y > 7) return;
    squares[cursor].tabIndex = -1; cursor = at(y * 8 + x); squares[cursor].tabIndex = 0; squares[cursor].focus();
  });

  function update(next, old, c) {
    me = c.mine; myTurn = c.myTurn && (next.legal || []).length > 0; from = -1; closeChooser();
    const turned = flip !== (me === 1); flip = me === 1;
    g = next.fen ? next : { ...next, fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w - - 0 1", moves: [], legal: [], san: [] }; // rakip beklenirken
    if (turned) { for (const s of flip ? [...squares].reverse() : squares) s.parentElement.append(s); if (flip) grid.append(...[...grid.children].reverse()); else grid.append(...[...grid.children].sort((x, y) => x.firstChild.dataset.sq - y.firstChild.dataset.sq)); for (const [i, p] of men) p.el.style.transform = spot(i); if (!old) cursor = flip ? 4 : 60; }
    const fresh = old?.moves && g.moves.length > old.moves.length, mover = fresh && g.moves.length % 2 ? 0 : 1;
    const before = men.size; sync(cellsOf(g.fen), fresh ? g.moves.at(-1) : null); paint();
    if (fresh && me >= 0) { if (g.check && g.state === "playing") play("check"); else if (mover !== me) play(men.size < before ? "capture" : "place"); }
    el.classList.toggle("lost", g.reason === "mat"); el.classList.toggle("mine", myTurn);
  }
  /** Aldığı taşlar ve taş üstünlüğü. */
  function side(g, i) {
    if (!g.fen) return i ? "Siyah" : "Beyaz";
    const cells = cellsOf(g.fen), left = k => cells.filter(c => c === k).length, lost = (k, white) => Math.max(0, START[k] - left(white ? k.toUpperCase() : k));
    const sum = white => Object.keys(WORTH).reduce((n, k) => n + left(white ? k.toUpperCase() : k) * WORTH[k], 0), lead = (sum(true) - sum(false)) * (i ? -1 : 1);
    const taken = ["p", "n", "b", "r", "q"].flatMap(k => Array(lost(k, i === 1)).fill(i ? k.toUpperCase() : k));
    return taken.length || lead > 0 ? h("span.ch-taken", { "aria-label": `Aldığı taşlar: ${taken.map(c => NAMES[c.toLowerCase()]).join(", ") || "yok"}` }, taken.map(piece), lead > 0 && h("b", null, `+${lead}`)) : i ? "Siyah" : "Beyaz";
  }
  const moves = g => g.san?.length ? Array.from({ length: Math.ceil(g.san.length / 2) }, (_, i) => h("li", null, h("small", null, `${i + 1}.`), ...[0, 1].map(k => h("span", { class: i * 2 + k === g.san.length - 1 ? "now" : "" }, g.san[i * 2 + k] ? turkish(g.san[i * 2 + k]) : "")))) : h("li.muted", null, "Hamleler burada birikir");
  const say = (g, { myTurn: turn, name }) => { const last = g.san?.at(-1), who = turn ? "Sıra sende" : `${name(g.turn)} düşünüyor`; return g.check ? `Şah! ${who}` : last ? `${who} · ${turkish(last)}` : who; };
  return { el, update, side, moves, say, chip: g => g.options?.minutes ? `${g.options.minutes} dk` : null };
}
