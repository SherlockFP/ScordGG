// Hareket katmanı: node tests/effects.cjs   (playwright gerekir, kendi sunucusunu boş veriyle açar). SHOTS=klasör ekran görüntüsü de alır.
const { chromium } = require("playwright");
const { spawn } = require("node:child_process");
const fs = require("node:fs"), os = require("node:os"), path = require("node:path"), assert = require("node:assert");

const PORT = process.env.PORT || 8126, URL = `http://127.0.0.1:${PORT}`, data = fs.mkdtempSync(path.join(os.tmpdir(), "scord-effects-"));
const env = { ...process.env, SCORD_DATABASE_FILE: path.join(data, "rooms.json") }; delete env.SCORD_DB; delete env.SCORD_UPLOADS;
const start = () => spawn(process.env.PYTHON || "python", ["-m", "uvicorn", "server:app", "--port", PORT, "--log-level", "warning"], { cwd: path.join(__dirname, ".."), stdio: "inherit", env });
let server = start();
const errors = [], sleep = ms => new Promise(r => setTimeout(r, ms)), step = async (name, fn) => { await fn(); console.log("✓", name); };
const up = async () => { for (let i = 0; i < 60; i++) { try { if ((await fetch(`${URL}/healthz`)).ok) return; } catch { await sleep(200); } } throw new Error("sunucu açılmadı"); };
const box = ".chat-col .composer textarea";

