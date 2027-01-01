// Hazır çizimler (static/hazir): galeri ve sohbetin arkasındaki zemin katmanı. İlk açılışta inmez; biri seçilince ya da galeri açılınca gelir.
import { pref } from "../store.js";
import { avatar, button, h, icon, modal, range } from "../ui.js";
import { READY, ZEMIN, luma, urlOf, veilOf } from "./hazir-veri.js";

const sheet = new Promise(done => document.head.append(h("link", { rel: "stylesheet", href: new URL("../../css/hazir.css", import.meta.url).href, onload: done, onerror: done })));

const artOf = url => ZEMIN.find(z => url === urlOf("zemin", z.id));

// ── Okunurluk ── Perde, yazı en zor renkte de okunana kadar kalınlaşır (veilOf). Renkler ekrandaki temadan okunur; kendi teman ve karakterli temalar da böyle güvendedir.
const pen = h("canvas", { width: 1, height: 1 }).getContext("2d", { willReadFrequently: true });
const rgb = color => { pen.fillStyle = color; pen.fillRect(0, 0, 1, 1); return [...pen.getImageData(0, 0, 1, 1).data].slice(0, 3); };
function look(art) {
  const css = getComputedStyle(document.documentElement), get = k => rgb(css.getPropertyValue(k)), back = get("--bg-main"), v = k => css.getPropertyValue(k), day = luma(back) > .3;
  return { day, low: veilOf((day ? art.gun : art.gece).map(rgb), back, [get("--text"), get("--text-2"), rgb(`color-mix(in oklab, ${v("--text-3")}, ${v("--text-2")} 80%)`)]) };
}
/** Şu anki temada bu zeminin en düşük perdesi; hazır zemin değilse null. */
export const lowest = url => { const art = artOf(url); return art && look(art).low; };

// ── Katman ── host: .wall (uygulama), .chat-col (kanal) ya da galerinin önizlemesi
const live = new Map();
// Uygulama zemini ana sütuna oturur (kenar çubuğunun arkasında da gösteriliyorsa bütün pencereye); çizimin ortası panellerin altında kalmaz
const seat = new ResizeObserver(([e]) => { const r = e.target.getBoundingClientRect(), root = document.documentElement.style; root.setProperty("--hz-left", `${r.left}px`); root.setProperty("--hz-width", `${r.width}px`); });
// Yazı okunsun diye gecede açık, günde koyu yerler yumuşatılır. Gecede parlaklığa göre bütün kanallar birlikte kısılır: renk korunur; mavi biraz daha az kısılır, yoksa ay kahverengiye döner.
const filters = (() => {
  const el = (tag, a, ...kids) => { const e = document.createElementNS("http://www.w3.org/2000/svg", tag); for (const k in a) e.setAttribute(k, a[k]); e.append(...kids); return e; };
  const filter = (id, ...kids) => el("filter", { id, "color-interpolation-filters": "sRGB" }, ...kids), curve = (tables, more) => el("feComponentTransfer", more || {}, ...["R", "G", "B"].map((c, i) => el(`feFunc${c}`, { type: "table", tableValues: tables[i] || tables[0] })));
  return el("svg", { width: 0, height: 0, "aria-hidden": "true", style: "position:absolute" },
    filter("hz-gece", el("feColorMatrix", { type: "saturate", values: 0 }), curve(["1 .92 .8 .66 .55", "1 .92 .77 .62 .5", "1 .94 .83 .71 .62"], { result: "k" }), el("feComposite", { in: "SourceGraphic", in2: "k", operator: "arithmetic", k1: 1 }), el("feColorMatrix", { type: "saturate", values: 1.6 })),
    filter("hz-gun", curve([".4 .54 .7 .86 1"]), el("feColorMatrix", { type: "saturate", values: 1.25 })));
})();
document.body.append(filters);

