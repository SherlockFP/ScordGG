// Sohbetin medya paneli: görseller, videolar, dosyalar, bağlantılar. Yeniden eskiye, sayfa sayfa yüklenir.
import * as api from "../api.js";
import { on, relation } from "../store.js";
import { add, ago, button, empty, fileSize, fill, fullTime, h, icon, segmented, spinner } from "../ui.js";
import { urls } from "../format.js";
import { scene } from "../art.js";
import { lightbox } from "./message.js";
import { openAlbums } from "../together.js";

const NONE = { image: "Henüz görsel yok", video: "Henüz video yok", file: "Henüz dosya yok", link: "Henüz bağlantı yok" };

/** go(messageId, threadId): mesaja gider. → {el, destroy} */
export function gallery(channelId, go) {
  const grid = h("div.gal"), tail = h("div.gal-tail"), scroll = h("div.gal-scroll", null, grid, tail);
  let kind = "image", next = null, turn = 0, busy = false;

  const goTo = i => h("button.gal-who.ellipsis", { type: "button", "data-tip": fullTime(i.created_at), onclick: () => go(i.message_id, i.thread_id) }, `${i.author.name}, ${ago(i.created_at)}`);
  const row = (i, ic, title, sub, props) => h("div.gal-row", null, h("a.gal-main", props, h("span.gal-icon", null, icon(ic, 19)), h("span.grow", null, h("b.ellipsis", null, title), h("small.ellipsis", null, sub))), goTo(i));
  const make = {
    image: i => { const el = h("button.att-img", { type: "button", "aria-label": `${i.name}, büyüt`, dataset: { name: i.name }, onclick: () => lightbox(el, m => go(m.message_id, m.thread_id)) }, h("img", { src: i.url, alt: i.name, loading: "lazy", draggable: false, onerror: () => el.classList.add("broken") })); el.m = i; return el; },
    video: i => h("figure.gal-video", null, h("video", { src: `${i.url}#t=0.1`, controls: true, preload: "metadata", playsInline: true, "aria-label": i.name }), goTo(i)),
    file: i => row(i, i.type.startsWith("audio/") ? "audio-lines" : "file-text", i.name, fileSize(i.size), { href: i.url, download: i.name }),
    link: i => [...new Set(urls(i.content))].filter(u => URL.canParse(u)).map(u => { const at = new URL(u); return row(i, "link", at.hostname.replace(/^www\./, ""), u.replace(/^https?:\/\/(www\.)?/, ""), { href: u, target: "_blank", rel: "noopener noreferrer nofollow" }); }),
  };
  async function load(first) {
    if (busy && !first) return;
    const mine = ++turn; busy = true;
    if (first) { fill(grid); grid.dataset.kind = kind; next = null; }
    fill(tail, spinner());
    try {
      const r = await api.get(`/channels/${channelId}/media`, { kind, before: next });
      if (mine !== turn) return;
      next = r.next; fill(tail);
      add(grid, r.items.filter(i => relation(i.author.id) !== "blocked").map(i => { const els = [make[kind](i)].flat(); els.forEach(e => { e.dataset.message = i.message_id; }); return els; }));
      none();
    } catch (e) { if (mine === turn) { next = null; fill(tail, h("div.list-retry", null, h("span", null, e.message), button("Tekrar dene", () => load(!grid.children.length), { kind: "small" }))); } }
    finally { if (mine === turn) { busy = false; if (next) { watcher.unobserve(tail); watcher.observe(tail); } } } // ekran dolmadıysa gözlemci yeniden tetiklenir
  }
  const none = () => { if (!grid.children.length && !next) fill(tail, empty(scene("arama-yok", 150), NONE[kind], "Bu sohbette paylaşılanlar burada toplanır.")); };
  const watcher = new IntersectionObserver(e => { if (e[0].isIntersecting && next) load(); }, { root: scroll, rootMargin: "300px" });
  watcher.observe(tail);
  const offs = [
    on("message", ({ message: m }) => { if (m.channel_id === channelId && scroll.scrollTop < 40 && (m.attachments.length || urls(m.content).length)) load(true); }),
    on("message_delete", d => grid.querySelectorAll(`[data-message="${d.id}"]`).forEach(e => { e.remove(); none(); })),
  ];
  load(true);
  return {
    body: [h("div.gal-tabs", null, segmented([["image", "Görsel"], ["video", "Video"], ["file", "Dosya"], ["link", "Bağlantı"]], kind, v => { kind = v; load(true); }, "Medya türü"), button("Ortak albümler", () => openAlbums(channelId), { kind: "small", icon: "folder" })), scroll],
    destroy() { turn++; watcher.disconnect(); offs.forEach(f => f()); },
  };
}
