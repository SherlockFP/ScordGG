// Klip: izlenen ya da paylaşılan yayının son 30 saniyesi bellekte tutulur, istenince dosya olur. Sahibi bunu görür ve kapatabilir.
import { S, canSend, channel, channelName, on, pref, serverOf, user } from "../store.js";
import { button, field, fileSize, h, icon, modal, oops, popover, select, toast, toggle } from "../ui.js";
import { hotkey, keysOf, onHotkey } from "../hotkeys.js";
import { V, setClip, streamSound } from "./engine.js";
import { WebmRing } from "./webm.js";

const SECONDS = 30, TYPE = "video/webm;codecs=vp8,opus";
/** Safari WebM kaydedemez; orada düğme hiç görünmez. */
export const canClip = () => "MediaRecorder" in window && MediaRecorder.isTypeSupported(TYPE);
const stateOf = id => (S.voice.get(V.channelId) || []).find(s => s.user.id === id);
const streamOf = id => id === S.me.id ? V.local.screen : V.media.get(id)?.screen;
export const clipAllowed = id => id === S.me.id || !stateOf(id)?.noclip;
/** Yayınımdan klip tamponu tutanlar. */
export const clippers = () => (S.voice.get(V.channelId) || []).filter(s => s.clip === S.me.id && s.user.id !== S.me.id).map(s => s.user.id);

let rec = null, ring = null, tracks = [], chain = Promise.resolve(), waiting = [];
function begin(id) {
  end();
  const video = streamOf(id)?.getVideoTracks()[0], sound = streamSound(id); if (!video) return false;
  tracks = [video, sound];
  const mine = ring = new WebmRing(SECONDS), { height = 720, frameRate = 30 } = video.getSettings();
  rec = new MediaRecorder(new MediaStream(tracks.filter(Boolean)), { mimeType: sound ? TYPE : "video/webm;codecs=vp8", videoBitsPerSecond: Math.min(5e6, 2.5e6 * (height / 720) ** 1.3 * (frameRate > 40 ? 1.4 : 1)), audioBitsPerSecond: 128_000, videoKeyFrameIntervalDuration: 2000 });
  rec.ondataavailable = e => { chain = chain.then(async () => { mine.push(new Uint8Array(await e.data.arrayBuffer())); waiting.splice(0).forEach(f => f()); }).catch(oops); };
  rec.onerror = () => check();
  rec.start(1000); return true;
}
function end() { if (rec) { rec.onerror = null; if (rec.state !== "inactive") rec.stop(); } rec = ring = null; tracks = []; waiting = []; }
export function startClip(id) {
  if (!clipAllowed(id)) return toast(`${user(id).name} yayınından klip alınmasını kapatmış.`);
  if (begin(id)) setClip(id); else toast("Yayın henüz gelmedi, birazdan tekrar dene.");
}
export function stopClip() { end(); if (V.clip !== null) setClip(null); }
/** Yayın biterse ya da sahibi klibi kapatırsa durur; izleri değişirse baştan başlar. */
function check() {
  const id = V.clip; if (id === null) return void (rec && end());
  if (!clipAllowed(id)) { stopClip(); return void toast(`${user(id).name} klip alınmasını kapattı, tampon silindi.`); }
  const video = streamOf(id)?.getVideoTracks()[0];
  if (!video) { if (S.online && stateOf(id) && !stateOf(id).screen) stopClip(); return; } // bağlantı koptuysa dönmesi beklenir
  if (!rec || rec.state === "inactive" || tracks[0] !== video || (tracks[1] || null) !== streamSound(id)) begin(id);
}
on("voice voice:me voice:media", check);

