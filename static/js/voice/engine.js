// WebRTC ses motoru: oda üyeliği, kişi bağlantıları, mikrofon, kamera, ekran ve ölçümler. Arayüz içermez.
import { S, channel, emit, on, pref, serverOf } from "../store.js";
import { send } from "../socket.js";
import { ac, keepAwake } from "./ctx.js";
import { close as closeMic, configure, devicesChanged, mic, open as openMic, prepare } from "./mic.js";
import { Peer } from "./peer.js";
import { Player, rerouteAll, resumeAll } from "./player.js";
import { hear } from "./seats.js";
import { CAPTURE_MAX, SIZES, baseBuffer, codecOrder, downscale, levelGain, packetTime, realFps, stuckAt60, targetBitrate, videoBitrate } from "./tune.js";

/** replay: "Ne dedi?" açık; clip: yayınından klip tamponu tuttuğum kişi; noclip: yayınımdan klip alınamaz.
 * seat: masadaki sandalyem; lean: fısıldadığım kişi, sesim yalnızca ona gider.
 * status: idle | connecting | connected | reconnecting. media: kişi → {cam, screen} akışları; local: kendi görüntülerimiz. */
export const V = { channelId: null, muted: false, deaf: false, video: false, screen: false, replay: false, clip: null, noclip: false, seat: null, lean: null, stats: { peers: {} },
  status: "idle", since: 0, ptt: false, blocked: false, media: new Map(), local: {}, speaking: new Set() };

const peers = new Map(), players = new Map(), local = {}, missing = new Map();
let joined = false, session, ticker, meter, lastPlan = "";
const shots = {}; // görüntü rolü → gönderim ayarı, bkz. tuneVideo
const changed = () => emit("voice:me", V);
export const myState = () => S.voice.get(V.channelId)?.find(s => s.user.id === S.me.id);
const others = () => (S.voice.get(V.channelId) || []).filter(s => s.user.id !== S.me.id);

const host = {
  local, watching: false,
  joined: () => joined,
  plan: () => ({ bitrate: targetBitrate(pref("quality"), channel(V.channelId)?.bitrate, peers.size), peers: peers.size, viewers: [...peers.values()].filter(p => p.watched !== false).length, video: shots, ptime: packetTime(pref("latency")), dtx: pref("quality") !== "muzik" && !local.saud }), // müzikte ve yayın sesinde kısık bölümler kırpılmasın
  hears: id => V.lean === null || V.lean === id,
  watched: () => replan(),
  media: applyMedia,
  state: refreshStatus,
  board: (p, data) => { if (peers.get(p.id) === p) emit("voice:board", { from: p.id, data }); }, // data null: kanal açıldı
  bye: p => { if (peers.get(p.id) === p) dropPeer(p.id); },
};

function addPeer(id, initiate) {
  dropPeer(id);
  const p = new Peer(id, host, initiate);
  peers.set(id, p); replan();
  return p;
}
function dropPeer(id) {
  const p = peers.get(id);
  if (!p) return;
  p.close(); peers.delete(id); missing.delete(id);
  for (const role of ["mic", "saud"]) { players.get(id + role)?.stop(); players.delete(id + role); }
  delete V.stats.peers[id]; emit("voice:heard", id);
  setSpeaking(id, false);
  if (V.media.delete(id)) emit("voice:media", id);
  emit("voice:board", { from: id, gone: true });
  replan(); refreshStatus();
}
/** Tahta verisini bir kişiye ya da (to yoksa) herkese yollar. light: kanal doluysa atlanabilir (imleç). */
export function boardSend(d, to, light = false) {
  const data = JSON.stringify(d);
  for (const p of to ? [peers.get(to)] : peers.values()) if (p?.board.readyState === "open" && !(light && p.board.bufferedAmount > 32768)) p.board.send(data);
}
/** Kişi sayısı, kalite ya da kanal bit hızı değişince gönderim sınırlarını yeniler. */
function replan() {
  const { bitrate, peers: n, viewers, ptime, dtx } = host.plan(), limits = `${bitrate}:${n}:${viewers}`, shape = `${ptime}:${dtx}`;
  if (lastPlan === `${limits}|${shape}`) return;
  const reshape = lastPlan && !lastPlan.endsWith(`|${shape}`);
  lastPlan = `${limits}|${shape}`;
  for (const p of peers.values()) { p.applySenders(); if (reshape && p.started) p.offer(); }
}

