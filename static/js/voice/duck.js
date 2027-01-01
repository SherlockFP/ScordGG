// Biri konuşurken müziği ve birlikte izlenen videoyu kısar. İkisi aynı katı kullanır; geçiş yumuşaktır, cümle aralarında yükselip alçalmaz.
import { S, emit, on, pref, setPref } from "../store.js";
import { h, range, toggle } from "../ui.js";
import { V } from "./engine.js";

let now = 1, timer = 0, held = 0;
/** 0-1: çalanın sesi bununla çarpılır. Değişince "voice:duck" yayınlanır. */
export const ducked = () => now;
const talking = () => pref("musicDuck") && !V.deaf && [...V.speaking].some(id => id !== S.me.id && !pref("localMuted")[id]);
function step() {
  if (talking()) held = Date.now() + 800;
  const goal = pref("musicDuck") && Date.now() < held ? 1 - pref("duckAmount") / 100 : 1, by = goal < now ? .14 : .05; // hızlı kısılır, yavaş açılır
  const next = Math.abs(goal - now) <= by ? goal : now + Math.sign(goal - now) * by;
  if (next !== now) { now = next; emit("voice:duck", now); }
  if (now === goal && goal === 1) { clearInterval(timer); timer = 0; }
}
const wake = () => { if (!timer && (now !== 1 || talking())) { timer = setInterval(step, 50); step(); } };
on("voice:level voice:me", wake);
on("prefs", key => ["musicDuck", "duckAmount"].includes(key) && wake());
/** Müzik ayarlarında, birlikte izlemede ve ayarlarda aynı seçim. */
export function duckOptions() {
  const amount = range("Ne kadar kısılsın?", pref("duckAmount"), { min: 10, max: 100, step: 10, oninput: v => setPref("duckAmount", v) });
  amount.hidden = !pref("musicDuck");
  return h("div.duck-opts", null, toggle("Biri konuşurken müziği ve videoyu kıs", pref("musicDuck"), v => { setPref("musicDuck", v); amount.hidden = !v; }, "Yalnızca sende. Müzik botu, ortam sesleri ve birlikte izleme için geçerlidir."), amount);
}
