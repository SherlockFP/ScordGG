// Eski sürümün bu tarayıcıda kalan ayarlarını bir kez yeni tercihlere taşır. Yeni tercihe dokunulmuşsa eskisi yok sayılır; eski anahtarlar silinmez.
import { S, setPref } from "./store.js";
import { CAM_FPS, SCREEN_FPS, SIZES } from "./voice/tune.js";
import { PARTS, THEMES, mix, pack, preset, repair } from "./theme.js";

const json = v => { try { return JSON.parse(v); } catch { return null; } };
const pick = map => v => map[v];

const OLD_THEMES = { sapphire: "safir", dark: "komur", light: "kar", emerald: "zumrut", ruby: "yakut", gold: "altin", ocean: "okyanus", midnight: "geceyarisi", cyberpunk: "siber", sunset: "gunbatimi", forest: "orman", iphone: "ios", caution: "uyari" };
const OLD_PALETTES = { aurora: "aurora", midnight: "karanlik", ember: "kor", forest: "orman", paper: "arduvaz" };
const isColor = c => /^#[0-9a-f]{6}$/i.test(c);
/** Eski "Özel" temanın sekiz rengi → yeni temanın yedi rengi. */
function oldCustom(v) {
  const o = json(v), c = o?.colors || o; if (!c || ![c.bgPrimary, c.bgSurface, c.textPrimary, c.accent].every(isColor)) return;
  const colors = repair({ bg: mix(c.bgPrimary, "#000000", .25), side: mix(c.bgPrimary, c.bgSurface, .35), main: c.bgPrimary, raise: c.bgSurface, text: c.textPrimary, soft: isColor(c.textMuted) ? c.textMuted : mix(c.textPrimary, c.bgPrimary, .35), accent: c.accent });
  return { eski: { name: "Eski temam", c: pack(colors) } };
}
const oldSize = v => v in SIZES ? v : undefined, flag = v => typeof v === "boolean" ? v : undefined;
const near = (list, n) => n > 0 ? list.reduce((a, b) => Math.abs(b - n) < Math.abs(a - n) ? b : a) : undefined;
/** Eskiden tuşun yazdığı karakter saklanırdı, şimdi klavyedeki yeri. */
const oldKey = k => /^[a-z]$/i.test(k) ? `Key${k.toUpperCase()}` : /^\d$/.test(k) ? `Digit${k}` : { " ": "Space", "`": "Backquote", '"': "Backquote", Control: "ControlLeft", Shift: "ShiftLeft", Alt: "AltLeft" }[k] || (/^(F\d+|CapsLock|Tab|Arrow\w+)$/.test(k) ? k : undefined);
const customOn = () => localStorage.getItem("scord_use_custom_theme") === "1" || localStorage.getItem("scord_theme") === "custom";

/**
 * [eski anahtar, yeni tercih, çevirici?]. Anahtardaki nokta JSON içindeki alanı gösterir: "scord_settings.fontSize".
 * Çevirici undefined döndürürse sıradaki satır denenir; söz (Promise) de döndürebilir. Aynı tercih için ilk dolu satır kazanır.
 */
