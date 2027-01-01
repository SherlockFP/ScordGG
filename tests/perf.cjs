// Hız ölçümü: node tests/perf.cjs   (playwright gerekir; ~35 sn). Ağır örnek veriyle temel sayıları yazdırır.
// ARAYUZ=sokak ikinci arayüzü ölçer (klasikle dönüşümlü çalıştırın). CPU=6 yavaşlatma katı, ONLY=kaydir,tepsi yalnızca o adımlar, LONG=1 200 kanal değişiminde bellek, JSON=dosya sonuçları yazar.
const { chromium } = require("playwright");
const { spawn, execFileSync } = require("node:child_process");
const fs = require("node:fs"), os = require("node:os"), path = require("node:path");

const PORT = process.env.PORT || 8124, URL = `http://127.0.0.1:${PORT}`, CPU = +(process.env.CPU || 4), only = process.env.ONLY?.split(",");
const root = process.env.ROOT || path.join(__dirname, ".."), data = fs.mkdtempSync(path.join(os.tmpdir(), "scord-perf-")), py = process.env.PYTHON || "python";
const env = { ...process.env, SCORD_DATABASE_FILE: path.join(data, "rooms.json"), SCORD_DB: "", SCORD_UPLOADS: "" }; delete env.SCORD_DB; delete env.SCORD_UPLOADS;
const ids = JSON.parse(execFileSync(py, [path.join(__dirname, "perf_seed.py")], { cwd: root, env: { ...env, PYTHONPATH: root } }));
const server = spawn(py, ["-m", "uvicorn", "server:app", "--port", PORT, "--log-level", "warning"], { cwd: root, stdio: "inherit", env });
const out = {}, errors = [], sleep = ms => new Promise(r => setTimeout(r, ms));
const pct = (list, q) => { const s = [...list].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * q))] : 0; };

