// Mini pencere: oyunun üstünde duran küçük denetim (Document Picture-in-Picture; Chrome ve Edge). Destek yoksa düğmesi görünmez.
import { S, emit, on, pref, setPref, user } from "../store.js";
import { avatar, fill, h, icon, iconButton, toast } from "../ui.js";
import { pressed } from "../hotkeys.js";
import { M, act, mayControl, mineNow } from "../music.js";
import { leaveVoice, toggleDeaf, toggleMute } from "../views/voice.js";
import { V, setPtt } from "./engine.js";

let win = null, offs = [];
export const miniOpen = () => !!win;
const SIZE = { true: [236, 92], false: [320, 300] };
/** Ana sayfanın temasını, ölçü değişkenlerini ve hareket ayarını pencereye yansıtır. */
function dress() {
  const from = document.documentElement, to = win.document.documentElement;
  for (const { name } of [...to.attributes]) if (!from.hasAttribute(name)) to.removeAttribute(name);
  for (const { name, value } of from.attributes) to.setAttribute(name, value);
}
/** Kullanıcı hareketi ister: düğmeden çağrılır. */
export async function toggleMini() {
  if (win) return win.close();
  const [width, height] = SIZE[pref("miniCompact")];
  try { win = await documentPictureInPicture.requestWindow({ width, height }); } catch { return void toast("Mini pencere açılamadı. Tarayıcı penceresi öndeyken düğmeye yeniden bas.", { kind: "error" }); }
  const doc = win.document; doc.title = "SCORD";
  dress(); doc.body.className = "mini-win";
  doc.head.append(...[...document.querySelectorAll('link[rel="stylesheet"], style')].map(n => doc.importNode(n, true)));
  const sheet = document.querySelector("body > svg"); // simgeler aynı belgede aranır
  if (sheet) doc.body.append(doc.importNode(sheet, true));
  const list = h("div.mn-people", { role: "list", "aria-label": "Odadakiler" }), acts = h("div.mn-acts", { role: "toolbar", "aria-label": "Ses denetimleri" });
  doc.body.append(h("main.mn", null, list, acts));
  const act1 = (ic, label, run, cls = "") => iconButton(ic, label, run, { class: cls, title: label });
  const draw = () => {
    if (!win) return;
    if (!V.channelId) return win.close();
    const compact = pref("miniCompact"), states = S.voice.get(V.channelId) || [], me = states.find(s => s.user.id === S.me.id), off = V.muted || V.deaf || me?.force_muted, focus = doc.activeElement?.dataset?.k;
    doc.body.classList.toggle("compact", compact);
    fill(list, states.map(s => { const u = user(s.user.id); return h("div.mn-p", { role: "listitem", dataset: { id: u.id }, class: V.speaking.has(u.id) ? "speaking" : "", title: u.name, "aria-label": [u.name, s.muted && "mikrofonu kapalı", s.screen && "yayında"].filter(Boolean).join(", ") }, avatar(u, compact ? 34 : 30), h("b.ellipsis", null, u.name), s.screen && icon("monitor-up", 15), (s.muted || s.force_muted) && icon("mic-off", 15), s.deaf && icon("headphone-off", 15)); }));
    const btns = [act1(off ? "mic-off" : "mic", me?.force_muted ? "Bir yönetici mikrofonunu kapattı" : off ? "Mikrofonu aç" : "Mikrofonu kapat", toggleMute, off ? "off" : ""), act1(V.deaf ? "headphone-off" : "headphones", V.deaf ? "Sesi aç" : "Sağırlaştır", toggleDeaf, V.deaf ? "off" : ""),
      M.state && act1("skip-forward", mayControl() || mineNow() ? "Sonraki şarkı" : "Geçmek için oy ver", () => act(mayControl() || mineNow() ? "next" : "vote", { key: M.state.current.key })),
      act1(compact ? "maximize" : "minimize", compact ? "Tam görünüm" : "Sade görünüm", () => { setPref("miniCompact", !compact); win.resizeTo(...SIZE[!compact].map((v, i) => v + [win.outerWidth - win.innerWidth, win.outerHeight - win.innerHeight][i])); }), act1("phone-off", "Ayrıl", leaveVoice, "leave")].filter(Boolean);
    btns.forEach((b, i) => { b.dataset.k = i; delete b.dataset.tip; }); fill(acts, btns); if (focus) acts.children[focus]?.focus();
  };
  offs = [on("voice voice:me voice:music user_update me_update ready", draw), on("prefs perf", () => { if (win) { dress(); draw(); } }),
    on("voice:level", ({ userId, speaking }) => list.querySelector(`[data-id="${userId}"]`)?.classList.toggle("speaking", speaking))];
  const ptt = e => pref("voiceMode") === "ptt" && e.code === pref("pttKey") && V.channelId && (e.preventDefault(), setPtt(e.type === "keydown"));
  win.addEventListener("keydown", e => { ptt(e) || pressed(e); }); win.addEventListener("keyup", ptt); win.addEventListener("blur", () => V.ptt && setPtt(false));
  win.addEventListener("pagehide", () => { offs.forEach(f => f()); win = null; emit("voice:mini"); });
  draw(); emit("voice:mini");
}
