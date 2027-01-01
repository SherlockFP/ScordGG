// Müzik botu kötü bağlantıda takılıyor mu: node tests/music_sync.cjs   (playwright gerekir; SURE=45 her bölümün saniyesi)
// Gerçek sunucu, dinleyici başına gecikme/bant/duraklama ekleyen vekil, 3 dinleyici, yüklü ana iş parçacığı. Önce ses dosyası, sonra sahte YouTube.
// AG=iyi|kotu, ROOT=başka kopya (öncesi/sonrası karşılaştırma), JSON=dosya. Sınırlar yalnızca ROOT verilmediğinde denetlenir.
const { chromium } = require("playwright");
const { spawn } = require("node:child_process");
const fs = require("node:fs"), os = require("node:os"), net = require("node:net"), path = require("node:path"), assert = require("node:assert");

const PORT = +(process.env.PORT || 8126), root = process.env.ROOT || path.join(__dirname, ".."), bad = process.env.AG !== "iyi", SECS = +(process.env.SURE || 45);
const NET = bad ? { low: 20, jitter: 180, kbps: 4000, stall: 1500, every: 20_000 } : { low: 20, jitter: 8, kbps: 50_000, stall: 0, every: 1e9 }; // tek yön ms
const data = fs.mkdtempSync(path.join(os.tmpdir(), "scord-muzik-")), sleep = ms => new Promise(r => setTimeout(r, ms));
const env = { ...process.env, SCORD_DATABASE_FILE: path.join(data, "rooms.json") }; delete env.SCORD_DB; delete env.SCORD_UPLOADS;
const server = spawn(process.env.PYTHON || "python", ["-m", "uvicorn", "server:app", "--port", PORT, "--log-level", "warning"], { cwd: root, stdio: "inherit", env });

/** Sırayı bozmadan (TCP gibi) geciktiren, hızı sınırlayan, arada bütünüyle duran vekil. */
function proxy(port) {
  let free = 0; const born = Date.now() + Math.random() * 5000;
  const pipe = (from, to, down) => {
    let last = 0, waiting = 0, timer = 0, ended = false; const queue = [];
    const flush = () => {
      timer = 0;
      while (queue.length && queue[0].at <= Date.now()) { const { b } = queue.shift(); if (!to.destroyed) to.write(b); waiting -= b.length; }
      if (waiting < 65536) from.resume();
      if (queue.length) timer = setTimeout(flush, queue[0].at - Date.now() + 1); else if (ended) to.end();
    };
    from.on("data", b => {
      const now = Date.now(); let at = now + NET.low + Math.random() ** 2 * NET.jitter;
      if (down) { free = Math.max(free, now) + b.length * 8 / NET.kbps; at += free - now; }
      const phase = (at - born) % NET.every; if (phase > 0 && phase < NET.stall) at += NET.stall - phase;
      last = Math.max(last, at); queue.push({ at: last, b }); waiting += b.length; if (waiting > 131072) from.pause();
      if (!timer) flush();
    });
    from.on("close", () => { ended = true; if (!timer) flush(); }); from.on("error", () => {});
  };
  return net.createServer(c => { const s = net.connect(PORT, "127.0.0.1"); c.setNoDelay(); s.setNoDelay(); pipe(c, s, false); pipe(s, c, true); }).listen(port, "127.0.0.1");
}

