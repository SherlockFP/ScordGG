// node tests/plan.mjs
import assert from "node:assert/strict";
import { best, free } from "../static/js/plan-model.js";

const people = [["110 011", 1], ["011 011", 2], ["010 001", 3]].map(([c, id]) => ({ user: { id }, cells: c.replace(" ", "") }));
const cells = free(people, 6), counts = cells.map(c => c.length);
assert.deepEqual(cells[1], [1, 2, 3]); assert.deepEqual(counts, [1, 3, 1, 0, 2, 3]);
assert.deepEqual(best(counts, 3), [{ at: 1, len: 1, count: 3 }, { at: 5, len: 1, count: 3 }, { at: 4, len: 2, count: 2 }]);
assert.deepEqual(best(counts, 3, i => i < 3)[0], { at: 5, len: 1, count: 3 });
assert.deepEqual(best([2, 2, 2, 2], 2), [{ at: 0, len: 2, count: 2 }, { at: 2, len: 2, count: 2 }]); // gece yarısını aşıp iki günü birleştirmez
assert.deepEqual(best([0, 0], 2), []); assert.deepEqual(best([3, 3], 2, () => true), []);
console.log("müsaitlik: tamam");
