// Uçtan uca deneme (Linux): PYTHON=python xvfb-run -a -s "-screen 0 1600x1000x24" node uctan.cjs [görüntü klasörü]   (playwright gerekir)
const { _electron, chromium } = require("playwright"), { spawn } = require("node:child_process"), http = require("node:http");
const fs = require("node:fs"), os = require("node:os"), path = require("node:path"), assert = require("node:assert");

const PORT = process.env.PORT || 8531, URL = `http://127.0.0.1:${PORT}`, shots = process.argv[2], root = path.join(__dirname, ".."), data = fs.mkdtempSync(path.join(os.tmpdir(), "scord-masaustu-"));
const serve = () => spawn(process.env.PYTHON || "python", ["-m", "uvicorn", "server:app", "--port", PORT, "--log-level", "warning"], { cwd: root, stdio: "inherit", env: { ...process.env, SCORD_DATABASE_FILE: path.join(data, "rooms.json") } });
const step = async (name, fn) => { await fn(); console.log("✓", name); }, sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, what, ms = 60_000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(250)) { const v = await fn(); if (v) return v; } throw new Error(`Beklenen olmadı: ${what}`); };
const start = () => _electron.launch({ executablePath: require("electron"), args: [__dirname, "--no-sandbox", "--use-fake-device-for-media-stream", `--user-data-dir=${path.join(data, "profil")}`, ...(shots ? ["--force-device-scale-factor=2"] : [])], env: { ...process.env, NODE_OPTIONS: "", SCORD_ADRES: URL }, timeout: 90_000 });
let server, app, browser, trap;

