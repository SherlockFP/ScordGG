// Discord köprüsü tarayıcıda, sahte Discord'a karşı: node tests/bridge.cjs   (SHOTS=klasör ekran görüntülerini yazar)
const { chromium } = require("playwright");
const { spawn } = require("node:child_process");
const fs = require("node:fs"), os = require("node:os"), path = require("node:path"), assert = require("node:assert");

const PORT = process.env.PORT || 8171, FAKE = +PORT + 1, URL = `http://127.0.0.1:${PORT}`, data = fs.mkdtempSync(path.join(os.tmpdir(), "scord-bridge-")), shots = process.env.SHOTS;
const server = spawn(process.env.PYTHON || "python", ["-m", "tests.fake_discord", PORT, FAKE], { cwd: path.join(__dirname, ".."), stdio: "inherit", env: { ...process.env, SCORD_DATABASE_FILE: path.join(data, "rooms.json") } });
const errors = [], step = async (name, fn) => { await fn(); console.log("✓", name); };
const box = ".chat-col .composer textarea", ADA = "700000000000000001", CAN = "700000000000000002", GENEL = "600000000000000001";
const discord = async (fn, body = {}) => (await fetch(`http://127.0.0.1:${FAKE}/_/${fn}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })).json();
const remote = async () => (await fetch(`http://127.0.0.1:${FAKE}/_/state`)).json();
const until = async (fn, n = 100) => { for (let i = 0; i < n; i++) { const r = await fn(); if (r) return r; await new Promise(r => setTimeout(r, 80)); } throw new Error(`Beklenen olmadı: ${fn}`); };

(async () => {
  await until(async () => { try { return (await fetch(`${URL}/healthz`)).ok; } catch { return false; } });
  const browser = await chromium.launch();
  const person = async (username, name, mobile = false) => {
    const ctx = await browser.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1366, height: 820 }, hasTouch: mobile, isMobile: mobile, permissions: ["clipboard-read", "clipboard-write"] });
    const body = { data: { username, password: "parola1234", name } }; assert((await ctx.request.post(`${URL}/api/auth/${name ? "register" : "login"}`, body)).ok());
    const p = await ctx.newPage(); p.setDefaultTimeout(7000);
    p.on("pageerror", e => errors.push(`${username}: ${e.stack}`)); p.on("console", m => m.type() === "error" && errors.push(`${username}: ${m.text()}`));
    p.api = async (method, url, data) => { const r = await ctx.request[method](`${URL}/api${url}`, data ? { data } : {}), j = await r.json(); if (!r.ok()) throw new Error(`${url} ${j.detail}`); return j; };
    p.open = async hash => { await p.evaluate(h => { location.hash = `#/${h}`; }, hash); await p.waitForTimeout(500); };
    p.shot = async name => { if (shots) { await p.waitForTimeout(450); await p.screenshot({ path: path.join(shots, `${name}.png`) }); } };
    p.fits = async () => assert.equal(await p.evaluate(() => [...document.querySelectorAll(".ss-body, .chat-col, body")].some(e => e.scrollWidth > e.clientWidth + 1)), false, "yatay taşma");
    await p.goto(`${URL}/#/`); await p.waitForSelector(".me-row", { state: "attached" });
    return p;
  };
  const ada = await person("ada", "Ada"), bora = await person("bora", "Bora");
  const s = await ada.api("post", "/servers", { name: "Ev", template: "bos" }), ch = s.channels.find(c => c.kind === "text").id; await bora.api("post", `/invites/${s.invite}`);
  const phone = await person("bora", "", true);
  for (const p of [ada, bora, phone]) await p.open(`k/${ch}`);
  const settings = p => p.evaluate(async id => (await import(document.querySelector('link[href$="/js/lazy.js"]').href)).openServerSettings(id, "discord"), s.id);

  await step("kurulum sayfası: bot yokken adımlar", async () => {
    await ada.route("**/discord", r => r.fulfill({ json: { state: "kapali", bot: null, needs: [], links: [], invite: null } }));
    await settings(ada); await ada.waitForSelector("text=SCORD_DISCORD_TOKEN"); await ada.shot("1-kurulum"); await ada.keyboard.press("Escape"); await ada.unroute("**/discord");
  });
  for (let i = 0; i < 12; i++) await discord("say", { content: ["akşam oyun var mı", "varım", "ben geç gelirim", "harita hangisi?"][i % 4], author: i % 3 ? ADA : CAN, ago: (20 - i) * 60_000, quiet: true });
  await step("kod al, Discord'da yaz, sayfa kendiliğinden güncellenir", async () => {
    await settings(ada); await ada.waitForSelector("text=Botu davet et"); await ada.shot("2-baglama");
    await ada.focus("[data-keep=kod]"); await ada.keyboard.press("Enter"); const said = await ada.textContent(".dc-code.secret"); assert.match(said, /^\/scord kod:[A-Z0-9]{8}$/);
    assert.equal(await ada.evaluate(() => document.activeElement.dataset.keep), "kopya"); await ada.shot("3-kod"); await ada.fits();
    await discord("slash", { value: said.split(":")[1] });
    await ada.waitForSelector(".dc-row"); await ada.waitForSelector(".toast.ok"); await ada.shot("4-bagli");
  });
  await step("geçmiş kendi zamanında gelir, herkes kanalın bağlı olduğunu görür", async () => {
    await bora.waitForSelector(".msg .bot-tag.dc"); assert.equal(await bora.locator(".msg:not(.k-system) .msg-text").count(), 12);
    await bora.click(".dc-chip"); await bora.waitForSelector(".dc-pop"); await bora.shot("5-baslik"); await bora.keyboard.press("Escape");
  });
  await step("iki yönlü mesaj, yanıt, tepki, düzenleme, silme", async () => {
    const d = await discord("say", { content: "SCORD'dakilere selam", author: CAN }); const row = bora.locator(".msg", { hasText: "dakilere selam" }); await row.waitFor();
    await row.focus(); await bora.keyboard.press("r"); await bora.fill(box, "Aleyküm selam"); await bora.keyboard.press("Enter");
    const sent = await until(async () => (await remote()).messages.find(m => m.content.endsWith("Aleyküm selam"))); assert.equal(sent.author.username, "Bora · SCORD");
    await discord("react", { mid: d.id, emoji: "🔥" }); await discord("react", { mid: d.id, emoji: "🔥", user: CAN });
    await bora.waitForFunction(() => document.querySelector(".reaction b")?.textContent === "2"); await row.locator(".reaction").click(); await bora.waitForFunction(() => document.querySelector(".reaction b")?.textContent === "3");
    await row.locator(".reaction").hover(); assert.match(await row.locator(".reaction").getAttribute("data-tip"), /Sen, Discord'dan 2 kişi/); await row.locator(".reaction").click(); await bora.waitForFunction(() => document.querySelector(".reaction b")?.textContent === "2");
    await discord("edit", { mid: d.id, content: "SCORD'dakilere çok selam" }); await bora.waitForSelector("text=çok selam");
    await discord("say", { content: "", attachments: [{ id: "1", filename: "harita.png", size: 70, content_type: "image/png", width: 320, height: 180, url: `http://127.0.0.1:${FAKE}/cdn/h.png` }, { id: "2", filename: "kayit.zip", size: 91_000, content_type: "application/zip", url: `http://127.0.0.1:${FAKE}/cdn/k.zip` }] });
    await bora.waitForSelector(".msg .att-img.ready"); await bora.waitForSelector(".file-card"); await bora.shot("6-sohbet");
    await discord("delete", { mid: d.id }); await bora.waitForSelector("text=çok selam", { state: "detached" });
  });
  await step("390 piksel ve açık tema", async () => {
    await phone.waitForSelector(".bot-tag.dc"); await phone.fits(); await phone.shot("7-telefon");
    await bora.api("patch", "/me", { settings: { theme: "gun" } }); await bora.reload(); await bora.waitForSelector(".bot-tag.dc"); await bora.shot("8-gun");
    const small = await person("ada", "", true); await settings(small); await small.waitForSelector(".dc-row"); await small.fits(); await small.shot("9-telefon-ayar");
    await small.locator("text=Botu davet et").scrollIntoViewIfNeeded(); await small.shot("10-telefon-ayar"); await small.context().close();
  });
  await step("kanal listesi alınır, duraklatılır, kaldırılır", async () => {
    await ada.click('button:has-text("Kanalları göster")'); await ada.waitForSelector(".dc-tree"); assert.equal(await ada.locator("text=gizli-yönetim").count(), 0); await ada.shot("11-liste");
    await ada.click('dialog footer .primary'); await ada.waitForSelector(".dc-tree", { state: "detached" }); await bora.waitForSelector(".sidebar >> text=duyurular");
    await ada.click('[aria-label$="duraklat"]'); await ada.waitForSelector("text=duraklatıldı"); await bora.waitForSelector(".dc-chip.paused");
    await ada.click('[aria-label$="köprüyü kaldır"]'); await ada.click("dialog footer .danger"); await ada.waitForSelector(".dc-row", { state: "detached" }); await bora.waitForSelector(".dc-chip", { state: "detached" }); assert.equal((await remote()).hooks, 0);
  });
  assert.deepEqual(errors, []);
  await browser.close();
})().catch(e => { console.error(e, errors); process.exitCode = 1; }).finally(() => { server.kill(); setTimeout(() => process.exit(), 500); });
