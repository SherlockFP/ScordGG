// Göndermeden önce görsel düzenleme: kırp, çiz, gizle. Gizlenen yer piksellerin kendisinde yok edilir, üstü örtülmez.
import { h, icon, modal, segmented, toast } from "../ui.js";

const MAX = 4096, COLORS = ["#ef4444", "#f59e0b", "#22c55e", "#3b82f6", "#ffffff", "#000000"];
const canvasOf = (w, hgt) => Object.assign(document.createElement("canvas"), { width: w, height: hgt });
const copyOf = c => { const n = canvasOf(c.width, c.height); n.getContext("2d").drawImage(c, 0, 0); return n; };

/** Bölgeyi iri karelere indirger: küçültülen ortalama dışında hiçbir iz kalmaz. */
export function pixelate(c, x, y, w, hgt) {
  const block = Math.max(14, Math.round(Math.max(c.width, c.height) / 60)), g = c.getContext("2d");
  x = Math.max(0, Math.floor(x)); y = Math.max(0, Math.floor(y)); w = Math.min(c.width - x, Math.ceil(w)); hgt = Math.min(c.height - y, Math.ceil(hgt)); if (w < 1 || hgt < 1) return;
  const data = g.getImageData(x, y, w, hgt), d = data.data;
  for (let by = 0; by < hgt; by += block) for (let bx = 0; bx < w; bx += block) {
    const sum = [0, 0, 0, 0], x2 = Math.min(w, bx + block), y2 = Math.min(hgt, by + block), n = (x2 - bx) * (y2 - by);
    for (let j = by; j < y2; j++) for (let i = bx; i < x2; i++) for (let k = 0; k < 4; k++) sum[k] += d[(j * w + i) * 4 + k];
    for (let k = 0; k < 4; k++) sum[k] = Math.round(sum[k] / n / 16) * 16; // renk de yuvarlanır: küçük yazı ortalamadan geri çıkarılamasın
    for (let j = by; j < y2; j++) for (let i = bx; i < x2; i++) d.set(sum, (j * w + i) * 4);
  }
  g.putImageData(data, x, y);
}

