// Saf kararların denemesi: node test.cjs
const assert = require("node:assert"), { CANLI, discordLogin, siteOf, outside, allowed, isSource, accelerator, onScreen, waiting } = require("./core.js");

assert.equal(siteOf("https://ornek.com/yol?x=1"), "https://ornek.com"); assert.equal(siteOf("http://127.0.0.1:8000/"), "http://127.0.0.1:8000");
for (const bad of ["http://ornek.com", "file:///c:/x", "javascript:alert(1)", "", undefined]) assert.equal(siteOf(bad), CANLI);

assert.equal(outside("https://a.com/x"), "https://a.com/x");
for (const bad of ["file:///c:/windows/system32/calc.exe", "ms-settings:", "javascript:1", "smb://x", "x"]) assert.equal(outside(bad), null);

assert(discordLogin("https://discord.com/oauth2/authorize?x=1") && discordLogin("https://discord.com/login"));
for (const bad of ["https://discord.com/channels/1", "https://discord.com.evil.com/login", "http://discord.com/login", "x"]) assert(!discordLogin(bad), bad);

assert(allowed("media", CANLI, CANLI)); assert(allowed("fullscreen", "https://www.youtube.com", CANLI));
for (const [p, o] of [["media", "https://www.youtube.com"], ["media", CANLI + ".evil.com"], ["geolocation", CANLI], ["hid", CANLI], ["fullscreen", "https://evil.com"], ["media", ""]]) assert(!allowed(p, o, CANLI), `${p} ${o}`);

assert(isSource("screen:0:0")); assert(isSource("window:1234567:1"));
for (const bad of ["web-contents-media-stream://1:1", "screen:a:0", "screen:0:0;x", null, ["screen:0:0"]]) assert(!isSource(bad));

for (const [from, to] of [["Ctrl+Shift+M", "Control+Shift+M"], ["Alt+Backquote", "Alt+`"], ["F8", "F8"], ["Shift+F8", "Shift+F8"], ["Ctrl+Numpad3", "Control+num3"], ["Ctrl+ArrowUp", "Control+Up"]]) assert.equal(accelerator(from), to);
for (const bad of ["M", "Shift+M", "Ctrl+Ctrl+M", "Super+L", "Ctrl+", "Ctrl+Eval", "", null, "F99"]) assert.equal(accelerator(bad), null, String(bad));

const area = { x: 0, y: 0, width: 1920, height: 1040 };
assert(onScreen({ x: 100, y: 50, width: 1280, height: 800 }, [area])); assert(!onScreen({ x: 2500, y: 50, width: 1280, height: 800 }, [area])); assert(!onScreen(undefined, [area])); assert(!onScreen({ x: 1, y: 1 }, [area]));
assert(!decodeURIComponent(waiting(CANLI)).includes("<script"));
console.log("✓ masaüstü: adres, izin, bağlantı, kaynak, kısayol, pencere");