function applyMedia(p) {
  for (const role of ["mic", "saud"]) {
    const track = p.media[role], old = players.get(p.id + role);
    if (old?.track === track) continue;
    old?.stop(); players.delete(p.id + role);
    if (track) players.set(p.id + role, new Player(track));
  }
  applyVolume(p.id);
  const was = V.media.get(p.id) || {}, next = {};
  for (const role of ["cam", "screen"]) if (p.media[role]) next[role] = was[role]?.getTracks()[0] === p.media[role] ? was[role] : new MediaStream([p.media[role]]);
  if (was.cam !== next.cam || was.screen !== next.screen) { V.media.set(p.id, next); emit("voice:media", p.id); }
}

/** Sahne görünmüyorken kimse bize kamera ve ekran göndermesin: mesh'te her görüntü ayrı bir yüktür. */
let staged = 0;
export function stageShown(n) { staged += n; tellWatching(); }
function tellWatching() {
  const on = !!document.pictureInPictureElement || V.clip !== null && V.clip !== S.me?.id || staged > 0 && !document.hidden; // klip tamponu, sahne kapalıyken de görüntü ister
  if (host.watching !== on) { host.watching = on; peers.forEach(p => p.tellWatching()); }
}
for (const e of ["visibilitychange", "enterpictureinpicture", "leavepictureinpicture"]) document.addEventListener(e, tellWatching);

/** Kişinin ses düzeyi; "saud" ekran sesidir ve ayrı ayarlanır. */
export const volumeOf = (id, role = "mic") => pref("userVolumes")[role === "saud" ? `${id}:ekran` : id] ?? 100;
export function applyVolume(id) {
  const out = pref("outputVolume") / 100, silent = S.voice.get(V.channelId)?.find(s => s.user.id === id)?.force_muted, voice = players.get(id + "mic");
  if (voice) {
    const spot = spotOf(id), gain = volumeOf(id) / 100 * out * lift(id, voice) * closeness(id) * (spot?.gain ?? 1), muted = V.deaf || !!silent || !!pref("localMuted")[id];
    voice.volume(gain * hushed, muted, pref("leveling"), spot); voice.heard = muted ? 0 : gain; emit("voice:heard", id);
  }
  players.get(id + "saud")?.volume(volumeOf(id, "saud") / 100 * out * hushed, V.deaf);
}
// ── Masa ── yönler seats.js, görünüm table.js içindedir
const stateOf = id => S.voice.get(V.channelId)?.find(s => s.user.id === id);
/** Kişinin sesi nereden gelsin; Kutular görünümünde ve 3B ses kapalıyken null: o zaman ses eskisi gibi doğrudan çalar. */
export function spotOf(id) { const seat = stateOf(id)?.seat; return pref("voiceView") !== "masa" || V.seat === null || seat === undefined ? null : hear(V.seat, seat, pref("spatial")); }
/** Fısıldaşanlar birbirini yakından, fısıldayan ötekileri uzaktan duyar. */
const closeness = id => V.lean === id || stateOf(id)?.lean === S.me.id ? 1.5 : V.lean !== null ? .4 : 1;
export const sit = seat => send("voice_state", { seat });
/** Fısıltı: mikrofon izi ötekilerin bağlantısından gerçekten çekilir, sesleri kısılmaz, hiç gönderilmez. id null: herkese dön. */
export async function leanTo(id) {
  if (id !== null && !peers.has(id)) throw new Error("Bu kişiyle bağlantı henüz kurulmadı.");
  V.lean = id;
  for (const p of peers.values()) p.sync();
  await Promise.all([...peers.values()].map(p => p.swap));
  if (V.lean !== id) return; // bu sırada vazgeçildi
  const leak = id !== null && [...peers.values()].some(p => p.id !== id && p.senders.mic?.track);
  if (leak) { setAudio({ muted: true }); V.lean = null; } // söz verip tutamamaktansa sus
  send("voice_state", { lean: V.lean }); for (const k of peers.keys()) applyVolume(k); changed();
  if (leak) throw new Error("Fısıltı açılamadı, sesin yanlışlıkla herkese gitmesin diye mikrofonun kapatıldı.");
}
/** Fısıldadığım kişi gitti ya da başka odaya taşındım: yarım kalan söz odaya dökülmesin diye mikrofon kapanır. */
function leanLost() { setAudio({ muted: true }); leanTo(null); emit("voice:lean-lost"); }

