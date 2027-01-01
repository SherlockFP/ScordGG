// Topluca oynanan oyunlar: mesajdaki lobi kartı ve oyun penceresi (Çiz Bakalım, Bilgi yarışması).
// Durum bütünüyle sunucudan gelir ("party"); pencere yalnızca onu çizer. Kapatmak oyundan ayrılmak değildir.
import * as api from "../api.js";
import { S, canSend, channel, display, on, putUser, user } from "../store.js";
import { loadMembers, send } from "../socket.js";
import { add, avatar, busy, button, confirmBox, fill, h, icon, iconButton, modal, oops, spinner, toast } from "../ui.js";
import { confetti, scene } from "../art.js";
import { goChannel } from "../router.js";
import { keyed } from "../keyed.js";
import { play } from "../sfx.js";
import { paintBoard } from "./paint.js";

export const PARTY = { ciz: ["Çiz Bakalım", "Çiz, tahmin ettir", "brush", 2, 10], bilgi: ["Bilgi yarışması", "10 soru, hızlı olan kazanır", "brain", 1, 30], curcuna: ["Curcuna", "Elindeki kartları ilk sen bitir", "layers", 2, 8] };
const LETTERS = ["A", "B", "C", "D"];
const speed = () => +getComputedStyle(document.documentElement).getPropertyValue("--speed");
const seen = new Map(); // mesaj id → son çizilen durum
let current = null;     // açık oyun penceresi

const nameIn = sid => id => id === S.me.id ? "Sen" : display(user(id), sid).name;
const act = (id, what) => api.post(`/messages/${id}/party/${what}`);

// ── Mesajdaki kart ──
export function partyCard(m) {
  const card = h("section.game-card.party-card", { dataset: { game: m.id }, "aria-label": `${PARTY[m.meta.game][0]} oyunu` });
  const sid = channel(m.channel_id)?.server_id, g = m.meta;
  drawCard(card, m, sid);
  const strangers = [...g.players, ...(g.results || []).map(r => r.id)].some(id => user(id).username === "?");
  if (strangers && sid) loadMembers(sid).then(() => drawCard(card, m, sid)).catch(console.error);
  const old = seen.get(m.id); seen.set(m.id, g.state);
  if (seen.size > 300) seen.delete(seen.keys().next().value);
  if (old === "playing" && g.state === "done" && g.results[0]?.id === S.me.id && !current) setTimeout(() => card.isConnected && confetti(card), 400);
  return card;
}

function drawCard(card, m, sid) {
  const g = m.meta, [title, , ic, least, most] = PARTY[g.game], name = nameIn(sid), mine = g.players.includes(S.me.id), host = g.players[0], can = canSend(channel(m.channel_id) || {});
  const join = busy(async () => { await act(m.id, "join"); if (g.state === "playing") openParty(m); });
  const face = id => h("li", null, h("button.game-face", { type: "button", "data-profile": id, "data-tip": name(id), "aria-label": name(id) + (id === host ? ", oyunu kuran" : "") }, avatar(user(id), 38)), id === host && g.state === "waiting" && icon("crown", 14));
  const body = g.state === "done"
    ? h("ol.party-top", null, g.results.slice(0, 3).map(r => h("li", { class: `place-${r.rank}` }, h("b.party-medal", null, r.rank), avatar(user(r.id), 28), h("span.grow.ellipsis", null, name(r.id)), h("b", null, r.score))))
    : g.state === "cancelled" ? h("p.party-note", null, "Bu oyun tamamlanmadan kapandı.")
    : h("ul.party-faces", null, g.players.map(face), g.state === "waiting" && Array.from({ length: Math.max(0, Math.min(6, most) - g.players.length) }, () => h("li", { "aria-hidden": "true" }, h("span.game-seat", null, icon("user-plus", 16)))));
  const setting = g.game === "ciz" ? `${g.rounds} tur` : g.game === "curcuna" ? `${g.rounds} el` : g.category || "Karışık";
  const footer = () => {
    if (g.state === "done" || g.state === "cancelled") return [h("span.grow", null, g.state === "done" ? `${name(g.results[0].id)} ${g.results[0].id === S.me.id ? "kazandın" : "kazandı"}` : "Oyun yarıda kaldı"), can && button(g.rematch ? "Yeni oyuna git" : "Yeni oyun", busy(() => again(m.id)), { kind: "small", icon: "repeat" })];
    if (g.state === "playing") return [h("span.grow.party-live", { role: "status" }, "Oyun sürüyor"), mine ? button("Oyuna dön", () => openParty(m), { kind: "primary small", icon: "play" })
      : [button("İzle", () => openParty(m), { kind: "small", icon: "eye" }), can && g.game !== "curcuna" && g.players.length < most && button("Katıl", join, { kind: "primary small", icon: "user-plus" })]];
    const wait = g.players.length < least;
    if (!mine) return [h("span.grow", null, `${g.players.length} kişi hazır`), can && g.players.length < most && button("Katıl", join, { kind: "primary small", icon: "user-plus" })];
    return [h("span.grow", { role: "status" }, wait ? "En az bir oyuncu daha gerekli" : host === S.me.id ? "Herkes hazırsa başlat" : `${name(host)} başlatacak`),
      iconButton("log-out", "Ayrıl", busy(() => act(m.id, "leave")), { class: "small" }), host === S.me.id && button("Başlat", busy(() => act(m.id, "start")), { kind: "primary small", icon: "play", disabled: wait })];
  };
  fill(card, h("header", null, icon(ic, 16), h("b.grow", null, title), h("span.chip", null, setting)), body, h("footer", null, footer()));
}

