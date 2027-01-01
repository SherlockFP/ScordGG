// node tests/voice_tune.mjs
import assert from "node:assert/strict";
import { biquad, Gate } from "../static/js/voice/gate.js";
import { MAX_KBPS, adaptBitrate, adaptBuffer, codecOrder, downscale, realFps, stuckAt60, targetBitrate, videoBitrate, threshold, tuneSdp } from "../static/js/voice/tune.js";

const sdp = ["v=0", "m=audio 9 UDP/TLS/RTP/SAVPF 63 111", "a=rtpmap:63 red/48000/2", "a=fmtp:63 111/111", "a=rtpmap:111 opus/48000/2",
  "a=fmtp:111 minptime=10;useinbandfec=1", "a=ptime:20", "m=video 9 UDP/TLS/RTP/SAVPF 96", "a=rtpmap:96 VP8/90000", "a=fmtp:96 x=1", ""].join("\r\n");
const out = tuneSdp(sdp, { bitrate: 96000, ptime: 10 });
assert.match(out, /a=fmtp:111 minptime=10;useinbandfec=1;usedtx=0;maxaveragebitrate=96000;stereo=1/);
assert.equal(out.match(/a=fmtp:111/g).length, 1);
assert.deepEqual(out.match(/a=ptime:\d+/g), ["a=ptime:10"]);
assert.ok(out.includes("a=fmtp:63 111/111") && out.includes("a=fmtp:96 x=1") && out.endsWith("\r\n"));
assert.match(tuneSdp(sdp, { bitrate: 96000, ptime: 10, dtx: true }), /usedtx=1/);
assert.equal(tuneSdp(out, { bitrate: 96000, ptime: 10 }), out);

assert.equal(targetBitrate("yuksek", 96, 1), 96000);
assert.equal(targetBitrate("dusuk", 96, 1), 32000);
assert.equal(targetBitrate("muzik", 64, 1), 256000);
assert.ok(targetBitrate("muzik", 64, 9) < 100000 && targetBitrate("yuksek", 96, 99) === 24000);
assert.ok(threshold(0) === 0 && threshold(80) > threshold(30));

const fine = { loss: 0, concealed: 0, jitter: 4 }, bad = { loss: 0, concealed: .05, jitter: 20 }, b = {};
assert.equal(adaptBuffer(b, fine, 0), 0);
for (let i = 0; i < 20; i++) adaptBuffer(b, bad, 0);
assert.equal(b.target, 150);
for (let i = 0; i < 14; i++) adaptBuffer(b, fine, 0);
assert.equal(b.target, 0);

assert.equal(adaptBuffer({}, { concealed: .06, jitter: 4, loss: .12 }, 0), 0); // yolda kaybolanı beklemek gecikmeyi boşuna artırır

const run = (s, n, net) => { let low = Infinity; for (let i = 0; i < n; i++) low = Math.min(low, adaptBitrate(s, net, 96000)); return low; };
const r = {};
assert.equal(run(r, 10, { loss: 0, rtt: 30 }), 96000);
assert.equal(run(r, 60, { loss: .06, rtt: 32 }), 96000); // sıradan kablosuz kaybı kaliteyi düşürmez
assert.equal(run(r, 5, { loss: .15, rtt: 32 }), 57600);  // 5 sn yinelenen tek rapor tek düşüş sayılır
assert.equal(run(r, 60, { loss: .15, rtt: 32 }), 48000);
run(r, 20, { loss: 0, rtt: 30 }); assert.equal(r.rate, 96000);
assert.ok(run(r, 12, { loss: 0, rtt: 400 }) < 40000);     // tıkanıklık
run(r, 30, { loss: 0, rtt: 30 }); assert.equal(r.rate, 96000);
run(r, 45, { loss: 0, rtt: 280 }); assert.equal(r.rate, 96000); // yol kalıcı değişti: düşükte takılı kalmaz

// Görüntü: önce o kısılır, ses tam hızda kalır; ortam düzelince geri gelir
const both = (s, n, net) => { let low = Infinity; for (let i = 0; i < n; i++) low = Math.min(low, adaptBitrate(s, net, 96000, true)); return low; };
const v = {}; both(v, 10, { loss: 0, rtt: 30 });
assert.equal(both(v, 20, { loss: 0, rtt: 600 }), 96000); assert.ok(v.video < .5);
both(v, 40, { loss: 0, rtt: 30 }); assert.equal(v.video, 1);
assert.ok(both(v, 40, { loss: .3, rtt: 30 }) < 96000 && v.video === .4); // görüntü dipteyken hâlâ kötüyse ses de iner