/** "Ne dedi?" tekrarı çalarken canlı sesler kısılır ki tekrar anlaşılsın. */
let hushed = 1;
export function hushVoices(k) { hushed = k; for (const id of peers.keys()) applyVolume(id); }
/** Kulağıma gelen sesler: [{id, stream, gain}]. Yalnızca okunur, çalma yoluna dokunmaz. */
export const heardVoices = () => [...peers.keys()].map(id => ({ id, player: players.get(id + "mic") })).filter(x => x.player).map(({ id, player }) => ({ id, stream: player.stream, gain: player.heard ?? 1 }));
/** Kişinin yayınındaki sistem sesi izi ya da null. */
export const streamSound = id => id === S.me.id ? local.saud?.track || null : peers.get(id)?.media.saud || null;

// Ses dengeleme: ölçüm, konuşanı göstermek için zaten okunan düzeyden yapılır; sese yalnızca düzey uygulanır
const levels = new Map(); // kişi → {db, heard, power, gain}; kopup dönende sürer
function lift(id, player) {
  const g = pref("leveling") && levels.get(id)?.gain || 1;
  if (g <= 1 || player.gain) return g;
  return g > 1.25 && !V.speaking.has(id) ? g : 1; // WebAudio yoluna geçiş cümle arasında yapılır
}

// ── Oda ──
export async function join(id) {
  if (V.channelId === id && V.status !== "idle") return;
  if (V.channelId) stop();
  Object.assign(V, { channelId: id, status: "connecting", since: Date.now(), blocked: false });
  keepAwake(true); changed();
  try { await prepare(); } catch (e) { if (V.channelId === id) leave(); throw new Error("Ses sistemi başlatılamadı. Tarayıcını güncelleyip yeniden dene.", { cause: e }); }
  if (V.channelId !== id) return;
  local.mic = { track: mic.track, stream: new MediaStream([mic.track]) };
  transmit();
  send("voice_join", { channel_id: id, muted: V.muted, deaf: V.deaf });
  ticker ||= setInterval(tick, 1000); meter ||= setInterval(listen, 90);
  openMic(); // izin penceresi beklenirken dinleyici olarak odaya girilmiş olur
}
export function leave() {
  if (!V.channelId) return;
  send("voice_leave");
  stop();
}
function stop() {
  for (const p of peers.values()) p.bye();
  for (const id of [...peers.keys()]) dropPeer(id);
  stopCapture("cam"); stopCapture("screen"); delete local.mic;
  closeMic(); clearInterval(ticker); clearInterval(meter); ticker = meter = null;
  joined = false; lastPlan = "";
  setSpeaking(S.me.id, false);
  Object.assign(V, { channelId: null, status: "idle", video: false, screen: false, ptt: false, clip: null, seat: null, lean: null, stats: { peers: {} }, local: {}, blocked: false });
  keepAwake(false); changed();
}

