// Sunucu ayarları > Discord köprüsü (scord/bridge.py): botu ekleme, kod alma, bağlı kanallar, kanal listesini alma.
import * as api from "../api.js";
import { S, channel } from "../store.js";
import { busy, button, confirmBox, copy, fill, h, icon, iconButton, modal, popover, select, spinner, toast } from "../ui.js";
import { loadSheet } from "../decor.js";
import { loadError } from "./server-modals.js";

const STATE = {
  bagli: ["ok", "Bot Discord'a bağlı"], baglaniyor: ["", "Discord'a bağlanıyor…"], kopuk: ["bad", "Discord bağlantısı koptu, kendiliğinden yeniden deneniyor"],
  anahtar: ["bad", "Discord bot anahtarını kabul etmedi. Siteyi işleten SCORD_DISCORD_TOKEN değerini yenilemeli."],
  niyet: ["bad", "Discord geliştirici sayfasında, Bot bölümündeki Message Content Intent kapalı. Açılınca birkaç dakika içinde bağlanır."],
};
const card = (ic, title, text, ...body) => h("section.stat-card.am-card", null, h("header", null, h("span.am-icon", null, icon(ic, 19)), h("div.grow", null, h("h3", null, title), text && h("p", null, text))), body);
const outside = (href, text) => h("a", { href, target: "_blank", rel: "noopener noreferrer" }, text);

/** Anahtar yokken: siteyi işleten için kurulum adımları. */
const setup = () => card("key-round", "Önce bir Discord botu gerekir", "Bunu bir kez, siteyi işleten kişi yapar. Ücretsizdir, yaklaşık beş dakika sürer.",
  h("ol.dc-steps", null,
    h("li", null, outside("https://discord.com/developers/applications", "Discord geliştirici sayfasında"), " New Application ile bir uygulama aç."),
    h("li", null, "Soldaki Bot bölümünde ", h("b", null, "Message Content Intent"), " anahtarını aç ve kaydet."),
    h("li", null, "Aynı yerde Reset Token ile anahtarı al. Kimseyle paylaşma, buraya ya da sohbete yazma."),
    h("li", null, "Render > servis > Environment bölümüne ", h("code", null, "SCORD_DISCORD_TOKEN"), " adıyla yapıştır ve kaydet.")),
  h("p.muted", null, "Site yeniden açılınca bu sayfada botu davet etme düğmesi çıkar. Ayrıntısı README dosyasında."));

