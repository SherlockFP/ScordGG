// Drive the microphone path with silence and a controlled signal. No physical input.
const { chromium } = require("playwright");
const { spawn, execFileSync } = require("node:child_process");
const assert = require("node:assert/strict");
const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "scord-owner-"));
const port = 8224, url = "http://127.0.0.1:" + port;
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
  const browser = await chromium.launch({args:["--autoplay-policy=no-user-gesture-required"]});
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
    const downloaded = new Set();
    p.on("response", r => { if(r.url().endsWith(".wav") && r.ok()) downloaded.add(r.url()); });
    await p.goto(url);
    await p.fill("[name=username]", "sherlock");
    await p.fill("[name=password]", "localtestonly");
    await p.click("button[type=submit]");
    await p.waitForSelector(".rail");
    const room = await p.evaluate(async () => {
      const r = await fetch("/api/servers",{method:"POST", headers:{"content-type":"application/json"},body:JSON.stringify({name:"SCORD Test"})});
      return (await r.json()).channels.find(c => c.kind === "voice").id;
    });
    await p.goto(url + "/#/k/" + room);
    await p.evaluate(async id => {
      const ctx = new AudioContext(), oscillator = ctx.createOscillator(), gain = ctx.createGain(), dest = ctx.createMediaStreamDestination();
      oscillator.connect(gain).connect(dest); oscillator.start(); gain.gain.value = 0;
      await ctx.resume();
      navigator.mediaDevices.getUserMedia = async () => dest.stream;
      window.level = v => gain.gain.value = v;
      const base = document.querySelector("script[type=module]").src.replace("main.js", "");
      window.voiceTest = await import(base + "voice/engine.js");
      window.soundTest = await import(base + "sfx.js");
      window.prefsTest = await import(base + "store.js");
      prefsTest.setPref("micChecked", true);
      await (await import(base + "views/voice.js")).joinVoice(id);
    }, room);
    await p.locator(".self-tile").waitFor();
    const badge = p.locator(".self-tile .self-speaking");
    await badge.waitFor({state:"hidden"});
    await p.evaluate(() => level(.15));
    await badge.waitFor({state:"visible"});
    await p.waitForTimeout(500);
    if(process.argv[2]) await p.screenshot({path:process.argv[2]});
    await p.evaluate(() => voiceTest.setAudio({muted:true}));
    await badge.waitFor({state:"hidden",timeout:500});
    await p.evaluate(() => voiceTest.setAudio({muted:false}));
    await badge.waitFor({state:"visible"});
    await p.evaluate(() => level(0));
    await badge.waitFor({state:"hidden",timeout:1300});
    await p.evaluate(() => { prefsTest.setPref("voiceMode","ptt"); level(.25); });
    await p.waitForTimeout(400);
    assert.equal(await badge.isVisible(),false);
    await p.evaluate(() => voiceTest.setPtt(true));
    await badge.waitFor({state:"visible"});
    await p.evaluate(() => voiceTest.setPtt(false));
    await badge.waitFor({state:"hidden"});
    assert.equal(await p.evaluate(() => prefsTest.pref("effectPack")), "classic");
    await p.evaluate(() => { soundTest.play("join"); soundTest.play("leave"); });
    await p.waitForTimeout(450);
    assert.equal(downloaded.size, 0, "Klasik sesler örnek dosyası indirmemeli");
    await p.evaluate(async () => {
      prefsTest.setPref("effectPack", "pulse");
      for (const id of ["message","dm","mention","join","leave","mute","stream","streamEnd","error"]) {
        soundTest.play(id); await new Promise(resolve=>setTimeout(resolve,340));
      }
      for(const id of ["parazit","darbe","tokvurus","ucus","sarj"]) await soundTest.playSound(id);
    });
    assert.equal(downloaded.size,12,[...downloaded].join(", "));
    assert.deepEqual(errors, []);
    console.log("Mikrofon, sessiz, bas konuş ve 12 efekt tamam");
  } finally { await browser.close(); }
})().catch(err => { console.error(err); process.exitCode = 1; }).finally(() => {
  server.once("exit", () => fs.rmSync(dir, {recursive:true,force:true,maxRetries:3}));
  server.kill();
});
