// Sohbet içi oyun kartları. Kart her güncellemede baştan kurulur; yalnızca son görülenden farklı olan parça canlanır.
import * as api from "../api.js";
import { S, channel, dmPeer, display, named as botName, serverOf, user } from "../store.js";
import { loadMembers } from "../socket.js";
import { add, avatar, botTag, busy, button, field, fill, h, icon, modal, oops, segmented, select } from "../ui.js";
import { confetti } from "../art.js";
import { go, goChannel } from "../router.js";
import { fold } from "../emoji.js";
import { PARTY, partyCard } from "./party.js";
import { tables } from "../lazy.js";

const GAMES = { xox: ["XOX", "Üçünü yan yana getir"], connect4: ["Dörtle", "Dört taşı hizala"], rps: ["Taş, kağıt, makas", "Üç eli alan kazanır"], satranc: ["Satranç", "Saatli ya da saatsiz"], tavla: ["Tavla", "Zar at, pulları topla"] };
export const GAME_NAMES = Object.fromEntries(Object.entries(GAMES).map(([k, v]) => [k, v[0]]));
const HEAVY = { satranc: 1, tavla: 1, turnuva: 1 }; // tahtaları views/tables.js ile sonradan iner
const HANDS = { tas: ["Taş", "hand-fist"], kagit: ["Kağıt", "hand"], makas: ["Makas", "scissors"] };
const BEATS = { tas: ["makas", "Taş makası kırar"], kagit: ["tas", "Kağıt taşı sarar"], makas: ["kagit", "Makas kağıdı keser"] };
const seen = new Map();  // mesaj id → son çizilen meta
const picks = new Map(); // mesaj id → {tur, seçim}: sunucu, iki taraf seçene dek kendi seçimimi bile göndermez

let keyed = null;        // klavyeyle yapılan son hamle {id, key}: kart yenilenince (düğme kilitlenip odağı yitirse de) odak yerine döner

const svg = (tag, attrs, ...kids) => { const el = document.createElementNS("http://www.w3.org/2000/svg", tag); for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v); el.append(...kids); return el; };
const cross = () => svg("svg", { viewBox: "0 0 40 40", class: "g-mark x" }, svg("path", { d: "M10 10 30 30", pathLength: 1 }), svg("path", { d: "M30 10 10 30", pathLength: 1 }));
const ring = () => svg("svg", { viewBox: "0 0 40 40", class: "g-mark o" }, svg("circle", { cx: 20, cy: 20, r: 11, pathLength: 1 }));
/** Kazanan çizgisi; uçlar ilk ve son hücrenin ortasıdır. */
function winLine(line, w, hgt, live, side) {
  const at = c => [c % w + .5, Math.floor(c / w) + .5], [x1, y1] = at(line[0]), [x2, y2] = at(line.at(-1)), len = Math.hypot(x2 - x1, y2 - y1), ex = (x2 - x1) / len * .3, ey = (y2 - y1) / len * .3;
  return svg("svg", { viewBox: `0 0 ${w} ${hgt}`, class: `win-line p${side}${live ? " live" : ""}`, "aria-hidden": "true" }, svg("path", { d: `M${x1 - ex} ${y1 - ey}L${x2 + ex} ${y2 + ey}`, pathLength: 1 }));
}

/** Dosyası inene dek yerini tutan kart. Güncellemeleri el.update ile alır, baştan kurulmaz. */
function tableCard(m, big) {
  const el = h("section.game-card.late", { class: `${m.meta.game} table-card${big ? " big" : ""}`, dataset: { game: m.id }, "aria-label": "Oyun yükleniyor" });
  el.update = x => { m = x; };
  tables().then(t => t.mount(el, () => m)).catch(oops);
  return el;
}

