// Akış, tarayıcıda üç kişiyle: node tests/akis.cjs [ekran-görüntüsü-klasörü]   (playwright gerekir; dış kaynaklar taklit edilir)
const { chromium } = require("playwright"), { spawn } = require("child_process"), fs = require("fs"), path = require("path"), os = require("os"), assert = require("assert");
const PORT = process.env.PORT || 8126, URL = `http://127.0.0.1:${PORT}`, shots = process.argv[2], data = fs.mkdtempSync(path.join(os.tmpdir(), "akis-"));
const srv = spawn(process.env.PYTHON || "python", ["-m", "uvicorn", "server:app", "--port", PORT, "--log-level", "warning"], { cwd: path.join(__dirname, ".."), stdio: "inherit", env: { ...process.env, SCORD_DATABASE_FILE: data + "/rooms.json", SCORD_GUNDEM: "0" } });
const errors = []; let failed = 0;
(async () => {
  for (let i = 0; i < 60; i++) { try { if ((await fetch(URL + "/healthz")).ok) break; } catch { } await new Promise(r => setTimeout(r, 200)); }
  const b = await chromium.launch();
  const person = async (u, name, o = {}) => {
    const c = await b.newContext({ viewport: { width: 1366, height: 860 }, ...o }), p = await c.newPage(); p.setDefaultTimeout(8000);
    p.on("pageerror", e => errors.push(u + ": " + e.message)); p.on("console", m => m.type() === "error" && !/401|AudioContext|ERR_/.test(m.text()) && errors.push(u + ": " + m.text()));
    p.api = (m, u, b) => p.evaluate(async ([m, u, b]) => { const r = await fetch("/api" + u, { method: m, headers: { "Content-Type": "application/json" }, body: b && JSON.stringify(b) }); return r.json(); }, [m, u, b]);
    p.shot = async n => { if (!shots) return; await p.waitForTimeout(600); await p.screenshot({ path: `${shots}/${n}.png` }); };
    await p.goto(URL); await p.waitForSelector("form"); await p.api("POST", "/auth/register", { username: u, name, password: "parola1234" }); await p.goto(URL + "/#/akis"); await p.reload(); await p.waitForSelector(".feed-tabs"); return p;
  };
  const step = async (n, f) => { try { await f(); console.log("✓", n); } catch (e) { failed++; console.log("✗", n, e.message.split("\n").slice(0, 4).join(" | ")); } };
  const ada = await person("ada", "Ada Yılmaz"), berk = await person("berk", "Berk Aksoy"), ceren = await person("ceren", "Ceren Demir");
  const me = await ada.api("GET", "/auth/me"), bid = (await berk.api("GET", "/auth/me")).id;
  await ada.api("POST", "/friends", { user_id: bid }); await berk.api("PUT", `/friends/${me.id ?? me.user?.id}`);
  const png = (w, hh, c) => ada.evaluate(async ([w, hh, c]) => { const k = document.createElement("canvas"); k.width = w; k.height = hh; const x = k.getContext("2d"), g = x.createLinearGradient(0, 0, w, hh); g.addColorStop(0, c); g.addColorStop(1, "#0ea5e9"); x.fillStyle = g; x.fillRect(0, 0, w, hh); const bl = await new Promise(r => k.toBlob(r)); return [...new Uint8Array(await bl.arrayBuffer())]; }, [w, hh, c]).then(a => Buffer.from(a));
  await step("yazma, öneri, görünürlük, sayaç", async () => {
    await ada.click(".pc-who"); await ada.getByRole("menuitem", { name: /^Herkes/ }).click();
    await ada.fill(".post-new textarea", ""); await ada.type(".post-new textarea", "Bu akşam #HalıSaha var, gelen? @be");
    await ada.locator(".ac-item", { hasText: "Berk" }).waitFor(); await ada.shot("1-oneri"); await ada.keyboard.press("Enter");
    assert.match(await ada.inputValue(".post-new textarea"), /@berk $/);
    await ada.click(".post-new .btn.primary"); await ada.locator(".post .mention", { hasText: "Berk" }).waitFor();
    await ada.locator(".post a.tag", { hasText: "#HalıSaha" }).waitFor();
  });
  await step("taslak yenilemeden sonra durur", async () => {
    await ada.fill(".post-new textarea", "yarım kaldı"); await ada.reload(); await ada.waitForSelector(".post-new textarea");
    assert.equal(await ada.inputValue(".post-new textarea"), "yarım kaldı"); await ada.fill(".post-new textarea", "");
  });
  await step("takip, canlı düğme", async () => {
    await ceren.reload(); await ceren.locator(".post .post-head, .post header .icon-btn").first().click(); await ceren.getByRole("menuitem", { name: /takip et/ }).click();
    await ceren.locator(".toast", { hasText: "takip ediliyor" }).waitFor();
    await ceren.click('.feed-tabs [data-value="takip"]'); await ceren.locator(".post").first().waitFor();
    for (const t of ["İlk haber https://ornek.invalid/", "İkinci haber", "Üçüncü #HalıSaha"]) await ada.api("POST", "/posts", { content: t, visibility: "public" });
    await ceren.locator(".new-pill", { hasText: "3 yeni gönderi" }).waitFor(); await ceren.shot("2-dugme"); await ceren.click(".new-pill"); await ceren.locator(".post", { hasText: "Üçüncü" }).waitFor();
  });
  await step("anket", async () => {
    await berk.reload(); await berk.waitForSelector(".post-new"); await berk.click('[aria-label="Anket"]');
    await berk.fill(".post-new textarea", "Hangi harita?"); await berk.locator(".pc-option input").nth(0).fill("Mirage"); await berk.locator(".pc-option input").nth(1).fill("Inferno"); await berk.shot("3-anket-yaz");
    await berk.click(".pc-who"); await berk.getByRole("menuitem", { name: /^Herkes/ }).click(); await berk.click(".post-new .btn.primary"); await berk.locator(".post-poll").waitFor();
    await ada.reload(); await ada.locator(".poll-pick", { hasText: "Inferno" }).click(); await ada.locator(".poll-row.mine", { hasText: "%100" }).waitFor();
  });
  await step("görseller, alıntı, yeniden paylaşım, kaydetme", async () => {
    const files = []; for (const [i, c] of ["#6366f1", "#ec4899", "#f59e0b", "#10b981"].entries()) files.push({ name: `f${i}.png`, mimeType: "image/png", buffer: await png(600 + i * 120, 500, c) });
    for (const n of [4, 3]) { const [ch] = await Promise.all([berk.waitForEvent("filechooser"), berk.click('.post-new [aria-label="Fotoğraf ya da video"]')]); await ch.setFiles(files.slice(0, n)); await berk.fill(".post-new textarea", `Gezi fotoğrafları ${n}`); await berk.click(".post-new .btn.primary"); await berk.locator(".post", { hasText: `fotoğrafları ${n}` }).waitFor(); }
    const post = ceren.locator(".post", { hasText: "İkinci haber" }).last(); await post.locator(".again").click(); await ceren.getByRole("menuitem", { name: "Yeniden paylaş", exact: true }).click(); assert.equal(await post.locator(".again").getAttribute("aria-pressed"), "true");
    await post.locator(".again").click(); await ceren.getByRole("menuitem", { name: "Alıntıla" }).click(); await ceren.fill("dialog .post-new textarea", "Buna katılıyorum"); await ceren.click("dialog .pc-who"); await ceren.getByRole("menuitem", { name: /^Herkes/ }).click(); await ceren.shot("4-alinti"); await ceren.click("dialog .post-new .btn.primary");
    await ceren.locator(".post", { hasText: "Buna katılıyorum" }).locator(".quote-card").waitFor();
    await post.locator(".keep").click(); await post.locator(".like").click(); await ceren.goto(URL + "/#/akis/kayitlar"); await ceren.locator(".post", { hasText: "İkinci haber" }).waitFor();
  });
  await step("yorum dalları", async () => {
    await ceren.locator(".post .post-meta a").first().click(); await ceren.fill(".comment-new textarea", "İlk yorum"); await ceren.keyboard.press("Enter"); await ceren.locator(".comment", { hasText: "İlk yorum" }).waitFor();
    const h = await ceren.evaluate(() => location.hash); await ada.goto(URL + "/" + h); await ada.locator(".comment", { hasText: "İlk yorum" }).getByRole("button", { name: "Yanıtla" }).click(); await ada.fill(".comment-new textarea", "Buna yanıtım var"); await ada.keyboard.press("Enter");
    await ada.locator(".comment-kids .comment", { hasText: "yanıtım" }).waitFor(); await ceren.locator(".comment-kids .comment", { hasText: "yanıtım" }).waitFor(); await ada.locator(".post.opened .like").click(); await ada.shot("5-dal");
    await ada.locator(".post-stats button", { hasText: "beğeni" }).click(); await ada.locator(".ppl", { hasText: "Ceren" }).waitFor(); await ada.shot("6-begenenler"); await ada.keyboard.press("Escape");
  });
  await step("gündem ve yorum", async () => {
    await ada.route("**/api/gundem", r => r.fulfill({ json: { sources: [{ id: "shiftdelete", name: "ShiftDelete.Net", live: true }, { id: "bluesky", name: "Bluesky", live: false }], items: [{ id: "a", source: "shiftdelete", category: "teknoloji", title: "Yeni işlemci", url: "https://shiftdelete.net/a", author: "Ada", at: Date.now() - 6e5 }] } }));
    await ada.goto(URL + "/#/akis/gundem"); const out = ada.locator(".out"); await out.waitFor(); await ada.shot("7-gundem");
    assert.match(await ada.textContent(".feed-note"), /SCORD gönderisi değildir.*Bluesky/); assert.equal(await out.locator(".out-title").getAttribute("rel"), "noopener noreferrer nofollow"); assert.equal(await ada.locator(".out img").count(), 0);
    await ada.locator('.out-tabs [data-value="oyun"]').click(); await out.waitFor({ state: "detached" }); await ada.locator('.out-tabs [data-value="teknoloji"]').click(); await out.getByRole("button", { name: "Yorumla" }).click();
    await ada.locator("dialog .out-card", { hasText: "SCORD dışından" }).waitFor(); await ada.keyboard.press("Escape"); await ada.click('.feed-tabs [data-value="sana"]'); await ada.waitForSelector(".post");
  });
  await step("sayfa", async () => { await ada.evaluate(() => document.querySelector(".feed-page").scrollTo(0, 0)); await ada.shot("9-akis"); await berk.goto(URL + "/#/akis"); await berk.reload(); await berk.waitForSelector(".post"); await berk.evaluate(() => document.querySelector(".feed-page").scrollTo(0, 500)); await berk.shot("10-gorseller"); });
  await step("gizle, geri al, sessize al, raporla", async () => {
    await berk.evaluate(() => document.querySelector(".feed-page").scrollTo(0, 0)); const post = berk.locator(".post", { hasText: "Buna katılıyorum" }); await post.locator("header .icon-btn").click(); await berk.shot("11-menu"); await berk.getByRole("menuitem", { name: "Bu gönderiyi gizle" }).click(); await berk.locator(".post-hidden").waitFor(); await berk.shot("12-gizli"); await berk.locator(".post-hidden button").click();
    await post.locator("header .icon-btn").click(); await berk.getByRole("menuitem", { name: "Raporla" }).click(); await berk.click("dialog .btn.primary"); await post.waitFor({ state: "detached" });
    await berk.click('[aria-label="Akış ayarları"]'); await berk.shot("13-ayarlar"); await berk.keyboard.press("Escape");
  });
  await step("sonsuz kaydırma, geri dönünce yer", async () => {
    for (let i = 0; i < 9; i++) await ceren.api("POST", "/posts", { content: `dolgu ${i}\nikinci satır`, visibility: "public" });
    await ada.evaluate(() => 0); const ids = await ada.evaluate(async () => (await (await fetch("/api/akis")).json()).posts.length); console.log("  ilk sayfa", ids);
    await ada.goto(URL + "/#/akis/takip"); await ada.goto(URL + "/#/akis/sana"); await ada.reload(); await ada.waitForSelector(".post"); await ada.evaluate(() => document.querySelector(".feed-page").scrollTo(0, 1500)); await ada.waitForTimeout(400);
    const seen = () => ada.evaluate(() => { const top = document.querySelector(".feed-page").getBoundingClientRect().top, e = [...document.querySelectorAll(".post")].find(x => x.getBoundingClientRect().bottom > top + 60); return [e.dataset.post, Math.round(e.getBoundingClientRect().top)]; });
    const was = await seen(); await ada.evaluate(id => location.hash = `#/gonderi/${id}`, was[0]); await ada.waitForSelector(".post.opened"); await ada.goBack(); await ada.waitForSelector(".feed-tabs"); await ada.waitForTimeout(300); const now = await seen(); assert.equal(now[0], was[0]); assert(Math.abs(now[1] - was[1]) < 6, `${was} ${now}`);
  });
  await step("etiket sayfası, profil", async () => { await ada.goto(URL + "/#/akis/etiket/halısaha"); await ada.locator(".post").nth(1).waitFor(); await ada.shot("14-etiket"); await ada.locator(".post-author").first().click(); await ada.waitForSelector(".pf-follow"); await ada.shot("15-profil"); await ada.getByRole("button", { name: "Profilin tamamı" }).click(); await ada.locator('[data-value="gonderiler"]').click(); await ada.locator("dialog .post").first().waitFor(); await ada.shot("16-profil-gonderi"); await ada.keyboard.press("Escape"); });
  
  await step("390 piksel: taşma yok, hedefler büyük", async () => {
    const c = await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, storageState: await berk.context().storageState() }), p = await c.newPage(); p.on("pageerror", e => errors.push(e.message)); await p.goto(URL + "/#/akis"); await p.waitForSelector(".post");
    assert.equal(await p.evaluate(() => { const f = document.querySelector(".feed-page"); return f.scrollWidth - f.clientWidth; }), 0);
    assert(await p.evaluate(() => [...document.querySelectorAll(".post-act, .feed-tabs button")].every(x => x.getBoundingClientRect().height >= 38)));
    if (shots) await p.screenshot({ path: `${shots}/390.png` });
  });
  await b.close(); srv.kill("SIGKILL"); fs.rmSync(data, { recursive: true, force: true }); console.log(errors.length || failed ? errors : "akış: tamam"); process.exit(errors.length || failed ? 1 : 0);
})().catch(e => { console.error(e); srv.kill("SIGKILL"); process.exit(1); });
