// "Ne dedi?": başkalarının sesinin son 15 saniyesi bellekte döner, istenince yalnızca bende yeniden çalar.
// Canlı ses kendi yolundan gitmeyi sürdürür; buradaki dal yalnızca kopyasını dinler, gecikme eklemez.
import { S, on, pref, setPref } from "../store.js";
import { animate } from "../motion.js";
import { duration, h, icon, iconButton, oops, segmented, toast } from "../ui.js";
import { hotkey, keysOf, onHotkey } from "../hotkeys.js";
import { ac } from "./ctx.js";
import { V, heardVoices, hushVoices, mayReplay } from "./engine.js";
import { squeeze } from "./tune.js";

let node = null, loading = null, turn = 0;
const taps = new Map(); // kişi → {stream, source, gain}
function unplug(id) { const t = taps.get(id); t?.source.disconnect(); t?.gain.disconnect(); taps.delete(id); }
function wire() {
  if (!node) return;
  const list = heardVoices(), here = new Set(list.map(v => v.id));
  for (const id of taps.keys()) if (!here.has(id)) unplug(id);
  for (const { id, stream, gain } of list) {
    let t = taps.get(id);
    if (t?.stream !== stream) { unplug(id); t = { stream, source: ac().createMediaStreamSource(stream), gain: new GainNode(ac(), { gain }) }; t.source.connect(t.gain).connect(node); taps.set(id, t); }
    t.gain.gain.value = Math.min(4, gain); // bende susturulan kişi tampona da girmez
  }
}
async function sync() {
  const want = V.replay && !!V.channelId, mine = ++turn;
  if (!want) { if (node) { [...taps.keys()].forEach(unplug); node.port.postMessage("stop"); node.disconnect(); node = null; close(); } return; }
  if (node) return wire();
  try {
    await (loading ||= ac().audioWorklet.addModule(new URL("./ring-worklet.js", import.meta.url)).catch(e => { loading = null; throw e; }));
    if (mine !== turn || node) return;
    node = new AudioWorkletNode(ac(), "scord-ring", { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1, channelCountMode: "explicit" });
    node.connect(ac().destination); wire(); // sessiz çıkış: bağlı olmayan düğümü bazı tarayıcılar çalıştırmaz
  } catch (e) { oops(new Error("\"Ne dedi?\" bu tarayıcıda açılamadı.", { cause: e })); setPref("replay", false); }
}
on("voice:replay", why => { sync(); if (why === "yasak") toast("Bu sunucunun yöneticisi \"Ne dedi?\" özelliğini kapattı. Belleğindeki ses silindi."); });
on("voice:me", () => { if (!V.channelId && node) sync(); });
on("voice:heard", wire);

const take = () => new Promise(r => { node.port.onmessage = e => r(e.data); node.port.postMessage("take"); });

// ── Çalan çubuk ──
let bar = null, playing = null;
function close() { playing?.stop(); playing = null; bar?.remove(); bar = null; hushVoices(1); }
async function play(sound) {
  const { playTake } = await import("./take.js");
  if (!bar) return;
  playing?.stop();
  const mine = playing = playTake(sound, { rate: pref("replayRate") }), total = sound.pcm.length / sound.rate, fill = bar.querySelector(".rb-fill"), time = bar.querySelector("time");
  clearTimeout(bar.leave); hushVoices(.3);
  const tick = setInterval(() => { const at = mine.el.currentTime; fill.style.transform = `scaleX(${Math.min(1, at / total)})`; time.textContent = `${duration(at)} / ${duration(total)}`; }, 100);
  await mine.done; clearInterval(tick);
  if (playing !== mine) return;
  playing = null; hushVoices(1); fill.style.transform = "scaleX(1)";
  if (bar) bar.leave = setTimeout(close, 6000);
}
/** Kısayol ve düğme: son konuşulanları çalar; özellik kapalıysa açmayı önerir. */
export async function replayLast() {
  if (!V.channelId) return toast("\"Ne dedi?\" ses kanalındayken çalışır.");
  if (!mayReplay()) return toast("Bu sunucunun yöneticisi \"Ne dedi?\" özelliğini kapatmış.");
  if (!V.replay || !node) return toast("Açarsan son 15 saniye yalnızca senin belleğinde tutulur, odadakiler açık olduğunu görür.", { title: "\"Ne dedi?\" kapalı", ms: 9000, action: { label: "Aç", run: () => setPref("replay", true) } });
  const { pcm, rate } = await take(), cut = squeeze(pcm, rate);
  if (cut.length < rate * .3) return toast("Son 15 saniyede konuşan olmadı.");
  const sound = { pcm: cut, rate }; close();
  bar = h("section.replay-bar", { role: "group", "aria-label": "Ne dedi? tekrarı" }, icon("history", 18), h("div.rb-main", null, h("b", null, "Son konuşulanlar"), h("div.rb-track", { "aria-hidden": "true" }, h("i.rb-fill"))), h("time"),
    segmented([[1, "1x"], [.85, "0,85x"]], pref("replayRate"), v => { setPref("replayRate", +v); if (playing) playing.el.playbackRate = +v; }, "Hız"),
    iconButton("undo-2", "Baştan çal", () => play(sound), { class: "small" }), iconButton("x", "Kapat", close, { class: "small" }));
  (document.fullscreenElement || document.body).append(bar); animate(bar, [{ opacity: 0, transform: "translate(-50%, 12px)" }, { opacity: 1, transform: "translate(-50%, 0)" }], { duration: 180 });
  play(sound).catch(oops);
}
onHotkey("replay", () => replayLast().catch(oops));
export const replayTip = () => `Ne dedi?${hotkey("replay") ? ` (${keysOf(hotkey("replay")).join(" ")})` : ""}`;
/** Odada "Ne dedi?" açık olan başkaları. */
export const listeners = () => (S.voice.get(V.channelId) || []).filter(s => s.replay && s.user.id !== S.me.id).map(s => s.user.id);
