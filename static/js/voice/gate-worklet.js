// Safari ve Firefox yolu: kapı WebAudio içinde çalışır.
import { Gate } from "./gate.js";

registerProcessor("scord-gate", class extends AudioWorkletProcessor {
  constructor() {
    super();
    this.gate = new Gate(sampleRate, d => this.port.postMessage(d));
    this.port.onmessage = e => Object.assign(this.gate, e.data);
  }
  process([input], [output]) {
    if (input.length) this.gate.process(input, output); else this.gate.speak(false);
    return true;
  }
});