assert.equal(videoBitrate(1920, 1080, 30), 6e6); assert.equal(videoBitrate(1920, 1080, 60), 9e6);
assert.equal(videoBitrate(3840, 2160, 300), MAX_KBPS * 1000);
assert.ok(videoBitrate(1280, 720, 30, true) >= 18e5 && videoBitrate(640, 360, 15) < 1e6);
assert.equal(downscale(1920, 1080, "720p"), 1.5); assert.equal(downscale(720, 1280, "720p"), 1); assert.equal(downscale(1920, 1200, "1080p"), 1); assert.equal(downscale(3840, 2160, "kaynak"), 1);
assert.equal(codecOrder(false, [])[0], "VP9"); assert.equal(codecOrder(true, [])[0], "H264"); assert.equal(codecOrder(true, ["AV1"])[0], "AV1"); assert.equal(codecOrder(false, ["H264"])[0], "VP9");
assert.equal(new Set(codecOrder(true, ["H264"])).size, 4);
assert.equal(codecOrder(true, [], 144)[0], "VP8"); assert.equal(codecOrder(true, ["H264"], 144)[0], "H264"); // 60 üstü: kart onayladıysa o
{ const s = {}, v = { source: 118, fps: 60, limit: "none" }, run = x => [1, 2, 3, 4].map(() => stuckAt60(s, x)).at(-1);
  assert.equal(run(v), true); assert.equal(run({ ...v, fps: 110 }), false); assert.equal(run({ ...v, source: 60 }), false); assert.equal(run({ ...v, limit: "bandwidth" }), false); assert.equal(run(undefined), false); }

// Ses filtresi: ölçülen kazanç WebAudio tanımındakiyle aynı
const gainAt = (filter, hz) => {
  const g = new Gate(48000, () => {}), n = 48000, x = Float32Array.from({ length: n }, (_, i) => .1 * Math.sin(2 * Math.PI * hz * i / 48000)), out = new Float32Array(n);
  g.filter = filter; g.process([x], [out]);
  return 20 * Math.log10(Math.max(...out.slice(n / 2)) / .1);
};
const near = (a, b) => assert.ok(Math.abs(a - b) < .3, `${a} ≠ ${b}`);
near(gainAt("yok", 1000), 0); near(gainAt("bas", 30), 15); near(gainAt("bas", 200), 7.5); near(gainAt("bas", 5000), 0); near(gainAt("radyo", 1000), 0); assert.ok(gainAt("radyo", 100) < -20 && biquad("yok", 48000) === null);
console.log("tamam");

// Ses değiştirici: kalın ve ince perdeyi kaydırır, telefon bandı daraltır, yankının kuyruğu kalır, hepsi sınır içinde
const { FILTERS } = await import("../static/js/voice/effects.js"), rate = 48000;
const through = (filter, x) => { const g = new Gate(rate, () => {}), out = new Float32Array(x.length); g.filter = filter; for (let i = 0; i < x.length; i += 480) g.process([x.subarray(i, i + 480)], [out.subarray(i, i + 480)]); return out; };
const sine = (hz, s = 1, a = .2) => Float32Array.from({ length: rate * s }, (_, i) => a * Math.sin(2 * Math.PI * hz * i / rate)), rms = x => Math.sqrt(x.reduce((n, v) => n + v * v, 0) / x.length);
const power = (x, hz) => { let c = 0, s = 0; x.forEach((v, i) => { c += v * Math.cos(2 * Math.PI * hz * i / rate); s += v * Math.sin(2 * Math.PI * hz * i / rate); }); return Math.hypot(c, s) / x.length; };
const pitchOf = x => { let best = [0, 0]; for (let hz = 100; hz < 900; hz += 4) { const p = power(x.subarray(12000, 36000), hz); if (p > best[1]) best = [hz, p]; } return best[0]; };
assert.ok(Math.abs(pitchOf(through("kalin", sine(400))) - 304) < 45); assert.ok(Math.abs(pitchOf(through("ince", sine(400))) - 580) < 60);
assert.ok(rms(through("telefon", sine(80))) < .02 && rms(through("telefon", sine(1000))) > .1 && rms(through("telefon", sine(9000))) < .02);
{ const x = new Float32Array(rate); x.set(sine(300, .1)); assert.ok(rms(through("yanki", x).subarray(rate * .2, rate * .32)) > .03); }
assert.ok(rms(through("temiz", sine(300, 1, .01))) / rms(sine(300, 1, .01)) > 3, "kısık ses yükselir"); assert.ok(rms(through("temiz", sine(300, 1, .001))) < .001, "zemin gürültüsü yükselmez");
for (const [id] of FILTERS) { const y = through(id, sine(220, .5, .95)); assert.ok(y.every(v => Math.abs(v) <= 1), id); assert.ok(rms(y) > .05, id); }

