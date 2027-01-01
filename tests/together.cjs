// Birlikte yapılanlar: node tests/together.cjs   (playwright gerekir, kendi sunucusunu boş veriyle açar; SHOTS=klasör ekran görüntüsü alır)
const { chromium } = require("playwright");
const { spawn } = require("node:child_process");
const fs = require("node:fs"), os = require("node:os"), path = require("node:path"), assert = require("node:assert");

const PORT = process.env.PORT || 8127, URL = `http://127.0.0.1:${PORT}`, data = fs.mkdtempSync(path.join(process.env.DATA || os.tmpdir(), "scord-together-"));
const server = spawn(process.env.PYTHON || "python", ["-m", "uvicorn", "server:app", "--port", PORT, "--log-level", "warning"], { cwd: path.join(__dirname, ".."), stdio: "inherit", env: { ...process.env, SCORD_DATABASE_FILE: path.join(data, "rooms.json"), SCORD_DB: path.join(data, "scord.db"), SCORD_UPLOADS: path.join(data, "uploads") } });
const errors = [], step = async (name, fn) => { if (process.env.ONLY && !name.includes(process.env.ONLY)) return; await fn(); console.log("✓", name); };
const box = ".chat-col .composer textarea";
// Ekran seçici yerine çizilmiş bir görüntü yayınlanır
const fakeScreen = () => { navigator.mediaDevices.getDisplayMedia = async () => { const c = document.createElement("canvas"); c.width = 1280; c.height = 720; const g = c.getContext("2d"); let n = 0; const draw = () => { g.fillStyle = "#20406a"; g.fillRect(0, 0, 1280, 720); g.fillStyle = "#e8eefc"; g.font = "60px sans-serif"; g.fillText(`Oyun ${n++}`, 80, 120); g.fillStyle = "#3aa76d"; g.fillRect(200 + n % 400, 400, 180, 180); }; draw(); setInterval(draw, 100); return c.captureStream(10); }; };

