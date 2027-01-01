// Birlikte yapılanların ilk açılışta gereken ince kabuğu: müsaitlik, kapsül, albüm, hızlı karar, ortam sesi, yayına çizme. Kendileri gerekince iner.
import { PERM, S, can, channel, on } from "./store.js";
import { h, oops } from "./ui.js";
import { V } from "./voice/engine.js";

const files = { plan: () => import("./views/plan.js"), capsule: () => import("./views/capsule.js"), roll: () => import("./views/decide.js"), albums: () => import("./views/albums.js"), ambience: () => import("./views/ambience.js"), ink: () => import("./voice/ink.js") };
const call = (file, name) => (...args) => files[file]().then(m => m[name](...args)).catch(oops);
const attach = c => can(c.server_id, PERM.ATTACH);
/** "/" komutları ve artı menüsü (composer.js). */
export const TOGETHER = [
  { name: "karar", args: "soru", text: "Hızlı karar ver", icon: "shuffle", group: true, run: (c, a) => call("roll", "decideModal")(c.id, a) },
  { name: "musait", args: "ne için", text: "Ortak zaman bul", icon: "calendar-clock", group: true, run: (c, a) => call("plan", "planModal")(c.id, a) },
  { name: "kapsul", args: "mesaj", text: "Zaman kapsülü", icon: "hourglass", group: true, when: c => !c.expire, run: (c, a) => call("capsule", "capsuleModal")(c.id, a) },
  { name: "album", text: "Ortak albümler", icon: "images", group: true, run: c => openAlbums(c.id) },
  { name: "ortam", text: "Ortam sesleri", icon: "waves", run: () => openAmbience() },
];
export const openAlbums = call("albums", "openAlbums"), addToAlbum = call("albums", "addToAlbum"), openAmbience = call("ambience", "openAmbience");
/** Mesaj menüsü satırı: eklerdeki fotoğrafları albüme koyar. */
export const albumItem = m => m.kind !== "voice" && m.attachments.some(a => a.type.startsWith("image/")) && attach(channel(m.channel_id) || {}) && { label: "Albüme ekle", icon: "folder-plus", run: () => addToAlbum(m) };

/** Kartı dosyası inince dolan mesaj türleri. → öğe (update(m)) */
export const isLate = m => m.kind === "plan" || m.kind === "capsule" || m.kind === "roll" && m.meta.type in { wheel: 1, who: 1 };
export function lateCard(m, fresh) {
  const el = h("div.late", { class: `late-${m.meta.type || m.kind}` });
  el.update = next => { m = next; };
  files[m.kind]().then(f => f.card(el, m, fresh)).catch(e => { console.error(e); el.textContent = "Kart yüklenemedi. Sayfayı yenile."; });
  return el;
}

// ── Ortam sesi ── çalarken kenar çubuğunda duran satır ve odanın havası
export const ambSlot = h("div.amb-slot", { hidden: true });
on("ambience", d => call("ambience", "roomMood")(d));

// ── Yayına çizme ── odada yayın varken iner; kutucuklara kendisi yerleşir
let inked = false;
const ink = () => { if (!inked && V.channelId && (V.screen || (S.voice.get(V.channelId) || []).some(s => s.screen))) { inked = true; files.ink().catch(e => { inked = false; console.error(e); }); } };
on("voice voice:me", ink);
