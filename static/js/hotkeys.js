// Ayarlanabilir ses kısayolları. Kayıt biçimi "Ctrl+Shift+M"; harf ve rakam klavye düzeninden, diğer tuşlar yerinden okunur.
import { on, pref, setPref } from "./store.js";

const mac = /Mac|iPhone|iPad/.test(navigator.platform), SHOWN = { Ctrl: mac ? "⌘" : "Ctrl", Alt: mac ? "⌥" : "Alt", Backquote: "Esc altı", Space: "Boşluk", ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→" };
/** eylem → [ad, varsayılan] */
export const HOTKEYS = { mute: ["Mikrofonu aç ya da kapat", "Ctrl+Shift+M"], deaf: ["Sağırlaştır ya da sesi aç", "Ctrl+Shift+D"], replay: ["Ne dedi? Son sesleri tekrar dinle", "Alt+R"], clip: ["Klip al (yayının son 30 saniyesi)", "Alt+C"] };
/** "" kapatılmış demektir. */
export const hotkey = id => pref("hotkeys")[id] ?? HOTKEYS[id][1];
export const keysOf = combo => combo.split("+").map(k => SHOWN[k] || k.replace(/^Numpad/, "Sayısal "));
/** Tuş olayı → "Alt+R"; yalnızca Ctrl, Alt, Shift basılıysa ya da AltGr ile yazı yazılıyorsa null. */
export function comboOf(e) {
  if (/^(Control|Alt|Shift|Meta|OS)/.test(e.code) || e.getModifierState?.("AltGraph") || !e.code) return null;
  const key = e.key?.toLowerCase();
  return [(e.ctrlKey || e.metaKey) && "Ctrl", e.altKey && "Alt", e.shiftKey && "Shift", /^[a-z0-9]$/.test(key) ? key.toUpperCase() : e.code.replace(/^(Key|Digit)/, "")].filter(Boolean).join("+");
}
const TAKEN = { "Ctrl+K": "Ara ve geç", "Ctrl+F": "Kanalda ara", "Ctrl+B": "Kalın yazı", "Ctrl+I": "İtalik yazı", "Ctrl+U": "Altı çizili yazı", "Ctrl+Comma": "Ayarlar", "Ctrl+Slash": "Kısayol listesi", "Ctrl+Shift+F": "Odak modu", "Alt+V": "Sese katıl ya da ayrıl", "Alt+U": "İlk okunmamış mesaj", "Alt+B": "En eski okunmamış bahsetme", "Alt+K": "Kaldığın yer", "Alt+G": "Sokağa çık", "Ctrl+Shift+X": "Üstü çizili yazı", "Ctrl+E": "Kod yazısı", "Ctrl+Shift+K": "Yazıya bağlantı ekle",
  "Alt+ArrowUp": "Önceki kanal", "Alt+ArrowDown": "Sonraki kanal", "Alt+Shift+ArrowUp": "Önceki okunmamış", "Alt+Shift+ArrowDown": "Sonraki okunmamış" };
const BROWSER = new Set(["Ctrl+W", "Ctrl+T", "Ctrl+N", "Ctrl+R", "Ctrl+L", "Ctrl+P", "Ctrl+S", "Ctrl+H", "Ctrl+J", "Ctrl+D", "Ctrl+C", "Ctrl+V", "Ctrl+X", "Ctrl+A", "Ctrl+Z", "Ctrl+Y", "Ctrl+Tab", "Ctrl+Shift+T", "Ctrl+Shift+N", "Ctrl+Shift+W", "Ctrl+Shift+I", "Ctrl+Shift+J", "Ctrl+Shift+C", "Ctrl+Shift+R", "Ctrl+Shift+Tab", "Alt+F4", "Alt+ArrowLeft", "Alt+ArrowRight", "F5", "F11", "F12"]);
const lastKey = combo => combo.split("+").at(-1), ptt = () => pref("pttKey").replace(/^(Key|Digit)/, "");
/** Tuş birleşimi bu eylem için neden kullanılamaz? Uygunsa null. self: eylem kimliği ya da "ptt". */
export function conflict(combo, self) {
  if (TAKEN[combo]) return `Bu tuşlar zaten "${TAKEN[combo]}" için kullanılıyor.`;
  const other = Object.keys(HOTKEYS).find(id => id !== self && (self === "ptt" ? lastKey(hotkey(id)) === combo : hotkey(id) === combo));
  if (other) return `Bu tuş zaten "${HOTKEYS[other][0]}" kısayolunda. Önce onu değiştir.`;
  if (pref("voiceKeys") && (combo === "M" || combo === "V")) return `${combo} tuşu "Tek tuşla mikrofon ve ses" için ayrılmış.`;
  if (self === "ptt") return combo === "Escape" ? "Esc pencereleri kapatır, başka bir tuş seç." : null;
  if (BROWSER.has(combo)) return "Bu tuşları tarayıcı kendisi kullanıyor, SCORD'a ulaşmaz.";
  if (lastKey(combo) === ptt() && pref("voiceMode") === "ptt") return "Bu tuş bas konuş tuşun. Başka bir tuş seç.";
  if (!/^(Ctrl|Alt)\+/.test(combo) && !/^(Shift\+)?(F\d+|Pause|ScrollLock|Insert|Home|End|PageUp|PageDown|Numpad\w+|Media\w+|Audio\w+|Launch\w+)$/.test(combo)) return "Yazı yazarken karışmasın diye Ctrl ya da Alt ile birlikte bir tuş seç. F tuşları tek başına da olur.";
  return null;
}
export const setHotkey = (id, combo) => { const { [id]: _, ...rest } = pref("hotkeys"); setPref("hotkeys", combo === null ? rest : { ...rest, [id]: combo }); };

const runs = {};
export const onHotkey = (id, fn) => { runs[id] = fn; };
/** Masaüstü uygulamasında odadayken mikrofon ve sağırlaştırma tuşları SCORD arkadayken de çalışır. use(açık) → alınamayan eylemler */
window.scordDesktop?.onHotkey(id => runs[id]?.());
let taken = "";
export async function globalKeys(use) {
  const keys = use && pref("globalKeys") ? { mute: hotkey("mute"), deaf: hotkey("deaf") } : {}, now = JSON.stringify(keys);
  if (!window.scordDesktop || now === taken) return [];
  taken = now;
  return window.scordDesktop.hotkeys(keys);
}
/** Basılan tuş bir ses kısayoluysa çalıştırır. Mini pencere de aynı işlevi dinler. */
export function pressed(e) {
  if (e.isComposing || e.repeat) return false;
  const combo = comboOf(e), id = combo && Object.keys(HOTKEYS).find(k => hotkey(k) === combo);
  if (!id || !runs[id]) return false;
  e.preventDefault(); runs[id](); return true;
}
