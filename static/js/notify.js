// Bildirimlerin dışa dönük yüzü: ses, masaüstü bildirimi, uygulama içi balon, sekme başlığı ve simge sayacı.
import { S, channel, channelName, hushed, isMuted, levelOf, named, on, ownLevel, pref, relation, user } from "./store.js";
import { oops, toast } from "./ui.js";
import { plain } from "./format.js";
import { goChannel } from "./router.js";
import { play } from "./sfx.js";
import { batch } from "./keyed.js";
import { streaming } from "./look.js";
import { describe, openNotification } from "./views/inbox.js";
import { pinged } from "./views/message.js";
import { accept, wave } from "./views/profile.js";

const away = () => document.hidden || !document.hasFocus();
const viewing = id => !away() && S.route.name === "channel" && S.route.channelId === id && !document.querySelector(".voice-stage.expanded, .sokak-view"); // büyütülmüş sahne ya da açık sokak sohbeti örter

/** Pencere arkadaysa masaüstü, öndeyse uygulama içi bildirim. */
export function show({ title, body, who, tag, run, action, sound = "message" }) {
  if (sound && pref("sounds")) play(sound);
  if (away() && pref("desktop") && "Notification" in window && Notification.permission === "granted") {
    try {
      const n = new Notification(streaming() ? "SCORD" : title, { body: streaming() ? "Yeni bir bildirimin var" : body, tag, icon: who?.avatar || "/static/icon-192.png", silent: true });
      n.onclick = () => { window.focus(); window.scordDesktop?.show(); run(); n.close(); };
      return;
    } catch { /* bazı mobil tarayıcılar yapıcıyı desteklemez; balona düşer */ }
  }
  return toast(body, { title, avatar: who, action: action || { whole: true, run }, ms: 6000 });
}

const summary = m => m.content.includes(`${location.origin}/#/gonderi/`) ? "Seninle bir gönderi paylaştı" : m.content.startsWith("<sticker:") ? "Çıkartma gönderdi" : m.meta?.effect === "fisilti" ? "Fısıltı gönderdi" : plain(m.content)
  || { voice: "Sesli mesaj", poll: "Anket başlattı", game: "Oyun başlattı", roll: "Zar attı" }[m.kind] || (m.attachments.length > 1 ? `${m.attachments.length} dosya gönderdi` : m.attachments[0]?.type.startsWith("image/") ? "Fotoğraf gönderdi" : "Dosya gönderdi");

/** Özel sohbetin mesajları bildirilsin mi: sohbete özel "hepsi" genel ayarın önüne geçer. */
const dmLoud = ch => pref("notifyDm") || ownLevel(ch.id) === "all";
on("message", ({ message: m, server_id }) => {
  const ch = channel(m.channel_id), level = ch && levelOf(ch);
  if (!ch || m.meta?.silent || level === "none" || m.author.id === S.me.id || m.author.bot || // bot yalnızca benden bahsederse ya da beni yanıtlarsa duyulur, o da "notification" ile gelir
    m.kind === "system" || hushed(m.author.id, server_id) || viewing(ch.id) || relation(m.author.id) === "blocked") return;
  // Sunuculardaki bahsetmeler "notification" olayıyla gelir; burada özel sohbetler ve "hepsi" seçilmiş kanallar var.
  if (server_id ? level !== "all" || pinged(m) : !dmLoud(ch) || level === "mentions" && !pinged(m)) return;
  show({ title: ch.kind === "dm" ? m.author.name : `${m.author.name}, ${server_id ? "#" : ""}${channelName(ch)}`, body: summary(m), who: m.author, tag: `c${ch.id}`, sound: server_id ? "message" : "dm", run: () => goChannel(ch.id, m.id) });
});

const fromPeer = t => ({ title: user(t.peer).name, who: user(t.peer), tag: `d${t.id}`, run: () => S.dms.has(t.channelId) && goChannel(t.channelId) });
on("direct:offer", t => { if (!hushed(t.peer) && !isMuted(t.channelId) && !viewing(t.channelId)) show({ ...fromPeer(t), body: `Sana doğrudan dosya göndermek istiyor: ${t.name}` }); });
on("direct:done", t => { if (!hushed(t.peer) && !viewing(t.channelId)) show({ ...fromPeer(t), body: t.out ? `${t.name} karşıya ulaştı` : `${t.name} geldi`, sound: "success" }); });

