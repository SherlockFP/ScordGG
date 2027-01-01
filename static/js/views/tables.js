// Masa oyunları (satranç, tavla) ve turnuva: lazy.js üzerinden, sohbette ilk kart görülünce iner. Kart bir kez kurulur, sonra yerinde güncellenir:
// taşlar eski yerinden kayar, odak ve sürükleme bozulmaz. Kuralların hepsi sunucudadır; yapılabilecek hamleler meta.legal içinde gelir.
import * as api from "../api.js";
import { S, channel, display, named, on, user } from "../store.js";
import { add, avatar, botTag, busy, button, confirmBox, copy, fill, h, icon, iconButton, menu, modal, oops, toast } from "../ui.js";
import { confetti } from "../art.js";
import { goChannel } from "../router.js";
import { loadMembers } from "../socket.js";
import { play } from "../sfx.js";
import { loadSheet } from "../decor.js";
import { gameCard } from "./games.js";
import { chess, pgn } from "./chess.js";
import { tavla } from "./tavla.js";
import { cup } from "./cup.js";

const GAMES = { satranc: [chess, "Satranç", "chess-knight"], tavla: [tavla, "Tavla", "dices"] };
const WHY = { mat: "Şah mat", pat: "Pat, oynanacak hamle yok", tekrar: "Aynı konum üç kez oluştu", elli: "Elli hamledir taş alınmadı", malzeme: "Mat edecek taş kalmadı", anlasma: "Anlaşarak", pes: "Rakip pes etti", sure: "Süre bitti", terk: "Rakip gelmedi", mars: "Mars, iki sayı", toplama: "Pullarını topladı" };