(async () => {
  for (let i = 0; i < 50; i++) { try { if ((await fetch(`${URL}/healthz`)).ok) break; } catch { await sleep(200); } }
  const browser = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required", "--enable-precise-memory-info", "--js-flags=--expose-gc"] });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 860 }, permissions: ["microphone", "camera"] });
  await ctx.addCookies([{ name: "scord_session", value: ids.token, url: URL }]);
  await ctx.route(/ytimg|youtube/, r => r.abort());
  if (process.env.ARAYUZ) await ctx.addInitScript(v => { localStorage.scord_arayuz = v; }, process.env.ARAYUZ);
  await ctx.addInitScript(() => {
    const WS = window.WebSocket; // sunucu olayı taklidi: __push("message", …) gerçek işleme yolundan geçer
    window.WebSocket = class extends WS { constructor(...a) { super(...a); window.__push = (t, d) => this.onmessage?.({ data: JSON.stringify({ t, d }) }); } };
    window.__loaf = []; window.__ev = []; window.__cls = 0;
    const watch = (type, fn, o) => { try { new PerformanceObserver(l => l.getEntries().forEach(fn)).observe({ type, buffered: true, ...o }); } catch { /* desteklemiyor */ } };
    watch("long-animation-frame", e => __loaf.push(e.blockingDuration)); watch("event", e => __ev.push([e.name, e.duration]), { durationThreshold: 16 }); watch("layout-shift", e => { if (!e.hadRecentInput) window.__cls += e.value; });
    navigator.mediaDevices.getDisplayMedia = async () => { const c = Object.assign(document.createElement("canvas"), { width: 320, height: 180 }), g = c.getContext("2d"), s = c.captureStream(15); let n = 0; const t = setInterval(() => { if (s.getTracks()[0].readyState === "ended") return clearInterval(t); g.fillStyle = `hsl(${n++ % 360} 60% 40%)`; g.fillRect(0, 0, 320, 180); }, 66); return s; };
    window.__frames = () => { const list = []; let last = 0, on = true; const f = t => { if (last) list.push(t - last); last = t; if (on) requestAnimationFrame(f); }; requestAnimationFrame(f); return () => { on = false; return list; }; };
    /** fn'i çalıştırır, koşul sağlanıp ekrana çizilene kadar geçen süre */
    window.__until = (fn, ok) => new Promise(res => { const t = performance.now(), look = () => ok() ? requestAnimationFrame(() => setTimeout(() => res(performance.now() - t))) : performance.now() - t > 8000 ? res(NaN) : requestAnimationFrame(look); fn(); look(); });
  });
  const page = await ctx.newPage(), cdp = await ctx.newCDPSession(page), top = await browser.newBrowserCDPSession();
  page.on("pageerror", e => errors.push(e.message));
  await cdp.send("Performance.enable"); await cdp.send("Emulation.setCPUThrottlingRate", { rate: CPU });
  const metrics = async () => Object.fromEntries((await cdp.send("Performance.getMetrics")).metrics.map(m => [m.name, m.value]));
  const cpu = async () => (await top.send("SystemInfo.getProcessInfo")).processInfo.filter(p => ["renderer", "GPU"].includes(p.type)).reduce((n, p) => n + p.cpuTime, 0);
  /** Süre boyunca: kare hızı, en kötü kareler, ana iş parçacığı yükü (gerçek saniyenin yüzdesi), tarayıcının toplam işlemci yükü. */
  async function run(name, fn, frames = true) {
    if (only && !only.includes(name)) return;
    await page.evaluate(f => { __loaf.length = __ev.length = 0; window.__cls = 0; if (f) window.__stop = __frames(); }, frames);
    const a = await metrics(), c = await cpu(), extra = await fn() || {}, b = await metrics(), d = await cpu(), s = b.Timestamp - a.Timestamp, share = k => +((b[k] - a[k]) / s * 100).toFixed(1);
    const r = await page.evaluate(f => ({ list: f ? __stop() : [], block: Math.round(__loaf.reduce((n, x) => n + x, 0)), ev: __ev.map(e => e[1]), cls: +window.__cls.toFixed(3) }), frames);
    out[name] = { ...(frames && { fps: Math.round(r.list.length / (r.list.reduce((n, x) => n + x, 0) / 1000)), p95: Math.round(pct(r.list, .95)), worst: Math.round(Math.max(0, ...r.list)) }), block: r.block, main: share("TaskDuration"), script: share("ScriptDuration"), style: share("RecalcStyleDuration"), layout: share("LayoutDuration"), cpu: Math.round((d - c) / s * 100), cls: r.cls, ...extra };
    if (process.env.DEBUG) console.log(await page.evaluate(() => document.getAnimations().map(a => `${a.animationName || a.transitionProperty} ${a.effect.target.className?.baseVal ?? a.effect.target.className} ${a.playState}`)));
    console.log(name.padEnd(12), Object.entries(out[name]).map(([k, v]) => `${k} ${typeof v === "number" ? Math.round(v * 10) / 10 : v}`).join("  "));
  }
  const go = (id, ready = ".msg") => page.evaluate(([id, sel]) => __until(() => { document.querySelector(".view")?.setAttribute("data-old", ""); location.hash = `#/k/${id}`; }, () => document.querySelector(`.view:not([data-old]) ${sel}`)), [id, ready]);
  const open = (act, sel) => page.evaluate(([act, sel]) => __until(() => { const el = document.querySelector(act); el.dispatchEvent(new MouseEvent(act.includes("last-child") && !act.includes("avatar") ? "contextmenu" : "click", { bubbles: true, cancelable: true, clientX: 500, clientY: 300 })); }, () => document.querySelector(sel)), [act, sel]);

  // ── Açılış ──
  const t = Date.now();
  await page.goto(`${URL}/#/k/${ids.big}`); await page.waitForSelector(".chat-scroll .msg", { timeout: 30000 });
  const first = Date.now() - t, js = await page.evaluate(() => { const r = performance.getEntriesByType("resource").filter(r => /\.js$/.test(r.name)); return { modul: r.length, "js KB": Math.round(r.reduce((n, r) => n + r.encodedBodySize, 0) / 1024) }; }); await sleep(1500);
  out.acilis = { "mesajlar ms": first, ...(await page.evaluate(() => ({ "ilk boya ms": Math.round(performance.getEntriesByName("first-contentful-paint")[0]?.startTime || 0), "engelleme ms": Math.round(__loaf.reduce((n, x) => n + x, 0)), dom: document.querySelectorAll("*").length }))), ...js };
  console.log("acilis".padEnd(12), JSON.stringify(out.acilis));
  await page.evaluate(async () => { const url = n => [...document.querySelectorAll('link[rel="modulepreload"]')].find(l => l.href.endsWith(n))?.href || new window.URL(n, document.querySelector("script[type=module]").src.replace(/js\/main\.js$/, "")).href;
    window.St = await import(url("js/store.js")); window.Vo = await import(url("js/views/voice.js")); window.En = await import(url("js/voice/engine.js")); });

  await run("gecis", async () => { const soguk = [], sicak = []; for (let k = 0; k < 5; k++) soguk.push(await go(ids.other + k)); for (const k of [0, 1, 2, 0, 1]) sicak.push(await go(ids.other + k)); return { "soguk ms": pct(soguk, .5), "sicak ms": pct(sicak, .5) }; });
  await go(ids.big); await sleep(600);
  const scroll = dir => page.evaluate(async dir => { const el = document.querySelector(".chat-scroll"); for (let i = 0; i < 110; i++) { el.scrollTop += dir * 70; await new Promise(requestAnimationFrame); } }, dir);
  await run("kaydirUst", () => scroll(-1)); await run("kaydirAlt", () => scroll(1));
  await page.evaluate(() => { const e = document.querySelector(".chat-scroll"); e.scrollTop = e.scrollHeight; }); await sleep(300);
  await run("acilir", async () => {
    const r = {}; for (const [n, act, sel] of [["menu", ".msgs > .msg:last-child", ".popover .menu"], ["emoji", ".composer [aria-label^='Emoji'], .composer .send-slot ~ button", ".ep-grid"], ["profil", ".msgs .msg:last-child .msg-avatar", ".popover [class*=profile], .popover .pc, .popover"], ["ayarlar", ".me-row [aria-label=Ayarlar]", ".set-card"]]) {
      if (n === "emoji") { const b = await page.evaluate(() => { const b = [...document.querySelectorAll(".composer button")].find(b => /emoji/i.test(b.getAttribute("aria-label") || "")); b?.setAttribute("data-emo", ""); return !!b; }); if (!b) continue; r["emoji ms"] = await open("[data-emo]", ".ep-cell"); } else r[`${n} ms`] = await open(act, sel);
      await sleep(250); await page.keyboard.press("Escape"); await sleep(350); }
    return r; });
  await run("yazma", async () => { await page.click(".composer-input"); await page.keyboard.type("merhaba bugün akşam oyun oynayalım mı", { delay: 40 }); const ev = await page.evaluate(() => __ev.filter(e => /^key|input/.test(e[0])).map(e => e[1])); await page.fill(".composer-input", ""); return { "tus p95 ms": pct(ev, .95) }; });
  const burst = (n, gap, make) => page.evaluate(async ([n, gap, src, ids]) => { const make = eval(src); for (let i = 0; i < n; i++) { const [t, d] = make(i, ids); __push(t, d); await new Promise(r => setTimeout(r, gap)); } }, [n, gap, `(${make})`, ids]);
  await run("mesaj20", () => burst(40, 50, (i, ids) => ["message", { message: { id: 9e13 + ids.big % 1e12 * 9 + i + (window.__n = (window.__n || 0) + 1), channel_id: ids.big, author: St.user(1001 + i % 9), content: `Hızlı mesaj ${i} **kalın** :) `, kind: "text", reply_to: null, thread_id: null, thread: null, attachments: [], meta: {}, reactions: [], edited_at: null, pinned: false, created_at: Date.now() }, server_id: ids.server }]));
  await run("durum100", () => burst(150, 10, i => ["user_update", { ...St.user(1001 + i * 7 % 1900), status: ["online", "idle", "dnd", "offline"][i % 4] }]));
  await run("baskaKanal", () => burst(50, 100, (i, ids) => ["message", { message: { id: 9e13 + ids.big % 1e12 * 9 + i + (window.__n = (window.__n || 0) + 1), channel_id: ids.other + i % 5, author: St.user(1001 + i % 9), content: "başka kanal", kind: "text", reply_to: null, thread_id: null, thread: null, attachments: [], meta: {}, reactions: [], edited_at: null, pinned: false, created_at: Date.now() }, server_id: ids.server }]));
  if (process.env.ARAYUZ === "sokak") await run("sokakAc", async () => { const ms = []; for (let i = 0; i < 3; i++) { ms.push(await page.evaluate(() => __until(() => document.querySelector(".go-out").click(), () => document.querySelector(".sokak-view .block .side-link")))); await sleep(400); await page.keyboard.press("Escape"); await sleep(400); } return { "ilk ms": ms[0], "sonra ms": Math.max(...ms.slice(1)), "bant dugum": await page.evaluate(() => document.querySelectorAll(".band *, .pavement *").length) }; });

  // ── Ses odası: 5 kişi, yayın, müzik ──
  await go(ids.voice, ".voice-stage"); await page.evaluate(async ids => {
    await Vo.joinVoice(ids.voice); await new Promise(r => setTimeout(r, 700)); await En.startScreen();
    const st = u => ({ user: St.user(u), muted: false, deaf: false, video: false, screen: u === 1000, force_muted: false });
    __push("voice", { channel_id: ids.voice, states: [1000, 1001, 1002, 1003, 1004].map(st) });
    __push("music", { channel_id: ids.voice, now: Date.now(), state: { current: { key: 1, kind: "file", id: "perf-sarki.wav", title: "Deneme şarkısı", artist: "Biri", length: 20, by: St.user(1001) }, queue: [], playing: true, pos: 0, at: Date.now(), host: 1000, votes: [], need: 1, repeat: "one", dj: false } });
    window.__talk = setInterval(() => { const id = 1001 + Math.floor(Math.random() * 4); St.emit("voice:level", { userId: id, speaking: Math.random() > .4 }); }, 45);
  }, ids); await sleep(900);
  await run("ses", () => sleep(2000));
  await go(ids.big); await sleep(500); await run("sesSohbet", () => sleep(2000));
  await page.evaluate(() => clearInterval(__talk)); await page.evaluate(() => Vo.leaveVoice()); await sleep(1200);

  // ── Boşta ── kare sayacı ve yavaşlatma kapalıdır: ikisi de kendi başına işlemci harcar
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
  await run("bosta", () => sleep(2000), false);
  await page.evaluate(() => { document.hasFocus = () => false; dispatchEvent(new Event("blur")); }); await sleep(200);
  await run("arkada", () => sleep(2000), false);
  await page.evaluate(() => dispatchEvent(new Event("focus")));

  if (process.env.LONG) {
    const heap = async () => { await page.evaluate(() => { gc(); gc(); }); const m = await metrics(); return { MB: +(m.JSHeapUsedSize / 1048576).toFixed(1), dugum: m.Nodes, dinleyici: m.JSEventListeners }; };
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 }); for (let i = 0; i < 20; i++) await go(ids.other + i % 6);
    const a = await heap(); for (let i = 0; i < 200; i++) await go(ids.other + i % 6); out.bellek = { once: a, sonra: await heap() }; console.log("bellek      ", JSON.stringify(out.bellek));
  }
  if (process.env.JSON) fs.writeFileSync(process.env.JSON, JSON.stringify(out, null, 1));
  if (errors.length) { console.log("Sayfa hataları:", [...new Set(errors)]); process.exitCode = 1; }
  await browser.close();
})().catch(e => { console.error(e); process.exitCode = 1; }).finally(async () => { server.kill(); await sleep(300); fs.rmSync(data, { recursive: true, force: true }); process.exit(); });
