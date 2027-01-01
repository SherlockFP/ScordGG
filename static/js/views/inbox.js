// Bildirimler: güne göre gruplu liste. describe/openNotification notify.js tarafından da kullanılır.
import * as api from "../api.js";
import { S, channel, emit, on, relation } from "../store.js";
import { toast, timed } from "../ui.js";
import { openCatchup } from "../lazy.js";
import { goMessage } from "./chat.js";
import { summary } from "./message.js";
import { add, ago, avatar, button, busy, confirmBox, dayOf, empty, fill, fullTime, h, icon, iconButton, oops, segmented, spinner, timeOf, botTag } from "../ui.js";
import { emojiNode, plain } from "../format.js";
import { go, goChannel, registerView } from "../router.js";
import { openServer, topbar } from "../shell.js";
import { scene } from "../art.js";
import { accept, fullProfile, openProfile, wave } from "./profile.js";
import { badgeArt, badgeName } from "../badges.js";
import { openSpot } from "./saved.js";
import { reasonText } from "../format.js";
import { openServerSettings, openSettings, openStory } from "../lazy.js";

const server = d => S.servers.get(d.server_id)?.name || "Bir sunucu";
const place = d => { const c = channel(d.channel_id); return c?.server_id ? `#${c.name} kanalında` : c ? "grupta" : d.where ? `${d.where} içinde` : ""; };
// tür → [ikon, metin(veri), alıntı(veri)?]. Metin kişinin adından sonra gelir.
const KINDS = {
  mention: ["at-sign", d => `${place(d)} senden bahsetti`, d => d.text], reply: ["reply", d => `${place(d)} mesajını yanıtladı`, d => d.text],
  friend_request: ["user-plus", () => "arkadaşın olmak istiyor"], friend_accept: ["user-check", () => "arkadaşlık isteğini kabul etti"],
  unfriend: ["user-minus", () => "artık arkadaş listende değil"],
  server_gone: ["log-out", d => `${d.server} ${{ kicked: "sunucusundan çıkarıldın", banned: "sunucusundan yasaklandın" }[d.reason] || "sunucusu silindi"}`],
  post_like: ["heart", () => "gönderini beğendi", d => d.text], post_comment: ["message-circle", () => "gönderine yorum yaptı", d => d.text],
  follow: ["user-check", () => "seni takip etmeye başladı"], post_repost: ["repeat", () => "gönderini yeniden paylaştı", d => d.text], post_quote: ["quote", () => "gönderini alıntıladı", d => d.text],
  post_mention: ["at-sign", () => "akışta senden bahsetti", d => d.text], post_reply: ["reply", () => "yorumunu yanıtladı", d => d.text],
  post_report: ["flag", d => `bir gönderi raporlandı: ${reasonText(d.reason).toLocaleLowerCase("tr")}. Ayarlar, Site yönetimi bölümünden incele`, d => d.text],
  story_reaction: ["sparkles", () => "hikâyene tepki verdi"], wave: ["hand", () => "sana el salladı"],
  event: ["calendar", d => `${d.title} ${d.starts_at > Date.now() ? `${dayOf(d.starts_at).toLocaleLowerCase("tr")} ${timeOf(d.starts_at)} saatinde başlıyor` : "başladı"}`, d => server(d)],
  badge: ["medal", d => `${badgeName(d.badge)} rozetini kazandın`],
  level: ["trophy", d => `${server(d)} sunucusunda ${d.level}. seviyeye ulaştın`], game: ["gamepad-2", d => d.cup ? "turnuva maçın hazır, rakibin bekliyor" : d.joined ? "oyununa katıldı" : "seni oyuna davet etti"],
  reminder: ["alarm-clock", d => d.lost ? "hatırlatmak istediğin mesaj artık yok ya da ona erişemiyorsun" : d.message_id ? `hatırlatma: ${d.where}` : "hatırlatma", d => d.text],
  report: ["flag", d => `${server(d)} sunucusunda ${d.channel ? `#${d.channel} kanalından ` : ""}bir mesaj raporlandı: ${reasonText(d.reason).toLocaleLowerCase("tr")}`, d => d.text],
  report_done: ["shield-check", d => `${server(d)} yetkilileri raporunu inceledi${d.resolved ? " ve gereğini yaptı" : ", kurallara aykırı bulmadı"}`],
  warning: ["triangle-alert", d => `${server(d)} yetkilileri seni uyardı`, d => d.text],
  schedule_failed: ["calendar-clock", d => `${d.where ? `${d.where} için ` : ""}zamanladığın mesaj gönderilemedi. ${d.reason}`, d => d.text],
};
export function describe(n) {
  const [ic, text, quote] = KINDS[n.kind] || ["bell", () => "yeni bir bildirim"];
  const actor = ["event", "level", "reminder", "schedule_failed", "report", "report_done", "warning", "server_gone", "post_report"].includes(n.kind) ? null : n.actor;
  return { icon: ic, actor, text: text(n.data).trim(), quote: quote && plain(quote(n.data) || "") };
}
export function openNotification(n, anchor) {
  const d = n.data;
  if (n.kind === "schedule_failed") return go("kaydedilenler/zamanlanmis");
  if (n.kind === "reminder") return d.message_id ? openSpot(d).catch(oops) : go("kaydedilenler/hatirlaticilar");
  if (d.channel_id) return channel(d.channel_id) ? goChannel(d.channel_id, d.message_id) : oops(new Error("Bu kanala artık erişemiyorsun."));
  if (d.post_id) return go(`gonderi/${d.post_id}`);
  if (d.story_id) return openStory(d.story_id).catch(oops);
  if (d.server_id && !S.servers.has(d.server_id)) return oops(new Error("Bu sunucuda artık değilsin."));
  if (n.kind === "post_report") return openSettings("site");
  if (n.kind === "report") return openServerSettings(d.server_id, "raporlar");
  if (n.kind === "event") return go(`s/${d.server_id}/etkinlikler`);
  if (n.kind === "level") return go(`s/${d.server_id}/siralama`);
  if (n.kind === "badge") return fullProfile(S.me.id, "rozetler");
  if (d.server_id) return openServer(d.server_id);
  if (n.actor) openProfile(n.actor.id, anchor);
}

// scord/social.py FILTERS ile aynı
const GROUPS = { mention: ["mention", "reply", "post_mention", "post_reply"], social: ["friend_request", "friend_accept", "wave", "post_like", "post_comment", "story_reaction", "follow", "post_repost", "post_quote"] };
const fits = (n, only) => !only || (only === "other" ? !Object.values(GROUPS).flat().includes(n.kind) : GROUPS[only].includes(n.kind));
registerView("inbox", el => {
  let only = "";
  const tabs = segmented([["", "Tümü"], ["waiting", "Cevap bekleyenler"], ["mention", "Bahsetmeler"], ["social", "Arkadaşlar"], ["other", "Diğer"]], only, v => { only = v; clear.hidden = true; items = []; more = false; ++turn; loading = false; fill(list); load(); }, "Bildirim türü");
  const list = h("div.inbox"), tail = h("div.inbox-tail"), page = h("div.page", null, h("div.page-inner", null, tabs, list, tail));
  const clear = button("Temizle", async () => {
    if (!await confirmBox({ title: "Bildirimleri temizle", body: "Listedeki bütün bildirimler silinir. Mesajlar ve istekler yerinde kalır.", label: "Temizle", danger: true })) return;
    try { await api.del("/notifications"); items = []; draw(); } catch (e) { oops(e); }
  }, { kind: "small", icon: "check-check" });
  add(el, topbar("bell", "Bildirimler", button("Kaçırdıkların", () => openCatchup(), { kind: "small", icon: "history" }), clear), page);
  let items = [], more = false, loading = false, alive = true, turn = 0;

  const extra = n => {
    if (n.kind === "friend_request") return relation(n.actor?.id) === "in" ? h("div.row", null, button("Kabul et", busy(e => accept(n.actor.id, e.currentTarget)), { kind: "small soft", icon: "check" }), button("Reddet", busy(() => api.del(`/friends/${n.actor.id}`)), { kind: "small" }))
      : relation(n.actor?.id) === "friend" && h("span.chip", null, icon("user-check", 14), "Arkadaşsınız");
    if (n.kind === "wave") return button("Sen de salla", busy(async e => { const b = e.currentTarget; await wave(n.actor.id); b.replaceWith(h("span.chip", null, icon("check", 14), "Selamlaştınız")); }), { kind: "small", icon: "hand" });
    if (n.kind === "story_reaction") return h("span.inbox-reaction", null, emojiNode(n.data.reaction));
    if (n.kind === "game") return button("Oyna", () => openNotification(n), { kind: "small" });
  };
  const row = (n, fresh) => {
    const d = describe(n);
    return h("article.inbox-row", { class: [n.seen ? "" : "new", fresh ? "soc-in" : ""].join(" "), "data-actor": n.kind === "friend_request" ? n.actor?.id : null },
      h("button.inbox-main", { type: "button", onclick: e => openNotification(n, e.currentTarget) },
        h("span.inbox-face", { class: `k-${n.kind}` }, d.actor ? avatar(d.actor, 42) : n.kind === "badge" ? badgeArt(n.data.badge, 48) : h("i.inbox-solo", null, icon(d.icon, 20)), d.actor && h("i.inbox-kind", null, icon(d.icon, 12))),
        h("span.grow", null, h("span.inbox-text", null, d.actor && h("b", null, d.actor.name), " ", botTag(d.actor), " ", d.actor ? d.text : d.text[0].toLocaleUpperCase("tr") + d.text.slice(1)), d.quote && h("span.inbox-quote.ellipsis", null, d.quote), h("small", timed(n.created_at), ago(n.created_at)))),
      extra(n), iconButton("x", "Bildirimi kaldır", busy(async e => {
        const r = e.currentTarget.closest(".inbox-row"), box = r.parentElement;
        await api.del(`/notifications/${n.id}`); items = items.filter(i => i !== n); r.remove(); if (!box.querySelector(".inbox-row")) box.remove(); if (!items.length) draw();
      }), { class: "small inbox-drop" }));
  };
  const group = day => [...list.children].find(s => s.dataset.day === day);
  const section = day => h("section", { "data-day": day }, h("h2", null, day));
  const draw = () => {
    clear.hidden = !items.length;
    if (!items.length) return fill(list, only ? empty(scene("bildirim-yok", 150), "Bu türde bildirim yok", "Diğer sekmelere bakabilirsin.") : empty(scene("bildirim-yok", 170), "Hepsi bu kadar", "Biri senden bahsettiğinde, istek gönderdiğinde ya da gönderini beğendiğinde burada görürsün."));
    list.replaceChildren();
    items.forEach(append);
  };
  const append = n => { const day = dayOf(n.created_at); (group(day) || list.appendChild(section(day))).append(row(n)); };
  const seen = () => { if ((S.unseen || items.some(n => !n.seen)) && !document.hidden) api.post("/notifications/seen").then(() => { items.forEach(n => { n.seen = true; }); S.unseen = 0; emit("seen"); }).catch(oops); };
  async function load() {
    if (loading) return; loading = true;
    const mine = turn;
    fill(tail, spinner());
    if (only === "waiting") return waiting(mine);
    try {
      const d = await api.get("/notifications", { before: items.at(-1)?.id, only });
      if (!alive || mine !== turn) return;
      const first = !items.length;
      items.push(...d.items); more = d.more; fill(tail);
      if (first) draw(); else d.items.forEach(append);
      if (first) seen();
    } catch (e) { fill(tail, h("div.post-none", null, h("p.muted", null, e.message), button("Tekrar dene", load, { kind: "small" }))); more = false; }
    finally { if (mine === turn) loading = false; }
  }
  // ── Cevap bekleyenler ──
  const ASK = { question: ["message-circle-question-mark", "sana soruyor"], mention: ["at-sign", "senden bahsetti"], reply: ["reply", "seni yanıtladı"] };
  async function waiting(mine) {
    try {
      const d = await api.get("/me/waiting"); if (!alive || mine !== turn) return;
      fill(tail); more = false;
      const none = () => fill(list, empty(scene("bildirim-yok", 150), "Cevap bekleyen yok", "Sana sorulan, senden bahseden ya da seni yanıtlayan mesajlar, sen cevaplayana kadar burada durur."));
      if (!d.items.length) return none();
      const where = w => w.peer ? "özel mesajda" : w.server_id ? `#${channel(w.channel_id)?.name || w.where} kanalında` : w.where;
      const open = async w => { if (channel(w.channel_id)) goMessage(w.channel_id, w.message.id, w.message.thread_id); else await openSpot({ ...w, message_id: w.message.id, thread_id: w.message.thread_id }); };
      const drop = async (w, r) => {
        await api.put(`/messages/${w.message.id}/dismiss`); const next = r.nextElementSibling, box = r.parentElement; r.remove(); if (!box.querySelector(".inbox-row")) none();
        toast("Listeden çıkarıldı.", { ms: 5000, action: { label: "Geri al", run: () => api.del(`/messages/${w.message.id}/dismiss`).then(() => { if (!box.isConnected) fill(list, box); box.insertBefore(r, next?.isConnected ? next : null); }).catch(oops) } });
      };
      fill(list, h("p.muted.wait-note", null, "Son 14 gün. Yanıtladığında, tepki verdiğinde ya da hemen ardından yazdığında kendiliğinden düşer."), h("section", null, d.items.map(w => { const m = w.message, [ic, text] = ASK[w.kind];
        const r = h("article.inbox-row.waiting", null, h("button.inbox-main", { type: "button", onclick: () => open(w).catch(oops) },
          h("span.inbox-face", null, avatar(m.author, 42), h("i.inbox-kind", null, icon(ic, 12))), h("span.grow", null, h("span.inbox-text", null, h("b", null, m.author.name), ` ${where(w)} ${text}`), h("span.inbox-quote", null, plain(summary(m)).slice(0, 220)), h("small", timed(m.created_at), ago(m.created_at)))),
          button("Yanıtla", busy(async () => { await open(w); const go = () => emit("chat:reply", { m, thread: !!m.thread_id }); setTimeout(go, 400); }), { kind: "small soft", icon: "reply" }), iconButton("x", "Listeden çıkar", busy(() => drop(w, r)), { class: "small inbox-drop" }));
        return r; })));
    } catch (e) { fill(tail, h("div.post-none", null, h("p.muted", null, e.message), button("Tekrar dene", load, { kind: "small" }))); }
    finally { if (mine === turn) loading = false; }
  }
  const watcher = new IntersectionObserver(e => { if (e[0].isIntersecting && more) load(); }, { root: page, rootMargin: "400px" });
  watcher.observe(tail);
  clear.hidden = true;
  load();
  const offs = [
    on("notification", n => {
      if (only === "waiting" || loading && !items.length || !fits(n, only)) return;
      items.unshift(n);
      if (items.length === 1) draw();
      else { const day = dayOf(n.created_at); let s = group(day); if (!s) list.prepend(s = section(day)); s.firstChild.after(row(n, true)); }
      seen();
    }),
    on("relation", d => {
      const asked = i => i.kind === "friend_request" && i.actor?.id === d.user.id; if (!items.some(asked)) return;
      if (!d.kind) items = items.filter(i => !asked(i)); // geri çekilen ya da reddedilen istek listede kalmaz
      draw();
    }),
  ];
  document.addEventListener("visibilitychange", seen);
  return () => { alive = false; watcher.disconnect(); offs.forEach(f => f()); document.removeEventListener("visibilitychange", seen); };
});
