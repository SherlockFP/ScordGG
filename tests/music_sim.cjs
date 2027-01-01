// Müzik botu kötü ağda takılıyor mu, sanal saatle: node tests/music_sim.cjs   (playwright gerekir, ~20 sn)
// Gerçek arayüz kodu; sahte bağlantı (40-400 ms oynayan ping, duraklayan indirme), sahte ses öğesi ve sahte YouTube. Saat sanal olduğu için makinenin yükü sonucu değiştirmez.
// ROOT=başka kopya: öncesiyle karşılaştırır, sınırları denetlemez. Gerçek ses ve üç tarayıcıyla: tests/music_sync.cjs
const { chromium } = require("playwright");
const { spawn } = require("node:child_process");
const fs = require("node:fs"), os = require("node:os"), path = require("node:path"), assert = require("node:assert");

const PORT = process.env.PORT || 8127, root = process.env.ROOT || path.join(__dirname, ".."), MIN = +(process.env.DK || 6);
const data = fs.mkdtempSync(path.join(os.tmpdir(), "scord-sim-")), env = { ...process.env, SCORD_DATABASE_FILE: path.join(data, "rooms.json") }; delete env.SCORD_DB; delete env.SCORD_UPLOADS;
const server = spawn(process.env.PYTHON || "python", ["-m", "uvicorn", "server:app", "--port", PORT, "--log-level", "warning"], { cwd: root, stdio: "inherit", env });

