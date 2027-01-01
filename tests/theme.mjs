// node tests/theme.mjs
import assert from "node:assert";
import { existsSync, readFileSync, statSync } from "node:fs";
import { CHARACTERS, PRESETS, THEMES, contrast, decode, encode, onAccent, problems, repair, surprise, unpack, within } from "../static/js/theme.js";

for (const [id, , c] of PRESETS) { assert.deepEqual(problems(c), [], id); assert(contrast(onAccent(c.accent), c.accent) >= 4, id); }
for (const [id, , , c, worst] of CHARACTERS) { // WCAG AA: ray ve çizimin en zor rengi de sayılır
  assert.deepEqual(problems(c), [], id); assert(contrast(onAccent(c.accent), c.accent) >= 4.5, `${id} vurgu ${contrast(onAccent(c.accent), c.accent)}`);
  for (const k of ["text", "soft"]) for (const [name, back] of [["ray", c.bg], ["çizim", worst]]) assert(contrast(c[k], back) >= 4.5, `${id} ${k} ${name} ${contrast(c[k], back).toFixed(2)}`);
}
const all = [...THEMES, ...PRESETS, ...CHARACTERS];
assert.equal(new Set(all.map(t => t[0])).size, all.length); assert(all.every(t => /^[a-z]{2,20}$/.test(t[0]))); // sunucu teması kimliği, scord/looks.py

// Karakterli temanın dosyaları: her birinin biçimi, önizlemesi, maskotu var; anılan her çizim ve yazı tipi yerinde
const root = new URL("../static/", import.meta.url), css = readFileSync(new URL("css/themes.css", root), "utf8"), sfx = readFileSync(new URL("js/sfx.js", root), "utf8"), html = readFileSync(new URL("index.html", root), "utf8");
for (const [id] of CHARACTERS) for (const want of [`[data-char="${id}"] .scene`, `.mini[data-char="${id}"]`, `[data-char="${id}"] .spinner`, `maskot-${id}.svg`]) assert(css.includes(want), `${id}: ${want}`);
for (const [id] of CHARACTERS) assert(new RegExp(`^  ${id}: \\(f`, "m").test(sfx), `${id}: ses`);
for (const [, url] of css.matchAll(/url\(\/static\/([^)]+)\)/g)) assert(existsSync(new URL(url, root)), url);
assert(!html.includes("themes.css"), "karakterli temalar ilk açılışta inmemeli"); assert(statSync(new URL("css/themes.css", root)).size < 90_000);

let seed = 1; const rand = () => (seed = seed * 16807 % 2147483647) / 2147483647;
for (let i = 0; i < 500; i++) assert.deepEqual(problems(surprise(rand)), []);
for (let i = 0; i < 500; i++) { const c = unpack(Array.from({ length: 42 }, () => Math.floor(rand() * 16).toString(16)).join("")), f = repair(c); assert.deepEqual(problems(f), [], JSON.stringify([c, f])); }

const c = PRESETS[0][2];
assert.deepEqual(decode(`bak: ${encode("Gece: <mavi>\n", c)} güzel`), { name: "Gece mavi", colors: c });
assert.equal(decode("<tema:x:123>"), null); assert.equal(unpack("zz"), null); assert.equal(unpack({}), null);
assert(within("07:00", "06:00", "18:00") && !within("18:00", "06:00", "18:00") && within("23:30", "22:00", "05:00") && within("04:59", "22:00", "05:00") && !within("12:00", "22:00", "05:00"));
console.log("tema: tamam");
