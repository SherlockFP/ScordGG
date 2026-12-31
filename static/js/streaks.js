// Seriler: sunucu ham günleri gönderir, sürüp sürmediği ve bugün bitip bitmediği burada saate göre bulunur.
import { S, emit, relation, user } from "./store.js";
import { h, icon } from "./ui.js";

const DAY = 864e5, TURKEY = 3 * 36e5, EVENING = 18;
const today = () => Math.floor((Date.now() + TURKEY) / DAY);
const evening = () => new Date(Date.now() + TURKEY).getUTCHours() >= EVENING;

/** Arkadaşla süren seri → {count, best, done, mine, theirs, ending} ya da null. done: bugün ikisi de yazdı. */
export function streakOf(id) {
  const s = S.streaks.get(id), t = today();
  if (!s || relation(id) !== "friend" || s.day < t - 1) return null;
  const done = s.day === t;
  return { count: s.count, best: s.best, done, mine: s.my_day === t, theirs: s.their_day === t, ending: !done && s.count > 1 && evening() };
}
/** Serinin bugünkü hali, tek cümle. */
export function streakHint(id, s = streakOf(id)) {
  if (s.done) return "Bugün ikiniz de yazdınız.";
  const who = user(id).name;
  return `${s.ending ? "Bugün bitiyor. " : ""}${s.mine ? `${who} de yazınca uzar.` : s.theirs ? "Sıra sende, bir mesaj yeter." : "Bugün ikiniz de yazınca uzar."}`;
}
/** Alev ve gün sayısı; iki günden kısa seride null. */
export function flame(id, { label = false } = {}) {
  const s = streakOf(id);
  if (!s || s.count < 2) return null;
  const tip = `${s.count} günlük seri. ${streakHint(id, s)}`;
  return h("span.streak", { class: s.ending ? "ending" : s.done ? "done" : "", "data-tip": tip, role: "img", "aria-label": tip }, icon(s.ending ? "hourglass" : "flame", 15), h("b", null, s.count), label && s.ending && h("span", null, "Bugün bitiyor"));
}
/** Satır yenilensin mi diye karşılaştırmak için. */
export const streakSig = id => { const s = streakOf(id); return s && s.count > 1 && `${s.count}${s.done}${s.mine}${s.theirs}${s.ending}`; };

// Gün dönünce seriler biter, akşam olunca uyarı başlar; ikisi de sunucudan haber gelmeden olur
let phase = "";
setInterval(() => { const now = `${today()}${evening()}`; if (phase && phase !== now) emit("streak"); phase = now; }, 20_000);
