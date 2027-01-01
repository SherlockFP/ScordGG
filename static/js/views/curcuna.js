// Curcuna masası: eldeki yelpaze, rakipler, deste ve ortadaki yığın. Kurallar sunucudadır (scord/curcuna.py); oynanabilir kartlar "can" ile gelir.
import { S, user } from "../store.js";
import { send } from "../socket.js";
import { avatar, button, fill, h, icon } from "../ui.js";
import { animate, still } from "../motion.js";
import { confetti } from "../art.js";
import { play } from "../sfx.js";
import { loadSheet } from "../decor.js";

export const SUITS = { n: "Nar", c: "Çay", y: "Yaprak", a: "Ay" };
const WORD = { d: "Dur", o: "Dön", i: "İkram +2", h: "Harman", k: "Kıyamet +4" };
export const cardName = c => c[0] === "*" ? WORD[c[1]] : `${SUITS[c[0]]} ${WORD[c[1]] || c[1]}`;
const svg = (tag, attrs, ...kids) => { const el = document.createElementNS("http://www.w3.org/2000/svg", tag); for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v); el.append(...kids); return el; };
const p = (d, cls) => svg("path", { d, ...(cls && { class: cls }) });
/** Takım çizimleri, 40×40. Renk göremeyen de biçiminden tanır. */
const MARK = {
  n: () => [p("M20 11c7.5 0 12 5 12 11.5S27 35 20 35 8 29 8 22.5 12.5 11 20 11z"), p("M15.5 12l-1.5-7 3.7 2.7L20 4l2.3 3.7L26 5l-1.5 7z"), p("M20 17c4 1.5 6 4 6 7s-2.5 5.5-6 7c-3.5-1.5-6-4-6-7s2-5.5 6-7z", "cut"), ...[[20, 21], [17.3, 24.5], [22.7, 24.5], [20, 27.8]].map(([cx, cy]) => svg("circle", { cx, cy, r: 1.5 }))],
  c: () => [p("M12.5 7h15c-.5 4-3.3 6.3-3.3 9.7 0 4 4.3 6 4.3 10.8 0 3-2 5-4.5 5.5h-8c-2.5-.5-4.5-2.5-4.5-5.5 0-4.8 4.3-6.8 4.3-10.8 0-3.4-2.8-5.7-3.3-9.7z"), p("M9 34.5h22c-1.5 2-4 2.5-6 2.5H15c-2 0-4.5-.5-6-2.5z"), p("M14.7 10.5h10.6", "line"), p("M17 27c0-2.5 1.3-3.8 2.3-5", "line")],
  y: () => [p("M33 6c1 14-5.5 24.5-16.5 25.5-4 .3-7.3-1.7-8-5.5C7 17.5 17 8 33 6z"), p("M6.5 36c4.5-9.5 10.5-16 19.5-22", "line"), p("M15 24.5l-.5-6.5M20 19.3l-.3-5.8M16.5 23.5l6.5.5", "line")],
  a: () => [p("M25 5.5C14.5 5 6.5 12 6.5 21S14 36 23.5 35.5c3.5-.2 6.5-1.5 8.5-3.5-8.5.5-14-5-14-12 0-6.5 3-11.5 7-14.5z"), p("M29.5 12l1.5 3.7 4 .3-3 2.6 1 3.9-3.5-2.1-3.4 2.1 1-3.9-3.1-2.6 4-.3z")],
};
const mark = (s, cls = "") => svg("svg", { viewBox: "0 0 40 40", class: `cz-mark s-${s} ${cls}`, "aria-hidden": "true" }, ...MARK[s]());
const GLYPH = { d: "ban", o: "repeat", h: "shuffle", k: "zap" };
/** Kağıt zeminli kart; kenarında takım renginde kilim dişleri. */
export function cardArt(c) {
  const wild = c[0] === "*", corner = c[1] === "i" ? "+2" : c[1] === "k" ? "+4" : GLYPH[c[1]] ? null : c[1];
  return h("span.cz-card", { class: wild ? `wild ${c[1]}` : `s-${c[0]}`, "aria-hidden": "true" },
    h("span.cz-corner", null, corner || icon(GLYPH[c[1]], 14), !wild && mark(c[0])),
    wild ? h("span.cz-four", null, Object.keys(SUITS).map(s => mark(s))) : h("span.cz-big", null, mark(c[0]), h("b", null, /\d/.test(c[1]) ? c[1] : c[1] === "i" ? "+2" : icon(GLYPH[c[1]], 30))),
    h("span.cz-word", null, WORD[c[1]]?.replace(/ \+\d/, "") || ""), h("span.cz-corner.end", null, corner || icon(GLYPH[c[1]], 14), !wild && mark(c[0])));
}
const back = () => h("span.cz-card.back", { "aria-hidden": "true" }, h("i", null, Object.keys(SUITS).map(s => mark(s))));