(async () => {
  await up(); const browser = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] });
  const person = async (username, name, o = {}) => {
    const ctx = await browser.newContext({ viewport: o.phone ? { width: 390, height: 844 } : { width: 1280, height: 800 }, hasTouch: !!o.phone, isMobile: !!o.phone, reducedMotion: o.reduce ? "reduce" : "no-preference", permissions: ["microphone"] });
    if (!(await ctx.request.post(`${URL}/api/auth/${name ? "register" : "login"}`, { data: { username, password: "parola1234", name } })).ok()) throw new Error(username);
    await ctx.addInitScript(() => { window.__played = []; new MutationObserver(l => l.forEach(m => m.addedNodes.forEach(n => n.classList?.contains("fx-canvas") && __played.push(performance.now())))).observe(document, { childList: true, subtree: true }); });
    const p = await ctx.newPage(); p.setDefaultTimeout(6000);
    p.on("pageerror", e => errors.push(`${username}: ${e.stack}`)); p.on("console", m => m.type() === "error" && !/ERR_|WebSocket|AudioContext|502|429/.test(m.text()) && errors.push(`${username}: ${m.text()}`));
    p.api = async (method, url, d) => { const r = await ctx.request[method](`${URL}/api${url}`, d ? { data: d } : {}), j = await r.json(); if (!r.ok()) throw new Error(`${url} ${j.detail}`); return j; };
    p.say = (ch, content, more = {}) => p.api("post", `/channels/${ch}/messages`, { content, ...more });
    p.open = async hash => { await p.evaluate(h => { location.hash = `#/${h}`; }, hash); await p.waitForTimeout(450); };
    p.pref = async settings => { await p.api("patch", "/me", { settings }); await p.waitForTimeout(250); };
    p.played = () => p.evaluate(() => __played.length); p.reset = () => p.evaluate(() => { __played.length = 0; document.querySelector(".fx-canvas")?.remove(); });
    p.shot = n => process.env.SHOTS && p.screenshot({ path: path.join(process.env.SHOTS, `${n}.png`) });
    await p.goto(`${URL}/#/`); await p.waitForSelector(".me-row", { state: "attached" }); p.id = (await p.api("get", "/auth/me")).id;
    return p;
  };
  const ada = await person("ada", "Ada"), bora = await person("bora", "Bora"), calm = await person("can", "Can", { reduce: true });
  const s = await ada.api("post", "/servers", { name: "Ev", template: "bos" }), ch = s.channels.find(c => c.kind === "text").id, other = (await ada.api("post", `/servers/${s.id}/channels`, { name: "planlar", kind: "text" })).id;
  for (const p of [bora, calm]) await p.api("post", `/invites/${s.invite}`);
  for (const p of [ada, bora, calm]) await p.open(`k/${ch}`);

  await step("sağ tık menüsünden gönderilen efekt iki tarafta bir kez oynar, bitince tuval kalkar", async () => {
    await ada.fill(box, "Kazandık"); await ada.locator(".composer .send").click({ button: "right" }); await ada.locator('.fx-grid [data-efekt="konfeti"]').click();
    for (const p of [ada, bora]) await p.waitForSelector(".fx-canvas", { state: "attached" });
    assert.equal(await calm.played(), 0, "azaltılmış harekette oynamamalı"); assert.equal(await calm.locator(".fx-tag").count(), 1);
    await bora.waitForSelector(".fx-canvas", { state: "detached", timeout: 9000 }); assert.equal(await bora.played(), 1);
    await bora.reload(); await bora.waitForSelector(".fx-tag"); await sleep(900); assert.equal(await bora.played(), 0, "yeniden açınca oynamamalı");
    await bora.locator(".fx-tag").click(); await bora.waitForSelector(".fx-canvas", { state: "attached" }); await bora.reset();
  });
  await step("/efekt komutu: ad önerisi, yanlış ad, yanıt ve taslak", async () => {
    await ada.fill(box, ""); await ada.focus(box); await ada.keyboard.type("/efekt ka"); assert.deepEqual(await ada.locator(".ac-item b").allTextContents(), ["Kalpler", "Kar"]);
    await ada.keyboard.press("ArrowDown"); await ada.keyboard.press("Enter"); assert.equal(await ada.inputValue(box), "/efekt kar "); await ada.keyboard.type("yağıyor"); await ada.keyboard.press("Enter");
    await bora.waitForSelector(".fx-canvas", { state: "attached" }); assert.equal((await ada.api("get", `/channels/${ch}/messages`)).messages.at(-1).content, "yağıyor");
    await ada.fill(box, "/efekt patlama x"); await ada.keyboard.press("Enter"); await ada.waitForSelector(".toast"); assert.equal(await ada.inputValue(box), "/efekt patlama x"); await ada.fill(box, "");
    await sleep(1700); await bora.reset(); await ada.reset();
  });
  await step("görünmeyen kanalda oynamaz, girilince oynar; birikmiş mesajların altında kalan atlanır", async () => {
    await bora.open(`k/${other}`); await ada.say(ch, "balonlar", { effect: "balon" }); await sleep(500); assert.equal(await bora.played(), 0);
    await bora.open(`k/${ch}`); await bora.waitForSelector(".fx-canvas", { state: "attached" }); await sleep(600); await bora.open(`k/${other}`); assert.equal(await bora.locator(".fx-canvas").count(), 0, "sayfadan çıkınca durur"); await bora.reset();
    await ada.say(ch, "kalpler", { effect: "kalp" }); for (let i = 0; i < 14; i++) { await ada.say(ch, `mesaj ${i}`).catch(async () => { await sleep(5000); await ada.say(ch, `mesaj ${i}`); }); }
    await bora.open(`k/${ch}`); await sleep(900); assert.equal(await bora.played(), 0);
  });
  await step("kişi kapatınca oynamaz; performans modunda kendiliğinden oynamaz", async () => {
    await bora.pref({ msgFx: false }); await bora.say(other, "x"); await ada.say(ch, "şimşek", { effect: "simsek" }); await sleep(900); assert.equal(await bora.played(), 0);
    await bora.pref({ msgFx: true, perfMode: "acik" }); await ada.say(ch, "konfeti", { effect: "konfeti" }); await sleep(900); assert.equal(await bora.played(), 0); await bora.pref({ perfMode: "oto" });
  });
  await step("fısıltı: bildirimde ve yanıtta metni yok, klavyeyle açılır", async () => {
    await sleep(8000); const m = await bora.say(ch, "gizli hediye", { effect: "fisilti" }); const row = ada.locator(`.msg[data-id="${m.id}"]`); await row.locator(".veil").waitFor();
    assert.ok(await row.locator(".msg-text").evaluate(e => e.inert && getComputedStyle(e).filter.includes("blur"))); await row.locator(".veil").focus(); await ada.keyboard.press("Enter"); assert.equal(await row.locator(".hush").count(), 0);
    await ada.say(ch, "gördüm", { reply_to: m.id }); assert.match(await bora.locator(".msg-reply").last().innerText(), /Fısıltı/);
  });
  await step("kutlama sözcüğü küçük oynar, kapatılabilir", async () => {
    await bora.reset(); await ada.say(ch, "Doğum günün kutlu olsun!"); await bora.waitForSelector(".fx-canvas", { state: "attached" }); await bora.waitForSelector(".fx-canvas", { state: "detached" }); await bora.reset();
    await bora.pref({ wordFx: false }); await ada.say(ch, "mutlu yıllar"); await sleep(900); assert.equal(await bora.played(), 0);
  });
  await step("sayı, sabitleme, silme ve düzenleme canlandırmaları iz bırakmaz", async () => {
    const m = await ada.say(ch, "ilk hali"); await ada.api("patch", `/messages/${m.id}`, { content: "son hali" }); await ada.api("put", `/messages/${m.id}/pin`); await sleep(900);
    const left = await bora.evaluate(id => { const e = document.querySelector(`.msg[data-id="${id}"]`); return [...e.querySelectorAll("*")].filter(x => x.style.transform || x.style.opacity).length; }, m.id); assert.equal(left, 0);
    await ada.api("delete", `/messages/${m.id}`); await bora.waitForSelector(`.msg:not(.k-system)[data-id="${m.id}"]`, { state: "detached" });
  });
  await step("ilk arkadaş ve seviye kutlaması; olmayan sayfa", async () => {
    await bora.api("post", "/friends", { username: "ada" }); await ada.api("put", `/friends/${bora.id}`); await ada.waitForSelector(".cheer"); await sleep(500); await ada.shot("ilk-arkadas");
    assert.match(await ada.locator(".cheer").innerText(), /İlk arkadaşın/); await ada.locator(".cheer .icon-btn").click(); await ada.waitForSelector(".cheer", { state: "detached" });
    await ada.open("boyle-bir-yer-yok"); await ada.locator("h3", { hasText: "Kaybolduk" }).waitFor(); await sleep(400); await ada.mouse.move(1200, 200); await sleep(250); assert.match(await ada.locator(".art .look").first().evaluate(e => e.style.transform), /translate/); await ada.shot("kayip");
    await ada.open("k/12345"); await ada.locator("h3", { hasText: "kanal burada değil" }).waitFor(); await ada.locator(".empty .primary").click(); await ada.waitForSelector(".home-page");
  });
  await step("bağlantı kopunca ve dönünce maskot", async () => {
    server.kill(); await ada.locator(".conn-bar").waitFor(); await ada.shot("koptu"); server = start(); await up(); await ada.locator(".conn-bar.back").waitFor({ timeout: 25000 }); await ada.shot("geldi"); await ada.waitForSelector(".conn-bar", { state: "detached" });
  });
  await step("Hareket yoğunluğu ayarı hemen uygulanır ve hatırlanır", async () => {
    await ada.locator(".me-row [aria-label=Ayarlar]").click(); await ada.locator(".set-nav button", { hasText: "Görünüm" }).click(); await ada.locator('[aria-label="Hareket yoğunluğu"] [data-value="coskulu"]').click(); assert.equal(await ada.evaluate(() => document.documentElement.dataset.move), "coskulu"); await sleep(700);
    await ada.reload(); await ada.waitForSelector(".me-row"); assert.equal(await ada.evaluate(() => document.documentElement.dataset.move), "coskulu");
  });
  assert.deepEqual(errors, []); await browser.close();
})().catch(e => { console.error(e); if (errors.length) console.error(errors); process.exitCode = 1; }).finally(async () => { server.kill(); await sleep(300); fs.rmSync(data, { recursive: true, force: true }); process.exit(); });