export function gameCard(m, big = false) {
  if (HEAVY[m.meta.game]) return tableCard(m, big);
  if (PARTY[m.meta.game]) return partyCard(m);
  const g = m.meta, old = seen.get(m.id), sid = channel(m.channel_id)?.server_id, mine = g.players.indexOf(S.me.id);
  seen.set(m.id, structuredClone(g));
  if (seen.size > 300) seen.delete(seen.keys().next().value);
  const live = !!old && old.state !== "done" && g.state === "done";
  const name = id => id === S.me.id ? "Sen" : botName(display(user(id), sid));
  const myTurn = g.state === "playing" && mine >= 0 && (g.game === "rps" ? !g.chosen[mine] : g.turn === S.me.id);
  const before = document.querySelector(`.game-card[data-game="${m.id}"]`), key = before?.contains(document.activeElement) ? document.activeElement.dataset.key : keyed?.id === m.id && document.activeElement === document.body ? keyed.key : null;
  const card = h("section.game-card", { class: `${g.game}${myTurn ? " my-turn" : ""}`, dataset: { game: m.id }, "aria-label": `${GAMES[g.game][0]} oyunu` });
  const move = value => busy(async e => {
    keyed = e.detail === 0 ? { id: m.id, key: e.currentTarget.dataset.key } : null;
    e.currentTarget.closest(".game-card")?.classList.add("sending");
    try { await api.post(`/messages/${m.id}/move`, { move: value }); }
    catch (err) { card.classList.remove("sending"); picks.delete(m.id); throw err; }
  });
  const board = { xox, connect4, rps }[g.game](m, g, old, { live, myTurn, mine, move, name });

  const side = i => {
    const id = g.players[i], won = g.winner === id && id;
    return h("div.game-player", { class: [`p${i}`, g.state === "playing" && (g.game === "rps" ? !g.chosen[i] : g.turn === id) && "turn", won && "won"].filter(Boolean).join(" ") },
      id ? h("button.game-face", { type: "button", "data-profile": id, "aria-label": user(id).name }, avatar(user(id), 34)) : h("span.game-seat", null, icon("user-plus", 16)),
      h("span.ellipsis", null, h("b.ellipsis", null, id ? name(id).replace(/ \(bot\)$/, "") : "Boş yer"), h("small", null, id && botTag(user(id)), g.game === "rps" ? null : won ? "Kazandı" : g.game === "connect4" ? h("i.c4-dot") : i ? ring() : cross(), g.game === "rps" && h("span.g-pips", { "aria-label": `${g.score[i]} el` }, [0, 1, 2].map(n => h("i", { class: n < g.score[i] ? "on" : "" }))))));
  };
  add(card, h("header", null, icon("gamepad-2", 16), h("b.grow", null, GAMES[g.game][0]), g.state === "playing" && mine < 0 && h("span.chip", null, icon("eye", 13), "İzliyorsun")),
    h("div.game-players", null, side(0), h("span.versus", { "aria-hidden": "true" }, g.game === "rps" ? `${g.score[0]} : ${g.score[1]}` : icon("swords", 16)), side(1)), board, h("footer", null, status()));

  function status() {
    if (g.state === "waiting") return mine >= 0 ? [h("span.grow", { role: "status" }, "Rakip bekleniyor"), h("span.g-dots", { "aria-hidden": "true" }, h("i"), h("i"), h("i"))]
      : [h("span.grow", null, `${name(g.players[0])} rakip arıyor`), button("Oyuna katıl", busy(() => api.post(`/messages/${m.id}/join`)), { kind: "primary small", icon: "swords", "data-key": "join" })];
    if (g.state === "cancelled") return h("span.grow", { role: "status" }, "Maç oynanmadı");
    if (g.state === "done") return [h("b.grow", { role: "status", class: g.winner === S.me.id ? "won" : "" }, g.winner === "draw" ? "Berabere bitti" : g.winner === S.me.id ? "Kazandın!" : `${name(g.winner)} kazandı`),
      mine >= 0 && !g.cup && button(g.rematch ? "Rövanşa git" : "Rövanş", busy(async () => { const r = await api.post(`/messages/${m.id}/rematch`); goChannel(r.channel_id, r.id); }), { kind: "small", icon: "repeat", "data-key": "rematch" })];
    const waiting = g.game === "rps" ? g.players.filter((_, i) => !g.chosen[i]) : [g.turn];
    return h("span.grow", { role: "status" }, myTurn ? (g.game === "rps" ? "Seçimini yap, rakibin görmez" : "Sıra sende") : waiting.length > 1 ? "İki oyuncu da seçiyor" : `${name(waiting[0])} ${g.game === "rps" ? "seçiyor" : "düşünüyor"}`);
  }
  if (key) queueMicrotask(() => (card.querySelector(`[data-key="${key}"]:not(:disabled)`) || card.querySelector("[data-key]:not(:disabled)"))?.focus({ preventScroll: true }));
  if (live && g.winner === S.me.id) setTimeout(() => card.isConnected && confetti(card), g.game === "rps" ? 1300 : 500);
  return card;
}

