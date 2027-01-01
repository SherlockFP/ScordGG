// Ortak çalmanın saati ve sabrı (arayüzsüz, node tests/sync.mjs): müzik botu ve birlikte izleme kullanır.

/** Sunucu saati. Gidiş dönüşü en kısa süren ping en doğru olandır; geciken pingler tahmini bozmaz. */
export function serverClock(time = () => performance.now()) {
  let list = []; // {rtt, off}: son iki dakikanın pingleri
  const best = () => list.reduce((a, b) => b.rtt < a.rtt ? b : a);
  return {
    add(sent, server) {
      const got = time(), s = { rtt: got - sent, off: server - (sent + got) / 2 };
      // Gerçek fark iki ölçümün de yarım gidiş dönüşü içindedir; kesişmiyorlarsa saatlerden biri atlamıştır (uyku, saat ayarı)
      if (list.length && Math.abs(s.off - best().off) > (s.rtt + best().rtt) / 2 + 30) list = [];
      list.push(s); if (list.length > 24) list.shift();
    },
    /** Henüz ping yokken olayın üstündeki saat yeter. */
    hint(server) { if (!list.length) list.push({ rtt: 2000, off: server - time() }); },
    now: () => time() + (list.length ? best().off : Date.now() - time()),
  };
}
export const clock = serverClock();

/** Kaymada ne yapılacağı. Atlama duyulur: yalnızca büyük ve süren kaymada, giderek seyrekleşerek yapılır. Küçüğü hızla kapanır.
 *  near: yeni başlayan ya da sarılan parçada, far: çalarken atlanan kayma (sn). */
export function keeper({ near = .3, far = .6 } = {}) {
  let fixes = 3, since = 0, last = -1e9, wait = 5000, trim = 0;
  return {
    /** Parça başladı ya da biri sardı: ilk düzeltmeler sabırsızdır, sonuncusu daha hoşgörülü. */
    settle() { fixes = 3; since = 0; trim = 0; },
    /** Başka nedenle atlandı */
    sought(t) { last = t; since = 0; trim = 0; },
    seek(drift, t) {
      if (Math.abs(drift) <= (fixes > 1 ? near : fixes ? near * 1.7 : far)) { since = 0; return false; }
      since ||= t;
      if (t - since < (fixes ? 400 : 2500) || t - last < (fixes ? 1500 : wait)) return false;
      if (fixes) fixes--; else wait = t - last > 120_000 ? 5000 : Math.min(30_000, wait * 2);
      this.sought(t); return true;
    },
    /** Çalma hızı: 60 ms'yi aşınca başlar, kapanınca biter. Binde 5 (en çok yüzde 1) perde farkı duyulmaz. */
    rate(drift) {
      if (trim ? Math.sign(trim) * drift > -.015 : Math.abs(drift) < .06) trim = 0;
      else trim = Math.abs(drift) > .25 ? -Math.sign(drift) * .01 : trim || -Math.sign(drift) * .005;
      return 1 + trim;
    },
  };
}
