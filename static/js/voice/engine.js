// WebRTC ses motoru: oda üyeliği, kişi bağlantıları, mikrofon, kamera, ekran ve ölçümler. Arayüz içermez.
import { S, channel, emit, on, pref } from "../store.js";
import { send } from "../socket.js";
import { ac, keepAwake } from "./ctx.js";
import { close as closeMic, configure, devicesChanged, mic, open as openMic, prepare } from "./mic.js";
import { Peer } from "./peer.js";
import { Player, rerouteAll, resumeAll } from "./player.js";
import { baseBuffer, packetTime, targetBitrate } from "./tune.js";

/** status: idle | connecting | connected | reconnecting. media: kişi → {cam, screen} akışları; local: kendi görüntülerimiz. */
export const V = { channelId: null, muted: false, deaf: false, video: false, screen: false, stats: { peers: {} },
  status: "idle", since: 0, ptt: false, blocked: false, media: new Map(), local: {}, speaking: new Set() };

const peers = new Map(), players = new Map(), local = {}, missing = new Map();
let joined = false, session, ticker, meter, lastPlan = "";
const changed = () => emit("voice:me", V);
export const myState = () => S.voice.get(V.channelId)?.find(s => s.user.id === S.me.id);
const others = () => (S.voice.get(V.channelId) || []).filter(s => s.user.id !== S.me.id);

const host = {
  local, watching: false,
  joined: () => joined,
  plan: () => ({ bitrate: targetBitrate(pref("quality"), channel(V.channelId)?.bitrate, peers.size), peers: peers.size, ptime: packetTime(pref("latency")), dtx: pref("quality") !== "muzik" && !local.saud }), // müzikte ve yayın sesinde kısık bölümler kırpılmasın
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
  delete V.stats.peers[id];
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
  const { bitrate, peers: n, ptime, dtx } = host.plan(), limits = `${bitrate}:${n}`, shape = `${ptime}:${dtx}`;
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
  const on = !!document.pictureInPictureElement || staged > 0 && !document.hidden;
  if (host.watching !== on) { host.watching = on; peers.forEach(p => p.tellWatching()); }
}
for (const e of ["visibilitychange", "enterpictureinpicture", "leavepictureinpicture"]) document.addEventListener(e, tellWatching);

