// Ses arayüzü: katılma, aramalar, kenar çubuğundaki ses paneli. Motor voice/engine.js, sahne voice/stage.js içindedir.
import { PERM, S, can, channel, channelName, emit, on, pref, serverOf, setPref, user, hushed } from "../store.js";
import { reconnect, send } from "../socket.js";
import { avatar, button, busy, fill, h, icon, iconButton, oops, popover, toast } from "../ui.js";
import { goChannel } from "../router.js";
import { play, playSound } from "../sfx.js";
import * as engine from "../voice/engine.js";
import { mic } from "../voice/mic.js";
import { MIC_TEXT, canMini, lostText, micCheck, soundboard, toggleMini, voiceStage, watchers } from "../voice/stage.js";
import "../voice/hints.js";
import { HOTKEYS, globalKeys, onHotkey } from "../hotkeys.js";
import { above } from "../voice/watch.js";
import { openMusic } from "./music.js";
import { openAmbience } from "../together.js";
import { cameraDialog, quickScreen, screenDialog } from "../voice/share.js";

export const V = engine.V;
export { voiceStage };

let asking = false;
export async function joinVoice(id) {
  const ch = channel(id);
  if (!ch || V.channelId === id) return;
  if (!S.online) return toast("Sunucuya bağlı değilsin. Bağlantı gelince tekrar dene.", { kind: "error" });
  if (!can(ch.server_id, PERM.CONNECT)) return toast("Bu ses kanalına bağlanma yetkin yok.", { kind: "error" });
  if (ch.server_id && !pref("micChecked") && navigator.mediaDevices?.getUserMedia) { // ilk katılıştan önce bir kez; çalan arama bekletilmez
    if (asking) return;
    asking = true;
    try { if (!await micCheck({ join: ch.name })) return; } catch (e) { console.warn(e); } finally { asking = false; }
    setPref("micChecked", true); if (V.channelId === id || !S.online) return;
  }
  stopRinging(); closeIncoming(id);
  try { await engine.join(id); } catch (e) { oops(e); }
}
export function leaveVoice() {
  if (!V.channelId) return;
  engine.leave(); stopRinging(); play("end");
}
onHotkey("mute", () => toggleMute()); onHotkey("deaf", () => toggleDeaf());
const syncKeys = () => globalKeys(!!V.channelId).then(lost => lost.length && toast(`${lost.map(id => `"${HOTKEYS[id][0]}"`).join(" ve ")} tuşunu başka bir program kullanıyor. SCORD öndeyken çalışır, istersen kısayol ayarlarından değiştir.`)).catch(console.warn);
on("voice:me ready", syncKeys); on("prefs", key => ["hotkeys", "globalKeys"].includes(key) && syncKeys());
let mutedBefore = false;
export function toggleMute() {
  const muted = !(V.muted || V.deaf);
  engine.setAudio({ muted, deaf: false }); play(muted ? "mute" : "unmute");
}
export function toggleDeaf() {
  const deaf = !V.deaf;
  if (deaf) mutedBefore = V.muted;
  engine.setAudio({ deaf, muted: deaf || mutedBefore }); play(deaf ? "deafen" : "undeafen");
}
const captureError = (e, what) => {
  if (e.name === "NotAllowedError") { if (what === "Kamera") toast("Kamera izni kapalı. Adres çubuğundaki site izinlerinden açabilirsin.", { kind: "error" }); return; } // ekran seçiminden vazgeçmek hata değildir
  if (e.name === "OverconstrainedError") return toast("Seçtiğin yayın kaynağı açık değil. OBS'te Sanal Kamerayı başlat ya da kaynağı değiştir.", { kind: "error" });
  toast(e.name === "NotFoundError" ? `${what} bulunamadı.` : `${what} başlatılamadı. Başka bir uygulama kullanıyor olabilir.`, { kind: "error" });
};
const mayStream = () => {
  if (!V.channelId) return toast("Önce bir ses kanalına katıl."), false;
  if (!can(channel(V.channelId)?.server_id, PERM.STREAM)) return toast("Bu sunucuda görüntü paylaşma yetkin yok.", { kind: "error" }), false;
  return true;
};
/** Seçim penceresini atlayıp son ayarlarla başlatır → başladı mı */
const beginCamera = () => mayStream() && engine.startCamera().then(() => V.video, e => { captureError(e, "Kamera"); return false; });
export const beginScreen = () => {
  if (!mayStream()) return false;
  if (!navigator.mediaDevices?.getDisplayMedia) return toast("Bu tarayıcı ekran paylaşımını desteklemiyor.", { kind: "error" }), false;
  return engine.startScreen().then(() => V.screen, e => { captureError(e, "Ekran paylaşımı"); return false; });
};
/** ask: ilk açılışta kalite penceresini göster. Görüntülü aramada sorulmaz. */
export async function toggleCamera({ ask = true } = {}) {
  if (V.video) return engine.stopCamera();
  if (!mayStream()) return;
  if (!ask || pref("camQuick")) await beginCamera(); else cameraDialog(beginCamera);
}
export async function toggleScreen() {
  if (V.screen) return engine.stopScreen();
  if (!mayStream()) return;
  if (pref("screenQuick") || !navigator.mediaDevices?.getDisplayMedia) await quickScreen(beginScreen); else screenDialog(beginScreen);
}
export function setUserVolume(userId, percent) { setPref("userVolumes", { ...pref("userVolumes"), [userId]: percent }); }