const marked = host => host.classList.contains("wall") ? document.body : host;
function paint(host, { url, dim }) {
  const art = artOf(url), box = host.querySelector(":scope > .hz"); marked(host).classList.toggle("hz-on", !!art); if (!art) return box?.remove();
  const { day, low } = look(art), veil = Math.max(dim || 0, low), move = pref("wallMove") !== false && art.move, key = [url, day, move].join();
  // Uygulamanın arkasında perde panellerin kendi rengidir; kanalda ve önizlemede katmanın saydamlığı
  if (host.classList.contains("wall")) { document.documentElement.style.setProperty("--wall-dim", `${veil}%`); const main = document.querySelector(".main"); if (main) seat.observe(main); }
  let el = box;
  if (box?.dataset.key !== key) {
    el = h("div.hz", { "aria-hidden": "true", dataset: { key, ton: day ? "gun" : "gece" } }, h("i", { style: { backgroundImage: `url("${url}${day ? "#gun" : ""}")`, backgroundPosition: `${art.at}% 100%` } }), move && h("div.hz-move", { dataset: { move } }, h("b"), h("b"), h("b")));
    box ? box.replaceWith(el) : host.prepend(el);
  }
  if (!host.classList.contains("wall")) el.style.opacity = 1 - veil / 100;
}
/** what: {url, dim} ya da null (katmanı kaldırır). */
export function dress(host, what) {
  if (!what) { live.delete(host); host.querySelector(":scope > .hz")?.remove(); marked(host).classList.remove("hz-on"); return; }
  live.set(host, what); sheet.then(() => live.get(host) === what && paint(host, what));
}
/** Tema değişince perde ve gece/gün çizimi yenilenir. */
export function refresh() { for (const [host, what] of live) host.isConnected ? paint(host, what) : live.delete(host); }

// ── Galeri ──
const TITLES = { avatar: ["Hazır profil resimleri", "Birini seç, istediğin zaman değiştir."], sunucu: ["Hazır sunucu simgeleri", "Sunucunu anlatanı seç."], kanal: ["Kanal simgesi", "Kanal adının yanında herkese görünür."], kapak: ["Hazır kapaklar", "Profilinin ya da sunucunun tepesinde durur."] };
const cells = (kind, value, pick) => h("div.hz-grid", { dataset: { kind }, role: "group", "aria-label": kind === "zemin" ? "Zeminler" : TITLES[kind][0] }, READY[kind].map(({ id, name, move }) => {
  const url = urlOf(kind, id);
  return h("button.hz-cell", { type: "button", "aria-pressed": String(url === value), "aria-label": name, "data-tip": kind === "zemin" ? null : name, onclick: e => pick(url, e.currentTarget) },
    h("img", { src: url + (kind === "zemin" && luma(rgb(getComputedStyle(document.documentElement).getPropertyValue("--bg-main"))) > .3 ? "#gun" : ""), alt: "", loading: "lazy", decoding: "async", draggable: false }),
    kind === "zemin" && h("span", null, name, move && h("small", null, icon("wand-sparkles", 12), "Hareketli")));
}));
/** Simge, resim ya da kapak seçtirir → adres; vazgeçilirse null. */
export const pickReady = (kind, value) => new Promise(done => sheet.then(() => {
  let result = null;
  const box = modal({ title: TITLES[kind][0], subtitle: TITLES[kind][1], size: "hz-modal", onclose: () => done(result), body: cells(kind, value, url => { result = url; box.close(); }) });
}));
/** Zemin seçtirir; seçilen, örnek mesajların arkasında perdesiyle birlikte görünür → {url, dim} ya da null. */
export const pickBackdrop = (now, title = "Hazır zeminler") => new Promise(done => sheet.then(() => {
  let result = null, url = artOf(now?.url) ? now.url : urlOf("zemin", ZEMIN[0].id), dim = now?.dim || 0;
  const line = (who, text, at) => h("div.hz-msg", null, avatar(who, 34), h("div", null, h("b", null, who.name, h("small", null, at)), h("p", null, text)));
  const stage = h("div.hz-stage", null, h("div.hz-talk", null,
    line({ id: -1, name: "Ayşe", accent: "#e5679a", avatar: urlOf("avatar", "kedi") }, "Akşam oyun var mı? Dokuz gibi toplanalım.", "20.41"),
    line({ id: -2, name: "Berk", accent: "#4ea8f5", avatar: urlOf("avatar", "astronot") }, "Ben varım. Yazılar bu zeminde de böyle görünür.", "20.42")));
  const slot = h("div"), veil = () => { const low = lowest(url); slot.replaceChildren(range("Perde", Math.max(dim, low), { min: low, max: 95, oninput: v => { dim = v; dress(stage, { url, dim }); } })); };
  const show = () => { dress(stage, { url, dim }); veil(); };
  const grid = cells("zemin", url, (next, el) => { url = next; dim = 0; for (const c of grid.children) c.setAttribute("aria-pressed", String(c === el)); show(); });
  modal({ title, subtitle: "Açık temada gündüz, koyu temada gece hâli görünür. Perde, yazılar okunacak kadar kalın tutulur.", size: "hz-modal wide", onclose: () => { dress(stage, null); done(result); }, body: [h("div.hz-top", null, stage, slot), grid],
    actions: [{ label: "Vazgeç" }, { label: "Bu zemini kullan", kind: "primary", run: () => { result = { url, dim: Math.max(dim, 30) }; } }] });
  requestAnimationFrame(show);
}));
