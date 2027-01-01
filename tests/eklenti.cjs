// Eklentiler ve "arkadaşların nerede": node tests/eklenti.cjs   (playwright gerekir, kendi sunucusunu boş veriyle açar). SHOTS=klasör ekran görüntüsü yazar.
const { chromium } = require("playwright");
const { spawn } = require("node:child_process");
const fs = require("node:fs"), os = require("node:os"), path = require("node:path"), assert = require("node:assert");

const PORT = process.env.PORT || 8141, URL = `http://127.0.0.1:${PORT}`, data = fs.mkdtempSync(path.join(os.tmpdir(), "scord-eklenti-"));
const server = spawn(process.env.PYTHON || "python", ["-m", "uvicorn", "server:app", "--port", PORT, "--log-level", "warning"], { cwd: path.join(__dirname, ".."), stdio: "inherit", env: { ...process.env, SCORD_BOTS: "0", SCORD_DATABASE_FILE: path.join(data, "rooms.json") } });
const errors = [], step = async (name, fn) => { await fn(); console.log("✓", name); }, box = ".chat-col .composer textarea";
const mod = (p, file, body) => p.evaluate(`import(document.querySelector("script[type=module]").src.replace("main.js", "") + "${file}").then(m => ${body})`);
const until = async (fn, what) => { for (let i = 0; i < 80; i++) { if (await fn()) return; await new Promise(r => setTimeout(r, 100)); } throw new Error(`beklenen olmadı: ${what}`); };
const shot = (p, name) => process.env.SHOTS && p.screenshot({ path: path.join(process.env.SHOTS, `${name}.png`) });
// 100x100 iki renkli kare
const PNG = (() => { const z = require("node:zlib"), part = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]), n = Buffer.alloc(4), c = Buffer.alloc(4); n.writeUInt32BE(d.length); c.writeUInt32BE(z.crc32(b)); return Buffer.concat([n, b, c]); }, head = Buffer.alloc(13); head.writeUInt32BE(100, 0); head.writeUInt32BE(100, 4); head.set([8, 2], 8);
  const rows = Buffer.concat(Array.from({ length: 100 }, (_, y) => Buffer.from([0, ...Array.from({ length: 100 }, (_, x) => (x >> 4) + (y >> 4) & 1 ? [255, 138, 92] : [99, 102, 241]).flat()]))); return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), part("IHDR", head), part("IDAT", z.deflateSync(rows)), part("IEND", Buffer.alloc(0))]); })();