function refreshStatus() {
  if (!V.channelId) return;
  const down = [...peers.values()].some(p => p.downSince && !p.gone);
  const status = !joined ? (V.status === "connecting" ? "connecting" : "reconnecting") : down ? (V.status === "connected" ? "reconnecting" : V.status) : "connected";
  if (status !== V.status) { V.status = status; changed(); }
}

on("voice_joined", d => {
  if (d.channel_id !== V.channelId) return;
  joined = true; session = d.session;
  for (const id of d.peers) if (!peers.get(id)?.connected) addPeer(id, true); // WebSocket koptu ama ses sürüyorsa bağlantı korunur
  V.noclip = !pref("clipAllow"); V.replay = mayReplay() && pref("replay");
  if (V.video || V.screen || V.noclip || V.replay || V.clip !== null) send("voice_state", { video: V.video, screen: V.screen, noclip: V.noclip, replay: V.replay });
  if (V.clip === S.me.id || d.peers.includes(V.clip)) send("voice_state", { clip: V.clip });
  if (V.lean !== null) send("voice_state", { lean: V.lean });
  emit("voice:replay"); refreshStatus();
});
on("voice", d => {
  if (d.channel_id !== V.channelId || !joined) return;
  const here = new Set(others().map(s => s.user.id));
  V.seat = myState()?.seat ?? V.seat;
  if (V.lean !== null && !here.has(V.lean)) leanLost();
  for (const p of peers.values()) { if (here.has(p.id)) p.gone = 0; else p.gone ||= Date.now(); }
  here.forEach(applyVolume);
  transmit(); refreshStatus();
});
on("rtc", d => {
  if (d.channel_id !== V.channelId || !joined) return;
  let p = peers.get(d.from);
  const offer = d.data.desc?.type === "offer";
  if (p && offer && p.rsid && p.rsid !== d.data.sid && (!d.data.to || d.data.to === p.sid)) { dropPeer(d.from); p = null; } // karşı taraf sıfırdan bağlanıyor
  // İkimiz de aynı anda başladık: ilk teklifin geri alınması (rollback) Chrome'da bazen hiç ICE adayı üretmiyor, temiz bağlantıyla yanıtla
  if (p && offer && p.started && !p.rsid && p.polite && !d.data.to) { dropPeer(d.from); p = null; }
  if (!p) {
    if (!d.data.desc) return;
    p = addPeer(d.from, !offer || !!d.data.to);
    if (p.started) return; // bizde kalmamış bir bağlantıya yazılmış: yeni teklifimiz gidiyor
  }
  p.receive(d.data);
});
on("ready", () => { if (V.channelId) { joined = false; send("voice_join", { channel_id: V.channelId, muted: V.muted, deaf: V.deaf, session, seat: V.seat }); refreshStatus(); } });
on("offline", () => { joined = false; refreshStatus(); });
on("voice_kicked", d => {
  if (d.reason === "moved" && V.channelId) { if (V.lean !== null) leanLost(); stop(); join(d.channel_id).catch(e => emit("error", e)); }
  else if (d.channel_id === V.channelId) stop();
});
on("error", d => { if (d.for === "voice_join" && !joined) leave(); }); // reddedilen geçişte sunucu bizi eski kanalda tutar: oradan da çık
on("channel_update", replan);