export async function discord(ctx) {
  const el = ctx.el; let timer, asked = 0, code = null, picked = "";
  ctx.cleanup(() => clearInterval(timer));
  fill(el, spinner()); loadSheet("discord");
  const load = async () => {
    const turn = ++asked;
    let d; try { d = await api.get(`/servers/${ctx.id}/discord`); } catch (e) { if (turn === asked && el.isConnected && !el.querySelector("section")) fill(el, loadError(e, load)); return; }
    if (turn === asked && el.isConnected) draw(d);
  };

  function draw(d) {
    const had = el.contains(document.activeElement) && document.activeElement.dataset.keep;
    if (code && d.links.some(l => l.channel_id === code.channel)) { code = null; toast("Kanal Discord'a bağlandı.", { kind: "ok" }); }
    if (code && code.expires_at < Date.now()) code = null;
    const [tone, text] = STATE[d.state] || [], guilds = [...new Map(d.links.map(l => [l.guild_id, l.guild]))];
    clearInterval(timer);
    fill(el,
      text && h("p.ss-note", { role: "status" }, h("i.dc-dot", { class: tone }), h("span", null, text)),
      d.state === "kapali" ? setup() : d.invite && connect(d),
      d.links.length > 0 && card("arrow-right-left", "Bağlı kanallar", null, h("div.ch-list", null, d.links.map(row))),
      guilds.map(([id, name]) => card("layout-grid", `${name}: kanal listesini al`, "Discord'da herkesin görebildiği yazı ve ses kanalları, kategorileriyle burada da oluşturulur. Aynı adda olanlar atlanır, mesajlar taşınmaz.",
        button("Kanalları göster", busy(() => structure(id, name)), { kind: "at-start", icon: "list" }))),
      h("p.ss-note", null, icon("info", 18), h("span", null, "Köprü yalnızca yazıları taşır. Discord ses kanallarına SCORD'dan girilemez. Discord hesabınla giriş de yoktur: Discord bunu yasaklar ve hesabını kapatabilir.")));
    if (had) el.querySelector(`[data-keep="${had}"]`)?.focus();
  }

  function connect(d) {
    const free = ctx.server.channels.filter(c => c.kind === "text" && !d.links.some(l => l.channel_id === c.id)), up = d.state === "bagli";
    if (!free.some(c => c.id === +picked)) picked = free[0]?.id || "";
    const warn = h("p.dc-warn", { hidden: true }), check = () => { const c = channel(+picked), secret = !!c?.view_roles.length; warn.hidden = !secret; warn.textContent = secret ? `#${c.name} özel bir kanal. Bağlarsan burada yazılanları Discord'daki kanalı gören herkes okur.` : ""; };
    const take = button("Kod al", busy(async () => { code = { ...await api.post(`/servers/${ctx.id}/discord/code`, { channel_id: +picked }), channel: +picked }; draw(d); el.querySelector("[data-keep=kopya]")?.focus(); }), { kind: "primary", disabled: !up || !free.length, "data-keep": "kod" });
    check();
    return card("link", "Kanal bağla", "Her köprü bir SCORD kanalını bir Discord kanalına bağlar. Yazılanlar iki tarafta da görünür.",
      h("ol.dc-steps", null,
        h("li", null, "Botu Discord sunucuna ekle. Orada Sunucuyu Yönet yetkin olmalı.", h("a.btn.at-start", { href: d.invite, target: "_blank", rel: "noopener noreferrer" }, icon("external-link", 17), h("span", null, "Botu davet et")), h("small", null, `İstediği izinler: ${d.needs.join(", ")}.`)),
        h("li", null, "Bağlanacak SCORD kanalını seç ve kod al.", h("div.dc-pick", null, free.length ? h("label.grow", null, h("span.sr-only", null, "SCORD kanalı"), select(free.map(c => [c.id, `#${c.name}`]), picked, v => { picked = v; check(); })) : h("p.muted.grow", null, "Bağlanmamış yazı kanalı kalmadı."), take), warn),
        h("li", null, "Discord'da bağlanacak kanala bu komutu yaz. Orada Kanalları Yönet ya da Webhook'ları Yönet yetkin olmalı.", code ? waiting(d) : h("code.dc-code.off", null, "/scord kod:········"))));
  }

  function waiting(d) {
    const said = `/scord kod:${code.code}`, left = h("span", { role: "timer" });
    const tick = () => { const s = Math.ceil((code?.expires_at - Date.now()) / 1000); if (!(s > 0)) return draw(d); left.textContent = `${Math.floor(s / 60)}.${String(s % 60).padStart(2, "0")}`; };
    timer = setInterval(tick, 1000); setTimeout(() => code && tick());
    return h("div.dc-wait", null, h("div.dc-pick", null, h("code.dc-code.secret", null, said), button("Kopyala", () => copy(said, "Komut kopyalandı"), { icon: "copy", "data-keep": "kopya" })), h("small", null, `Discord'da #${channel(code.channel)?.name} için bekleniyor. Kod tek kullanımlıktır, kalan süre `, left, "."));
  }

  function row(l) {
    const name = channel(l.channel_id)?.name || "kanal", url = `/servers/${ctx.id}/discord/${l.channel_id}`, set = paused => busy(async () => { await api.patch(url, { paused }); await load(); });
    return h("div.ch-row.dc-row", { dataset: { id: l.channel_id } }, icon("hash", 18), h("span.grow", null, h("b.ellipsis", null, `${name} ↔ Discord #${l.channel}`), h("small", { class: l.error ? "dc-bad" : "" }, l.error || `${l.guild}${l.paused ? ", duraklatıldı" : ""}`)),
      h("span.ch-tools", null,
        l.error && iconButton("refresh-cw", `${name}: tekrar dene`, set(false), { class: "small" }),
        !l.error && iconButton(l.paused ? "play" : "pause", `${name}: ${l.paused ? "sürdür" : "duraklat"}`, set(!l.paused), { class: "small", "data-keep": `d${l.channel_id}` }),
        iconButton("trash-2", `${name}: köprüyü kaldır`, async () => {
          if (await confirmBox({ title: "Köprü kaldırılsın mı?", body: `#${name} ile Discord'daki #${l.channel} ayrılır, iki kanala da haber yazılır. Gelmiş mesajlar kalır, Discord'dan gelen resim ve dosyalar artık açılmaz.`, label: "Kaldır", danger: true })) await busy(async () => { await api.del(url); await load(); })();
        }, { class: "small" })));
  }

  async function structure(id, name) {
    const url = `/servers/${ctx.id}/discord/structure/${id}`, list = await api.get(url), fresh = list.filter(c => !c.exists);
    const groups = new Map(); for (const c of fresh) (groups.get(c.category) || groups.set(c.category, []).get(c.category)).push(c);
    modal({ title: fresh.length ? `${fresh.length} kanal oluşturulacak` : "Eklenecek kanal yok", size: "small", subtitle: list.length > fresh.length ? `${list.length - fresh.length} kanal burada zaten var.` : null,
      body: fresh.length ? h("div.dc-tree", null, [...groups].map(([g, cs]) => h("section", null, h("h4", null, g || "Kategorisiz"), cs.map(c => h("div", null, icon(c.kind === "voice" ? "volume-2" : "hash", 16), h("span.ellipsis", null, c.name)))))) : h("p", null, `${name} sunucusunda herkese açık olup burada bulunmayan kanal yok.`),
      actions: fresh.length ? [{ label: "Vazgeç" }, { label: "Oluştur", kind: "primary", run: async () => { const r = await api.post(url); toast(`${r.created} kanal oluşturuldu.`, { kind: "ok" }); } }] : [{ label: "Kapat" }] });
  }

  ctx.on("discord server_refresh channel_create channel_delete", load);
  await load();
}

/** Bağlı kanalın başlığındaki düğme: yazılanların nereye gittiğini herkes görür. */
export const bridgePop = (anchor, d) => popover(anchor, h("div.dc-pop", null, h("b", null, d.paused ? "Discord köprüsü duraklatıldı" : "Bu kanal Discord'a bağlı"),
  h("p", null, d.paused ? `Şu an yazılanlar Discord'daki #${d.name} kanalına (${d.guild}) gitmiyor.` : `Burada yazdıkların adın ve profil resminle Discord'daki #${d.name} kanalında (${d.guild}) da görünür. Sildiğin ve düzenlediğin orada da değişir.`)));