const TAP = `registerProcessor("tap", class extends AudioWorkletProcessor { constructor() { super(); this.q = 0; } process([i]) { let p = 0; for (const v of i[0] || []) p = Math.max(p, Math.abs(v)); if (p < .001) this.q++; else { if (this.q * 128 / sampleRate > .01) this.port.postMessage(this.q * 128000 / sampleRate); this.q = 0; } return true; } })`;
/** Sayfaya girer: atlamaları, beklemeleri, hız değişimlerini ve kulağa giden sessizliği sayar. */
function spy() {
  const m = window.__m = { seek: 0, wait: 0, rate: 0, gaps: [], drift: [], ytSeek: 0, ytWait: 0, sil: 0, on: false, els: [] }; window.__reset = () => Object.assign(m, { seek: 0, wait: 0, rate: 0, gaps: [], drift: [], ytSeek: 0, ytWait: 0, on: true });
  const A = window.Audio;
  window.Audio = function (...a) {
    const el = new A(...a); m.els.push(el);
    el.addEventListener("seeking", () => m.on && m.seek++); el.addEventListener("waiting", () => m.on && m.wait++); el.addEventListener("ratechange", () => m.on && m.rate++);
    el.addEventListener("playing", async () => {
      if (el.__tap || !/uploads|blob:/.test(el.src)) return; el.__tap = true;
      const c = window.__tapCtx ||= new AudioContext(); c.__ready ||= c.audioWorklet.addModule(URL.createObjectURL(new Blob([window.__TAP], { type: "text/javascript" })));
      await c.ready; await c.__ready; const n = new AudioWorkletNode(c, "tap"), mute = new GainNode(c, { gain: 0 }); n.connect(mute).connect(c.destination);
      const s = el.captureStream(), join = () => s.getAudioTracks().forEach(t => c.createMediaStreamSource(new MediaStream([t])).connect(n)); s.onaddtrack = join; join();
      n.port.onmessage = e => m.on && m.gaps.push(Math.round(e.data));
    });
    return el;
  };
  // Ana iş parçacığı yükü: üç yüz ms'de bir 90 ms meşgul
  window.__load = () => setInterval(() => { const t = performance.now(); while (performance.now() - t < 90); }, 300);
  // Sahte YouTube: yükleme ve atlama gerçekteki gibi bekletir
  const Y = { ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3, CUED: 5 };
  class Player {
    constructor(el, o) { this.o = o; this.st = -1; this.pos = this.at = 0; this.len = 1000; (window.__yt ||= []).push(this); setTimeout(() => o.events.onReady({ target: this }), 300); }
    set(st) { this.pos = this.now(); this.at = performance.now(); this.st = st; this.o.events.onStateChange?.({ data: st }); }
    now() { return this.st === 1 ? this.pos + (performance.now() - this.at) / 1000 : this.pos; }
    hold(s) { clearTimeout(this.t); this.st = 3; this.pos = s; const d = 250 + Math.random() * 500; if (m.on) m.ytWait += d; this.t = setTimeout(() => this.set(1), d); }
    loadVideoById({ videoId, startSeconds }) { this.v = videoId; this.hold(startSeconds); }
    cueVideoById({ videoId, startSeconds }) { this.v = videoId; this.st = 5; this.pos = startSeconds; }
    playVideo() { if (this.st !== 1 && this.st !== 3) this.set(1); } pauseVideo() { clearTimeout(this.t); this.set(2); }
    seekTo(s) { if (m.on) m.ytSeek++; this.hold(s); }
    getCurrentTime() { return Math.max(0, this.now() - Math.random() * .06); } getPlayerState() { return this.st; } getDuration() { return this.v ? this.len : 0; } getVideoData() { return { video_id: this.v, title: "Sahte" }; }
    setVolume() {} mute() {} unMute() {} destroy() { this.st = -1; }
  }
  Object.defineProperty(window, "onYouTubeIframeAPIReady", { set(f) { window.YT = { Player, PlayerState: Y }; setTimeout(f, 50); } });
}
function wav(secs, hz, rate = 22050) {
  const b = Buffer.alloc(44 + secs * rate * 2); b.write("RIFF", 0); b.writeUInt32LE(b.length - 8, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(b.length - 44, 40);
  for (let i = 0; i < secs * rate; i++) b.writeInt16LE(Math.round(9000 * Math.sin(i / rate * hz * 2 * Math.PI)), 44 + i * 2);
  return b;
}
const pct = (l, q) => { const s = [...l].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * q))] : 0; };