// ── Özel aramalar ──
let ring = null, rang = 0, incoming = null; // rang: yanıtlanmamış son aramamızın kanalı
const RING_MS = 45000;
/** Yanıt beklenen kanal ya da null. */
export const ringing = () => ring?.id ?? null;
export async function startCall(id, { video = false } = {}) {
  const ch = channel(id);
  if (!ch) return;
  goChannel(id);
  if (V.channelId === id) return video && !V.video ? toggleCamera({ ask: false }) : undefined;
  const calling = !S.voice.get(id)?.length;
  await joinVoice(id);
  if (V.channelId !== id) return;
  if (video && !V.video) toggleCamera({ ask: false });
  if (!calling) return;
  play("ring"); rang = id;
  ring = { id, loop: setInterval(play, 3000, "ring"), timer: setTimeout(() => {
    stopRinging();
    if (ch.kind === "dm") { engine.leave(); play("end"); toast(`${channelName(ch)} yanıtlamadı.`); }
  }, RING_MS) };
  emit("voice:ringing");
}
function stopRinging() {
  if (!ring) return;
  clearInterval(ring.loop); clearTimeout(ring.timer); ring = null; emit("voice:ringing");
}
function closeIncoming(id) {
  if (!incoming || id && incoming.id !== id) return;
  const { el, loop, timer } = incoming;
  incoming = null; clearInterval(loop); clearTimeout(timer);
  el.classList.add("out"); setTimeout(() => el.remove(), 200);
}
on("call", ({ channel_id: id, from, age = 0 }) => {
  const ch = channel(id);
  if (!ch || V.channelId === id) return;
  closeIncoming();
  const quiet = hushed(from.id), group = ch.kind === "group";
  const el = h("div.incoming", { popover: "manual", role: "alertdialog", "aria-label": `${from.name} arıyor` },
    h("div.incoming-face", null, avatar(user(from.id), 72)), h("h3.ellipsis", null, from.name), h("p.muted.ellipsis", null, group ? `${channelName(ch)} grubunu arıyor` : "Seni arıyor"),
    h("div.incoming-acts", null,
      button("Reddet", () => { send("call_decline", { channel_id: id }); closeIncoming(id); }, { kind: "danger", icon: "phone-off" }),
      button("Yanıtla", async () => { closeIncoming(id); goChannel(id); await joinVoice(id); }, { kind: "answer", icon: "phone" })));
  document.body.append(el); el.showPopover();
  if (!quiet) play("call");
  incoming = { id, el, loop: quiet ? null : setInterval(play, 3000, "call"), timer: setTimeout(closeIncoming, RING_MS - age, id) };
});
on("ready", d => d.calls.forEach(c => emit("call", c))); // sayfa yenilense ya da bağlantı kopsa da telefon çalmayı sürdürür
on("call_end", d => closeIncoming(d.channel_id));
on("offline", () => closeIncoming());

