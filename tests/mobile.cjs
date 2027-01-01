// Telefon: node tests/mobile.cjs   (playwright gerekir, kendi sunucusunu boş veriyle açar). Parmak olayları gerçek dokunma olarak gönderilir.
const { chromium } = require("playwright");
const { spawn } = require("node:child_process");
const fs = require("node:fs"), os = require("node:os"), path = require("node:path"), assert = require("node:assert");

const PORT = process.env.PORT || 8129, URL = `http://127.0.0.1:${PORT}`, data = fs.mkdtempSync(path.join(os.tmpdir(), "scord-mobile-"));
const server = spawn(process.env.PYTHON || "python", ["-m", "uvicorn", "server:app", "--port", PORT, "--log-level", "warning"], { cwd: path.join(__dirname, ".."), stdio: "inherit", env: { ...process.env, SCORD_DATABASE_FILE: path.join(data, "rooms.json") } });
const errors = [], step = async (name, fn) => { await fn(); console.log("✓", name); }, sleep = ms => new Promise(r => setTimeout(r, ms)), box = ".chat-col .composer textarea";
const until = async (fn, what) => { for (let i = 0; i < 60; i++) { if (await fn()) return; await sleep(100); } throw new Error(`beklenen olmadı: ${what}`); };

(async () => {
  for (let i = 0; i < 50; i++) { try { if ((await fetch(`${URL}/healthz`)).ok) break; } catch { await sleep(200); } }
  const browser = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] });
  const person = async (username, name) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, permissions: ["microphone", "camera"] });
    assert((await ctx.request.post(`${URL}/api/auth/register`, { data: { username, password: "parola1234", name } })).ok());
    const p = await ctx.newPage(), cdp = await ctx.newCDPSession(p); p.setDefaultTimeout(8000);
    p.on("pageerror", e => errors.push(`${username}: ${e.stack}`)); p.on("console", m => m.type() === "error" && errors.push(`${username}: ${m.text()}`));
    p.api = async (method, url, data) => { const r = await ctx.request[method](`${URL}/api${url}`, data ? { data } : {}), j = await r.json(); if (!r.ok()) throw new Error(`${url} ${j.detail}`); return j; };
    p.mod = (file, body) => p.evaluate(`import(document.querySelector("script[type=module]").src.replace("main.js", "") + "${file}").then(m => ${body})`);
    p.at = async hash => { await p.goto(`${URL}/#/${hash}`); await p.reload(); await p.waitForSelector(".me-row", { state: "attached" }); await sleep(500); };
    p.touch = (type, x, y) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: x === undefined ? [] : [{ x, y }] });
    p.swipe = async (x, y, x2, y2, { hold = 0, steps = 8 } = {}) => { await p.touch("touchStart", x, y); for (let i = 1; i <= steps; i++) { await p.touch("touchMove", x + (x2 - x) * i / steps, y + (y2 - y) * i / steps); await sleep(16); } await sleep(hold); await p.touch("touchEnd"); await sleep(420); };
    p.press = async (sel, ms = 650) => { await sleep(400); const r = await p.locator(sel).first().boundingBox(), x = r.x + Math.min(r.width / 2, 120), y = r.y + r.height / 2; await p.touch("touchStart", x, y); await sleep(ms); await p.touch("touchEnd"); await sleep(350); };
    p.small = root => p.evaluate(root => [...document.querySelectorAll(`${root} button`)].filter(b => b.checkVisibility()).map(b => [b.getAttribute("aria-label") || b.textContent, b.getBoundingClientRect()]).filter(([, r]) => r.width && Math.min(r.width, r.height) < 39.5).map(([n, r]) => `${n} ${Math.round(r.width)}x${Math.round(r.height)}`), root);
    p.id = (await p.api("get", "/auth/me")).id; await p.api("patch", "/me", { settings: { micChecked: true, arayuzSoruldu: true } });
    return p;
  };
  const ada = await person("ada", "Ada"), bora = await person("bora", "Bora");
  const make = async name => { const s = await ada.api("post", "/servers", { name, template: "arkadas" }); await bora.api("post", `/invites/${s.invite}`); return { ...s, text: s.channels.find(c => c.kind === "text").id, voice: s.channels.find(c => c.kind === "voice").id }; };
  const a = await make("Ev"), b = await make("İş"); await bora.api("post", "/friends", { username: "ada" }); await ada.api("put", `/friends/${bora.id}`); const dm = (await bora.api("post", "/dms", { user_ids: [ada.id] })).id;
  const said = await bora.api("post", `/channels/${a.text}/messages`, { content: "akşam müsait misin" });
  await ada.at(`k/${a.text}`); const open = () => ada.evaluate(() => document.body.classList.contains("nav-open")), sheets = () => ada.locator(".sheet:popover-open").count();

  await step("sekmeler: sayı düşer, sayfaya götürür, hiçbir hedef 40 pikselden küçük değil", async () => {
    await bora.api("post", `/channels/${dm}/messages`, { content: "selam" }); await ada.locator('.tab[data-tab="dms"][aria-label="Mesajlar, 1 yeni"]').tap(); await ada.waitForSelector(".phone-rows .dm-row"); assert.equal(await ada.evaluate(() => location.hash), "#/mesajlar"); assert.deepEqual(await ada.small(".main"), []); assert.deepEqual(await ada.small(".dock"), []);
    await ada.locator(".phone-rows .side-link.dm").first().tap(); await until(() => ada.locator('.tab[data-tab="dms"][aria-label="Mesajlar"]').count(), "okundu"); assert.equal(await ada.locator('.tab[data-tab="dms"][aria-current]').count(), 1);
    await ada.locator('.tab[data-tab="inbox"]').tap(); await ada.waitForSelector(".inbox"); await ada.locator('.tab[data-tab="me"]').tap(); await ada.locator(".me-states button", { hasText: "Boşta" }).tap(); await until(async () => (await ada.api("get", "/auth/me")).status === "idle", "durum"); assert.deepEqual(await ada.small(".main"), []);
  });
  await step("yazarken çekilir, klavye Geri tuşuyla kapanınca döner", async () => {
    await ada.at(`k/${a.text}`); await ada.locator(box).tap(); await until(() => ada.locator(".dock").isHidden(), "çubuk gizlendi"); await ada.setViewportSize({ width: 390, height: 500 }); await sleep(200); assert(await ada.locator(".dock").isHidden());
    const r = await ada.locator(".composer-box").boundingBox(); assert(r.y + r.height <= 500, "yazı kutusu klavyenin üstünde"); await ada.setViewportSize({ width: 390, height: 844 }); await until(() => ada.locator(".dock").isVisible(), "çubuk döndü"); await ada.evaluate(() => document.activeElement.blur());
    await ada.fill(box, "alttan gider"); await ada.locator(".chat-col .composer .send").click(); await ada.locator(".msg", { hasText: "alttan gider" }).waitFor(); // düğme tıklanırken yer değiştirmez
  });
  await step("çekmece: kenardan açılır, yarıda bırakılınca döner, Geri kapatır, sunucular gezilir", async () => {
    await ada.swipe(30, 400, 90, 404, { hold: 200 }); assert(!await open(), "yarıda bırakıldı"); await ada.swipe(30, 400, 260, 404); assert(await open(), "kaydırınca açıldı");
    await ada.locator('.rail button[aria-label^="İş"]').tap(); await ada.locator(".side-title", { hasText: "İş" }).waitFor(); assert(await open()); assert.equal(await ada.evaluate(() => location.hash), `#/k/${a.text}`, "gezmek kanal açmaz");
    await ada.keyboard.press("Escape"); await until(async () => !await open(), "Geri kapattı"); await ada.swipe(200, 200, 320, 204); assert(!await open(), "ortadan kaydırmak çekmeceyi açmaz");
    await ada.locator('.tab[data-tab="servers"]').tap(); assert(await open()); await ada.swipe(260, 300, 40, 304); assert(!await open(), "sola itince kapandı");
    await ada.locator('.topbar .nav-toggle').tap(); await ada.press('.rail button[aria-label^="Ev"]'); await ada.locator(".sheet button", { hasText: "Aşağı taşı" }).tap(); await until(() => ada.mod("store.js", `[...m.S.servers.keys()][1] === ${a.id}`), "sıra değişti"); await ada.locator(".side-link", { hasText: "genel" }).tap(); await until(async () => !await open(), "kanal seçince kapandı");
  });
  await step("basılı tutma menüyü alttan açar, parmak kalkınca durur; hızlı tepki gider", async () => {
    await ada.at(`k/${a.text}`); const msg = `.msg[data-id="${said.id}"] .msg-text`; await ada.press(msg); assert.equal(await sheets(), 1); const r = await ada.locator(".sheet").boundingBox(); assert(r.x === 0 && Math.round(r.y + r.height) === 844 && r.width === 390, "alta yaslı"); assert.deepEqual(await ada.small(".sheet"), []);
    await ada.locator(".sheet-react button").first().tap(); await until(() => ada.locator(`.msg[data-id="${said.id}"] .reaction`).count(), "tepki"); await until(async () => !await ada.locator(".sheet").count(), "kapandı");
    await ada.press(msg); const top = (await ada.locator(".sheet").boundingBox()).y; await ada.swipe(195, top + 10, 195, top + 40, { hold: 200 }); assert.equal(await sheets(), 1, "az çekince geri oturur"); await ada.swipe(195, top + 10, 195, top + 300); assert.equal(await sheets(), 0, "çekince kapandı");
    await ada.press(msg); await ada.keyboard.press("Escape"); await until(async () => !await sheets(), "Geri kapattı"); await ada.press(msg); await ada.touchscreen.tap(360, 20); await until(async () => !await sheets(), "dışına dokununca"); assert.equal(await ada.locator(".side-panel").count(), 0, "alttaki düğmeye basılmadı");
    await ada.locator('.topbar [aria-label="Üyeler"]').tap(); await sleep(1200); assert.equal(await ada.locator(".tip:popover-open").count(), 0, "dokununca ipucu çıkmaz");
  });
  await step("ses: oklar parmak genişliğinde, şeritten susturulur ve çıkılır, büyük sahnede çubuk yok", async () => {
    await ada.at(`k/${a.text}`); await ada.locator(".nav-toggle").first().tap(); await ada.locator(".drawer .side-link", { hasText: a.channels.find(c => c.id === a.voice).name }).tap(); await ada.waitForSelector(".vs-bar .vc-more");
    for (const w of [360, 390, 430]) { await ada.setViewportSize({ width: w, height: 800 }); await sleep(250); assert.deepEqual(await ada.small(".vs-bar"), [], `${w}`); const r = await ada.evaluate(() => { const b = document.querySelector(".vs-bar").getBoundingClientRect(); return [...document.querySelectorAll(".vs-bar button")].filter(e => e.checkVisibility()).every(e => { const q = e.getBoundingClientRect(); return q.left >= b.left - 1 && q.right <= b.right + 1; }); }); assert(r, `${w}: düğmeler sığar`); }
    await ada.press(".vs-bar .vc-mic"); await ada.locator(".sheet .menu-title", { hasText: "Gecikme" }).waitFor(); await ada.keyboard.press("Escape"); await until(async () => !await sheets(), "kapandı"); await ada.mod("store.js", 'm.setPref("voiceView", "masa")'); await sleep(900); const r = await ada.locator(".composer-box").boundingBox(), d = await ada.locator(".dock").boundingBox(); assert(r.y + r.height <= d.y, "masada yazı kutusu görünür");
    await ada.locator(".vs-bar .vs-narrow").tap(); await ada.locator(".sheet button", { hasText: "Sahneyi büyüt" }).tap(); await until(() => ada.locator(".dock").isHidden(), "çubuk gizlendi"); await ada.locator('.topbar .nav-toggle').tap(); await ada.locator('.rail button[aria-label="Ana sayfa"]').tap(); await ada.locator(".drawer .side-link", { hasText: "Arkadaşlar" }).tap(); await ada.locator(".voice-strip").waitFor();
    await ada.locator('.voice-strip [aria-label="Mikrofonu kapat"]').tap(); assert.equal(await ada.mod("voice/engine.js", "m.V.muted"), true); await ada.locator('.voice-strip [aria-label="Sesten ayrıl"]').tap(); await until(() => ada.locator(".voice-strip").isHidden(), "şerit gitti");
  });
  await step("hiçbir sayfa yana taşmaz, yazı alanları 16 pikselden küçük değil", async () => {
    for (const [w, h] of [[360, 740], [430, 932], [844, 390]]) { await ada.setViewportSize({ width: w, height: h }); for (const hash of ["", "arkadaslar", "kesfet", "akis", "bildirimler", "kaydedilenler", "gorevler", "koleksiyon", "kelime", "mesajlar", "sen", `k/${a.text}`, `k/${dm}`, `s/${a.id}/etkinlikler`]) { await ada.evaluate(h => { location.hash = `#/${h}`; }, hash); await sleep(350); const bad = await ada.evaluate(() => [document.documentElement.scrollWidth > innerWidth && "taşma", ...[...document.querySelectorAll("input:not([type=checkbox], [type=radio], [type=range]), textarea, select")].filter(e => e.checkVisibility() && parseFloat(getComputedStyle(e).fontSize) < 16).map(e => e.getAttribute("aria-label") || e.name)].filter(Boolean)); assert.deepEqual(bad, [], `${w} ${hash}`); } }
    await ada.setViewportSize({ width: 390, height: 844 });
  });
  await step("kurulum: bildirge, simgeler, temayı izleyen renk; service worker yok", async () => {
    const m = await (await fetch(`${URL}/static/manifest.webmanifest`)).json(); for (const i of m.icons) assert((await fetch(URL + i.src)).ok, i.src); assert(m.icons.some(i => i.purpose === "maskable")); assert(await ada.locator('link[rel="apple-touch-icon"]').count());
    const color = () => ada.evaluate(() => document.querySelector("meta[name=theme-color]").content), was = await color(); await ada.mod("store.js", 'm.setPref("theme", "gun")'); await until(async () => await color() !== was, "renk"); assert.equal(await ada.evaluate(async () => (await navigator.serviceWorker?.getRegistrations?.() || []).length), 0);
    await ada.mod("views/settings.js", 'm.openSettings("hakkinda")'); await ada.locator(".toggle-row", { hasText: "Kurulum önerisi" }).tap(); assert.equal(await ada.evaluate(() => localStorage.scord_kur), "1"); await ada.keyboard.press("Escape"); await ada.waitForSelector("dialog", { state: "detached" });
  });
  await step("Sokak: çubuk takılmaz, kutular yine alttan çıkar", async () => {
    await ada.mod("look.js", 'm.setArayuz("sokak")'); await ada.waitForSelector(".band"); await ada.evaluate(h => { location.hash = h; }, `#/k/${a.text}`); await sleep(500); assert.equal(await ada.locator(".dock").count(), 0); assert.equal(await ada.evaluate(() => document.body.classList.contains("docked")), false); await ada.press(`.msg[data-id="${said.id}"] .msg-text`); assert.equal(await sheets(), 1);
  });
  assert.deepEqual(errors, []); console.log("Tamam, konsol hatası yok."); await browser.close();
})().catch(e => { console.error("✗", e.stack, "\n", errors.join("\n")); process.exitCode = 1; }).finally(() => { server.kill(); setTimeout(() => { fs.rmSync(data, { recursive: true, force: true }); process.exit(); }, 500); });