let measuring = false;
async function tick() {
  if (measuring) return;
  measuring = true;
  try { await measurePeers(); } finally { measuring = false; }
}
async function measurePeers() {
  const now = Date.now();
  if (S.online && joined) for (const s of others()) {
    const p = peers.get(s.user.id);
    if (p) { missing.delete(p.id); if (p.pc.connectionState === "closed" || p.downSince && now - Math.max(p.downSince, p.born) > (p.polite ? 14000 : 11000)) addPeer(p.id, true); else if (p.pc.connectionState === "failed") p.restart(); }
    else { const n = (missing.get(s.user.id) || 0) + 1; missing.set(s.user.id, n); if (n >= 4) addPeer(s.user.id, true); }
  }
  for (const p of peers.values()) if (p.gone && now - p.gone > 8000) dropPeer(p.id); // sunucudan düştü, dönmesi için tanınan süre doldu
  await Promise.all([...peers.values()].map(p => p.measure().catch(() => {})));
  if (!V.channelId) return;
  const list = [...peers.values()].filter(p => p.stats), live = list.filter(p => p.connected), avg = k => live.length ? live.reduce((n, p) => n + p.stats[k], 0) / live.length : 0;
  V.stats = { capture: captured(now), peers: Object.fromEntries(list.map(p => [p.id, p.stats])), rtt: live.length ? Math.round(avg("rtt")) : null, jitter: Math.round(avg("jitter")), loss: avg("loss"),
    bitrate: live.reduce((n, p) => n + p.stats.bitrate, 0), sent: live.reduce((n, p) => n + p.stats.sent, 0), relay: live.some(p => p.stats.relay) };
  const shot = shots.screen;
  if (shot) {
    const got = V.stats.capture.screen?.fps ?? Math.max(0, ...list.map(p => p.stats.video?.out.screen?.source || 0)), real = realFps(shot.speed, got, shot.fps);
    if (real !== shot.real) { shot.real = real; tuneVideo("screen"); }
  }
  if (shot?.codecs && shot.real > 60 && (shot.tried || 0) < 3 && stuckAt60(shot, list.map(p => p.stats?.video?.out.screen).filter(v => v?.kbps).sort((a, b) => b.fps - a.fps)[0])) {
    shot.tried = (shot.tried || 0) + 1; shot.codecs = [...shot.codecs.slice(1), shot.codecs[0]]; peers.forEach(p => p.applySenders());
  }
  emit("voice:stats", V.stats);
}
/** Bizden yakalanan gerçek boyut ve kare hızı: seçim değil, tarayıcı ile ekranın verdiği. fps null: tarayıcı saymıyor. */
const counted = {};
function captured(now) {
  const out = {};
  for (const role of ["cam", "screen"]) {
    const track = local[role]?.track; if (!track) { delete counted[role]; continue; }
    const s = track.getSettings(), n = track.stats?.deliveredFrames, was = counted[role];
    out[role] = { w: s.width || 0, h: s.height || 0, fps: n !== undefined && was?.track === track && now > was.at ? Math.round((n - was.n) / (now - was.at) * 1000) : null };
    counted[role] = { track, n, at: now };
  }
  return out;
}
/** Ağ değişince (Wi-Fi ↔ mobil) kopmayı beklemeden yeni yol arar. */
const reroute = () => peers.forEach(p => p.restart());
addEventListener("online", reroute);
let link = navigator.connection?.type;
navigator.connection?.addEventListener?.("change", () => { // hız tahmini değişince de tetiklenir; bağlıyken yalnızca ağ türü değişirse yol yenilenir
  const moved = link !== navigator.connection.type; link = navigator.connection.type;
  if (navigator.onLine) peers.forEach(p => (moved || !p.connected) && p.restart());
});
addEventListener("pagehide", () => peers.forEach(p => p.bye()));