// ── Olaylar: sesler, bildirimler ──
let present = null; // kanaldakiler; null = henüz ilk liste gelmedi
let live = null; // yayında olanlar
on("voice_joined", d => { if (d.channel_id === V.channelId && !present) { present = new Set([...d.peers, S.me.id]); play("join"); } });
on("voice", d => {
  if (d.states.some(s => s.user.id !== S.me.id) && d.channel_id === rang) { rang = 0; stopRinging(); }
  if (d.states.some(s => s.user.id === S.me.id)) closeIncoming(d.channel_id); // başka cihazımda yanıtladım
  if (d.channel_id !== V.channelId || !present) return;
  const now = new Set(d.states.map(s => s.user.id));
  if ([...now].some(id => !present.has(id))) play("join"); else if ([...present].some(id => !now.has(id))) play("leave");
  const on = new Set(d.states.filter(s => s.screen).map(s => s.user.id));
  if (live && [...on].some(id => !live.has(id))) play("stream"); else if (live && [...live].some(id => !on.has(id) && now.has(id))) play("streamEnd");
  live = on; present = now;
});
let shownMic = "", talk = 0, warned = false;
on("voice:me", () => { if (!V.channelId) { present = live = null; stopRinging(); } if (!V.muted) warned = false; });
on("voice_kicked", d => {
  const ch = channel(d.channel_id), called = rang === d.channel_id && d.reason === "removed";
  stopRinging();
  if (called) { rang = 0; play("end"); toast(`${ch ? channelName(ch) : "Karşı taraf"} aramayı reddetti.`); }
  else if (d.reason === "elsewhere") toast("Başka bir sekmede ya da cihazda sese katıldın, buradaki bağlantı kapandı.");
  else if (d.reason === "moved") toast(d.by ? `${d.by.name} seni ${ch?.name || "başka bir"} kanalına taşıdı.` : `${ch?.name || "Başka bir"} kanalına taşındın.`, { title: "Kanalın değişti" });
  else { play("end"); toast(ch && !ch.server_id ? "Arama sona erdi." : d.by ? `${d.by.name} seni ${ch?.name || "ses"} kanalından çıkardı.` : "Ses kanalından çıkarıldın."); }
});
on("voice_muted", d => { // yönetici kararı: kendi düğmesiyle açılmaz, nedeni söylenmeli
  play(d.muted ? "mute" : "unmute");
  toast(d.muted ? `${d.by.name} mikrofonunu kapattı. O açana kadar kimse seni duymaz, sen herkesi duyarsın.` : `${d.by.name} mikrofonunu açtı, konuşabilirsin.`, { ms: 8000 });
});
on("voice:mic", state => { if (state !== shownMic && MIC_TEXT[state]) toast(MIC_TEXT[state], { kind: "error", ms: 8000 }); if (state !== "pending") shownMic = state; });
on("voice_stop", d => toast(d.what === "screen" ? `Yayının ${d.by.name} tarafından durduruldu.` : `Kameran ${d.by.name} tarafından kapatıldı.`));
on("sound", d => { if (d.channel_id === V.channelId && !V.deaf) playSound(d.sound, d.url, engine.spotOf(d.user_id)).catch(oops); });
on("voice:lean-lost", () => toast("Fısıldadığın kişi artık yanında değil. Sözün herkese gitmesin diye mikrofonun kapatıldı.", { ms: 9000, action: { label: "Mikrofonu aç", run: () => V.muted && toggleMute() } }));
// Kapalı mikrofona konuşan kişiye bir kez haber ver
on("voice:mic-voice", voice => {
  clearTimeout(talk);
  if (voice && V.channelId && V.muted && !V.deaf && !warned) talk = setTimeout(() => {
    if (!mic.voice || !V.muted || !V.channelId) return;
    warned = true; toast("Mikrofonun kapalı, seni duymuyorlar.", { action: { label: "Aç", run: () => V.muted && toggleMute() } });
  }, 1200);
});

