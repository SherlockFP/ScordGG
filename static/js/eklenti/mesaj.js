// Mesajların üstünde çalışan eklentiler.
import * as api from "../api.js";
import { S, channel, channelName, display, emit, named, on, user } from "../store.js";
import { avatar, copy, fill, fullTime, h, icon, modal, oops, toast } from "../ui.js";
import { goMessage } from "../views/chat.js";
import { messageEl } from "../views/message.js";
import { plain } from "../format.js";
import { hook } from "../kanca.js";

const redraw = () => emit("prefs", "embeds"); // açık sohbet içeriğini baştan çizer
const sid = m => channel(m.channel_id)?.server_id;
const who = m => named(display(m.author, sid(m)));

// ── Mesaj bağlantısı önizlemesi ──
const LINK = new RegExp(`${location.origin.replaceAll(".", "\\.")}/#/k/(\\d+)/(\\d+)`, "g");
export function mesajKarti() {
  const asked = new Map(), ask = (c, id) => { // kanal:mesaj → istek
    const key = `${c}:${id}`; if (!asked.has(key)) { asked.set(key, api.get(`/channels/${c}/messages`, { around: id, limit: 1 }).then(r => r.messages.find(m => m.id === id))); if (asked.size > 100) asked.delete(asked.keys().next().value); }
    return asked.get(key);
  };
  const off = hook("content", el => {
    if (el.isPreview || el.m.kind !== "text" || !el.m.content.includes("/#/k/")) return;
    const seen = new Set();
    for (const [, c, id] of [...el.m.content.matchAll(LINK)].slice(0, 2)) {
      if (seen.has(id)) continue; seen.add(id);
      const ch = channel(+c), box = h("div.msg-link-card", { role: "link", tabIndex: 0, "aria-label": "Bağlantıdaki mesaja git" }, h("small", null, icon("message-square-text", 14), "Mesaj yükleniyor…")), go = () => goMessage(+c, +id);
      el.content.append(box);
      if (!ch) { box.removeAttribute("role"); fill(box, h("small", null, icon("lock", 14), "Erişimin olmayan bir sohbetteki mesaj")); continue; }
      box.onclick = e => { if (!e.target.closest("button, a, video, .wave")) go(); }; box.onkeydown = e => { if (e.key === "Enter" && e.target === box) go(); };
      const s = S.servers.get(ch.server_id);
      ask(+c, +id).then(m => fill(box, h("small", null, icon(m ? "message-square-text" : "trash-2", 14), m ? `${s ? `#${ch.name}, ${s.name}` : channelName(ch)}` : "Bu mesaj silinmiş"), m && messageEl(m, { preview: true })))
        .catch(e => { asked.delete(`${c}:${id}`); fill(box, h("small", null, icon("triangle-alert", 14), `Önizleme açılamadı. ${e.message}`)); });
    }
  }), stale = on("message_update message_delete", d => asked.delete(`${d.channel_id}:${d.id}`));
  redraw(); return () => { off(); stale(); redraw(); };
}

// ── Tepki verenlerin yüzleri ──
export function tepkiYuzleri() {
  const off = hook("reactions", el => el.reacts.querySelectorAll(".reaction").forEach(b => {
    b.querySelector(".rx-faces")?.remove(); const known = (el.m.reactions.find(r => r.emoji === b.dataset.emoji)?.users || []).filter(id => S.users.has(id)).slice(-4);
    if (known.length) b.lastChild.before(h("span.rx-faces", { "aria-hidden": "true" }, known.map(id => avatar(user(id), 16))));
  }));
  redraw(); return () => { off(); redraw(); };
}

/** Hepsi açık gelen spoiler'lar. */
export function spoilerAc() {
  const off = hook("content", el => el.content.querySelectorAll(".spoiler").forEach(s => s.classList.add("shown")));
  redraw(); return () => { off(); redraw(); };
}

// ── Menü satırları ──
export const topluKopya = () => hook("menu", (m, el) => {
  if (m.kind !== "text" || !m.content) return;
  const run = [el], near = (e, dir) => { let n = e[dir]; while (n && !n.m) n = n[dir]; return n; }, mine = e => e?.m?.kind === "text" && !e.m.nonce && e.m.author.id === m.author.id && e.m.author.name === m.author.name;
  for (let e = el; mine(e = near(e, "previousElementSibling"));) run.unshift(e);
  for (let e = el; mine(e = near(e, "nextElementSibling"));) run.push(e);
  const text = run.map(e => e.m.content).filter(Boolean).map(t => t.replace(/<@&?\d+>|<#\d+>|<:\w+:\d+>/g, plain));
  return text.length > 1 ? [{ label: `Art arda ${text.length} mesajı kopyala`, icon: "list", run: () => copy(text.join("\n"), `${text.length} mesaj kopyalandı`).catch(oops) }] : [];
});
export const hamMetin = () => hook("menu", m => m.content ? [{ label: "Ham metni gör", icon: "code", run: () => modal({ title: "Ham metin", subtitle: `${who(m)}, ${fullTime(m.created_at)}`, body: h("pre.ham", { tabIndex: 0 }, m.content), actions: [{ label: "Kapat" }, { label: "Kopyala", kind: "primary", icon: "copy", run: () => copy(m.content) }] }) }] : []);

// ── Alıntıyı görsele çevir ──
const load = src => new Promise(done => { const i = new Image(); i.onload = () => done(i); i.onerror = () => done(null); i.src = src; });
/** Sözcükleri genişliğe göre satırlar; sığmayan tek sözcük harften bölünür. */
function wrap(g, text, width) {
  const out = [];
  for (const line of text.split("\n")) {
    let now = "";
    for (let w of line.split(" ")) {
      if (g.measureText(now ? `${now} ${w}` : w).width <= width) { now = now ? `${now} ${w}` : w; continue; }
      if (now) out.push(now);
      while (g.measureText(w).width > width) { let n = w.length; while (n > 1 && g.measureText(w.slice(0, n)).width > width) n--; out.push(w.slice(0, n)); w = w.slice(n); }
      now = w;
    }
    out.push(now);
  }
  return out;
}
export async function quoteImage(m) {
  const W = 1200, H = 630, c = Object.assign(document.createElement("canvas"), { width: W, height: H }), g = c.getContext("2d"), u = display(m.author, sid(m)), face = u.avatar && await load(u.avatar), font = getComputedStyle(document.body).fontFamily;
  await document.fonts.ready;
  g.fillStyle = "#0d0f1c"; g.fillRect(0, 0, W, H);
  const glow = g.createRadialGradient(260, 315, 40, 260, 315, 420); glow.addColorStop(0, `${/^#[0-9a-f]{6}$/i.test(u.accent) ? u.accent : "#6366f1"}66`); glow.addColorStop(1, "#0d0f1c00"); g.fillStyle = glow; g.fillRect(0, 0, W, H);
  g.save(); g.beginPath(); g.arc(260, 315, 150, 0, 7); g.clip(); g.fillStyle = u.accent || "#6366f1"; g.fillRect(110, 165, 300, 300); g.textAlign = "center"; g.textBaseline = "middle";
  if (face) { const k = 300 / Math.min(face.width, face.height); g.drawImage(face, 260 - face.width * k / 2, 315 - face.height * k / 2, face.width * k, face.height * k); } else { g.fillStyle = "#fff"; g.font = `700 120px ${font}`; g.fillText([...u.name][0] || "?", 260, 322); }
  g.restore();
  const text = plain(m.content).slice(0, 600); let size = 52, lines;
  do { size -= 4; g.font = `600 ${size}px ${font}`; lines = wrap(g, `“${text}”`, 640); } while (size > 20 && lines.length * size * 1.35 > 400);
  const high = size * 1.35, room = Math.floor(430 / high); if (lines.length > room) { lines = lines.slice(0, room); lines[room - 1] += "…"; }
  let y = 290 - lines.length * high / 2 + high / 2; g.fillStyle = "#f1f2fb"; g.textBaseline = "middle";
  for (const l of lines) { g.fillText(l, 480, y); y += high; }
  g.font = `500 28px ${font}`; g.fillStyle = "#b4b8d6"; g.fillText(wrap(g, `${named(u)}, ${new Date(m.created_at).toLocaleDateString("tr-TR", { day: "numeric", month: "long", year: "numeric" })}`, 640)[0], 480, y + 24);
  g.font = `600 20px ${font}`; g.fillStyle = "#8b90b5"; g.textAlign = "right"; g.fillText("SCORD", W - 32, H - 30);
  return c;
}
export const alintiGorsel = () => hook("menu", m => m.kind === "text" && plain(m.content) ? [{ label: "Alıntıyı görsele çevir", icon: "image", run: async () => {
  try {
    const c = await quoteImage(m), blob = await new Promise(r => c.toBlob(r, "image/png")), url = URL.createObjectURL(blob);
    const save = () => h("a", { href: url, download: "alinti.png" }).click();
    modal({ title: "Alıntı görseli", subtitle: "Başkasının sözünü paylaşmadan önce ona sormak iyi olur.", body: h("img.quote-img", { src: url, alt: `${who(m)}: ${plain(m.content)}` }), onclose: () => URL.revokeObjectURL(url),
      actions: [window.ClipboardItem && { label: "Kopyala", icon: "copy", run: async () => { await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]); toast("Görsel kopyalandı, sohbete yapıştırabilirsin.", { kind: "ok" }); } }, { label: "İndir", icon: "download", kind: "primary", run: () => { save(); return false; } }].filter(Boolean) });
  } catch (e) { oops(e); }
} }] : []);