/** Aynı ayarlarla yeni lobi açar ya da açılmış olana katılır ve oraya götürür. */
async function again(id) {
  const r = await act(id, "again");
  if (r.meta.state === "waiting" && !r.meta.players.includes(S.me.id)) await act(r.id, "join");
  current?.close();
  goChannel(r.channel_id, r.id);
}

on("party_start", d => {
  putUser(d.by);
  const here = S.route.name === "channel" && S.route.channelId === d.channel_id && !document.hidden;
  const open = () => { goChannel(d.channel_id, d.message_id); openParty({ id: d.message_id, channel_id: d.channel_id, meta: { game: d.game } }); };
  if (d.by.id === S.me.id && here || here && !document.querySelector("dialog[open]")) return openParty({ id: d.message_id, channel_id: d.channel_id, meta: { game: d.game } });
  play("mention");
  toast(`${PARTY[d.game][0]} başladı.`, { title: d.by.name, avatar: user(d.by.id), action: { label: "Oyuna gir", run: open }, ms: 15000 });
});

// ── Oyun penceresi ──
export function openParty({ id, channel_id, meta }) {
  if (current?.id === id) return;
  current?.close();
  const sid = channel(channel_id)?.server_id, name = nameIn(sid), [title, , ic] = PARTY[meta.game];
  let st = null, offset = 0, over = false;
  const offs = [], left = () => Math.max(0, st.ends_at - Date.now() - offset);
  const clock = h("span.party-clock", { role: "timer" }), head = h("div.party-head"), people = h("ol.party-people", { "aria-label": "Oyuncular" }), syncPeople = keyed(people);
  const leaveBtn = iconButton("log-out", "Oyundan ayrıl", async () => { if (await confirmBox({ title: "Oyundan ayrıl", body: meta.game === "curcuna" ? "Kartların desteye döner, bu oyuna geri dönemezsin." : "Puanın silinir. Oyun sürerken yeniden katılabilirsin.", label: "Ayrıl", danger: true })) act(id, "leave").then(() => dlg.close()).catch(oops); });
  const joinBtn = button("Katıl", busy(() => act(id, "join")), { kind: "primary small", icon: "user-plus" });
  const game = ({ ciz: drawGame, bilgi: quizGame }[meta.game] || cardGame)({ id, name, left, state: () => st });
  const root = h("div.party", { class: meta.game }, h("header.party-bar", null, icon(ic, 20), head, clock, joinBtn, leaveBtn, iconButton("x", "Kapat", () => dlg.close())), h("div.party-body", null, people, game.el), spinner());
  const dlg = modal({ title, body: root, size: "full party-modal", bare: true, onclose: () => { offs.forEach(f => f()); clearInterval(ticker); game.destroy?.(); if (current === me) current = null; send("party_close", { message_id: id }); } });
  const me = current = { id, close: dlg.close };
  joinBtn.hidden = leaveBtn.hidden = true;

  let beeped = 0;
  const tick = () => {
    if (!st?.ends_at || over) return;
    const s = Math.ceil(left() / 1000);
    clock.textContent = s; clock.style.setProperty("--p", `${left() / st.total * 100}%`);
    const rush = s <= 5 && (["draw", "question"].includes(st.phase) || st.up === S.me.id && st.phase === "turn");
    clock.classList.toggle("rush", rush);
    if (rush && s !== beeped && s > 0) { beeped = s; if (st.players.some(p => p.id === S.me.id && !p.done) && st.drawer !== S.me.id) play("mute"); }
    game.tick?.();
  };
  const ticker = setInterval(tick, 200);

  function drawPeople() {
    const tops = new Map([...people.children].map(li => [li.dataset.id, li.offsetTop]));
    const list = [...st.players].sort((a, b) => b.score - a.score), rank = p => list.filter(x => x.score > p.score).length + 1;
    syncPeople(list, { key: p => p.id, sig: p => JSON.stringify([p, rank(p), st.drawer, st.phase, user(p.id).avatar, name(p.id)]), make: p => h("li", { dataset: { id: p.id }, class: [p.id === S.me.id && "me", !p.here && "away", p.done && "done"].filter(Boolean).join(" ") },
      h("b.party-rank", null, rank(p)), avatar(user(p.id), 32), h("span.grow", null, h("b.ellipsis", null, name(p.id)), h("small", null, !p.here ? "Bağlı değil" : `${p.score} puan`)),
      p.gained && ["drawn", "answer", "over"].includes(st.phase) ? h("em.party-gain", null, `+${p.gained}`)
        : p.id === st.drawer ? h("span.party-mark", { "data-tip": "Çiziyor" }, icon("brush", 15)) : p.done ? h("span.party-mark.ok", { "data-tip": meta.game === "ciz" ? "Bildi" : "Yanıtladı" }, icon("check", 15)) : null) });
    if (speed()) for (const li of people.children) { const dy = tops.get(li.dataset.id) - li.offsetTop; if (dy) li.animate([{ translate: `0 ${dy}px` }, { translate: "0 0" }], { duration: 350 * speed(), easing: "cubic-bezier(.2,.8,.2,1)" }); }
  }

  offs.push(on("party", d => {
    if (d.message_id !== id) return;
    d.users?.forEach(putUser);
    root.querySelector(".spinner")?.remove();
    if (d.phase === "done" || d.phase === "cancelled") return finish(d);
    const old = st; st = d; offset = d.now - Date.now(); over = false;
    const mine = d.players.some(p => p.id === S.me.id);
    leaveBtn.hidden = !mine; joinBtn.hidden = mine || meta.game === "curcuna" || d.players.length >= PARTY[meta.game][4] || !canSend(channel(channel_id) || {});
    if (old?.turn !== d.turn || old?.phase !== d.phase) beeped = 0;
    clock.hidden = !d.ends_at;
    drawPeople(); game.update(d, old, head); tick();
  }), on("ready", () => send("party_open", { message_id: id })),
    on("offline", () => { clock.textContent = "…"; }),
    on("message_delete", d => { if (d.id === id) { dlg.close(); toast("Oyunun mesajı silindi, oyun kapandı."); } }),
    on("channel_delete server_remove", () => { if (!channel(channel_id)) dlg.close(); }));
  if (game.listen) offs.push(...game.listen());
  send("party_open", { message_id: id });

  function finish(d) {
    if (over) return;
    over = true; clock.hidden = leaveBtn.hidden = joinBtn.hidden = true;
    fill(head, h("b", null, title));
    const top = d.results.slice(0, 3), rest = d.results.slice(3), body = root.querySelector(".party-body");
    if (d.phase === "cancelled") return fill(body, h("div.empty", null, scene("oyun"), h("h3", null, "Oyun yarıda kaldı"), h("p", null, "Devam etmek için yeterli oyuncu kalmadı ya da kimse puan alamadı."), h("div.row", null, button("Yeni oyun", busy(() => again(id)), { kind: "primary", icon: "repeat" }))));
    const won = top[0].id === S.me.id;
    fill(body, h("div.party-end", null, h("h2", null, won ? "Kazandın!" : `${name(top[0].id)} kazandı`),
      h("ol.podium", { class: `of-${top.length}` }, top.map((r, i) => h("li", { class: `place-${i + 1}` }, i === 0 && icon("crown", 26), avatar(user(r.id), i ? 60 : 80), h("b.ellipsis", null, name(r.id)), h("div.plinth", null, h("b", null, r.rank), h("span", null, `${r.score} puan`))))),
      rest.length ? h("ol.party-rest", null, rest.map(r => h("li", null, h("b.party-rank", null, r.rank), avatar(user(r.id), 30), h("span.grow.ellipsis", null, name(r.id)), h("b", null, r.score)))) : null,
      h("div.row", null, button("Kapat", () => dlg.close()), button("Yeni oyun", busy(() => again(id)), { kind: "primary", icon: "repeat" }))));
    play("success");
    setTimeout(() => root.isConnected && confetti(root.querySelector(".place-1")), 450);
  }
}

