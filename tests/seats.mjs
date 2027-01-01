// Masanın geometrisi: node tests/seats.mjs
import assert from "node:assert";
import { chairCount, fit, from, hear, oval, project, turnOf } from "../static/js/voice/seats.js";

// Sırayla gelenler karşılıklı dağılır, masa büyüyünce yerler değişmez, iki sandalye aynı noktada olmaz
assert.deepEqual([0, 1, 2, 3, 4].map(turnOf), [0, .5, .25, .75, .125]);
assert.equal(new Set(Array.from({ length: 64 }, (_, k) => turnOf(k))).size, 64);
assert.deepEqual([chairCount([]), chairCount([0, 1, 2]), chairCount([0, 9]), chairCount([0, 1, 2, 3, 4, 5, 6, 7]), chairCount([70])], [8, 8, 16, 16, 128]);

// Yön: 2. sandalye sağımda, 3. solumda, karşımdaki önümde; bakış karşılıklıdır
assert.equal(hear(0, 2, "kapali"), null);
for (const power of ["hafif", "tam"]) {
  const right = hear(0, 2, power), left = hear(0, 3, power), ahead = hear(0, 1, power);
  assert(right.x > .3 && left.x < -.3 && Math.abs(ahead.x) < 1e-9 && ahead.z < -.99);
  assert(Math.abs(right.x + left.x) < 1e-9 && hear(2, 0, power).x < 0, "ben onun solundaysam o benim sağımdadır");
  for (let a = 0; a < 32; a++) for (let b = 0; b < 32; b++) if (a !== b) {
    const s = hear(a, b, power); assert(s.gain >= .8 && s.gain <= 1 && s.z <= 1e-9 && Math.abs(Math.hypot(s.x, s.z) - 1) < 1e-9, "kimse arkadan ya da kısık gelmez");
  }
}
assert(Math.abs(hear(0, 2, "hafif").x) < Math.abs(hear(0, 2, "tam").x));
// Görünen taraf ile duyulan taraf her yer çifti için aynıdır
for (let a = 0; a < 16; a++) for (let b = 0; b < 16; b++) if (a !== b && Math.abs(from(a, b)) < .499) assert.equal(Math.sign(project(from(a, b)).x), Math.sign(hear(a, b, "tam").x));

// Çember gerçekten bu elipsin üstündedir
const o = oval(.74); for (let t = 0; t < 1; t += .05) { const p = project(t, .74); assert(Math.abs((p.x / o.rx) ** 2 + ((p.y - o.cy) / o.ry) ** 2 - 1) < 1e-9); }

// Her boyda ve kalabalıkta herkes sahnenin içinde, yüzler üst üste binmez
for (const [W, H] of [[370, 300], [370, 420], [620, 660], [1000, 560], [1300, 700]]) for (const head of [0, .5]) for (const n of [1, 2, 3, 5, 8, 12, 16]) {
  const people = Array.from({ length: n }, (_, k) => ({ at: from(0, k) })), L = fit(W, H, people, head), boxes = people.map(p => L.box(p.at));
  for (const [x, y, w, h] of boxes) assert(x >= -6 && x + w <= W + 6 && y >= L.head - 6 && y + h <= H + 6, `${W}×${H} ${n} kişi taştı: ${[x, y, w, h].map(Math.round)}`);
  if (n <= 8 && !head) for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) { const [a, b] = [boxes[i], boxes[j]], d = Math.hypot(a[0] + a[2] / 2 - b[0] - b[2] / 2, a[1] + a[3] * .3 - b[1] - b[3] * .3); assert(d > (a[2] + b[2]) * .37 * .8, `${W}×${H} ${n}: yüzler üst üste`); }
}
console.log("masa: tamam");
