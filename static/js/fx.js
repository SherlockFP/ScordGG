// Mesaj efektleri: liste, ekranda görünce bir kez oynatma, etiket, fısıltı örtüsü, gönderme seçenekleri. Çizim motoru effects.js ilk efektte yüklenir.
import { S, channel, pref } from "./store.js";
import { h, icon } from "./ui.js";
import { lite, still } from "./motion.js";
import { playEffect } from "./lazy.js";
import { fold } from "./emoji.js";

/** [kimlik, ad, simge]; kimlikler scord/messages.py Effect ile aynıdır. */
export const EFFECTS = [["konfeti", "Konfeti", "party-popper"], ["havai", "Havai fişek", "rocket"], ["kalp", "Kalpler", "heart"], ["kar", "Kar", "snowflake"], ["balon", "Balonlar", "balloon"], ["simsek", "Şimşek", "zap"], ["fisilti", "Fısıltı", "eye-off"], ["carpma", "Çarpma", "hand-fist"], ["dev", "Dev yazı", "type"]];
const NAMES = new Map(EFFECTS.map(e => [e[0], e]));
/** Gönderirken seçilen efektler, menü satırı olarak. run(kimlik) */
export const effectGrid = run => h("div.fx-grid", { role: "group", "aria-label": "Efektle gönder" }, EFFECTS.map(([id, name, ic]) => h("button", { type: "button", role: "menuitem", dataset: { efekt: id }, onclick: () => run(id) }, icon(ic, 20), name)));

/** "/efekt kalp mesaj" → {effect, text}; ad yoksa ya da bilinmiyorsa effect null; komut değilse null. */
export function effectCommand(text) {
  const m = /^\/efekt(?:\s+(\p{L}+))?(?:\s+([^]*))?$/u.exec(text); if (!m) return null;
  return { effect: m[1] && matchEffects(m[1])[0]?.[0] || null, text: (m[2] || "").trim() };
}
export const matchEffects = word => EFFECTS.filter(e => [e[0], e[1]].some(n => fold(n).startsWith(fold(word))));

// Yazıyla tetiklenen küçük kutlamalar (tercih: wordFx)
const WORDS = [["kutlu", /do[ğg]um g[üu]n[üu]n(?:[üu]z)? kutlu|iyi ki do[ğg]dun|nice (?:mutlu |güzel )?ya[şs]lara|happy birthday/i], ["yeniyil", /mutlu y[ıi]llar|yeni y[ıi]l[ıi]n(?:[ıi]z)? kutlu|happy new year/i]];
export const wordEffect = text => WORDS.find(w => w[1].test(text))?.[0] || null;

// ── Bir kez oynatma ── Oynayan mesajların kimliği bu tarayıcıda durur; başka cihazda okunmuş olan mesaj zaten oynamaz.
const SEEN = "scord_fx", BEHIND = 12, GAP = 1500;
let seen; try { seen = new Set(JSON.parse(localStorage.getItem(SEEN))); } catch { seen = new Set(); }
const waiting = new Map(); let timer = 0, lastPlay = -GAP; // mesaj satırı → efekt
const io = new IntersectionObserver(list => { for (const e of list) e.target.fxOn = e.intersectionRatio > .6 || e.intersectionRect.height > 160; if (list.some(e => e.target.fxOn)) soon(120); }, { threshold: [.1, .35, .61, 1] });
const soon = ms => { clearTimeout(timer); timer = setTimeout(check, ms); };
function check() {
  for (const el of waiting.keys()) if (!el.isConnected && !el.closest(".chat")) forget(el);
  if (!waiting.size || document.hidden || !document.hasFocus()) return; // odak dönünce yeniden bakılır
  if (document.querySelector("dialog[open], .voice-stage.expanded")) return soon(600); // üstü örtülüyken görülmüş sayılmaz
  const ready = [...waiting].filter(([el]) => el.fxOn && el.isConnected); if (!ready.length) return;
  for (const [el] of ready) { forget(el); seen.add(el.m.id); }
  localStorage.setItem(SEEN, JSON.stringify([...seen].slice(-150)));
  const [el, name] = ready.at(-1), rows = [...el.parentElement.children], now = performance.now(); // birikmiş mesajlarda yalnızca sonuncusu
  if (!pref("msgFx") && NAMES.has(name) || rows.slice(rows.indexOf(el) + 1).filter(r => r.m).length > BEHIND || now - lastPlay < GAP && el.m.author.id !== S.me.id) return;
  lastPlay = now; playEffect(name, el);
}
const forget = el => { waiting.delete(el); io.unobserve(el); };
addEventListener("focus", () => waiting.size && soon(150)); document.addEventListener("visibilitychange", () => waiting.size && soon(150));