// ── Konuşma ──
const quiet = new Map();
function setSpeaking(id, speaking) {
  if (V.speaking.has(id) === speaking) return;
  speaking ? V.speaking.add(id) : V.speaking.delete(id);
  if (!speaking && (levels.get(id)?.gain || 1) > 1 && peers.has(id)) applyVolume(id);
  emit("voice:level", { userId: id, speaking });
}
function listen() {
  // Duran mikrofon akışında son "konuşuyor" bildirimi takılı kalmasın.
  if (V.channelId && mic.voice && performance.now() - mic.lastFrame > 500) setSpeaking(S.me.id, false);
  for (const p of peers.values()) {
    const src = p.micReceiver?.getSynchronizationSources?.()[0];
    const level = src && performance.timeOrigin + performance.now() - src.timestamp < 400 ? src.audioLevel ?? p.stats?.level ?? 0 : 0, loud = level > .006;
    if (pref("leveling")) { const s = levels.get(p.id) || levels.set(p.id, { gain: 1 }).get(p.id), g = levelGain(s, level, .09); if (Math.abs(g / s.gain - 1) > .01) { s.gain = g; applyVolume(p.id); } }
    if (loud) quiet.set(p.id, 0); else quiet.set(p.id, (quiet.get(p.id) ?? 9) + 1);
    setSpeaking(p.id, quiet.get(p.id) < 3);
  }
}
const sending = () => V.channelId && !V.muted && !V.deaf && !myState()?.force_muted && (pref("voiceMode") !== "ptt" || V.ptt);
/** Susturma izin "enabled" alanıyla yapılır: WebRTC geçişi yumuşatır, çıtlama olmaz, bağlantı açık kalır. */
function transmit() {
  const live = !!sending();
  if (mic.track) mic.track.enabled = live;
  if (V.channelId) setSpeaking(S.me.id, live && mic.state === "ok" && mic.voice &&
    mic.track?.readyState === "live" && pref("inputVolume") > 0 && performance.now() - mic.lastFrame <= 500);
}
on("voice:mic-voice", () => transmit());
on("voice:mic-level", () => {
  if (V.channelId && mic.voice && !V.speaking.has(S.me.id) && sending()) transmit();
});
on("voice:mic", state => { if (V.channelId) { transmit(); changed(); } });
on("voice:track", () => { if (local.mic) { local.mic.track = mic.track; transmit(); peers.forEach(p => p.sync()); } });

export function setAudio({ muted = V.muted, deaf = V.deaf }) {
  Object.assign(V, { muted, deaf });
  transmit();
  for (const id of peers.keys()) applyVolume(id);
  if (V.channelId) send("voice_state", { muted, deaf });
  changed();
}
/** Bulunduğum sunucuda "Ne dedi?" serbest mi? */
export const mayReplay = () => serverOf(channel(V.channelId))?.voice_rules?.replay !== false;
function setReplay(on) { V.replay = on && mayReplay(); send("voice_state", { replay: V.replay }); emit("voice:replay"); changed(); }
on("voice", d => { const s = d.channel_id === V.channelId && joined && myState(); if (s && V.replay && !s.replay && !mayReplay()) { V.replay = false; emit("voice:replay", "yasak"); changed(); } });
/** Klip tamponu tutulan yayın; yayıncı bunu görür. */
export function setClip(id) { V.clip = id; send("voice_state", { clip: id }); tellWatching(); changed(); }
export function setPtt(down) { if (V.ptt !== down) { V.ptt = down; transmit(); emit("voice:ptt", down); } }

on("prefs", key => {
  if (["userVolumes", "outputVolume", "localMuted", "leveling", "voiceView", "spatial"].includes(key)) for (const id of peers.keys()) applyVolume(id);
  if (key === "speakerId") rerouteAll();
  if (!V.channelId) return;
  if (key === "replay") setReplay(pref("replay"));
  if (key === "clipAllow") { V.noclip = !pref("clipAllow"); send("voice_state", { noclip: V.noclip }); }
  if (["micId", "echo", "noise", "gain"].includes(key)) openMic();
  if (["inputVolume", "sensitivity", "voiceMode", "voiceFilter"].includes(key)) { configure(); transmit(); }
  if (key === "quality") { openMic(); replan(); }
  if (key === "latency") { peers.forEach(p => { p.in = {}; p.setBuffer(baseBuffer(pref("latency"))); }); replan(); }
  if (key === "cameraId" && V.video) startCamera().catch(e => emit("error", e));
  if (["screenSize", "screenFps", "screenMode", "screenKbps"].includes(key)) reshape("screen", key);
  if (["camSize", "camFps"].includes(key)) reshape("cam", key);
  if (key === "screenAudio" && local.screen && takeSound()) publish();
});
navigator.mediaDevices?.addEventListener?.("devicechange", () => devicesChanged());

