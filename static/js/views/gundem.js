// Gündem: SCORD'un kendi etiketleri ve dışarıdaki açık kaynaklar. Dışarıdan gelen hiçbir öğe SCORD gönderisi gibi çizilmez.
import * as api from "../api.js";
import { pref } from "../store.js";
import { ago, button, empty, fill, fullTime, h, icon, iconButton, segmented, spinner } from "../ui.js";
import { scene } from "../art.js";
import { shareModal } from "./post-card.js";
import { composeModal } from "./feed-compose.js";
import { SOURCE_NAMES } from "./feed-tools.js";

const TABS = [["", "Tümü"], ["sosyal", "Sosyal"], ["teknoloji", "Teknoloji"], ["oyun", "Oyun"], ["bilim", "Bilim"], ["merak", "Merak"]];
let category = "";

/** Son üç günün SCORD etiketleri; yoksa kutu boş kalır. */
export const trendBox = (box, max = 6) => api.get("/akis/etiketler").then(all => fill(box, all.length > 0 && [h("h2", null, "SCORD'da konuşulanlar"), h("div.trends", null, all.slice(0, max).map(t => h("a.trend", { href: `#/akis/etiket/${encodeURIComponent(t.label)}` }, h("b.ellipsis", null, `#${t.label}`), h("small", null, `${t.people} kişi, ${t.posts} gönderi`))))])).catch(e => console.warn(e));

function item(i) {
  const bits = [i.likes && `${i.likes.toLocaleString("tr-TR")} beğeni`, i.views && `bir günde ${i.views.toLocaleString("tr-TR")} kez okundu`, i.media && "görseli kaynağında"].filter(Boolean);
  return h("article.out", { "data-source": i.source }, h("i.out-mark", { "aria-hidden": "true" }, SOURCE_NAMES[i.source][0]),
    h("div.grow", null, h("small.out-by", null, h("b", null, SOURCE_NAMES[i.source]), h("span.ellipsis", null, i.author), h("time", { title: fullTime(i.at) }, ago(i.at))),
      h("a.out-title", { href: i.url, target: "_blank", rel: "noopener noreferrer nofollow" }, i.title), bits.length > 0 && h("small.out-bits", null, bits.join(", ")),
      h("div.out-foot", null, button("Yorumla", () => composeModal({ link: i }), { kind: "small ghost", icon: "message-circle" }), iconButton("share-2", "Sohbette paylaş", () => shareModal({ title: i.title }, i.url), { class: "small" }), h("a.icon-btn.small", { href: i.url, target: "_blank", rel: "noopener noreferrer nofollow", "aria-label": "Kaynağında aç" }, icon("external-link", 17)))));
}

export function gundem() {
  const trends = h("section.trend-box"), list = h("div.out-list"), tail = h("div"), note = h("p.feed-note"); let alive = true, all = null, shown = 20;
  const tabs = segmented(TABS, category, v => { category = v; shown = 20; draw(); }, "Gündem konusu"); tabs.classList.add("out-tabs");
  const draw = () => {
    if (!all) return;
    const off = pref("gundemKapali"), fit = all.items.filter(i => !off.includes(i.source) && (!category || i.category === category)), down = all.sources.filter(s => !s.live && !off.includes(s.id));
    fill(note, "Bunlar SCORD gönderisi değildir; açık kaynaklardan başlık ve bağlantı olarak gelir.", down.length > 0 && down.length < all.sources.length && ` Şu an ulaşılamayan: ${down.map(s => s.name).join(", ")}.`);
    fill(list, fit.slice(0, shown).map(item));
    fill(tail, fit.length > shown ? button("Daha fazla göster", () => { const at = shown; shown += 20; draw(); list.children[at]?.querySelector("a")?.focus({ preventScroll: true }); }, { kind: "wide" })
      : !fit.length && empty(scene("akis-bos", 160), all.sources.length ? "Burada şu an bir şey yok" : "Dış kaynaklar kapalı", all.sources.some(s => s.live) ? "Başka bir konu seç ya da akış ayarlarından kaynak aç." : "Dışarıdaki kaynaklara ulaşılamıyor. Birazdan kendiliğinden döner."));
  };
  const load = () => { fill(list, spinner()); fill(tail); api.get("/gundem").then(d => { if (!alive) return; all = d; draw(); }).catch(e => alive && fill(list, h("div.post-none", null, h("p.muted", null, e.message), button("Tekrar dene", load, { kind: "small" })))); };
  trendBox(trends, 8); load();
  return { el: h("div.gundem", null, trends, tabs, note, list, tail), destroy: () => { alive = false; } };
}