export async function curcuna({ id, name, state }, host) {
  await loadSheet("curcuna");
  const rivals = h("ul.cz-rivals", { "aria-label": "Oyuncular" }), deck = h("button.cz-deck", { type: "button", onclick: () => take() }, back(), back(), back(), h("b.cz-left")), pile = h("div.cz-pile"), note = h("p.cz-note", { role: "status" }), ring = h("div.cz-ring", { "aria-hidden": "true" }, icon("repeat", 120));
  const hand = h("div.cz-hand", { role: "group", "aria-label": "Elindeki kartlar" }), tools = h("div.cz-tools"), suitChip = h("span.cz-suit"), fly = h("div.cz-fly", { "aria-hidden": "true" }), shout = h("div.cz-shout", { role: "status" });
  const el = h("div.cz", null, rivals, h("div.cz-table", null, ring, deck, pile, suitChip, shout), note, tools, hand, fly);
  host.append(el);
  let st = null, seen = 0, wild = null, held = []; // held: elin çizilen sırası, [{card, el}]
  const order = c => "*ncya".indexOf(c[0]) * 20 + "123456789doihk".indexOf(c[1]);
  const mineUp = () => st.up === S.me.id && st.phase === "turn", tell = (t, d) => send(t, { message_id: id, ...d });
  const take = () => { if (mineUp() && !st.drawn) { deck.disabled = true; tell("curcuna_take"); } };

  function use(card, suit) {
    if (!mineUp() || !st.can.includes(card)) return;
    if (card[0] === "*" && !suit) { wild = card; drawTools(); tools.querySelector(".cz-pick")?.focus(); return; }
    wild = null; tell("curcuna_play", { card, suit });
  }

  function drawHand(grow) {
    const want = [...st.hand].sort((a, b) => order(a) - order(b)), old = [...held], was = new Map(old.map(x => [x.el, x.el.getBoundingClientRect()])), focus = hand.contains(document.activeElement) ? old.findIndex(x => x.el === document.activeElement) : -1;
    held = want.map(card => { const k = old.findIndex(x => x.card === card); return k >= 0 ? old.splice(k, 1)[0] : { card, fresh: true, el: h("button.cz-hold", { type: "button", dataset: { card }, onclick: () => use(card) }, cardArt(card)) }; });
    old.forEach(x => x.el.remove()); hand.append(...held.map(x => x.el)); hand.classList.toggle("many", held.length > 10); hand.style.setProperty("--n", held.length);
    const from = deck.getBoundingClientRect();
    held.forEach((x, i) => {
      const can = mineUp() && st.can.includes(x.card);
      x.el.style.setProperty("--i", i - (held.length - 1) / 2); x.el.classList.toggle("can", can); x.el.classList.toggle("drawn", st.drawn === x.card && x === held.findLast(y => y.card === st.drawn)); x.el.setAttribute("aria-disabled", String(!can)); x.el.tabIndex = can || !st.can.length && !i ? 0 : -1; x.el.setAttribute("aria-label", cardName(x.card) + (can ? ", oynanabilir" : ""));
    });
    if (grow && !still()) held.filter(x => x.fresh).forEach((x, i) => { const r = x.el.getBoundingClientRect(), z = x.el.currentCSSZoom || 1; animate(x.el.firstChild, [{ transform: `translate(${(from.left - r.left) / z}px, ${(from.top - r.top) / z}px) scale(.8)`, opacity: .2 }, { transform: "none", opacity: 1 }], { duration: 320, delay: Math.min(i, 7) * 50, fill: "backwards" }); });
    for (const x of held) { const a = was.get(x.el); if (a && !x.fresh) { const b = x.el.getBoundingClientRect(), dx = (a.left - b.left) / (x.el.currentCSSZoom || 1); if (Math.abs(dx) > 1) animate(x.el.firstChild, [{ transform: `translate(${dx}px, 0)` }, { transform: "none" }], { duration: 220 }); } x.fresh = false; }
    if (focus >= 0) (held[Math.min(focus, held.length - 1)]?.el)?.focus({ preventScroll: true });
  }
  hand.addEventListener("keydown", e => {
    const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!d || !held.length) return; e.preventDefault();
    const list = held.map(x => x.el); list[(list.indexOf(document.activeElement) + d + list.length) % list.length].focus();
  });
  el.addEventListener("keydown", e => { if (e.key === "Escape" && wild) { e.preventDefault(); e.stopPropagation(); wild = null; drawTools(); } });

  function drawRivals() {
    const ids = st.players.map(x => x.id), me = ids.indexOf(S.me.id), list = me < 0 ? ids : [...ids.slice(me + 1), ...ids.slice(0, me)];
    fill(rivals, list.map(uid => { const n = st.counts[uid] ?? 0, shown = st.shown?.[uid], who = st.players.find(x => x.id === uid);
      return h("li", { dataset: { id: uid }, class: [st.up === uid && st.phase === "turn" && "up", !who.here && "away", n === 1 && "one"].filter(Boolean).join(" ") }, avatar(user(uid), 40), h("b.ellipsis", null, name(uid)),
        shown ? h("span.cz-shown", null, shown.slice(0, 9).map(cardArt)) : h("span.cz-fan", { style: { "--n": Math.min(n, 9) }, "aria-hidden": "true" }, Array.from({ length: Math.min(n, 9) }, (_, i) => h("i", { style: { "--i": i - (Math.min(n, 9) - 1) / 2 } }))),
        h("small", null, n === 1 ? st.called.includes(uid) ? "Tek kart!" : "1 kart" : `${n} kart`)); }));
  }

  function drawTools() {
    const playing = st.players.some(x => x.id === S.me.id), up = mineUp(), n = st.hand.length, risky = st.risk && st.risk !== S.me.id;
    const focused = tools.contains(document.activeElement) && document.activeElement.textContent;
    fill(tools, !playing || st.phase !== "turn" ? null : wild ? [h("span", null, "Takım seç"), Object.keys(SUITS).map(s => h("button.cz-pick", { type: "button", class: `s-${s}`, onclick: () => use(wild, s) }, mark(s), SUITS[s])), button("Vazgeç", () => { wild = null; drawTools(); }, { kind: "ghost small" })] : [
      up && st.pending > 0 && button(`${st.pending} kartı al`, take, { kind: "small", icon: "download" }), up && !st.pending && !st.drawn && button("Kart çek", take, { kind: st.can.length ? "small" : "primary small", icon: "layers" }), up && st.drawn && button("Geç", () => tell("curcuna_pass"), { kind: "small", icon: "skip-forward" }),
      (n === 1 || n === 2 && up) && !st.called.includes(S.me.id) && button("Tek kart!", () => tell("curcuna_call"), { kind: "primary small", icon: "megaphone", class: "cz-call" }),
      risky && button(`${name(st.risk)} söylemedi, yakala!`, () => tell("curcuna_catch"), { kind: "danger small", icon: "zap", class: "cz-catch" })]);
    if (focused) ([...tools.querySelectorAll("button")].find(b => b.textContent === focused) || held.find(x => x.el.tabIndex === 0)?.el)?.focus({ preventScroll: true });
  }

  function drawTable() {
    const top = st.top.at(-1);
    if (pile.dataset.top !== st.top.join() || !pile.children.length) { pile.dataset.top = st.top.join(); fill(pile, st.top.map((c, i) => { const a = cardArt(c); a.style.setProperty("--r", `${[-9, 7, -2][(i + 3 - st.top.length) % 3]}deg`); return a; })); }
    pile.setAttribute("role", "img"); pile.setAttribute("aria-label", `Yerdeki kart: ${cardName(top)}`);
    deck.disabled = !mineUp() || !!st.drawn; deck.classList.toggle("must", mineUp() && !st.can.length); deck.lastChild.textContent = st.deck; deck.setAttribute("aria-label", st.pending ? `${st.pending} kartı al` : `Kart çek, destede ${st.deck} kart var`);
    fill(suitChip, mark(st.suit), SUITS[st.suit], st.pending > 0 && h("b.cz-debt", null, `+${st.pending}`)); suitChip.className = `cz-suit s-${st.suit}`;
    ring.classList.toggle("back", st.way < 0);
  }

  const place = uid => uid === S.me.id ? hand : rivals.querySelector(`[data-id="${uid}"]`);
  /** Kartın masadaki yolculuğu: oynayandan yığına, desteden çekene. */
  function travel(from, to, make, count = 1) {
    if (!from || !to || still()) return; const box = fly.getBoundingClientRect(), z = fly.currentCSSZoom || 1, a = from.getBoundingClientRect(), b = to.getBoundingClientRect();
    const at = r => `translate(${(r.left + r.width / 2 - box.left) / z}px, ${(r.top + r.height / 2 - box.top) / z}px) translate(-50%, -50%)`;
    for (let i = 0; i < Math.min(count, 6); i++) { const c = make(); fly.append(c); const m = animate(c, [{ transform: `${at(a)} scale(.55)`, opacity: .4 }, { opacity: 1, offset: .3 }, { transform: `${at(b)} scale(${to === pile ? 1 : .45})`, opacity: to === pile ? 1 : .2 }], { duration: 300, delay: i * 60, fill: "backwards" }); if (m) m.onfinish = m.oncancel = () => c.remove(); else c.remove(); }
  }
  let quiet = 0;
  function cry(text, cls = "") { clearTimeout(quiet); fill(shout, h("b", { class: cls }, text)); quiet = setTimeout(() => shout.replaceChildren(), 1700); }

  function happen(ev) {
    const who = ev.user && name(ev.user), me = ev.user === S.me.id;
    if (ev.kind === "play") { travel(place(ev.user), pile, () => cardArt(ev.card)); animate(pile.lastChild, [{ opacity: 0 }, { opacity: 0, offset: .9 }, { opacity: 1 }], { duration: 300 }); play("card"); if (ev.card === "*k") { cry("Kıyamet!", "hot"); animate(el, [0, -7, 6, -4, 2, 0].map(x => ({ transform: `translate(${x}px, 0)` })), { duration: 380, easing: "linear" }); } else if (ev.card[1] === "d") cry("Dur!"); else if (ev.card[1] === "i") cry(`İkram +${st.pending || 2}`); }
    if (ev.kind === "take") { if (!me) travel(deck, place(ev.user), back, ev.count); play("card"); if (ev.punished) cry(`${who} ${ev.count} kart ${me ? "aldın" : "aldı"}`, "hot"); }
    if (ev.kind === "call") { cry(`${who}: Tek kart!`); play("mention"); }
    if (ev.kind === "catch") { cry(`${name(ev.by)} yakaladı${ev.by === S.me.id ? "n" : ""}! ${who} +2`, "hot"); if (!me) travel(deck, place(ev.user), back, 2); play("capture"); }
    if (ev.kind === "win") { cry(ev.user ? `${who} bitirdi${me ? "n" : ""}!` : "El kapandı"); play(me ? "success" : "end"); if (me) confetti(pile); }
    if (ev.kind === "deal") play("dice");
  }

  function update(d, old, head) {
    st = d;
    fill(head, h("b", null, d.round ? `${d.round}. el` : "Curcuna"), d.round && d.rounds > 1 && h("small.muted", null, `${d.rounds} elden`));
    el.classList.toggle("idle", !d.top?.length);
    if (!d.top?.length) { fill(note, d.phase === "ready" ? "Kartlar karılıyor" : "Oyuncular bekleniyor"); return; }
    if (d.up !== S.me.id || d.phase !== "turn") wild = null;
    const grow = seen && d.event?.n !== seen || d.event?.kind === "deal", ev = d.event && d.event.n !== seen ? d.event : null, first = !seen; seen = d.event?.n || 0;
    drawRivals(); drawTable(); drawHand(grow); drawTools(); if (ev && !first) happen(ev);
    const up = mineUp(); el.classList.toggle("up", up);
    note.textContent = d.phase === "over" ? d.round < d.rounds ? "Yeni el birazdan dağıtılacak" : "Sonuçlar geliyor" : d.phase === "lonely" ? "Masada kimse kalmadı" : up ? d.drawn ? "Çektiğin kartı oyna ya da geç" : d.pending ? d.can.length ? "Üstüne koy ya da cezayı al" : "Cezayı alman gerekiyor" : d.can.length ? "Sıra sende" : "Uygun kartın yok, çek" : `${name(d.up)} ${d.up === S.me.id ? "" : "oynuyor"}`;
    if (up && old && (old.up !== d.up || old.turn !== d.turn) && ev?.kind !== "deal") play("join");
  }
  return { update, tick() {}, destroy() { clearTimeout(quiet); } };
}
