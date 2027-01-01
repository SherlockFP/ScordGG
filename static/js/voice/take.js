// Kısa ses kayıtları: mikrofonu dener, gerçek ses yolundan (kapı, düzey, ses filtresi) geçirir, yalnızca bende çalar. Hiçbiri sunucuya gitmez.
import { pref } from "../store.js";
import { Gate } from "./gate.js";
import { gateSettings, micConstraints } from "./mic.js";
import { ac } from "./ctx.js";

/** Mikrofonu `seconds` saniye kaydeder → {pcm, rate}. onlevel(0-1) ölçek içindir; signal ile yarıda kesilirse null. */
export async function recordMic(seconds, { onlevel, signal } = {}) {
  const id = pref("micId"), stream = await navigator.mediaDevices.getUserMedia({ audio: { ...micConstraints(), ...(id && { deviceId: id }) } });
  const ctx = ac(), chunks = [], rec = new MediaRecorder(stream, { audioBitsPerSecond: 128_000 }), an = new AnalyserNode(ctx, { fftSize: 1024 }), src = ctx.createMediaStreamSource(stream), data = new Float32Array(1024);
  src.connect(an);
  const meter = onlevel && setInterval(() => { an.getFloatTimeDomainData(data); onlevel(Math.sqrt(data.reduce((n, v) => n + v * v, 0) / data.length)); }, 60);
  try {
    rec.ondataavailable = e => chunks.push(e.data);
    await new Promise((done, fail) => { rec.onstop = done; rec.onerror = e => fail(e.error); rec.start(); const t = setTimeout(() => rec.stop(), seconds * 1000); signal?.addEventListener("abort", () => { clearTimeout(t); rec.state === "recording" && rec.stop(); }); });
  } finally { clearInterval(meter); src.disconnect(); stream.getTracks().forEach(t => t.stop()); }
  if (signal?.aborted) return null;
  const buffer = await ac().decodeAudioData(await new Blob(chunks, { type: rec.mimeType }).arrayBuffer());
  return { pcm: buffer.getChannelData(0), rate: buffer.sampleRate };
}
/** Kaydı karşı tarafın duyacağı hale getirir. filter verilmezse seçili filtre. */
export function treat({ pcm, rate }, filter) {
  const gate = Object.assign(new Gate(rate, () => {}), gateSettings(), filter && { filter }), step = Math.round(rate / 100), out = new Float32Array(pcm.length + rate * (gate.filter === "yanki" ? .8 : 0)), input = new Float32Array(out.length);
  input.set(pcm);
  for (let i = 0; i < out.length; i += step) gate.process([input.subarray(i, i + step)], [out.subarray(i, i + step)]);
  return { pcm: out, rate };
}
function wav({ pcm, rate }) {
  const v = new DataView(new ArrayBuffer(44 + pcm.length * 2)), text = (at, s) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
  text(0, "RIFF"); v.setUint32(4, 36 + pcm.length * 2, true); text(8, "WAVEfmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); text(36, "data"); v.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, pcm[i])) * 32767, true);
  return new Blob([v], { type: "audio/wav" });
}
/** Yalnızca bende çalar → {el, done, stop}. rate: 0,85 perdeyi bozmadan yavaşlatır. */
export function playTake(take, { rate = 1, volume = pref("outputVolume") / 100 } = {}) {
  const url = URL.createObjectURL(wav(take)), el = new Audio(url); let finish;
  const done = new Promise(r => { finish = () => { el.pause(); URL.revokeObjectURL(url); r(); }; });
  el.preservesPitch = true; el.defaultPlaybackRate = el.playbackRate = rate; el.volume = Math.min(1, volume); el.onended = el.onerror = finish;
  (pref("speakerId") ? el.setSinkId?.(pref("speakerId")).catch(() => {}) ?? Promise.resolve() : Promise.resolve()).then(() => el.play()).catch(finish);
  return { el, done, stop: finish };
}
