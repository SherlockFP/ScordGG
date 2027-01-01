// Sokak arayüzü: node tests/street.cjs   (playwright gerekir, kendi sunucusunu boş veriyle açar)
const { chromium } = require("playwright");
const { spawn } = require("node:child_process");
const fs = require("node:fs"), os = require("node:os"), path = require("node:path"), assert = require("node:assert");

const PORT = process.env.PORT || 8127, URL = `http://127.0.0.1:${PORT}`, data = fs.mkdtempSync(path.join(os.tmpdir(), "scord-street-"));
const server = spawn(process.env.PYTHON || "python", ["-m", "uvicorn", "server:app", "--port", PORT, "--log-level", "warning"], { cwd: path.join(__dirname, ".."), stdio: "inherit", env: { ...process.env, SCORD_DATABASE_FILE: path.join(data, "rooms.json") } });
const errors = [], step = async (name, fn) => { await fn(); console.log("✓", name); }, box = ".chat-col .composer textarea";
const mod = (p, file, body) => p.evaluate(`import(document.querySelector("script[type=module]").src.replace("main.js", "") + "${file}").then(m => ${body})`);
const until = async (fn, what) => { for (let i = 0; i < 80; i++) { if (await fn()) return; await new Promise(r => setTimeout(r, 100)); } throw new Error(`beklenen olmadı: ${what}`); };

