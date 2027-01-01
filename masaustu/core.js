// Electron'a bağlı olmayan saf parçalar: adres, izin ve tuş kararları. Denemesi: node test.cjs
const CANLI = "https://scordgg.onrender.com";

/** Ayarlanan adres → köken. https şarttır; yalnızca bu bilgisayardaki deneme sunucusu http olabilir. */
function siteOf(text) {
  try {
    const u = new URL(text);
    if (u.protocol === "https:" || u.protocol === "http:" && ["127.0.0.1", "localhost"].includes(u.hostname)) return u.origin;
  } catch { /* bozuk adres: canlı site */ }
  return CANLI;
}
const originOf = url => { try { return new URL(url).origin; } catch { return ""; } };
/** Dışarıda açılabilecek bağlantı → adres ya da null. file:, ms-settings: gibi şemalar bilgisayarda program çalıştırabilir. */
function outside(url) { try { const u = new URL(url); return ["http:", "https:"].includes(u.protocol) ? u.href : null; } catch { return null; } }

const ALLOWED = new Set(["media", "notifications", "clipboard-read", "clipboard-sanitized-write", "fullscreen", "speaker-selection", "display-capture", "fileSystem"]);
const allowed = (permission, origin, site) => origin === site ? ALLOWED.has(permission) : permission === "fullscreen" && origin === "https://www.youtube.com";

const isSource = id => typeof id === "string" && /^(screen|window):\d{1,20}:\d{1,10}$/.test(id);

const KEYS = { ArrowUp: "Up", ArrowDown: "Down", ArrowLeft: "Left", ArrowRight: "Right", Backquote: "`", Minus: "-", Equal: "=", BracketLeft: "[", BracketRight: "]", Backslash: "\\", Semicolon: ";", Quote: "'", Comma: ",", Period: ".", Slash: "/",
  NumpadAdd: "numadd", NumpadSubtract: "numsub", NumpadMultiply: "nummult", NumpadDivide: "numdiv", NumpadDecimal: "numdec", ScrollLock: "Scrolllock", ...Object.fromEntries(["Space", "Insert", "Delete", "Home", "End", "PageUp", "PageDown"].map(k => [k, k])) };
/** hotkeys.js biçimi ("Ctrl+Shift+M") → Electron kısayolu ya da null. Tek harf bütün bilgisayarda yakalanmaz. */
function accelerator(combo) {
  if (typeof combo !== "string") return null;
  const parts = combo.split("+"), last = parts.pop(), key = /^([A-Z0-9]|F([1-9]|1\d|2[0-4]))$/.test(last) ? last : /^Numpad\d$/.test(last) ? `num${last.at(-1)}` : KEYS[last];
  if (!key || new Set(parts).size !== parts.length || parts.some(p => !["Ctrl", "Alt", "Shift"].includes(p))) return null;
  if (!parts.some(p => p !== "Shift") && !/^F\d/.test(last)) return null;
  return [...parts.map(p => p === "Ctrl" ? "Control" : p), key].join("+");
}

/** Kayıtlı pencere konumu hâlâ bir ekranda mı? Ekran çıkarıldıysa pencere ortada açılır. */
const onScreen = (b, areas) => !!b && ["x", "y", "width", "height"].every(k => Number.isInteger(b[k])) && areas.some(a => b.x + b.width > a.x + 80 && b.x < a.x + a.width - 80 && b.y >= a.y - 10 && b.y < a.y + a.height - 40);

/** Site yanıt verene kadar gösterilen sayfa. Betik içermez; bağlantı da düğme gibi siteye gider. */
const waiting = site => "data:text/html;charset=utf-8," + encodeURIComponent(`<!doctype html><html lang="tr"><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>SCORD</title>
<style>body{margin:0;min-height:100vh;display:grid;place-content:center;justify-items:center;gap:14px;background:#060815;color:#e8e9f5;font:16px/1.55 "Segoe UI",system-ui,sans-serif;text-align:center;padding:24px;box-sizing:border-box}
h1{font-size:24px;margin:10px 0 0}p{margin:0;max-width:44ch;color:#a9abbd;text-wrap:pretty}a{margin-top:10px;padding:11px 22px;border-radius:12px;background:#6d4aed;color:#fff;font-weight:600;text-decoration:none}a:hover{background:#7c5cf5}a:focus-visible{outline:3px solid #b9a8ff;outline-offset:3px}
i{width:44px;height:44px;border-radius:50%;border:4px solid #2c2e38;border-top-color:#8b6cff;animation:d 1s linear infinite}@keyframes d{to{transform:rotate(1turn)}}@media(prefers-reduced-motion:reduce){i{animation-duration:6s}}</style>
<i></i><h1>SCORD uyanıyor</h1><p>Site bir süre kullanılmayınca uykuya geçer, uyanması bir dakikayı bulabilir. Hazır olunca kendiliğinden açılır. Uzun sürerse internet bağlantını kontrol et.</p><a href="${site}/">Şimdi dene</a>`);

/** Discord'un giriş ve onay sayfaları: yalnızca bunlar uygulamanın içinde açılır. */
function discordLogin(url) {
  try { const u = new URL(url); return u.origin === "https://discord.com" && /^\/(oauth2\/|login|register|authorize)/.test(u.pathname); } catch { return false; }
}
module.exports = { discordLogin, CANLI, siteOf, originOf, outside, allowed, isSource, accelerator, onScreen, waiting };
