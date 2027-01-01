// node tests/ambience.mjs
import assert from "node:assert/strict";
import { RATE, SECONDS, SYNTH, render } from "../static/js/voice/ambience-synth.js";

for (const kind of Object.keys(SYNTH)) {
  const began = performance.now(), out = render(kind), ms = performance.now() - began;
  assert.equal(out.length, 2);
  for (const o of out) {
    assert.equal(o.length, RATE * SECONDS); assert(o.every(v => Number.isFinite(v) && Math.abs(v) <= 1), `${kind}: taşma`);
    const rms = (a, b) => Math.sqrt(o.subarray(a, b).reduce((s, v) => s + v * v, 0) / (b - a)), all = rms(0, o.length);
    assert(all > .05 && all < .12, `${kind}: düzey ${all}`);
    const steps = []; for (let i = 1; i < o.length; i += 3) steps.push(Math.abs(o[i] - o[i - 1]));
    steps.sort((a, b) => a - b); assert(Math.abs(o[0] - o.at(-1)) <= steps[Math.floor(steps.length * .9999)] + .01, `${kind}: dönüşte çıtlama`);
    assert(rms(0, RATE) > all * .15 && rms(o.length - RATE, o.length) > all * .15, `${kind}: uçta sessizlik`);
  }
  assert(out[0].some((v, i) => v !== out[1][i]), `${kind}: tek kanal`);
  console.log(`${kind}: ${Math.round(ms)} ms`);
}
console.log("ortam sesi: tamam");