(async () => {
  app = await start(); let p = await app.firstWindow(); p.setDefaultTimeout(30_000);
  await app.evaluate(({ shell }) => { global.opened = []; shell.openExternal = u => { global.opened.push(u); return Promise.resolve(); }; });
  const opened = () => app.evaluate(() => global.opened), errors = []; p.on("pageerror", e => errors.push(e.message));

  await step("site kapalıyken bekleme sayfası gelir, köprü orada yoktur", async () => {
    await p.locator("h1", { hasText: "SCORD uyanıyor" }).waitFor(); assert.equal(await p.evaluate(() => typeof scordDesktop), "undefined");
    if (shots) await p.screenshot({ path: path.join(shots, "masaustu-uyaniyor.png") });
  });
  await step("site uyanınca kendiliğinden açılır", async () => { server = serve(); await p.waitForSelector("form", { timeout: 90_000 }); assert(p.url().startsWith(URL)); });
  await step("köprü küçük ve yalıtılmış", async () => {
    assert.deepEqual(await p.evaluate(() => [typeof require, typeof process, Object.keys(scordDesktop).sort().join()]), ["undefined", "undefined", "badge,choose,hotkeys,onHotkey,platform,settings,show,sources,version"]);
  });
  await step("tıklama olmadan kaynak ve ekran verilmez", async () => {
    const said = p.waitForEvent("console", m => m.text().startsWith("sonuç:")); // evaluate dokunuş sayılır: etkisi geçtikten sonra denenir
    await p.evaluate(() => { setTimeout(async () => { const r = []; for (const f of [() => scordDesktop.sources(), () => scordDesktop.choose("screen:0:0", false), () => navigator.mediaDevices.getDisplayMedia({ video: true })]) r.push(await f().then(() => "verildi", e => e.name)); console.log("sonuç:" + r); }, 7000); });
    const no = (await said).text().slice(6).split(","); assert.equal(no.length, 3);
    assert(!no.includes("verildi"), no.join());
  });

  const join = async (p, username, name) => {
    if (!(await p.locator("[name=name]").count())) await p.click(".auth-switch button");
    await p.fill("[name=username]", username); await p.fill("[name=name]", name); await p.fill("[name=password]", "parola1234"); await p.click("button[type=submit]"); await p.waitForSelector(".rail");
  };
  const api = (p, m, u, b) => p.evaluate(async ([m, u, b]) => (await fetch("/api" + u, { method: m, headers: b ? { "Content-Type": "application/json" } : {}, body: b && JSON.stringify(b) })).json(), [m, u, b]);
  browser = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required"] });
  const q = await (await browser.newContext({ viewport: { width: 1280, height: 800 }, permissions: ["microphone", "camera"] })).newPage(); q.setDefaultTimeout(30_000);
  let room;
  await step("iki kişi aynı ses odasında", async () => {
    await join(p, "berk", "Berk"); await q.goto(URL); await q.waitForSelector("form"); await join(q, "ayse", "Ayşe");
    const s = await api(p, "POST", "/servers", { name: "Deneme" }); const invite = await api(p, "POST", `/servers/${s.id}/invites`, {}); await api(q, "POST", `/invites/${invite.code}`);
    room = s.channels.find(c => c.kind === "voice").id;
    for (const x of [p, q]) { await x.evaluate(async () => (await import(document.querySelector('script[type=module]').src.replace(/main\.js.*/, "store.js"))).setPref("micChecked", true)); await x.goto(`${URL}/#/k/${room}`); await x.reload(); await x.locator("button", { hasText: /^Ses/ }).first().waitFor(); await x.evaluate(async id => (await import(document.querySelector('script[type=module]').src.replace(/main\.js.*/, "views/voice.js"))).joinVoice(id), room); }
    await until(() => q.evaluate(async () => { const { V } = await import(document.querySelector('script[type=module]').src.replace(/main\.js.*/, "voice/engine.js")); return V.status === "connected" && Object.keys(V.stats.peers).length; }), "bağlantı");
  });
  const video = () => q.evaluate(() => { const v = document.querySelector(".tile.t-screen video"); return v && v.videoWidth > 0 && v.currentTime > 0 && `${v.videoWidth}x${v.videoHeight}`; });
  const dlg = p.locator("dialog.modal[open]");
  await step("SCORD içindeki seçici kaynakları gösterir", async () => {
    await app.evaluate(async ({ BrowserWindow }) => { for (const [t, c] of [["Oyun", "linear-gradient(135deg,#0f766e,#22d3ee)"], ["Ders notları", "linear-gradient(135deg,#f59e0b,#ef4444)"], ["Müzik", "linear-gradient(135deg,#7c3aed,#ec4899)"]]) { const w = new BrowserWindow({ width: 900, height: 540, title: t, show: true }); await w.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(`<title>${t}</title><body style="margin:0;height:100vh;display:grid;place-content:center;background:${c};color:#fff;font:700 64px sans-serif">${t}`)}`); w.showInactive(); } });
    await p.bringToFront(); await p.locator('.vc[aria-label="Ekranını paylaş"]').click(); await dlg.locator(".src:visible").first().waitFor();
    assert(await dlg.locator("footer .primary").isDisabled());
    await dlg.locator('[data-value="window"]').click(); await dlg.locator(".src:visible", { hasText: "Oyun" }).waitFor();
    await until(() => dlg.locator(".src:visible img").evaluateAll(l => l.some(i => i.naturalWidth > 100)), "küçük resim");
    if (shots) { await dlg.locator(".src:visible", { hasText: "Oyun" }).click(); await sleep(1500); await p.screenshot({ path: path.join(shots, "masaustu-secici.png") }); }
  });
  await step("ekran çift tıkla başlar, karşıdaki görüntüyü alır", async () => {
    await dlg.locator('[data-value="screen"]').click(); await dlg.locator(".src:visible").first().dblclick(); await dlg.waitFor({ state: "detached" });
    console.log("  gelen:", await until(video, "görüntü")); assert.equal(await p.locator("dialog.modal[open]").count(), 0);
  });
  await step("yayın sürerken kaynak değişir", async () => {
    await p.locator('[aria-label="Yayın ayarları"]').click(); await p.locator(".share-pop button", { hasText: "Kaynağı değiştir" }).click(); const before = await video();
    await dlg.locator('[data-value="window"]').click(); await dlg.locator(".src:visible", { hasText: "Oyun" }).locator("input").focus(); await p.keyboard.press("Enter"); await dlg.waitFor({ state: "detached" });
    console.log("  gelen:", await until(async () => { const v = await video(); return v && v !== before && v; }, "yeni kaynak"));
  });
  await step("odadayken genel kısayol alınır ve yayın durdurulunca Hızlı başlat son kaynağı açar", async () => {
    assert(await app.evaluate(({ globalShortcut }) => globalShortcut.isRegistered("Control+Shift+M")));
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(w => w.getTitle().includes("SCORD")).webContents.send("scord:hotkey", "mute"));
    await q.locator(".tile .icon use[href$='mic-off'], .tile [data-icon='mic-off'], .tile svg").first().waitFor();
    const has = m => p.evaluate(async k => (await import(document.querySelector('script[type=module]').src.replace(/main\.js.*/, "voice/engine.js"))).V[k], m); assert.equal(await has("muted"), true);
    await p.locator('.vc[aria-label*="aylaşımı durdur"], .vc[aria-label*="Yayını durdur"], .vc[aria-label*="durdur"]').first().click(); await q.locator(".tile.t-screen").waitFor({ state: "detached" });
    await p.locator('[aria-label="Yayın ayarları"]').click(); await p.locator(".share-pop .primary").click(); await until(video, "hızlı başlat"); assert.equal(await p.locator("dialog.modal[open]").count(), 0);
  });
  await step("izinler: sitede konum yok, mikrofon var", async () => {
    assert.deepEqual(await p.evaluate(async () => [await new Promise(r => navigator.geolocation.getCurrentPosition(() => r("açık"), e => r(e.code))), (await navigator.mediaDevices.getUserMedia({ audio: true })).getTracks().length, (await navigator.permissions.query({ name: "notifications" })).state]), [1, 1, "granted"]);
  });
  await step("dış bağlantılar tarayıcıda açılır, tehlikeli şemalar hiç açılmaz, pencere siteden ayrılmaz", async () => {
    trap = http.createServer((_, r) => r.end("<title>tuzak</title>baska site")).listen(0, "127.0.0.1"); await new Promise(r => trap.once("listening", r)); const other = `http://127.0.0.1:${trap.address().port}/`;
    await p.evaluate(u => { open(u); open("file:///etc/passwd"); open("ms-settings:"); location.href = u; }, other); await until(async () => (await opened()).length >= 2, "dış bağlantı");
    assert.deepEqual([...new Set(await opened())], [other]); assert(p.url().startsWith(URL)); assert.equal(app.windows().filter(w => w.url().startsWith(other)).length, 0);
    // engel aşılsa bile: başka köken köprüyü görmez, mikrofon alamaz, IPC reddedilir
    await app.evaluate(({ BrowserWindow }, u) => { const w = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes("/#/")); return w.loadURL(u); }, other);
    assert.deepEqual(await p.evaluate(async () => [typeof globalThis.scordDesktop, await navigator.mediaDevices.getUserMedia({ audio: true }).then(() => "açık", e => e.name)]), ["undefined", "NotAllowedError"]);
    assert.equal(await app.evaluate(({ globalShortcut }) => globalShortcut.isRegistered("Control+Shift+M")), false);
    await app.evaluate(({ BrowserWindow }, [a, b]) => BrowserWindow.getAllWindows().find(w => w.webContents.getURL() === a).loadURL(b), [other, URL]); await p.waitForSelector(".rail");
  });
  await step("site giderse bekleme sayfası döner", async () => { server.kill(); await new Promise(r => server.once("exit", r)); await p.reload().catch(() => {}); await p.locator("h1", { hasText: "SCORD uyanıyor" }).waitFor(); });
  assert.deepEqual(errors, []);
  await app.close(); app = null;
  assert(JSON.parse(fs.readFileSync(path.join(data, "profil", "masaustu.json"))).pencere.width > 0); console.log("✓ pencere boyutu saklandı");
})().catch(e => { console.error("✗", e.stack || e); process.exitCode = 1; }).finally(async () => { await app?.close().catch(() => {}); await browser?.close(); trap?.close(); server?.kill(); fs.rmSync(data, { recursive: true, force: true }); });
