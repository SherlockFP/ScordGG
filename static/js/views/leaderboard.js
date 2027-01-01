// Seviye sıralaması: ilk üç kürsüde, gerisi ilerleme çubuklu listede.
import * as api from "../api.js";
import { S, display, on } from "../store.js";
import { loadMembers } from "../socket.js";
import { add, avatar, button, empty, fill, h, icon, spinner, botTag } from "../ui.js";
import { scene } from "../art.js";
import { registerView } from "../router.js";
import { openServer, topbar } from "../shell.js";
import { loadError } from "./server-modals.js";

const num = n => n.toLocaleString("tr-TR");
const need = level => 50 * level * level; // sunucudaki floor(sqrt(xp/50)) formülünün tersi
const progress = r => (r.xp - need(r.level)) / (need(r.level + 1) - need(r.level));
const bar = r => h("div.xp-bar", { role: "progressbar", "aria-label": `${r.level + 1}. seviyeye ilerleme`, "aria-valuenow": Math.round(progress(r) * 100), "aria-valuemin": 0, "aria-valuemax": 100 }, h("i", { style: { width: `${progress(r) * 100}%` } }));

registerView("leaderboard", (el, { serverId }) => {
  const page = h("div.page-inner", null, spinner());
  let gone = false, timer, first = true;
  add(el, topbar("trophy", "Sıralama"), h("div.page", null, page));
  const person = r => { const u = display(r.user, serverId); return h("button.lb-name", { type: "button", "data-profile": r.user.id, style: { color: u.color } }, h("span.ellipsis", null, u.name), botTag(u)); };
  const plinth = r => h("li", { class: `place-${r.rank}` }, r.rank === 1 && icon("crown", 26), avatar(display(r.user, serverId), r.rank === 1 ? 84 : 64), person(r), h("small", null, `${num(r.xp)} XP`), h("div.plinth", null, h("b", null, r.rank), h("span", null, `Seviye ${r.level}`)));
  const row = r => h("li.lb-row", { class: r.user.id === S.me.id ? "me" : "" }, h("b.lb-rank", null, r.rank), avatar(r.user, 38, { status: true }),
    h("div.grow", null, h("div.lb-line", null, person(r), h("small", null, `${num(r.xp)} / ${num(need(r.level + 1))} XP`)), bar(r)), h("span.lb-level", null, h("small", null, "Seviye"), h("b", null, r.level)));

  async function load() {
    try {
      const [list] = await Promise.all([api.get(`/servers/${serverId}/leaderboard`), loadMembers(serverId)]);
      if (gone) return;
      const ranked = list.filter(r => r.xp > 0), me = list.find(r => r.user.id === S.me.id);
      if (!ranked.length) return fill(page, empty(scene("bos-kanal"), "Yarış henüz başlamadı", "Kanallarda sohbet ettikçe XP kazanılır. İlk mesajı atan öne geçer.", button("Sohbete git", () => openServer(serverId), { kind: "primary" })));
      const top = ranked.slice(0, 3);
      page.classList.toggle("still", !first); first = false;
      fill(page, h("ol.podium", { class: `of-${top.length}` }, top.map(plinth)),
        me && h("section.my-level", null, h("div.lb-line", null, h("b", null, `${me.level}. seviyedesin`), h("small", null, `${me.level + 1}. seviyeye ${num(need(me.level + 1) - me.xp)} XP kaldı`)), bar(me), h("small", null, "Her mesaj 15 ile 25 arası XP verir, dakikada en çok bir mesaj sayılır.")),
        ranked.length > 3 && h("ol.lb-list", null, ranked.slice(3).map(row)));
    } catch (e) { if (!gone) fill(page, loadError(e, load)); }
  }
  load();
  // XP her mesajda yayınlanmaz: sunucuda konuşuldukça en çok 10 saniyede bir tazelenir
  const refresh = () => { timer ||= setTimeout(() => { timer = null; load(); }, 10_000); };
  const offs = [on("message", d => d.server_id === serverId && d.message.kind !== "system" && refresh()), on("member_add member_remove", d => d.server_id === serverId && refresh())];
  return () => { gone = true; clearTimeout(timer); offs.forEach(f => f()); };
});
