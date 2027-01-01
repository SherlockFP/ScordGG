// Süsler: koleksiyondan takılan çerçeve, ad efekti, kart efekti, baloncuk ve sese giriş. Kimin ne taktığı kişi kartındaki `look` alanındadır.
// Stil (css/cosmetics.css) ve çizimler ilk süslü kişi görününce iner; listelerde canlandırma yalnızca üzerine gelince oynar.
import { S, on, pref } from "./store.js";
import { lite, still } from "./motion.js";

const PICTO = /\p{Extended_Pictographic}/u; // adındaki emojiyi tek renge boyamasın
const sheets = new Map();
/** css/<ad>.css dosyasını bir kez yükler. */
export const loadSheet = name => sheets.get(name) || sheets.set(name, new Promise(done => {
  const el = document.createElement("link"), css = document.querySelector('link[href$="/perf.css"], link[href$="/app.css"]');
  Object.assign(el, { rel: "stylesheet", href: new URL(`../css/${name}.css`, import.meta.url).href, onload: done, onerror: () => { el.remove(); sheets.delete(name); done(); } });
  css ? css.before(el) : document.head.append(el); // performans modunun kuralları sonda kalsın
})).get(name);

/** Gösterilecek süsler ya da null. "Başkalarının süslerini göster" kapalıysa yalnızca kendiminkiler. */
export function lookOf(u) {
  const look = u?.look && (u.id === S.me?.id || pref("decor")) ? u.look : null;
  if (look) loadSheet("cosmetics");
  return look;
}
const nameOf = u => { const fx = lookOf(u)?.name; return fx && !PICTO.test(u.name) ? fx : null; };
const set = (el, key, v) => v ? el.dataset[key] = v : delete el.dataset[key];

/** ui.js avatar() çağırır. Yanındaki ad (`.avatar + b`, `.avatar + .grow > b`) efektini css'te buradan alır. */
export function dress(el, u) {
  const look = lookOf(u), frame = look?.frame;
  set(el, "fx", nameOf(u)); el.classList.toggle("framed", !!frame);
  let ring = el.querySelector(":scope > .fr");
  if (!frame) return void ring?.remove();
  if (!ring) { ring = document.createElement("i"); ring.className = "fr"; el.insertBefore(ring, el.querySelector(":scope > .status-dot")); }
  ring.dataset.fr = frame;
}
/** Avatarın yanında durmayan adların h() özellikleri. */
export const named = u => ({ "data-named": u.id, "data-fx": nameOf(u) });
export const bubbleOf = u => lookOf(u)?.bubble || null;

/** Profil kartının üst bölümünde süzülen parçalar; `card` verilmezse null. */
export function cardFx(card) {
  if (!card) return null;
  loadSheet("cosmetics");
  const el = document.createElement("div"); el.className = "pf-fx"; el.dataset.card = card; el.setAttribute("aria-hidden", "true");
  for (let i = 0; i < 16; i++) { // dağılım sabittir: kart yeniden çizilince parçalar sıçramaz
    const bit = document.createElement("i"), r = n => (Math.sin(i * 12.9 + n * 78.2) * 43758.5 % 1 + 1) % 1;
    for (const [k, v] of Object.entries({ "--x": `${(i * 61.8 + 4) % 100}%`, "--y": `${6 + r(1) * 84}%`, "--d": `${-r(2) * 9}s`, "--s": .6 + r(3) * .8, "--w": `${r(4) * 40 - 20}px`, "--i": i })) bit.style.setProperty(k, v);
    el.append(bit);
  }
  return el;
}
/** Ses sahnesinde kutucuğu yeni beliren kişinin girişi. */
export function entrance(tile, u) { const fx = lookOf(u)?.enter; if (fx && !still() && !lite() && !document.hidden) import("./entrance.js").then(m => m.enter(tile, fx)).catch(console.warn); }

// Süs değişince ekrandaki yüzler ve adlar yerinde güncellenir, görünümler yeniden çizilmez
const worn = new Map(), sig = u => JSON.stringify(u.look || null) + PICTO.test(u.name);
function repaint(id) {
  const who = el => S.users.get(+(el.dataset.user || el.dataset.named || el.dataset.author)), at = k => document.querySelectorAll(id ? `[data-${k}="${id}"]` : `[data-${k}]`);
  for (const el of at("user")) if (el.classList.contains("avatar") && who(el)) dress(el, who(el));
  for (const el of at("named")) if (who(el)) set(el, "fx", nameOf(who(el)));
  for (const el of at("author")) if (who(el)) set(el, "bub", bubbleOf(who(el)));
}
on("user_update me_update", u => { const s = sig(u), was = worn.get(u.id) ?? "null" + PICTO.test(u.name); worn.set(u.id, s); if (s !== was) repaint(u.id); });
let shown = true; // başka cihazda değişen tercih "me_update" ile gelir
on("prefs me_update ready", () => { const v = pref("decor"); if (v !== shown) { shown = v; repaint(); } });
on("ready", () => { worn.clear(); for (const u of S.users.values()) if (u.look) worn.set(u.id, sig(u)); });
