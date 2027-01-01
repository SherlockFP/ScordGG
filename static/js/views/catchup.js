// "Kaçırdıkların" penceresi: okunmamışların sohbet sohbet özeti. Veriyi sunucu o an mesajlardan hesaplar (scord/catchup.py).
import * as api from "../api.js";
import { S, channel, setPref, user, named } from "../store.js";
import { add, ago, avatar, busy, button, dayOf, empty, fill, h, icon, iconButton, modal, serverIcon, spinner, timed, timeOf, toast, botTag } from "../ui.js";
import { plain } from "../format.js";
import { go } from "../router.js";
import { scene } from "../art.js";
import { countText } from "../away.js";
import { goMessage, markRead } from "./chat.js";
import { summary } from "./message.js";
import { openSpot } from "./saved.js";

const KIND = { mention: ["at-sign", "Senden bahsetti"], reply: ["reply", "Seni yanıtladı"], question: ["message-circle-question-mark", "Soru"], poll: ["chart-column", "Anket"], top: ["flame", "Çok tepki aldı"] };
const last = () => +localStorage.getItem("scord_catchup_since") || Date.now() - 864e5;

/** since: bu andan beri duyurulan etkinlikler yeni sayılır. Verilmezse son özetten beri. */
export async function openCatchup(since = last()) {
  const list = h("div.cu-list"), sub = h("p.cu-sub", { role: "status" }), all = button("Tümünü okundu say", null, { icon: "check-check", kind: "primary", hidden: true });
  const m = modal({ title: "Kaçırdıkların", size: "catchup", body: [sub, list, h("div.row.end", null, all)] });
  const leave = fn => () => { m.close(); fn(); };
  const jump = (g, msg) => leave(() => channel(g.channel_id) ? goMessage(g.channel_id, msg.id, msg.thread_id) : openSpot({ ...g, message_id: msg.id, thread_id: msg.thread_id }));
  const item = (g, { kind, message: msg }) => h("button.cu-item", { type: "button", onclick: jump(g, msg), "aria-label": `${KIND[kind][1]}, ${named(msg.author)}: ${summary(msg)}` }, h("span.cu-kind", { class: `k-${kind}`, "data-tip": KIND[kind][1] }, icon(KIND[kind][0], 15)),
    h("span.grow", null, h("b", null, msg.author.name), " ", botTag(msg.author), " ", h("span", null, kind === "poll" ? msg.meta.question : plain(summary(msg)))), kind === "top" && h("span.cu-hot", null, msg.reactions.slice(0, 2).map(r => r.emoji.startsWith(":") ? "⭐" : r.emoji).join(""), ` ${msg.reactions.reduce((n, r) => n + r.users.length, 0)}`), h("time", timed(msg.created_at), ago(msg.created_at)));
  function group(g) {
    const s = S.servers.get(g.server_id), c = channel(g.channel_id), others = g.writers - g.people.length;
    const el = h("section.cu-group", null, h("header", null, s ? serverIcon(s, 34) : g.peer ? avatar(user(g.peer), 34, { status: true }) : h("span.choose-icon", null, icon("users", 17)),
      h("button.cu-where", { type: "button", onclick: jump(g, g.items[0]?.message || g.latest) }, h("b.ellipsis", null, s ? `#${c?.name || g.where}` : g.where), h("small.ellipsis", null, [s?.name, g.unread ? `${g.unread} yeni` : "Konuda yeni", g.peer ? "" : `${g.people.slice(0, 2).map(named).join(", ")}${others + Math.max(0, g.people.length - 2) ? ` ve ${others + Math.max(0, g.people.length - 2)} kişi daha` : ""} yazdı`].filter(Boolean).join(", "))),
      g.mentions > 0 && h("span.badge", null, g.mentions), iconButton("check", `${s ? `#${c?.name}` : g.where}: okundu say`, busy(async () => { await markRead(g.channel_id, g.last_message_id); el.remove(); if (!list.querySelector(".cu-group")) done(); }), { class: "small" })),
      g.items.length ? g.items.map(i => item(g, i)) : h("button.cu-item", { type: "button", onclick: jump(g, g.latest) }, h("span.cu-kind", null, icon("message-circle", 15)), h("span.grow", null, h("b", null, g.latest.author.name), " ", botTag(g.latest.author), " ", h("span", null, plain(summary(g.latest)))), h("time", timed(g.latest.created_at), ago(g.latest.created_at))));
    return el;
  }
  const done = () => { all.hidden = true; sub.textContent = ""; fill(list, empty(scene("kutlama", 170), "Her şeyi okudun", "Yeni mesajlar geldiğinde özetleri burada olur.")); };
  async function load() {
    fill(list, spinner());
    try {
      const d = await api.get("/me/catchup", { since });
      localStorage.setItem("scord_catchup_since", Date.now());
      if (!d.groups.length && !d.events.length) return done(), d.quiet && (sub.textContent = `Sessize aldığın ${d.quiet} sohbette yeni mesaj var.`);
      sub.textContent = [countText(d), d.quiet && `sessize aldığın ${d.quiet} sohbet hariç`].filter(Boolean).join(", "); all.hidden = !d.groups.length;
      fill(list, d.groups.map(group)); // sunucu bahsetmeleri, sonra özel sohbetleri öne koyar
      if (d.events.length) add(list, h("section.cu-group.cu-events", null, h("header", null, h("span.choose-icon", null, icon("calendar", 17)), h("b.grow", null, "Etkinlikler")), d.events.map(e => h("button.cu-item", { type: "button", onclick: leave(() => go(`s/${e.server_id}/etkinlikler`)) }, h("span.cu-kind", null, icon(e.fresh ? "sparkles" : "clock", 15)), h("span.grow", null, h("b", null, e.title), " ", h("span", null, S.servers.get(e.server_id)?.name)), h("time", null, e.starts_at < Date.now() ? "Başladı" : `${dayOf(e.starts_at)} ${timeOf(e.starts_at)}`)))));
    } catch (e) { fill(list, empty(null, "Özet hazırlanamadı", e.message, button("Tekrar dene", load, { icon: "refresh-cw" }))); }
  }
  all.onclick = busy(async () => { await api.post("/me/read"); if (Object.keys(S.me.settings.unread || {}).length) setPref("unread", {}); done(); toast("Hepsi okundu sayıldı.", { kind: "ok", ms: 2000 }); });
  load();
}
