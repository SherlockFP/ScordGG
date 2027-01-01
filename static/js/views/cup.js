// Turnuva kartı: kayıt listesi, sonra eleme ağacı. Maçlar mesajın konusundadır; ağaçtan büyük pencerede açılır.
import * as api from "../api.js";
import { PERM, S, can, canSend, channel, display, user } from "../store.js";
import { avatar, busy, button, confirmBox, fill, h, icon, iconButton } from "../ui.js";
import { confetti } from "../art.js";
import { goChannel } from "../router.js";
import { loadMembers } from "../socket.js";
import { play } from "../sfx.js";
import { GAME_NAMES } from "./games.js";

const MOST = 16, LEAST = 4;
const ROUND = left => left === 1 ? "Final" : left === 2 ? "Yarı final" : left === 4 ? "Çeyrek final" : "İlk tur";

export function cup(el, m, openGame) {
  const id = m.id, ch = () => channel(m.channel_id), sid = ch()?.server_id, name = uid => uid === S.me.id ? "Sen" : display(user(uid), sid).name;
  const act = what => busy(() => api.post(`/messages/${id}/cup/${what}`).then(update));
  const tree = h("div.cup-tree", { tabIndex: 0, role: "group", "aria-label": "Turnuva ağacı" });
  let g = null;
  const person = (g, uid, match) => h("span.cup-side", { class: [uid === S.me.id && "me", match.winner && (match.winner === uid ? "won" : "out")].filter(Boolean).join(" ") },
    uid ? avatar(user(uid), 22) : h("i.cup-empty"), h("b.ellipsis", null, uid ? name(uid) : uid === 0 ? "Boş" : "?"), match.winner === uid && uid && icon("check", 13));
  function drawTree(old) {
    const at = tree.scrollLeft;
    fill(tree, g.rounds.map((round, r) => h("section.cup-round", null, h("h4", null, ROUND(round.length)), h("ol", null, round.map((match, i) => {
      const was = old?.rounds?.[r]?.[i], live = match.winner === null && match.message, fresh = was && JSON.stringify(was) !== JSON.stringify(match);
      const body = [person(g, match.a, match), person(g, match.b, match)], label = `${match.a ? name(match.a) : "Belli değil"} ve ${match.b ? name(match.b) : match.b === 0 ? "boş" : "belli değil"}${match.winner ? `, ${name(match.winner)} kazandı` : live ? ", oynanıyor" : ""}`;
      return h("li", { class: [live && "live", fresh && "fresh"].filter(Boolean).join(" ") }, match.message ? h("button.cup-match", { type: "button", "aria-label": label, onclick: busy(() => openGame(match.message)) }, body, match.draws > 0 && live && h("small", null, match.draws > 1 ? "Taş, kağıt, makas karar verecek" : "Berabere kaldı, yeniden oynanıyor")) : h("div.cup-match", { "aria-label": label, class: match.b === 0 || match.a === 0 ? "bye" : "" }, body));
    })))), g.winner && h("section.cup-round.cup-champ", null, h("h4", null, "Şampiyon"), h("div", null, icon("trophy", 34), avatar(user(g.winner), 52), h("b.ellipsis", null, name(g.winner)))));
    tree.scrollLeft = at;
  }
  function footer() {
    const mine = g.players.includes(S.me.id) && !g.gone.includes(S.me.id), boss = g.host === S.me.id || can(sid, PERM.MANAGE_MESSAGES), may = canSend(ch() || {});
    if (g.state === "waiting") {
      const wait = g.players.length < LEAST;
      return [h("span.grow", { role: "status" }, wait ? `Başlamak için ${LEAST - g.players.length} kişi daha gerekli` : boss ? "Herkes geldiyse başlat" : `${name(g.host)} başlatacak`),
        mine && iconButton("log-out", "Turnuvadan çık", act("leave"), { class: "small" }), !mine && may && g.players.length < MOST && button("Kaydol", act("join"), { kind: "primary small", icon: "user-plus" }), boss && button("Başlat", act("start"), { kind: mine ? "primary small" : "small", icon: "play", disabled: wait })];
    }
    if (g.state === "cancelled") return h("span.grow", null, "Turnuva tamamlanmadan kapandı");
    if (g.state === "done") return [h("b.grow", { role: "status", class: g.winner === S.me.id ? "won" : "" }, g.winner === S.me.id ? "Turnuvayı kazandın!" : `${name(g.winner)} turnuvayı kazandı`), may && button("Yeni turnuva", busy(async () => { const r = await api.post(`/channels/${m.channel_id}/cup`, { game: g.of, ...g.options }); goChannel(r.channel_id, r.id); }), { kind: "small", icon: "repeat" })];
    const match = mine && g.rounds.flat().find(x => x.winner === null && x.message && [x.a, x.b].includes(S.me.id));
    const out = mine && g.rounds.flat().some(x => x.winner !== null && x.winner !== S.me.id && [x.a, x.b].includes(S.me.id));
    return [h("span.grow", { role: "status" }, match ? `Rakibin: ${name(match.a === S.me.id ? match.b : match.a)}` : mine && !out ? "Sıradaki rakibin belli olunca haber veririz" : "Maça dokunup izleyebilirsin"),
      mine && !out && iconButton("log-out", "Çekil", async () => { if (await confirmBox({ title: "Turnuvadan çekil", body: "Açık maçın varsa rakibin kazanır.", label: "Çekil", danger: true })) act("leave")(); }, { class: "small" }),
      match && button("Maça gir", busy(() => openGame(match.message)), { kind: "primary small", icon: "swords" })];
  }
  function update(x) {
    const old = g; g = x.meta;
    const boss = g.host === S.me.id || can(sid, PERM.MANAGE_MESSAGES), body = g.state === "waiting" ? [h("ul.party-faces", null, g.players.map(uid => h("li", null, h("button.game-face", { type: "button", "data-profile": uid, "data-tip": name(uid), "aria-label": name(uid) + (uid === g.host ? ", turnuvayı kuran" : "") }, avatar(user(uid), 38)), uid === g.host && icon("crown", 14))), Array.from({ length: Math.max(0, 8 - g.players.length) }, () => h("li", { "aria-hidden": "true" }, h("span.game-seat", null, icon("user-plus", 16))))), h("p.party-note.cup-note", null, `${g.players.length} / ${MOST} kişi. Yenilen elenir, kuralar başlayınca çekilir. Sırası gelen 10 dakika oynamazsa maçı rakibi alır.`)] : g.rounds.length ? tree : h("p.party-note.cup-note", null, "Yeterli kişi toplanmadı.");
    if (g.rounds.length) drawTree(old);
    const focused = el.contains(document.activeElement) && document.activeElement.textContent;
    el.setAttribute("aria-label", `${GAME_NAMES[g.of]} turnuvası`);
    fill(el, h("header", null, icon("trophy", 16), h("b.grow", null, `${GAME_NAMES[g.of]} turnuvası`), g.options.minutes > 0 && ["satranc", "tavla"].includes(g.of) && h("span.chip", null, `${g.options.minutes} dk`),
      boss && ["waiting", "playing"].includes(g.state) && iconButton("x", "Turnuvayı kapat", async () => { if (await confirmBox({ title: "Turnuvayı kapat", body: "Süren maçlar sonuçsuz kalır.", label: "Kapat", danger: true })) act("cancel")(); }, { class: "small" })), body, h("footer", null, footer()));
    const now = JSON.stringify(old?.rounds) !== JSON.stringify(g.rounds) && tree.querySelector("li.live")?.closest(".cup-round"); // dar ekranda oynanan tur görünsün
    if (now) tree.scrollLeft = now.offsetLeft - tree.offsetLeft - 14;
    if (focused) [...el.querySelectorAll("button")].find(b => b.textContent === focused)?.focus({ preventScroll: true });
    if (!old && sid && g.players.some(p => user(p).username === "?")) loadMembers(sid).then(() => update({ meta: g })).catch(console.error);
    if (old?.state === "playing" && g.state === "done") { if (g.winner === S.me.id) { play("success"); setTimeout(() => el.isConnected && confetti(el), 600); } tree.scrollTo({ left: tree.scrollWidth, behavior: "smooth" }); }
  }
  return update;
}
