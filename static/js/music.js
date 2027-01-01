// Müzik botunun motoru: odanın ortak konumuna kilitlenen YouTube oynatıcısı ve ses dosyası çaları. Arayüz views/music.js içindedir.
import * as api from "./api.js";
import { PERM, S, can, channel, emit, on, pref } from "./store.js";
import { send } from "./socket.js";
import { clock, keeper } from "./sync.js";
import { h } from "./ui.js";
import { ac } from "./voice/ctx.js";
import { ducked } from "./voice/duck.js";
import { V } from "./voice/engine.js";
import { follower, loadApi } from "./voice/watch.js";

/** state: sunucunun gönderdiği oda durumu. hushed: yalnızca bende durduruldu. hidden: oynatıcıyı kapattım. trouble: "" | "blocked" | hata metni. */
export const M = { channelId: null, state: null, hushed: false, hidden: false, trouble: "", length: 0 };
const bots = new Map(); // kanal → {title, kind, id, playing}: odada olmayan da botu görür
export const botOf = channelId => bots.get(channelId) || null;

const changed = () => emit("voice:music");
on("ready", d => { bots.clear(); for (const [id, b] of Object.entries(d.music || {})) bots.set(+id, b); changed(); });
on("music_bot", d => { if (d.track) bots.set(d.channel_id, d.track); else bots.delete(d.channel_id); changed(); });
on("music", d => {
  if (d.channel_id !== V.channelId) return;
  if (!d.state || !M.state) { M.hushed = false; M.hidden = false; }
  M.channelId = d.channel_id; M.state = d.state; clock.hint(d.now);
  tick(); changed();
});
on("voice:me", () => { if (M.state && M.channelId !== V.channelId) { M.state = null; tick(); changed(); } else if (M.state) volume(); });
on("voice:duck", () => volume());
on("prefs", k => { if (k === "musicVolume") volume(); if (k === "musicEq") equalize(); if (k === "speakerId") sink(); });

export const act = (action, more) => send("music", { action, ...more });
/** Yeni parça birazdan başlayacaksa eksi */
const target = s => s.playing ? s.pos + (clock.now() - s.at) / 1000 : s.pos;
export const position = () => M.state ? Math.max(0, target(M.state)) : 0;
/** Müziği herkes için yönetebilir miyim? (son söz sunucunun) */
export function mayControl() {
  const sid = channel(M.channelId || V.channelId)?.server_id;
  return can(sid, PERM.MUSIC | PERM.MOVE) || !M.state?.dj && M.state?.host === S.me.id;
}
export const isDj = () => { const sid = channel(V.channelId)?.server_id; return !!sid && can(sid, PERM.MUSIC | PERM.MOVE); };
export const mineNow = () => !M.state?.dj && M.state?.current.by.id === S.me.id;
/** Bende sessiz mi: durdurdum ya da YouTube penceresini kapattım (görünmeyen oynatıcı çalmamalıdır). */
export const silent = () => M.hushed || M.hidden && M.state?.current.kind === "yt";

// ── Ekleme ──
const LIST = /[?&]list=([\w-]{10,80})/, VIDEO = /youtu\.be\/[\w-]|[?&]v=|\/(?:shorts|embed|live)\//;
export const listOf = q => /youtu\.?be/.test(q) && LIST.exec(q)?.[1] || null;
export const isLink = q => /^(?:https?:\/\/)?(?:[\w-]+\.)?youtu(?:\.be|be\.com|be-nocookie\.com)\//.test(q);
const post = body => api.post(`/music/${V.channelId}/add`, body);
/** Bağlantı, çalma listesi bağlantısı ya da şarkı adı ekler. where: end | next | now → {title, added, skipped, started} */
export async function addText(q, where = "end") {
  if (listOf(q) && !VIDEO.test(q)) return addList(listOf(q), where);
  return post({ q, where });
}
export const addItems = (items, where = "end") => post({ items: items.map(({ kind, id, title, artist, length }) => ({ kind, id, title, artist, length })), where });
export const addPlaylist = (playlist, where = "end") => post({ playlist, where });
export const addList = async (list, where = "end") => addItems((await readList(list)).map(id => ({ kind: "yt", id })), where);

