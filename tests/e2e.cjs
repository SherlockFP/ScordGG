// Uçtan uca deneme: node tests/e2e.cjs [ekran-görüntüsü-klasörü]   (playwright gerekir)
const { chromium, devices } = require("playwright");
const { spawn } = require("node:child_process");
const fs = require("node:fs"), os = require("node:os"), path = require("node:path"), assert = require("node:assert");

const PORT = process.env.PORT || 8123, URL = `http://127.0.0.1:${PORT}`, shots = process.argv[2];
const data = fs.mkdtempSync(path.join(os.tmpdir(), "scord-e2e-"));
const server = spawn(process.env.PYTHON || "python", ["-m", "uvicorn", "server:app", "--port", PORT, "--log-level", "warning"],
  { cwd: path.join(__dirname, ".."), stdio: "inherit", env: { ...process.env, SCORD_DATABASE_FILE: path.join(data, "rooms.json") } });
const errors = [], pages = {};
const step = async (name, fn) => { await fn(); console.log("✓", name); };

(async () => {
  for (let i = 0; i < 50; i++) { try { if ((await fetch(`${URL}/healthz`)).ok) break; } catch { await new Promise(r => setTimeout(r, 200)); } }
  const browser = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required"] });
  const person = async (name, opts = {}) => {
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 820 }, permissions: ["microphone", "camera", "clipboard-read", "clipboard-write"], ...opts });
    const p = await ctx.newPage(); pages[name] = p; p.setDefaultTimeout(8000);
    p.on("pageerror", e => errors.push(`${name}: ${e.message}`));
    p.on("console", m => m.type() === "error" && !/401/.test(m.text()) && errors.push(`${name}: ${m.text()}`));
    p.shot = async n => shots && (await p.waitForTimeout(700), await p.screenshot({ path: path.join(shots, `${n}.png`) }));
    p.api = (m, u, b) => p.evaluate(async ([m, u, b]) => { const r = await fetch("/api" + u, { method: m, headers: b ? { "Content-Type": "application/json" } : {}, body: b && JSON.stringify(b) }); return r.json(); }, [m, u, b]);
    return p;
  };
  const register = async (p, username, name, at = "/") => {
    await p.goto(URL + at);
    await p.waitForSelector("form");
    if (!(await p.locator("[name=name]").count())) await p.click(".auth-switch button");
    await p.fill("[name=username]", username); await p.fill("[name=name]", name); await p.fill("[name=password]", "parola1234");
    await p.click("button[type=submit]"); await p.waitForSelector(".rail");
  };
  const say = async (p, text) => { await p.fill(".composer textarea", text); await p.press(".composer textarea", "Enter"); };

  let ayse = await person("ayse"), berk = await person("berk");
  let dm, sid, text;
  await step("ara sunucu WebSocket kapanışını yutsa da giriş ekranı gelir", async () => {
    const p = await person("sessiz"); await p.routeWebSocket(/\/ws$/, () => {});
    await p.goto(URL); await p.waitForSelector("form"); await p.context().close();
  });
  await step("kayıt", async () => { await register(ayse, "ayse", "Ayşe Yılmaz"); });
  await step("arkadaş bağlantısıyla kayıt olup istek gönderme", async () => {
    await berk.goto(URL); await berk.evaluate(() => { localStorage.setItem("scord_screen_fps", "240"); localStorage.setItem("scord_screen_quality", "4k"); }); // eski sürümden kalan yayın ayarı
    await register(berk, "berk", "Berk Aksoy", "/u/ayse");
    await berk.waitForSelector(".add-card h2"); await berk.shot("arkadas-baglantisi");
    await berk.locator(".add-card button", { hasText: /ekle/i }).click();
    await ayse.goto(`${URL}/#/arkadaslar`);
    await ayse.locator(".fr-tabs button", { hasText: "Bekleyen" }).click();
    await ayse.locator("button", { hasText: "Kabul et" }).first().click();
    await ayse.locator(".fr-tabs button", { hasText: "Tümü" }).click();
    await ayse.locator(".fr-row", { hasText: "Berk" }).waitFor(); await ayse.shot("arkadaslar");
  });
  await step("çevrimdışı arkadaşa mesaj", async () => {
    await berk.goto("about:blank");
    await ayse.getByRole("button", { name: "Mesaj", exact: true }).first().click();
    await ayse.waitForSelector(".composer textarea");
    await say(ayse, "Selam Berk! Bu akşam **oyun** var mı?"); await say(ayse, "Dokuzda başlıyoruz 🎮");
    await ayse.locator(".msg", { hasText: "Dokuzda" }).waitFor();
    assert.equal(await ayse.locator(".seen-by:visible").count(), 0);
    dm = +(await ayse.evaluate(() => location.hash)).split("/")[2];
  });
  await step("açınca mesaj gelir, karşı taraf görüldü bilgisini alır", async () => {
    await berk.goto(URL); await berk.locator(".side-link.dm.unread", { hasText: "Ayşe" }).click();
    await berk.bringToFront(); await berk.locator(".msg", { hasText: "Dokuzda" }).waitFor();
    await ayse.locator(".seen-by:visible").waitFor({ timeout: 8000 });
    await say(berk, "Varım!"); await ayse.locator(".msg", { hasText: "Varım!" }).waitFor();
    assert.equal(await ayse.locator(".msg", { hasText: "Dokuzda" }).count(), 1, "mesaj bir kez görünmeli");
    await say(ayse, "Harika, görüşürüz"); await berk.bringToFront(); await ayse.locator(".seen-by:visible").waitFor(); await ayse.shot("ozel-mesaj");
  });
  await step("sunucu, davet ve kanal mesajı", async () => {
    const s = await ayse.api("POST", "/servers", { name: "Gece Ekibi", template: "oyun" }); sid = s.id;
    await berk.goto(`${URL}/i/${s.invite}`); await berk.locator("main button", { hasText: "Daveti kabul et" }).click();
    await berk.waitForSelector(".composer textarea");
    const ch = text = s.channels.find(c => c.kind === "text" && !c.send_roles.length).id;
    for (const p of [ayse, berk]) { await p.goto(`${URL}/#/k/${ch}`); await p.waitForSelector(".composer textarea"); }
    await say(ayse, "Herkese merhaba, burası yeni evimiz."); await say(berk, "Efsane olmuş 🔥");
    await ayse.locator(".msg", { hasText: "Efsane" }).waitFor();
    await ayse.api("POST", `/channels/${ch}/polls`, { question: "Bu akşam ne oynuyoruz?", options: ["Valorant", "CS2", "Among Us"], multi: false });
    const g = await ayse.api("POST", `/channels/${ch}/games`, { game: "xox" });
    await berk.api("POST", `/messages/${g.id}/join`);
    for (const [p, move] of [[ayse, 0], [berk, 4], [ayse, 1], [berk, 5], [ayse, 2]]) await p.api("POST", `/messages/${g.id}/move`, { move });
    await ayse.waitForTimeout(800); await ayse.shot("sunucu");
  });
  await step("kaydetme, zamanlama, hatırlatma ve medya", async () => {
    await ayse.locator(".msg", { hasText: "Efsane" }).hover(); await ayse.locator(".msg-tools").getByLabel("Kaydet", { exact: true }).click();
    await ayse.fill(".composer textarea", "Sonra gidecek"); await ayse.locator(".composer .send").click({ button: "right" }); await ayse.locator(".menu button", { hasText: "Yarın 09:00" }).click();
    await ayse.locator(".sched-bar:visible").click(); await ayse.locator(".kept-card", { hasText: "Sonra gidecek" }).locator("button", { hasText: "Şimdi gönder" }).click();
    await berk.locator(".msg", { hasText: "Sonra gidecek" }).waitFor();
    await ayse.goto(`${URL}/#/kaydedilenler`); await ayse.locator(".kept-card", { hasText: "Efsane" }).waitFor(); await ayse.shot("kaydedilenler");
    await ayse.locator(".kept-card button", { hasText: "Mesaja git" }).click(); await ayse.locator(".msg.flash", { hasText: "Efsane" }).waitFor();
    await ayse.getByLabel("Medya", { exact: true }).click(); await ayse.locator(".media-panel .empty").waitFor(); await ayse.locator(".media-panel").getByLabel("Kapat").click();
  });
  await step("ses iki yönde akar", async () => {
    for (const p of [ayse, berk]) await p.locator(".side-link", { has: p.locator('use[href="#i-volume-2"]') }).first().click();
    // İlk katılıştan önce mikrofon kontrolü: biri dener, biri atlar
    await berk.locator("dialog button", { hasText: "3 saniye kaydet" }).click(); await berk.locator(".mc-advice li").waitFor(); await berk.shot("mikrofon-kontrolu");
    for (const p of [ayse, berk]) await p.locator("dialog button", { hasText: "Kanala katıl" }).click();
    const stats = p => p.evaluate(async () => (await import(document.querySelector("script[type=module]").src.replace("main.js", "") + "views/voice.js")).V.stats);
    for (const p of [ayse, berk]) {
      let st;
      for (let i = 0; i < 24; i++) { st = await stats(p); if (Object.values(st.peers || {}).some(x => x.bitrate > 5)) break; await p.waitForTimeout(500); }
      assert.ok(Object.values(st.peers || {}).some(x => x.bitrate > 5), `ses gelmiyor: ${JSON.stringify(st)}`);
      console.log("  ", JSON.stringify(st));
    }
    await ayse.shot("ses");
    // "Ne dedi?": açan görünür, kısayol son sesleri yalnızca onda çalar
    await berk.evaluate(async () => (await import(document.querySelector("script[type=module]").src.replace("main.js", "") + "store.js")).setPref("replay", true));
    await ayse.locator(".vs-watch", { hasText: "Ne dedi? açık: Berk" }).waitFor(); await berk.waitForTimeout(2500); await berk.bringToFront(); await berk.keyboard.press("Alt+r"); await berk.locator(".replay-bar time", { hasText: /\/ 0:0[1-9]/ }).waitFor(); await berk.shot("ne-dedi");
    await berk.locator(".replay-bar").getByLabel("Kapat").click(); await berk.evaluate(async () => (await import(document.querySelector("script[type=module]").src.replace("main.js", "") + "store.js")).setPref("replay", false)); await ayse.locator(".vs-watch").waitFor({ state: "detached" });
    await ayse.locator('.vc[aria-label="Çizim tahtası"]').click(); await berk.locator(".toast", { hasText: "çizim tahtasını açtı" }).locator("button", { hasText: "Katıl" }).click();
    const r = await ayse.locator(".bd-paper").boundingBox(); await ayse.mouse.move(r.x + 60, r.y + 60); await ayse.mouse.down(); await ayse.mouse.move(r.x + 220, r.y + 140, { steps: 12 }); await ayse.mouse.up();
    await berk.waitForFunction(async () => (await import(document.querySelector("script[type=module]").src.replace("main.js", "") + "voice/board.js")).board.digest().startsWith("0:1:")); await ayse.shot("tahta");
    const q = await berk.locator(".bd-paper").boundingBox(), ink = p => p.evaluate(() => { const c = document.querySelector(".bd-canvas"); return c.getContext("2d").getImageData(0, 0, c.width, c.height).data.some((v, i) => i % 4 === 3 && v); });
    await berk.mouse.move(q.x + 60, q.y + 60); await berk.mouse.down(); await berk.mouse.move(q.x + 160, q.y + 90, { steps: 8 }); await berk.waitForTimeout(150); // çizerken temizlenirse karşıda yarım çizgi kalmaz
    await ayse.locator(".bd-bar").getByLabel("Diğer").click(); await ayse.locator(".menu button", { hasText: "Tahtayı temizle" }).click(); await ayse.locator("dialog button", { hasText: "Temizle" }).click(); await berk.locator(".toast", { hasText: "tahtayı temizledi" }).waitFor();
    await berk.mouse.up(); await ayse.waitForTimeout(300); assert.equal(await ink(ayse), false);
    for (const p of [ayse, berk]) await p.evaluate(async () => (await import(document.querySelector("script[type=module]").src.replace("main.js", "") + "views/voice.js")).leaveVoice());
  });
  await step("masa: yerler ortak, ses oturulan yönden gelir, fısıltı ötekine gitmez", async () => {
    const mod = (p, file, run) => p.evaluate(`import(document.querySelector("script[type=module]").src.replace("main.js", "") + ${JSON.stringify(file)}).then(m => ${run})`);
    const room = await mod(ayse, "store.js", `m.S.servers.get(${sid}).channels.find(c => c.kind === "voice").id`);
    for (const p of [ayse, berk]) { await p.goto(`${URL}/#/k/${room}`); await mod(p, "views/voice.js", `m.joinVoice(${room})`); await p.locator(".vs-views button", { hasText: "Masa" }).click(); await p.locator(".masa-chair:not(:disabled)").first().waitFor(); }
    const id = await mod(berk, "store.js", "m.S.me.id"), spot = () => mod(ayse, "voice/engine.js", `m.spotOf(${id})`);
    assert.ok(Math.abs((await spot()).x) < .01, "karşımdaki önden gelir");
    await berk.locator('.masa-chair[aria-label^="Boş sandalye"]').first().focus(); await berk.keyboard.press("Enter"); // klavyeyle: Berk kendi sağındaki ilk boş yere geçer
    await ayse.waitForFunction(`import(document.querySelector("script[type=module]").src.replace("main.js", "") + "voice/engine.js").then(m => Math.abs(m.spotOf(${id}).x) > .1)`);
    await ayse.waitForTimeout(700); const mid = b => b.x + b.width / 2, side = mid(await ayse.locator(`.tile[data-key="${id}"]`).boundingBox()) - mid(await ayse.locator(".masa-table").boundingBox());
    assert.equal(Math.sign(side), Math.sign((await spot()).x), "görünen taraf ile duyulan taraf aynı"); await ayse.shot("masa");
    await mod(berk, "voice/engine.js", `m.leanTo(${await mod(ayse, "store.js", "m.S.me.id")})`); await ayse.locator(".vs-watch", { hasText: "sana fısıldıyor" }).waitFor(); await berk.locator(".vs-notice button", { hasText: "Doğrul" }).click(); await ayse.locator(".vs-watch").waitFor({ state: "detached" });
    for (const p of [ayse, berk]) { await p.locator(".vs-views button", { hasText: "Kutular" }).click(); await p.locator(".masa").waitFor({ state: "detached" }); }
    assert.equal(await spot(), null); // kutularda ses doğrudan yoldan çalar
    for (const p of [ayse, berk]) await mod(p, "views/voice.js", "m.leaveVoice()");
  });
  await step("müzik botu: dosya herkeste çalar, sohbet komutu durdurur", async () => {
    const n = 8000 * 20, wav = Buffer.alloc(44 + n, 128); wav.write("RIFF", 0); wav.writeUInt32LE(36 + n, 4); wav.write("WAVEfmt ", 8); [[16, 16, 4], [1, 20, 2], [1, 22, 2], [8000, 24, 4], [8000, 28, 4], [1, 32, 2], [8, 34, 2]].forEach(([v, at, size]) => wav.writeUIntLE(v, at, size)); wav.write("data", 36); wav.writeUInt32LE(n, 40);
    const at = (p, file, body) => p.evaluate(`import(document.querySelector("script[type=module]").src.replace("main.js", "") + "${file}").then(m => ${body})`);
    const room = await at(ayse, "store.js", `m.S.servers.get(${sid}).channels.find(c => c.kind === "voice").id`);
    for (const p of [ayse, berk]) { await p.goto(`${URL}/#/k/${text}`); await p.waitForSelector(".composer textarea"); await at(p, "views/voice.js", `m.joinVoice(${room})`); }
    await at(ayse, "views/music.js", 'm.openMusic("ekle")'); const [pick] = await Promise.all([ayse.waitForEvent("filechooser"), ayse.locator(".mp-add .icon-btn").click()]); await pick.setFiles({ name: "Gece_Sarkisi.wav", mimeType: "audio/wav", buffer: wav });
    await berk.locator(".mp:visible", { hasText: "Gece Sarkisi" }).waitFor(); await berk.locator(".mb-row").waitFor(); await ayse.shot("muzik");
    await ayse.waitForFunction(() => document.querySelector(".mp-seek time:last-child").textContent === "0:20"); // süreyi gerçek ses öğesi bildirir
    await say(ayse, "!stop"); await berk.locator(".mp").waitFor({ state: "hidden" }); assert.equal(await ayse.locator(".msg", { hasText: "!stop" }).count(), 0);
    for (const p of [ayse, berk]) await at(p, "views/voice.js", "m.leaveVoice()");
  });
  await step("yayın: seçim penceresi, canlı ayar, gerçek değerler, yöneticinin durdurması", async () => {
    const voice = (p, run) => p.evaluate(`(async () => { const m = await import(document.querySelector("script[type=module]").src.replace("main.js", "") + "views/voice.js"); return (${run})(m); })()`);
    const room = await voice(ayse, `async () => (await import(document.querySelector("script[type=module]").src.replace("main.js", "") + "store.js")).S.servers.get(${sid}).channels.find(c => c.kind === "voice").id`);
    for (const p of [ayse, berk]) { await p.goto(`${URL}/#/k/${room}`); await voice(p, `m => m.joinVoice(${room})`); }
    const until = async ok => { let v; for (let i = 0; i < 40; i++) { v = await voice(ayse, "m => Object.values(m.V.stats.peers)[0]?.video?.in.screen"); if (v && v.fps && ok(v)) return v; await ayse.waitForTimeout(300); } assert.fail(`görüntü beklenen gibi değil: ${JSON.stringify(v)}`); };
    await berk.bringToFront(); await berk.locator('.vc[aria-label="Ekranını paylaş"]').click();
    const dlg = berk.locator(".modal.share");
    for (const v of ["4k", "240"]) await dlg.locator(`[data-value="${v}"][aria-checked="true"]`).waitFor(); // eski ayar taşındı
    await dlg.locator('[data-value="720p"]').click(); await dlg.locator('[data-value="300"]').click(); await berk.shot("yayin-penceresi");
    await dlg.locator("footer .primary").click(); await ayse.bringToFront();
    console.log("  ", JSON.stringify(await until(v => v.h === 720)));
    assert.ok(await voice(ayse, "m => Object.values(m.V.stats.peers)[0].bitrate > 5"), "yayın sürerken ses kesilmemeli");
    await ayse.locator(".tile.t-screen .tile-meta", { hasText: "1280×720" }).waitFor(); await ayse.shot("yayin");
    // Klip: yayıncı görür, son saniyeler sohbete gider
    await ayse.bringToFront(); await ayse.locator('.tile.t-screen .icon-btn[aria-label="Klip"]').click(); await ayse.locator(".clip-pop .switch").click(); await berk.locator(".vs-watch", { hasText: "Klip alabilir: Ayşe" }).waitFor();
    for (let i = 0; i < 8 && !(await ayse.locator(".clip-view").count()); i++) { await ayse.waitForTimeout(3500); await ayse.keyboard.press("Alt+c"); await ayse.waitForTimeout(500); } /* yüklü makinede tampon geç dolar */ await ayse.waitForFunction(() => document.querySelector(".clip-view video")?.videoWidth > 0); await ayse.shot("klip");
    await ayse.locator("dialog button", { hasText: "Sohbete gönder" }).click(); await ayse.locator(".toast", { hasText: "gönderildi" }).waitFor();
    await berk.bringToFront(); await berk.locator('.vc-more[aria-label="Yayın ayarları"]').click(); await berk.locator('.share-pop [data-value="360p"]').click(); await berk.keyboard.press("Escape");
    await ayse.bringToFront(); await until(v => v.w === 640); // yayın kesilmeden küçüldü (sahte ekran 640×480 verebilir)
    await berk.bringToFront(); await berk.goto(`${URL}/#/k/${text}`); await berk.locator(".self-view:visible").waitFor(); await berk.locator(".self-open").click(); await berk.locator(".self-view").waitFor({ state: "hidden" });
    await ayse.bringToFront(); await ayse.locator(".tile.t-screen").click({ button: "right" }); await ayse.locator(".menu button", { hasText: "Yayınını durdur" }).click();
    await berk.locator(".toast", { hasText: "tarafından durduruldu" }).waitFor(); await ayse.locator(".tile.t-screen").waitFor({ state: "detached" });
    // OBS gibi kamera olarak görünen kaynaktan yayın
    await berk.bringToFront(); await berk.goto(`${URL}/#/k/${room}`); await berk.locator('.vc[aria-label="Ekranını paylaş"]').click(); await dlg.locator('[data-value="obs"]').click();
    const src = dlg.locator(".share-source select"); await src.selectOption({ index: 1 }); await berk.shot("yayin-obs"); await dlg.locator("footer .primary").click();
    await ayse.bringToFront(); await until(v => v.w > 0); await ayse.locator(".tile.t-screen").waitFor();
    await berk.bringToFront(); await voice(berk, "m => m.toggleScreen()"); await ayse.locator(".tile.t-screen").waitFor({ state: "detached" });
    await voice(berk, "m => m.leaveVoice()");
    await ayse.locator(".vs-info", { hasText: "Tek başınasın" }).waitFor(); assert.doesNotMatch(await ayse.locator(".vs-info").textContent() + await ayse.locator(".vd-status").textContent(), / ms/);
    await ayse.locator(".vd-status").click(); await ayse.locator(".ping-list", { hasText: "ms (mesajlar için)" }).waitFor(); await ayse.keyboard.press("Escape");
    await voice(ayse, "m => m.leaveVoice()");
  });
  await step("Çiz Bakalım: çizgi karşıda belirir, doğru tahmin turu bitirir", async () => {
    const pixels = p => p.evaluate(() => { const c = document.querySelector(".paint"); return c.getContext("2d").getImageData(0, 0, c.width, c.height).data.reduce((s, v) => (s * 31 + v) | 0, 7); });
    await ayse.api("POST", `/channels/${text}/party`, { game: "ciz", rounds: 1 });
    for (const p of [ayse, berk]) await p.goto(`${URL}/#/k/${text}`);
    await berk.locator(".party-card").getByRole("button", { name: "Katıl" }).click(); await ayse.locator(".party-card").getByRole("button", { name: "Başlat" }).click();
    const pick = ayse.locator(".party-choices button").first(); const word = await pick.innerText({ timeout: 12000 }); await pick.click(); await ayse.locator(".paint.on").waitFor();
    const r = await ayse.locator(".paint").boundingBox(), blank = await pixels(berk); await ayse.mouse.move(r.x + 80, r.y + 80); await ayse.mouse.down(); await ayse.mouse.move(r.x + 260, r.y + 200, { steps: 12 }); await ayse.mouse.up(); await ayse.waitForTimeout(600);
    assert.notEqual(await pixels(berk), blank); assert.equal(await pixels(berk), await pixels(ayse)); await ayse.shot("ciz-bakalim");
    await berk.fill(".party-guess input", word); await berk.press(".party-guess input", "Enter"); await ayse.locator(".party-answer", { hasText: word }).waitFor();
    for (const p of [ayse, berk]) { await p.keyboard.press("Escape"); await p.locator(".party").waitFor({ state: "detached" }); }
  });
  await step("mesaj efekti iki tarafta oynar, bitince tuvali kalkar", async () => {
    await berk.goto(`${URL}/#/k/${text}`); await berk.bringToFront(); await berk.waitForSelector(".composer textarea"); await berk.waitForTimeout(600);
    await ayse.api("POST", `/channels/${text}/messages`, { content: "Kazandık", effect: "konfeti" });
    await berk.locator(".fx-canvas").waitFor({ state: "attached" }); await berk.locator(".fx-canvas").waitFor({ state: "detached", timeout: 12000 });
  });
  await step("satranç: tıklanan hamle karşıda görünür, kurala uymayan gitmez, pes eden kaybeder", async () => {
    const other = (await berk.api("GET", "/auth/me")).id, { id } = await ayse.api("POST", `/channels/${text}/games`, { game: "satranc", opponent: other, minutes: 5 }), card = p => p.locator(`.game-card[data-game="${id}"]`);
    await ayse.bringToFront(); await card(ayse).locator('[data-sq="52"]').click(); await ayse.waitForTimeout(150); await card(ayse).locator('[data-sq="36"]').click(); await card(berk).locator("footer", { hasText: "Sıra sende" }).waitFor();
    assert.equal((await ayse.api("GET", `/messages/${id}/game`)).message.meta.moves.join(), "e2e4"); assert.ok((await berk.evaluate(id => fetch(`/api/messages/${id}/move`, { method: "POST", headers: { "Content-Type": "application/json" }, body: '{"move":"e7e4"}' }).then(r => r.status), id)) === 422);
    await ayse.shot("satranc"); await berk.api("POST", `/messages/${id}/move`, { move: "pes" }); await card(ayse).locator("footer", { hasText: "Kazandın" }).waitFor(); errors.splice(0, errors.length, ...errors.filter(e => !/^berk:.*422/.test(e)));
  });
  await step("görevler ve koleksiyon: üç görev gelir, takılan çerçeve karşıda görünür", async () => {
    await ayse.goto(`${URL}/#/gorevler`); await ayse.locator(".qs-card").nth(2).waitFor(); await ayse.goto(`${URL}/#/koleksiyon`); await ayse.locator('.kol-item[data-id="yaprak"]').click(); await ayse.getByRole("button", { name: "Tak", exact: true }).click();
    await berk.bringToFront(); await berk.locator('.msg .avatar .fr[data-fr="yaprak"]').first().waitFor({ state: "attached" }); await ayse.api("PUT", "/me/look", { frame: null });
  });
  await step("hızlı karar artı menüsünden açılır, çark iki tarafta aynı seçenekte durur", async () => {
    await ayse.goto(`${URL}/#/k/${text}`); await ayse.bringToFront(); await ayse.locator(".composer .plus").click(); await ayse.locator(".menu button", { hasText: "Çark, plan" }).click(); await ayse.locator(".menu button", { hasText: "Hızlı karar ver" }).click();
    await ayse.fill("dialog textarea", "Pizza\nDöner\nMantı"); await ayse.locator("dialog footer .primary").click(); for (const p of [ayse, berk]) await p.locator(".kr-card.done").waitFor({ timeout: 15000 });
    assert.equal(await ayse.locator(".kr-result").textContent(), await berk.locator(".kr-result").textContent());
  });
  await step("günün kelimesi, rozetler, rol paneli ve otomatik koruma", async () => {
    await ayse.goto(`${URL}/#/kelime`); await ayse.locator(".word-board").waitFor(); await ayse.keyboard.type("kalem"); await ayse.keyboard.press("Enter");
    await ayse.waitForFunction(() => document.querySelectorAll(".word-row:first-child .word-tile:is(.hit, .near, .none)").length === 5); await ayse.shot("gunun-kelimesi");
    await ayse.evaluate(async () => (await import(document.querySelector("script[type=module]").src.replace("main.js", "") + "views/profile.js")).fullProfile((await import(document.querySelector("script[type=module]").src.replace("main.js", "") + "store.js")).S.me.id, "rozetler")); await ayse.locator(".bdg:not(.locked)", { hasText: "Kurucu" }).waitFor(); await ayse.shot("rozetler"); await ayse.keyboard.press("Escape");
    const role = await ayse.api("POST", `/servers/${sid}/roles`, { name: "Valorant", color: "#fb7185", perms: 0, hoist: false });
    await ayse.api("POST", `/channels/${text}/role-panels`, { title: "Ne oynuyorsun?", multi: true, options: [{ role_id: role.id }] });
    await berk.locator(".role-opt", { hasText: "Valorant" }).click(); await berk.locator('.role-opt[aria-checked="true"]').waitFor();
    const rules = { words: ["reklam*"], links: false, domains: [], invites: false, burst: 0, mentions: 0, timeout: 0 }; await ayse.api("PUT", `/servers/${sid}/automod`, rules);
    await say(berk, "Bedava REKLAMLAR burada"); await berk.locator(".msg-failed", { hasText: "yasaklı" }).waitFor(); await ayse.api("PUT", `/servers/${sid}/automod`, { ...rules, words: [] });
    errors.splice(0, errors.length, ...errors.filter(e => !/^berk:.*403/.test(e)));
  });
  await step("dosya sunucuya uğramadan karşıya iner", async () => {
    for (const p of [ayse, berk]) { await p.goto(`${URL}/#/k/${dm}`); await p.waitForSelector(".composer textarea"); }
    await berk.evaluate(() => { delete window.showSaveFilePicker; }); // kayıt penceresi yerine indirme
    const bytes = require("node:crypto").randomBytes(30 << 20), file = path.join(data, "buyuk.bin"); fs.writeFileSync(file, bytes);
    await ayse.locator(".composer .plus").click();
    const [chooser] = await Promise.all([ayse.waitForEvent("filechooser"), ayse.locator(".menu button", { hasText: "Dosya yükle" }).click()]); await chooser.setFiles(file);
    await ayse.locator("dialog button", { hasText: "Doğrudan gönder" }).click();
    const [down] = await Promise.all([berk.waitForEvent("download", { timeout: 30000 }), berk.locator(".dt button", { hasText: "Kabul et" }).click()]);
    assert.ok(fs.readFileSync(await down.path()).equals(bytes)); await ayse.locator('.dt[data-state="done"]').waitFor(); await berk.shot("dogrudan");
  });
  await step("yetkisiz kişi hiçbir şey göremez", async () => {
    const can = await person("can"); await register(can, "can.demir", "Can Demir");
    const r = await can.evaluate(async ([dm, sid]) => Promise.all([`/api/channels/${dm}/messages`, `/api/servers/${sid}/members`].map(u => fetch(u).then(r => r.status))), [dm, sid]);
    assert.deepEqual(r, [404, 404]);
    errors.splice(0, errors.length, ...errors.filter(e => !/^can:.*404/.test(e))); await can.context().close();
  });
  await step("performans modu: ayar, sayaç, arka planda duran canlandırma, kayan gösterge", async () => {
    const p = ayse; await p.goto(`${URL}/#/`); await p.locator(".me-row [aria-label=Ayarlar]").click();
    await p.locator(".set-nav .side-link", { hasText: "Görünüm" }).click();
    await p.locator(".choices.four [data-value=aurora]").click();
    const pick = p.getByRole("radiogroup", { name: "Performans modu" }).locator("button"), lite = () => p.evaluate(() => document.documentElement.hasAttribute("data-lite")), moving = () => p.evaluate(() => document.getAnimations().filter(a => /^aurora/.test(a.animationName) && a.playState === "running").length);
    await pick.nth(0).click(); // otomatik: yüklü makinede kendiliğinden açılmış olabilir
    assert.equal(await lite(), false); assert.equal(await moving(), 2);
    await pick.nth(2).click();
    assert.ok(await p.evaluate(() => document.getAnimations().some(a => a.effect.pseudoElement === "::before" && !a.animationName)), "gösterge kaymalı");
    assert.equal(await lite(), true); assert.equal(await moving(), 0);
    await pick.nth(0).click(); assert.equal(await lite(), false);
    await p.locator(".toggle-row", { hasText: "Kare ve bellek sayacı" }).click(); await p.locator(".perf-meter", { hasText: /FPS/ }).waitFor();
    await p.evaluate(() => { document.hasFocus = () => false; dispatchEvent(new Event("blur")); }); await p.waitForTimeout(200); assert.equal(await moving(), 0, "arkadayken durmalı");
    await p.evaluate(() => { delete document.hasFocus; dispatchEvent(new Event("focus")); }); assert.equal(await moving(), 2);
    await p.locator(".toggle-row", { hasText: "Kare ve bellek sayacı" }).click(); await p.locator(".choices.four [data-value=yok]").click();
    await p.keyboard.press("Escape"); await p.locator("dialog").waitFor({ state: "detached" });
  });
  await step("temalar: önizleme, seçim, tembel yükleme, sunucu teması", async () => {
    const look = p => p.evaluate(() => document.documentElement.dataset.char || document.documentElement.dataset.theme), until = (p, want) => p.waitForFunction(t => (document.documentElement.dataset.char || document.documentElement.dataset.theme) === t, want);
    const p = ayse; await p.goto(`${URL}/#/`); await p.reload(); await p.waitForSelector(".me-row");
    const loaded = re => p.evaluate(r => performance.getEntriesByType("resource").some(e => new RegExp(r).test(e.name)), re);
    const first = await look(p); assert.equal(await p.locator("link[href$='themes.css']").count(), 0, "karakterli temalar ilk açılışta inmemeli");
    await p.locator(".me-row [aria-label=Ayarlar]").click(); await p.locator(".set-nav .side-link", { hasText: "Görünüm" }).click();
    await p.locator(".tp .segmented button", { hasText: "Karakterli" }).click(); assert.equal(await p.locator(".tp-card").count(), 13); await p.waitForTimeout(300); assert.equal(await loaded("marcellus|vt323"), false, "yazı tipi yalnızca o temada inmeli");
    await p.locator('[data-value="terminal"]').hover(); await p.mouse.move(700, 430, { steps: 3 }); await p.locator('[data-value="terminal"]').hover({ position: { x: 30, y: 30 } }); await until(p, "terminal"); assert.ok(await p.evaluate(() => document.fonts.ready.then(() => document.fonts.check("16px JetBrains"))));
    await p.locator(".tp input[type=search]").hover(); await until(p, first); // ayrılınca eskisi
    await p.locator('[data-value="cay"]').click(); await until(p, "cay"); await p.shot("tema-secici");
    await p.locator('[data-id="gazete"] [aria-label$="uygulamada dene"]').click(); await p.locator(".try-bar").waitFor(); await until(p, "gazete"); await p.locator(".try-bar button", { hasText: "Vazgeç" }).click(); await until(p, "cay");
    await p.reload(); await until(p, "cay"); // kaydedildi
    await p.api("PUT", `/servers/${sid}/theme`, { theme: { id: "uzay" } }); await berk.goto(`${URL}/#/s/${sid}/etkinlikler`); const ask = berk.locator(".toast", { hasText: "için tema" }); await ask.waitFor(); const mine = await look(berk); assert.notEqual(mine, "uzay", "sorulmadan uygulanmamalı");
    await ask.locator("button", { hasText: "Kullan" }).click(); await until(berk, "uzay"); await berk.goto(`${URL}/#/`); await until(berk, mine);
    await p.api("PUT", `/servers/${sid}/theme`, { theme: null }); await p.api("PATCH", "/me", { settings: { theme: first } }); await until(p, first);
  });
  await step("hazır çizimler: zemin, kanal simgesi, profil resmi", async () => {
    const p = ayse; await p.api("PATCH", "/me", { settings: { perfMode: "kapali" } }); await p.goto(`${URL}/#/k/${text}`); await p.reload(); await p.waitForSelector(".composer textarea"); // yavaş makinede otomatik mod hareketi durdurmasın
    assert.equal(await p.evaluate(() => performance.getEntriesByType("resource").some(e => /hazir/.test(e.name))), false, "hazır çizimler ilk açılışta inmemeli");
    await p.locator(".me-row [aria-label=Ayarlar]").click(); await p.locator(".set-nav .side-link", { hasText: "Görünüm" }).click(); await p.locator("button", { hasText: "Hazır zeminler" }).click();
    await p.locator('.hz-cell[aria-label="Göl kıyısında kamp"]').click(); await p.locator(".hz-stage .hz-move").waitFor({ state: "attached" }); await p.shot("hazir-zeminler"); await p.locator("button", { hasText: "Bu zemini kullan" }).click();
    await p.locator('.wall > .hz[data-ton="gece"]').waitFor({ state: "attached" }); await p.locator(".wall-view").waitFor(); await p.keyboard.press("Escape"); await p.locator("dialog").waitFor({ state: "detached" });
    const moving = () => p.evaluate(() => document.getAnimations().filter(a => a.animationName?.startsWith("hz-") && a.playState === "running").length);
    assert.equal(await moving(), 3); await p.evaluate(() => { document.hasFocus = () => false; dispatchEvent(new Event("blur")); }); await p.waitForTimeout(200); assert.equal(await moving(), 0, "arkadayken durmalı"); await p.evaluate(() => { delete document.hasFocus; dispatchEvent(new Event("focus")); });
    await p.api("PATCH", "/me", { settings: { theme: "gun", perfMode: "acik" } }); await p.locator('.wall > .hz[data-ton="gun"]').waitFor({ state: "attached" }); assert.equal(await moving(), 0, "performans modunda durmalı");
    await p.api("PATCH", "/me", { avatar: "/static/hazir/avatar/kedi.svg", settings: { theme: "klasik", perfMode: "oto", wall: null } }); await p.locator(".wall > .hz").waitFor({ state: "detached" });
    await berk.goto(`${URL}/#/k/${text}`); await berk.waitForSelector(".composer textarea"); await p.locator(".side-link.active").hover(); await p.locator('.side-link.active [aria-label="Kanal ayarları"]').click();
    await p.locator("button", { hasText: "Simge seç" }).click(); await p.locator('.hz-cell[aria-label="Oyun"]').click(); await p.locator(".hz-grid").waitFor({ state: "detached" });
    await p.locator("dialog button", { hasText: "Hazır zeminler" }).click(); await p.locator('.hz-cell[aria-label="Kâğıt kesiği"]').click(); await p.locator("button", { hasText: "Bu zemini kullan" }).click(); await p.locator(".hz-grid").waitFor({ state: "detached" }); await p.locator("dialog .primary", { hasText: "Kaydet" }).click();
    await berk.locator('.side-link.active img[src$="kanal/oyun.svg"]').waitFor(); await berk.locator(".chat-col > .hz").waitFor({ state: "attached" }); await berk.locator('.msg img[src$="avatar/kedi.svg"]').first().waitFor();
    await p.api("PUT", `/channels/${text}/background`, { url: null }); await berk.locator(".chat-col > .hz").waitFor({ state: "detached" });
  });
  await step("kaçırdıkların, odakta özel arama, klip izni ve tercihler yenilemede kalır", async () => {
    const mod = (p, file, body) => p.evaluate(`import(document.querySelector("script[type=module]").src.replace("main.js", "") + "${file}").then(m => ${body})`), ids = { ayse: (await ayse.api("GET", "/auth/me")).id, berk: (await berk.api("GET", "/auth/me")).id };
    await ayse.goto(`${URL}/#/arkadaslar`); await berk.goto(`${URL}/#/k/${text}`); await berk.waitForSelector(".composer textarea"); await berk.api("POST", `/channels/${text}/messages`, { content: `<@${ids.ayse}> saat kaçta?` });
    await ayse.bringToFront(); await ayse.evaluate(() => localStorage.setItem("scord_here_at", Date.now() - 5 * 36e5)); await ayse.reload(); await ayse.locator(".toast button", { hasText: "Özeti aç" }).click();
    await ayse.locator(".cu-item", { hasText: "saat kaçta?" }).click(); await ayse.locator(".msg", { hasText: "saat kaçta?" }).waitFor();
    await ayse.goto(`${URL}/#/`); await ayse.api("PUT", "/me/focus", { minutes: 30, allow: [`u${ids.berk}`] }); await ayse.locator(".me-row .focus-line").waitFor();
    await mod(berk, "views/voice.js", `void m.startCall(${dm})`); await ayse.locator("button", { hasText: "Yanıtla" }).click(); // özel arama: mikrofon kontrolü sorulmaz
    const link = `import(document.querySelector("script[type=module]").src.replace("main.js", "") + "voice/engine.js").then(m => Object.values(m.V.stats.peers)[0]?.state === "connected")`; await berk.waitForFunction(link);
    await mod(berk, "store.js", 'm.setPref("clipAllow", false)'); await mod(ayse, "store.js", "m.setPref('screenFps', 144)"); await ayse.waitForTimeout(600);
    await mod(ayse, "socket.js", `m.send("voice_state", { clip: ${ids.berk} })`); await ayse.locator(".toast", { hasText: "klip alınamıyor" }).waitFor(); // arayüz atlansa da sunucu reddeder (izin kuralının tamamı: tests/test_voice_extras.py)
    for (const p of [ayse, berk]) await mod(p, "views/voice.js", "m.leaveVoice()");
    await ayse.api("DELETE", "/me/focus"); await ayse.reload(); await ayse.waitForSelector(".me-row"); assert.equal(await mod(ayse, "store.js", "m.pref('screenFps')"), 144); await berk.reload(); await berk.waitForSelector(".me-row"); assert.equal(await mod(berk, "store.js", "m.pref('clipAllow')"), false);
  });
  await step("bütün sayfalar açılır", async () => {
    await berk.api("POST", "/posts", { content: "İlk gönderim! Bu akşam yayındayız.", media: [], visibility: "friends" });
    await berk.api("POST", "/stories", { text: "Akşama hazırız", bg: "" });
    for (const [n, hash] of [["ana-sayfa", ""], ["akis", "akis"], ["kesfet", "kesfet"], ["bildirimler", "bildirimler"], ["etkinlikler", `s/${sid}/etkinlikler`], ["siralama", `s/${sid}/siralama`]]) {
      await ayse.goto(`${URL}/#/${hash}`); await ayse.waitForSelector(".view > *"); await ayse.shot(n);
    }
    for (const s of ["hesap", "profil", "gizlilik", "gorunum", "ses", "bildirim", "kisayol", "hakkinda"]) {
      await ayse.evaluate(async s => (await import(document.querySelector("script[type=module]").src.replace("main.js", "") + "views/settings.js")).openSettings(s), s); await ayse.waitForSelector("dialog[open]"); await ayse.shot(`ayar-${s}`);
      await ayse.keyboard.press("Escape"); await ayse.waitForSelector("dialog", { state: "detached" });
    }
    await ayse.evaluate(async id => (await import(document.querySelector("script[type=module]").src.replace("main.js", "") + "views/server-settings.js")).openServerSettings(id), sid); await ayse.waitForSelector("dialog[open]"); await ayse.shot("sunucu-ayarlari");
  });
  await step("telefonda yatay kaydırma yok", async () => {
    const m = await person("mobil", { ...devices["iPhone 13"], defaultBrowserType: undefined, permissions: [] });
    await m.goto(URL); await m.waitForSelector("form"); await m.fill("[name=username]", "ayse"); await m.fill("[name=password]", "parola1234"); await m.click("button[type=submit]"); await m.waitForSelector(".main .view");
    for (const [n, hash] of [["mobil-ana", ""], ["mobil-arkadas", "arkadaslar"], ["mobil-dm", `k/${dm}`], ["mobil-akis", "akis"]]) {
      await m.goto(`${URL}/#/${hash}`); await m.waitForTimeout(500);
      assert.ok(await m.evaluate(() => document.documentElement.scrollWidth <= innerWidth), n); await m.shot(n);
    }
    await m.locator(".nav-toggle:visible").first().click(); await m.shot("mobil-menu");
  });
  assert.deepEqual(errors, []);
  console.log("Tamam, konsol hatası yok.");
  await browser.close();
})().catch(async e => { if (shots) for (const [n, p] of Object.entries(pages)) await p.screenshot({ path: path.join(shots, `hata-${n}.png`) }).catch(() => {}); console.error("✗", e.message, "\n", errors.join("\n")); process.exitCode = 1; }).finally(() => { server.kill(); setTimeout(() => { fs.rmSync(data, { recursive: true, force: true }); process.exit(); }, 500); });