// Bas konuş açıkken tuşa basmadan konuşana bir kez hatırlat
let hintedPtt = false;
on("voice:mic-voice", voice => {
  if (!voice || hintedPtt || !V.channelId || V.muted || V.deaf || V.ptt || pref("voiceMode") !== "ptt") return;
  setTimeout(() => { if (!mic.voice || V.ptt || hintedPtt || !V.channelId || V.muted) return; hintedPtt = true; toast("Bas konuş açık: konuşurken tuşunu ya da sahnedeki Bas konuş düğmesini basılı tut."); }, 1500);
});

// Odadakilerin haberi olsun: biri "Ne dedi?" açtı ya da yayınımdan klip tutuyor
let told = new Set();
on("voice:me", () => { if (!V.channelId) told = new Set(); });
on("voice", d => {
  if (d.channel_id !== V.channelId) return;
  const now = new Set(d.states.filter(s => s.user.id !== S.me.id).flatMap(s => [s.replay && `r${s.user.id}`, s.clip === S.me.id && `k${s.user.id}`].filter(Boolean)));
  for (const k of now) if (!told.has(k)) { const name = user(+k.slice(1)).name; toast(k[0] === "r" ? `${name} "Ne dedi?" kullanıyor: konuşulanların son 15 saniyesi onun belleğinde duruyor, kaydedilmiyor.` : `${name} yayınının son 30 saniyesinden klip alabilir. İstemiyorsan Yayın ayarları'ndan kapat.`, { ms: 7000 }); }
  told = now;
});

// ── Sayfa yenilenince geri dönüş ──
const LAST = "scord_last_voice";
on("voice:me voice_joined", () => { if (V.channelId) localStorage.setItem(LAST, JSON.stringify({ id: V.channelId, me: S.me.id, muted: V.muted, deaf: V.deaf, at: Date.now() })); else if (V.status === "idle") localStorage.removeItem(LAST); });
setInterval(() => { const s = V.channelId && localStorage.getItem(LAST); if (s) localStorage.setItem(LAST, JSON.stringify({ ...JSON.parse(s), at: Date.now() })); }, 30_000); // uzun görüşmede de zamanı taze kalsın
let last = null; try { last = JSON.parse(localStorage.getItem(LAST)); } catch { /* bozuk kayıt */ }
const offLast = on("ready", () => {
  offLast(); const l = last; last = null;
  if (!l || l.me !== S.me.id || Date.now() - l.at > 10 * 60_000) return;
  setTimeout(() => {
    const ch = channel(l.id);
    if (!ch || V.channelId || [...S.voice.values()].flat().some(s => s.user.id === S.me.id)) return; // başka sekmede zaten seste
    if (!ch.server_id && !S.voice.get(l.id)?.length) return; // biten özel aramayı yeniden çaldırma
    toast(`Az önce ${channelName(ch)} ${ch.server_id ? "kanalındaydın" : "ile konuşuyordun"}.`, { ms: 20_000, action: { label: "Tekrar katıl", run: () => { engine.setAudio({ muted: l.muted, deaf: l.deaf }); goChannel(l.id); joinVoice(l.id); } } });
  }, 1200);
});

// ── Bas konuş ──
let pttOff = 0;
const typing = e => e.key.length === 1 && e.target.closest?.("input, textarea, [contenteditable]");
addEventListener("keydown", e => {
  if (!V.channelId || pref("voiceMode") !== "ptt" || e.code !== pref("pttKey") || typing(e)) return;
  e.preventDefault(); clearTimeout(pttOff);
  if (!e.repeat) engine.setPtt(true);
});
addEventListener("keyup", e => { if (V.ptt && e.code === pref("pttKey")) { clearTimeout(pttOff); pttOff = setTimeout(engine.setPtt, 180, false); } }); // son hece kesilmesin
addEventListener("blur", () => V.ptt && engine.setPtt(false));

