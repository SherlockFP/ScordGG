// Eklentilerin saf kısımları: node tests/eklenti.mjs
import assert from "node:assert";
import fs from "node:fs";
import { applyRules, cleanLinks, cleanUrl, cssProblem, hit, parseRules } from "../static/js/eklenti/saf.js";

const same = (a, b) => assert.equal(a, b);
same(cleanUrl("https://a.com/x?utm_source=y&id=5&fbclid=z#b"), "https://a.com/x?id=5#b");
same(cleanUrl("https://a.com/x?utm_source=y#b"), "https://a.com/x#b");
same(cleanUrl("https://youtu.be/abc?si=Q&t=30"), "https://youtu.be/abc?t=30"); // t YouTube'da saniyedir
same(cleanUrl("https://x.com/a/status/1?s=20&t=AbC"), "https://x.com/a/status/1");
same(cleanUrl("https://a.com/?si=1&q=a%20b+c&boş"), "https://a.com/?si=1&q=a%20b+c&boş"); // dokunulmayan adres bayt bayt aynı
same(cleanLinks("bak [buraya](https://a.com/?utm_id=1) ve `https://a.com/?utm_id=1`"), "bak [buraya](https://a.com/) ve `https://a.com/?utm_id=1`");

const rules = parseRules("slm => selam\nselam => merhaba\n(c) => ©\nbozuk\n => x");
assert.deepEqual(rules, [["slm", "selam"], ["selam", "merhaba"], ["(c)", "©"]]);
same(applyRules("slm selam slmx SLM", rules), "selam merhaba slmx selam"); // zincirleme değişmez, sözcük içi korunur
same(applyRules("https://slm.com/slm `slm` <@12> <:slm:5>", rules), "https://slm.com/slm `slm` <@12> <:slm:5>");
same(applyRules("x", []), "x");

same(hit("Bu akşam MAÇTA görüşürüz", ["maç"]), "maç"); same(hit("amaç ne", ["maç"]), null); same(hit("İSTANBUL", ["istanbul"]), "istanbul"); same(hit("a", ["(", "a+"]), null);

for (const bad of ["@import 'https://k.ot/a.css';", ".a{background:url(https://k.ot)}", ".a{background:URL ( '//k.ot' )}", ".a{background:u\\72l(//k.ot)}", ":root{--x:\\75rl(//k.ot)}", ".a{background:image-set('//k.ot' 1x)}", "@font-face{src:local(a)}", ".a{background:url(/* data:image/ */https://k.ot)}", ".a{content:\"/*\"} .b{background:url(//k.ot)} .c{content:\"*/\"}", ".a{--x:\"url(data:image/\"; background:url(https://k.ot)}", "x".repeat(8001)]) assert.ok(cssProblem(bad), bad.slice(0, 60));
for (const ok of ["", ".msg-name { color: red; }", ".a{background:url(data:image/png;base64,AAAA)}", ".a{background:url(\"data:image/png;base64,AAAA\")}", "/* https://k.ot */ .a { rotate: 2deg }"]) same(cssProblem(ok), null);

// Liste ile yükleyici birbirini tutsun; simgeler gerçekten olsun
const read = f => fs.readFileSync(new URL(`../static/${f}`, import.meta.url), "utf8");
const page = read("js/views/eklentiler.js"), loader = read("js/eklentiler.js"), core = ["js/kanca.js", "js/views/chat.js", "js/views/message.js", "js/views/composer.js", "js/views/profile.js", "js/nerede.js"].map(read).join(), server = fs.readFileSync(new URL("../scord/eklentiler.py", import.meta.url), "utf8") + fs.readFileSync(new URL("../scord/social.py", import.meta.url), "utf8");
const ids = [...page.matchAll(/^ {4}\["(\w+)", "([^"]|\\")+", "(?:[^"\\]|\\.)*", "([\w-]+)"/gm)], icons = read("icons.svg"), where = Object.fromEntries([...loader.matchAll(/(\w+): "(\w+)"/g)].map(m => [m[1], m[2]]));
assert.ok(ids.length >= 25, `yalnızca ${ids.length} eklenti okundu`);
for (const [, id, , ic] of ids) {
  assert.ok(icons.includes(`id="${ic}"`), `${id}: ${ic} simgesi yok`);
  if (where[id]) assert.match(read(`js/eklenti/${where[id]}.js`), new RegExp(`export (?:const|function) ${id}\\b`), id); else assert.ok(core.includes(`acik("${id}")`) || server.includes(`"${id}"`) || id === "saatDilimi", `${id} hiçbir yerde çalışmıyor`);
}
const py = [.../^SADE = \{(.+)\}/m.exec(server)[1].matchAll(/"(\w+)"/g)].map(m => m[1]).sort(), js = [.../SADE = \[(.+)\]/.exec(read("js/kanca.js"))[1].matchAll(/"(\w+)"/g)].map(m => m[1]).sort();
assert.deepEqual(py, js);
console.log(`✓ ${ids.length} eklenti, saf kısımlar doğru`);
