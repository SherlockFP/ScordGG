// Deployed owner migration, web ban and unban, using a fresh temporary database.
const { chromium } = require("playwright");
const { spawn, execFileSync } = require("node:child_process");
const assert = require("node:assert/strict");
const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "scord-owner-"));
const port = 8223, url = "http://127.0.0.1:" + port;
const python = process.env.PYTHON || "python";
const env = { ...process.env, SCORD_DB: path.join(dir, "test.db"), SCORD_DATABASE_FILE: path.join(dir, "rooms.json"),
  SCORD_DATABASE_URL: "", SCORD_BACKUP_REPO: "", SCORD_UPLOADS: path.join(dir, "uploads"),
  SCORD_ADMINS: "", RENDER_EXTERNAL_HOSTNAME: "", SCORD_IP_HEADER:"", SCORD_OWNER_ENABLED: "1" };
const cwd = path.join(__dirname, "..");
execFileSync(python, ["-c", `import asyncio
from scord import auth,db,core
db.connect()
for name in ['sherlock','testuser']:
    db.insert("users",id=core.new_id(),username=name,name=name,**{"pass":asyncio.run(auth.hash_password("localtestonly"))})
db.con.close()`], { env, cwd });
const server = spawn(python, ["-m", "uvicorn", "server:app", "--port", String(port)], {
  cwd, windowsHide: true, stdio: "ignore", env: {...env, RENDER_EXTERNAL_HOSTNAME:"scordgg.onrender.com"} });
(async () => {
  const browser = await chromium.launch();
  try {
    for (let i=0; i<60; i++) {
      if (server.exitCode !== null) throw Error("Sunucu açılamadı");
      if (await fetch(url + "/healthz").then(r => r.ok).catch(() => false)) break;
      await new Promise(r => setTimeout(r, 100));
    }
    const p = await browser.newPage({viewport:{width:1250,height:860}});
    p.setDefaultTimeout(5000);
    const errors = [];
    p.on("pageerror", e => errors.push(e.message));
    const login = username => fetch(url+"/api/auth/login", {method:"POST", headers:{"content-type":"application/json"},body:JSON.stringify({username,password:"localtestonly"})});
    assert.equal((await login("testuser")).status,200);
    await p.goto(url);
    await p.fill("[name=username]", "sherlock");
    await p.fill("[name=password]", "localtestonly");
    await p.click("button[type=submit]");
    await p.waitForSelector(".rail");
    await p.evaluate(async () => {
      const base = document.querySelector("script[type=module]").src.replace("main.js", "");
      (await import(base + "views/settings.js")).openSettings("site");
    });
    await p.getByPlaceholder("@kullanıcı",{exact:true}).fill("@testuser");
    const click = label => p.getByRole("button",{name:label,exact:true}).last().click();
    await click("Bul");
    await p.getByPlaceholder("Yasak gerekçesi").fill("Test");
    await click("Yasağı gözden geçir");
    await click("SCORD genelinde yasakla");
    await p.getByText("@testuser · Hesap",{exact:true}).waitFor();
    assert.equal((await login("testuser")).status,403);
    if(process.argv[2]) await p.screenshot({path:process.argv[2]});
    await click("Kaldır"); await click("Kaldır");
    await p.getByText("Etkin yasak yok.").waitFor();
    assert.equal((await login("testuser")).status,200);
    assert.deepEqual(errors, []);
    console.log("Site yönetimi tamam");
  } finally { await browser.close(); }
})().catch(err => { console.error(err); process.exitCode = 1; }).finally(() => {
  server.once("exit", () => fs.rmSync(dir, {recursive:true,force:true,maxRetries:3}));
  server.kill();
});