(async () => {
  for (let i = 0; i < 50; i++) { try { if ((await fetch(`${URL}/healthz`)).ok) break; } catch { await new Promise(r => setTimeout(r, 200)); } }
  const browser = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required"] });
  const person = async (username, name, { kind = "sokak", w = 1366, h = 820, touch = false, wait = ".me-row" } = {}) => {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch, permissions: ["microphone", "camera"] });
    const r = await ctx.request.post(`${URL}/api/auth/${name ? "register" : "login"}`, { data: { username, password: "parola1234", name } }); assert(r.ok(), username);
    await ctx.addInitScript(kind => {
      if (kind && !localStorage.scord_arayuz) localStorage.scord_arayuz = kind;
      if (navigator.mediaDevices) navigator.mediaDevices.getDisplayMedia = async () => { const c = Object.assign(document.createElement("canvas"), { width: 320, height: 180 }), g = c.getContext("2d"); setInterval(() => { g.fillStyle = `hsl(${Date.now() / 20 % 360} 60% 40%)`; g.fillRect(0, 0, 320, 180); }, 66); return c.captureStream(15); };
      window.__stages = 0; new MutationObserver(() => { window.__stages = Math.max(window.__stages, document.querySelectorAll(".voice-stage").length); }).observe(document, { childList: true, subtree: true });
    }, kind);
    const p = await ctx.newPage(); p.setDefaultTimeout(8000);
    p.on("pageerror", e => errors.push(`${username}: ${e.stack}`)); p.on("console", m => m.type() === "error" && !/ERR_FAILED|429/.test(m.text()) && errors.push(`${username}: ${m.text()}`));
    p.api = async (method, url, data) => { const r = await ctx.request[method](`${URL}/api${url}`, data ? { data } : {}), j = await r.json(); if (!r.ok()) throw new Error(`${url} ${j.detail}`); return j; };
    p.open = async hash => { await p.evaluate(h => { location.hash = `#/${h}`; }, hash); await p.waitForTimeout(400); };
    p.at = async hash => { await p.goto(`${URL}/#/${hash}`); await p.reload(); await p.waitForSelector(wait, { state: "attached" }); await p.waitForTimeout(500); };
    p.route = () => p.evaluate(() => location.hash); p.id = (await p.api("get", "/auth/me")).id;
    return p;
  };
  const ada = await person("ada", "Ada"), bora = await person("bora", "Bora", { kind: "" }), cem = await person("cem", "Cem", { kind: "" });
  for (const p of [ada, bora, cem]) await p.api("patch", "/me", { settings: { micChecked: true, arayuzSoruldu: true } });
  const make = async name => { const s = await ada.api("post", "/servers", { name, template: "bos" }); for (const p of [bora, cem]) await p.api("post", `/invites/${s.invite}`); const add = (name, kind, category = "") => ada.api("post", `/servers/${s.id}/channels`, { name, kind, category }); return { ...s, text: s.channels.find(c => c.kind === "text").id, plans: (await add("planlar", "text", "İşler")).id, hall: (await add("Salon", "voice", "Ses")).id, den: (await add("Kulis", "voice", "Ses")).id }; };
  const a = await make("Gece Kuşları"), b = await make("Lise Tayfa");
  await ada.api("post", "/friends", { username: "bora" }); await bora.api("put", `/friends/${ada.id}`);
  const dm = (await bora.api("post", "/dms", { user_ids: [ada.id] })).id;
  for (const p of [bora, cem, ada]) for (let i = 0; i < 3; i++) await p.api("post", `/channels/${a.text}/messages`, { content: Array(9).fill(`mesaj ${i}`).join("\n") });
  for (const p of [bora, cem]) await p.at(`k/${b.text}`);
  const pane = (p, name, where = ".band") => p.locator(`${where} .panes .side-link`, { has: p.locator(".name", { hasText: new RegExp(`^${name}`) }) });

  await step("adreste yer yoksa bütün sokak karşılar; seçilen oda açılır, kutu odağı alır", async () => {
    await ada.at(""); await ada.waitForSelector(".sokak-view"); assert.equal(await ada.locator(".block").count(), 4); await ada.waitForSelector("#app.in-street"); assert.equal(await ada.evaluate(() => { const b = document.querySelector(".main button"); b.focus(); return document.activeElement === b; }), false, "arkadaki oda odak almaz");
    await pane(ada, "planlar", `.block[data-id="${a.id}"]`).click(); await ada.waitForSelector(".sokak-view", { state: "detached" }); assert.equal(await ada.route(), `#/k/${a.plans}`);
    await until(() => ada.evaluate(b => document.activeElement === document.querySelector(b), box), "kutu odakta"); await ada.keyboard.type("yaz"); assert.equal(await ada.inputValue(box), "yaz"); await ada.fill(box, "");
  });
  await step("tık sayıları: aynı sunucu 1, öteki sunucunun son kanalı 1, başka kanalı 2, özel mesaj 1, arkadaş 1", async () => {
    await pane(ada, "genel").click(); await until(async () => await ada.route() === `#/k/${a.text}`, "genel");
    await ada.locator(".gate", { hasText: "LT" }).click(); await until(async () => await ada.route() === `#/k/${b.text}`, "öteki sunucu"); await pane(ada, "planlar").click(); await until(async () => await ada.route() === `#/k/${b.plans}`, "öteki kanal");
    await bora.api("post", `/channels/${dm}/messages`, { content: "orada mısın?" }); await ada.locator(".folk .waiting .side-link").click(); await until(async () => await ada.route() === `#/k/${dm}`, "özel mesaj"); await ada.bringToFront(); await until(() => mod(ada, "store.js", `!m.isUnread(m.channel(${dm}))`), "özel mesaj okundu");
    await ada.open(`k/${a.text}`); await until(() => ada.locator(".folk .near").count(), "arkadaş kaldırımda"); await ada.locator('.folk .near[aria-label^="Bora"], .folk .near [aria-label^="Bora"]').first().click(); await until(async () => await ada.route() === `#/k/${dm}`, "arkadaş");
  });
  await step("ışık: okunmamışta yalnızca cam, bahsetmede bütün pencere ve çağıranın yüzü; adı söyler", async () => {
    await ada.open(`k/${a.text}`); await bora.api("post", `/channels/${a.plans}/messages`, { content: "yeni" }); await until(() => pane(ada, "planlar").evaluate(e => e.matches(".unread:not(.pinged)")), "cam yandı");
    await bora.api("post", `/channels/${a.plans}/messages`, { content: `<@${ada.id}> bak` }); await until(() => pane(ada, "planlar").evaluate(e => e.matches(".pinged") && !!e.querySelector(".guest")), "pencere yandı");
    assert.match(await pane(ada, "planlar").getAttribute("aria-label"), /^planlar, okunmamış, 1 bahsetme, çağıran Bora/);
    await ada.keyboard.press("Alt+g"); await ada.waitForSelector(".sokak-view"); await ada.keyboard.press("Escape"); await ada.waitForSelector(".sokak-view", { state: "detached" }); await ada.waitForTimeout(700);
    assert(await pane(ada, "planlar").evaluate(e => e.matches(".pinged")), "Esc okundu saymamalı");
    await pane(ada, "planlar").click(); await until(() => pane(ada, "planlar").evaluate(e => !e.matches(".unread") && !e.querySelector(".guest")), "okununca söndü");
  });
  await step("sokak açıkken gelen mesaj okundu sayılmaz, dönünce sayılır; telefonun Geri tuşu kapatır", async () => {
    const unread = () => mod(ada, "store.js", `m.isUnread(m.channel(${a.plans}))`);
    await ada.keyboard.press("Alt+g"); await ada.waitForSelector(".sokak-view"); await bora.api("post", `/channels/${a.plans}/messages`, { content: "görünmüyor" }); await ada.waitForTimeout(1200); assert(await unread());
    await ada.goBack(); await ada.waitForSelector(".sokak-view", { state: "detached" }); assert.equal(await ada.route(), `#/k/${a.plans}`); await ada.bringToFront(); await until(async () => !await unread(), "dönünce okundu");
    await ada.keyboard.press("Alt+g"); await ada.waitForSelector(".sokak-view"); await pane(ada, "genel", `.block[data-id="${a.id}"]`).click(); await until(async () => await ada.route() === `#/k/${a.text}`, "seçildi"); await ada.goBack(); await until(async () => await ada.route() === `#/k/${a.plans}`, "seçtikten sonra Geri tek adımda önceki oda");
  });
  await step("klasikteki her satır ve düğme Sokak'ta da var", async () => {
    const names = (p, sel) => p.evaluate(sel => [...document.querySelectorAll(sel)].map(e => (e.matches(".side-link, .side-group") ? e.querySelector(".name, span")?.firstChild?.textContent || "" : e.getAttribute("aria-label") || e.textContent).split(",")[0].trim()).filter(Boolean), sel), rows = ":is(.side-link, .side-group, .icon-btn:not(.small), .me-card, .net-chip)";
    for (const hash of [`k/${a.text}`, "arkadaslar"]) {
      await mod(ada, "look.js", 'm.setArayuz("klasik")'); await ada.open(hash); await ada.waitForSelector(".rail"); const old = new Set(await names(ada, `.rail button, .sidebar ${rows}`));
      await mod(ada, "look.js", 'm.setArayuz("sokak")'); await ada.waitForSelector(".band .panes .side-link"); await ada.waitForTimeout(300); const now = new Set((await names(ada, `.gate, .plot button, .band ${rows}, .pavement button`)).map(n => n === "Evin" ? "Ana sayfa" : n));
      const lost = [...old].filter(n => !now.has(n) && !/^Sunucu pingi|^Bağlandı/.test(n) && !(n === a.name)); assert.deepEqual(lost, [], hash);
    }
  });
  await step("menüler: kanal, sunucu, kişi; kategori kapanır; sürükleyerek kanal ve sunucu sıralanır", async () => {
    await ada.open(`k/${a.text}`); const menu = async (at, text) => { await at.click({ button: "right" }); await ada.locator(".menu button", { hasText: text }).waitFor(); await ada.keyboard.press("Escape"); await ada.waitForSelector(".menu", { state: "detached" }); };
    await menu(pane(ada, "planlar"), "Kanal ayarları"); await menu(ada.locator(".gate", { hasText: "LT" }), "Sunucu bilgileri"); await menu(ada.locator(".folk .near").first(), "Bildirimler");
    await ada.locator(".house .side-title").click(); await ada.locator(".menu button", { hasText: "Takma adımı değiştir" }).waitFor(); await ada.keyboard.press("Escape");
    const group = ada.locator(".band .side-group button", { hasText: "İşler" }); await group.click(); await until(async () => !await pane(ada, "planlar").count(), "kategori kapandı"); await group.click(); await pane(ada, "planlar").waitFor();
    await pane(ada, "planlar").dragTo(pane(ada, "genel")); await until(() => mod(ada, "store.js", `m.S.servers.get(${a.id}).channels[0].id === ${a.plans}`), "kanal sırası");
    await ada.locator(".gate", { hasText: "LT" }).dragTo(ada.locator(".house.open .sign")); await until(() => mod(ada, "store.js", `[...m.S.servers.keys()][0] === ${b.id}`), "sunucu sırası");
  });
  await step("kapıdan yanıt doğru kişiye gider, açık sohbetin taslağına dokunmaz", async () => {
    await ada.open(`k/${a.text}`); await ada.fill(box, "yarım kalan"); await bora.api("post", `/channels/${dm}/messages`, { content: "duydun mu" }); const wait = ada.locator(".folk .waiting .side-link"); await wait.waitFor(); await wait.focus(); await ada.keyboard.press("r");
    await ada.waitForSelector(".door .msg"); await ada.keyboard.press("Escape"); await ada.waitForSelector(".door", { state: "detached" }); assert.equal(await ada.locator(".folk .waiting").count(), 1, "göndermeden kapatınca okunmamış kalır");
    await ada.locator("[data-reply]").click(); await ada.locator(".door textarea").fill("duydum"); await ada.keyboard.press("Enter"); await ada.waitForSelector(".door", { state: "detached" });
    await until(async () => (await bora.api("get", `/channels/${dm}/messages?limit=1`)).messages[0].content === "duydum", "yanıt gitti"); await until(async () => !await ada.locator(".folk .waiting").count(), "okundu"); assert.equal(await ada.inputValue(box), "yarım kalan"); assert.equal(await ada.route(), `#/k/${a.text}`);
  });
  await step("aramadayken arayüz değişir: aynı oturum, taslak ve kaydırma yerinde", async () => {
    for (const p of [bora, ada]) { await p.bringToFront(); await mod(p, "views/voice.js", `m.joinVoice(${a.hall})`); } const sound = () => mod(ada, "views/voice.js", "Object.values(m.V.stats.peers || {}).some(x => x.bitrate > 5)"); await until(sound, "ses akıyor");
    const call = () => mod(ada, "views/voice.js", "[m.V.channelId, m.V.since, m.V.status].join()"), was = await call(); await ada.evaluate(() => { const e = document.querySelector(".chat-scroll"); e.scrollTop = 200; window.__scroller = e; }); await ada.waitForTimeout(300); const top = await ada.evaluate(() => __scroller.scrollTop);
    for (const kind of ["klasik", "sokak"]) { await mod(ada, "look.js", `m.setArayuz("${kind}")`); await ada.waitForSelector(kind === "klasik" ? ".rail" : ".band"); await ada.waitForTimeout(400); assert.equal(await call(), was); assert.equal(await ada.inputValue(box), "yarım kalan"); assert(Math.abs(await ada.evaluate(() => document.querySelector(".chat-scroll") === __scroller ? __scroller.scrollTop : -999) - top) < 3, "kaydırma"); assert.equal(await ada.locator(".voice-dock").count(), 1); assert.equal(await ada.evaluate(() => document.documentElement.dataset.arayuz || "klasik"), kind); }
    await ada.waitForTimeout(1500); assert(await sound()); await ada.fill(box, "");
  });
  await step("pencerede içeridekiler görünür; kişi sürüklenerek taşınır", async () => {
    await mod(bora, "views/voice.js", "m.V.muted || m.toggleMute()"); await pane(ada, "Salon").locator(`.voice-person[data-id="${bora.id}"][aria-label="Bora, mikrofonu kapalı"] .icon`).waitFor(); await mod(ada, "music.js", 'm.addItems([{ kind: "yt", id: "aqz-KE-bpKQ" }])'); await pane(ada, "Salon").locator('.mb-row[aria-label^="Müzik botu"]').waitFor(); await mod(ada, "music.js", 'm.act("stop")');
    assert.match(await pane(ada, "Salon").getAttribute("aria-label"), /ses odası, içeride .*Bora/); await pane(ada, "Salon").locator(`.voice-person[data-id="${bora.id}"]`).dragTo(pane(ada, "Kulis")); await until(() => mod(ada, "store.js", `(m.S.voice.get(${a.den}) || []).some(s => s.user.id === ${bora.id})`), "taşındı"); await mod(bora, "views/voice.js", `m.joinVoice(${a.hall})`);
  });
  await step("Balkon: yayın başka kanalda solda kalır, tek sahne, sohbet okundu sayılır, odak modunda gizlenir", async () => {
    await mod(ada, "voice/engine.js", "m.startScreen()"); await ada.waitForSelector(".deck .voice-stage video"); await ada.evaluate(() => { window.__stages = 0; }); await ada.bringToFront();
    await bora.api("post", `/channels/${a.text}/messages`, { content: "balkonlu" }); await ada.evaluate(() => { const e = document.querySelector(".chat-scroll"); e.scrollTop = e.scrollHeight; }); await until(async () => !await mod(ada, "store.js", `m.isUnread(m.channel(${a.text}))`), "okundu");
    for (const hash of [`k/${a.hall}`, `k/${a.plans}`, "", `k/${a.hall}`, "arkadaslar"]) { await ada.open(hash); await until(async () => await ada.locator(".voice-stage").count() === 1, `sahne: ${hash}`); } assert.equal(await ada.evaluate(() => __stages), 1, "aynı anda iki sahne");
    await ada.open(`k/${a.text}`); await ada.keyboard.press("Control+Shift+F"); await ada.waitForSelector(".deck", { state: "detached" }); assert.equal(await ada.locator(".band").isVisible(), false); await ada.getByLabel("Odak modundan çık").last().click(); await ada.waitForSelector(".deck");
    await ada.locator(".deck").getByLabel("Diğer").click(); await ada.locator(".menu button", { hasText: "Sahneyi büyüt" }).click(); await until(async () => await ada.route() === `#/k/${a.hall}`, "büyütmek odaya götürür"); await until(async () => await ada.locator(".voice-stage").count() === 1, "odada tek sahne");
    await ada.open(`k/${a.text}`); await mod(ada, "views/voice.js", "m.leaveVoice()"); await ada.waitForSelector(".deck", { state: "detached" }); assert.equal(await ada.locator(".voice-stage").count(), 0);
  });
  await step("klavye: tek Tab durağı, oklar, Home ve End, Enter", async () => {
    await ada.open(`k/${a.text}`); assert.equal(await ada.locator('.row-of :is(button, [tabindex])[tabindex="0"]').count() + await ada.locator('.row-of button:not([tabindex])').count(), 1); await pane(ada, "genel").focus(); await ada.keyboard.press("Home"); assert.match(await ada.evaluate(() => document.activeElement.getAttribute("aria-label")), /^Evin/);
    await ada.keyboard.press("ArrowRight"); await ada.keyboard.press("End"); assert.equal(await ada.evaluate(() => document.activeElement.getAttribute("aria-label")), "Keşfet"); await pane(ada, "genel").focus(); await ada.keyboard.press("Alt+g"); await ada.waitForSelector(".sokak-view"); await ada.keyboard.press("Alt+g"); await ada.waitForSelector(".sokak-view", { state: "detached" }); assert(await pane(ada, "genel").evaluate(e => e === document.activeElement), "odak geri döner");
  });
  await step("dosya gelmezse klasik açılır", async () => {
    const p = await person("ada", "", { wait: ".rail" }); await p.context().route(/street\.js/, r => r.abort()); await p.at(`k/${a.text}`); await p.waitForSelector(".sidebar .side-link"); await p.waitForSelector(box); assert.equal(await p.locator(".toast", { hasText: "klasik arayüz açıldı" }).count(), 1); await p.context().close();
  });
  await step("öneri bir kez çıkar; Dene değiştirir, tek tıkla dönülür; klasik kullanıcı dosyayı indirmez", async () => {
    await cem.api("patch", "/me", { settings: { arayuzSoruldu: false } }); const got = []; cem.on("request", r => /street|layout-pick/.test(r.url()) && got.push(r.url())); await cem.at(`k/${a.text}`); await cem.waitForTimeout(8000); assert.deepEqual(got, [], "ilk gün önerilmez, dosya inmez");
    await cem.clock.setSystemTime(Date.now() + 2 * 864e5); await cem.at(`k/${a.text}`);
    await cem.waitForSelector(".ly-offer", { timeout: 15000 }); await cem.evaluate(() => document.querySelectorAll('.toast [aria-label="Kapat"]').forEach(b => b.click())); await cem.waitForTimeout(400); // iki gün sonrası "Kaçırdıkların" bildirimini de getirir
    await cem.locator(".ly-offer button", { hasText: "Dene" }).click(); await cem.waitForSelector(".sokak-view"); await cem.locator(".toast button", { hasText: "Klasiğe dön" }).click(); await cem.waitForSelector(".rail"); await cem.waitForTimeout(700); assert.equal((await cem.api("get", "/auth/me")).settings?.arayuzSoruldu ?? await mod(cem, "store.js", 'm.pref("arayuzSoruldu")'), true);
    await mod(cem, "lazy.js", 'm.openSettings("gorunum")'); await cem.locator(".ly", { hasText: "Sokak" }).click(); await cem.waitForSelector(".band"); await cem.locator(".ly", { hasText: "Klasik" }).click(); await cem.waitForSelector(".rail"); assert.equal(await cem.locator('.ly[aria-checked="true"] b').textContent(), "Klasik");
  });
  await step("telefon: yana taşma yok, hedefler 40 piksel, tek dokunuşla kanal ve mikrofon", async () => {
    const p = await person("ada", "", { w: 390, h: 844, touch: true }); await p.at(`k/${a.text}`); await pane(p, "planlar").tap(); await until(async () => await p.route() === `#/k/${a.plans}`, "kanal"); await p.locator(".me-row").getByLabel(/^Mikrofonu/).tap(); assert.equal(await mod(p, "views/voice.js", "m.V.muted"), true); await p.locator(".me-row").getByLabel(/^Mikrofonu/).tap();
    const small = await p.evaluate(() => [...document.querySelectorAll(".band .panes .side-link, .gate, .me-row button, .go-out, .side-group button")].filter(e => e.offsetParent).map(e => [e.getAttribute("aria-label") || e.textContent, e.offsetHeight]).filter(x => x[1] < 38)); assert.deepEqual(small, []);
    await p.locator(".go-out").tap(); await p.waitForSelector(".sokak-view"); for (const w of [390, 320]) { await p.setViewportSize({ width: w, height: 740 }); await p.waitForTimeout(200); assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.querySelector(".sv-row").scrollWidth <= innerWidth), `${w} taşma`); }
    await p.goBack(); await p.waitForSelector(".sokak-view", { state: "detached" }); await p.context().close();
  });
  await step("boştayken canlandırma yok; azaltılmış harekette hiçbir şey oynamaz", async () => {
    await ada.open(`k/${a.plans}`); await ada.waitForTimeout(900); assert.equal(await ada.evaluate(() => document.getAnimations().filter(x => x.playState === "running" && x.effect.target.closest?.(".band, .pavement, .deck")).length), 0);
    await ada.api("patch", "/me", { settings: { motion: "az" } }); await ada.waitForTimeout(300); await pane(ada, "genel").click(); await ada.waitForTimeout(40); assert.equal(await ada.evaluate(() => document.querySelector(".band .ben").getAnimations().length + document.querySelector(".chat-list").getAnimations().length), 0);
  });
  assert.deepEqual(errors, []); await browser.close(); console.log("Tamam, konsol hatası yok.");
})().catch(e => { console.error("✗", e.message, "\n", errors.join("\n")); process.exitCode = 1; }).finally(async () => { server.kill(); await new Promise(r => setTimeout(r, 300)); fs.rmSync(data, { recursive: true, force: true }); process.exit(); });
