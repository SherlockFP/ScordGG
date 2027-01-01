// Uzun süre yokken dönünce kaçırılanların özetini önerir. Saat bu cihazda tutulur; başka cihazda okunanlar zaten özetten düşer.
import * as api from "./api.js";
import { S, focusHour, on, pref } from "./store.js";
import { toast } from "./ui.js";
import { openCatchup } from "./lazy.js";

const KEY = "scord_here_at", HOUR = 3600_000;
let asked = 0;
const stamp = () => localStorage.setItem(KEY, Date.now());
const here = () => !document.hidden && document.hasFocus();
export const countText = d => [d.unread && `${d.unread} yeni mesaj`, d.mentions && `${d.mentions} bahsetme`, d.questions && `${d.questions} soru`, d.events.length && `${d.events.length} etkinlik`].filter(Boolean).join(", ");

async function offer(since, title) {
  const d = await api.get("/me/catchup", { since }).catch(() => null);
  if (!d || !d.groups.length && !d.events.some(e => e.fresh)) return;
  toast(countText(d), { title, ms: 15_000, action: { label: "Özeti aç", run: () => openCatchup(since) } });
}
function check() {
  if (!S.me || !S.online || !here()) return;
  const last = +localStorage.getItem(KEY), gone = Date.now() - last, limit = pref("catchupAfter") * HOUR; stamp();
  if (!last || !limit || gone < limit || Date.now() - asked < 60_000) return;
  asked = Date.now();
  offer(last, `${gone < 48 * HOUR ? `${Math.floor(gone / HOUR)} saattir` : `${Math.floor(gone / 24 / HOUR)} gündür`} yoktun`);
}
on("ready", () => setTimeout(check, 1200)); // önce açılan sayfa çizilsin
addEventListener("focus", check); document.addEventListener("visibilitychange", check);
setInterval(() => { if (S.me && here()) check(); }, 60_000);

// Odak saati bitince: ne kaçtığı sorulmadan aranmasın
let focus = null, began = 0;
on("ready me_update", () => {
  const now = focusHour();
  if (now && !focus) began = Date.now();
  else if (focus && !now && focus.until - Date.now() < 10_000) { toast("Bildirimlerin yeniden açık.", { title: "Odak saatin bitti", kind: "ok" }); offer(began, "Odaklanırken gelenler"); }
  focus = now;
});
