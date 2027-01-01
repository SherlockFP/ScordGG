// node tests/webm.mjs: klip tamponu. Sahte kayıt akışından son saniyeler kesilir, çıkan dosya yeniden okunur.
import assert from "node:assert/strict";
import { WebmRing } from "../static/js/voice/webm.js";

const big = (v, n) => Uint8Array.from({ length: n }, (_, i) => Math.floor(v / 256 ** (n - 1 - i)) % 256), cat = (...p) => Uint8Array.from(p.flatMap(x => [...x]));
const el = (id, data) => cat(id, [0x40 | data.length >> 8, data.length & 255], data), open = id => cat(id, [1, 255, 255, 255, 255, 255, 255, 255]);
const track = (n, type) => el([0xAE], cat(el([0xD7], [n]), el([0x83], [type])));
const stream = [el([0x1A, 0x45, 0xDF, 0xA3], [1, 2]), open([0x18, 0x53, 0x80, 0x67]), el([0x15, 0x49, 0xA9, 0x66], [0]), el([0x16, 0x54, 0xAE, 0x6B], cat(track(1, 2), track(2, 1)))];
for (let t = 0; t < 70_000; t += 2000) { // 2 saniyede bir ana kare
  stream.push(open([0x1F, 0x43, 0xB6, 0x75]), el([0xE7], big(t, 3)));
  for (let r = 0; r < 2000; r += 100) stream.push(el([0xA3], cat([0x81], big(r, 2), [128], [7])), el([0xA3], cat([0x82], big(r, 2), [r ? 0 : 128], new Uint8Array(300).fill(t / 2000))));
}
const all = cat(...stream), ring = new WebmRing(30);
for (let i = 0; i < all.length; i += 777) ring.push(all.slice(i, i + 777)); // parçalar öğelerin ortasından bölünür
assert.ok(ring.seconds >= 30 && ring.seconds <= 32, `${ring.seconds}`);
assert.ok(ring.blocks.length < 700, "eskiler atılır");
const again = new WebmRing(1e6); for (const part of ring.cut()) again.push(part);
assert.equal(again.blocks[0].at, 0); assert.ok(again.blocks[0].key && again.blocks[0].video);
assert.equal(again.blocks.length, ring.blocks.length); assert.ok(Math.abs(again.seconds - ring.seconds) < .001);
assert.deepEqual([...again.blocks.at(-1).data.slice(4)], [...ring.blocks.at(-1).data.slice(4)]);
assert.equal(new WebmRing(30).cut(), null);
console.log("klip: tamam");