on("notification", n => {
  const mention = n.kind === "mention" || n.kind === "reply", d = n.data, ch = channel(d.channel_id);
  if (n.actor?.bot && !mention) return;
  const own = ["reminder", "schedule_failed", "warning"].includes(n.kind); // kendi istediği haber, sessize alınmış sohbette de gelir
  if (hushed(n.actor?.id, d.server_id) || !own && (ch ? levelOf(ch) === "none" : isMuted(d.channel_id) || isMuted(d.server_id)) || !own && viewing(d.channel_id) && (!d.thread_id || document.querySelector(".thread-panel")) || (!away() && S.route.name === "inbox")) return;
  if (mention ? !pref("notifyMention") && !(ch?.server_id && levelOf(ch) === "all") || (ch && !ch.server_id && dmLoud(ch)) : ["friend_request", "friend_accept", "wave"].includes(n.kind) && !pref("notifyFriends")) return;
  if (d.silent) return; // gönderen /sessiz dedi: yalnızca kutuda durur
  if (n.kind === "server_gone" && !document.hidden) return; // aşağıdaki "server_remove" söyler
  if (["post_like", "post_repost", "follow"].includes(n.kind)) return; // beğeniler, yeniden paylaşımlar ve takipler yalnızca kutuda birikir
  if (n.kind === "game" && ch && !ch.server_id) return; // oyun mesajı zaten haber verdi
  if (n.kind === "level" && !away()) return; // ekrandayken kutlama kartı söyler (fx.js)
  const t = describe(n);
  const action = n.kind === "friend_request" ? { label: "Kabul et", run: () => accept(n.actor.id).catch(oops) } : n.kind === "wave" ? { label: "Sen de salla", run: () => wave(n.actor.id).catch(oops) } : null;
  const close = show({ title: t.actor && named(t.actor) || { reminder: "Hatırlatıcı", schedule_failed: "Mesaj gönderilemedi", report: "Yeni rapor", post_report: "Yeni rapor", report_done: "Raporun incelendi", warning: "Uyarı aldın" }[n.kind] || "SCORD", body: n.kind === "schedule_failed" ? `${d.reason} ${t.quote}` : n.kind === "reminder" ? t.quote || `${t.text[0].toLocaleUpperCase("tr")}${t.text.slice(1)}` : t.quote ? `${t.text}: ${t.quote}` : n.kind === "story_reaction" ? `${t.text} ${/^:/.test(d.reaction) ? "" : d.reaction}` : t.text, who: t.actor, tag: `n${n.id}`, run: () => openNotification(n), action, sound: mention || own ? "mention" : ["level", "badge"].includes(n.kind) ? "success" : { friend_request: "friend", friend_accept: "friendYes" }[n.kind] || "message" });
  if (n.kind === "friend_request" && close) requests.set(n.actor.id, close);
});

// Kendi isteğiyle ayrılmayan kişi sunucunun neden kaybolduğunu bilsin (silen kişiye ayarlar penceresi söyler)
on("server_remove", d => {
  const text = { kicked: "sunucusundan atıldın.", banned: "sunucusundan yasaklandın.", deleted: "sunucusu silindi." }[d.reason];
  if (text && d.name && !d.mine) toast(`${d.name} ${text}`, { ms: 9000 });
});

on("call_busy", d => toast(`${d.user.name} şu an başka bir ses kanalında ya da aramada. Çağrın yine de çalıyor.`, { avatar: user(d.user.id), ms: 7000 }));

// Yanıtlanan isteğin balonu ekranda kalmaz
const requests = new Map();
on("relation", d => { if (d.kind !== "in") { requests.get(d.user.id)?.(); requests.delete(d.user.id); } });

// Çalan telefonun arayüzü ve sesi views/voice.js'tedir; burada yalnızca arka plandaki pencere için haber verilir.
on("call", ({ channel_id, from }) => {
  if (hushed(from.id) || isMuted(channel_id) || !away() || !pref("desktop") || !("Notification" in window) || Notification.permission !== "granted") return;
  try { const n = new Notification(from.name, { body: "Seni arıyor", tag: `call${channel_id}`, icon: from.avatar || "/static/icon-192.png", requireInteraction: true, silent: true }); ringing.set(channel_id, n); n.onclick = () => { window.focus(); window.scordDesktop?.show(); goChannel(channel_id); n.close(); }; } catch { /* yukarıdaki gibi */ }
});
const ringing = new Map();
on("call_end voice_joined", d => { ringing.get(d.channel_id)?.close(); ringing.delete(d.channel_id); });

// ── Sekme başlığı ve simge ──
const link = document.querySelector('link[rel="icon"]'), plainIcon = link.href, logo = new Image();
logo.src = "/static/logo.svg";
let shown = 0;
async function badge(n) {
  document.title = n ? `(${n > 99 ? "99+" : n}) SCORD` : "SCORD";
  navigator.setAppBadge?.(n).catch(() => {}); window.scordDesktop?.badge(n).catch(() => {});
  if (!n) { link.type = "image/svg+xml"; link.href = plainIcon; return; }
  try { await logo.decode(); } catch { return; }
  if (n !== shown) return;
  const c = Object.assign(document.createElement("canvas"), { width: 64, height: 64 }), g = c.getContext("2d");
  g.drawImage(logo, 0, 0, 64, 64);
  g.fillStyle = "#f0403a"; g.beginPath(); g.arc(44, 44, 20, 0, 7); g.fill();
  g.fillStyle = "#fff"; g.font = "700 28px sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(n > 9 ? "9+" : n, 44, 46);
  link.type = "image/png"; link.href = c.toDataURL();
}
const count = batch(() => {
  if (!S.me) return;
  let n = 0;
  for (const c of S.dms.values()) if (!isMuted(c.id) && c.last_message_id > (c.last_read_id || 0)) n += Math.max(1, c.mentions || 0);
  for (const s of S.servers.values()) for (const c of s.channels) n += c.mentions || 0;
  if (n !== shown) badge(shown = n);
}, 80);
on("ready message message_delete read mention prefs dms channel_create channel_delete channel_update server_remove server_refresh", count);
