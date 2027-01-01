// Ses düzeyi, ses filtresi, mikrofon kazancı ve gürültü kapısı. Worker ile AudioWorklet aynı hesabı kullanır.
import { effect } from "./effects.js";

/** WebAudio'nun BiquadFilterNode katsayıları: bas = lowshelf 200 Hz +15 dB, radyo = bandpass 1000 Hz Q 2. → [b0, b1, b2, a1, a2] | null */
export function biquad(kind, rate) {
  if (kind === "radyo") { const w = 2 * Math.PI * 1000 / rate, a = Math.sin(w) / 4, a0 = 1 + a; return [a / a0, 0, -a / a0, -2 * Math.cos(w) / a0, (1 - a) / a0]; }
  if (kind !== "bas") return null;
  const A = 10 ** (15 / 40), w = 2 * Math.PI * 200 / rate, c = Math.cos(w), k = Math.sin(w) * Math.SQRT2 * Math.sqrt(A), a0 = A + 1 + (A - 1) * c + k;
  return [A * (A + 1 - (A - 1) * c + k), 2 * A * (A - 1 - (A + 1) * c), A * (A + 1 - (A - 1) * c - k), -2 * (A - 1 + (A + 1) * c), A + 1 + (A - 1) * c - k].map(v => v / a0);
}
export class Gate {
  /** report({level, voice}): saniyede ~20 kez ve konuşma başlayıp bittiğinde */
  constructor(rate, report) {
    Object.assign(this, { rate, report, volume: 1, threshold: 0, gain: 1, hold: 0, voice: false, peak: 0, count: 0, filter: "yok", memory: [] }); // threshold 0 = kapı hep açık
  }
  process(input, output) {
    const n = input[0].length, { rate } = this, limit = this.threshold || .008;
    // Kısa dilimlerle ölçülür: 10 ms'lik blokta hecenin başı yakalanıp kapı aynı blokta açılır.
    let level = 0;
    for (let i = 0; i < n; i += 120) {
      const end = Math.min(n, i + 120);
      let sum = 0;
      for (let k = i; k < end; k++) sum += input[0][k] ** 2;
      level = Math.max(level, Math.sqrt(sum / (end - i)) * this.volume);
    }
    if (level > this.peak) this.peak = level;
    if (level >= limit) { this.hold = rate * .28; this.speak(true); }
    else if (level >= limit / 2 && this.voice) this.hold = Math.max(this.hold, rate * .06); // kelime sonu kesilmesin
    else if ((this.hold -= n) <= 0) this.speak(false);

    const target = !this.threshold || this.voice ? 1 : 0, step = target > this.gain ? 1 / (.002 * rate) : 1 / (.09 * rate), from = this.gain;
    if (this.filter !== this.made) { this.made = this.filter; this.coef = biquad(this.filter, rate); this.memory = []; this.fx = []; }
    const f = this.coef, coloured = !f && this.filter !== "yok";
    let g = from;
    for (let c = 0; c < output.length; c++) {
      const src = input[c] || input[0], out = output[c];
      g = from;
      const m = this.memory[c] ||= [0, 0], fx = coloured ? this.fx[c] ??= effect(this.filter, rate) : null;
      for (let i = 0; i < n; i++) {
        if (g !== target) g = target > g ? Math.min(target, g + step) : Math.max(target, g - step);
        let x = src[i];
        if (f) { const y = f[0] * x + m[0]; m[0] = f[1] * x - f[3] * y + m[1]; m[1] = f[2] * x - f[4] * y; x = y; }
        x *= this.volume * g;
        if (fx) x = fx(x); // kapıdan sonra: yankının kuyruğu kelime bitince de sürer
        out[i] = Math.max(-1, Math.min(1, x));
      }
    }
    this.gain = g;
    if ((this.count += n) >= rate / 20) this.flush();
  }
  speak(v) { if (v !== this.voice) { this.voice = v; this.flush(); } }
  flush() { this.report({ level: this.peak, voice: this.voice }); this.peak = 0; this.count = 0; }
}
