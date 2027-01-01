// Tema seçici: gruplar, arama, yıldız, rastgele. Üzerine gelinen ya da odaklanan tema seçilmeden bütün uygulamada görünür.
import { touchy } from "../touch.js";
import { on, pref, setPref } from "../store.js";
import { button, fill, h, icon, iconButton, oops, segmented, toast, toggle } from "../ui.js";
import { CHARACTERS, PRESETS, THEMES, character, isLight } from "../theme.js";
import { activeTheme, allThemes, loadCharacters, tryTheme } from "../look.js";
import { fold } from "../emoji.js";
import { play } from "../sfx.js";
import { importTheme, miniTheme, removeTheme, shareTheme, themeEditor } from "./theme-studio.js";

const own = () => Object.entries(pref("themes")).map(([id, t]) => [`ozel-${id}`, t.name]);
const tone = c => c ? isLight(c) ? "açık aydınlık" : "koyu karanlık" : "";
/** [grup, başlık, açıklama, () => [[kimlik, ad, açıklama, arama sözcükleri]]] */
const GROUPS = [
  ["klasik", "Klasikler", null, () => THEMES.map(([id, n, d]) => [id, n, d, id === "gun" ? "açık" : "koyu karanlık"])],
  ["renk", "Renkler", null, () => [...PRESETS].sort((a, b) => isLight(a[2]) - isLight(b[2])).map(([id, n, c]) => [id, n, isLight(c) ? "Açık" : "Koyu", tone(c)])],
  ["karakter", "Karakterli", "Kendi yazı tipi, çizimleri, köşeleri ve sesi olan temalar.", () => CHARACTERS.map(([id, n, d, c, , words]) => [id, n, d, `${words} ${tone(c)}`])],
  ["benim", "Benim temalarım", null, () => own().map(([id, n]) => [id, n, "Senin teman", ""])],
];
const favs = () => pref("themeFavs").filter(id => allThemes().some(t => t[0] === id));
let tab = "hepsi"; // pencere kapanıp açılınca kaldığı yerden