/** YouTube listesindeki video kimlikleri. Liste yalnızca okunur, bu geçici oynatıcı hiçbir şey çalmaz. */
async function readList(list) {
  const YT = await loadApi(), slot = h("div"), box = h("div.mp-reader", { "aria-hidden": "true" }, slot);
  document.body.append(box);
  let player;
  try {
    return await new Promise((resolve, reject) => {
      let polls = 0, timer;
      const fail = () => { clearTimeout(timer); reject(new Error("Liste okunamadı. Gizli ya da kişiye özel bir liste olabilir.")); };
      const poll = () => { const ids = player.getPlaylist?.(); if (ids?.length) resolve(ids.slice(0, 200)); else if (++polls > 40) fail(); else timer = setTimeout(poll, 250); };
      player = new YT.Player(slot, { host: "https://www.youtube-nocookie.com", width: 200, height: 200, playerVars: { listType: "playlist", list, autoplay: 0, origin: location.origin }, events: { onReady: poll } /* ilk videonun hatası listenin okunmasına engel değildir */ });
    });
  } finally { player?.destroy?.(); box.remove(); }
}

export const uploads = []; // {name, p}: süren yüklemeler
const AUDIO = /\.(mp3|ogg|oga|opus|m4a|aac|wav|flac|weba)$/i;
export const isAudio = f => f.type.startsWith("audio/") || AUDIO.test(f.name);
/** Bilgisayardaki ses dosyalarını yükleyip sıraya ekler. */
export async function addFiles(files, where = "end") {
  const list = [...files].filter(isAudio);
  if (!list.length) throw new Error("Bir ses dosyası seç (mp3, ogg, m4a, wav, flac).");
  const big = list.find(f => f.size > S.config.max_upload);
  if (big) throw new Error(`${big.name} çok büyük. Sınır ${Math.round(S.config.max_upload / 1048576)} MB.`);
  let last;
  for (const f of list) {
    const job = { name: f.name, p: 0 }; uploads.push(job); changed();
    try {
      const file = f.type ? f : new File([f], f.name, { type: "audio/mpeg" });
      const up = await api.upload(file, p => { job.p = p; emit("music:upload"); });
      last = await addItems([{ kind: "file", id: up.url.split("/").at(-1), title: f.name.replace(/\.\w+$/, "").replace(/_/g, " ") }], where);
    } finally { uploads.splice(uploads.indexOf(job), 1); changed(); }
  }
  return { ...last, added: list.length };
}

// ── Çalar ──
let holder = null; // views/music.js verir: YouTube çerçevesi buradan hiç taşınmaz, taşınan çerçeve baştan yüklenir
export const attach = el => { holder = el; };
let yt = null, audio = null, nodes = null, loaded = 0, ended = 0, reported = "", timer = 0, soon = 0;
const keep = keeper();

function volume() {
  const v = V.deaf ? 0 : pref("musicVolume") * ducked();
  if (audio) audio.volume = v / 100;
  if (yt?.ready) { yt.player.setVolume(v); if (v) yt.player.unMute(); else yt.player.mute(); }
}
const sink = () => audio?.setSinkId?.(pref("speakerId") || "").catch(() => {});
/** Ayar düzken ses doğrudan çalar; ilk değişiklikte WebAudio süzgeçlerinden geçirilir. */
function equalize() {
  const { bass = 0, mid = 0, treble = 0 } = pref("musicEq");
  if (!audio || !nodes && !bass && !mid && !treble) return;
  if (!nodes) {
    // shortcut: Firefox ve Safari'de WebAudio çıkışı seçili hoparlöre gidemez, ekolayzer açıkken sistem varsayılanından çalar
    const c = ac(), at = (type, frequency, Q = 1) => new BiquadFilterNode(c, { type, frequency, Q });
    nodes = [at("lowshelf", 140), at("peaking", 1000, .7), at("highshelf", 5000), new GainNode(c)];
    [c.createMediaElementSource(audio), ...nodes, c.destination].reduce((a, b) => a.connect(b));
  }
  [bass, mid, treble].forEach((g, i) => nodes[i].gain.setTargetAtTime(g, ac().currentTime, .03));
  nodes[3].gain.setTargetAtTime(10 ** (-Math.max(0, bass, mid, treble) / 20), ac().currentTime, .03); // yükseltilen bant patlamasın
}
function trouble(t) { if (M.trouble !== t) { M.trouble = t; changed(); } }
/** Tarayıcı kendiliğinden çalmayı engellediyse dokunuşla başlatır. */
export function unblock() { trouble(""); if (audio) { keep.settle(); audio.play().catch(() => {}); } if (yt?.ready) yt.sync.retry(yt.player); ac(); }

