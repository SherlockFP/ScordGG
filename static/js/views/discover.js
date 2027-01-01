// Keşfet ve davet sayfaları.
import * as api from "../api.js";
import { PERM, S, can, on } from "../store.js";
import { add, button, busy, dayOf, demoTag, empty, timeOf, fill, h, icon, iconButton, serverIcon, spinner } from "../ui.js";
import { scene } from "../art.js";
import { go, registerView } from "../router.js";
import { openNav, topbar } from "../shell.js";
import { demo } from "./home.js";
import { createChannelModal, createServerFlow, enterServer, loadError } from "./server-modals.js";

const num = n => n.toLocaleString("tr-TR");
const counts = s => h("div.srv-counts", null, s.bots > 0 && h("span", null, icon("sparkles", 12), `${s.bots} bot`), s.online !== null && h("span", null, h("i.dot.on"), `${num(s.online)} çevrimiçi`), h("span", null, h("i.dot"), `${num(s.member_count)} üye`), s.channels > 0 && typeof s.channels === "number" && h("span", null, icon("hash", 12), `${s.channels} kanal`));
const banner = s => h("div.card-banner", { style: { "--hue": s.id % 360 } }, s.banner ? h("img", { src: s.banner, alt: "", loading: "lazy" }) : h("b", { "aria-hidden": "true" }, [...s.name.trim()][0]?.toLocaleUpperCase("tr")));

/** Sunucu tanıtım kartı (keşfet ve ayarlardaki önizleme). */
export const serverCard = (s, action) => h("article.server-card", null, banner(s), serverIcon(s, 52), h("h3.ellipsis", null, s.name || "Adsız sunucu"), demoTag(s),
  h("p", { class: s.description ? "" : "none" }, s.description || "Henüz bir açıklama yok."), typeof s.owner === "string" && !s.demo && h("small.card-owner.ellipsis", null, icon("crown", 13), s.owner), h("footer", null, counts(s), action));

registerView("discover", el => {
  const input = h("input.input", { type: "search", placeholder: "Ad, açıklama ya da sahibi", "aria-label": "Sunucu ara", maxLength: 50 }), grid = h("div.server-grid", { "aria-live": "polite" });
  const intro = h("div"); let timer, turn = 0, list = [];
  add(el, topbar("compass", "Keşfet"), h("div.page", null, h("div.page-inner.wide", null,
    h("header.discover-head", null, h("div", null, h("h2", null, "Kendi kalabalığını bul"), h("p", null, "Herkese açık sunucular. Beğendiğine davet beklemeden katıl.")),
      h("label.srv-search", null, icon("search", 18), input)), intro, grid)));
  const card = s => {
    const joined = S.servers.has(s.id);
    return serverCard(s, joined ? button("Aç", () => enterServer(s.id), { kind: "small" }) : button("Katıl", busy(async () => { const r = await api.post(`/servers/${s.id}/join`); enterServer(r.id); }), { kind: "primary small" }));
  };
  const draw = () => fill(grid, list.length ? list.map(card)
    : input.value.trim() ? empty(scene("arama-yok"), "Sonuç çıkmadı", `"${input.value.trim()}" ile eşleşen açık bir sunucu yok. Başka bir kelime dene.`)
      : empty(scene("sunucu-yok"), "Burada ilk sen olabilirsin", "Henüz herkese açık bir sunucu yok. Kendininkini kur, ayarlarından keşfete aç.", button("Sunucu oluştur", () => createServerFlow(), { kind: "primary", icon: "plus" })));
  async function load() {
    const me = ++turn;
    if (!list.length) fill(grid, [0, 1, 2, 3, 4, 5].map(() => h("div.skeleton", { style: { height: "252px", borderRadius: "16px" } })));
    grid.setAttribute("aria-busy", "true");
    try { const found = await api.get("/discover", { q: input.value.trim() }); if (me !== turn) return; list = found; draw(); if (!input.value) fill(intro, demo(found)); }
    catch (e) { if (me === turn) { list = []; fill(grid, loadError(e, load)); } }
    if (me === turn) grid.removeAttribute("aria-busy");
  }
  input.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(load, 220); });
  load();
  const off = on("server_add server_remove", () => { fill(intro); if (list.length) draw(); });
  return () => { off(); clearTimeout(timer); turn = -1; };
});

registerView("invite", (el, { code }) => {
  const box = h("div.invite-card", null, spinner());
  let gone = false;
  add(el, h("div.invite-page", null, iconButton("menu", "Menü", openNav, { class: "nav-toggle" }), box));
  async function load() {
    fill(box, spinner());
    try {
      const { server: s, joined, expires_at } = await api.get(`/invites/${encodeURIComponent(code || "")}`);
      if (gone) return;
      const main = joined ? button("Sunucuya git", () => enterServer(s.id), { kind: "primary wide" })
        : button("Daveti kabul et", busy(async () => { await api.post(`/invites/${encodeURIComponent(code)}`); enterServer(s.id); }), { kind: "primary wide" });
      fill(box, banner(s), serverIcon(s, 84), h("div.invite-text", null, h("p.muted", null, joined ? "Zaten buradasın" : `${S.me.name}, ${s.demo ? "bir göz at" : "seni bekliyorlar"}`), h("h1", null, s.name), demoTag(s), s.description && h("p", null, s.description), s.demo && h("p.muted", null, "Buradaki konuşmaları botlar yapar, hepsi BOT rozeti taşır."), counts(s), !joined && expires_at && h("p.muted", null, `Bu davet ${dayOf(expires_at).toLocaleLowerCase("tr")} ${timeOf(expires_at)} saatine kadar geçerli.`)),
        h("div.invite-actions", null, main, button(joined ? "Ana sayfa" : "Şimdi değil", () => go(""), { kind: "ghost wide" })));
      main.focus({ preventScroll: true });
    } catch (e) {
      if (gone) return;
      fill(box, e.status === 404 ? empty(scene("davet"), "Bu davet artık geçmiyor", "Bağlantı yenilenmiş ya da eksik kopyalanmış olabilir. Gönderen kişiden yenisini iste.", button("Keşfete bak", () => go("kesfet"), { kind: "primary" }), button("Ana sayfa", () => go(""))) : loadError(e, load));
    }
  }
  load();
  return () => { gone = true; };
});

// Hiç kanalı olmayan (ya da hiçbirini göremediğin) sunucu
registerView("server", (el, { serverId }) => {
  const s = S.servers.get(serverId);
  if (s.channels.length) return enterServer(serverId);
  add(el, topbar("hash", s.name), can(serverId, PERM.MANAGE_CHANNELS) ? empty(scene("bos-kanal"), "Burada henüz kanal yok", "Sohbet başlasın diye ilk kanalı sen aç.", button("Kanal oluştur", () => createChannelModal(serverId), { kind: "primary", icon: "plus" }))
    : empty(scene("bos-kanal"), "Görebildiğin bir kanal yok", "Bir yönetici sana rol verdiğinde ya da kanal açtığında burada görünür."));
  return on("channel_create server_refresh", () => S.servers.get(serverId)?.channels.length && enterServer(serverId));
});
