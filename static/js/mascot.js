// Küçük anlar (açılıştan sonra, boşken yüklenir): imleci izleyen gözler, kutlama kartı, sese katılan ve ayrılan, kayıp sayfa.
import { S, hushed, on } from "./store.js";
import { button, empty, fill, h, iconButton } from "./ui.js";
import { animate, lite, still } from "./motion.js";
import { playEffect } from "./lazy.js";
import { scene, sticker } from "./art.js";
import { go, registerView } from "./router.js";
import { topbar } from "./shell.js";
import { M } from "./music.js";

// ── Gözler ── Ekranda çizim yoksa fare hareketi tek bir uzunluk denetimidir
const arts = document.getElementsByClassName("art"); let q = 0;
addEventListener("pointermove", e => {
  if (q || !arts.length || e.pointerType === "touch" || still() || lite() || document.documentElement.dataset.move === "sade") return;
  q = requestAnimationFrame(() => {
    q = 0;
    const turns = [...document.querySelectorAll(".art .look")].slice(0, 8).map(g => { const r = g.getBoundingClientRect(), x = e.clientX - r.left - r.width / 2, y = e.clientY - r.top - r.height / 2, far = Math.hypot(x, y) || 1, k = Math.min(1, far / 160) * 4.5; return [g, x / far * k, y / far * k]; });
    for (const [g, x, y] of turns) g.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
  });
}, { passive: true });

// ── Kulaklık ── Müzik botu çalarken tempo tutar (css/settings.css)
on("voice:music", () => document.documentElement.toggleAttribute("data-muzik", !!M.state?.playing && !M.hushed));

// ── Kutlama kartı ── Girişi kesmez, kendiliğinden kapanır
let card = null;
/** art: sahne adı ya da "arkadas" (sarılma çıkartması). */
export function cheer({ art, title, text }) {
  card?.remove();
  const el = card = h("section.cheer", { role: "status" }, art === "arkadas" ? sticker("sarilma", 128) : scene(art, 190), h("h3", null, title), text && h("p", null, text), iconButton("x", "Kapat", () => close(), { class: "small" }));
  const close = () => { if (el.classList.contains("out")) return; el.classList.add("out"); setTimeout(() => { el.remove(); if (card === el) card = null; }, 220); };
  document.body.append(el); playEffect("kutlu", el); setTimeout(close, 5000);
}

// ── Kayıp sayfa ── Bilinmeyen adres, silinmiş ya da artık görülemeyen kanal
const WHY = { channel: ["Bu kanal burada değil", "Silinmiş ya da sana kapalı olabilir. Maskotumuz da aradı, bulamadı."], server: ["Bu sunucu burada değil", "Silinmiş ya da artık üyesi olmayabilirsin."] };
registerView("lost", (el, route) => {
  const [title, text] = WHY[route.what === "events" || route.what === "leaderboard" ? "server" : route.what] || ["Kaybolduk galiba", "Bu adreste bir sayfa yok. Bağlantı eksik kopyalanmış olabilir."];
  fill(el, topbar("compass", "Kayıp sayfa"), h("div.page", null, empty(scene("kayip", 300), title, text, button("Ana sayfaya dön", () => go(""), { kind: "primary", icon: "home" }), S.servers.size > 0 && button("Geri git", () => history.back(), { icon: "arrow-left" }))));
});

// ── Sese katılma ve ayrılma ── Gelen kişi yana kayarak belirir, giden solarak çekilir
const ids = list => new Set(list.map(s => s.user.id)), personRow = id => document.querySelector(`.sidebar .voice-person[data-id="${id}"]`);
const rooms = new Map(), readRooms = () => { rooms.clear(); for (const [id, list] of S.voice) rooms.set(id, ids(list)); }; readRooms(); on("ready", readRooms);
on("voice", d => {
  const old = rooms.get(d.channel_id) || new Set(), now = ids(d.states); rooms.set(d.channel_id, now);
  if (still() || document.hidden) return;
  const gone = [...old].filter(id => !now.has(id)).slice(0, 4), fresh = [...now].filter(id => !old.has(id)).slice(0, 4);
  for (const row of gone.map(personRow)) if (row) { // kenar çubuğu sonraki karede çizilir: satır hâlâ yerinde
    const r = row.getBoundingClientRect(), z = row.currentCSSZoom || 1, ghost = row.cloneNode(true); if (!r.width) continue;
    ghost.classList.add("voice-ghost"); ghost.inert = true; Object.assign(ghost.style, { left: `${r.left / z}px`, top: `${r.top / z}px`, width: `${r.width / z}px`, zoom: z });
    document.body.append(ghost); const a = animate(ghost, [{ opacity: 1 }, { opacity: 0, transform: "translateX(-22px) scale(.92)" }], { duration: 260, easing: "ease-in", fill: "forwards" }); if (a) a.onfinish = () => ghost.remove(); else ghost.remove();
  }
  if (fresh.length) requestAnimationFrame(() => requestAnimationFrame(() => fresh.map(personRow).forEach(row => row && animate(row, [{ opacity: 0, transform: "translateX(-18px) scale(.9)" }, { opacity: 1, transform: "translateX(3px)", offset: .6 }, {}], { duration: 360 }))));
});

// ── Küçük kutlamalar ── Yalnızca bakarken; rahatsız etme ve odak saatinde hiç
const quiet = () => document.hidden || !document.hasFocus() || hushed(), friends = () => [...S.relations.values()].filter(r => r.kind === "friend").length;
let friendCount = friends();
on("ready", () => { friendCount = friends(); });
on("relation", d => { const n = friends(), first = friendCount === 0 && n === 1; friendCount = n; if (first && !quiet()) cheer({ art: "arkadas", title: "İlk arkadaşın!", text: `${d.user.name} ile artık arkadaşsınız.` }); });
on("notification", n => { if (n.kind === "level" && !quiet()) cheer({ art: "kutlama", title: `${n.data.level}. seviyeye ulaştın!`, text: S.servers.get(n.data.server_id)?.name || "" }); });
