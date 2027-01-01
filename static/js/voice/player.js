// Uzak sesi çalar. %100'e kadar doğrudan <audio> (en kısa yol), üstünde WebAudio kazancı.
import { emit, pref } from "../store.js";
import { ac } from "./ctx.js";

const players = new Set(), CTX_SINK = "setSinkId" in AudioContext.prototype; // Firefox ve Safari'de WebAudio çıkışı hoparlör seçemez
export class Player {
  constructor(track) {
    this.track = track; this.stream = new MediaStream([track]);
    // Chrome uzak WebRTC akışını WebAudio'ya ancak bir medya öğesine bağlıysa akıtır; öğe bu yüzden her durumda durur.
    this.el = new Audio(); this.el.autoplay = true; this.el.srcObject = this.stream;
    players.add(this); this.sink(); this.play();
  }
  play() { this.el.play().then(() => emit("voice:unblocked"), e => e.name === "NotAllowedError" && emit("voice:blocked")); }
  sink() { for (const el of [this.el, this.out]) el?.setSinkId?.(pref("speakerId") || "").catch(() => {}); }
  /** gain: kişi × genel düzey × dengeleme. Doğrudan yol gecikme eklemez ama yükseltemez; WebAudio yolu ~19 ms ekler (ölçüldü).
   *  stay: dengeleme açıkken düzey 1 çevresinde gezinir, iki yol arasında gidip gelmek duyulur: bir kez geçince orada kal. */
  volume(gain, muted, stay = false) {
    const boost = !muted && (gain > 1 || stay && !!this.gain);
    this.el.muted = muted || boost; this.el.volume = Math.min(1, gain);
    if (boost) {
      if (!this.gain) { this.source = ac().createMediaStreamSource(this.stream); this.gain = new GainNode(ac(), { gain }); this.source.connect(this.gain).connect(this.output()); }
      this.gain.gain.setTargetAtTime(gain, ac().currentTime, .015);
    } else if (this.gain) { this.source.disconnect(); this.gain.disconnect(); this.gain = this.source = null; if (this.out) this.out.srcObject = this.out = null; }
  }
  /** Yükseltilmiş sesin çıkışı; gerekirse seçili hoparlöre bir <audio> üzerinden gider. */
  output() {
    if (CTX_SINK || !pref("speakerId")) return ac().destination;
    const d = ac().createMediaStreamDestination();
    this.out = new Audio(); this.out.srcObject = d.stream; this.sink(); this.out.play().catch(() => {});
    return d;
  }
  stop() { players.delete(this); this.volume(0, true); this.el.srcObject = null; }
}
export const resumeAll = () => players.forEach(p => p.el.paused && p.play());
export const rerouteAll = () => players.forEach(p => p.sink());
