// Chromium yolu: mikrofon kareleri WebAudio'ya hiç uğramadan burada işlenir (ölçüm: uçtan uca ~20 ms daha az gecikme).
import { Gate } from "./gate.js";

let gate, settings = {};
onmessage = async ({ data }) => {
  if (!data.readable) { settings = data; if (gate) Object.assign(gate, data); return; }
  const { readable, writable } = data;
  gate = null;
  let mine;
  const work = new TransformStream({
    transform(frame, out) {
      const { numberOfFrames: n, numberOfChannels: ch, sampleRate, timestamp } = frame;
      if (!mine) { mine = gate = new Gate(sampleRate, d => postMessage(d)); Object.assign(gate, settings); }
      const pcm = new Float32Array(n * ch), planes = Array.from({ length: ch }, (_, i) => pcm.subarray(i * n, (i + 1) * n));
      planes.forEach((p, i) => frame.copyTo(p, { planeIndex: i, format: "f32-planar" }));
      frame.close();
      mine.process(planes, planes);
      out.enqueue(new AudioData({ format: "f32-planar", sampleRate, numberOfFrames: n, numberOfChannels: ch, timestamp, data: pcm }));
    },
  });
  readable.pipeThrough(work).pipeTo(writable).catch(() => {}); // cihaz değişince akış kapanır
};