function dropYt() { if (!yt) return; const p = yt.player; yt = null; try { p?.destroy(); } catch { /* çerçeve zaten gitmiş */ } holder?.replaceChildren(); }
function dropAudio() { if (!audio) return; audio.pause(); audio.removeAttribute("src"); audio.load(); release(audio.kept); audio = null; nodes?.forEach(n => n.disconnect()); nodes = null; }
function learn(cur, length, title) {
  M.length = length || cur.length;
  const mark = `${cur.key}:${Math.round(length)}:${title || ""}`;
  if (length && reported !== mark && (Math.abs(length - cur.length) > 1 || title && cur.title !== title)) { reported = mark; act("meta", { key: cur.key, length, title }); }
}
const finish = key => { if (Date.now() - ended > 2000) { ended = Date.now(); act("end", { key }); } };
const broken = key => { if (reported !== `x${key}`) { reported = `x${key}`; act("fail", { key }); trouble("Bu şarkı sende oynatılamıyor."); } };

function tick() {
  const s = M.state, cur = s?.current;
  if (!cur) { clearInterval(timer); timer = 0; dropYt(); dropAudio(); prefetch(null); loaded = 0; M.trouble = ""; M.length = 0; if ("mediaSession" in navigator) navigator.mediaSession.metadata = null; return; }
  timer ||= setInterval(tick, 500);
  const fresh = loaded !== cur.key, on = s.playing && !silent(), want = target(s);
  clearTimeout(soon); if (want < 0) soon = setTimeout(tick, Math.min(500, -want * 1000));
  if (fresh) { loaded = cur.key; ended = 0; M.length = cur.length; M.trouble = ""; }
  cur.kind === "yt" ? tickYt(cur, s, on, want) : tickFile(cur, s, on, want);
  if (on && (audio ? bufferedTo(audio) >= audio.duration - .5 || audio.duration - want < 60 : yt)) prefetch(s.queue[0]);
  // Kendi oynatıcısı duran (sessize alan, engellenen) dinleyici de biteni bildirir, sıra tek kişide takılmaz
  if (s.playing && M.length && position() > M.length + 1) finish(cur.key);
  emit("music:tick");
}
const bufferedTo = (el, at = el.currentTime) => { const b = el.buffered; for (let i = 0; i < b.length; i++) if (b.start(i) <= at + .1 && b.end(i) >= at) return b.end(i); return 0; };

// Sıradaki dosya bütünüyle indirilip bellekte bekler: geçişte ağ beklenmez, çalarken duraklamaz
let ahead = null; // {id, url, stop}
const release = f => { if (f?.url) URL.revokeObjectURL(f.url); };
function prefetch(next) {
  const id = next?.kind === "file" ? next.id : null;
  if ((ahead?.id ?? null) === id) return;
  ahead?.stop.abort(); release(ahead); ahead = null;
  if (!id || audio?.track === id) return;
  const mine = ahead = { id, url: "", stop: new AbortController() };
  fetch(`/uploads/${id}`, { signal: mine.stop.signal }).then(r => r.ok ? r.blob() : Promise.reject()).then(b => { if (ahead === mine) mine.url = URL.createObjectURL(b); }).catch(() => {}); // olmazsa doğrudan akıştan çalar
}

