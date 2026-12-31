// node tests/voice_tune.mjs
import assert from "node:assert/strict";
import { biquad, Gate } from "../static/js/voice/gate.js";
import { MAX_KBPS, adaptBitrate, adaptBuffer, codecOrder, downscale, targetBitrate, videoBitrate, threshold, tuneSdp } from "../static/js/voice/tune.js";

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
assert.equal(both(v, 20, { loss: 0, rtt: 600 }), 96000); assert.ok(v.video < .3);
both(v, 40, { loss: 0, rtt: 30 }); assert.equal(v.video, 1);
assert.ok(both(v, 40, { loss: .3, rtt: 30 }) < 96000 && v.video === .1); // görüntü dipteyken hâlâ kötüyse ses de iner

assert.equal(videoBitrate(1920, 1080, 30), 6e6); assert.equal(videoBitrate(1920, 1080, 60), 9e6);
assert.equal(videoBitrate(3840, 2160, 300), MAX_KBPS * 1000);
assert.ok(videoBitrate(1280, 720, 30, true) >= 18e5 && videoBitrate(640, 360, 15) < 1e6);
assert.equal(downscale(1920, 1080, "720p"), 1.5); assert.equal(downscale(720, 1280, "720p"), 1); assert.equal(downscale(1920, 1200, "1080p"), 1); assert.equal(downscale(3840, 2160, "kaynak"), 1);
assert.equal(codecOrder(false, [])[0], "VP9"); assert.equal(codecOrder(true, [])[0], "H264"); assert.equal(codecOrder(true, ["AV1"])[0], "AV1"); assert.equal(codecOrder(false, ["H264"])[0], "VP9");
assert.equal(new Set(codecOrder(true, ["H264"])).size, 4);

// Ses filtresi: ölçülen kazanç WebAudio tanımındakiyle aynı
const gainAt = (filter, hz) => {
  const g = new Gate(48000, () => {}), n = 48000, x = Float32Array.from({ length: n }, (_, i) => .1 * Math.sin(2 * Math.PI * hz * i / 48000)), out = new Float32Array(n);
  g.filter = filter; g.process([x], [out]);
  return 20 * Math.log10(Math.max(...out.slice(n / 2)) / .1);
};
const near = (a, b) => assert.ok(Math.abs(a - b) < .3, `${a} ≠ ${b}`);
near(gainAt("yok", 1000), 0); near(gainAt("bas", 30), 15); near(gainAt("bas", 200), 7.5); near(gainAt("bas", 5000), 0); near(gainAt("radyo", 1000), 0); assert.ok(gainAt("radyo", 100) < -20 && biquad("yok", 48000) === null);
console.log("tamam");