/** Yeni çizilen mesajı izlemeye alır. fresh: şu an geldi. */
export function watchEffect(el, fresh) {
  const { m } = el, mine = m.meta?.effect, name = mine ? NAMES.has(mine) && mine : fresh && m.kind === "text" && pref("wordFx") && wordEffect(m.content);
  if (!name) return;
  if (el.isPreview || m.nonce || name === "fisilti" || still() || lite() || seen.has(m.id) || !fresh && m.id <= (channel(m.channel_id)?.last_read_id || 0)) return;
  waiting.set(el, name); io.observe(el);
}
/** İçerik her çizildiğinde: yeniden oynatma etiketi, "dev" boyu ya da fısıltı örtüsü. */
export function dress(el) {
  const e = NAMES.get(el.m.meta.effect); if (!e) return;
  const text = el.content.querySelector(".msg-text");
  if (e[0] === "fisilti") return veil(el);
  if (e[0] === "dev" && text) text.classList.add(...[hugeClass(el.m.content)].filter(Boolean));
  if (!el.isPreview && !el.m.nonce) (text || el.content).append(h("button.fx-tag", { type: "button", "aria-label": `${e[1]}, yeniden oynat`, "data-tip": `${e[1]}: yeniden oynat`, onclick: () => playEffect(e[0], el) }, icon(e[2], 13), icon("refresh-cw", 11)));
}
/** Fısıltı: metin, üzerine gelinene ya da basılana kadar bulanık durur ve ekran okuyucuya okunmaz. */
function veil(el) {
  if (el.heard) return;
  const box = el.content, inside = [...box.children]; inside.forEach(c => { c.inert = true; c.classList.add("hushed"); });
  box.classList.add("hush");
  box.append(h("button.veil", { type: "button", "aria-label": "Fısıltı, okumak için bas", onclick: () => { el.heard = true; inside.forEach(c => { c.inert = false; c.classList.remove("hushed"); }); box.classList.remove("hush"); box.querySelector(".veil").remove(); el.focus({ preventScroll: true }); } }, icon("eye-off", 13), "Fısıltı"));
}
/** Uzun yazı "dev" gönderilse de ekranı kaplamaz: boy uzunluğa göre seçilir. */
const hugeClass = text => text.length <= 24 ? "huge" : text.length <= 90 ? "big" : "";

// ── Yönlü geçiş ── Yeni görünüm gidilen yönden gelir: listede aşağıdaki kanal alttan, sunucudan ana sayfaya soldan.
let was = null;
/** Görünüm kurulmadan hemen önce çağrılır; yalnızca iki değişken yazar, hiçbir şeyi bekletmez. */
export function enterFrom(view, side, r) {
  const ch = r.name === "channel" && channel(r.channelId), sid = r.serverId || ch?.server_id || 0, servers = [...S.servers.keys()], home = ["home", "friends", "feed", "discover", "word", "inbox", "saved"];
  const now = { sid, rail: sid ? servers.indexOf(sid) + 1 : 0, row: ch ? sid ? 100 + S.servers.get(sid).channels.findIndex(c => c.id === ch.id) : 50 : sid ? 1 : home.indexOf(r.name) }, from = was; was = now;
  let dx = 0, dy = 6;
  if (from) { if (!from.sid !== !sid) { dx = sid ? 16 : -16; dy = 0; } else dy = Math.sign(now.rail - from.rail || now.row - from.row) * (now.rail !== from.rail ? 20 : 12) || 6; }
  for (const el of from && from.rail === now.rail ? [view] : [view, side]) { // kenar çubuğuna yalnızca baştan kurulacağı zaman: değişken bütün satırların stilini yeniletir
    el.style.setProperty("--dx", `${dx}px`); el.style.setProperty("--dy", `${dy}px`); }
}