function xox(m, g, old, { live, myTurn, move }) {
  return h("div.xox-board", null, g.board.map((v, i) => h("button.xox-cell", { type: "button", dataset: { key: `c${i}` }, disabled: v !== null || !myTurn, class: v !== null && old && old.board[i] === null ? "new" : "",
    "aria-label": `${Math.floor(i / 3) + 1}. satır ${i % 3 + 1}. sütun, ${v === null ? "boş" : v ? "O" : "X"}`, onclick: move(i) }, v === null ? myTurn && (g.players[1] === S.me.id ? ring() : cross()) : v ? ring() : cross())),
    g.line && winLine(g.line, 3, 3, live, g.players.indexOf(g.winner)));
}

function connect4(m, g, old, { live, myTurn, mine, move }) {
  const drop = col => { for (let r = 5; r >= 0; r--) if (g.board[r * 7 + col] === null) return r; return -1; };
  const disc = (i, cls) => h("i.c4-disc", { class: `p${g.board[i]} ${cls}`, style: { left: `${i % 7 * 100 / 7}%`, top: `${Math.floor(i / 7) * 100 / 6}%`, "--fall": Math.floor(i / 7) + 1 } });
  return h("div.c4-board", { class: `me-${mine}` },
    h("div.c4-discs", { "aria-hidden": "true" }, g.board.map((v, i) => v !== null && disc(i, [old && old.board[i] === null && "new", g.line?.includes(i) && "hit"].filter(Boolean).join(" ")))),
    h("div.c4-front", { "aria-hidden": "true" }),
    h("div.c4-cols", null, [0, 1, 2, 3, 4, 5, 6].map(c => { const r = drop(c); return h("button", { type: "button", dataset: { key: `s${c}` }, disabled: !myTurn || r < 0, "aria-label": `${c + 1}. sütun${r < 0 ? ", dolu" : ""}`, style: { "--row": r }, onclick: move(c) }, h("i.c4-ghost")); })),
    g.line && winLine(g.line, 7, 6, live, g.players.indexOf(g.winner)),
    h("p.sr-only", null, `Tahta, yukarıdan aşağı: ${[0, 1, 2, 3, 4, 5].map(r => g.board.slice(r * 7, r * 7 + 7).map(v => v === null ? "boş" : v ? "O" : "X").join(" ")).join("; ")}`));
}

function rps(m, g, old, { myTurn, mine, move, name }) {
  if (g.state === "waiting") return h("div.rps-hands", { "aria-hidden": "true" }, Object.values(HANDS).map(([, ic]) => h("span.rps-hand", null, icon(ic, 30))));
  const last = g.rounds.at(-1), round = g.rounds.length, mark = picks.get(m.id), chosen = mark?.round === round ? mark.pick : null;
  const reveal = old && old.rounds.length < round;
  const result = last && (() => {
    const [a, b] = last, won = a === b ? -1 : BEATS[a][0] === b ? 0 : 1;
    return h("div.rps-reveal", { class: reveal ? "live" : "", role: "status" }, h("span.rps-hand.p0", { class: won === 0 ? "win" : won === 1 ? "lose" : "" }, icon(HANDS[a][1], 34)), h("div", null, h("b", null, won < 0 ? "Aynı el" : `${BEATS[last[won]][1]}`), h("small", null, won < 0 ? "Tekrar oynanır" : g.players[won] === S.me.id ? "Eli sen aldın" : `Eli ${name(g.players[won])} aldı`)), h("span.rps-hand.p1", { class: won === 1 ? "win" : won === 0 ? "lose" : "" }, icon(HANDS[b][1], 34)));
  })();
  return h("div.rps-body", null, result,
    g.state === "playing" && mine >= 0 && h("div.rps-picks", { role: "group", "aria-label": "Seçimin" }, Object.entries(HANDS).map(([k, [label, ic]]) => {
      const run = move(k);
      return h("button.rps-pick", { type: "button", dataset: { key: k }, disabled: !myTurn, "aria-pressed": String(chosen === k), onclick: e => { picks.set(m.id, { round, pick: k }); run(e); } }, icon(ic, 26), label);
    })),
    g.state === "playing" && mine < 0 && !result && h("div.rps-hands", { "aria-hidden": "true" }, [0, 1].map(i => h("span.rps-hand", { class: `p${i}` }, icon(g.chosen[i] ? "check" : "circle-help", 28)))));
}

