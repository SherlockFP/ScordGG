// Ses değiştirici: kendi mikrofonumuza uygulanan etkiler. Saf hesap; worker, AudioWorklet ve "Kendini dinle" aynı kodu kullanır.

/** Ayarlarda ve mikrofon menüsünde görünen sıra: [kimlik, ad, açıklama]. */
export const FILTERS = [["yok", "Normal", "Sesin olduğu gibi gider."], ["bas", "Bas güçlendirme", "Kalın sesleri 15 dB yükseltir."], ["radyo", "Lo-Fi radyo", "Telsizden konuşuyormuşsun gibi."],
  ["kalin", "Kalın ses", "Sesini tok ve derin yapar."], ["ince", "İnce ses", "Sesini tiz ve çocuksu yapar."], ["robot", "Robot", "Metalik, tekdüze bir ses."],
  ["yanki", "Yankı", "Büyük bir salondaymışsın gibi."], ["telefon", "Telefon", "Eski bir telefon ahizesinden geliyormuş gibi."],
  ["temiz", "Fısıltı temizleyici", "Kısık konuşmayı yükseltir, uğultu ve hışırtıyı azaltır."]];

/** RBJ süzgeç katsayıları → [b0, b1, b2, a1, a2] */
function rbj(type, f, Q, rate, db = 0) {
  const w = 2 * Math.PI * f / rate, c = Math.cos(w), a = Math.sin(w) / (2 * Q), A = 10 ** (db / 40);
  const [b0, b1, b2, a0, a1, a2] = type === "low" ? [(1 - c) / 2, 1 - c, (1 - c) / 2, 1 + a, -2 * c, 1 - a]
    : type === "high" ? [(1 + c) / 2, -1 - c, (1 + c) / 2, 1 + a, -2 * c, 1 - a]
    : [1 + a * A, -2 * c, 1 - a * A, 1 + a / A, -2 * c, 1 - a / A]; // tepe
  return [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0];
}
function biquads(...list) {
  const s = list.map(c => [c, 0, 0]);
  return x => { for (const m of s) { const [b0, b1, b2, a1, a2] = m[0], y = b0 * x + m[1]; m[1] = b1 * x - a1 * y + m[2]; m[2] = b2 * x - a2 * y; x = y; } return x; };
}
/** Gecikme hattında birbirine geçen iki okuma kafası; ortalama 13 ms gecikme ekler. */
function pitch(ratio, rate) {
  const buf = new Float32Array(8192), size = buf.length, W = rate * .026, step = (1 - ratio) / W;
  let at = 0, phase = 0;
  const tap = p => { const r = at - p * W - 1 + size, i = Math.floor(r), f = r - i; return buf[i % size] * (1 - f) + buf[(i + 1) % size] * f; };
  return x => {
    buf[at] = x; phase = (phase + step + 1) % 1;
    const w = Math.sin(Math.PI * phase) ** 2, y = tap(phase) * w + tap((phase + .5) % 1) * (1 - w);
    at = (at + 1) % size; return y;
  };
}
const MAKE = {
  kalin: rate => { const p = pitch(.76, rate), eq = biquads(rbj("peak", 180, .8, rate, 4)); return x => eq(p(x)); },
  ince: rate => { const p = pitch(1.45, rate), eq = biquads(rbj("high", 160, .7, rate)); return x => eq(p(x)); },
  robot: rate => {
    const buf = new Float32Array(Math.round(rate * .0085)), step = 2 * Math.PI * 62 / rate; let at = 0, w = 0;
    return x => { w = (w + step) % (2 * Math.PI); const y = x * (.3 + 1.1 * Math.sin(w)) + .55 * buf[at]; buf[at] = y; at = (at + 1) % buf.length; return y * .8; };
  },
  yanki: rate => {
    const buf = new Float32Array(Math.round(rate * .21)); let at = 0, soft = 0;
    return x => { const old = buf[at]; soft += (old - soft) * .45; buf[at] = x + soft * .48; at = (at + 1) % buf.length; return x + old * .5; };
  },
  telefon: rate => { const eq = biquads(rbj("high", 350, .9, rate), rbj("high", 350, .7, rate), rbj("low", 3100, .9, rate), rbj("low", 3100, .7, rate), rbj("peak", 1700, 1, rate, 5)); return x => Math.tanh(eq(x) * 2.2) * .7; },
  temiz: rate => {
    const eq = biquads(rbj("high", 110, .7, rate), rbj("high", 110, .7, rate), rbj("peak", 2800, .8, rate, 5), rbj("low", 9000, .7, rate)), fast = 1 - Math.exp(-1 / (rate * .004)), slow = 1 - Math.exp(-1 / (rate * .12));
    let env = 0, gain = 1;
    return x => {
      const y = eq(x), m = Math.abs(y); env += (m - env) * (m > env ? fast : slow);
      const want = env < .0025 ? .35 : Math.min(6, Math.max(.5, (.11 / env) ** .65)); // eşiğin altı zemin gürültüsüdür, yükseltilmez
      gain += (want - gain) * (want < gain ? fast : slow * .6);
      return Math.tanh(y * gain);
    };
  },
};
/** Bir kanal için etki: örnek → örnek. Etki değilse null (bas ve radyo gate.js içinde süzgeçtir). */
export const effect = (kind, rate) => MAKE[kind]?.(rate) || null;
