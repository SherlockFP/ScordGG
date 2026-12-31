// Çiz Bakalım tuvali. Çizen de izleyen de aynı komut dizisini aynı sırayla işler; tuval her ekranda 1000×750'dir.
// Komutlar: ["s",renk,kalınlık,x,y,…] çizgi · ["p",x,y,…] sürdür · ["f",renk,x,y] doldur · ["u"] geri al · ["c"] temizle
import { h, iconButton } from "../ui.js";

const W = 1000, H = 750, FLUSH = 120; // ms; saniyede 12 olaylık sunucu sınırının altında kalır
export const COLORS = [["#17181c", "Siyah"], ["#8b8f98", "Gri"], ["#ffffff", "Beyaz"], ["#8a5630", "Kahverengi"], ["#e5383b", "Kırmızı"], ["#f58634", "Turuncu"],
  ["#ffd23f", "Sarı"], ["#2fa84f", "Yeşil"], ["#38b6ff", "Açık mavi"], ["#3448d6", "Mavi"], ["#9446d8", "Mor"], ["#ff7ab6", "Pembe"]];
const BRUSHES = [6, 14, 30, 60], WHITE = 2;
const rgb = COLORS.map(([c]) => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)));

export function paintBoard({ onops }) {
  const canvas = h("canvas.paint", { width: W, height: H, role: "img", "aria-label": "Çizim tuvali" }), g = canvas.getContext("2d", { willReadFrequently: true });
  let history = [], editable = false, color = 0, size = 1, mode = "brush", out = [], count = 0, last = null, raf = 0, queue = [];
  g.lineCap = g.lineJoin = "round";

  // ── Çizim ──
  const clear = () => { g.fillStyle = "#fff"; g.fillRect(0, 0, W, H); };
  /** Çizginin `from` noktasından sonrasını boyar; tek nokta yuvarlak leke olur. */
  function stroke(op, from = 0) {
    g.strokeStyle = COLORS[op[1]][0]; g.lineWidth = BRUSHES[op[2]];
    g.beginPath(); g.moveTo(op[3 + from], op[4 + from]);
    if (op.length === 5 + from) g.lineTo(op[3 + from], op[4 + from]);
    for (let i = 5 + from; i < op.length; i += 2) g.lineTo(op[i], op[i + 1]);
    g.stroke();
  }
  /** Tarama çizgisi doldurma. Kenar yumuşatmasının ara tonları da boyansın diye renkte pay bırakılır. */
  function flood(c, x, y) {
    const img = g.getImageData(0, 0, W, H), d = img.data, at = (Math.min(y, H - 1) * W + Math.min(x, W - 1)) * 4, [r, gr, b] = [d[at], d[at + 1], d[at + 2]], [R, G, B] = rgb[c];
    if (r === R && gr === G && b === B) return;
    const done = new Uint8Array(W * H), same = i => !done[i] && Math.abs(d[i * 4] - r) + Math.abs(d[i * 4 + 1] - gr) + Math.abs(d[i * 4 + 2] - b) < 130, stack = [at / 4];
    while (stack.length) {
      let i = stack.pop(); if (!same(i)) continue;
      const row = i - i % W; while (i > row && same(i - 1)) i--;
      let up = false, down = false;
      for (; i < row + W && same(i); i++) {
        done[i] = 1; d[i * 4] = R; d[i * 4 + 1] = G; d[i * 4 + 2] = B;
        if (i >= W) { const s = same(i - W); if (s && !up) stack.push(i - W); up = s; }
        if (i < W * (H - 1)) { const s = same(i + W); if (s && !down) stack.push(i + W); down = s; }
      }
    }
    g.putImageData(img, 0, 0);
  }
  const paint = op => op[0] === "s" ? stroke(op) : flood(...op.slice(1));
  function run(op) {
    const [k] = op, top = history.at(-1);
    if (k === "c") { history = []; clear(); }
    else if (k === "u") { if (history.pop()) { clear(); history.forEach(paint); } }
    else if (k === "p") { if (top?.[0] === "s") { const from = top.length - 5; top.push(...op.slice(1)); stroke(top, from); } }
    else { history.push([...op]); paint(op); }
  }
  /** Gelen toplu komutlar bir sonraki topluluk gelene dek kareye yayılır: çizgi sıçramadan akar. */
  function tick() {
    for (let n = Math.ceil(queue.length / 7); n > 0; n--) run(queue.shift());
    raf = queue.length ? requestAnimationFrame(tick) : 0;
  }
  function apply(ops) {
    for (const op of ops) {
      const head = op[0] === "s" ? 5 : op[0] === "p" ? 3 : op.length;
      queue.push(op.slice(0, head));
      for (let i = head; i < op.length; i += 2) queue.push(["p", op[i], op[i + 1]]);
    }
    if (document.hidden) { while (queue.length) run(queue.shift()); } else raf ||= requestAnimationFrame(tick);
  }
  function reset(ops = []) { cancelAnimationFrame(raf); raf = 0; queue = []; out = []; count = 0; last = null; run(["c"]); ops.forEach(run); }

  // ── Fırça ──
  const flush = () => { if (out.length) onops(out); out = []; count = 0; };
  const timer = setInterval(flush, FLUSH);
  function act(op) {
    run(op);
    const top = out.at(-1);
    if (op[0] === "p" && (top?.[0] === "s" || top?.[0] === "p")) top.push(...op.slice(1)); else out.push([...op]);
    if (++count >= 200 || out.length >= 30) flush();
  }
  const spot = e => { const r = canvas.getBoundingClientRect(); return [Math.round(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * W), Math.round(Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)) * H)]; };
  canvas.onpointerdown = e => {
    if (!editable || e.button || !e.isPrimary) return;
    e.preventDefault(); canvas.setPointerCapture(e.pointerId);
    const p = spot(e);
    if (mode === "fill") return act(["f", color, ...p]);
    last = p; act(["s", mode === "eraser" ? WHITE : color, size, ...p]);
  };
  canvas.onpointermove = e => {
    if (!last || !e.isPrimary) return;
    for (const c of e.getCoalescedEvents?.() || [e]) { const p = spot(c); if (Math.hypot(p[0] - last[0], p[1] - last[1]) >= 3) { last = p; act(["p", ...p]); } }
  };
  canvas.onpointerup = canvas.onpointercancel = () => { last = null; };
  const undo = () => { if (editable && history.length && !last) act(["u"]); };
  const key = e => { if (editable && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); undo(); } };
  document.addEventListener("keydown", key);

  // ── Araç çubuğu ──
  const swatches = h("div.paint-colors", { role: "radiogroup", "aria-label": "Renk" }, COLORS.map(([c, name], i) => h("button", { type: "button", role: "radio", "aria-label": name, style: { "--c": c }, onclick: () => { color = i; if (mode === "eraser") mode = "brush"; mark(); } })));
  const sizes = h("div.paint-sizes", { role: "radiogroup", "aria-label": "Kalınlık" }, BRUSHES.map((b, i) => h("button", { type: "button", role: "radio", "aria-label": ["İnce", "Orta", "Kalın", "Çok kalın"][i], onclick: () => { size = i; if (mode === "fill") mode = "brush"; mark(); } }, h("i", { style: { "--b": `${5 + i * 5}px` } }))));
  const modes = [["brush", "brush", "Fırça"], ["fill", "paint-bucket", "Alanı doldur"], ["eraser", "eraser", "Silgi"]].map(([m, ic, label]) => iconButton(ic, label, () => { mode = m; mark(); }, { dataset: { mode: m } }));
  const tools = h("div.paint-tools", { role: "toolbar", "aria-label": "Çizim araçları" }, swatches, sizes, h("div.row", null, modes, iconButton("undo-2", "Geri al (Ctrl+Z)", undo), iconButton("trash-2", "Tuvali temizle", () => { if (history.length) act(["c"]); })));
  function mark() {
    [...swatches.children].forEach((b, i) => b.setAttribute("aria-checked", String(i === color && mode !== "eraser")));
    [...sizes.children].forEach((b, i) => b.setAttribute("aria-checked", String(i === size && mode !== "fill")));
    modes.forEach(b => b.setAttribute("aria-pressed", String(b.dataset.mode === mode)));
    canvas.dataset.mode = mode;
  }
  mark(); clear();

  return {
    canvas, tools, apply, reset,
    setEditable(v) { if (editable && !v) { last = null; flush(); } editable = v; canvas.classList.toggle("on", v); },
    destroy() { clearInterval(timer); cancelAnimationFrame(raf); document.removeEventListener("keydown", key); },
  };
}