// Ses dengeleme: biri bağırır biri fısıldar, ikisi de hedefe yaklaşır; susunca düzey kıpırdamaz; adım küçüktür
const { levelGain, genitive, linkAdvice, micAdvice, echoing, howling, squeeze } = await import("../static/js/voice/tune.js");
const settle = level => { const s = {}; let g, was = 1, jump = 0; for (let i = 0; i < 260; i++) { g = levelGain(s, level * (.6 + .4 * Math.sin(i)), .09); jump = Math.max(jump, Math.abs(20 * Math.log10(g / was))); was = g; } return { s, g, jump }; };
const loud = settle(.35), soft = settle(.02);
assert.ok(loud.g < .4 && soft.g > 2.5 && soft.g < 3.2, `${loud.g} ${soft.g}`); assert.ok(loud.jump < .5 && soft.jump < .3);
{ const before = soft.g; for (let i = 0; i < 300; i++) assert.equal(levelGain(soft.s, .001, .09), before); }
{ const s = settle(.07); let low = 9, high = 0; for (let i = 0; i < 200; i++) { const g = levelGain(s.s, .07 * (.5 + .5 * Math.abs(Math.sin(i / 3))), .09); low = Math.min(low, g); high = Math.max(high, g); } assert.ok(20 * Math.log10(high / low) < 2.5, "konuşurken oynamaz"); }

assert.deepEqual(["Berk", "Ayşe", "Umut", "Deniz", "Öykü", "Ayça", "Can Yılmaz", "Jhn"].map(genitive), ["Berk'in", "Ayşe'nin", "Umut'un", "Deniz'in", "Öykü'nün", "Ayça'nın", "Can Yılmaz'ın", "Jhn'in"]);
const good = { rtt: 30, loss: 0, concealed: 0, jitter: 4, buffer: 20, relay: false }, wobbly = { ...good, loss: .05 };
assert.equal(linkAdvice(good, "Berk").grade, "iyi"); assert.match(linkAdvice(wobbly, "Berk", [good]).text, /^Berk'in interneti dalgalı/); assert.match(linkAdvice(wobbly, "Berk", [wobbly]).text, /senin internetinde/); assert.match(linkAdvice({ ...good, rtt: 300 }, "Berk").text, /geç gelir/);

const talk = a => Float32Array.from({ length: rate * 3 }, (_, i) => a * Math.sin(i / 20) * (i % rate < rate * .7 ? 1 : .002)), kind = pcm => micAdvice(pcm, rate)[0];
assert.match(kind(new Float32Array(rate * 3)).text, /hiç ses gelmiyor/); assert.equal(kind(talk(.2)).kind, "ok"); assert.equal(kind(talk(.02)).fix, "volume-up"); assert.equal(kind(talk(1.2).map(v => Math.max(-1, Math.min(1, v)))).fix, "volume-down");

const rows = fn => Array.from({ length: 133 }, (_, i) => fn(i)), turn = i => i % 40 < 22;
assert.ok(echoing(rows(i => ({ them: turn(i), me: turn(i - 2) && i > 2 ? .05 : .001 })))); assert.ok(!echoing(rows(i => ({ them: turn(i), me: turn(i) ? .001 : .05 })))); assert.ok(!echoing(rows(i => ({ them: turn(i), me: i % 3 ? .05 : .001 }))));
assert.ok(howling(rows(() => ({ me: .4 }))) && !howling(rows(i => ({ me: i % 5 ? .4 : .02 }))));
{ const x = new Float32Array(rate * 10); x.set(sine(300), rate * 4); x.set(sine(300), rate * 8); const y = squeeze(x, rate); assert.ok(Math.abs(y.length / rate - 2.7) < .1, y.length / rate); assert.ok(Math.abs(y[200]) > .01 || Math.abs(y[260]) > .01); }
console.log("ses eklentileri: tamam");

{ const s = {}, run = (got, n) => { let r; while (n--) r = realFps(s, got, 300); return r; };
  assert.equal(run(60, 3), 60); assert.equal(run(118, 1), 60); assert.equal(run(118, 5), 118); assert.equal(run(115, 3), 118); assert.equal(run(0, 9), 118); assert.equal(run(60, 1), 118); assert.equal(run(60, 6), 60); assert.equal(run(302, 8), 300); assert.equal(realFps({}, 200, 30), 30); }