function tickFile(cur, s, on, want) {
  dropYt();
  if (!audio) {
    const el = audio = new Audio(); el.preload = "auto"; el.preservesPitch = false; // binde 5 hız farkında perde düzeltmesi, farkın kendisinden çok duyulur
    el.onloadedmetadata = el.oncanplay = () => tick();
    el.onwaiting = () => { el.starved = true; };
    el.onended = () => finish(el.key);
    el.onerror = () => { // bağlantı kopmuş olabilir: bir kez daha denenir
      if (audio !== el || !el.track) return;
      if (el.tried === el.key) return broken(el.key);
      el.tried = el.key; setTimeout(() => { if (audio === el) { el.track = ""; tick(); } }, 1500);
    };
    sink();
  }
  if (audio.track !== cur.id) {
    const mine = ahead?.id === cur.id && ahead.url ? ahead : null;
    if (mine && want < -.05 && audio.track && !audio.paused) return; // yenisi hazır: eski parça sonuna kadar çalsın
    release(audio.kept); audio.kept = mine; if (mine) ahead = null;
    audio.track = cur.id; audio.src = mine?.url || `/uploads/${cur.id}`; volume(); equalize();
  }
  if (audio.key !== cur.key || audio.at !== s.at) { audio.key = cur.key; audio.at = s.at; audio.jumped = true; keep.settle(); }
  if (audio.readyState < 1) return;
  const len = isFinite(audio.duration) ? audio.duration : 0, drift = audio.currentTime - want, t = performance.now();
  learn(cur, len);
  if (!on) { if (!audio.paused) audio.pause(); if (!s.playing && Math.abs(drift) > .05 && !audio.seeking && (!len || want < len)) audio.currentTime = Math.max(0, want); return; }
  if (len && want >= len - .05) return;
  if (want < 0) { if (!audio.paused) audio.pause(); if (audio.currentTime) audio.currentTime = 0; return; }
  if (audio.paused) { // ses zaten yok: tam yerine gitmek duyulmaz
    if (M.trouble !== "blocked" && Math.abs(drift) > .1) { audio.currentTime = want; keep.sought(t); }
    audio.jumped = audio.starved = false; audio.playbackRate = 1;
    audio.play().then(() => M.trouble === "blocked" && trouble(""), e => e.name === "NotAllowedError" && trouble("blocked"));
    return;
  }
  const go = () => { audio.jumped = audio.starved = false; audio.playbackRate = 1; audio.currentTime = want + .05; keep.sought(t); };
  if (audio.jumped && Math.abs(drift) > .3) return go(); // biri sardı
  audio.jumped = false;
  if (audio.seeking || audio.readyState < 3 && Math.abs(drift) < 8) return; // tampon dolsun: şimdi atlamak biriken sesi de atar
  const room = drift > 0 || drift < -8 || bufferedTo(audio, want) >= Math.min(want + 3, len - .1); // gidilecek yerde de ses hazır mı
  if (audio.starved) { audio.starved = false; if (room && Math.abs(drift) > .2) return go(); } // ses az önce kesilmişti, yakalama o boşluğa sığar
  if (room && keep.seek(drift, t)) return go();
  const rate = keep.rate(drift); if (audio.playbackRate !== rate) audio.playbackRate = rate;
}
function tickYt(cur, s, on, want) {
  dropAudio();
  if (!yt) {
    if (!on) return; // çalmayan parça için oynatıcı yüklenmez
    const mine = yt = { sync: follower(), id: "", key: 0, ready: false, player: null };
    trouble("loading");
    loadApi().then(YT => {
      if (yt !== mine) return;
      const slot = h("div"); holder.replaceChildren(slot);
      mine.player = new YT.Player(slot, { host: "https://www.youtube-nocookie.com", width: "100%", height: "100%",
        playerVars: { autoplay: 1, controls: 0, disablekb: 1, playsinline: 1, rel: 0, iv_load_policy: 3, origin: location.origin },
        events: {
          onReady: () => { if (yt !== mine) return; mine.ready = true; trouble(""); volume(); tick(); },
          onStateChange: e => { if (yt === mine && e.data === YT.PlayerState.ENDED && M.state?.current.id === mine.id) finish(mine.key); },
          onError: () => { // geçici olabilir: bir kez daha denenir, yine olmazsa çoğunlukla birlikte atlanır
            if (yt !== mine || M.state?.current.id !== mine.id) return;
            if (mine.tried === mine.key) return broken(mine.key);
            mine.tried = mine.key; setTimeout(() => { if (yt === mine) { mine.key = 0; tick(); } }, 1200);
          },
        } });
    }).catch(e => { if (yt === mine) { yt = null; M.hushed = true; trouble(e.message); } });
    return;
  }
  if (!yt.ready) return;
  const p = yt.player;
  if (yt.key !== cur.key) {
    if (on && want < -yt.sync.lead) return; // oynatıcının yükleme süresi kadar önce başlatılır
    yt.key = cur.key; yt.id = cur.id; yt.sync.load(p, cur.id, want, on, s.at);
  }
  const info = p.getVideoData?.(), same = info?.video_id === cur.id;
  if (same) learn(cur, p.getDuration() || 0, cur.artist ? "" : info.title);
  yt.sync.step(p, want, on, s.at, b => trouble(b ? "blocked" : ""));
}

export function hush(on) { M.hushed = on; if (!on) { M.hidden = false; M.trouble = ""; } tick(); changed(); }
export function hide(on) { M.hidden = on; tick(); changed(); }

// Klavyedeki ortam tuşları: yetkim varsa herkes için, yoksa yalnızca bende
export function togglePlay() {
  if (!M.state) return;
  if (silent()) return hush(false);
  if (mayControl()) act(M.state.playing ? "pause" : "play"); else hush(true);
}
if ("mediaSession" in navigator) {
  for (const a of ["play", "pause"]) navigator.mediaSession.setActionHandler(a, () => { if (a === "play" ? silent() || !M.state?.playing : !silent() && M.state?.playing) togglePlay(); });
  navigator.mediaSession.setActionHandler("nexttrack", () => M.state && act(mayControl() || mineNow() ? "next" : "vote", { key: M.state.current.key }));
  on("music", () => { const c = M.state?.current; if (c) navigator.mediaSession.metadata = new MediaMetadata({ title: c.title, artist: c.artist || "Müzik botu", artwork: c.kind === "yt" ? [{ src: `https://i.ytimg.com/vi/${c.id}/mqdefault.jpg`, sizes: "320x180", type: "image/jpeg" }] : [] }); });
}