// Tarayıcı kullanıcı dokunmadan ses çaldırmıyorsa ilk dokunuşta açılır.
on("voice:blocked", () => { if (V.channelId && !V.blocked) { V.blocked = true; changed(); } });
on("voice:unblocked", () => { if (V.blocked) { V.blocked = false; changed(); } });
for (const e of ["pointerdown", "keydown"]) addEventListener(e, () => { if (V.channelId) { ac(); if (V.blocked) resumeAll(); } }, true);

// ── Kamera ve ekran ──
function publish() {
  V.video = !!local.cam; V.screen = !!local.screen;
  V.local = Object.fromEntries(["cam", "screen"].filter(r => local[r]).map(r => [r, local[r].stream]));
  peers.forEach(p => { p.sync(); p.applySenders(); });
  replan();
  if (V.channelId) send("voice_state", { video: V.video, screen: V.screen });
  changed(); emit("voice:media", S.me.id);
}
function stopCapture(role) {
  if (local[role]) { local[role].track.onended = null; local[role].stream.getTracks().forEach(t => t.stop()); delete local[role]; }
  delete shots[role];
  if (role === "screen") delete local.saud;
}
export const captureShape = (role, id) => ({ ...shape(role), ...(id && { deviceId: { ideal: id } }) });
const shape = role => {
  const [w, h] = SIZES[pref(`${role}Size`)] || [7680, 4320], fps = pref(`${role}Fps`); // kaynak: tarayıcı büyütmez, ekranın kendi boyutunda kalır
  return { width: { ideal: w }, height: { ideal: h }, frameRate: { ideal: fps, max: fps } };
};
/** Akıcılık mı netlik mi? "oto": 60 kareden başlayarak akıcılık. */
export const smoothScreen = () => pref("screenMode") === "oto" ? pref("screenFps") >= 60 : pref("screenMode") === "akici";
/** Ekran kartının kodlayabildiği kodekler. Bilmeyen tarayıcıda boş kalır. */
async function hardware(w, h, framerate, bitrate) {
  const found = await Promise.all(["H264", "AV1", "VP9"].map(name => navigator.mediaCapabilities?.encodingInfo?.({ type: "webrtc", video: { contentType: `video/${name}${name === "H264" ? ";profile-level-id=42e01f;packetization-mode=1" : ""}`, width: w, height: h, bitrate, framerate } })
    .then(r => r.supported && r.powerEfficient && name).catch(() => null)));
  return found.filter(Boolean);
}
/** Yakalanan görüntüye göre bit hızı, kare sınırı, küçültme ve kodeği belirler, bağlantılara uygular. */
async function tuneVideo(role) {
  const { track } = local[role] || {}; if (!track) return;
  const { width = 1280, height = 720 } = track.getSettings(), screen = role === "screen", size = pref(`${role}Size`), want = pref(`${role}Fps`), fps = screen ? shots.screen?.real ?? Math.min(60, want) : want, smooth = screen ? smoothScreen() : true;
  const scale = downscale(width, height, size), kbps = screen && pref("screenKbps"), [w, h] = [Math.round(width / scale), Math.round(height / scale)], bitrate = kbps ? kbps * 1000 : videoBitrate(w, h, fps, !screen);
  track.contentHint = smooth ? "motion" : "detail";
  shots[role] = { bitrate, manual: !!kbps, fps: want, scale, smooth, balanced: screen && pref("screenMode") === "oto" && smooth, codecs: shots[role]?.codecs, real: fps, speed: shots[role]?.speed || {} };
  peers.forEach(p => p.applySenders());
  if (!screen && h <= 720 && fps <= 30) { if (shots.cam.codecs) { shots.cam.codecs = null; peers.forEach(p => p.applySenders()); } return; } // sıradan kamerada tarayıcının varsayılanı en uyumlusu
  const mine = shots[role], codecs = codecOrder(smooth, await hardware(w, h, Math.min(fps, CAPTURE_MAX), bitrate), fps);
  if (shots[role] !== mine) return; // bu sırada ayar yine değişti
  mine.codecs = codecs; peers.forEach(p => p.applySenders());
}
/** Süren yayını ya da kamerayı yeniden başlatmadan yeni ayara geçirir. */
async function reshape(role, key) {
  const { track } = local[role] || {}; if (!track) return;
  if (/Fps/.test(key) && shots[role]) { delete shots[role].real; shots[role].speed = {}; }
  if (/Size|Fps/.test(key)) await track.applyConstraints(shape(role)).catch(e => { if (role === "cam") return startCamera(); console.warn("Yakalama ayarı uygulanamadı:", e.message); }); // tarayıcı uygulayamazsa sınırı kodlayıcı koyar
  return tuneVideo(role);
}
/** Yayının sesini tercihe göre bağlar ya da ayırır → değişti mi */
function takeSound() {
  const { stream } = local.screen, sound = pref("screenAudio") ? stream.getAudioTracks()[0] : null;
  if ((local.saud?.track || null) === (sound || null)) return false;
  if (sound) { sound.contentHint = "music"; local.saud = { track: sound, stream }; } else delete local.saud;
  return true;
}
/** Süren yayında sesi sonradan açmak ancak kaynak sesle birlikte seçildiyse olur. */
export const screenHasSound = () => !!local.screen?.stream.getAudioTracks().length;
export async function startCamera(facingMode) {
  const id = facingMode ? "" : pref("cameraId"), room = V.channelId;
  const video = { ...shape("cam"), ...(id ? { deviceId: { ideal: id } } : { facingMode: facingMode || "user" }) };
  if (facingMode) stopCapture("cam"); // telefonlar iki kamerayı aynı anda açmaz
  const stream = await navigator.mediaDevices.getUserMedia({ video }).catch(e => { if (facingMode && V.channelId) publish(); throw e; }), track = stream.getVideoTracks()[0]; // çevrilemediyse kamera kapandı: herkese bildir
  if (V.channelId !== room || !room) return track.stop();
  stopCapture("cam");
  track.onended = stopCamera;
  local.cam = { track, stream };
  tuneVideo("cam"); publish();
}
export function stopCamera() { stopCapture("cam"); publish(); }
export async function startScreen() {
  const room = V.channelId, device = pref("screenDevice"), fast = !device && pref("screenFps") > 60;
  const stream = device ? await navigator.mediaDevices.getUserMedia({ video: { ...shape("screen"), deviceId: { exact: device } } }) : await navigator.mediaDevices.getDisplayMedia({
    video: { ...shape("screen"), ...(fast && { frameRate: { ideal: Math.min(pref("screenFps"), CAPTURE_MAX) } }), cursor: "always" },
    audio: pref("screenAudio") && { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 2, restrictOwnAudio: true }, // kendi sekmemizin sesi yankı yapmasın
    systemAudio: pref("screenAudio") ? "include" : "exclude", selfBrowserSurface: "exclude", surfaceSwitching: "include",
  });
  if (V.channelId !== room || !room) return stream.getTracks().forEach(t => t.stop());
  stopCapture("screen");
  const track = stream.getVideoTracks()[0];
  track.onended = stopScreen;
  local.screen = { track, stream };
  takeSound(); tuneVideo("screen"); publish();
  if (fast) { await track.applyConstraints(shape("screen")).catch(() => {}); if (local.screen?.track === track) tuneVideo("screen"); } // bazı Windows 11 sürümlerinde yakalama 60'ta açılır; başladıktan sonra değişen istek hızı yeniden kurdurur
}
on("voice_stop", d => { if (d.channel_id === V.channelId) d.what === "screen" ? stopScreen() : stopCamera(); }); // yetkili biri durdurdu
export function stopScreen() { stopCapture("screen"); publish(); }
