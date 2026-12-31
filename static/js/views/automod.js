// Sunucu ayarlarındaki "Otomatik koruma" bölümü. Kuralları sunucu uygular (scord/automod.py).
import * as api from "../api.js";
import { S } from "../store.js";
import { field, fill, h, icon, select, spinner, toggle } from "../ui.js";
import { loadError } from "./server-modals.js";
import { draftOf } from "./server-settings.js";

/** Enter ya da virgülle eklenen etiketler; yapıştırılan liste de bölünür. */
function tags(values, onchange, { label, placeholder, max }) {
  const input = h("input", { placeholder: values.length ? "" : placeholder, "aria-label": label, maxLength: 2000, spellcheck: false });
  const el = h("div.input.tag-box", { onclick: e => { if (e.target === el) input.focus(); } });
  const set = next => { values = next; onchange(values); draw(); };
  const take = () => { const add = input.value.split(/[,\n]/).map(v => v.trim().slice(0, 60)).filter(Boolean); input.value = ""; if (add.length) set([...new Set([...values, ...add])].slice(0, max)); };
  const draw = () => { const had = document.activeElement === input; input.placeholder = values.length ? "" : placeholder; fill(el, values.map(v => h("button.chip", { type: "button", "aria-label": `${v} kaldır`, onclick: () => { set(values.filter(x => x !== v)); input.focus(); } }, v, icon("x", 13))), input); if (had) input.focus(); };
  input.addEventListener("keydown", e => {
    if (e.key === "Enter" || e.key === ",") { e.preventDefault(); take(); input.focus(); }
    else if (e.key === "Backspace" && !input.value && values.length) { set(values.slice(0, -1)); input.focus(); }
  });
  input.addEventListener("paste", e => { const t = e.clipboardData.getData("text"); if (/[,\n]/.test(t)) { e.preventDefault(); input.value += t; take(); input.focus(); } });
  input.addEventListener("blur", take);
  draw();
  return el;
}
const choices = (list, value) => list.some(([v]) => v === value) ? list : [...list, [value, String(value)]];
const own = () => [location.hostname, ...S.config.gifs ? ["giphy.com"] : []];

export async function automod(ctx) {
  fill(ctx.el, spinner());
  let config;
  try { config = await api.get(`/servers/${ctx.id}/automod`); } catch (e) { if (ctx.el.isConnected) fill(ctx.el, loadError(e, () => automod(ctx))); return; }
  const el = ctx.el; if (!el.isConnected) return;
  const form = draftOf(ctx, () => config, async diff => { config = await api.put(`/servers/${ctx.id}/automod`, { ...config, ...diff }); setTimeout(() => el.isConnected && form.refresh()); }, d => {
    const sites = h("div.am-more", { hidden: !d.links });
    const drawSites = () => fill(sites, field("İzin verilen siteler", tags(d.domains, v => form.set("domains", v), { label: "İzin verilen site ekle", placeholder: "youtube.com", max: 50 }), "Alt alan adları da geçer. SCORD bağlantıları için kendi adresini listede tut."));
    drawSites();
    const card = (ic, title, text, ...body) => h("section.stat-card.am-card", null, h("header", null, h("span.am-icon", null, icon(ic, 19)), h("div.grow", null, h("h3", null, title), h("p", null, text))), body);
    fill(el, h("p.ss-note", null, icon("shield-check", 18), h("span", null, "Kurala takılan mesaj hiç gönderilmez, yazana nedeni söylenir. Mesajları ya da üyeleri yönetebilenler bu kuralların dışındadır.")),
      card("ban", "Yasaklı kelimeler", "Kelimenin tamamı eşleşirse mesaj engellenir. Büyük küçük harf fark etmez.",
        field("", tags(d.words, v => form.set("words", v), { label: "Yasaklı kelime ekle", placeholder: "Kelimeyi yaz, Enter'a bas", max: 200 }), "Ekleri de kapsamak için sonuna yıldız koy: “elma*” elmalar ve elmayı da yakalar.")),
      card("link", "Bağlantılar", "Reklam ve sahte site bağlantılarını durdurur.",
        h("div.srv-boxed", null,
          toggle("Bağlantıları engelle", d.links, v => { form.set("links", v); sites.hidden = !v; if (v && !d.domains.length) { form.set("domains", own()); drawSites(); } }, "Yalnızca izin verdiğin sitelerin bağlantıları gönderilebilir."),
          toggle("Başka sunucu davetlerini engelle", d.invites, v => form.set("invites", v), "Bu sunucunun kendi daveti serbesttir.")), sites),
      card("siren", "Spam", "Sohbeti boğan mesajları keser.", h("div.two-up", null,
        field("Art arda mesaj", select(choices([[0, "Sınır yok"], ...[3, 4, 5, 6, 8].map(n => [n, `10 saniyede en çok ${n}`])], d.burst), d.burst, v => form.set("burst", +v))),
        field("Tek mesajda bahsetme", select(choices([[0, "Sınır yok"], ...[3, 5, 10, 20].map(n => [n, `En çok ${n} kişi ya da rol`])], d.mentions), d.mentions, v => form.set("mentions", +v))))),
      card("timer", "Kurala takılınca", "Mesaj her durumda engellenir ve denetim kaydına yazılır.",
        field("Ek olarak", select(choices([[0, "Bir şey yapma"], [5, "5 dakika sustur"], [10, "10 dakika sustur"], [60, "1 saat sustur"], [1440, "1 gün sustur"]], d.timeout), d.timeout, v => form.set("timeout", +v)))));
  });
}