// ── Saat ── Kalan süre sunucunun saatine göre gösterilir; aradaki fark bir kez ölçülür.
let skew = null, measuring = null;
const measure = id => measuring ||= api.get(`/messages/${id}/game`).then(r => { skew = r.now - Date.now(); }).catch(() => { measuring = null; });
const now = () => Date.now() + (skew || 0), ticking = new Set();
setInterval(() => { for (const t of ticking) if (!t.el.isConnected && t.seen) ticking.delete(t); else if (t.el.isConnected) { t.seen = true; if (!document.hidden) t.tick(); } }, 250);
const clockText = ms => ms < 10_000 ? (Math.max(0, ms) / 1000).toFixed(1).replace(".", ",") : `${Math.floor(ms / 60_000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;
const write = (el, text) => { if (el.textContent !== text) el.textContent = text; }; // aynı yazıyı yazmak da sayfayı yeniden hesaplatır

/** games.js içindeki boş kartı doldurur; bundan sonra el.update(m) yerinde günceller. */
export async function mount(el, last) {
  await loadSheet("tables");
  const card = last().meta.game === "turnuva" ? cup(el, last(), openGame) : table(el, last());
  el.update = card; card(last());
  el.classList.remove("late");
}

function table(el, m0) {
  const id = m0.id, [board, title, ic] = GAMES[m0.meta.game], sid = channel(m0.channel_id)?.server_id;
  const name = uid => uid === S.me.id ? "Sen" : named(display(user(uid), sid));
  const big = el.classList.contains("big");
  let g = null, sent = false;
  /** Hamleyi yollar; yanıt gelene dek ikinci hamle gitmez. Hata olursa tahta eski haline döner. */
  async function act(move, { quiet = false } = {}) {
    if (sent) return false;
    sent = true;
    try { update(await api.post(`/messages/${id}/move`, { move })); return true; }
    catch (e) { if (!quiet) oops(e); view.update(g, null, context()); return false; }
    finally { sent = false; }
  }
  const view = board({ act, big });
  const bars = [0, 1].map(i => ({ el: h("div.tb-player", { class: `p${i}` }), clock: h("b.tb-clock", { role: "timer" }) }));
  const head = h("header", null, icon(ic, 16), h("b.grow", null, title)), foot = h("footer"), stage = h("div.tb-stage", null, view.el), moves = big && view.moves ? h("ol.tb-moves", { "aria-label": "Hamleler", tabIndex: 0 }) : null;
  const ticker = { el, tick };
  // Tahtada sürüklemek mesajı sağa kaydırıp yanıtlamasın, çift dokunuş tepki vermesin
  for (const ev of ["pointerdown", "dblclick"]) stage.addEventListener(ev, e => e.stopPropagation());
  const mine = () => g.players.indexOf(S.me.id), context = () => ({ mine: mine(), myTurn: g.state === "playing" && g.turn === S.me.id, name });

  function tick() {
    if (!g) return;
    const running = g.clock && g.ply >= 2 && g.state === "playing";
    if (g.clock) bars.forEach((b, i) => {
      const left = g.clock[i] - (running && g.turn === g.players[i] ? now() - g.at : 0);
      write(b.clock, clockText(left)); b.clock.classList.toggle("low", left < 20_000 && g.state === "playing");
    });
    const wait = foot.querySelector(".tb-wait"), left = g.deadline - now();
    if (wait) { const hide = !(g.state === "playing" && !running && left < 15 * 60_000); if (wait.hidden !== hide) wait.hidden = hide; if (!wait.hidden) write(wait, clockText(left)); }
  }

  function paintBar(i) {
    const uid = g.players[i], won = g.winner === uid && uid, b = bars[i];
    b.el.classList.toggle("turn", g.state === "playing" && g.turn === uid); b.el.classList.toggle("won", !!won);
    fill(b.el, uid ? h("button.game-face", { type: "button", "data-profile": uid, "aria-label": user(uid).name }, avatar(user(uid), 30)) : h("span.game-seat", null, icon("user-plus", 15)),
      h("span.grow", null, h("b.ellipsis", null, uid ? name(uid).replace(/ \(bot\)$/, "") : "Boş yer", won && icon("crown", 14)), h("small.tb-sub", null, uid && botTag(user(uid)), view.side(g, i))), g.clock && b.clock);
  }

  function actions() {
    const me = mine(), more = [];
    if (g.state === "playing" && me >= 0) {
      if (g.game === "satranc") more.push({ label: "Berabere teklif et", icon: "heart-handshake", disabled: g.offer === me, run: () => act("berabere").then(ok => ok && toast("Teklifin iletildi.")) });
      more.push({ label: "Pes et", icon: "flag", danger: true, run: async () => { if (await confirmBox({ title: "Pes et", body: `Oyunu ${name(g.players[1 - me])} kazanır.`, label: "Pes et", danger: true })) act("pes"); } });
    }
    if (g.san?.length) more.unshift({ label: "PGN kopyala", icon: "copy", run: () => copy(pgn(g, g.players.map(p => user(p).name), m0.created_at), "Oyunun PGN metni kopyalandı") });
    return more;
  }

  function status() {
    const me = mine(), turn = g.turn === S.me.id, wait = h("time.tb-wait", { hidden: true, "data-tip": "Bu süre dolarsa oyun biter" });
    if (g.state === "waiting") return me >= 0 ? [h("span.grow", { role: "status" }, "Rakip bekleniyor"), h("span.g-dots", { "aria-hidden": "true" }, h("i"), h("i"), h("i"))]
      : [h("span.grow", null, `${name(g.players[0])} rakip arıyor`), button("Oyuna katıl", busy(() => api.post(`/messages/${id}/join`)), { kind: "primary small", icon: "swords" })];
    if (g.state === "cancelled") return [h("span.grow", { role: "status" }, "Oyun başlamadan kapandı"), me >= 0 && !g.cup && again()];
    if (g.state === "done") {
      const won = g.winner === S.me.id, why = g.reason === "pes" && !won && me >= 0 ? "Pes ettin" : g.reason === "terk" && !won && me >= 0 ? "Süresinde oynanmadı" : WHY[g.reason];
      return [h("span.grow.tb-end", { role: "status" }, h("b", { class: won ? "won" : "" }, g.winner === "draw" ? "Berabere" : won ? "Kazandın!" : `${name(g.winner)} kazandı`), h("small", null, why)), me >= 0 && !g.cup && again()];
    }
    if (g.offer === 1 - me && me >= 0) return [h("span.grow", { role: "status" }, `${name(g.players[1 - me])} beraberlik istiyor`), button("Kabul et", () => act("berabere"), { kind: "primary small" }), button("Reddet", () => act("ret"), { kind: "small" })];
    return [h("span.grow.ellipsis", { role: "status" }, view.say(g, context()) || (turn ? "Sıra sende" : `${name(g.turn)} düşünüyor`)), wait];
  }
  const again = () => button(g.rematch ? "Rövanşa git" : "Rövanş", busy(async () => { const r = await api.post(`/messages/${id}/rematch`); el.closest("dialog") ? openGame(r.id) : goChannel(r.channel_id, r.id); }), { kind: "small", icon: "repeat" });

  function update(m) {
    const old = g; if (old && (old.at > m.meta.at || JSON.stringify(old) === JSON.stringify(m.meta))) return; // hamlenin yanıtı ile canlı olay aynı durumu iki kez, belki ters sırada getirir
    g = m.meta;
    const me = mine(), flip = me === 1, over = old?.state === "playing" && g.state !== "playing";
    if (!old) {
      el.setAttribute("aria-label", `${title} oyunu`);
      fill(el, head, bars[flip ? 0 : 1].el, stage, bars[flip ? 1 : 0].el, moves, foot);
      el.classList.toggle("flip", flip);
      add(head, me < 0 && g.state !== "waiting" && h("span.chip.tb-watch", { "data-tip": "İzliyorsun" }, icon("eye", 13), h("span", null, "İzliyorsun")), view.chip(g) && h("span.chip", null, view.chip(g)),
        iconButton("ellipsis", "Oyun menüsü", e => menu(e.currentTarget, actions().length ? actions() : [{ title: "Oyun başlayınca seçenekler burada" }]), { class: "small" }), !big && iconButton("maximize", "Büyük aç", () => openGame(id), { class: "small" }));
      if (sid && g.players.some(p => p && user(p).username === "?")) loadMembers(sid).then(() => { paintBar(0); paintBar(1); }).catch(console.error);
    } else if (flip !== el.classList.contains("flip")) { bars[0].el.before(stage); el.classList.toggle("flip", flip); stage.before(bars[flip ? 0 : 1].el); stage.after(bars[flip ? 1 : 0].el); } // katılan kişi kendi tarafını altta görür
    el.classList.toggle("my-turn", context().myTurn); el.classList.toggle("over", g.state === "done");
    paintBar(0); paintBar(1);
    const focused = foot.contains(document.activeElement); fill(foot, status()); if (focused) foot.querySelector("button")?.focus();
    view.update(g, old, context());
    if (moves) { fill(moves, view.moves(g)); moves.scrollTop = moves.scrollHeight; }
    if (g.state === "playing") { if (g.deadline || g.clock) measure(id).then(tick); ticking.add(ticker); } else ticking.delete(ticker);
    tick();
    if (over && g.state === "done" && me >= 0 && document.querySelector(".table-modal") === el.closest("dialog")) { play(g.winner === S.me.id ? "success" : "end"); if (g.winner === S.me.id) setTimeout(() => el.isConnected && confetti(el), 500); }
  }
  return update;
}

// ── Büyük pencere ── Turnuva ağacından ve "Büyük aç" ile; bütün iki kişilik oyunları gösterir.
let open = null;
export async function openGame(id) {
  const { message: m, now: t } = await api.get(`/messages/${id}/game`);
  skew = t - Date.now(); open?.close();
  const make = x => gameCard(x, true);
  let card = make(m);
  const host = h("div.table-big", null, card);
  const dlg = modal({ title: "Oyun", body: [host, iconButton("x", "Kapat", () => dlg.close(), { class: "table-close" })], size: "table-modal", bare: true, onclose: () => { off.forEach(f => f()); if (open === me) open = null; } });
  const me = open = { close: dlg.close };
  const off = [on("message_update", x => { if (x.id !== id) return; if (card.update) card.update(x); else { const next = make(x); card.replaceWith(next); card = next; } }), on("message_delete", d => { if (d.id === id) dlg.close(); }),
    on("ready", () => api.get(`/messages/${id}/game`).then(r => { if (card.update) card.update(r.message); else { const next = make(r.message); card.replaceWith(next); card = next; } }).catch(() => dlg.close()))]; // kopup dönünce kaçan hamleler
}
on("route", () => open?.close());

/** Kutuda sürükleme: start(e) → taşınan öğe ya da null, drop(x, y, taşındı mı). Parmak az oynadıysa dokunuş sayılır. */
export function dragger(box, { start, drop }) {
  box.addEventListener("pointerdown", e => {
    if (e.button || !e.isPrimary) return;
    const el = start(e); if (!el) return;
    const z = el.currentCSSZoom || 1, x0 = e.clientX, y0 = e.clientY, base = el.style.transform; let moved = false;
    const move = ev => {
      if (ev.pointerId !== e.pointerId) return;
      const dx = ev.clientX - x0, dy = ev.clientY - y0;
      if (!moved && Math.hypot(dx, dy) < 6) return;
      moved = true; el.classList.add("held"); el.style.transform = `translate(${dx / z}px, ${dy / z}px) ${base} scale(1.12)`;
    };
    const end = ev => {
      if (ev.pointerId !== e.pointerId) return;
      for (const [k, f] of [["pointermove", move], ["pointerup", end], ["pointercancel", end]]) removeEventListener(k, f);
      const from = el.getBoundingClientRect(); el.classList.remove("held"); el.style.transform = base;
      drop(ev.clientX, ev.clientY, moved && ev.type === "pointerup", from);
    };
    addEventListener("pointermove", move); addEventListener("pointerup", end); addEventListener("pointercancel", end);
  });
}
