// Uygulamanın tek AudioContext'i: mikrofon yolu, ses efektleri ve %100 üstü ses yükseltme aynı çıkışı kullanır.
import { on, pref } from "../store.js";

let ctx, idle, busy = false;

export function ac() {
  if (!ctx) {
    // 48 kHz: Opus'un kendi hızı. Firefox farklı hızdaki mikrofonu bağlayamadığı için orada cihaz hızında kalır.
    const rate = navigator.userAgent.includes("Firefox") ? {} : { sampleRate: 48000 };
    ctx = new AudioContext({ latencyHint: "interactive", ...rate });
    route();
  }
  if (ctx.state !== "running") ctx.resume().catch(() => {});
  clearTimeout(idle);
  if (!busy) idle = setTimeout(() => ctx.suspend(), 8000); // boşta ses donanımını uyanık tutma
  return ctx;
}
/** Sesi kafanın çevresinde bir yere koyar (HRTF). at: {x sağ, z arka}, bkz. seats.js hear(). Uzaklık kaybını çağıran uygular. */
export const panner = at => new PannerNode(ac(), { panningModel: "HRTF", distanceModel: "linear", rolloffFactor: 0, positionX: at.x, positionZ: at.z });
/** Sesli görüşme sürerken bağlam uyutulmaz. */
export function keepAwake(on) { busy = on; if (ctx || on) ac(); }

const route = () => ctx?.setSinkId?.(pref("speakerId") || "").catch(() => {});
on("prefs", key => key === "speakerId" && route());