(async () => {
  for (let i = 0; i < 50; i++) { try { if ((await fetch(`http://127.0.0.1:${PORT}/healthz`)).ok) break; } catch { await sleep(200); } }
  const browser = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required"] });
  const pages = [], links = [], errors = []; let room;
  for (const [i, n] of ["ada", "bora", "cem"].entries()) {
    links.push(proxy(PORT + 1 + i));
    const ctx = await browser.newContext({ bypassCSP: true, permissions: ["microphone"], viewport: { width: 1200, height: 800 } }), p = await ctx.newPage(); p.setDefaultTimeout(90_000); pages.push(p);
    p.on("pageerror", e => errors.push(`${n}: ${e.message}`)); if (process.env.DEBUG) { p.on("console", m => console.log(n, m.text())); p.on("pageerror", e => console.log(n, e.stack)); p.on("requestfailed", r => console.log(n, r.url())); setTimeout(() => p.screenshot({ path: process.env.DEBUG }), 8000); } await p.addInitScript(spy); await p.route(/youtube|ytimg/, r => r.fulfill({ contentType: "text/javascript", body: "" })); await p.addInitScript(t => { window.__TAP = t; }, TAP);
    p.api = (m, u, b) => p.evaluate(async ([m, u, b]) => (await fetch("/api" + u, { method: m, headers: { "Content-Type": "application/json" }, body: b && JSON.stringify(b) })).json(), [m, u, b]);
    p.mod = (f, fn, arg) => p.evaluate(`(async () => { const m = await import(document.querySelector("script[type=module]").src.replace("main.js", "") + ${JSON.stringify(f)}); return await (${fn})(m, ${JSON.stringify(arg)}); })()`);
    await p.goto(`http://127.0.0.1:${PORT + 1 + i}/`); await p.waitForSelector("form"); await p.api("POST", "/auth/register", { username: n, name: n, password: "parola1234" });
    await p.api("PATCH", "/me", { settings: { micChecked: true } }); await p.reload(); await p.waitForSelector(".rail");
    const s = await p.api("POST", i ? `/invites/${room.invite}` : "/servers", i ? {} : { name: "Gece", template: "arkadas" }); if (!i) room = { invite: s.invite, id: s.channels.find(c => c.kind === "voice").id };
  }
  await sleep(1000); for (const p of pages) { await p.mod("views/voice.js", (m, id) => m.joinVoice(id), room.id); } await sleep(2500);
  const up = async (hz, s) => { const r = await fetch(`http://127.0.0.1:${PORT}/api/uploads`, { method: "POST", headers: { "Content-Type": "audio/wav", "X-Filename": `ton-${hz}.wav`, Cookie: (await pages[0].context().cookies()).map(c => `${c.name}=${c.value}`).join("; ") }, body: wav(s, hz) }); return { kind: "file", id: (await r.json()).url.split("/").at(-1), title: `Ton ${hz}` }; };
  const half = Math.round(SECS / 2), files = [await up(300, half + 5), await up(440, SECS + 60)];
  for (const p of pages) { await p.evaluate(() => __load()); if (bad) await (await p.context().newCDPSession(p)).send("Emulation.setCPUThrottlingRate", { rate: 2 }); }
  const out = {};
  async function part(name, secs) {
    await sleep(name === "yt" ? 12_000 : 6000); await Promise.all(pages.map(p => p.evaluate(() => __reset())));
    const end = Date.now() + secs * 1000; let k = 0;
    while (Date.now() < end) {
      if (k++ % 8 === 0) pages[2].mod("music.js", m => m.act("vote", { key: m.M.state?.current.key })).catch(() => {}); // odada hareket: her oy herkese durum yollar
      await Promise.all(pages.map(p => p.mod("music.js", m => { // dinleyiciler aynı makinede: gerçek sapma ortak saatle ölçülür
        const s = m.M.state; if (!s?.playing) return; const el = __m.els.find(e => e.src && !e.paused && /uploads|blob:/.test(e.src)), y = window.__yt?.at(-1), t = s.current.kind === "yt" ? y?.now() : el?.currentTime, want = s.pos + (Date.now() - s.at) / 1000;
        if (t !== undefined && want > 3 && (!s.current.length || want < s.current.length - 1)) __m.drift.push(Math.abs(t - want) * 1000);
      }).catch(() => {}))); await sleep(450);
    }
    const r = await Promise.all(pages.map(p => p.evaluate(() => { __m.on = false; return __m; }).then(m => m))).then(l => l.map(({ els, ...m }) => m)), sum = k => Math.round(r.reduce((n, m) => n + m[k], 0)), gaps = r.flatMap(m => m.gaps), drift = r.flatMap(m => m.drift), min = secs * pages.length / 60;
    const per = v => +(v / min).toFixed(1);
    out[name] = name === "yt" ? { "atlama/dk": per(sum("ytSeek")), "bekletme ms/dk": per(sum("ytWait")) } : { "atlama/dk": per(sum("seek")), "takılma/dk": per(sum("wait")), "hız değişimi/dk": per(sum("rate")), "sessizlik/dk": per(gaps.length), "sessiz ms/dk": per(gaps.reduce((a, b) => a + b, 0)), "en uzun ms": Math.max(0, ...gaps) };
    Object.assign(out[name], { "sapma ort. ms": Math.round(pct(drift, .5)), "sapma p95 ms": Math.round(pct(drift, .95)), örnek: drift.length });
    console.log(name.padEnd(7), JSON.stringify(out[name]));
  }
  await pages[0].mod("music.js", (m, f) => m.addItems(f), files); await part("dosya", SECS);
  await pages[0].mod("music.js", m => m.act("stop")); await sleep(1000);
  await pages[0].mod("music.js", m => m.addItems([{ kind: "yt", id: "aqz-KE-bpKQ" }])); await part("yt", SECS);
  if (process.env.JSON) fs.writeFileSync(process.env.JSON, JSON.stringify(out, null, 1));
  assert.deepEqual(errors, []);
  if (!process.env.ROOT) {
    const d = out.dosya, y = out.yt, most = bad ? 400 : 150;
    assert(d["örnek"] > 50 && y["örnek"] > 50, "ölçüm alınamadı");
    assert(d["atlama/dk"] <= 2 && y["atlama/dk"] <= 2, "gereksiz atlama"); assert(d["sessiz ms/dk"] <= (bad ? 1500 : 800), "sessizlik"); assert(d["sapma p95 ms"] <= most && y["sapma p95 ms"] <= most + 150, "dinleyiciler ayrı düştü");
  }
  await browser.close(); links.forEach(l => l.close());
})().catch(e => { console.error(e); process.exitCode = 1; }).finally(async () => { server.kill(); await sleep(400); fs.rmSync(data, { recursive: true, force: true }); process.exit(); });
