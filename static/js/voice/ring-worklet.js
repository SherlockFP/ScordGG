// "Ne dedi?" tamponu: başkalarının karışık sesinin son 15 saniyesi, yalnızca bellekte. Hiçbir şey çalmaz, çıkışı sessizdir.
registerProcessor("scord-ring", class extends AudioWorkletProcessor {
  constructor() {
    super(); this.ring = new Float32Array(sampleRate * 15); this.at = 0; this.full = false; this.on = true;
    this.port.onmessage = ({ data }) => {
      if (data === "stop") { this.ring.fill(0); this.on = false; return; }
      const out = this.full ? new Float32Array(this.ring.length) : new Float32Array(this.at);
      if (this.full) { out.set(this.ring.subarray(this.at)); out.set(this.ring.subarray(0, this.at), this.ring.length - this.at); } else out.set(this.ring.subarray(0, this.at));
      this.port.postMessage({ pcm: out, rate: sampleRate }, [out.buffer]);
    };
  }
  process([input]) {
    const a = input[0], { ring } = this; // düğüm tek kanala indirger
    for (let i = 0; i < 128; i++) { ring[this.at] = a ? a[i] : 0; if (++this.at === ring.length) { this.at = 0; this.full = true; } }
    return this.on;
  }
});