/** apply(id, olay): temayı seçer. leave(): ayarlar penceresini kapatır, pencereyi döndürür. → {el, destroy} */
export function themePicker(apply, leave) {
  loadCharacters();
  const list = h("div.tp-list"), note = h("p.tp-note", { role: "status" }), tools = h("div.row.wrap"), mood = h("div.tp-mood");
  const search = h("input.input", { type: "search", placeholder: "Tema ara", "aria-label": "Tema ara", oninput: () => draw() });
  const nameOf = id => allThemes().find(t => t[0] === id)?.[1];
  let timer, over = null;
  /** Kısa bekleme: fare kartların üstünden geçerken her biri için bütün uygulama boyanmasın. */
  const peek = (id, wait = 110) => {
    if (id === over) return; over = id; clearTimeout(timer);
    timer = setTimeout(() => { const show = id && id !== activeTheme() ? id : null; tryTheme(show); note.textContent = show ? `Önizleme: ${nameOf(show)}. Kullanmak için tıkla.` : IDLE; }, wait);
  };
  const IDLE = touchy() ? "Dokununca seçilir. Göz düğmesi seçmeden uygulamada dener." : "Üzerine gelince bütün uygulamada önizlenir, tıklayınca seçilir."; note.textContent = IDLE;
  const pick = (id, e) => { clearTimeout(timer); over = id; apply(id, e); note.textContent = IDLE; };

  const card = ([id, name, hint]) => {
    const starred = pref("themeFavs").includes(id);
    return h("div.tp-card", { "data-id": id }, h("button.choice", { type: "button", role: "radio", "aria-checked": "false", dataset: { value: id }, onclick: e => pick(id, e) }, miniTheme(id), h("span", null, h("b.ellipsis", null, name), h("small.ellipsis", null, hint)), h("i.tick", null, icon("check", 13))),
      h("div.tp-acts", null,
        iconButton("eye", `${name}: uygulamada dene`, () => tryOn(id, leave, apply), { class: "small" }),
        iconButton("star", starred ? `${name}: favorilerden çıkar` : `${name}: favorilere ekle`, () => setPref("themeFavs", starred ? pref("themeFavs").filter(x => x !== id) : [...favs(), id]), { class: `small tp-star${starred ? " on" : ""}`, "aria-pressed": String(starred) })));
  };
  let drawn = "";
  const draw = () => {
    const q = fold(search.value.trim()), all = GROUPS.map(([key, title, hint, rows]) => [key, title, hint, rows()]), now = activeTheme();
    const star = favs(), rows = all.flatMap(g => g[3]), groups = [["favori", "Favoriler", null, star.map(id => rows.find(r => r[0] === id)).filter(Boolean)], ...all]
      .map(([key, title, hint, l]) => [key, title, hint, q ? l.filter(r => `${fold(r[1])} ${fold(r[2] || "")} ${fold(r[3] || "")}`.includes(q)) : l]).filter(([key, , , l]) => l.length ? q || tab === "hepsi" || tab === key : tab === key && !q && (key === "benim" || key === "favori"));
    const key = JSON.stringify([q, tab, star, pref("themes")]);
    if (key !== drawn) {
      drawn = key; const held = document.activeElement?.closest?.(".tp-card"), at = held && list.contains(held) && [held.dataset.id, document.activeElement.className];
      fill(list, groups.length ? groups.map(([key, title, hint, l]) => h("section", null, h("div.tp-title", null, h("b.set-label", null, title), h("small", null, hint || `${l.length} tema`)),
        l.length ? h("div.tp-grid", { role: "radiogroup", "aria-label": title, class: key === "karakter" ? "big" : "" }, l.map(card)) : h("p.muted", null, key === "benim" ? "Henüz kendi teman yok. Yeni tema ile renkleri seç ya da bir arkadaşının kodunu ekle." : "Yıldızladığın temalar burada durur."))) : h("p.muted", null, "Bu aramaya uyan tema yok."));
      if (at) [...list.querySelectorAll(`[data-id="${at[0]}"] button`)].find(b => b.className.split(" ")[1] === at[1].split(" ")[1])?.focus({ preventScroll: true });
    }
    for (const b of list.querySelectorAll(".choice")) b.setAttribute("aria-checked", String(b.dataset.value === now));
    for (const g of list.querySelectorAll(".tp-grid")) { const b = g.querySelector('[aria-checked="true"]') || g.querySelector(".choice"); for (const c of g.querySelectorAll("button")) c.tabIndex = c.closest(".tp-card") === b.closest(".tp-card") ? 0 : -1; }
    fill(tools, button("Yeni tema", () => themeEditor(), { kind: "primary", icon: "swatch-book" }), now.startsWith("ozel-") && button("Düzenle", () => themeEditor(now), { icon: "pencil" }), button("Paylaş", e => shareTheme(e.currentTarget, now), { icon: "share-2" }), button("Kodla ekle", () => importTheme().catch(oops), { icon: "download" }),
      now.startsWith("ozel-") && button("Sil", () => removeTheme(now), { kind: "ghost", icon: "trash-2" }));
  };
  const drawMood = () => fill(mood, character(activeTheme()) && [
    toggle("Temanın kendi yazı tipi", pref("themeFont"), v => setPref("themeFont", v), pref("font") === "onest" ? "Kapalıyken Onest kullanılır." : "Aşağıda başka bir yazı tipi seçtiğin için şu an o kullanılıyor."),
    toggle("Temanın kendi sesleri", pref("themeSound"), v => { setPref("themeSound", v); play("message"); }, "Bildirim ve katılma sesleri aynı ezgiyi temanın çalgısıyla çalar."),
    button("Sesi dinle", () => play("mention"), { icon: "volume-2", kind: "small" })]);

  // Yerleşim kayınca tarayıcının ürettiği sahte fare olayları önizlemeyi değiştirmesin diye gerçek harekete bakılır
  list.addEventListener("pointermove", e => { if (e.pointerType === "mouse" && (e.movementX || e.movementY)) peek(e.target.closest(".tp-card")?.dataset.id || null); });
  list.addEventListener("pointerleave", () => peek(null, 60));
  list.addEventListener("focusin", e => { if (e.target.matches(":focus-visible")) peek(e.target.closest(".tp-card")?.dataset.id || null); });
  list.addEventListener("focusout", e => { if (!list.contains(e.relatedTarget)) peek(null, 60); });
  list.addEventListener("keydown", e => { // oklar yalnızca gezdirir, Enter seçer
    const b = e.target.closest(".choice"), d = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 0, ArrowUp: 0 }[e.key]; if (!b || d === undefined) return;
    e.preventDefault();
    const cards = [...list.querySelectorAll(".choice")], i = cards.indexOf(b), r = b.getBoundingClientRect(), down = e.key === "ArrowDown";
    const next = d ? cards[(i + d + cards.length) % cards.length] : (down ? cards.slice(i + 1) : cards.slice(0, i).reverse()).find(c => { const x = c.getBoundingClientRect(); return Math.abs(x.top - r.top) > 20 && x.left < r.right && x.right > r.left; });
    if (next) { next.tabIndex = 0; next.focus(); next.scrollIntoView({ block: "nearest" }); }
  });
  const random = button("Rastgele", e => {
    const before = pref("theme"), pool = allThemes().filter(t => t[0] !== activeTheme()), [id, name] = pool[Math.floor(Math.random() * pool.length)];
    pick(id, e); toast(`${name} seçildi.`, { kind: "ok", action: { label: "Geri al", run: () => apply(before) } });
  }, { icon: "dices" });

  const tabs = segmented([["hepsi", "Tümü"], ["favori", "Favoriler"], ...GROUPS.map(g => [g[0], g[1]])], tab, v => { tab = v; search.value = ""; draw(); }, "Tema grubu");
  draw(); drawMood();
  const off = on("prefs me_update route", key => { const k = typeof key === "string" ? key : ""; if (!k || k.startsWith("theme") || /^(serverThemes|day)/.test(k)) draw(); if (!k || /^(theme|font|serverThemes)/.test(k)) drawMood(); });
  return { el: h("div.tp", null, h("div.tp-top", null, h("div.set-search.tp-search", null, icon("search", 16), search), random), tabs, note, list, mood, tools), destroy() { off(); clearTimeout(timer); tryTheme(null); } };
}

