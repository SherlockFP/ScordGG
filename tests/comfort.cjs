// Sohbet kolaylıkları: node tests/comfort.cjs   (playwright gerekir, kendi sunucusunu boş veriyle açar)
const { chromium } = require("playwright");
const { spawn } = require("node:child_process");
const fs = require("node:fs"), os = require("node:os"), path = require("node:path"), assert = require("node:assert");

const PORT = process.env.PORT || 8125, URL = `http://127.0.0.1:${PORT}`, data = fs.mkdtempSync(path.join(os.tmpdir(), "scord-comfort-"));
const server = spawn(process.env.PYTHON || "python", ["-m", "uvicorn", "server:app", "--port", PORT, "--log-level", "warning"], { cwd: path.join(__dirname, ".."), stdio: "inherit", env: { ...process.env, SCORD_DATABASE_FILE: path.join(data, "rooms.json") } });
const errors = [], step = async (name, fn) => { await fn(); console.log("✓", name); };
const box = ".chat-col .composer textarea";

(async () => {
  for (let i = 0; i < 50; i++) { try { if ((await fetch(`${URL}/healthz`)).ok) break; } catch { await new Promise(r => setTimeout(r, 200)); } }
  const browser = await chromium.launch();
  const person = async (username, name, mobile = false) => {
    const ctx = await browser.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1366, height: 820 }, hasTouch: mobile, isMobile: mobile, permissions: ["clipboard-read", "clipboard-write"] });
    const body = { data: { username, password: "parola1234", name } }; if (!(await ctx.request.post(`${URL}/api/auth/${name ? "register" : "login"}`, body)).ok()) throw new Error(username);
    const p = await ctx.newPage(); p.setDefaultTimeout(6000);
    p.on("pageerror", e => errors.push(`${username}: ${e.stack}`)); p.on("console", m => m.type() === "error" && !/ERR_INTERNET/.test(m.text()) && errors.push(`${username}: ${m.text()}`));
    p.api = async (method, url, data) => { const r = await ctx.request[method](`${URL}/api${url}`, data ? { data } : {}), j = await r.json(); if (!r.ok()) throw new Error(`${url} ${j.detail}`); return j; };
    p.say = (ch, content, more = {}) => p.api("post", `/channels/${ch}/messages`, { content, ...more });
    p.open = async hash => { await p.evaluate(h => { location.hash = `#/${h}`; }, hash); await p.waitForTimeout(500); };
    p.text = () => p.inputValue(box);
    p.paste = async text => { await p.focus(box); await p.evaluate(t => navigator.clipboard.writeText(t), text); await p.keyboard.press("Control+V"); await p.waitForTimeout(100); };
    await p.goto(`${URL}/#/`); await p.waitForSelector(".me-row", { state: "attached" }); p.id = (await p.api("get", "/auth/me")).id;
    return p;
  };
  const ada = await person("ada", "Ada"), bora = await person("bora", "Bora"), phone = await person("ada", "", true);
  const s = await ada.api("post", "/servers", { name: "Ev", template: "bos" }), ch = s.channels.find(c => c.kind === "text").id; await bora.api("post", `/invites/${s.invite}`);
  const plans = (await ada.api("post", `/servers/${s.id}/channels`, { name: "planlar", kind: "text" })).id;
  for (const p of [ada, bora]) await p.open(`k/${ch}`);

  await step("geri al: metin, yanıt ve dosya kutuya döner", async () => {
    const q = await bora.say(ch, "Yarın geliyor musun?"); await ada.locator(`.msg[data-id="${q.id}"]`).focus(); await ada.keyboard.press("r");
    await ada.fill(box, "Geliyorum");
    await ada.evaluate(() => { const c = document.createElement("canvas"); c.width = 300; c.height = 200; const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, 300, 200); g.fillStyle = "#000"; g.font = "24px sans-serif"; g.fillText("gizli 1234", 30, 100); return new Promise(r => c.toBlob(async b => { await navigator.clipboard.write([new ClipboardItem({ "image/png": b })]); r(); })); });
    await ada.focus(box); await ada.keyboard.press("Control+V"); await ada.waitForSelector(".tray-item.done"); await ada.keyboard.press("Enter"); await bora.waitForSelector(".msg .att-img");
    await ada.click(".undo-send"); await ada.waitForSelector(".tray-item.done"); assert.equal(await ada.text(), "Geliyorum"); assert.equal(await ada.locator(".reply-bar:visible").count(), 1);
    await bora.waitForSelector(".msg .att-img", { state: "detached" });
  });
  await step("görselde gizlenen yer gönderilen dosyada yoktur", async () => {
    await ada.click(".tray-item .edit"); const r = await ada.locator(".ie-canvas").boundingBox();
    await ada.mouse.move(r.x + 10, r.y + r.height * .3); await ada.mouse.down(); await ada.mouse.move(r.x + r.width - 10, r.y + r.height * .65, { steps: 5 }); await ada.mouse.up();
    await ada.click("dialog footer .primary"); await ada.waitForSelector("dialog", { state: "detached" }); await ada.waitForSelector(".tray-item.done"); await ada.focus(box); await ada.keyboard.press("Enter");
    await bora.waitForSelector(".msg .att-img.ready");
    assert.equal(await bora.evaluate(() => { const i = document.querySelector(".msg .att-img img"), c = document.createElement("canvas"); c.width = i.naturalWidth; c.height = i.naturalHeight; const g = c.getContext("2d"); g.drawImage(i, 0, 0); return g.getImageData(20, 70, 200, 50).data.some((v, n) => n % 4 === 0 && v < 60); }), false);
  });
  await step("akıllı yapıştırma: tablo, kod, adres, sığmayan metin", async () => {
    await ada.paste("Ad\tPuan\nAda\t10\nBora\t7"); await ada.click(".offer .soft"); await ada.keyboard.press("Enter"); await ada.waitForSelector(".md-table td");
    await ada.paste("def topla(a, b):\n    return a + b\n\nprint(topla(1, 2))"); assert.equal(await ada.inputValue(".offer select"), "python"); await ada.click(".offer .soft"); assert.match(await ada.text(), /^```python\n/); await ada.keyboard.press("Control+Z"); assert.match(await ada.text(), /^def/);
    await ada.fill(box, "siteye bak"); await ada.evaluate(b => document.querySelector(b).setSelectionRange(0, 6), box); await ada.paste("https://example.com/a"); assert.equal(await ada.text(), "[siteye](https://example.com/a) bak");
    await ada.fill(box, ""); await ada.paste("x".repeat(12000)); await ada.waitForSelector(".offer"); assert.equal(await ada.text(), ""); await ada.keyboard.press("Escape");
  });
  await step("metin kısayolu açılır, Ctrl+Z geri döndürür", async () => {
    await ada.api("patch", "/me", { settings: { snippets: [{ k: "adres", t: "Moda Cad. 12" }] } }); await ada.waitForTimeout(200);
    await ada.focus(box); await ada.locator(box).pressSequentially(";adres "); assert.equal(await ada.text(), "Moda Cad. 12 "); await ada.keyboard.press("Control+Z"); assert.equal(await ada.text(), ";adres "); await ada.fill(box, "");
  });
  await step("çift tık boşlukta tepki verir, yazıda sözcük seçer", async () => {
    await ada.say(ch, "çift tıkla"); const m = bora.locator(".msg", { hasText: "çift tıkla" }), r = (await m.waitFor(), await bora.waitForTimeout(400), await m.boundingBox());
    await bora.mouse.dblclick(r.x + r.width - 50, r.y + r.height - 6); await m.locator(".reaction").waitFor(); await m.locator(".msg-text").dblclick({ position: { x: 12, y: 10 } }); await bora.waitForTimeout(200); assert.equal(await m.locator(".reaction").count(), 1);
  });
  await step("taslak iki cihazda eşit, çakışan metin ezilmez, gönderince silinir", async () => {
    await phone.open(`k/${ch}`); await ada.locator(box).pressSequentially("yarım"); await phone.waitForFunction(b => document.querySelector(b).value === "yarım", box);
    await phone.context().setOffline(true); await phone.fill(box, "telefonda"); await ada.fill(box, "bilgisayarda"); await ada.waitForTimeout(2200); await phone.context().setOffline(false);
    await phone.locator(box).press("End"); await phone.locator(box).pressSequentially("!"); await phone.click('button:has-text("Onu getir")'); assert.equal(await phone.text(), "bilgisayarda"); await phone.waitForTimeout(2200);
    await ada.focus(box); await ada.keyboard.press("Enter"); await phone.waitForFunction(b => !document.querySelector(b).value, box); await phone.open("arkadaslar");
  });
  await step("odak saati: izinli geçer, öteki susar, bitince durum döner", async () => {
    await ada.api("put", "/me/focus", { minutes: 30, allow: [] }); await ada.waitForSelector(".me-row .focus-line"); await bora.waitForSelector(".member .focus-line");
    await ada.open("arkadaslar"); const dm = (await bora.api("post", "/dms", { user_ids: [ada.id] })).id; await bora.say(dm, "sessiz"); await ada.waitForTimeout(500); assert.equal(await ada.locator('.toast:has-text("sessiz")').count(), 0);
    await ada.api("put", "/me/focus", { minutes: 30, allow: [`u${bora.id}`] }); await ada.waitForTimeout(200); await bora.say(dm, "acil"); await ada.waitForSelector('.toast:has-text("acil")');
    await ada.api("delete", "/me/focus"); await ada.waitForSelector(".me-row .focus-line", { state: "detached" }); await ada.api("post", "/me/read");
  });
  await step("kaçırdıkların, cevap bekleyenler ve atlama tuşları", async () => {
    const one = await bora.say(plans, `<@${ada.id}> araba sende mi?`); await bora.say(plans, "hava güzel"); const two = await bora.say(plans, `<@${ada.id}> saat kaçta?`);
    await ada.evaluate(() => localStorage.setItem("scord_here_at", Date.now() - 5 * 36e5)); await ada.reload(); await ada.click('.toast button:has-text("Özeti aç")');
    await ada.waitForSelector(".cu-item"); assert.equal(await ada.locator(".cu-item .k-mention").count(), 2); await ada.keyboard.press("Escape"); await ada.waitForSelector("dialog", { state: "detached" });
    await ada.keyboard.press("Alt+b"); await ada.waitForSelector(`.msg.flash[data-id="${one.id}"]`); await ada.keyboard.press("Alt+b"); await ada.waitForSelector(`.msg.flash[data-id="${two.id}"]`);
    await ada.locator(`.msg[data-id="${one.id}"]`).click({ button: "right", position: { x: 300, y: 10 } }); await ada.click('.menu button:has-text("Buraya kadar okudum")'); await ada.waitForSelector(".mark-line");
    await ada.open("bildirimler"); await ada.click('[role=radio]:has-text("Cevap bekleyenler")'); await ada.waitForSelector(".waiting"); assert.equal(await ada.locator(".waiting").count(), 2);
    await ada.locator('.waiting [aria-label="Listeden çıkar"]').first().click(); await ada.waitForTimeout(300); assert.equal(await ada.locator(".waiting").count(), 1);
    await ada.locator('.waiting button:has-text("Yanıtla")').click(); await ada.waitForSelector(".reply-bar:visible"); await ada.fill(box, "bende"); await ada.keyboard.press("Enter"); await ada.waitForTimeout(400); assert.equal((await ada.api("get", "/me/waiting")).items.length, 0);
  });
  await step("favori kanal ve kişi başta", async () => {
    await ada.locator('.side-link:has-text("planlar")').click({ button: "right" }); await ada.click('.menu button:has-text("Favorilere ekle")'); await ada.waitForSelector('.side-group:has-text("Favoriler")'); await ada.open(""); await ada.waitForSelector(".side-link.fav");
  });
  await step("telefonda sağa kaydırınca yanıtlanır", async () => {
    const m = await bora.say(ch, "kaydır beni"); await phone.open(`k/${ch}`); await phone.waitForTimeout(400); const r = await phone.locator(`.msg[data-id="${m.id}"]`).boundingBox(), cdp = await phone.context().newCDPSession(phone), touch = (type, x) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y: r.y + r.height - 6 }] });
    await touch("touchStart", 90); for (let i = 1; i < 10; i++) await touch("touchMove", 90 + i * 14); await touch("touchEnd"); await phone.waitForSelector(".reply-bar:visible");
  });
  assert.deepEqual(errors, []);
  await browser.close(); console.log("kolaylıklar: tamam");
})().catch(e => { console.error("✗", e.message, errors); process.exitCode = 1; }).finally(() => { server.kill(); setTimeout(() => { fs.rmSync(data, { recursive: true, force: true }); process.exit(); }, 300); });
