// Haber veren eklentiler: yazıyor işareti, anahtar sözcük, arama süresi, sesli haber, şu an bakıyor.
import { S, channel, channelName, emit, hushed, levelOf, on, relation } from "../store.js";
import { duration, h, icon } from "../ui.js";
import { goChannel } from "../router.js";
import { plain } from "../format.js";
import { show } from "../notify.js";
import { pinged } from "../views/message.js";
import { V } from "../views/voice.js";
import { ayar } from "../kanca.js";
import { hit } from "./saf.js";

/** Kanal listesinde yazan olduğunu gösterir; satırı shell.js çizer. */
export function yaziyor() {
  S.typers = new Map(); // kanal → Map(kişi → zamanlayıcı)
  const stop = (c, u) => { const t = S.typers?.get(c); if (!t?.has(u)) return; clearTimeout(t.get(u)); t.delete(u); if (!t.size) S.typers.delete(c); emit("typers"); };
  const offs = [on("typing", d => {
    if (d.user.id === S.me.id || d.thread_id || relation(d.user.id) === "blocked") return;
    const t = S.typers.get(d.channel_id) || S.typers.set(d.channel_id, new Map()).get(d.channel_id), fresh = !t.has(d.user.id); clearTimeout(t.get(d.user.id));
    t.set(d.user.id, setTimeout(stop, 6000, d.channel_id, d.user.id)); if (fresh) emit("typers");
  }), on("message", ({ message: m }) => stop(m.channel_id, m.author.id))];
  return () => { offs.forEach(f => f()); S.typers.forEach(t => t.forEach(clearTimeout)); S.typers = null; emit("typers"); };
}

/** Seçtiğin sözcük geçince haber verir. Sunucuya liste gitmez, eşleşme burada aranır. */
export const anahtar = () => on("message", ({ message: m, server_id }) => {
  const c = channel(m.channel_id), words = ayar("words", []);
  if (!c || !server_id || !words.length || m.author.id === S.me.id || m.author.bot || m.kind !== "text" || m.meta?.silent || levelOf(c) !== "mentions" || pinged(m) || hushed(m.author.id, server_id) || relation(m.author.id) === "blocked" || document.hasFocus() && S.route.channelId === c.id) return; // "hepsi" ve bahsetme zaten haber verir
  const word = hit(plain(m.content), words);
  if (word) show({ title: `“${word}” geçti: ${m.author.name}, #${channelName(c)}`, body: plain(m.content).slice(0, 200), who: m.author, tag: `w${c.id}`, sound: "mention", run: () => goChannel(c.id, m.id) });
});

/** Ses panelinde ne zamandır odada olduğun. */
export function aramaSuresi() {
  const el = h("time.vd-time", { "data-tip": "Odada geçen süre", "aria-label": "Odada geçen süre" }); let began = 0, room = 0, tick = 0;
  const draw = () => { el.textContent = duration((Date.now() - began) / 1000); };
  const sync = () => {
    if (!V.channelId) { clearInterval(tick); tick = room = 0; el.remove(); return; }
    if (room !== V.channelId) { room = V.channelId; began = Date.now(); }
    const at = document.querySelector(".voice-dock .vd-main"); if (at && el.parentElement !== at) at.append(el);
    tick ||= setInterval(draw, 1000); draw();
  };
  const off = on("voice:me arayuz:ready", sync); sync();
  return () => { off(); clearInterval(tick); el.remove(); };
}

/** Odaya giren ve çıkanın adını tarayıcının sesiyle söyler. */
export function sesliHaber() {
  if (!window.speechSynthesis) return;
  let here = null, room = 0; const names = new Map();
  const say = text => { if (V.deaf || speechSynthesis.pending) return; const u = new SpeechSynthesisUtterance(text); u.lang = "tr-TR"; u.volume = .8; speechSynthesis.speak(u); };
  const off = on("voice voice:me", d => {
    if (!V.channelId) { here = null; room = 0; return; }
    const list = S.voice.get(V.channelId) || []; if (d?.channel_id && d.channel_id !== V.channelId) return;
    const now = new Set(list.map(s => s.user.id)); list.forEach(s => names.set(s.user.id, s.user.name));
    if (here && room === V.channelId) { const came = [...now].filter(id => !here.has(id) && id !== S.me.id), left = [...here].filter(id => !now.has(id) && id !== S.me.id); if (came.length) say(`${names.get(came[0])} katıldı`); else if (left.length) say(`${names.get(left[0])} ayrıldı`); }
    here = now; room = V.channelId;
  });
  return () => { off(); speechSynthesis.cancel(); };
}

/** Özel sohbette karşı taraf da bu sohbete bakıyorsa. İki tarafın da açması gerekir (scord/nerede.py). */
export function bakiyor() {
  const now = new Map(), el = h("span.looking", { role: "status" }, icon("eye", 14), "şu an bakıyor");
  const draw = () => { const c = channel(S.route.channelId), at = document.querySelector(".chat-head .dm-title"); if (c?.kind === "dm" && at && now.get(c.id)) { if (at.nextSibling !== el) at.after(el); } else el.remove(); };
  const offs = [on("reading", d => { now.set(d.channel_id, d.on); draw(); }), on("ready offline", () => { now.clear(); draw(); }), on("route user_update streak voice:me relation", () => requestAnimationFrame(draw))];
  return () => { offs.forEach(f => f()); el.remove(); };
}
