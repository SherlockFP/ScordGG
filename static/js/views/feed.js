// Akış: sekmeler, hikâye tepsisi, sonsuz kaydırma, canlı "yeni gönderi" düğmesi. Kart post-card.js, yazma feed-compose.js, dış kaynaklar gundem.js içindedir.
import * as api from "../api.js";
import { S, on, pref, setPref } from "../store.js";
import { add, avatar, button, empty, fill, h, icon, iconButton, segmented, spinner } from "../ui.js";
import { fold } from "../emoji.js";
import { go, registerView } from "../router.js";
import { topbar } from "../shell.js";
import { scene } from "../art.js";
import { activePanel, suggestions } from "./friends.js";
import { storyTray } from "./stories.js";
import { postCard } from "./post-card.js";
import { postComposer } from "./feed-compose.js";
import { feedSettings, followRow } from "./feed-tools.js";
import { gundem, trendBox } from "./gundem.js";
export { checkFile, insertEmoji } from "./feed-compose.js";

const PAGE = 20, KEEP_MS = 300_000;
const kept = { key: "", at: 0 }; // gönderiye girip dönünce liste ve yer aynen durur

// ── Gönderi listesi: sonsuz kaydırma + canlı güncelleme (akış ve profil kullanır) ──
/** user: kişinin gönderileri; yoksa tab: sana | arkadas | takip | etiket | kayitlar. from: daha önce `keep()` ile saklanan hâl. */
export function postFeed({ user: author, tab = author ? "kisi" : "sana", order, tag, empty: none = "", onempty, onnew, from } = {}) {
  const list = h("div.post-list"), tail = h("div.post-tail"), el = h("div.posts", null, list, tail), cards = new Map();
  let more = true, loading = false, alive = true, before, rest = [];
  const card = (p, fresh) => { const c = postCard(p, { ondelete: remove, onquote: q => tab !== "kisi" && tab !== "etiket" && tab !== "kayitlar" && prepend([q]) }); if (fresh) c.el.classList.add("soc-in"); cards.set(p.id, c); return c.el; };
  const bare = () => list.hidden = !cards.size;
  const check = () => { bare(); if (!cards.size && !more && !rest.length) fill(tail, onempty ? onempty() : h("p.muted.post-none", null, none)); };
  function remove(id) { const c = cards.get(id); if (!c) return; cards.delete(id); c.destroy(); c.el.classList.add("gone"); setTimeout(() => { c.el.remove(); check(); }, 200); }
  const append = posts => { list.append(...posts.filter(p => !cards.has(p.id)).map(p => card(p))); bare(); };
  async function load() {
    if (loading || !more && !rest.length) return; loading = true;
    fill(tail, cards.size ? spinner() : h("div.post-list", null, [0, 1, 2].map(() => h("div.post.skel", null, h("i.skeleton"), h("b.skeleton"), h("p.skeleton"), h("p.skeleton")))));
    try {
      if (rest.length) { const ids = rest.slice(0, PAGE), posts = await api.get("/akis/gonderiler", { ids: ids.join(",") }); if (!alive) return; rest = rest.slice(PAGE); fill(tail); append(posts); }
      else {
        const d = await api.get("/akis", { tab, order, tag, user: author, before });
        if (!alive) return;
        more = d.more; before = d.next; rest = d.rest || []; fill(tail); append(d.posts);
      }
      check();
    } catch (e) { const was = more; more = false; if (alive) fill(tail, h("div.post-none", null, h("p.muted", null, e.message), button("Tekrar dene", () => { more = was; load(); }, { kind: "small" }))); loading = false; return; }
    loading = false;
    if ((more || rest.length) && alive) { watcher.unobserve(tail); watcher.observe(tail); } // kısa sayfada kuyruk hâlâ görünür olabilir
  }
  const watcher = new IntersectionObserver(e => { if (e[0].isIntersecting) load(); }, { rootMargin: "900px" });
  const prepend = posts => { const add = posts.filter(p => !cards.has(p.id)); if (!add.length) return; if (!cards.size) fill(tail); list.prepend(...add.map(p => card(p, true))); bare(); };
  const fits = p => tab === "kisi" ? p.author.id === author : tab === "arkadas" ? p.friend : tab === "takip" ? p.following : tab === "etiket" ? [...p.content.matchAll(/#([\p{L}\p{N}_]+)/gu)].some(m => fold(m[1]) === fold(tag)) : tab === "sana";
  const offs = [on("post_update", d => cards.get(d.id)?.update(d)), on("post_delete", d => remove(d.id)),
    on("relation", d => { if (d.kind === "blocked") for (const [id, c] of [...cards]) if (c.post.author.id === d.user.id) remove(id); }),
    on("feed_mute", d => { if (d?.person && tab !== "kisi") for (const [id, c] of [...cards]) if (c.post.author.id === d.person || c.post.by?.id === d.person) remove(id); }),
    on("follow", d => cards.forEach(c => { if (c.post.author.id === d.id) c.post.following = d.following; })),
    on("post", p => { if (cards.has(p.id) || p.author.id !== S.me.id && !fits(p) || tab === "kayitlar" || tab === "kisi" && p.author.id !== author) return; if (p.author.id === S.me.id || author) prepend([p]); else onnew?.(p); })];
  if (from) { ({ more, before, rest } = from); append(from.posts); }
  watcher.observe(tail); bare();
  return { el, prepend, keep: () => ({ more, before, rest, posts: [...list.children].map(x => cards.get(+x.dataset.post)).filter(c => c && !c.hiding).map(c => c.post) }), destroy: () => { alive = false; watcher.disconnect(); offs.forEach(f => f()); cards.forEach(c => c.destroy()); } };
}

// ── Görünüm ──
const TABS = [["sana", "Senin için", "sparkles"], ["arkadas", "Arkadaşlar", "users"], ["takip", "Takip", "user-check"], ["gundem", "Gündem", "globe"]];
let last = "sana";

function single(el, page, id) {
  const holder = h("div.post-list", null, spinner()), offs = []; let card;
  add(el, topbar("newspaper", "Gönderi", button("Akışa dön", () => go("akis"), { kind: "small", icon: "arrow-left" })), fill(page, h("div.feed-col", null, holder)));
  const gone = () => fill(holder, empty(scene("hata", 160), "Gönderi bulunamadı", "Silinmiş ya da yalnızca arkadaşlarına açık olabilir.", button("Akışa dön", () => go("akis"), { kind: "primary" })));
  api.get(`/posts/${id}`).then(p => { card = postCard(p, { opened: true, ondelete: gone }); fill(holder, card.el); }).catch(e => e.status === 404 ? gone() : fill(holder, h("p.muted", null, e.message)));
  offs.push(on("post_update", d => d.id === id && card?.update(d)), on("post_delete", d => d.id === id && gone()), () => card?.destroy());
  return () => offs.forEach(f => f());
}
function listing(el, page, route) {
  const tag = route.tab === "etiket" ? String(route.tag || "") : null;
  const feed = postFeed(tag !== null ? { tab: "etiket", tag, onempty: () => empty(scene("akis-bos", 190), "Bu etikette gönderi yok", "Sen yazarsan ilk olursun.") } : { tab: "kayitlar", onempty: () => empty(scene("akis-bos", 190), "Kaydettiğin gönderi yok", "Gönderinin altındaki yer işaretine dokununca burada birikir. Yalnızca sen görürsün.") });
  add(el, topbar(tag !== null ? "hash" : "bookmark", tag !== null ? `#${tag}` : "Kaydedilen gönderiler", button("Akışa dön", () => go("akis"), { kind: "small", icon: "arrow-left" })), fill(page, h("div.feed-col", null, feed.el)));
  return () => feed.destroy();
}

registerView("feed", (el, route) => {
  const page = h("div.page.feed-page"), offs = [];
  if (route.postId) return single(el, page, route.postId);
  if (route.tab === "etiket" || route.tab === "kayitlar") return listing(el, page, route);
  let tab = TABS.some(t => t[0] === route.tab) ? route.tab : last, feed, waiting = [];
  const tray = storyTray(), aside = activePanel(), holder = h("div"), tips = h("section.fr-suggest"), trends = h("section.trend-box"), people = h("section.fr-suggest"), bar = h("div.feed-sort"), writer = postComposer({ onsent: p => feed.prepend?.([p]) });
  const toTop = () => page.scrollTo({ top: 0, behavior: "smooth" });
  const pill = h("button.new-pill", { type: "button", hidden: true, onclick: () => { feed.prepend(waiting.reverse()); waiting = []; drawPill(); toTop(); } });
  const drawPill = () => { pill.hidden = !waiting.length; fill(pill, icon("arrow-up", 16), h("span.faces", null, [...new Map(waiting.map(p => [p.author.id, p.author])).values()].slice(-3).map(u => avatar(u, 22))), `${waiting.length} yeni gönderi`); };
  const drawBar = () => { bar.hidden = tab !== "sana"; const byTime = pref("akisSira") === "tarih"; fill(bar, h("span.grow", null, byTime ? "En yeni gönderi en üstte." : "Yeniler önde, çok konuştukların biraz yukarıda."), button(byTime ? "Öne çıkanlar" : "En yeniler", () => { setPref("akisSira", byTime ? "ilgi" : "tarih"); open(); }, { kind: "small ghost", icon: "arrow-right-left" })); };
  const key = () => `${S.me.id}:${tab}:${tab === "sana" ? pref("akisSira") : ""}`;
  const follows = () => { const box = h("div.ppl-list"); api.get("/akis/oneriler").then(all => fill(box, all.map(x => followRow(x.user, false, `${x.posts} herkese açık gönderi`)))).catch(() => {}); return box; };
  const blank = {
    sana: () => empty(scene("akis-bos", 190), "Akışın seni bekliyor", "İlk gönderiyi sen paylaş ya da yeni insanlar bul.", button("Arkadaş ekle", () => go("arkadaslar"), { icon: "user-plus" }), button("Gündeme bak", () => tabs.querySelector('[data-value="gundem"]').click(), { icon: "globe" })),
    arkadas: () => empty(scene("akis-bos", 190), "Arkadaşların henüz bir şey paylaşmadı", "İlk gönderiyi sen paylaş ya da yeni arkadaşlar ekle.", button("Arkadaş ekle", () => go("arkadaslar"), { icon: "user-plus" })),
    takip: () => h("div", null, empty(scene("akis-bos", 190), "Kimseyi takip etmiyorsun", "Arkadaş olmadan da birinin herkese açık gönderilerini izleyebilirsin. Profilinden ya da gönderisinden takip et."), follows()),
  };
  const open = from => {
    feed?.destroy(); waiting = []; drawPill(); drawBar(); last = tab; kept.key = "";
    writer.hidden = tab === "gundem"; tray.el.hidden = trends.hidden = tab === "gundem";
    feed = tab === "gundem" ? gundem() : postFeed({ tab, from, order: tab === "sana" ? pref("akisSira") : undefined, onempty: blank[tab], onnew: p => { if (!waiting.some(w => w.id === p.id)) waiting.push(p); drawPill(); } });
    fill(holder, feed.el);
  };
  const tabs = segmented(TABS, tab, v => { if (v !== tab) page.scrollTop = Math.min(page.scrollTop, tabs.offsetTop); else toTop(); tab = v; history.replaceState(history.state, "", `#/akis/${v}`); open(); }, "Akış sekmeleri"); tabs.classList.add("feed-tabs");
  const people_ = () => api.get("/akis/oneriler").then(all => all.filter(x => !tips.querySelector(`[data-row="${x.user.id}"]`))).then(all => fill(people, all.length > 0 && [h("h2", null, "Takip edebileceklerin"), h("div.ppl-list", null, all.slice(0, 3).map(x => followRow(x.user, false)))])).catch(e => console.warn(e));
  offs.push(on("post_delete", d => { waiting = waiting.filter(p => p.id !== d.id); drawPill(); }), on("feed_mute", d => { if (!d?.person) open(); }), on("relation", d => tips.querySelectorAll(`[data-row="${d.user.id}"]`).forEach(r => r.redraw())));
  aside.el.append(trends, people, tips); trendBox(trends, 5); suggestions(tips, 5).catch(e => console.warn(e)).then(people_); // aynı kişi iki listede birden durmasın
  add(el, topbar("newspaper", "Akış", iconButton("bookmark", "Kaydedilen gönderiler", () => go("akis/kayitlar")), iconButton("sliders-horizontal", "Akış ayarları", feedSettings)), h("div.feed-wrap", null, pill, fill(page, h("div.feed-grid", null, h("div.feed-col", null, tray.el, tabs, writer, bar, holder), aside.el))));
  const back = kept.key === key() && Date.now() - kept.at < KEEP_MS && kept;
  const { id, off } = back || {};
  open(back ? kept.state : undefined);
  if (back) { const mark = holder.querySelector(`[data-post="${id}"]`); if (mark) page.scrollTop += (mark.getBoundingClientRect().top - page.getBoundingClientRect().top) / (page.currentCSSZoom || 1) - off; }
  return () => {
    if (tab !== "gundem" && page.scrollTop > 200) { // ekranda görünen ilk gönderi ve yeri saklanır
      const top = page.getBoundingClientRect().top, mark = [...holder.querySelectorAll("[data-post]")].find(x => x.getBoundingClientRect().bottom > top + 60);
      if (mark) Object.assign(kept, { key: key(), at: Date.now(), state: feed.keep(), id: +mark.dataset.post, off: (mark.getBoundingClientRect().top - top) / (page.currentCSSZoom || 1) });
    }
    feed.destroy(); tray.destroy(); aside.destroy(); offs.forEach(f => f());
  };
});