// ── Çiz Bakalım ──
function drawGame({ id, name, left, state }) {
  const paper = paintBoard({ onops: ops => send("party_draw", { message_id: id, turn: state().turn, ops }) });
  const cover = h("div.party-cover", { "aria-live": "polite" }), log = h("ol.party-log", { role: "log", "aria-label": "Tahminler" });
  const input = h("input.input", { type: "text", maxLength: 60, autocomplete: "off", autocapitalize: "none", spellcheck: false, enterkeyhint: "send", "aria-label": "Tahminin" });
  const form = h("form.party-guess", { onsubmit: e => { e.preventDefault(); const text = input.value.trim(); if (text) { send("party_guess", { message_id: id, text }); input.value = ""; } } }, input, iconButton("send", "Gönder", null, { type: "submit" }));
  const el = h("div.party-play", null, h("div.party-stage", null, h("div.party-paper", null, paper.canvas, cover)), paper.tools, h("section.party-chat", null, log, form));
  const line = (cls, ...kids) => { const low = log.scrollHeight - log.scrollTop - log.clientHeight < 60; log.append(h("li", { class: cls }, kids)); while (log.children.length > 150) log.firstChild.remove(); if (low) log.scrollTop = log.scrollHeight; };
  const REASON = { all: "Herkes bildi!", time: "Süre doldu", left: "Çizen oyundan ayrıldı" };

  function update(d, old, head) {
    const mine = d.drawer === S.me.id, me = d.players.find(p => p.id === S.me.id), fresh = old?.turn !== d.turn || old?.phase !== d.phase;
    if (d.ops) paper.reset(d.ops); else if (old?.turn !== d.turn) paper.reset();
    const drawing = d.phase === "draw";
    paper.setEditable(mine && drawing); paper.tools.hidden = !(mine && drawing); el.classList.toggle("drawing", mine && drawing);
    const word = d.word && (mine || me?.done || d.phase === "drawn") ? [...d.word].map(c => h("i", { class: c === " " ? "gap" : "on" }, c)) : d.mask.map(c => h("i", { class: c === " " ? "gap" : c ? "on" : "" }, c));
    const letters = d.mask.filter(c => c !== " ").length;
    fill(head, h("small", null, d.turn ? `Tur ${d.round} / ${d.rounds}` : "Başlıyor"), drawing && [h("span.party-word", { class: mine || me?.done ? "known" : "", "aria-label": d.word || `${letters} harfli sözcük: ${d.mask.map(c => c || "boş").join(" ")}` }, word), !mine && !me?.done && h("small.party-count", null, `${letters} harf`)]);
    input.disabled = !me || mine && drawing;
    input.placeholder = !me ? "İzliyorsun" : mine && drawing ? "Çizme sırası sende" : me.done && drawing ? "Bilenlerle konuş" : drawing ? "Tahminini yaz" : "Mesaj yaz";
    if (!fresh) return;
    cover.hidden = drawing;
    if (drawing) { play(mine ? "unmute" : "join"); if (mine) line("info", `Sözcüğün: ${d.word}`); else if (!matchMedia("(pointer: coarse)").matches) input.focus(); }
    else if (d.phase === "ready") fill(cover, h("h2", null, "Hazırlan"), h("p", null, "Sırası gelen çizer, herkes yazarak tahmin eder. Ne kadar erken bilirsen o kadar çok puan alırsın."));
    else if (d.phase === "wait") fill(cover, spinner(), h("h2", null, "Oyuncular bekleniyor"), h("p", null, "Yeterli oyuncu dönmezse oyun biter."));
    else if (d.phase === "choose") {
      if (mine) { play("mention"); fill(cover, h("h2", null, "Ne çizeceksin?"), h("div.party-choices", null, d.choices.map((w, i) => button(w, () => send("party_pick", { message_id: id, index: i })))), h("p", null, "Seçmezsen biri rastgele gelir.")); }
      else fill(cover, avatar(user(d.drawer), 72), h("h2", null, `${name(d.drawer)} seçiyor`), h("p", null, "Çizilecek sözcük birazdan belli olur."));
    } else if (d.phase === "drawn") {
      const got = me?.gained;
      if (d.reason === "all") play("success");
      fill(cover, h("p", null, REASON[d.reason]), d.word && [h("small", null, "Sözcük"), h("h2.party-answer", null, d.word)], got ? h("b.party-plus", null, `+${got} puan`) : null);
      if (d.word) line("info", `Sözcük: ${d.word}`);
    }
  }
  const says = d => {
    if (d.message_id !== id) return;
    const who = h("b", null, name(d.user_id)), self = d.user_id === S.me.id;
    if (d.kind === "correct") { line("ok", icon("circle-check", 15), h("span", null, who, self ? " bildin!" : " bildi")); play(self ? "success" : "message"); }
    else if (d.kind === "close") line("close", icon("flame", 15), h("span", null, `“${d.text}” çok yaklaştın`));
    else if (d.kind === "join" || d.kind === "leave") line("info", who, d.kind === "join" ? " katıldı" : " ayrıldı");
    else line(d.kind === "inner" ? "inner" : "", who, " ", d.text);
  };
  return { el, update, destroy: paper.destroy, listen: () => [on("party_chat", says), on("party_draw", d => d.message_id === id && d.turn === state()?.turn && paper.apply(d.ops))] };
}

