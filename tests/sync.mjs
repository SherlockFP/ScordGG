// Ortak çalma saati ve kayma kararı: node tests/sync.mjs
import assert from "node:assert";
import { keeper, serverClock } from "../static/js/sync.js";

let seed = 3; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
let t = 1000; const SKEW = 5e11, clock = serverClock(() => t), real = () => t + SKEW;
clock.hint(real() - 300); assert(Math.abs(clock.now() - real()) <= 300); // ping gelmeden: olayın saati
const ping = (up, down) => { const sent = t; t += up; const at = real(); t += down; clock.add(sent, at); };
let worst = 0;
for (let i = 0; i < 300; i++) { ping(20 + rnd() ** 2 * 180, 20 + rnd() ** 2 * 180); t += 5000; if (i > 4) worst = Math.max(worst, Math.abs(clock.now() - real())); }
assert(worst < 45, `200 ms oynayan pingde saat en çok ${worst} ms şaştı`);
ping(20, 20); const before = clock.now() - t; ping(10, 900); assert.equal(clock.now() - t, before); // geciken ping saati oynatmaz
const jump = serverClock(() => t); jump.add(t - 40, 1e6); jump.add(t - 50, 1e6 + 60_000); assert(Math.abs(jump.now() - 1e6 - 60_000) < 30); // uykudan sonra eski ölçümler atılır

// Küçük sapma: atlama yok, hız bir kez değişir ve kapanınca düzelir
let k = keeper(), drift = -.2, changes = 0, rate = 1;
for (let ms = 1; ms < 60_000; ms += 500) { assert(!k.seek(drift, ms)); const r = k.rate(drift); if (r !== rate) { rate = r; changes++; } assert(Math.abs(r - 1) <= .0101); drift += (r - 1) * .5; }
assert(Math.abs(drift) < .03 && changes === 2, `${drift} ${changes}`);
// Kapanmayan büyük kayma (reklam, yavaş ağ): atlamalar seyrekleşir
k = keeper(); let seeks = 0; for (let ms = 1; ms < 120_000; ms += 500) if (k.seek(-3, ms)) seeks++;
assert(seeks >= 3 && seeks <= 8, `${seeks} atlama`);
// Anlık sıçrama atlatmaz
k = keeper(); let n = 0; for (let ms = 1; ms < 60_000; ms += 500) if (k.seek(ms % 5000 < 500 ? .9 : 0, ms)) n++; assert.equal(n, 0);
console.log(`saat ve kayma tamam (en kötü saat hatası ${Math.round(worst)} ms)`);
