// Görünüm tercihlerini sayfaya uygular: tema (saate göre de), ölçek, yazı tipi, arka plan, odak ve yayıncı modu.
import { DEFAULTS, S, emit, on, pref } from "./store.js";
import { h } from "./ui.js";
import { PARTS, PRESETS, THEMES, isLight, onAccent, preset, unpack, within } from "./theme.js";
import { V } from "./voice/engine.js";

/** Giriş ekranında da geçerli olsun diye tarayıcıda da saklananlar. */
const KEPT = ["theme", "accent", "density", "fontSize", "motion", "background", "themes", "themeAuto", "themeDay", "themeNight", "dayFrom", "dayTo", "font", "zoom", "contrast", "chatStyle", "bubble", "emojiSize"];
/** "Görünümü sıfırla" bunları varsayılana döndürür; kullanıcının kendi temaları durur. */
export const LOOK = [...KEPT.filter(k => k !== "themes"), "wall", "channelWalls", "streamer", "focusSide"];
const dark = matchMedia("(prefers-color-scheme: dark)");
let stored = {}; try { stored = JSON.parse(localStorage.getItem("scord_look")) || {}; } catch { /* bozuk kayıt varsayılana döner */ }
const get = k => S.me ? pref(k) : stored[k] ?? DEFAULTS[k];

/** Hazır ve kendi temalarım: [kimlik, ad]. */
export const allThemes = () => [...THEMES, ...PRESETS, ...Object.entries(pref("themes")).map(([id, t]) => [`ozel-${id}`, t.name])];
/** Yedi renkli temanın renkleri; css içinde tanımlı temada ve silinmiş temada null. */
export const colorsOf = id => preset(id) || (id?.startsWith("ozel-") ? unpack(get("themes")[id.slice(5)]?.c) : null);
/** Şu an geçerli tema: otomatikse sisteme ya da saate göre seçilen. */
export function activeTheme() {
  const auto = get("themeAuto"), now = new Date();
  if (auto === "kapali") return get("theme");
  const day = auto === "sistem" ? !dark.matches : within(`${now.getHours()}:${String(now.getMinutes()).padStart(2, "0")}`, get("dayFrom"), get("dayTo"));
  return get(day ? "themeDay" : "themeNight");
}
/** Öğenin (sayfanın ya da küçük önizlemenin) renklerini verir. */
export function paintTheme(el, id, colors = colorsOf(id)) {
  el.dataset.theme = colors ? "ozel" : THEMES.some(t => t[0] === id) ? id : "klasik";
  if (colors && isLight(colors)) el.dataset.tone = "acik"; else delete el.dataset.tone;
  for (const [k] of PARTS) colors ? el.style.setProperty(`--t-${k}`, colors[k]) : el.style.removeProperty(`--t-${k}`);
  if (colors) el.style.setProperty("--t-on", onAccent(colors.accent)); else el.style.removeProperty("--t-on");
  return el;
}

let trial = null, shownTheme = null;
/** Düzenleyicideki renkleri kaydetmeden bütün uygulamada gösterir; null geri alır. */
export function tryColors(colors) { trial = colors; applyPrefs(); }

const wall = h("div.wall", { "aria-hidden": "true" }, h("i"));
document.body.prepend(wall);

export function applyPrefs() {
  const root = document.documentElement, body = document.body, set = (k, v) => v ? root.style.setProperty(k, v) : root.style.removeProperty(k);
  shownTheme = activeTheme();
  paintTheme(root, shownTheme, trial || undefined);
  Object.assign(root.dataset, { motion: get("motion"), density: get("density"), font: get("font"), chat: get("chatStyle"), bubble: get("bubble") });
  root.toggleAttribute("data-contrast", !!get("contrast"));
  set("--msg-size", `${get("fontSize")}px`);
  set("--emoji-k", { kucuk: ".82", buyuk: "1.45", dev: "2" }[get("emojiSize")]);
  const zoom = +get("zoom") || 100; root.toggleAttribute("data-zoom", zoom !== 100); set("--zoom", zoom !== 100 && String(zoom / 100));
  const accent = !trial && get("accent");
  set("--accent", accent); set("--on-accent", accent && onAccent(accent)); set("--accent-grad", accent && "none");
  // Arka plan
  const w = S.me && pref("wall");
  body.dataset.bg = get("background");
  if (w?.url) body.dataset.wall = w.all ? "hepsi" : "sohbet"; else delete body.dataset.wall;
  wall.firstChild.style.backgroundImage = w?.url ? `url("${w.url}")` : "";
  set("--wall-dim", w?.url && `${w.dim}%`); set("--wall-blur", w?.url && `${w.blur}px`);
  body.classList.toggle("no-channel-walls", !get("channelWalls"));
  paintFocus(); paintStreamer();
  document.querySelector("meta[name=theme-color]").content = getComputedStyle(root).getPropertyValue("--bg").trim();
  if (S.me) localStorage.setItem("scord_look", JSON.stringify(Object.fromEntries(KEPT.map(k => [k, pref(k)]))));
}
on("prefs me_update ready", applyPrefs);
const recheck = () => { if (get("themeAuto") !== "kapali" && activeTheme() !== shownTheme) applyPrefs(); };
dark.addEventListener("change", recheck); setInterval(recheck, 30_000); document.addEventListener("visibilitychange", recheck);
// Pencere arkadayken (ör. oyun oynarken) hareketli zemin işlemci harcamasın
for (const e of ["focus", "blur"]) addEventListener(e, () => document.body.classList.toggle("asleep", e === "blur"));

// ── Odak modu ── Cihaza özeldir, bu yüzden hesapta değil tarayıcıda durur.
const FOCUS = "scord_focus_mode";
export const focusMode = () => localStorage.getItem(FOCUS) === "1";
export function setFocusMode(v) { localStorage.setItem(FOCUS, v ? "1" : "0"); paintFocus(); emit("focus-mode"); }
function paintFocus() { if (focusMode() && S.me) document.body.dataset.focus = pref("focusSide") ? "tam" : "uye"; else delete document.body.dataset.focus; }

// ── Yayıncı modu ── .secret işaretli kimlik ve davet bilgilerini bulanıklaştırır.
export const streaming = () => { const v = get("streamer"); return v === "acik" || v === "yayin" && V.screen; };
function paintStreamer() { document.documentElement.toggleAttribute("data-streamer", !!S.me && !!streaming()); }
on("voice:me", paintStreamer);