/** Kişinin ses düzeyi; "saud" ekran sesidir ve ayrı ayarlanır. */
export const volumeOf = (id, role = "mic") => pref("userVolumes")[role === "saud" ? `${id}:ekran` : id] ?? 100;
export function applyVolume(id) {
  const out = pref("outputVolume") / 100, silent = S.voice.get(V.channelId)?.find(s => s.user.id === id)?.force_muted;
  players.get(id + "mic")?.volume(volumeOf(id) / 100 * out, V.deaf || !!silent);
  players.get(id + "saud")?.volume(volumeOf(id, "saud") / 100 * out, V.deaf);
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
  Object.assign(V, { channelId: null, status: "idle", video: false, screen: false, ptt: false, stats: { peers: {} }, local: {}, blocked: false });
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
  if (V.video || V.screen) send("voice_state", { video: V.video, screen: V.screen });
  refreshStatus();
});
on("voice", d => {
  if (d.channel_id !== V.channelId || !joined) return;
  const here = new Set(others().map(s => s.user.id));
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
on("ready", () => { if (V.channelId) { joined = false; send("voice_join", { channel_id: V.channelId, muted: V.muted, deaf: V.deaf, session }); refreshStatus(); } });
on("offline", () => { joined = false; refreshStatus(); });
on("voice_kicked", d => {
  if (d.reason === "moved" && V.channelId) { stop(); join(d.channel_id).catch(e => emit("error", e)); }
  else if (d.channel_id === V.channelId) stop();
});
on("error", d => { if (d.for === "voice_join" && !joined) leave(); }); // reddedilen geçişte sunucu bizi eski kanalda tutar: oradan da çık
on("channel_update", replan);

async function tick() {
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
  V.stats = { peers: Object.fromEntries(list.map(p => [p.id, p.stats])), rtt: live.length ? Math.round(avg("rtt")) : null, jitter: Math.round(avg("jitter")), loss: avg("loss"),
    bitrate: live.reduce((n, p) => n + p.stats.bitrate, 0), sent: live.reduce((n, p) => n + p.stats.sent, 0), relay: live.some(p => p.stats.relay) };
  emit("voice:stats", V.stats);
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
  emit("voice:level", { userId: id, speaking });
}
function listen() {
  for (const p of peers.values()) {
    const src = p.pc.getReceivers().find(r => r.track === p.media.mic)?.getSynchronizationSources?.()[0];
    const loud = src && performance.timeOrigin + performance.now() - src.timestamp < 400 && (src.audioLevel ?? p.stats?.level ?? 0) > .006;
    if (loud) quiet.set(p.id, 0); else quiet.set(p.id, (quiet.get(p.id) ?? 9) + 1);
    setSpeaking(p.id, quiet.get(p.id) < 3);
  }
}
const sending = () => V.channelId && !V.muted && !V.deaf && !myState()?.force_muted && (pref("voiceMode") !== "ptt" || V.ptt);
/** Susturma izin "enabled" alanıyla yapılır: WebRTC geçişi yumuşatır, çıtlama olmaz, bağlantı açık kalır. */
function transmit() {
  const live = !!sending();
  if (mic.track) mic.track.enabled = live;
  if (V.channelId) setSpeaking(S.me.id, live && mic.voice);
}
on("voice:mic-voice", () => transmit());
on("voice:mic", state => { if (V.channelId) { transmit(); changed(); } });
on("voice:track", () => { if (local.mic) { local.mic.track = mic.track; transmit(); peers.forEach(p => p.sync()); } });

export function setAudio({ muted = V.muted, deaf = V.deaf }) {
  Object.assign(V, { muted, deaf });
  transmit();
  for (const id of peers.keys()) applyVolume(id);
  if (V.channelId) send("voice_state", { muted, deaf });
  changed();
}
export function setPtt(down) { if (V.ptt !== down) { V.ptt = down; transmit(); emit("voice:ptt", down); } }

on("prefs", key => {
  if (["userVolumes", "outputVolume"].includes(key)) for (const id of peers.keys()) applyVolume(id);
  if (key === "speakerId") rerouteAll();
  if (!V.channelId) return;
  if (["micId", "echo", "noise", "gain"].includes(key)) openMic();
  if (["inputVolume", "sensitivity", "voiceMode"].includes(key)) { configure(); transmit(); }
  if (key === "quality") { openMic(); replan(); }
  if (key === "latency") { peers.forEach(p => { p.in = {}; p.setBuffer(baseBuffer(pref("latency"))); }); replan(); }
  if (key === "cameraId" && V.video) startCamera().catch(e => emit("error", e));
  if (key === "screenFps" && local.screen) {
    const { track } = local.screen, fps = pref("screenFps");
    track.contentHint = screenHint();
    track.applyConstraints({ width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: fps, max: fps } }).then(() => peers.forEach(p => p.applySenders())).catch(() => {});
  }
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
  for (const r of role === "screen" ? ["screen", "saud"] : [role]) if (local[r]) { local[r].track.onended = null; local[r].track.stop(); delete local[r]; }
}
export async function startCamera(facingMode) {
  const id = facingMode ? "" : pref("cameraId"), room = V.channelId;
  const video = { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30, max: 30 }, ...(id ? { deviceId: { ideal: id } } : { facingMode: facingMode || "user" }) };
  if (facingMode) stopCapture("cam"); // telefonlar iki kamerayı aynı anda açmaz
  const stream = await navigator.mediaDevices.getUserMedia({ video }).catch(e => { if (facingMode && V.channelId) publish(); throw e; }), track = stream.getVideoTracks()[0]; // çevrilemediyse kamera kapandı: herkese bildir
  if (V.channelId !== room || !room) return track.stop();
  stopCapture("cam");
  track.contentHint = "motion"; track.onended = stopCamera;
  local.cam = { track, stream };
  publish();
}
export function stopCamera() { stopCapture("cam"); publish(); }
const screenHint = () => pref("screenFps") >= 60 ? "motion" : "detail"; // akıcılık ya da net metin
export async function startScreen() {
  const fps = pref("screenFps"), room = V.channelId;
  const stream = await navigator.mediaDevices.getDisplayMedia({
    video: { width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: fps, max: fps } },
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 2, restrictOwnAudio: true }, // kendi sekmemizin sesi yankı yapmasın
    systemAudio: "include", selfBrowserSurface: "exclude", surfaceSwitching: "include",
  });
  if (V.channelId !== room || !room) return stream.getTracks().forEach(t => t.stop());
  stopCapture("screen");
  const track = stream.getVideoTracks()[0], sound = stream.getAudioTracks()[0];
  track.contentHint = screenHint(); track.onended = stopScreen;
  local.screen = { track, stream };
  if (sound) { sound.contentHint = "music"; local.saud = { track: sound, stream }; }
  publish();
}
export function stopScreen() { stopCapture("screen"); publish(); }
