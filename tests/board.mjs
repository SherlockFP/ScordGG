// node tests/board.mjs
import assert from "node:assert/strict";
import { Board, valid } from "../static/js/voice/board-model.js";

const line = (id, t, more) => ({ id, t, k: "pen", c: "#ffffff", w: 4, p: [0, 0, 10, 10], ...more });
const ops = [b => b.add(line("1-a", 1)), b => b.add(line("2-a", 2)), b => b.add(line("1-b", 5)), b => b.add(line("2-b", 5, { k: "erase" })), b => b.remove("1-b", 5), b => b.clear(3), b => b.add(line("3-a", 3)), b => b.add(line("3-b", 9))];
const final = order => { const b = new Board(); order.forEach(i => ops[i](b)); return [b.digest(), b.sorted().map(i => i.id).join()]; };
const want = final([0, 1, 2, 3, 4, 5, 6, 7]);
assert.equal(want[1], "2-b,3-b"); // temizlemeden önceki ve geri alınan çizgiler yok
for (let n = 0; n < 300; n++) assert.deepEqual(final(ops.map((_, i) => [Math.random(), i]).sort((a, b) => a[0] - b[0]).map(x => x[1])), want); // sıra ne olursa olsun aynı sonuç

const b = new Board();
assert.equal(b.add(line("1-a", 4)), "end"); assert.equal(b.add(line("1-a", 4)), null); assert.equal(b.add(line("1-c", 2)), "mid");
assert.equal(b.tick(), 5); assert.equal(b.lastOf(1).id, "1-a"); assert.equal(b.lastOf(9), undefined);
for (const bad of [null, line("x", 1), line("1-a", 1.5), line("1-a", 1e300), line("1-a", 1, { p: [0] }), line("1-a", 1, { p: [0, 1e9] }), line("1-a", 1, { c: "url(x)" }), line("1-a", 1, { k: "text" }), line("1-a", 1, { w: 0 })]) assert.ok(!valid(bad));
console.log("tahta: tamam");