export const TABLE = [
  // Görünüm
  ["scord_custom_theme", "themes", v => customOn() ? oldCustom(v) : undefined],
  ["scord_custom_theme", "theme", v => customOn() && oldCustom(v) ? "ozel-eski" : undefined],
  ["scord_palette", "theme", v => (localStorage.getItem("scord_theme") || "sapphire") === "sapphire" ? OLD_PALETTES[v] : undefined], // temayla birlikte seçildiyse tema baskındı
  ["scord_theme", "theme", pick(OLD_THEMES)],
  ["scord_theme", "themeAuto", v => v === "auto" ? "saat" : undefined],
  ["scord_chat_layout", "chatStyle", pick({ bubbles: "balon", classic: "duz" })],
  ["scord_chat_style", "bubble", pick({ soft: "yumusak", flat: "duz", outline: "cizgili" })],
  ["scord_settings.compactMode", "density", v => v ? "siki" : undefined],
  ["scord_compact_mode", "density", v => v === "1" ? "siki" : undefined],
  ["scord_msg_density", "density", pick({ comfortable: "genis", cozy: "rahat", compact: "siki" })],
  ["scord_settings.messageDensity", "density", pick({ comfortable: "genis", cozy: "rahat", compact: "siki" })],
  ["scord_message_density", "density", pick({ comfortable: "genis", cozy: "rahat", compact: "siki" })],
  ["scord_settings.fontSize", "fontSize", v => v >= 13 && v <= 20 ? +v : undefined],
  ["scord_settings.uiScale", "zoom", v => [90, 100, 110].includes(+v) ? +v : undefined],
  ["scord_settings.highContrast", "contrast", v => v || undefined],
  ["scord_high_contrast", "contrast", v => v === "1" || v === "true" || undefined],
  ["scord_settings.emojiSize", "emojiSize", pick({ small: "kucuk", medium: "orta", large: "buyuk" })],
  ["scord_emoji_size", "emojiSize", pick({ small: "kucuk", medium: "orta", large: "buyuk" })],
  ["scord_settings.streamerMode", "streamer", v => v ? "acik" : undefined],
  ["scord_settings.animations", "motion", v => v === false ? "az" : undefined],
  ["scord_animations", "motion", v => v === "false" ? "az" : undefined],
  ["scord_bg_image", "wall", oldImage],
  // Gizlilik
  ["scord_settings.allowFriendRequests", "friendRequests", v => v === false ? "none" : undefined],
  // Ses ve görüntü
  ["scord_screen_quality", "screenSize", oldSize],
  ["scord_screen_fps", "screenFps", v => near(SCREEN_FPS, +v)],
  ["scord_screen_audio", "screenAudio", v => v === "1"],
  ["scord_camera_quality", "camSize", oldSize],
  ["scord_camera_fps", "camFps", v => near(CAM_FPS, +v)],
  ["scord_voice_settings.volume", "inputVolume", v => v >= 0 && v <= 3 ? Math.round(v * 100) : undefined],
  ["scord_voice_settings.filter", "voiceFilter", pick({ none: "yok", bass: "bas", radio: "radyo" })],
  ["scord_voice_settings.micId", "micId", v => v === "default" ? undefined : v],
  ["scord_voice_settings.cameraId", "cameraId", v => v === "default" ? undefined : v],
  ["scord_voice_settings.noiseSuppression", "noise", flag], ["scord_voice_settings.echoCancellation", "echo", flag], ["scord_voice_settings.autoGainControl", "gain", flag],
  ["scord_voice_settings.inputMode", "voiceMode", pick({ ptt: "ptt" })],
  ["scord_voice_settings.pttKey", "pttKey", oldKey],
  ["scord_notif_settings.dm", "notifyDm", flag],
  ["scord_settings.notificationVolume", "soundVolume", v => v >= 0 && v <= 100 ? Math.round(v) : undefined],
  ["scord_notification_volume", "soundVolume", v => v >= 0 && v <= 100 ? Math.round(v) : undefined],
  ["scord_settings.soundEffects", "sounds", flag],
  ["scord_sound_enabled", "sounds", v => v === "false" ? false : undefined],
  ["scord_username", "voiceKeys", () => true], // M ve V eski sürümde hep açıktı; onu kullananda açık kalsın
];

/** Eski arka plan tarayıcıda data: adresiyle duruyordu; hesaba yüklenir. */
async function oldImage(v) {
  const m = /^data:(image\/(?:png|jpeg|webp|gif|avif));base64,(.+)$/s.exec(v); if (!m) return;
  const { uploadImage } = await import("./views/server-modals.js");
  return { url: await uploadImage(new File([Uint8Array.from(atob(m[2]), c => c.charCodeAt(0))], "arka-plan", { type: m[1] }), 2560), dim: 88, blur: 0, all: false };
}

function read(path) {
  const i = path.indexOf("."), raw = localStorage.getItem(i < 0 ? path : path.slice(0, i));
  return raw === null ? undefined : i < 0 ? raw : json(raw)?.[path.slice(i + 1)];
}
let busy = false;
export async function importOld() {
  if (busy) return; busy = true;
  const me = S.me.id, fresh = new Set(TABLE.map(r => r[1]).filter(k => S.me.settings[k] === undefined));
  for (const [from, to, convert = v => v] of TABLE) {
    const old = fresh.has(to) ? read(from) : undefined; if (old === undefined || old === null) continue;
    try {
      const v = convert(old), value = v instanceof Promise ? await v : v;
      if (S.me?.id !== me) break;
      if (value !== undefined && value !== null) { fresh.delete(to); setPref(to, value); }
    } catch (e) { console.warn(`Eski ayar taşınamadı: ${from}`, e); }
  }
  busy = false;
}
