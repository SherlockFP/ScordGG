// Mikrofon sorunlarını kendiliğinden fark eder: hiç ses gelmiyor, hoparlörden yankı, ötme. Sonuç V.hint içindedir, "voice:hint" ile duyurulur.
import { S, emit, on, pref, setPref } from "../store.js";
import { toast } from "../ui.js";
import { V } from "./engine.js";
import { mic } from "./mic.js";
import { echoing, howling } from "./tune.js";

V.hint = null; // {id, icon, text, label, run}
let rows = [], peak = 0, quietSince = 0, timer = 0, beat = 0; const later = {}; // sorun → yeniden söylenebileceği zaman
const check = () => import("./miccheck.js").then(m => m.micCheck());
function say(hint) {
  if (V.hint?.id === hint?.id) return;
  V.hint = hint; emit("voice:hint");
  if (hint && !document.querySelector('.voice-stage[data-view="live"]')) toast(hint.text, { ms: 12_000, action: { label: hint.label, run: hint.run } });
}
const once = (id, minutes, hint) => { if (Date.now() < (later[id] || 0)) return; later[id] = Date.now() + minutes * 60_000; say({ id, ...hint }); setTimeout(() => V.hint?.id === id && say(null), 45_000); };
on("voice:mic-level", v => { if (v > peak) peak = v; });
function sample() {
  const open = mic.state === "ok" && !V.muted && !V.deaf, me = peak; peak = 0;
  if (!open) { rows = []; quietSince = 0; if (V.hint) say(null); return; }
  rows.push({ me: V.speaking.has(S.me.id) || me > .05 ? me : 0, them: [...V.speaking].some(id => id !== S.me.id) }); if (rows.length > 133) rows.shift();
  if (me > 3e-5) { quietSince = 0; if (V.hint?.id === "sessiz") say(null); } else quietSince ||= Date.now();
  if (++beat % 11) return;
  if (quietSince && Date.now() - quietSince > 10_000) { // açık mikrofon tam sıfır vermez: düğmesi kapalı ya da yanlış aygıt
    const zero = !pref("inputVolume");
    if (V.hint?.id !== "sessiz") say(zero ? { id: "sessiz", icon: "mic-off", text: "Mikrofon düzeyin sıfırda, sesin gitmiyor.", label: "Düzeyi aç", run: () => setPref("inputVolume", 100) }
      : { id: "sessiz", icon: "mic-off", text: "Mikrofonundan ses gelmiyor. Kulaklığın üstündeki sessize alma düğmesine bak ya da başka bir mikrofon seç.", label: "Mikrofonu dene", run: check });
  } else if (pref("quality") !== "muzik" && howling(rows)) once("otme", 3, { icon: "volume-x", text: "Mikrofonun ötüyor olabilir. Hoparlörü kıs, mikrofonu ondan uzaklaştır ya da kulaklık tak.", label: "Mikrofonu kapat", run: () => import("../views/voice.js").then(m => V.muted || m.toggleMute()) });
  else if (echoing(rows)) once("yanki", 10, pref("echo") && pref("quality") !== "muzik"
    ? { icon: "headphones", text: "Hoparlöründen çıkan ses mikrofonuna giriyor, arkadaşların kendini duyuyor olabilir. Kulaklık takmak çözer.", label: "Mikrofonu dene", run: check }
    : { icon: "headphones", text: "Hoparlöründen çıkan ses mikrofonuna giriyor, arkadaşların kendini duyuyor olabilir.", label: "Yankı gidermeyi aç", run: () => { setPref("echo", true); if (pref("quality") === "muzik") setPref("quality", "yuksek"); } });
}
on("voice:me", () => {
  if (V.channelId && !timer) timer = setInterval(sample, 90);
  else if (!V.channelId && timer) { clearInterval(timer); timer = 0; rows = []; quietSince = 0; say(null); }
});