const secondsText = s => `${Math.round(s)} saniyelik klip`;
export async function takeClip() {
  if (!V.channelId) return toast("Klip almak için bir yayın izliyor ya da paylaşıyor olmalısın.");
  if (V.clip === null) {
    const id = [...V.media].find(([, m]) => m.screen)?.[0] ?? (V.local.screen ? S.me.id : null);
    if (id === null) return toast("Şu an izlediğin bir yayın yok.");
    if (!canClip()) return toast("Bu tarayıcı klip alamıyor. Chrome, Edge ya da Firefox kullan.");
    return toast("Açarsan yayının son 30 saniyesi belleğinde hazır tutulur. Yayıncı bunu görür.", { title: "Klip kapalı", ms: 9000, action: { label: "Aç", run: () => startClip(id) } });
  }
  const mine = ring, from = V.clip; if (!mine) return toast("Yayın bekleniyor, birazdan tekrar dene.");
  await Promise.race([new Promise(r => { waiting.push(r); rec.requestData(); }), new Promise(r => setTimeout(r, 1500))]);
  const length = mine.seconds, parts = mine.cut(); if (!parts || length < 1) return toast("Tampon henüz doluyor, birkaç saniye sonra dene.");
  show(new Blob(parts, { type: "video/webm" }), from, length);
}
function show(blob, from, seconds) {
  const url = URL.createObjectURL(blob), name = `klip-${user(from).username}-${new Date().toISOString().slice(0, 19).replace(/[T:]/g, "-")}.webm`, room = channel(V.channelId), s = serverOf(room);
  const video = h("video", { src: url, controls: true, playsInline: true, loop: true, autoplay: true, muted: true });
  const places = [room, ...(s?.channels || []).filter(c => c.id !== room?.id)].filter(c => c && canSend(c)); let to = places[0]?.id;
  const big = blob.size > S.config.max_upload, note = h("input.input", { maxLength: 300, placeholder: "İstersen bir şey yaz", "aria-label": "Klip mesajı" });
  modal({ title: secondsText(seconds), subtitle: `${from === S.me.id ? "Kendi yayınından" : `${user(from).name} yayınından`}, ${fileSize(blob.size)}. Yalnızca yayının sesi var, odadaki konuşmalar yok.`, size: "share", onclose: () => { video.src = ""; URL.revokeObjectURL(url); },
    body: [h("div.clip-view", null, video), places.length && !big ? [field("Nereye gönderilsin?", select(places.map(c => [c.id, c.server_id ? `#${c.name}` : channelName(c)]), to, v => { to = +v; })), note] : h("p.muted", null, big ? `Klip ${fileSize(S.config.max_upload)} sınırını aşıyor, yalnızca bilgisayarına kaydedebilirsin.` : "Bu sunucuda yazabildiğin bir kanal yok, klibi bilgisayarına kaydedebilirsin.")],
    actions: [{ label: "Bilgisayara kaydet", icon: "download", run: () => { h("a", { href: url, download: name }).click(); return false; } },
      ...(places.length && !big ? [{ label: "Sohbete gönder", kind: "primary", icon: "send", run: async () => {
        const [api, { sendMessage }] = await Promise.all([import("../api.js"), import("../views/composer.js")]);
        const up = await api.upload(new File([blob], name, { type: "video/webm" }));
        await sendMessage(to, { content: note.value.trim(), attachments: [{ ...up, w: video.videoWidth, h: video.videoHeight }] }, true);
        toast(`Klip ${channelName(channel(to))} sohbetine gönderildi.`, { kind: "ok" });
      } }] : [])] });
}
/** Yayın kutucuğundaki makas düğmesi. */
export function clipPop(anchor, id) {
  const on = V.clip === id, keys = hotkey("clip"), p = popover(anchor, h("div.clip-pop", null, h("h3", null, "Klip"),
    !clipAllowed(id) ? h("p.muted", null, `${user(id).name} yayınından klip alınmasını kapatmış.`) : [
      toggle("Son 30 saniyeyi hazır tut", on, v => { v ? startClip(id) : stopClip(); p.close(); }, id === S.me.id ? "Yalnızca senin belleğinde durur." : "Yalnızca senin belleğinde durur. Yayıncı açık olduğunu görür."),
      on && button("Klibi al", () => { p.close(); takeClip().catch(oops); }, { kind: "primary wide", icon: "scissors" }),
      h("p.share-note", null, icon("info", 16), h("span", null, `Görüntü bilgisayarında yeniden kodlanır, zayıf bilgisayarda oyunu yavaşlatabilir.${keys ? ` Kısayol: ${keysOf(keys).join(" ")}` : ""}`))]), { side: "top" });
}
onHotkey("clip", () => takeClip().catch(oops));
