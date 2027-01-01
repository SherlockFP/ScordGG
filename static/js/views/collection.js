// Koleksiyon: parçaları kendi üzerinde dener, açar, takar ve çıkarır. Neyin açık olduğuna sunucu karar verir (scord/cosmetics.py).
import * as api from "../api.js";
import { S, on, pref, setPref } from "../store.js";
import { avatar, busy, button, fill, h, icon, segmented, toast, toggle } from "../ui.js";
import { animate, burst } from "../motion.js";
import { badgeName } from "../badges.js";
import { cardFx, entrance, named } from "../decor.js";
import { play } from "../sfx.js";
import { loadError } from "./server-modals.js";

const KINDS = [["frame", "Çerçeve"], ["name", "Ad"], ["card", "Kart"], ["enter", "Sese giriş"], ["bubble", "Baloncuk"]];
const ABOUT = { frame: "Yüzünün çevresinde, göründüğün her yerde.", name: "Adının renkleri. Herkesin temasında okunur tona çekilir.", card: "Profil kartının üst bölümünde süzülür.", enter: "Ses kanalına girdiğinde kutucuğunda bir kez oynar.", bubble: "Mesaj baloncuğun. Balonlu sohbet görünümünü kullananlar görür." };

export function collection(box, setStars) {
  let d = null, kind = "frame", trial = {}, picked = null; // trial: takmadan denenenler {tür: kimlik|null}
  const me = () => ({ ...S.me, status: S.me.status, look: { ...d.worn, ...trial } });
  const item = id => d.items.find(i => i.id === id), shown = k => k in trial ? trial[k] : d.worn[k] || null;
  const stage = h("section.kol-stage.fx-live", { "aria-label": "Önizleme" }), action = h("div.kol-action", { role: "status" }), grid = h("div.kol-grid", { role: "radiogroup", "aria-label": "Parçalar" }), about = h("p.muted");

  const demo = (u, big) => h("article.msg", { class: "own", "data-bub": u.look.bubble || null }, h("div.msg-main", null, h("div.msg-content", null, h("div.msg-text", null, big ? "Selam, bu akşam oyun var mı?" : "Selam"))));
  function drawStage() {
    const u = me(), name = h("h2", { ...named(u), "data-named": 0, "data-text": u.name }, u.name);
    const tile = h("div.tile.kol-tile", { style: { "--tile": u.accent } }, avatar(u, 64), h("span.tile-name", null, h("span.ellipsis", { ...named(u), "data-named": 0 }, u.name)));
    fill(stage, h("div.kol-card.pf", null, h("div.pf-cover", { style: { background: S.me.banner ? `center/cover url("${S.me.banner}")` : S.me.accent } }), cardFx(shown("card")), h("div.kol-who", null, h("div.pf-face", null, avatar(u, 84, { status: true })), name)),
      h("div.kol-side", null, tile, h("div.kol-chat", { "data-chat": "balon" }, demo(u, true))));
    if (kind === "enter" && shown("enter")) requestAnimationFrame(() => entrance(tile, u));
  }
  const face = i => {
    const u = { ...S.me, look: { [i.kind]: i.id } };
    if (i.kind === "frame") return avatar(u, 52);
    if (i.kind === "name") return h("b.kol-name", { ...named(u), "data-named": 0 }, S.me.name.slice(0, 12));
    if (i.kind === "card") return h("span.kol-mini", { style: { "--tone": S.me.accent } }, cardFx(i.id));
    if (i.kind === "enter") return h("span.kol-mini.kol-enter", null, icon({ "g-isik": "sun", "g-balon": "circle", "g-kalp": "heart", "g-duman": "waves", "g-yildiz": "star", "g-simsek": "zap", "g-roket": "rocket", "g-konfeti": "sparkles" }[i.id] || "sparkles", 26));
    return h("span.kol-mini.kol-bubble", { "data-chat": "balon" }, demo(u));
  };
  const price = i => i.owned ? d.worn[i.kind] === i.id && h("small.kol-on", null, icon("check", 13), "Üzerinde") : i.badge ? h("small", null, icon("lock", 12), badgeName(i.badge)) : h("small", null, icon("star", 12), i.price);
  function drawGrid() {
    const list = d.items.filter(i => i.kind === kind), on = shown(kind), had = grid.contains(document.activeElement);
    const cell = (id, name, inner, foot, locked) => h("button.kol-item", { type: "button", role: "radio", class: locked ? "locked" : "", "aria-checked": String((on || "") === id), tabIndex: (on || "") === id ? 0 : -1, dataset: { id }, onclick: () => choose(id || null) }, h("span.kol-face", null, inner), h("b.ellipsis", null, name), foot);
    fill(grid, cell("", "Boş", icon("circle-x", 26), !d.worn[kind] && h("small.kol-on", null, icon("check", 13), "Üzerinde")), list.map(i => cell(i.id, i.name, face(i), price(i), !i.owned)));
    about.textContent = `${ABOUT[kind]} ${list.filter(i => i.owned).length}/${list.length} açık.`;
    if (had) grid.querySelector('[aria-checked="true"]')?.focus({ preventScroll: true });
  }
  function drawAction() {
    const on = shown(kind), i = on && item(on), same = on === (d.worn[kind] || null);
    picked = on;
    fill(action, same ? h("p.muted", null, on ? "Bunu takıyorsun." : "Bir parçaya dokun, önce üzerinde gör.")
      : !i ? button("Çıkar", busy(() => wear(null)), { kind: "primary", icon: "x" })
      : i.owned ? button("Tak", busy(() => wear(i.id)), { kind: "primary", icon: "check" })
      : i.badge ? h("p", null, icon("lock", 15), h("span", null, h("b", null, badgeName(i.badge)), " rozetini kazanınca açılır."))
      : d.stars >= i.price ? button(`${i.price} yıldızla aç ve tak`, busy(() => open(i)), { kind: "primary", icon: "star" })
      : h("p", null, icon("star", 15), h("span", null, `${i.price} yıldız gerekiyor, sende ${d.stars} var.`)),
      !same && button("Vazgeç", () => { trial = {}; drawAll(); }, { kind: "ghost" }));
  }
  const drawAll = () => { drawStage(); drawGrid(); drawAction(); };
  function choose(id) { trial = { [kind]: id }; drawAll(); if (kind === "enter" && id) entrance(grid.querySelector('[aria-checked="true"] .kol-mini'), me()); animate(stage.querySelector(kind === "enter" ? ".kol-side" : ".kol-card"), [{ transform: "scale(.985)" }, {}], { duration: 220 }); }
  async function wear(id) {
    d.worn = await api.put("/me/look", { [kind]: id }); trial = {}; S.me.look = d.worn; drawAll(); play("success");
    if (id) { const at = stage.querySelector(".pf-face"); if (at && kind !== "enter") burst(at, () => icon("sparkles", 15), 8); }
    if (kind === "bubble" && id && pref("chatStyle") !== "balon") toast("Baloncuğunu balonlu sohbeti kullananlar görür. Sen düz görünümdesin.", { action: { label: "Balonlu yap", run: () => setPref("chatStyle", "balon") } });
  }
  async function open(i) { const r = await api.post(`/cosmetics/${i.id}`); Object.assign(d, r); setStars(d.stars); await wear(i.id); toast(`${i.name} artık senin.`, { kind: "ok", ms: 2500 }); }
  // Ok tuşları seçer, seçim yalnızca dener: kaydetmek ayrı düğmedir
  grid.addEventListener("keydown", e => {
    const all = [...grid.children], at = all.indexOf(document.activeElement), cols = getComputedStyle(grid).gridTemplateColumns.split(" ").length, step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: cols, ArrowUp: -cols }[e.key];
    if (at < 0 || !step) return; e.preventDefault(); const next = all[Math.max(0, Math.min(all.length - 1, at + step))]; choose(next.dataset.id || null); grid.querySelector('[aria-checked="true"]').focus();
  });
  const load = () => api.get("/cosmetics").then(r => {
    d = r; setStars(d.stars);
    fill(box, h("div.kol", null, h("div.kol-left", null, stage, action, toggle("Başkalarının süslerini göster", pref("decor"), v => setPref("decor", v), "Kapatırsan çerçeve, ad ve kart efektleri yalnızca sende görünür.")),
      h("div.kol-right", null, segmented(KINDS, kind, v => { kind = v; trial = {}; drawAll(); }, "Parça türü"), about, grid)));
    drawAll();
  }).catch(e => fill(box, loadError(e, load)));
  load();
  return on("quests", q => { if (d && q.stars !== d.stars) { d.stars = q.stars; setStars(d.stars); drawAction(); } });
}
