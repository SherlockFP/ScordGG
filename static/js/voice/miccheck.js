// Mikrofon kontrolü: 3 saniye kaydeder, karşının duyacağı haliyle geri çalar, düzeyi sade dille söyler. Kayıt cihazdan çıkmaz.
import { on, pref, setPref } from "../store.js";
import { button, field, fill, h, icon, modal, select } from "../ui.js";
import { playTake, recordMic, treat } from "./take.js";
import { micAdvice } from "./tune.js";

const ERRORS = { NotAllowedError: "Mikrofon izni kapalı. Adres çubuğundaki simgeden izin verip yeniden dene.", NotFoundError: "Mikrofon bulunamadı. Bir mikrofon ya da kulaklık takıp yeniden dene.", NotReadableError: "Mikrofonu başka bir uygulama kullanıyor olabilir. Onu kapatıp yeniden dene." };
const FIX = {
  "volume-up": ["Düzeyi yükselt", () => setPref("inputVolume", Math.min(300, Math.round(Math.max(50, pref("inputVolume")) * 1.5 / 10) * 10)), () => pref("inputVolume") < 300],
  "volume-down": ["Düzeyi düşür", () => setPref("inputVolume", Math.max(30, Math.round(pref("inputVolume") * .7 / 10) * 10)), () => pref("inputVolume") > 30],
  noise: ["Gürültü engellemeyi aç", () => setPref("noise", true), () => !pref("noise") && pref("quality") !== "muzik"],
};
/** join verilirse katılmadan önceki penceredir. → katılsın mı (pencere kapatılırsa false) */
export function micCheck({ join } = {}) {
  return new Promise(resolve => {
    let ok = false, stop = new AbortController(), playing = null, last = null, unwatch = () => {};
    const bar = h("i.fill"), meter = h("div.meter.on", { "aria-hidden": "true" }, bar), say = h("p.mc-state", { role: "status" }, "Bir şeyler söyle, ardından kendini duyacaksın."), advice = h("ul.mc-advice"), device = h("div");
    const go = button("3 saniye kaydet", () => run(), { kind: "primary", icon: "mic" }), again = button("Yeniden dinle", () => listen(), { icon: "play", hidden: true });
    const level = v => { bar.style.scale = `${Math.max(0, Math.min(1, (20 * Math.log10(v || 1e-6) + 60) / 54))} 1`; };
    const devices = async () => { const list = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === "audioinput" && d.deviceId && !["default", "communications"].includes(d.deviceId)); if (list.length > 1 || pref("micId")) fill(device, field("Mikrofon", select([["", "Sistem varsayılanı"], ...list.map((d, i) => [d.deviceId, d.label || `Mikrofon ${i + 1}`])], pref("micId"), v => setPref("micId", v)))); };
    async function listen() { playing?.stop(); const mine = playing = playTake(treat(last)); say.textContent = "Arkadaşların seni böyle duyuyor."; await mine.done; if (playing === mine) say.textContent = "Nasıl? Beğenmediysen ayarı değiştirip yeniden dene."; }
    async function run() {
      playing?.stop(); stop.abort(); stop = new AbortController(); const mine = stop; fill(advice); go.disabled = true; again.hidden = true; meter.classList.add("rec");
      let left = 3; say.textContent = "Konuş, kaydediliyor: 3"; const count = setInterval(() => { if (--left > 0) say.textContent = `Konuş, kaydediliyor: ${left}`; }, 1000);
      try {
        const take = await recordMic(3, { onlevel: level, signal: mine.signal }); if (!take) return;
        last = take; devices();
        const gain = pref("inputVolume") / 100, heard = gain === 1 ? take.pcm : take.pcm.map(v => Math.max(-1, Math.min(1, v * gain)));
        fill(advice, micAdvice(heard, take.rate).map(a => { const fix = FIX[a.fix]; return h("li", { class: a.kind }, icon(a.kind === "ok" ? "circle-check" : "triangle-alert", 18), h("span", null, a.text), fix?.[2]() && button(fix[0], e => { fix[1](); e.currentTarget.disabled = true; say.textContent = "Değişti. Farkı duymak için yeniden kaydet."; }, { kind: "small" })); }));
        again.hidden = false; listen();
      } catch (e) { fill(advice, h("li.error", null, icon("mic-off", 18), h("span", null, ERRORS[e.name] || "Mikrofon açılamadı. Bağlantısını kontrol edip yeniden dene."))); say.textContent = "Kayıt yapılamadı."; }
      finally { clearInterval(count); meter.classList.remove("rec"); level(0); go.disabled = false; go.querySelector("span").textContent = "Yeniden kaydet"; }
    }
    modal({ title: join ? "Önce mikrofonuna bakalım" : "Mikrofon kontrolü", subtitle: join ? `${join} kanalına katılmadan önce bir kez sorulur, sonra Ayarlar'da bulursun.` : "Kayıt yalnızca bu cihazda kalır.", size: "small", body: h("div.mc", null, meter, say, h("div.row", null, go, again), advice, device),
      onclose: () => { stop.abort(); playing?.stop(); unwatch(); resolve(ok); },
      actions: join ? [{ label: "Kanala katıl", kind: "primary", icon: "volume-2", run: () => { ok = true; } }] : [{ label: "Tamam", kind: "primary" }] });
    unwatch = on("prefs", k => k === "micId" && last && run());
    devices().catch(() => {}); go.focus();
  });
}