// ── Kenar çubuğundaki panel ──
const STATUS = { connecting: "Bağlanıyor…", connected: "Ses bağlandı", reconnecting: "Yeniden bağlanıyor…" };
/** iyi | orta | zayif */
const grade = s => s.rtt > 250 || s.loss > .06 ? "zayif" : s.rtt > 110 || s.loss > .02 || s.jitter > 35 ? "orta" : "iyi";
const history = [];
on("voice:stats", s => { if (s.rtt !== null) { history.push(s.rtt); if (history.length > 60) history.shift(); } });
on("voice:me", () => { if (!V.channelId) history.length = 0; });

function pingLine() {
  const top = Math.max(60, ...history) * 1.15, NS = "http://www.w3.org/2000/svg", svg = document.createElementNS(NS, "svg"), line = document.createElementNS(NS, "polyline");
  svg.setAttribute("viewBox", "0 0 300 44"); svg.setAttribute("preserveAspectRatio", "none"); svg.setAttribute("class", "ping-line"); svg.setAttribute("aria-hidden", "true");
  line.setAttribute("points", history.map((v, i) => `${300 - (history.length - 1 - i) * 300 / 59},${(43 - v / top * 42).toFixed(1)}`).join(" "));
  svg.append(line); return svg;
}
/** Sesin hangi yoldan gittiğini açıkça söyler. */
function routeNote(list) {
  const relayed = list.filter(([, p]) => p.relay).map(([id]) => user(+id).name), all = relayed.length === list.length;
  return h("section.route", { class: relayed.length ? "relay" : "" }, icon(relayed.length ? "route" : "arrow-right-left", 20), h("div", null, h("b", null, !relayed.length ? "Doğrudan bağlantı (P2P)" : all ? "Aktarmalı bağlantı (TURN)" : "Kısmen aktarmalı bağlantı"),
    h("p", null, !relayed.length ? "Ses ve görüntü cihazlarınız arasında doğrudan akar, SCORD sunucusundan geçmez. Sunucu yalnızca sizi tanıştırır."
      : `Ağınız doğrudan bağlantıya izin vermediği için ${all ? "ses ve görüntü" : `${relayed.join(", ")} ile aranızdaki ses ve görüntü`} bir aktarma sunucusundan geçiyor. Aktarma sunucusu yalnızca şifreli veri görür, ama gecikme biraz artar.${all ? "" : " Diğer kişilerle bağlantın doğrudan."}`)));
}
function statsPop(anchor) {
  const box = h("div.stats-pop");
  const draw = () => {
    const s = V.stats, list = Object.entries(s.peers || {});
    fill(box, h("header", null, h("h3", null, "Bağlantı ayrıntıları"), s.rtt === null || s.rtt === undefined ? null : h("strong", { class: grade(s) }, `${s.rtt} ms`)),
      history.length > 1 && pingLine(),
      h("ul.ping-list", null, list.map(([id, p]) => h("li", null, icon(p.relay ? "route" : "arrow-right-left", 16), h("span", null, `${user(+id).name}: `, h("b", { class: grade(p) }, `${p.rtt} ms`), `, ${p.relay ? "aktarmalı (TURN)" : "doğrudan (P2P)"}`))),
        !list.length && h("li", null, icon("user-round", 16), "Tek başınasın. Biri gelince aranızdaki gecikme burada yazar."),
        h("li", null, icon("message-circle", 16), S.ping === null ? "Sunucu: bağlı değil" : `Sunucu: ${S.ping} ms (mesajlar için)`)),
      list.length ? h("table", null, h("thead", null, h("tr", null, ["Kişi", "Titreme", "Kayıp", "Tampon", "Gelen"].map(t => h("th", { scope: "col" }, t)))),
        h("tbody", null, list.map(([id, p]) => h("tr", null, h("th", { scope: "row" }, h("span", null, avatar(user(+id), 22), h("b.ellipsis", null, user(+id).name))), h("td", null, `${p.jitter} ms`), h("td", null, `%${(p.loss * 100).toFixed(p.loss && p.loss < .1 ? 1 : 0)}`), h("td", null, `${p.buffer} ms`), h("td", null, `${p.bitrate} kbps`)))))
        : h("p.muted", null, "Ses kişiden kişiye gider, sunucuya olan pingin sesini etkilemez."),
      list.length ? h("p.muted", null, [`Gönderilen ses kişi başı en çok ${Math.max(...list.map(([, p]) => p.target))} kbps`, list.some(([, p]) => p.red) && "kayıp onarımı açık"].filter(Boolean).join(", ") + ".") : null, list.length ? routeNote(list) : null);
  };
  draw();
  const off = on("voice:stats pong", draw);
  above(popover(anchor, box, { side: "top", onclose: off }).el, anchor);
}

