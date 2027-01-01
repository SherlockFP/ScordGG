// Canlı demo arayüzü: node tests/bots.cjs [ekran-görüntüsü-klasörü]   (playwright gerekir). Kural: bot her yerde belli olur, kimseyi dürtmez.
const { chromium } = require("playwright");
const { spawn } = require("node:child_process");
const fs = require("node:fs"), os = require("node:os"), path = require("node:path"), assert = require("node:assert");

const PORT = process.env.PORT || 8125, URL = `http://127.0.0.1:${PORT}`, shots = process.argv[2], data = fs.mkdtempSync(path.join(os.tmpdir(), "scord-bots-"));
const server = spawn(process.env.PYTHON || "python", ["-m", "uvicorn", "server:app", "--port", PORT, "--log-level", "error"], { cwd: path.join(__dirname, ".."), stdio: "inherit", env: { ...process.env, SCORD_BOTS: "1", SCORD_DATABASE_FILE: path.join(data, "rooms.json") } });
const step = async (name, fn) => { await fn(); console.log("✓", name); };

(async () => {
  for (let i = 0; i < 75; i++) { try { if ((await fetch(`${URL}/healthz`)).ok) break; } catch { await new Promise(r => setTimeout(r, 200)); } }
  const browser = await chromium.launch(), ctx = await browser.newContext({ viewport: { width: 1366, height: 820 } });
  await ctx.addInitScript(() => { const WS = window.WebSocket; window.WebSocket = class extends WS { constructor(...a) { super(...a); window.__push = (t, d) => this.onmessage?.({ data: JSON.stringify({ t, d }) }); } }; });
  const p = await ctx.newPage(), errors = []; p.setDefaultTimeout(8000); p.on("pageerror", e => errors.push(e.message));
  await p.goto(URL); await p.waitForSelector("form"); if (!(await p.locator("[name=name]").count())) await p.click(".auth-switch button");
  await p.fill("[name=username]", "ece"); await p.fill("[name=name]", "Ece"); await p.fill("[name=password]", "parola1234"); await p.click("button[type=submit]");
  await step("sunucusu olmayan ana sayfadan demoya girer", async () => {
    await p.locator(".demo-card button", { hasText: "Canlı demoya göz at" }).click();
    await p.locator(".side-title .demo-tag").waitFor(); await p.locator(".composer-input").waitFor();
    for (const where of [".side-title", ".members h2"]) await p.locator(where, { hasText: "1000 bot, 1 üye" }).waitFor();
  });
  await step("insan olmayan her yazarın ve üyenin yanında BOT yazar", async () => {
    await p.waitForSelector(".member .bot-tag");
    assert.deepEqual(await p.evaluate(() => [...document.querySelectorAll(".msg-head, .member")].filter(e => !e.querySelector(".bot-tag")).map(e => e.querySelector(".msg-name, b.ellipsis").textContent)), ["Ece"]);
  });
  await step("bot profili açıklamalı, arkadaşlık, mesaj ve arama yok", async () => {
    await p.locator(".member", { has: p.locator(".bot-tag") }).first().click(); await p.locator(".pf-bot", { hasText: "gerçek bir kişi değil" }).waitFor(); await p.locator(".pf-foot").waitFor();
    assert.equal(await p.locator('.pf [aria-label="Ara"], .pf [aria-label="El salla"], .pf-send, .pf-friend').count(), 0); await p.keyboard.press("Escape");
  });
  await step("bot musun diye sorana bir bot dürüstçe cevap verir", async () => {
    await p.locator(".composer-input").fill("siz bot musunuz"); await p.keyboard.press("Enter");
    const answer = p.locator(".msg", { has: p.locator(".msg-reply", { hasText: "siz bot musunuz" }) }).first(); await answer.waitFor({ timeout: 25000 });
    assert.match((await answer.innerText()).split(/\d\d:\d\d/).pop(), /(bot|program|insan|kişi|kanlı|yazılım|yapay|otomatik|gerçek|rozet|klavye)/i); assert.ok(await answer.locator(".msg-head .bot-tag").count());
  });
  await step("selama karşılık gelir, bota karşı oyun oynanır ve rakibin bot olduğu yazar", async () => {
    await p.locator(".composer-input").fill("sa"); await p.keyboard.press("Enter");
    const hi = p.locator(".msg", { has: p.locator(".msg-reply", { hasText: /: ?sa$|^sa$|sa$/ }) }).first(); await hi.waitFor({ timeout: 20000 }); assert.match(await hi.innerText(), /as|aley/i);
    await p.locator(".composer-input").fill("/oyun xox"); await p.keyboard.press("Enter");
    await p.locator(".opponents input, .opponents").first().waitFor(); if (shots) { await p.waitForTimeout(1500); await p.screenshot({ path: path.join(shots, "bot-rakip.png") }); } await p.locator(".opponent", { hasText: "(bot)" }).first().click();
    if (shots) await p.screenshot({ path: path.join(shots, "bot-rakip.png") });
    await p.getByRole("button", { name: "Oyunu başlat" }).click();
    const card = p.locator(".game-card.xox").last(); await card.locator(".game-player .bot-tag").waitFor();
    for (let i = 0; i < 5 && !(await card.getByRole("button", { name: "Rövanş" }).count()); i++) { await card.locator(".xox-cell:enabled").first().click({ timeout: 15000 }).catch(() => {}); await p.waitForTimeout(600); }
    await card.getByRole("button", { name: "Rövanş" }).waitFor({ timeout: 15000 });
    if (shots) await p.screenshot({ path: path.join(shots, "bot-oyun.png") });
    await p.locator(".composer-input").fill("/oyun satranç"); await p.keyboard.press("Enter"); await p.locator(".opponent", { hasText: "(bot)" }).first().click();
    await p.getByRole("button", { name: "Oyunu başlat" }).click(); await p.locator(".game-card.satranc .tb-sub .bot-tag").waitFor();
    if (shots) await p.screenshot({ path: path.join(shots, "bot-satranc.png") });
  });
  await step("bot konuşması sessiz, kişiye seslenirse bildirilir", async () => {
    await p.waitForTimeout(800); const title = await p.title(); // önceki cevabın bildirimi otursun
    await p.evaluate(async () => {
      window.St = await import(new window.URL("js/store.js", document.querySelector("script[type=module]").src.replace(/js\/main\.js$/, "")).href);
      const s = [...St.S.servers.values()][0], ch = s.channels.find(c => c.name === "spor").id, author = [...St.S.users.values()].find(u => u.bot); St.setLevel(ch, "all");
      const say = (who, content, id) => __push("message", { server_id: s.id, message: { id: 8e14 + id, channel_id: ch, author: who, content, kind: "text", reply_to: null, thread_id: null, thread: null, attachments: [], meta: {}, reactions: [], edited_at: null, pinned: false, created_at: Date.now() } });
      say(author, "bot konuşuyor", 1); say({ ...author, id: 7, bot: undefined, name: "Deniz" }, "insan konuşuyor", 2);
      __push("notification", { id: 1, kind: "mention", actor: author, data: { channel_id: ch, server_id: s.id, message_id: 1, text: "baksana" }, created_at: Date.now() });
    });
    await p.locator(".toast", { hasText: "insan konuşuyor" }).waitFor(); await p.locator(".toast", { hasText: "(bot)" }).waitFor();
    assert.equal(await p.locator(".toast", { hasText: "bot konuşuyor" }).count(), 0); assert.equal(await p.title(), title);
  });
  for (const b of await p.locator(".toast [aria-label=Kapat]").all()) await b.click({ timeout: 1500 }).catch(() => {}); // telefonda üst çubuğu örter
  if (shots) for (const th of ["klasik", "gun", "terminal"]) for (const w of [1366, 390]) {
    await p.evaluate(th => St.setPref("theme", th), th); await p.setViewportSize({ width: w, height: 820 }); await p.waitForTimeout(1200);
    if (w === 390) { await p.locator(".nav-toggle:visible").first().click(); await p.waitForTimeout(500); }
    await p.screenshot({ path: path.join(shots, `bot-${th}-${w}.png`) });
    if (w === 390) await p.locator(".scrim").click({ position: { x: 380, y: 400 } });
  }
  assert.deepEqual(errors, []); await browser.close();
})().catch(e => { console.error(e); process.exitCode = 1; }).finally(() => { server.kill(); setTimeout(() => { fs.rmSync(data, { recursive: true, force: true }); process.exit(); }, 400); });