/** Sanal saat: zamanlayıcılar sırayla, aralarında bekleyen sözler bitirilerek çalışır. */
function virtual() {
  let now = 1.8e12, n = 0; const zero = now, jobs = new Map(), D = Date;
  window.Date = class extends D { constructor(...a) { super(...(a.length ? a : [now])); } static now() { return now; } };
  performance.now = () => now - zero;
  const put = (f, ms, every, a) => { jobs.set(++n, { at: now + Math.max(0, +ms || 0), every: every && Math.max(1, +ms || 0), f: () => f(...a) }); return n; };
  window.setTimeout = (f, ms, ...a) => put(f, ms, false, a); window.setInterval = (f, ms, ...a) => put(f, ms, true, a);
  window.clearTimeout = window.clearInterval = id => jobs.delete(id);
  window.__run = async ms => {
    const end = now + ms;
    for (;;) {
      let id = 0, j = null; for (const [k, v] of jobs) if (v.at <= end && (!j || v.at < j.at)) { id = k; j = v; }
      if (!j) break;
      now = Math.max(now, j.at); if (j.every) j.at = now + j.every; else jobs.delete(id);
      j.f(); for (let i = 0; i < 4; i++) await null;
    }
    now = end;
  };
}
function fake(NET) {
  let seed = NET.seed; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647, lag = () => NET.low + rnd() ** 2 * NET.jitter + (rnd() < NET.spike ? 200 + rnd() * 500 : 0); // spike: zayıf sunucunun işlemcisi kısılınca paket bekler
  const m = window.__m = { seek: 0, wait: 0, rate: 0, silent: 0, longest: 0, drift: [], on: false }, sim = window.__sim = { state: null, stalled: t => t % NET.every < NET.stall };
  let last = 0; // TCP sırası: geciken paket arkasındakini de bekletir
  const down = d => { const at = last = Math.max(last, Date.now() + lag()); setTimeout(() => sim.ws?.onmessage?.({ data: JSON.stringify(d) }), at - Date.now()); };
  sim.push = () => down({ t: "music", d: { channel_id: 5, state: sim.state, now: Date.now() } });
  window.WebSocket = class {
    constructor() { sim.ws = this; this.readyState = 1; setTimeout(() => down({ t: "ready", d: { config: { ice: [], max_upload: 25e6 }, me: { id: 1, name: "Ada", username: "ada", status: "online", accent: "#888888", custom: { emoji: "", text: "" }, settings: {} }, servers: [], dms: [], streaks: [], relations: [], voice: {}, music: {}, calls: [], unseen: 0, saved: [], reminders: [], scheduled: [], drafts: [] } }), 50); }
    send(raw) { const { t, d } = JSON.parse(raw); if (t === "ping") setTimeout(() => down({ t: "pong", d: typeof d === "object" ? { ...d, now: Date.now() } : d }), lag()); }
    close() {}
  };
  const gap = ms => { if (m.on) { m.silent += ms; cur += ms; m.longest = Math.max(m.longest, cur); } }; let cur = 0;
  /** Ses öğesi: indirilen kısmı, atlama ve bekleme süresi, hızı olan saat. */
  window.Audio = class extends EventTarget {
    constructor() { super(); sim.audio = this; this._ = { t: 0, have: 0, rate: 1, hold: 0, src: "" }; this.paused = true; this.readyState = 0; this.ended = this.seeking = false; setInterval(() => this.step(), 10); }
    fire(n) { this[`on${n}`]?.({}); this.dispatchEvent(new Event(n)); }
    get src() { return this._.src; } set src(v) { Object.assign(this._, { src: v, t: 0, have: v.startsWith("blob:") ? 1e9 : 0, hold: v.startsWith("blob:") ? 20 : 2 * lag() }); this.readyState = 0; this.paused = true; this.ended = false; }
    removeAttribute() { this._.src = ""; } load() {}
    get duration() { return this.readyState ? 200 : NaN; }
    get buffered() { const e = Math.min(200, this._.have); return { length: e > this._.t ? 1 : 0, start: () => 0, end: () => e }; }
    get currentTime() { return this._.t; }
    set currentTime(v) { const s = this._; s.t = v; if (!this.paused && m.on) m.seek++; this.seeking = true; this.ended = false; s.hold = v <= s.have ? 40 : 2 * lag() + 40; if (v > s.have) s.have = v; this.readyState = 1; }
    get playbackRate() { return this._.rate; } set playbackRate(v) { if (v !== this._.rate) { this._.rate = v; if (m.on) m.rate++; } }
    play() { this.paused = false; return Promise.resolve(); } pause() { this.paused = true; }
    step() {
      const s = this._; if (!s.src) return;
      if (!sim.stalled(Date.now()) && s.have < Math.min(200, s.t + NET.ahead)) s.have += .01 * NET.speed;
      if (s.hold > 0) { s.hold -= 10; if (s.hold <= 0) { if (!this.readyState) { this.readyState = 1; this.fire("loadedmetadata"); } } else if (!this.paused && !this.ended) gap(10); return; }
      if (this.readyState < 3) { if (s.have > s.t + .3) { this.seeking = false; this.readyState = 4; this.fire("canplay"); this.fire("playing"); } else if (!this.paused) gap(10); return; }
      if (this.paused || this.ended) return;
      if (s.t >= 200) { this.ended = this.paused = true; return this.fire("ended"); }
      if (s.have < s.t + .01) { this.readyState = 2; if (m.on) m.wait++; this.fire("waiting"); return gap(10); }
      s.t += .01 * s.rate; cur = 0;
    }
  };
  const Y = { ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3, CUED: 5 };
  class Player {
    constructor(el, o) { this.o = o; this.st = -1; this.pos = this.at = 0; sim.yt = this; setTimeout(() => o.events.onReady({ target: this }), 300); }
    set(st) { this.pos = this.now(); this.at = Date.now(); this.st = st; this.o.events.onStateChange?.({ data: st }); }
    now() { return this.st === 1 ? this.pos + (Date.now() - this.at) / 1000 : this.pos; }
    hold(s) { clearTimeout(this.t); this.st = 3; this.pos = s; const d = 250 + rnd() * 500; if (m.on) { m.silent += d; m.longest = Math.max(m.longest, d); } this.t = setTimeout(() => this.set(1), d); }
    loadVideoById({ videoId, startSeconds }) { this.v = videoId; this.hold(startSeconds); } cueVideoById({ videoId, startSeconds }) { this.v = videoId; this.st = 5; this.pos = startSeconds; }
    playVideo() { if (this.st !== 1 && this.st !== 3) this.set(1); } pauseVideo() { clearTimeout(this.t); this.set(2); } seekTo(s) { if (m.on) m.seek++; this.hold(s); }
    getCurrentTime() { return Math.max(0, this.now() - rnd() * .06); } getPlayerState() { return this.st; } getDuration() { return this.v ? 3000 : 0; } getVideoData() { return { video_id: this.v, title: "Sahte" }; } setVolume() {} mute() {} unMute() {} destroy() {}
  }
  Object.defineProperty(window, "onYouTubeIframeAPIReady", { set(f) { window.YT = { Player, PlayerState: Y }; setTimeout(f, 50); } });
  const real = window.fetch; window.fetch = (u, o) => String(u).startsWith("/uploads/") ? new Promise(r => setTimeout(() => r(new Response(new Blob(["x"]))), 8000)) : real(u, o);
  const track = (n, kind) => ({ key: n, kind, id: kind === "yt" ? "aqz-KE-bpKQ" : `sarki-${n}.mp3`, title: `Şarkı ${n}`, artist: "", length: kind === "yt" ? 3000 : 200, by: { id: 2, name: "Bora" } });
  let key = 0;
  sim.start = kind => { clearInterval(sim.t); sim.state = { current: track(++key, kind), queue: [track(key + 1, kind)], past: [], playing: true, pos: 0, at: Date.now() + NET.lead, repeat: "off", dj: false, host: 2, votes: [], need: 2 }; sim.push(); let n = 0;
    sim.t = setInterval(() => { // her 4 sn'de bir oy ya da sıraya ekleme; parça bitince sıradaki
      const s = sim.state; if (s.current.length < (Date.now() - s.at) / 1000) { Object.assign(s, { current: s.queue[0], queue: [track(++key + 1, kind)], at: Date.now() + NET.lead }); return sim.push(); }
      const d = (kind === "yt" ? sim.yt?.now() : sim.audio?.currentTime) - (Date.now() - s.at) / 1000, at = (Date.now() - s.at) / 1000; if (m.on && at > 3 && at < s.current.length - 1) m.drift.push(Math.abs(d) * 1000);
      if (++n % 40 === 0) { s.votes = s.votes.length ? [] : [2]; sim.push(); }
    }, 100); };
}
const pct = (l, q) => { const s = [...l].sort((a, b) => a - b); return s.length ? Math.round(s[Math.min(s.length - 1, Math.floor(s.length * q))]) : NaN; };

