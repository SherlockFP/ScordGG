// Görünüm tercihlerini sayfaya uygular: tema (saate göre de), ölçek, yazı tipi, arka plan, odak ve yayıncı modu.
import { DEFAULTS, S, channel, emit, on, pref } from "./store.js";
import { h } from "./ui.js";
import { CHARACTERS, PARTS, PRESETS, THEMES, character, isLight, onAccent, preset, unpack, within } from "./theme.js";
import { V } from "./voice/engine.js";
import { phone } from "./touch.js";

/** Giriş ekranında da geçerli olsun diye tarayıcıda da saklananlar. */
const KEPT = ["theme", "accent", "density", "fontSize", "motion", "background", "themes", "themeAuto", "themeDay", "themeNight", "dayFrom", "dayTo", "font", "zoom", "contrast", "chatStyle", "bubble", "emojiSize", "perfMode", "themeFont", "moveLevel", "msgFx"];
/** "Görünümü sıfırla" bunları varsayılana döndürür; kullanıcının kendi temaları durur. */
export const LOOK = [...KEPT.filter(k => k !== "themes"), "wall", "wallMove", "channelWalls", "streamer", "focusSide", "perfMeter", "themeSound", "wordFx"];
const dark = matchMedia("(prefers-color-scheme: dark)");
let stored = {}; try { stored = JSON.parse(localStorage.getItem("scord_look")) || {}; } catch { /* bozuk kayıt varsayılana döner */ }
const get = k => S.me ? pref(k) : stored[k] ?? DEFAULTS[k];

/** Hazır ve kendi temalarım: [kimlik, ad]. */
export const allThemes = () => [...THEMES, ...PRESETS, ...CHARACTERS, ...Object.entries(pref("themes")).map(([id, t]) => [`ozel-${id}`, t.name])];
/** Yedi renkli temanın renkleri; css içinde tanımlı temada ve silinmiş temada null. */
export const colorsOf = id => preset(id) || (id?.startsWith("ozel-") ? unpack(get("themes")[id.slice(5)]?.c) : id?.startsWith("sunucu-") ? unpack(S.servers.get(+id.slice(7))?.theme?.colors) : null);
/** Açık sunucunun önerdiği, benim de kabul ettiğim tema → kimlik ya da null. Üyenin yanıtı `serverThemes` tercihindedir: {sunucu: true|false}. */
export function serverTheme() {
  const s = S.me && S.servers.get(S.route.serverId || channel(S.route.channelId)?.server_id);
  return s?.theme && pref("serverThemes")[s.id] ? s.theme.id === "ozel" ? `sunucu-${s.id}` : s.theme.id : null;
}
/** Şu an geçerli tema: otomatikse sisteme ya da saate göre seçilen. */
export function activeTheme() {
  const shared = serverTheme(); if (shared) return shared;
  const auto = get("themeAuto"), now = new Date();
  if (auto === "kapali") return get("theme");
  const day = auto === "sistem" ? !dark.matches : within(`${now.getHours()}:${String(now.getMinutes()).padStart(2, "0")}`, get("dayFrom"), get("dayTo"));
  return get(day ? "themeDay" : "themeNight");
}
/** Öğenin (sayfanın ya da küçük önizlemenin) renklerini verir. */
export function paintTheme(el, id, colors = colorsOf(id)) {
  el.dataset.theme = colors ? "ozel" : THEMES.some(t => t[0] === id) ? id : "klasik";
  if (colors && colors === character(id)) el.dataset.char = id; else delete el.dataset.char;
  if (colors && isLight(colors)) el.dataset.tone = "acik"; else delete el.dataset.tone;
  for (const [k] of PARTS) colors ? el.style.setProperty(`--t-${k}`, colors[k]) : el.style.removeProperty(`--t-${k}`);
  if (colors) el.style.setProperty("--t-on", onAccent(colors.accent)); else el.style.removeProperty("--t-on");
  return el;
}

/** Ayrı seçilen vurgu rengi bu temada da geçerli mi? Kendi temaların ve karakterli temalar vurgusunu kendisi getirir. */
export const keepsAccent = id => !/^(ozel|sunucu)-/.test(id) && !character(id);
let trial = null, shownTheme = null; // {id} ya da {colors}
/** Düzenleyicideki renkleri kaydetmeden bütün uygulamada gösterir; null geri alır. */
export function tryColors(colors) { trial = colors && { colors }; applyPrefs(); }
/** Temayı seçmeden bütün uygulamada gösterir; null geri alır. quiet: ekranı boyamadan, ardından tema yazılacaksa. */
export function tryTheme(id, quiet) { if ((trial?.id || null) === id) return; trial = id && { id }; if (!quiet) applyPrefs(); }

const sheets = {};
/** İlk açılışta inmeyen css dosyasını bir kez ekler → geldi mi */
export const loadSheet = name => sheets[name] ||= new Promise(done => document.head.append(h("link", { rel: "stylesheet", href: new URL(`../css/${name}.css`, import.meta.url).href, onload: () => done(true), onerror: e => { e.target.remove(); delete sheets[name]; done(false); } })));
/** css/themes.css ilk açılışta inmez: karakterli tema seçilince ya da önizlenince gelir. Yazı tipleri ve çizimler de yalnızca o temada iner. */
export const loadCharacters = () => loadSheet("themes");

const wall = h("div.wall", { "aria-hidden": "true" }, h("i")), scene = h("div.scene", null, Array.from({ length: 6 }, () => h("i")));
document.body.prepend(wall);

