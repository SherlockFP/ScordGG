// node tests/ink.mjs
import assert from "node:assert/strict";
import { allowed, clean, fit, path, throttle } from "../static/js/voice/ink-model.js";

assert.deepEqual(clean({ k: "yc", n: "a1", c: 0, p: [0, 1000], f: 5, x: "<b>" }), { k: "yc", n: "a1", c: 0, p: [0, 1000] }); // fazlası taşınmaz
for (const bad of [{ k: "yc", n: "A!", c: 0, p: [1, 1] }, { k: "yc", n: "a", c: 9, p: [1, 1] }, { k: "yc", n: "a", c: 0, p: [1] }, { k: "yc", n: "a", c: 0, p: [1, 1001] }, { k: "yc", n: "a", c: 0, p: [1, .5] }, { k: "yc", n: "a", c: 0, p: Array(202).fill(1) }, { k: "ye", e: "🔥", p: [1, 1] }, { k: "ye", e: 0, p: [1, 1, 1, 1] }, { k: "hi" }]) assert.equal(clean(bad), null);
assert.deepEqual([["kapali", "friend"], ["arkadas", "friend"], ["arkadas", null], ["herkes", null], ["herkes", "blocked"], ["arkadas", "out"]].map(a => allowed(...a)), [false, true, false, true, false, false]);
const ok = throttle(3); assert.deepEqual([1, 2, 3, 4].map(() => ok(1, 0)), [true, true, true, false]); assert(ok(2, 0)); assert(ok(1, 1000));
assert.deepEqual(fit(200, 200, 1600, 800), { x: 0, y: 50, w: 200, h: 100 });
assert.equal(path([1, 2]), "M1 2L1 2.1"); assert.match(path([0, 0, 5, 5, 9, 9]), /^M0 0Q5 5 7 7L9 9$/);
console.log("yayına çizme: tamam");
