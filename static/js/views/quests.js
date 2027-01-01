// Görevler sayfası (#/gorevler), Koleksiyon ve SCORD yılın sekmeleri. İlerlemeyi sunucu hesaplar, burada yalnızca gösterilir.
import * as api from "../api.js";
import { S, on } from "../store.js";
import { add, button, fill, h, icon, segmented, spinner, toast } from "../ui.js";
import { animate, burst } from "../motion.js";
import { go, registerView } from "../router.js";
import { topbar } from "../shell.js";
import { loadSheet } from "../decor.js";
import { play } from "../sfx.js";
import { loadError } from "./server-modals.js";

const TABS = [["gorevler", "Görevler", "list-checks"], ["koleksiyon", "Koleksiyon", "sparkles"], ["yilim", "SCORD yılın", "gift"]];
export const starCount = n => h("span.star-count", { "aria-label": `${n} yıldız` }, icon("star", 16), h("b", null, n.toLocaleString("tr")));

/** Sayıyı yeni değerine sayarak götürür; azaltılmış harekette doğrudan yazar. */
export function countTo(el, to, from = 0, ms = 700) {
  const t0 = performance.now(), still = document.documentElement.dataset.motion === "az" || matchMedia("(prefers-reduced-motion: reduce)").matches;
  const step = t => { const k = still || document.hidden ? 1 : Math.min(1, (t - t0) / ms); el.textContent = Math.round(from + (to - from) * (1 - (1 - k) ** 3)).toLocaleString("tr"); if (k < 1 && el.isConnected) requestAnimationFrame(step); };
  el.textContent = to.toLocaleString("tr"); requestAnimationFrame(step);
  return el;
}

/** Görev tamamlanınca köşede küçük haber; sayfa açıksa kart kendisi kutlar. */
export function celebrate(d) {
  if (S.route.name === "quests" && S.route.tab === "gorevler") return;
  for (const q of d.items.filter(q => d.fresh.includes(q.id)))
    toast(q.text, { title: `Görev tamam, +${q.reward} yıldız`, kind: "ok", action: { label: "Gör", run: () => go("gorevler") } });
}

registerView("quests", (el, route) => {
  const box = h("div.qs-box", null, spinner()), stars = h("span.qs-stars");
  let clean = null, gone = false;
  add(el, topbar("list-checks", "Görevler ve koleksiyon", stars), h("div.page", null, h("div.page-inner.qs", null, segmented(TABS, route.tab, go, "Bölüm"), box)));
  const setStars = n => { const b = stars.querySelector("b"), was = b ? +stars.dataset.n : n; stars.dataset.n = n; if (!b) fill(stars, starCount(n)); else if (was !== n) { stars.firstChild.setAttribute("aria-label", `${n} yıldız`); countTo(b, n, was); animate(stars, [{ transform: "scale(1.25)" }, {}], { duration: 320 }); } };
  loadSheet("quests").then(async () => {
    if (gone) return;
    const mod = route.tab === "koleksiyon" ? import("./collection.js").then(m => m.collection) : route.tab === "yilim" ? import("./recap.js").then(m => m.recapTab) : daily;
    const c = (await mod)(box, setStars); gone ? c?.() : clean = c;
  }).catch(e => { if (!gone) fill(box, loadError(e, () => location.reload())); });
  if (route.tab === "yilim") api.get("/cosmetics").then(d => { if (!gone) setStars(d.stars); }).catch(() => {}); // sayaç olmadan da sayfa tamdır
  return () => { gone = true; clean?.(); };
});

const R = 26, LEN = 2 * Math.PI * R;
function ring(q) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg"); svg.setAttribute("viewBox", "0 0 60 60"); svg.setAttribute("class", "qs-ring");
  for (const cls of ["", "fill"]) { const c = document.createElementNS("http://www.w3.org/2000/svg", "circle"); for (const [k, v] of Object.entries({ cx: 30, cy: 30, r: R, class: cls })) c.setAttribute(k, v); svg.append(c); }
  svg.lastChild.style.strokeDasharray = LEN; svg.lastChild.style.strokeDashoffset = LEN * (1 - q.progress / q.goal);
  return h("span.qs-face", { role: "progressbar", "aria-label": q.text, "aria-valuemin": 0, "aria-valuemax": q.goal, "aria-valuenow": q.progress }, svg, icon(q.done ? "check" : q.icon, 24));
}
function daily(box, setStars) {
  let d = null, offset = 0;
  const clock = h("b"), list = h("ul.qs-list"), cards = new Map();
  const card = q => h("li.qs-card", { class: q.done ? "done" : "" }, ring(q), h("div.grow", null, h("h3", null, q.text), h("p", null, q.done ? "Tamamlandı" : q.goal > 1 ? `${q.progress}/${q.goal}${q.minutes ? " dakika" : ""}` : "Henüz başlamadın")),
    q.done || !q.path ? null : button("Git", () => go(q.path), { kind: "small soft", "aria-label": `${q.text}: git` }), h("span.qs-gain", { "aria-label": `${q.reward} yıldız` }, `+${q.reward}`, icon("star", 15)));
  const draw = next => {
    const first = !d || d.day !== next.day, was = d; d = next; offset = d.now - Date.now(); setStars(d.stars);
    if (first) { cards.clear(); fill(list); }
    for (const q of d.items) {
      const old = was?.items.find(x => x.id === q.id), sig = JSON.stringify(q); if (!first && JSON.stringify(old) === sig) continue;
      const node = card(q), prev = cards.get(q.id); prev ? prev.replaceWith(node) : list.append(node); cards.set(q.id, node);
      if (prev && q.done && !old.done) { play("success"); burst(node.querySelector(".qs-face"), () => icon("star", 16), 9); animate(node, [{ transform: "scale(.97)" }, { transform: "scale(1.02)", offset: .5 }, {}], { duration: 420 }); }
    }
    const left = d.items.filter(q => !q.done).length;
    note.textContent = !d.items.length ? "Bugün sana uygun görev bulamadık. Bir sunucuya katılınca ya da arkadaş ekleyince burası dolar." : left ? "" : "Bugünlük hepsi tamam. Yarın üç yeni görev gelir.";
    tick();
  };
  const note = h("p.qs-note", { role: "status" });
  const tick = () => { if (!d) return; const m = Math.ceil((d.next_at - Date.now() - offset) / 60_000); if (m <= 0) { load(); return; } clock.textContent = m < 60 ? `${m} dakika` : `${Math.floor(m / 60)} saat ${m % 60} dakika`; };
  const load = () => api.get("/me/quests").then(r => { if (!head.isConnected) fill(box, head, list, note, foot); draw(r); }).catch(e => fill(box, loadError(e, load)));
  const head = h("header.qs-head", null, h("div.grow", null, h("h2", null, "Bugünün görevleri"), h("p.muted", null, "Yenilenmesine ", clock, " var. Atladığın görevin bir cezası yok.")));
  const foot = h("p.qs-foot", null, "Yıldızlar yalnızca ", h("a", { href: "#/koleksiyon" }, "koleksiyondaki"), " süslere gider. Satılmaz, satın alınmaz.");
  load();
  const offs = [on("quests", draw), on("ready", load)], timer = setInterval(tick, 20_000);
  return () => { offs.forEach(f => f()); clearInterval(timer); };
}