(async () => {
  for (let i = 0; i < 50; i++) { try { if ((await fetch(`http://127.0.0.1:${PORT}/healthz`)).ok) break; } catch { await new Promise(r => setTimeout(r, 200)); } }
  const lead = process.env.ROOT && !fs.existsSync(path.join(root, "static/js/sync.js")) ? 0 : 400; // sunucunun LEAD değeri
  const browser = await chromium.launch(), table = [];
  for (const [name, NET] of Object.entries({
    iyi: { seed: 7, spike: 0, low: 20, jitter: 15, every: 1e12, stall: 0, speed: 20, ahead: 120, lead },
    oynak: { seed: 11, spike: .08, low: 20, jitter: 180, every: 1e12, stall: 0, speed: 10, ahead: 60, lead },
    duraklayan: { seed: 5, spike: .08, low: 20, jitter: 180, every: 45_000, stall: 9000, speed: 1.6, ahead: 8, lead },
  })) {
    const page = await (await browser.newContext()).newPage(), errors = []; page.on("pageerror", e => errors.push(e.message));
    await page.addInitScript(virtual); await page.addInitScript(fake, NET); await page.route(/iframe_api|ytimg/, r => r.fulfill({ contentType: "text/javascript", body: "" }));
    const run = ms => page.evaluate(ms => __run(ms), ms);
    await page.goto(`http://127.0.0.1:${PORT}/`); for (let i = 0; i < 20; i++) { await run(200); await new Promise(r => setTimeout(r, 50)); } await page.waitForSelector(".rail");
    await page.evaluate(async () => { (await import(document.querySelector("script[type=module]").src.replace("main.js", "voice/engine.js"))).V.channelId = 5; });
    for (const kind of ["file", "yt"]) {
      await page.evaluate(k => __sim.start(k), kind); for (let i = 0; i < 20; i++) await run(1000);
      await page.evaluate(() => Object.assign(__m, { seek: 0, wait: 0, rate: 0, silent: 0, longest: 0, drift: [], on: true }));
      for (let i = 0; i < MIN * 6; i++) await run(10_000);
      const m = await page.evaluate(() => { __m.on = false; return __m; });
      if (!process.env.ROOT) {
        // Sıradaki dosya önceden inmiştir; sarma, durdurma ve sürdürme hemen uygulanır
        if (kind === "file") assert(await page.evaluate(() => __sim.audio.src.startsWith("blob:")), "sıradaki parça önceden indirilmedi");
        const at = () => page.evaluate(k => k === "yt" ? __sim.yt.now() : __sim.audio.currentTime, kind), put = x => page.evaluate(x => { Object.assign(__sim.state, x, { at: Date.now() }); __sim.push(); }, x);
        await put({ pos: 100 }); await run(3000); assert(Math.abs(await at() - 103) < .4, `${kind}: sarma ${await at()}`);
        await put({ pos: 103, playing: false }); await run(3000); assert(Math.abs(await at() - 103) < .4, `${kind}: durdurma ${await at()}`);
        await put({ playing: true }); await run(3000); assert(Math.abs(await at() - 106) < .4, `${kind}: sürdürme ${await at()}`);
        // Yalnızca kendinde durdurup açan, eski yerden çalmaz
        const hush = v => page.evaluate(async v => (await import(document.querySelector("script[type=module]").src.replace("main.js", "music.js"))).hush(v), v), want = () => page.evaluate(() => __sim.state.pos + (Date.now() - __sim.state.at) / 1000);
        await hush(true); await run(20_000); await hush(false); await run(1200); assert(Math.abs(await at() - await want()) < .8, `${kind}: kendinde açma ${await at()} / ${await want()}`);
      }
      table.push({ ağ: name, tür: kind === "yt" ? "YouTube" : "dosya", "atlama/dk": +(m.seek / MIN).toFixed(2), "hız değişimi/dk": +(m.rate / MIN).toFixed(1), "ağ duraklaması": m.wait, "sessiz ms/dk": Math.round(m.silent / MIN), "en uzun ms": Math.round(m.longest), "sapma ort.": pct(m.drift, .5), "p95": pct(m.drift, .95) });
    }
    assert.deepEqual(errors, []); await page.context().close();
  }
  console.table(table);
  if (!process.env.ROOT) for (const r of table) {
    assert(r["p95"] >= 0, "ölçüm alınamadı");
    if (r.ağ !== "duraklayan") { assert(r["atlama/dk"] <= .5, `${r.ağ} ${r.tür}: gereksiz atlama`); assert(r["p95"] <= (r.tür === "dosya" ? 100 : 300), `${r.ağ} ${r.tür}: dinleyiciler ayrı düştü`); }
  }
  await browser.close();
})().catch(e => { console.error(e); process.exitCode = 1; }).finally(() => { server.kill(); setTimeout(() => { fs.rmSync(data, { recursive: true, force: true }); process.exit(); }, 300); });
