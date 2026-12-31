// node tests/theme.mjs
import assert from "node:assert";
import { PRESETS, THEMES, contrast, decode, encode, onAccent, problems, repair, surprise, unpack, within } from "../static/js/theme.js";

for (const [id, , c] of PRESETS) { assert.deepEqual(problems(c), [], id); assert(contrast(onAccent(c.accent), c.accent) >= 4, id); }
assert.equal(new Set([...THEMES, ...PRESETS].map(t => t[0])).size, THEMES.length + PRESETS.length);
let seed = 1; const rand = () => (seed = seed * 16807 % 2147483647) / 2147483647;
for (let i = 0; i < 500; i++) assert.deepEqual(problems(surprise(rand)), []);
for (let i = 0; i < 500; i++) { const c = unpack(Array.from({ length: 42 }, () => Math.floor(rand() * 16).toString(16)).join("")), f = repair(c); assert.deepEqual(problems(f), [], JSON.stringify([c, f])); }

const c = PRESETS[0][2];
assert.deepEqual(decode(`bak: ${encode("Gece: <mavi>\n", c)} güzel`), { name: "Gece mavi", colors: c });
assert.equal(decode("<tema:x:123>"), null); assert.equal(unpack("zz"), null); assert.equal(unpack({}), null);
assert(within("07:00", "06:00", "18:00") && !within("18:00", "06:00", "18:00") && within("23:30", "22:00", "05:00") && within("04:59", "22:00", "05:00") && !within("12:00", "22:00", "05:00"));
console.log("tema: tamam");