(async () => {
  for (let i = 0; i < 50; i++) { try { if ((await fetch(`${URL}/healthz`)).ok) break; } catch { await new Promise(r => setTimeout(r, 200)); } }
  const browser = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required"] });
  const person = async (username, name, size = { width: 1366, height: 820 }) => {
    const ctx = await browser.newContext({ viewport: size, permissions: ["microphone", "camera", "clipboard-read", "clipboard-write"], timezoneId: username === "cem" ? "Europe/London" : "Europe/Istanbul" });
    const r = await ctx.request.post(`${URL}/api/auth/register`, { data: { username, password: "parola1234", name } }); assert(r.ok(), username);
    const p = await ctx.newPage(); p.setDefaultTimeout(8000);
    p.on("pageerror", e => errors.push(`${username}: ${e.stack}`)); p.on("console", m => m.type() === "error" && !/ERR_FAILED|429|404/.test(m.text()) && errors.push(`${username}: ${m.text()}`));
    p.api = async (method, url, data) => { const r = await ctx.request[method](`${URL}/api${url}`, data ? { data } : {}), j = await r.json(); if (!r.ok()) throw new Error(`${url} ${j.detail}`); return j; };
    p.up = async (name = "a.png", buffer = PNG) => (await (await ctx.request.post(`${URL}/api/uploads`, { headers: { "Content-Type": "image/png", "X-Filename": name }, data: buffer })).json()).url;
    p.open = async hash => { await p.evaluate(h => { location.hash = `#/${h}`; }, hash); await p.waitForTimeout(400); };
    p.at = async hash => { await p.goto(`${URL}/#/${hash}`); await p.reload(); await p.waitForSelector(".me-row", { state: "attached" }); await p.waitForTimeout(900); };
    p.say = (ch, content, more) => p.api("post", `/channels/${ch}/messages`, { content, ...more });
    p.plug = async (...ids) => { await mod(p, "store.js", `m.setPref("eklenti", ${JSON.stringify(Object.fromEntries(ids.map(i => [i, true])))})`); await p.waitForTimeout(500); };
    p.msg = id => p.locator(`.chat-col .msg[data-id="${id}"]`);
    p.menu = async (id, label) => { await p.msg(id).locator(".msg-text, .msg-content").first().click({ button: "right" }); await p.locator(".menu button", { hasText: label }).click(); };
    p.id = (await p.api("get", "/auth/me")).id;
    return p;
  };
  const ada = await person("ada", "Ada"), bora = await person("bora", "Bora"), cem = await person("cem", "Cem");
  for (const p of [ada, bora, cem]) await p.api("patch", "/me", { settings: { micChecked: true, arayuzSoruldu: true, deskTip: false } });
  const s = await ada.api("post", "/servers", { name: "Gece Kuşları", template: "bos" }), other = await ada.api("post", "/servers", { name: "Lise Tayfa", template: "bos" }), text = s.channels.find(c => c.kind === "text").id;
  await bora.api("post", `/invites/${s.invite}`);
  const voice = (await ada.api("post", `/servers/${s.id}/channels`, { name: "Salon", kind: "voice" })).id, plans = (await ada.api("post", `/servers/${s.id}/channels`, { name: "planlar", kind: "text" })).id;
  const role = (await ada.api("post", `/servers/${s.id}/roles`, { name: "Ekip", color: "#33cc88", perms: 0, hoist: false })).id;
  await ada.api("patch", `/servers/${s.id}/members/${ada.id}`, { roles: [role] });
  const secret = (await ada.api("post", `/servers/${s.id}/channels`, { name: "yönetim", kind: "text" })).id; await ada.api("patch", `/channels/${secret}`, { view_roles: [role] });
  for (const p of [bora, cem]) { await ada.api("post", "/friends", { username: p === bora ? "bora" : "cem" }); await p.api("put", `/friends/${ada.id}`); }
  const dm = (await bora.api("post", "/dms", { user_ids: [ada.id] })).id; await bora.say(dm, "selam");
  const first = (await ada.say(text, "Akşam dokuzda **Salon**'da buluşalım mı?")).id;
  await bora.at(`k/${text}`); await cem.at("arkadaslar"); await ada.at("arkadaslar");

  await step("nerede: arkadaş açık sunucuyu ve sesi görür, üye olmayan arkadaş görmez; Kimse deyince kaybolur", async () => {
    await until(() => ada.locator(".now-card", { hasText: "Gece Kuşları" }).count(), "açık sunucu"); await shot(ada, "nerede-sunucu");
    await mod(bora, "views/voice.js", `m.joinVoice(${voice})`); await until(() => ada.locator(".now-card", { hasText: "Salon" }).getByText("Katıl").count(), "ses ve katıl düğmesi"); await shot(ada, "nerede-ses");
    await ada.locator(".fr-row", { hasText: "Bora" }).getByText("Seste: Salon, Gece Kuşları").waitFor();
    await ada.open(""); await until(() => ada.locator(".home-dash .now-card", { hasText: "Salon" }).count(), "ana sayfa"); await shot(ada, "nerede-ana");
    await ada.open("arkadaslar"); await ada.locator(".fr-row .fr-main", { hasText: "Bora" }).click(); await ada.locator(".pf-activity", { hasText: "Salon" }).getByText("Katıl").waitFor(); await ada.waitForTimeout(500); await shot(ada, "nerede-profil"); await ada.keyboard.press("Escape");
    assert.equal(await mod(cem, "store.js", `m.S.places.size`), 0);
    await mod(bora, "store.js", 'm.setPref("whereabouts", "nobody")'); await until(async () => !await ada.locator(".now-card").count(), "gizlendi"); await mod(bora, "store.js", 'm.setPref("whereabouts", "friends")');
    await until(() => ada.locator(".now-card", { hasText: "Salon" }).count(), "geri geldi"); await mod(bora, "views/voice.js", "m.leaveVoice()");
  });
  await step("kilitli kanallar: kapalıyken iz yok, açılınca ad ve açıklama", async () => {
    await bora.open(`k/${text}`); assert.equal(await bora.locator(".sidebar", { hasText: "yönetim" }).count(), 0);
    await mod(ada, "lazy.js", `m.openServerSettings(${s.id}, "kanallar")`); await ada.locator(".toggle-row", { hasText: "Kilitli kanalların adı görünsün" }).click(); await ada.waitForTimeout(400); await shot(ada, "kilit-ayar"); await ada.keyboard.press("Escape");
    const row = bora.locator(".side-link", { hasText: "yönetim" }); await row.click(); await bora.getByText("belirli rollere açık").waitFor(); await bora.waitForTimeout(300); await shot(bora, "kilit"); await bora.keyboard.press("Escape");
    await mod(bora, "look.js", 'm.setArayuz("sokak")'); await until(() => bora.locator(".band .side-link", { hasText: "yönetim" }).count(), "Sokak'ta da"); await shot(bora, "kilit-sokak"); await mod(bora, "look.js", 'm.setArayuz("klasik")'); await bora.waitForSelector(".sidebar");
  });
  await step("başka sunucunun emojisi, çıkartması ve tepkisi özel mesajda karşı tarafa da görünür", async () => {
    const e = await ada.api("post", `/servers/${other.id}/emojis`, { name: "kedi", url: await ada.up() }), st = await ada.api("post", `/servers/${other.id}/stickers`, { name: "Dans", url: await ada.up("d.png") });
    await ada.open(`k/${dm}`); await bora.open(`k/${dm}`); await ada.fill(box, "selam :kedi: nasılsın"); await ada.keyboard.press("Enter");
    await until(() => bora.locator(".msg .msg-text img.emoji").count(), "emoji"); assert.equal(await mod(bora, "store.js", "[...m.S.servers.values()].some(s => s.emojis.length)"), false);
    await ada.getByRole("button", { name: "Çıkartma", exact: true }).click(); await ada.getByRole("button", { name: "Dans, Lise Tayfa" }).waitFor(); await ada.waitForTimeout(300); await shot(ada, "cikartma-sec"); await ada.getByRole("button", { name: "Dans, Lise Tayfa" }).click();
    await until(() => bora.locator("img.server-sticker").evaluateAll(l => l.some(i => i.naturalWidth)), "çıkartma"); const m = await bora.say(dm, "bak"); await ada.api("put", `/messages/${m.id}/reactions/${encodeURIComponent(`:kedi:${e.id}:`)}`); await until(() => bora.locator(".reaction img.emoji").count(), "tepki"); await shot(bora, "odunc");
    await ada.api("delete", `/stickers/${st.id}`);
    await mod(ada, "lazy.js", `m.openServerSettings(${other.id}, "emojiler")`); await ada.waitForTimeout(500); await shot(ada, "cikartma-ayar"); await ada.keyboard.press("Escape");
  });
  await step("silinen mesajın izi, yazıyor işareti, mesaj kartı (dokunulmamış hesapta açık)", async () => {
    await bora.open(`k/${text}`); await ada.open(`k/${text}`); await bora.waitForTimeout(500);
    const a = await ada.say(text, "yanlış yazdım"), b = await ada.say(text, "bunu da"); await bora.msg(b.id).waitFor(); await ada.api("delete", `/messages/${a.id}`); await bora.getByText("Mesaj silindi").waitFor(); await ada.api("delete", `/messages/${b.id}`); await bora.getByText("2 mesaj silindi").waitFor();
    assert.equal(await bora.locator(".chat-col", { hasText: "yanlış yazdım" }).count(), 0, "içerik kalmaz"); assert.equal(await ada.getByText("mesaj silindi").count(), 0, "kendi sildiğim");
    const l = await ada.say(text, `şuna bak ${URL}/#/k/${text}/${first}`); await bora.msg(l.id).locator(".msg-link-card .msg", { hasText: "dokuzda" }).waitFor(); const no = await ada.say(text, `${URL}/#/k/${secret}/${first}`); await bora.msg(no.id).getByText("Erişimin olmayan").waitFor();
    await bora.open(`k/${plans}`); await ada.locator(box).pressSequentially("yaz"); await until(() => bora.locator(".side-link .ch-typing").count(), "üç nokta"); await shot(bora, "yaziyor"); await ada.fill(box, ""); await bora.open(`k/${text}`); await bora.waitForTimeout(300); await shot(bora, "iz-kart");
  });
  await step("yazma: temizleyici, metin değiştir, önizleme, sessiz yazma, /sessiz, klavyeyle yanıt ve düzenleme", async () => {
    await ada.plug("temizBaglanti", "metinDegistir", "onizleme", "sessizYazma", "hizliYanit"); await mod(ada, "kanca.js", 'm.setAyar("rules", [["slm", "selam"]])'); await bora.open(`k/${plans}`); await until(async () => !await bora.locator(".ch-typing").count(), "öncekinin işareti söndü");
    await ada.fill(box, ""); await ada.locator(box).pressSequentially("slm **bak** https://a.com/?utm_source=x&b=1"); await ada.locator(".live-preview strong", { hasText: "bak" }).waitFor(); await shot(ada, "onizleme");
    await ada.waitForTimeout(500); assert.equal(await bora.locator(".ch-typing").count(), 0, "sessiz yazma"); await ada.keyboard.press("Enter"); await until(async () => (await ada.api("get", `/channels/${text}/messages?limit=1`)).messages[0].content === "selam **bak** https://a.com/?b=1", "temiz ve değişmiş"); assert.equal(await ada.locator(".live-preview").count(), 0);
    await bora.evaluate(() => { window.__toast = 0; new MutationObserver(l => l.forEach(r => r.addedNodes.forEach(n => { if (n.matches?.(".toast")) window.__toast++; }))).observe(document.body, { childList: true, subtree: true }); });
    await ada.fill(box, `/sessiz @bora sabah bak`); await ada.keyboard.press("Enter"); await until(async () => (await ada.api("get", `/channels/${text}/messages?limit=1`)).messages[0].meta.silent, "sessiz"); await bora.waitForTimeout(500); assert.equal(await bora.evaluate(() => window.__toast), 0, "bildirim çıkmadı"); await until(() => bora.locator(".side-link .badge").count(), "sayaç arttı");
    const q = await bora.say(text, "hangi oyun?"); await ada.msg(q.id).waitFor(); await ada.focus(box); await ada.keyboard.press("Control+ArrowUp"); await ada.locator(".reply-bar", { hasText: "hangi oyun" }).waitFor(); await shot(ada, "hizli-yanit"); await ada.keyboard.press("Control+ArrowUp"); await ada.locator(".reply-bar", { hasText: "sabah bak" }).waitFor(); await ada.keyboard.press("Control+ArrowDown"); await ada.keyboard.press("Control+ArrowDown"); await until(async () => !await ada.locator(".reply-bar:visible").count(), "yanıt bırakıldı");
    await ada.keyboard.press("Control+Shift+ArrowUp"); await ada.locator(".msg.editing").waitFor(); await ada.keyboard.press("Escape"); assert.equal(await ada.locator(".msg.editing").count(), 0);
  });
  await step("mesaj menüsü ve görseller: toplu kopya, ham metin, alıntı görseli, yüzler, örtü, mercek", async () => {
    await ada.plug("topluKopya", "hamMetin", "alintiGorsel", "tepkiYuzleri", "gorselOrt", "mercek", "gorselAra", "kullaniciAdi", "spoilerAc");
    const x = await bora.say(text, "birinci"), y = await bora.say(text, "ikinci **kalın** ||gizli||"); await ada.msg(y.id).waitFor(); assert.ok(await ada.msg(y.id).locator(".spoiler.shown").count());
    await ada.menu(y.id, "Art arda"); assert.match(await ada.evaluate(() => navigator.clipboard.readText()), /birinci\nikinci/); await ada.menu(y.id, "Ham metni gör"); await ada.locator("pre.ham", { hasText: "**kalın**" }).waitFor(); await ada.keyboard.press("Escape"); await ada.waitForTimeout(300);
    await ada.menu(x.id, "Alıntıyı görsele"); await until(() => ada.locator("img.quote-img").evaluateAll(l => l[0]?.naturalWidth === 1200), "görsel"); await ada.waitForTimeout(300); await shot(ada, "alinti"); await ada.keyboard.press("Escape"); await ada.waitForTimeout(300);
    await bora.api("put", `/messages/${x.id}/reactions/${encodeURIComponent("👍")}`); await ada.msg(x.id).locator(".rx-faces .avatar").waitFor(); await ada.api("put", `/messages/${x.id}/reactions/${encodeURIComponent("👍")}`); await until(async () => await ada.msg(x.id).locator(".rx-faces .avatar").count() === 2, "iki yüz"); assert.equal(await ada.msg(x.id).locator(".reaction > b").innerText(), "2");
    const pic = await bora.say(text, "", { attachments: [{ url: await bora.up("foto.png"), w: 100, h: 100 }] }); const img = ada.msg(pic.id).locator(".att-img"); await img.waitFor(); await ada.waitForTimeout(400); await shot(ada, "ortu"); await img.click(); assert.equal(await ada.locator("dialog.lightbox").count(), 0, "ilk tık örtüyü açar"); await img.click(); await ada.waitForSelector("dialog.lightbox"); await ada.waitForTimeout(500);
    const r = await ada.locator(".lb-stage img").boundingBox(); await ada.mouse.move(r.x + r.width / 2, r.y + r.height / 2); await ada.mouse.down(); await ada.locator(".mercek").waitFor(); await ada.mouse.wheel(0, -100); await shot(ada, "mercek"); await ada.mouse.up(); assert.equal(await ada.locator(".mercek, .lb-stage.zoom").count(), 0); await ada.keyboard.press("Escape");
  });
  await step("haberler: anahtar sözcük, ilişki haberi, arama süresi, şu an bakıyor, saat dilimi", async () => {
    await ada.plug("anahtar", "iliskiHaber", "aramaSuresi", "bakiyor"); await mod(ada, "kanca.js", 'm.setAyar("words", ["halı saha"])'); await ada.open("arkadaslar"); await bora.say(text, "yarın halı sahaya var mısınız"); await ada.locator(".toast", { hasText: "halı saha" }).first().waitFor(); await shot(ada, "anahtar");
    await mod(ada, "views/voice.js", `m.joinVoice(${voice})`); await until(async () => /^0:0[2-9]/.test(await ada.locator(".vd-time").innerText().catch(() => "")), "süre işliyor"); await shot(ada, "sure"); await mod(ada, "views/voice.js", "m.leaveVoice()");
    await bora.plug("bakiyor"); await ada.open(`k/${dm}`); await bora.open(`k/${dm}`); await ada.evaluate(() => { document.hasFocus = () => true; dispatchEvent(new Event("focus")); }); await bora.evaluate(() => { document.hasFocus = () => true; dispatchEvent(new Event("focus")); });
    await ada.locator(".looking").waitFor(); await bora.locator(".looking").waitFor(); await shot(ada, "bakiyor"); await bora.open(`k/${text}`); await until(async () => !await ada.locator(".looking").count(), "gitti");
    await mod(cem, "store.js", 'm.setPref("tz", "Europe/London")'); await cem.waitForTimeout(900); await ada.open("arkadaslar"); await ada.getByRole("button", { name: /^Tümü/ }).or(ada.locator('[data-value="tumu"]')).first().click(); await ada.locator(".fr-row .fr-main", { hasText: "Cem" }).click(); await ada.getByText(/Orada saat \d\d:\d\d, senden [23] saat geride/).waitFor(); await ada.keyboard.press("Escape");
    await cem.api("delete", `/friends/${ada.id}`); await ada.locator(".toast", { hasText: "artık arkadaş listende değil" }).waitFor(); await shot(ada, "iliski");
  });
  await step("ayar sayfası: arama, hazır seçimler, klavye, özel CSS ve güvenli mod", async () => {
    await mod(ada, "store.js", 'm.setPref("eklenti", null)'); await mod(ada, "lazy.js", 'm.openSettings("eklenti")'); await ada.getByText("6 / 27 açık").waitFor(); await ada.waitForTimeout(500); await shot(ada, "sayfa");
    await ada.getByLabel("Eklentilerde ara").fill("quick"); await until(async () => await ada.locator(".ek:visible").count() === 1, "arama"); await ada.getByLabel("Eklentilerde ara").fill("zzz"); await ada.getByText("eşleşen eklenti yok").waitFor(); await ada.getByLabel("Eklentilerde ara").fill("");
    await ada.getByRole("button", { name: "Hepsi", exact: true }).click(); await ada.getByText("22 / 27 açık").waitFor(); await ada.waitForTimeout(700); await ada.locator(".ek-more textarea").scrollIntoViewIfNeeded(); await shot(ada, "sayfa-hepsi");
    await ada.getByRole("button", { name: "Hepsini kapat" }).click(); await ada.getByText("0 / 27 açık").waitFor(); const sw = ada.getByRole("switch", { name: /^Mercek/ }); await sw.focus(); await ada.keyboard.press("Space"); await ada.getByText("1 / 27 açık").waitFor();
    const area = ada.getByLabel("Özel CSS"); await area.fill(".a { background: url(https://kotu.site/x) }"); await ada.getByRole("button", { name: "Dene ve kaydet" }).click(); await ada.getByText("url() ile dışarıdan").waitFor();
    await area.fill("body, #app { display: none !important } div { opacity: 0 !important }"); await ada.getByRole("button", { name: "Dene ve kaydet" }).click(); await ada.waitForTimeout(300); await shot(ada, "css-bozuk");
    assert.equal(await ada.evaluate(() => getComputedStyle(document.querySelector("#app")).display), "none"); const own = () => ada.evaluate(() => document.adoptedStyleSheets.length), all = await own();
    await ada.keyboard.press("Tab"); await ada.keyboard.press("Enter"); await until(async () => await own() < all, "Geri al klavyeyle"); await ada.getByLabel("Özel CSS").waitFor(); // ilk düğme odakta gelir, Tab ikincisine geçer
    await area.fill(".set-head h2 { color: rgb(1, 2, 3) }"); await ada.getByRole("button", { name: "Dene ve kaydet" }).click(); await ada.waitForTimeout(300); await shot(ada, "css-soru"); assert.equal(await ada.locator(".set-head h2").evaluate(e => getComputedStyle(e).color), "rgb(1, 2, 3)"); await ada.waitForTimeout(15500); assert.notEqual(await ada.locator(".set-head h2").evaluate(e => getComputedStyle(e).color), "rgb(1, 2, 3)", "15 sn sonra kendiliğinden döndü");
    await mod(ada, "kanca.js", '(m.setAyar("css", "#app .main { display: none }"), m.ac("ozelCss", true))'); await ada.waitForTimeout(1200); await ada.reload(); await ada.waitForSelector(".me-row", { state: "attached" }); await ada.waitForTimeout(4500); await shot(ada, "css-guvenli"); await ada.keyboard.press("Control+Shift+0"); await until(() => ada.evaluate(() => document.querySelector("#app .main").offsetWidth > 0), "Ctrl+Shift+0");
  });
  await step("telefon ve açık tema", async () => {
    await ada.setViewportSize({ width: 390, height: 844 }); await mod(ada, "store.js", 'm.setPref("theme", "gun")'); await ada.at(`k/${text}`); await mod(ada, "lazy.js", 'm.openSettings("eklenti")'); await ada.locator(".ek").first().waitFor(); await ada.waitForTimeout(500); await shot(ada, "telefon");
    assert.ok(await ada.evaluate(() => document.querySelector(".set-scroll").scrollWidth <= document.querySelector(".set-scroll").clientWidth), "yana taşmaz"); await mod(ada, "lazy.js", 'm.openSettings("gizlilik")'); await ada.getByText("Nerede olduğunu kim görsün?").first().scrollIntoViewIfNeeded(); await ada.waitForTimeout(400); await shot(ada, "telefon-gizlilik");
  });
  await browser.close();
  assert.deepEqual(errors, []);
  console.log("Hepsi geçti");
})().then(() => server.kill(), e => { console.error(e, errors); server.kill(); process.exit(1); });