(async () => {
  for (let i = 0; i < 50; i++) { try { if ((await fetch(`${URL}/healthz`)).ok) break; } catch { await new Promise(r => setTimeout(r, 200)); } }
  const browser = globalThis.browser = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required"] });
  const person = async (username, name, mobile = false) => {
    const ctx = await browser.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1366, height: 820 }, hasTouch: mobile, isMobile: mobile, permissions: ["microphone", "camera"] });
    const body = { data: { username, password: "parola1234", name } }; if (!(await ctx.request.post(`${URL}/api/auth/${name ? "register" : "login"}`, body)).ok()) throw new Error(username);
    const p = await ctx.newPage(); p.setDefaultTimeout(8000); await p.addInitScript(fakeScreen);
    p.on("pageerror", e => errors.push(`${username}: ${e.stack}`)); p.on("console", m => m.type() === "error" && errors.push(`${username}: ${m.text()}`));
    p.api = async (method, url, data) => { const r = await ctx.request[method](`${URL}/api${url}`, data ? { data } : {}), j = await r.json(); if (!r.ok()) throw new Error(`${url} ${j.detail}`); return j; };
    p.open = async hash => { await p.evaluate(h => { location.hash = `#/${h}`; }, hash); await p.waitForTimeout(500); };
    p.command = async text => { await p.waitForSelector("dialog", { state: "detached" }); await p.fill(box, `${text} `); await p.click(".chat-col .composer .send"); await p.waitForSelector("dialog[open]"); };
    p.shot = async n => { if (process.env.SHOTS) { await p.waitForTimeout(450); await p.screenshot({ path: path.join(process.env.SHOTS, `${n}.png`) }); } };
    p.theme = t => p.evaluate(async t => { const m = performance.getEntriesByType("resource").map(r => r.name).find(n => n.endsWith("/js/store.js")); (await import(m)).setPref("theme", t); }, t);
    await p.goto(`${URL}/#/`); await p.waitForSelector(".me-row", { state: "attached" }); p.id = (await p.api("get", "/auth/me")).id;
    return p;
  };
  const ada = await person("ada", "Ada"), bora = await person("bora", "Bora"), phone = await person("cem", "Cem", true);
  const s = await ada.api("post", "/servers", { name: "Ev", template: "bos" }), ch = s.channels.find(c => c.kind === "text").id;
  for (const p of [bora, phone]) { await p.api("post", `/invites/${s.invite}`); await p.api("patch", "/me", { settings: { micChecked: true } }); } await ada.api("patch", "/me", { settings: { micChecked: true } });
  await bora.api("post", "/friends", { user_id: ada.id }); await ada.api("put", `/friends/${bora.id}`);
  const room = (await ada.api("post", `/servers/${s.id}/channels`, { name: "Salon", kind: "voice" })).id;
  for (const p of [ada, bora, phone]) { await p.reload(); await p.waitForSelector(".me-row", { state: "attached" }); await p.open(`k/${ch}`); }

  await step("müsaitlik: sürükleyerek, parmakla ve klavyeyle boyanır, ısı ve en uygun zaman çıkar", async () => {
    await ada.command("/musait Film gecesi"); await ada.shot("plan-kur"); await ada.click('dialog footer .primary'); await ada.waitForSelector(".av-grid");
    const cell = async (p, i) => { const r = await p.locator(`.av-cell[data-i="${i}"]`).boundingBox(); return [r.x + r.width / 2, r.y + r.height / 2]; };
    await ada.waitForTimeout(600); const [a, b] = [await cell(ada, 1), await cell(ada, 9)]; await ada.mouse.move(...a); await ada.mouse.down(); await ada.mouse.move(...b, { steps: 6 }); await ada.mouse.up();
    assert.equal(await ada.locator('.av-cell[aria-pressed="true"]').count(), 6); await ada.waitForSelector('.av-saved:has-text("Kaydedildi")');
    await bora.click(".av-card button.primary"); await bora.waitForSelector(".av-grid"); await bora.waitForFunction(() => document.querySelector('.av-cell[data-i="2"] b').textContent === "1");
    await bora.locator('.av-cell[tabindex="0"]').focus(); for (const k of ["ArrowDown", "ArrowDown", "Space", "Shift+ArrowDown"]) await bora.keyboard.press(k); // 2 ve 3
    assert.equal(await bora.locator('.av-cell[aria-pressed="true"]').count(), 2); await ada.waitForFunction(() => document.querySelector('.av-cell[data-i="2"] b').textContent === "2");
    await phone.locator(".av-card button.primary").tap(); await phone.waitForSelector(".av-grid"); await phone.waitForTimeout(500); const cdp = await phone.context().newCDPSession(phone), [x, y] = await cell(phone, 2), [x2, y2] = await cell(phone, 4);
    for (const [type, px, py] of [["touchStart", x, y], ["touchMove", x, (y + y2) / 2], ["touchMove", x2, y2], ["touchEnd"]]) await cdp.send("Input.dispatchTouchEvent", { type, touchPoints: px ? [{ x: px, y: py }] : [] });
    assert.equal(await phone.locator('.av-cell[aria-pressed="true"]').count(), 3); await ada.waitForFunction(() => document.querySelector('.av-cell[data-i="2"] b').textContent === "3");
    assert(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.querySelector(".av-grid").scrollWidth <= document.querySelector(".av-grid").clientWidth + 1)); await phone.shot("plan-telefon");
    await ada.shot("plan-tablo"); assert.match(await ada.textContent(".av-pick"), /3 kişiden 3 kişi/); await phone.keyboard.press("Escape"); await bora.keyboard.press("Escape"); await phone.shot("plan-kart-telefon");
    await ada.click('.av-pick button:has-text("Bunu seç")'); await ada.click('dialog:last-of-type button:has-text("Etkinliği oluştur")'); await bora.waitForSelector('.av-card a:has-text("Etkinliğe bak")'); await bora.shot("plan-secildi");
    const ev = await bora.api("get", `/servers/${s.id}/events`); assert.equal(ev.length, 1); assert.equal(new Date(ev[0].starts_at).getHours(), await ada.evaluate(ms => new Date(ms).getHours(), ev[0].starts_at));
  });
  await step("hızlı karar: çark ve kura sunucunun seçtiğinde durur", async () => {
    await ada.command("/karar Ne yesek?"); await ada.fill("dialog textarea", "Pizza\nDöner\nMantı\nLahmacun\nMakarna"); await ada.shot("cark-kur"); await ada.click("dialog footer .primary");
    await bora.waitForSelector(".kr-card.busy"); await bora.waitForTimeout(1200); await bora.shot("cark-donuyor"); assert.equal(await bora.textContent(".kr-result"), "Dönüyor…"); await bora.waitForSelector(".kr-card.done"); await bora.shot("cark-durdu");
    const m = (await bora.api("get", `/channels/${ch}/messages`)).messages.at(-1); assert.equal(await bora.textContent(".kr-result"), m.meta.options[m.meta.result]);
    const under = p => p.evaluate(() => { const r = document.querySelector(".kr-pin").getBoundingClientRect(), svg = document.querySelector(".kr-disc svg"); const q = svg.createSVGPoint(); q.x = r.left + r.width / 2; q.y = r.bottom + 12; return [...svg.querySelectorAll("path")].findIndex(e => e.isPointInFill(q.matrixTransform(e.getScreenCTM().inverse()))); });
    assert.equal(await under(bora), m.meta.result); await phone.waitForSelector(".kr-card.done"); assert.equal(await under(phone), m.meta.result);
    await bora.click('.kr-card button:has-text("Çıkarıp çevir")'); await ada.waitForFunction(() => document.querySelectorAll(".kr-card.done").length === 2); assert.equal((await ada.api("get", `/channels/${ch}/messages`)).messages.at(-1).meta.options.length, 4);
    await ada.command("/karar"); await ada.click('[role=radio]:has-text("Kim seçecek")'); await ada.waitForSelector(".kr-person"); await ada.shot("kura-kur"); await ada.click("dialog footer .primary"); await phone.waitForSelector(".kr-card.who.busy"); await phone.waitForSelector(".kr-card.who.done"); await phone.shot("kura-telefon");
  });
  await step("zaman kapsülü: içerik açılmadan gelmez, zamanı gelince törenle açılır", async () => {
    const seen = []; bora.on("websocket", w => w.on("framereceived", f => seen.push(String(f.payload)))); bora.on("response", async r => { if (/\/api\//.test(r.url())) seen.push(await r.text().catch(() => "")); });
    await ada.command("/kapsul Yılbaşı sözümüz: birlikte tatil"); await ada.click('.cap-chips button:has-text("Bir hafta")'); await ada.shot("kapsul-kur");
    await ada.click("dialog footer .primary"); await bora.waitForSelector(".cap-card.sealed .poll-clock"); await bora.shot("kapsul-kapali"); await bora.reload(); await bora.waitForSelector(".cap-card.sealed .poll-clock"); assert(!seen.join().includes("birlikte tatil")); assert(!(await bora.content()).includes("birlikte tatil"));
    const quick = await ada.api("post", `/channels/${ch}/capsules`, { content: "Sürpriz **parti**", open_at: Date.now() + 32_000 }); await bora.waitForSelector(`.msg[data-id="${quick.id}"] .cap-card.sealed`);
    await bora.waitForSelector(`.msg[data-id="${quick.id}"] .cap-card.ready`, { timeout: 50_000 }); await bora.waitForSelector('.k-system:has-text("zaman kapsülü açıldı")'); await bora.shot("kapsul-hazir"); assert.equal(await bora.locator(`.msg[data-id="${quick.id}"] .msg-content:visible`).count(), 0);
    await bora.click(`.msg[data-id="${quick.id}"] .cap-card button`); await bora.waitForTimeout(380); if (process.env.SHOTS) await bora.screenshot({ path: path.join(process.env.SHOTS, "kapsul-aciliyor.png") }); await bora.waitForSelector(`.msg[data-id="${quick.id}"] .msg-text strong`); await bora.shot("kapsul-acik");
    await bora.reload(); await bora.waitForSelector(`.msg[data-id="${quick.id}"] .msg-text:visible`);
    await ada.click('.cap-card.sealed button:has-text("Vazgeç")'); await ada.click('dialog button:has-text("Sil")'); await bora.waitForSelector(".cap-card.sealed", { state: "detached" });
  });
  const picture = (p, hue, w = 900, hgt = 600) => p.evaluate(async ([hue, w, hgt]) => { const c = document.createElement("canvas"); c.width = w; c.height = hgt; const g = c.getContext("2d"), l = g.createLinearGradient(0, 0, w, hgt); l.addColorStop(0, `hsl(${hue} 70% 60%)`); l.addColorStop(1, `hsl(${hue + 60} 70% 30%)`); g.fillStyle = l; g.fillRect(0, 0, w, hgt); g.fillStyle = "#fff"; g.beginPath(); g.arc(w / 2, hgt / 2, 90, 0, 7); g.fill(); const b = await new Promise(r => c.toBlob(r, "image/png")); return [...new Uint8Array(await b.arrayBuffer())]; }, [hue, w, hgt]).then(a => Buffer.from(a));
  await step("ortak albüm: yükleme, sohbetten ekleme, açıklama, slayt", async () => {
    await ada.command("/album"); await ada.click('dialog button:has-text("Yeni albüm")'); await ada.fill("dialog:last-of-type input", "Yaz tatili"); await ada.click('dialog:last-of-type footer .primary'); await ada.waitForSelector('.al-head h2:has-text("Yaz tatili")');
    const files = []; for (let i = 0; i < 6; i++) files.push({ name: `foto${i}.png`, mimeType: "image/png", buffer: await picture(ada, i * 55, i % 2 ? 600 : 900, i % 2 ? 800 : 600) });
    const [pick] = await Promise.all([ada.waitForEvent("filechooser"), ada.click('.al-head button:has-text("Ekle")')]); await pick.setFiles(files); await ada.waitForFunction(() => document.querySelectorAll(".al-photo img").length === 6); await ada.shot("album");
    const up = await (await bora.context().request.post(`${URL}/api/uploads`, { data: await picture(bora, 300), headers: { "Content-Type": "image/png", "X-Filename": "deniz.png" } })).json(); const m = await bora.api("post", `/channels/${ch}/messages`, { content: "Deniz", attachments: [{ url: up.url, w: 900, h: 600 }] });
    await phone.locator(`.msg[data-id="${m.id}"]`).focus(); await phone.keyboard.press("Enter"); await phone.click('.menu button:has-text("Albüme ekle")'); await phone.click(".al-row"); await ada.waitForFunction(() => document.querySelectorAll(".al-photo").length === 7); await phone.click('.toast button:has-text("Albümü aç")'); await phone.waitForFunction(() => document.querySelectorAll(".al-photo").length === 7); await phone.shot("album-telefon");
    await ada.click('.al-head button:has-text("Slayt")'); await ada.waitForSelector(".sl-stage img"); await ada.click('.sl [aria-label="Açıklama yaz"]'); await ada.fill("dialog:last-of-type input", "İlk gün"); await ada.click("dialog:last-of-type footer .primary"); await ada.waitForSelector('.sl-cap:has-text("İlk gün")');
    const src = () => ada.evaluate(() => [...document.querySelectorAll(".sl-stage img")].at(-1).src); const first = await src(); await ada.waitForFunction(() => document.querySelectorAll(".sl-stage img").length === 2, null, { timeout: 7000, polling: 30 }); if (process.env.SHOTS) { await ada.waitForTimeout(350); await ada.screenshot({ path: path.join(process.env.SHOTS, "slayt-gecis.png") }); } assert.notEqual(await src(), first);
    await ada.keyboard.press("ArrowLeft"); await ada.waitForTimeout(500); assert.equal(await src(), first); await ada.keyboard.press("Escape"); await ada.waitForSelector(".sl", { state: "detached" }); await ada.click('[aria-label="Albümlere dön"]'); await ada.waitForSelector(".al-tile"); await ada.shot("albumler");
    await bora.api("delete", `/messages/${m.id}`); await phone.waitForFunction(() => document.querySelectorAll(".al-photo").length === 6); // sahibi mesajını sildi
    await ada.keyboard.press("Escape"); await phone.keyboard.press("Escape");
  });
  const amb = p => p.evaluate(async () => { const m = performance.getEntriesByType("resource").map(r => r.name).find(n => n.endsWith("/js/views/ambience.js")); return m ? (await import(m)).state() : null; });
  const sounds = async (p, want) => { let st; for (let i = 0; i < 60; i++) { st = await amb(p); if (st && st.parts.sort().join() === want && st.gain > .1) break; await p.waitForTimeout(200); } assert.equal(st.parts.join(), want); assert.equal(st.context, "running"); assert(st.gain > .1); };
  await step("ortam sesi: kapalıyken ses bağlamı yok, oda havası herkese gider, sağırlaşınca durur", async () => {
    assert.equal(await amb(ada), null);
    await ada.command("/ortam"); await ada.click('dialog button:has-text("Kamp ateşi")'); await ada.waitForFunction(() => document.querySelector(".amb-slot:not([hidden])")); await sounds(ada, "deniz,somine"); await ada.shot("ortam"); await ada.keyboard.press("Escape"); await ada.open("arkadaslar"); assert.equal((await amb(ada)).context, "running");
    await ada.click('.amb-slot [aria-label="Bende durdur"]'); await ada.waitForTimeout(700); assert.equal((await amb(ada)).context, null); await ada.waitForSelector(".amb-slot", { state: "hidden" });
    for (const p of [ada, bora]) { await p.open(`k/${room}`); await p.click('.voice-stage button:has-text("Sese katıl")'); await p.waitForSelector(".vc-leave"); }
    await ada.click('.voice-dock [aria-label="Ortam sesleri"]'); await ada.click('dialog [role=radio]:has-text("Odada herkes")'); await ada.click('dialog button:has-text("Gece treni")'); await bora.waitForSelector('.amb-slot:has-text("Oda havası")'); await sounds(bora, "tren,yagmur"); await ada.shot("oda-havasi"); await bora.shot("oda-havasi-bora");
    await bora.keyboard.press("Control+Shift+D"); await bora.waitForTimeout(700); assert.equal((await amb(bora)).context, null); await bora.keyboard.press("Control+Shift+D"); await bora.waitForTimeout(1500); assert.equal((await amb(bora)).context, "running");
    await bora.click('.voice-dock [aria-label="Ortam sesleri"]'); await bora.click('dialog [role=radio]:has-text("Odada herkes")'); await bora.click('dialog button:has-text("Odada durdur")'); await bora.waitForSelector('.toast:has-text("Ada ayarladı")'); await bora.keyboard.press("Escape"); // başkasının ayarı
    await ada.click('dialog button:has-text("Odada durdur")'); await bora.waitForFunction(() => document.querySelector(".amb-slot").hidden); await ada.keyboard.press("Escape");
  });
  await step("yayına çizme: izinli izleyenin çizgisi yayıncıda ve öteki izleyende adıyla görünür, izin kalkınca biter", async () => {
    await phone.open(`k/${room}`); await phone.click('.voice-stage button:has-text("Sese katıl")'); await phone.waitForSelector(".vc-leave");
    await ada.click('.voice-dock [aria-label="Ekranını paylaş"]'); await ada.waitForSelector("dialog .share-opts"); await ada.shot("yayin-ayar"); await ada.click('dialog footer .primary'); await bora.waitForFunction(() => document.querySelector(".t-screen video")?.videoWidth > 0);
    await bora.waitForSelector(".ink-pen:not([hidden])", { state: "attached" }); await phone.waitForTimeout(800); assert.equal(await phone.locator(".ink-pen:not([hidden])").count(), 0); // Cem arkadaş değil
    await bora.hover(".t-screen"); await bora.click(".ink-pen"); const r = await bora.locator(".t-screen .ink").boundingBox(); await bora.mouse.move(r.x + r.width * .3, r.y + r.height * .3); await bora.mouse.down();
    for (let i = 0; i <= 30; i++) await bora.mouse.move(r.x + r.width * (.3 + .2 * Math.sin(i / 5)), r.y + r.height * (.45 - .15 * Math.cos(i / 5))); await bora.mouse.up();
    await ada.waitForSelector('.t-screen .ink-stroke:has-text("Bora")'); await phone.waitForSelector('.t-screen .ink-stroke:has-text("Bora")'); await bora.click(".ink-emoji >> nth=4"); await bora.mouse.click(r.x + r.width * .7, r.y + r.height * .5); await ada.waitForSelector('.ink-who.ping:has-text("❤️")'); await ada.shot("cizim-yayinci"); await bora.shot("cizim-izleyen");
    const close = (a, b) => assert(Math.abs(a - b) < .02, `${a} ${b}`), rel = p => p.evaluate(() => { const b = document.querySelector(".t-screen .ink").getBoundingClientRect(), t = document.querySelector(".t-screen video").getBoundingClientRect(); return [b.width / b.height, b.width <= t.width + 1]; }); for (const p of [ada, bora, phone]) { const [k, inside] = await rel(p); close(k, 16 / 9); assert(inside); }
    await bora.focus(".t-screen .ink"); await bora.keyboard.press("ArrowRight"); await bora.keyboard.press("6"); await bora.keyboard.press("Enter"); await ada.waitForSelector('.ink-who.ping:has-text("🔥")'); await ada.waitForSelector(".ink-stroke", { state: "detached" }); // kendiliğinden söner
    await ada.open(`k/${ch}`); await ada.waitForSelector(".self-view:not([hidden])"); await bora.keyboard.press("Enter"); await ada.waitForSelector(".self-view .ink-who"); await ada.shot("cizim-kucuk-pencere"); await ada.open(`k/${room}`);
    const pref = v => ada.evaluate(async v => { const m = performance.getEntriesByType("resource").map(r => r.name).find(n => n.endsWith("/js/store.js")); (await import(m)).setPref("streamDraw", v); }, v);
    await pref("herkes"); await phone.waitForSelector(".ink-pen:not([hidden])", { state: "attached" }); await pref("kapali"); await bora.waitForSelector('.toast:has-text("Yayıncı çizmeyi kapattı")'); await phone.waitForSelector(".ink-pen[hidden]", { state: "attached" });
  });
  await step("açık ve karakterli temada, azaltılmış harekette kartlar okunur ve çalışır", async () => {
    await bora.open(`k/${ch}`); await bora.theme("gun"); await bora.shot("gun-sohbet"); await bora.evaluate(() => { document.documentElement.dataset.motion = "az"; });
    await ada.api("post", `/channels/${ch}/decide`, { type: "wheel", title: "Hareketsiz", options: ["a", "b", "c"] }); await bora.waitForSelector('.kr-card.done:has-text("Hareketsiz")', { timeout: 1500 }); // beklemeden sonuç
    await bora.command("/musait Gündüz"); await bora.click("dialog footer .primary"); await bora.waitForSelector(".av-grid"); await bora.click('.av-day >> nth=0'); await bora.shot("gun-plan"); await bora.keyboard.press("Escape");
    await ada.open(`k/${ch}`); await ada.theme("piksel"); await ada.waitForTimeout(800); await ada.shot("karakter-sohbet"); await ada.command("/ortam"); await ada.shot("karakter-ortam"); await ada.keyboard.press("Escape"); await phone.open(`k/${ch}`); await phone.command("/ortam"); await phone.shot("ortam-telefon");
  });
  assert.deepEqual(errors, []);
  await browser.close(); console.log("birlikte: tamam");
})().catch(async e => { console.error("✗", e.message.slice(0, 1500), errors); if (process.env.SHOTS) for (const [n, c] of (globalThis.browser?.contexts() || []).entries()) await c.pages()[0].screenshot({ path: path.join(process.env.SHOTS, `hata-${n}.png`) }).catch(() => {}); process.exitCode = 1; }).finally(() => { server.kill(); setTimeout(() => { fs.rmSync(data, { recursive: true, force: true }); process.exit(); }, 300); });