// Sahne, üye listesi ya da konu paneli açıkken de görünen sütuna oturur
const width = new ResizeObserver(([e]) => { const r = e.target.getBoundingClientRect(); scene.style.left = `${r.left}px`; scene.style.width = `${r.width}px`; });
function seat() { width.disconnect(); if (!scene.isConnected) return; const at = document.querySelector(".sokak-view") || document.querySelector(".chat:not(.voice) .chat-col, .chat.voice .chat-stage") || document.querySelector(".main"); scene.toggleAttribute("data-bar", !!document.querySelector(".main .topbar")); if (at) width.observe(at); }
on("route ready street", () => requestAnimationFrame(seat));

let ready = null;
/** Hazır zemin (static/hazir): çizimi, hareketi ve temaya göre perdesi views/hazir.js içindedir, yalnızca seçilince iner. → hazır mı? */
export function dress(host, what) {
  const yes = !!what?.url?.startsWith("/static/hazir/");
  if (yes || ready) (ready ||= import("./views/hazir.js")).then(m => { m.dress(host, yes ? what : null); if (host === wall) m.refresh(); }).catch(() => { ready = null; });
  return yes;
}

export function applyPrefs() {
  const root = document.documentElement, body = document.body, set = (k, v) => v ? root.style.setProperty(k, v) : root.style.removeProperty(k);
  shownTheme = activeTheme();
  const shown = trial?.id || shownTheme, char = !trial?.colors && !!character(shown);
  if (char) loadCharacters();
  paintTheme(root, shown, trial?.colors);
  Object.assign(root.dataset, { motion: get("motion"), move: get("moveLevel"), msgfx: get("msgFx") ? "" : "yok", density: get("density"), font: char && get("themeFont") && get("font") === "onest" ? "tema" : get("font"), chat: get("chatStyle"), bubble: get("bubble") });
  root.toggleAttribute("data-contrast", !!get("contrast"));
  set("--msg-size", `${get("fontSize")}px`);
  set("--emoji-k", { kucuk: ".82", buyuk: "1.45", dev: "2" }[get("emojiSize")]);
  const zoom = +get("zoom") || 100; root.toggleAttribute("data-zoom", zoom !== 100); set("--zoom", zoom !== 100 && String(zoom / 100));
  const accent = !trial?.colors && (trial ? keepsAccent(trial.id) : !serverTheme() || keepsAccent(shownTheme)) && get("accent");
  set("--accent", accent); set("--on-accent", accent && onAccent(accent)); set("--accent-grad", accent && "none");
  // Arka plan
  const w = S.me && pref("wall");
  body.dataset.bg = get("background");
  if (w?.url) body.dataset.wall = w.all ? "hepsi" : "sohbet"; else delete body.dataset.wall;
  wall.firstChild.style.backgroundImage = !dress(wall, w) && w?.url ? `url("${w.url}")` : "";
  set("--wall-dim", w?.url && `${w.dim}%`); set("--wall-blur", w?.url && `${w.blur}px`);
  body.classList.toggle("no-channel-walls", !get("channelWalls"));
  // Karakterli temanın sahnesi: kullanıcının kendi zemini ya da görseli varsa o öne geçer
  body.toggleAttribute("data-scene", char && !w?.url && get("background") === "yok");
  if (char !== scene.isConnected) { char ? wall.append(scene) : scene.remove(); seat(); }
  if (char && get("themeSound")) root.dataset.sound = shown; else delete root.dataset.sound;
  paintFocus(); paintStreamer();
  document.querySelector("meta[name=theme-color]").content = getComputedStyle(root).getPropertyValue(phone() ? "--bg-main" : "--bg").trim();
  if (S.me) localStorage.setItem("scord_look", JSON.stringify(Object.fromEntries(KEPT.map(k => [k, pref(k)]))));
}
on("prefs me_update ready", applyPrefs);
const recheck = () => { if (activeTheme() !== shownTheme) applyPrefs(); };
dark.addEventListener("change", recheck); setInterval(recheck, 30_000); document.addEventListener("visibilitychange", recheck); on("route server_update server_refresh", recheck);

// ── Arayüz ── klasik | sokak. Cihaza özeldir; değişikliği main.js uygular.
const LAYOUT = "scord_arayuz";
export const arayuz = () => localStorage.getItem(LAYOUT) === "sokak" ? "sokak" : "klasik";
export function setArayuz(v) { localStorage.setItem(LAYOUT, v); emit("arayuz"); }

// ── Odak modu ── Cihaza özeldir, bu yüzden hesapta değil tarayıcıda durur.
const FOCUS = "scord_focus_mode";
export const focusMode = () => localStorage.getItem(FOCUS) === "1";
export function setFocusMode(v) { localStorage.setItem(FOCUS, v ? "1" : "0"); paintFocus(); emit("focus-mode"); }
function paintFocus() { if (focusMode() && S.me) document.body.dataset.focus = pref("focusSide") ? "tam" : "uye"; else delete document.body.dataset.focus; }

// ── Yayıncı modu ── .secret işaretli kimlik ve davet bilgilerini bulanıklaştırır.
export const streaming = () => { const v = get("streamer"); return v === "acik" || v === "yayin" && V.screen; };
function paintStreamer() { document.documentElement.toggleAttribute("data-streamer", !!S.me && !!streaming()); }
on("voice:me", paintStreamer);
