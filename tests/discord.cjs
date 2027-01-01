// Yerel SCORD hesabıyla ayrım ve Discord sunucularının yalnız bağlantı olması.
const { chromium } = require("playwright");
const { spawn } = require("node:child_process");
const assert = require("node:assert/strict");
const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "scord-dc-"));
const port = 8219, url = "http://127.0.0.1:" + port;
const server = spawn(process.env.PYTHON || "python", ["-m", "uvicorn", "server:app", "--port", String(port)], {
  cwd: path.join(__dirname, ".."), windowsHide: true,
  env: { ...process.env, SCORD_DB: path.join(dir, "test.db"), SCORD_DATABASE_FILE: path.join(dir, "rooms.json"),
    SCORD_DATABASE_URL: "", SCORD_BACKUP_REPO: "", SCORD_UPLOADS: path.join(dir, "uploads") }
});
(async () => {
  const browser = await chromium.launch();
  try {
    for (let i=0; i<50; i++) {
      if (server.exitCode !== null) throw Error("Sunucu açılamadı");
      if (await fetch(url + "/healthz").then(r => r.ok).catch(() => false)) break;
      await new Promise(r => setTimeout(r, 100));
    }
    const p = await browser.newPage();
    p.setDefaultTimeout(5000);
    const errors = [];
    p.on("pageerror", e => errors.push(e.message));
    await p.route("**/api/auth/discord/status", r => r.fulfill({ json: { enabled: true } }));
    await p.goto(url);
    await p.locator(".dc-login").waitFor();
    assert.equal(await p.locator(".dc-login").getAttribute("href"), "/api/auth/discord/start");
    await p.locator(".auth-switch button").click();
    await p.fill("[name=username]", "deniz");
    await p.fill("[name=password]", "deneme1234");
    await p.click("button[type=submit]");
    await p.waitForSelector(".rail");
    await p.evaluate(async () => {
      const base = document.querySelector("script[type=module]").src.replace("main.js", "");
      (await import(base + "views/server-modals.js")).createServerFlow();
    });
    const button = p.getByRole("button", { name: "Discord sunucularım" });
    await button.click();
    await p.locator(".dc-servers p").waitFor();
    await p.keyboard.press("Escape");
    await p.route("**/api/auth/discord/guilds", r => r.fulfill({json:{guilds:[{id:"123",name:"Kafe"}]}}));
    await button.click();
    const link = p.getByRole("link", {name:"Kafe"});
    assert.equal(await link.getAttribute("href"), "https://discord.com/channels/123");
    assert.equal(await link.getAttribute("target"), "_blank");
    assert.deepEqual(errors, []);
    console.log("Discord paneli tamam");
  } finally { await browser.close(); }
})().catch(err => { console.error(err); process.exitCode = 1; }).finally(() => {
  server.once("exit", () => fs.rmSync(dir, {recursive:true,force:true,maxRetries:3}));
  server.kill();
});
