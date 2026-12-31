// Ses düzeyi, mikrofon kazancı ve gürültü kapısı. Worker ile AudioWorklet aynı hesabı kullanır.
export class Gate {
  /** report({level, voice}): saniyede ~20 kez ve konuşma başlayıp bittiğinde */
  constructor(rate, report) {
    Object.assign(this, { rate, report, volume: 1, threshold: 0, gain: 1, hold: 0, voice: false, peak: 0, count: 0 }); // threshold 0 = kapı hep açık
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
    let g = from;
    for (let c = 0; c < output.length; c++) {
      const src = input[c] || input[0], out = output[c];
      g = from;
      for (let i = 0; i < n; i++) {
        if (g !== target) g = target > g ? Math.min(target, g + step) : Math.max(target, g - step);
        out[i] = Math.max(-1, Math.min(1, src[i] * this.volume * g));
      }
    }
    this.gain = g;
    if ((this.count += n) >= rate / 20) this.flush();
  }
  speak(v) { if (v !== this.voice) { this.voice = v; this.flush(); } }
  flush() { this.report({ level: this.peak, voice: this.voice }); this.peak = 0; this.count = 0; }
}
