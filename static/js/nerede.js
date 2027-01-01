// Arkadaşların nerede: hangi sunucunun açık olduğunu izin varsa bildirir. Yazı kanalı hiç gönderilmez; özel sohbet yalnızca "Şu an bakıyor" açıksa.
import { S, channel, on, pref } from "./store.js";
import { acik } from "./kanca.js";
import { send } from "./socket.js";
import { batch } from "./keyed.js";

let last = "";
const tell = batch(() => {
  if (!S.online) return;
  const c = channel(S.route.channelId), sid = S.route.serverId || c?.server_id || null;
  const d = { server_id: pref("whereabouts") === "nobody" ? null : sid, dm: acik("bakiyor") && c?.kind === "dm" && document.hasFocus() && !document.hidden ? c.id : null }, sig = JSON.stringify(d);
  if (sig !== last) { last = sig; send("where", d); }
}, 400);
on("route", tell); on("prefs", k => (k === "whereabouts" || k === "eklenti") && tell());
on("ready", () => { last = ""; tell(); });
for (const e of ["focus", "blur"]) addEventListener(e, () => S.me && acik("bakiyor") && tell());