/** → yeni File ya da vazgeçilirse null. */
export async function editImage(file) {
  const img = await createImageBitmap(file).catch(() => null);
  if (!img) { toast("Bu görsel düzenlenemiyor.", { kind: "error" }); return null; }
  const k = Math.min(1, MAX / Math.max(img.width, img.height));
  let pic = canvasOf(Math.round(img.width * k), Math.round(img.height * k)); pic.getContext("2d").drawImage(img, 0, 0, pic.width, pic.height); img.close();
  let tool = "gizle", color = COLORS[0], drag = null, sel = null, result = null; const past = [], future = [];
  const view = h("canvas.ie-canvas", { tabIndex: 0, role: "img" }), stage = h("div.ie-stage", null, view), hint = h("small", { role: "status" });
  const push = () => { past.push(copyOf(pic)); if (past.length > 20) past.shift(); future.length = 0; };
  const HINT = { gizle: "Gizlemek istediğin yeri çerçeve içine al. Gizlenen yer gönderilen dosyada geri getirilemez.", ciz: "Üzerine çiz.", kirp: "Kalacak bölümü çerçeve içine al, sonra Seçimi kırp'a bas." };
  function draw() {
    if (view.width !== pic.width) view.width = pic.width; if (view.height !== pic.height) view.height = pic.height;
    const g = view.getContext("2d"), line = Math.max(2, pic.width / 400); g.clearRect(0, 0, view.width, view.height); g.drawImage(pic, 0, 0);
    if (sel) {
      if (tool === "kirp") { g.fillStyle = "#0009"; g.beginPath(); g.rect(0, 0, view.width, view.height); g.rect(sel.x, sel.y, sel.w, sel.h); g.fill("evenodd"); }
      g.lineWidth = line; g.strokeStyle = "#fff"; g.strokeRect(sel.x, sel.y, sel.w, sel.h); g.setLineDash([line * 4, line * 4]); g.strokeStyle = "#000"; g.strokeRect(sel.x, sel.y, sel.w, sel.h); g.setLineDash([]);
    }
    undo.disabled = !past.length; redo.disabled = !future.length; cut.hidden = tool !== "kirp"; cut.disabled = !(sel?.w > 8 && sel?.h > 8); pens.hidden = tool !== "ciz"; hint.textContent = HINT[tool];
    view.setAttribute("aria-label", `Görsel, ${pic.width}×${pic.height} piksel. Çerçeve için ok tuşları, boyut için Shift ile ok, uygulamak için Enter.`);
  }
  const at = e => { const r = view.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width * pic.width, y: (e.clientY - r.top) / r.height * pic.height }; };
  const box = (a, b) => { const c = v => Math.max(0, Math.min(pic.width, v)), d = v => Math.max(0, Math.min(pic.height, v)), x = c(Math.min(a.x, b.x)), y = d(Math.min(a.y, b.y)); return { x, y, w: c(Math.max(a.x, b.x)) - x, h: d(Math.max(a.y, b.y)) - y }; };
  const hide = () => { if (!(sel?.w > 3 && sel?.h > 3)) return; push(); pixelate(pic, sel.x, sel.y, sel.w, sel.h); sel = null; draw(); };
  const crop = () => { if (cut.disabled) return; push(); const c = canvasOf(Math.round(sel.w), Math.round(sel.h)); c.getContext("2d").drawImage(pic, sel.x, sel.y, sel.w, sel.h, 0, 0, c.width, c.height); pic = c; sel = null; draw(); };
  view.onpointerdown = e => {
    if (e.button) return; view.setPointerCapture(e.pointerId); drag = at(e);
    if (tool !== "ciz") { sel = { ...drag, w: 0, h: 0 }; return draw(); }
    push(); const g = pic.getContext("2d"); g.strokeStyle = color; g.lineWidth = Math.max(3, pic.width / 160); g.lineCap = g.lineJoin = "round"; g.beginPath(); g.moveTo(drag.x, drag.y); g.lineTo(drag.x + .1, drag.y); g.stroke(); draw();
  };
  view.onpointermove = e => {
    if (!drag) return;
    if (tool === "ciz") { const g = pic.getContext("2d"); for (const p of e.getCoalescedEvents?.() || [e]) { const q = at(p); g.beginPath(); g.moveTo(drag.x, drag.y); g.lineTo(q.x, q.y); g.stroke(); drag = q; } } else sel = box(drag, at(e));
    draw();
  };
  view.onpointerup = view.onpointercancel = () => { if (!drag) return; drag = null; if (tool === "gizle") hide(); else draw(); };
  view.onkeydown = e => {
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key], n = Math.max(4, pic.width / 50);
    if (d && tool !== "ciz") { e.preventDefault(); sel ||= { x: pic.width * .35, y: pic.height * .35, w: pic.width * .3, h: pic.height * .3 }; if (e.shiftKey) { sel.w = Math.max(8, Math.min(pic.width - sel.x, sel.w + d[0] * n)); sel.h = Math.max(8, Math.min(pic.height - sel.y, sel.h + d[1] * n)); } else { sel.x = Math.max(0, Math.min(pic.width - sel.w, sel.x + d[0] * n)); sel.y = Math.max(0, Math.min(pic.height - sel.h, sel.y + d[1] * n)); } draw(); }
    else if (e.key === "Enter" && sel) { e.preventDefault(); tool === "kirp" ? crop() : hide(); }
  };
  const swap = (from, to) => { if (!from.length) return; to.push(pic); pic = from.pop(); sel = null; draw(); };
  const tip = (ic, label, run) => h("button.icon-btn", { type: "button", "aria-label": label, "data-tip": label, onclick: run }, icon(ic));
  const undo = tip("undo-2", "Geri al", () => swap(past, future)), redo = tip("redo-2", "Yinele", () => swap(future, past)), cut = h("button.btn.small.soft", { type: "button", onclick: crop }, icon("check", 16), "Seçimi kırp");
  const pens = h("div.ie-pens", { role: "radiogroup", "aria-label": "Kalem rengi" }, COLORS.map((c, i) => h("button", { type: "button", role: "radio", "aria-checked": String(c === color), "aria-label": ["Kırmızı", "Turuncu", "Yeşil", "Mavi", "Beyaz", "Siyah"][i], style: { "--sw": c }, onclick: e => { color = c; for (const b of pens.children) b.setAttribute("aria-checked", String(b === e.currentTarget)); } })));
  return new Promise(resolve => {
    const m = modal({ title: "Görseli düzenle", size: "large image-edit", body: [h("div.ie-bar", null, segmented([["gizle", "Gizle", "grid-3x3"], ["ciz", "Çiz", "pen-line"], ["kirp", "Kırp", "crop"]], tool, v => { tool = v; sel = null; draw(); }, "Araç"), pens, cut, h("span.grow"), undo, redo), stage, hint], onclose: () => resolve(result),
      actions: [{ label: "Vazgeç" }, { label: "Uygula", kind: "primary", run: async () => {
        if (!past.length) return;
        const type = file.type === "image/png" ? "image/png" : "image/webp", blob = await new Promise(r => pic.toBlob(r, type, .92)); if (!blob) throw new Error("Görsel işlenemedi.");
        result = new File([blob], `${file.name.replace(/\.\w+$/, "")}.${blob.type.split("/")[1]}`, { type: blob.type });
      } }] });
    m.el.addEventListener("keydown", e => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); e.shiftKey ? swap(future, past) : swap(past, future); } });
    draw(); view.focus({ preventScroll: true });
  });
}