const CHOICES = { ...PARTY, ...GAMES, turnuva: ["Turnuva", "4-16 kişi, yenilen elenir"], kelime: ["Günün kelimesi", "Tek başına, günde bir kez"] };
/** Oyun ve rakip seçtirir. Özel sohbette rakip bellidir. want: "/oyun çiz" gibi yazılan ad. */
export function startGameModal(channelId, opponentId, want = "") {
  const ch = channel(channelId); if (!ch) return;
  const s = serverOf(ch);
  const wanted = fold(want.trim()), named = wanted && Object.keys(CHOICES).find(k => fold(CHOICES[k][0]).startsWith(wanted) || fold(CHOICES[k][0]).includes(` ${wanted}`));
  let game = opponentId ? "xox" : named || "ciz", rounds = 2, minutes = 0, target = 1, of = "satranc", category = "", opponent = opponentId || (ch.kind === "dm" ? dmPeer(ch).id : null), people = null;
  const list = h("div.sel-list.opponents", { role: "radiogroup", "aria-label": "Rakip" });
  const search = h("input.input", { type: "search", placeholder: "Rakip ara", "aria-label": "Rakip ara", oninput: () => draw() });
  const option = (id, face, title, text) => h("label.opponent", null, h("input", { type: "radio", name: "rakip", checked: opponent === id, onchange: () => { opponent = id; } }), face, h("span.grow", null, h("b.ellipsis", null, title), h("small.ellipsis", null, text)), icon("check", 17));
  function draw() {
    const q = search.value.trim().toLocaleLowerCase("tr");
    const found = (people || []).filter(u => `${display(u, s?.id).name} ${u.username}`.toLocaleLowerCase("tr").includes(q)).sort((a, b) => (b.id === opponent) - (a.id === opponent) || (user(a.id).status === "offline") - (user(b.id).status === "offline")).slice(0, 40);
    search.hidden = (people?.length || 0) < 7;
    fill(list, !q && option(null, h("span.game-seat", null, icon("users", 17)), "Herkese açık", "Kanaldan ilk katılan rakibin olur"), found.map(u => option(u.id, avatar(u, 34, { status: true }), botName(display(u, s?.id)), `@${u.username}`)), q && !found.length && h("p.muted.sel-none", null, "Kimse bulunamadı."));
  }
  const cards = h("div.game-cards", { role: "radiogroup", "aria-label": "Oyun" }, Object.entries(opponentId ? GAMES : CHOICES).filter(([k]) => k !== "turnuva" || s).map(([k, [title, text]]) => h("label.game-choice", null, h("input", { type: "radio", name: "oyun", checked: k === game, onchange: () => { game = k; drawExtra(); } }), h("span.game-thumb", { class: k, "aria-hidden": "true" }, thumb(k)), h("b", null, title), h("small", null, text))));
  const extra = h("div.col");
  const categories = select([["", "Karışık"]], "", v => { category = v; });
  api.get("/party/categories").then(list => add(categories, list.map(c => h("option", { value: c }, c)))).catch(console.error); // karışık yine oynanır
  const pace = k => [["satranc", "tavla"].includes(k) && h("div.field", null, h("span.field-label", null, "Kişi başına süre"), segmented([[0, "Süresiz"], [3, "3 dk"], [5, "5 dk"], [10, "10 dk"]], minutes, v => { minutes = v; }, "Kişi başına süre")),
    k === "tavla" && h("div.field", null, h("span.field-label", null, "Kaç sayıya"), segmented([[1, "1"], [3, "3"], [5, "5"]], target, v => { target = v; }, "Kaç sayıya"), h("small", null, "Mars iki sayıdır."))];
  function drawExtra() {
    if (game === "turnuva") return fill(extra, field("Oyun", select(Object.entries(GAME_NAMES), of, v => { of = v; drawExtra(); })), pace(of), h("p.muted", null, "Kanala kayıt kartı düşer. En az 4 kişi olunca başlatırsın, maçlar sırayla kendiliğinden açılır."));
    if (game === "kelime") return fill(extra, h("p.muted", null, "Kendi sayfasında açılır. Bitirince sonucunu istediğin sohbette paylaşabilirsin."));
    if (PARTY[game]) return fill(extra, game !== "bilgi" ? h("div.field", null, h("span.field-label", null, game === "ciz" ? "Tur sayısı" : "El sayısı"), segmented([[1, "1"], [2, "2"], [3, "3"], [4, "4"]], rounds, v => { rounds = v; }, "Tur sayısı"), h("small", null, game === "ciz" ? "Her turda herkes bir kez çizer." : "Eli bitiren 100 puan alır, ötekilerin puanı elinde kalan karta göredir.")) : field("Kategori", categories),
      h("p.muted", null, `Kanala bir davet kartı düşer. ${game === "ciz" ? "2-10 kişiyle oynanır" : game === "curcuna" ? "2-8 kişiyle oynanır" : "En çok 30 kişi katılır, tek başına da oynanır"}. Herkes gelince sen başlatırsın.`));
    fill(extra, pace(game), ch.kind === "dm" ? h("p", null, `Rakibin: ${user(opponent).name}`) : [h("h3", null, "Rakip"), search, list]);
  }
  drawExtra();
  modal({ title: "Oyun başlat", size: "large", body: [cards, extra],
    actions: [{ label: "Vazgeç" }, { label: "Oyunu başlat", kind: "primary", icon: "swords", run: () => game === "kelime" ? go("kelime") : game === "turnuva" ? api.post(`/channels/${channelId}/cup`, { game: of, minutes, target }) : PARTY[game] ? api.post(`/channels/${channelId}/party`, { game, rounds, category: game === "bilgi" ? category : null }) : api.post(`/channels/${channelId}/games`, { game, opponent, minutes, target }) }] });
  if (ch.kind === "dm") return;
  draw();
  const others = list => { people = list.filter(u => u.id !== S.me.id); draw(); };
  const visible = m => !ch.view_roles?.length || m.user.id === s.owner_id || s.roles.some(r => (r.is_default || m.roles.includes(r.id)) && r.perms & 1) || m.roles.some(r => ch.view_roles.includes(r));
  if (!s) return others(ch.members);
  loadMembers(s.id).then(map => others([...map.values()].filter(visible).map(m => m.user))).catch(oops);
}
function thumb(kind) {
  if (PARTY[kind]) return icon(PARTY[kind][2], 34);
  if (HEAVY[kind]) return icon({ satranc: "chess-knight", tavla: "dices", turnuva: "trophy" }[kind], 34);
  if (kind === "kelime") return [2, 0, 1, 1, 2, 0, 2, 2, 2].map(x => h("i", { class: ["none", "near", "hit"][x] }));
  if (kind === "xox") return [cross(), ring(), ring(), null, cross(), null, ring(), null, cross()].map(x => h("i", null, x));
  if (kind === "connect4") return [null, null, 0, null, 0, 1, 1, null, 0, 1, 0, 1].map(x => h("i", { class: x === null ? "" : `p${x}` }));
  return Object.values(HANDS).map(([, ic]) => icon(ic, 24));
}