/** Ayarları kapatıp temayı sohbetin üstünde dener; Vazgeç ve Esc eskisine döner. */
function tryOn(id, leave, apply) {
  const dlg = leave(); document.querySelector(".try-bar")?.hidePopover();
  const order = allThemes().map(t => t[0]), name = h("b.ellipsis");
  let done = false;
  const show = next => { id = next; tryTheme(id); name.textContent = allThemes().find(t => t[0] === id)[1]; }, step = d => show(order[(order.indexOf(id) + d + order.length) % order.length]);
  const bar = h("div.try-bar", { popover: "manual", role: "dialog", "aria-label": "Tema denemesi", ontoggle: e => { if (e.newState === "closed") { removeEventListener("keydown", keys, true); bar.remove(); if (!done) tryTheme(null); } } },
    iconButton("chevron-left", "Önceki tema", () => step(-1)), h("span.grow", null, h("small", null, "Deneniyor"), name), iconButton("chevron-right", "Sonraki tema", () => step(1)),
    button("Vazgeç", () => bar.hidePopover(), { kind: "small" }), button("Uygula", e => { done = true; apply(id, e); bar.hidePopover(); }, { kind: "small primary" }));
  const keys = e => { if (e.key === "Escape" && !document.querySelector("dialog[open]")) { e.preventDefault(); e.stopPropagation(); bar.hidePopover(); } };
  const start = () => { document.body.append(bar); bar.showPopover(); show(id); addEventListener("keydown", keys, true); bar.querySelector(".primary").focus(); };
  dlg.addEventListener("close", start, { once: true }); // ayarlar kapanırken kendi önizlemesini geri alır, deneme ondan sonra başlar
}