// ── Curcuna ── Dosyası oyun açılınca iner; o arada gelen son durum bekletilir.
function cardGame(ctx) {
  const el = h("div.cz-host"); let real = null, last = null, dead = false;
  import("./curcuna.js").then(m => m.curcuna(ctx, el)).then(g => { if (dead) return g.destroy(); real = g; if (last) g.update(...last); }).catch(oops);
  return { el, update: (...a) => real ? real.update(...a) : last = [a[0], null, a[2]], tick: () => real?.tick(), destroy: () => { dead = true; real?.destroy(); } };
}

// ── Bilgi yarışması ──
function quizGame({ id, left, state }) {
  const el = h("div.party-quiz"), bar = h("div.party-timer", null, h("i")), note = h("p.party-note", { role: "status" });
  let options = [], sent = null;
  const answer = i => { const d = state(); if (d.phase !== "question" || d.picked !== null || sent === d.turn || !d.players.some(p => p.id === S.me.id)) return; sent = d.turn; options[i].classList.add("mine"); options.forEach(b => { b.disabled = true; }); send("party_answer", { message_id: id, turn: d.turn, index: i }); };
  const key = e => { if (e.ctrlKey || e.metaKey || e.altKey) return; const i = "1234".indexOf(e.key) >= 0 ? "1234".indexOf(e.key) : "abcd".indexOf(e.key.toLowerCase()); if (i >= 0 && e.key.length === 1 && options[i]) answer(i); };
  document.addEventListener("keydown", key);

  function update(d, old, head) {
    const me = d.players.find(p => p.id === S.me.id), fresh = old?.turn !== d.turn || old?.phase !== d.phase;
    fill(head, h("b", null, d.turn ? `Soru ${d.turn} / ${d.rounds}` : "Başlıyor"), d.question && h("span.chip", null, d.question.category));
    if (!d.question) { options = []; return fresh && fill(el, h("div.party-cover.plain", null, d.phase === "wait" && spinner(), h("h2", null, d.phase === "wait" ? "Oyuncular bekleniyor" : "Hazırlan"), h("p", null, d.phase === "wait" ? "Kimse dönmezse yarışma biter." : "Doğru yanıt 100 puan, hızın 200 puana kadar ekler."))); }
    if (!old || old.turn !== d.turn || !options.length) {
      sent = null;
      options = d.question.options.map((o, i) => h("button.quiz-option", { type: "button", style: { "--i": i }, onclick: () => answer(i) }, h("b", null, LETTERS[i]), h("span.grow", null, o), h("em")));
      fill(el, bar, h("h2.quiz-text", null, d.question.text), h("div.quiz-options", { role: "group", "aria-label": "Yanıtlar" }, options), note);
      if (d.phase === "question") play("join");
    }
    const shown = d.phase === "answer";
    options.forEach((b, i) => {
      b.disabled = shown || d.picked !== null || !me || sent === d.turn;
      b.classList.toggle("mine", d.picked === i || sent === d.turn && b.classList.contains("mine"));
      if (shown) { b.classList.add(i === d.answer ? "right" : d.picked === i ? "wrong" : "off"); fill(b.lastChild, i === d.answer ? icon("check", 18) : d.picked === i ? icon("x", 18) : null, d.counts[i] ? `${d.counts[i]} kişi` : ""); }
    });
    note.textContent = shown ? (!me ? "Sıradaki soru birazdan." : d.picked === d.answer ? `Doğru! +${me.gained} puan` : d.picked === null ? "Bu soruyu yanıtlamadın." : "Bu kez olmadı.") : `${d.answered} / ${d.players.length} kişi yanıtladı`;
    note.className = `party-note ${shown && me ? d.picked === d.answer ? "ok" : "bad" : ""}`;
    if (shown && fresh && me) play(d.picked === d.answer ? "success" : "end");
    bar.classList.toggle("stop", shown);
  }
  return { el, update, tick: () => { bar.firstChild.style.scale = `${left() / state().total} 1`; }, destroy: () => document.removeEventListener("keydown", key) };
}
