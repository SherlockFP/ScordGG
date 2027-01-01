// Mikrofon: yakalama, kapı/kazanç ve gönderilecek iz. İz hiç kaybolmaz; cihaz değişse de bağlantılar yeniden kurulmaz.
import { emit, pref } from "../store.js";
import { ac } from "./ctx.js";
import { threshold } from "./tune.js";

// Chromium'da ses kareleri doğrudan bir worker'da işlenir; WebAudio'nun giriş ve çıkış tamponları (~20 ms) araya girmez.
const FAST = "MediaStreamTrackProcessor" in window && "MediaStreamTrackGenerator" in window;
let raw = null, processed = null, source, gate, dest, loading, opening = 0, groupId = "", watching = false;
/** state: idle | pending | ok | denied | missing | busy | insecure */
export const mic = { state: "idle", track: null, voice: false, level: 0, lastFrame: -Infinity };

const music = () => pref("quality") === "muzik";
const gated = () => pref("voiceMode") !== "ptt" && !music() && pref("sensitivity") > 0;

function setState(state) { mic.state = state; emit("voice:mic", state); }
function heard({ data }) {
  if (!raw) return;
  mic.lastFrame = performance.now();
  mic.level = data.level;
  if (data.voice !== mic.voice) { mic.voice = data.voice; emit("voice:mic-voice", data.voice); }
  emit("voice:mic-level", data.level);
}

/** Gönderilecek izi seçer. WebAudio yolunda kapı ve kazanç gerekmiyorsa ham iz gönderilip tampon gecikmesi atlanır. */
function pick() {
  const direct = !FAST && raw && !gated() && pref("inputVolume") === 100 && pref("voiceFilter") === "yok";
  const next = processed || (direct ? raw : dest.stream.getAudioTracks()[0]);
  if (next === mic.track) return;
  next.enabled = mic.track?.enabled ?? true;
  mic.track = next;
  emit("voice:track");
}
export function configure() {
  (gate?.port || gate)?.postMessage(gateSettings());
  if (dest) { dest.channelCount = music() ? 2 : 1; pick(); }
}

/** Ses yolunu kurar. Mikrofon izni beklenirken de gönderilebilir (sessiz) bir iz hazırdır. */
export async function prepare() {
  const ctx = ac();
  dest ||= new MediaStreamAudioDestinationNode(ctx);
  if (!navigator.mediaDevices?.getUserMedia) return configure(); // https değil: worklet de yoktur, yalnızca dinlenir
  if (FAST) {
    if (!gate) { gate = new Worker(new URL("./gate-worker.js", import.meta.url), { type: "module" }); gate.onmessage = heard; }
  } else {
    loading ||= ctx.audioWorklet.addModule(new URL("./gate-worklet.js", import.meta.url)).catch(e => { loading = null; throw e; });
    await loading;
    if (!gate) { gate = new AudioWorkletNode(ctx, "scord-gate"); gate.connect(dest); gate.port.onmessage = heard; }
  }
  configure();
}

/** Yakalanan izi kapıya bağlar, eskisini bırakır. */
function wire() {
  if (FAST) {
    const old = processed, { readable } = new MediaStreamTrackProcessor({ track: raw });
    processed = new MediaStreamTrackGenerator({ kind: "audio" });
    gate.postMessage({ readable, writable: processed.writable }, [readable, processed.writable]);
    configure(); old?.stop();
  } else {
    const old = source;
    source = ac().createMediaStreamSource(new MediaStream([raw.clone()])); // kopya: sustururken bile düzey ölçülebilsin
    source.connect(gate); configure(); release(old);
  }
}
function release(node) { node?.disconnect(); node?.mediaStream.getTracks().forEach(t => t.stop()); }

/** Ayarlara göre mikrofon isteği; mikrofon kontrolü de aynısını kullanır ki duyulan gerçek olsun. */
export function micConstraints() {
  const m = music();
  return {
    echoCancellation: !m && pref("echo"), noiseSuppression: !m && pref("noise"), autoGainControl: !m && pref("gain"),
    channelCount: { ideal: m ? 2 : 1 }, sampleRate: { ideal: 48000 }, latency: { ideal: .01 },
  };
}
/** Kapıdan geçerken uygulanan ayarlar. */
export const gateSettings = () => ({ volume: pref("inputVolume") / 100, threshold: gated() ? threshold(pref("sensitivity")) : 0, filter: pref("voiceFilter") });

export async function open() {
  const turn = ++opening;
  if (!navigator.mediaDevices?.getUserMedia) return setState("insecure");
  if (mic.state !== "ok") setState("pending");
  const m = music(), id = pref("micId"), audio = micConstraints();
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: id ? { ...audio, deviceId: { exact: id } } : audio })
      .catch(e => { if (id && e.name === "OverconstrainedError" || e.name === "NotFoundError" && id) return navigator.mediaDevices.getUserMedia({ audio }); throw e; });
  } catch (e) {
    if (turn !== opening) return;
    drop();
    setState({ NotAllowedError: "denied", SecurityError: "denied", NotFoundError: "missing", OverconstrainedError: "missing" }[e.name] || "busy");
    if (mic.state === "denied") watchPermission();
    return;
  }
  if (turn !== opening) return stream.getTracks().forEach(t => t.stop()); // beklerken kapatıldı ya da cihaz yeniden değişti
  const old = raw;
  raw = stream.getAudioTracks()[0];
  if (!FAST) raw.enabled = mic.track?.enabled ?? true;
  raw.contentHint = m ? "music" : "speech";
  groupId = raw.getSettings().groupId || "";
  raw.onended = () => { if (raw?.readyState === "ended") open(); }; // çıkarılan cihaz: sistemin varsayılanına geç
  wire();
  if (old) { old.onended = null; old.stop(); }
  setState("ok");
}

function drop() {
  mic.level = 0; mic.voice = false; mic.lastFrame = -Infinity;
  release(source); source = null;
  if (raw) { raw.onended = null; raw.stop(); raw = null; }
  const old = processed; processed = null;
  if (dest) pick();
  old?.stop();
}
export function close() { opening++; drop(); mic.voice = false; setState("idle"); }

/** Takılan ya da çıkarılan cihaz seçimimizi etkiliyorsa yeniden yakalar. */
export async function devicesChanged() {
  if (mic.state === "idle" || mic.state === "pending" || mic.state === "denied") return;
  const inputs = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === "audioinput");
  if (!inputs.length) return raw?.readyState === "live" ? null : open();
  const wanted = inputs.find(d => d.deviceId === (pref("micId") || "default"));
  if (!raw || raw.readyState === "ended" || wanted && groupId && wanted.groupId !== groupId) open();
}
async function watchPermission() {
  if (watching) return;
  const p = await navigator.permissions?.query({ name: "microphone" }).catch(() => null);
  if (!p) return;
  watching = true;
  p.onchange = () => { if (p.state === "granted" && mic.state === "denied") open(); };
}