/** Kenar çubuğunun altındaki ses paneli. Bir kez kurulur, kendini günceller. */
export function voiceDock() {
  const line = h("b"), ping = h("small"), room = h("button.vd-room.ellipsis", { type: "button", onclick: () => goChannel(V.channelId) });
  const status = h("button.vd-status", { type: "button", "aria-label": "Bağlantı ayrıntıları", onclick: () => statsPop(status) }, icon("signal", 18), h("span.vd-text", null, line, ping));
  const cam = iconButton("video", "", busy(toggleCamera)), screen = iconButton("monitor-up", "", busy(toggleScreen));
  const notes = h("div.vd-notes", { role: "status" }); let noted = "", beat;
  const drawNotes = () => {
    const lost = lostText(), list = [lost && ["wifi-off", lost, ""], ...watchers()].filter(Boolean), sig = list.map(n => n[0] + n[1]).join(); if (sig === noted) return; noted = sig;
    fill(notes, list.map(([ic, text, tip]) => h("p", { title: tip, onclick: () => tip && toast(tip, { title: text, ms: 8000 }) }, icon(ic, 14), h("span", null, text))), lost && !S.online && button("Şimdi dene", reconnect, { kind: "small" }));
  };
  const el = h("section.voice-dock", { hidden: true, "aria-label": "Ses bağlantısı" },
    h("div.vd-top", null, h("div.vd-main", null, status, room), canMini && iconButton("picture-in-picture-2", "Mini pencere", toggleMini), iconButton("phone-off", "Ayrıl", leaveVoice, { class: "vd-leave" })), notes,
    h("div.vd-acts", null, cam, screen, iconButton("music", "Ses efektleri", e => soundboard(e.currentTarget)), iconButton("disc-3", "Müzik botu", () => openMusic()), iconButton("waves", "Ortam sesleri", () => openAmbience())));
  const set = (b, on, ic, label) => { b.classList.toggle("on", on); b.setAttribute("aria-pressed", on); b.setAttribute("aria-label", label); b.dataset.tip = label; b.replaceChildren(icon(ic)); };
  const stats = () => {
    const ms = V.stats.rtt ?? null, on = V.status === "connected", alone = on && (S.voice.get(V.channelId)?.length || 0) < 2 && !ringing();
    status.dataset.grade = on ? grade(V.stats) : "bekliyor"; line.textContent = V.speaking.has(S.me.id) ? "Konuşuyorsun" : alone ? "Tek başınasın" : ringing() ? "Aranıyor…" : STATUS[V.status] || ""; ping.textContent = on && ms !== null ? `${ms} ms` : "";
  };
  const draw = () => {
    const ch = channel(V.channelId);
    el.hidden = !ch;
    if (!ch) return;
    room.textContent = [channelName(ch), serverOf(ch)?.name].filter(Boolean).join(" / ");
    const allowed = can(ch.server_id, PERM.STREAM);
    cam.hidden = !allowed; screen.hidden = !allowed || !navigator.mediaDevices?.getDisplayMedia;
    set(cam, V.video, V.video ? "video" : "video-off", V.video ? "Kamerayı kapat" : "Kamerayı aç");
    set(screen, V.screen, V.screen ? "monitor-off" : "monitor-up", V.screen ? "Yayını durdur" : "Ekranını paylaş");
    stats(); drawNotes(); clearInterval(beat); beat = V.status === "reconnecting" ? setInterval(drawNotes, 500) : 0;
  };
  on("retry offline voice", () => V.channelId && drawNotes());
  on("voice:me voice:ringing channel_update server_update ready", draw);
  on("voice:level", ({ userId }) => V.channelId && userId === S.me.id && stats());
  on("voice:stats voice", () => V.channelId && stats());
  draw();
  return el;
}
