// Ses kalitesi ve gecikme kararları. Saf fonksiyonlar: tarayıcı gerektirmez, tests/voice_tune.mjs ile denenir.

const BUFFER = { dusuk: 0, dengeli: 60, kararli: 150 };
export const baseBuffer = latency => BUFFER[latency] ?? 0;
/** 10 ms'lik paketler konuşmayı bir kare erken yola çıkarır, karşılığında biraz fazla başlık verisi taşır. */
export const packetTime = latency => latency === "dusuk" ? 10 : 20;

/** Kişi başına hedef Opus bit hızı. Mesh'te herkese ayrı gönderildiği için kalabalıkta toplam yükleme sınırlanır. */
export function targetBitrate(quality, channelKbps, peers) {
  const want = quality === "dusuk" ? 32 : quality === "muzik" ? 256 : channelKbps || 64;
  return Math.round(Math.max(24, Math.min(want, 1600 / Math.max(1, peers) / 2)) * 1000); // /2: RED her paketi bir kez yineler
}
export const threshold = sensitivity => sensitivity > 0 ? 10 ** ((-72 + sensitivity * .52) / 20) : 0;

/**
 * Opus ayarlarını SDP'ye yazar. Karşı tarafın SDP'sindeki değerler BİZİM kodlayıcımızı, kendi SDP'mizdekiler çözücümüzü belirler.
 * BUNDLE altında aynı yük türü her m-satırında aynı fmtp'yi taşımak zorunda olduğundan bütün ses satırlarına aynısı yazılır.
 * Stereo hep açıktır: müzik kipi ve ekran sesi yeniden pazarlık istemez, tek kanallı mikrofonda Opus ikinci kanala bit harcamaz.
 * dtx: sessizlikte ses paketi yerine 0,4 sn'de bir işaret gider; mikrofonu kapalı ya da susan kişi hat doldurmaz.
 */
export function tuneSdp(sdp, { bitrate, ptime, dtx }) {
  const pts = new Set([...sdp.matchAll(/^a=rtpmap:(\d+) opus\/48000/gmi)].map(m => m[1]));
  const fmtp = `minptime=10;useinbandfec=1;usedtx=${+!!dtx};maxaveragebitrate=${bitrate};stereo=1;sprop-stereo=1`;
  const out = [];
  for (const line of sdp.split("\r\n")) {
    if (/^a=ptime:/.test(line) || pts.has(/^a=fmtp:(\d+) /.exec(line)?.[1])) continue;
    out.push(line);
    const pt = /^a=rtpmap:(\d+) opus\/48000/i.exec(line)?.[1];
    if (pt) out.push(`a=fmtp:${pt} ${fmtp}`, `a=ptime:${ptime}`);
  }
  return out.join("\r\n");
}

/**
 * Alıcı tamponunun alt sınırı. NetEq titremeye kendisi uyar; bu sınır yalnızca geç gelen paketler duyulur kesinti yapıyorsa büyür
 * (yolda kaybolan paketi beklemek hiçbir şey kazandırmaz)
 * ve ortam düzelince birkaç saniyede tabana iner ki gecikme gereksiz yere birikmesin.
 */
export function adaptBuffer(s, { concealed, jitter, loss }, base) {
  const bad = concealed > .03 + loss || jitter > 50;
  s.calm = bad ? 0 : (s.calm || 0) + 1;
  s.target = Math.max(base, s.target ?? base);
  if (bad) s.target = Math.min(base + 150, s.target + 25);
  else if (s.calm > 3) s.target = s.target - base < 8 ? base : base + (s.target - base) * .7;
  return s.target = Math.round(s.target);
}
/**
 * Gönderici bit hızı (saniyede bir çağrılır). Şişen gecikme tıkanıklıktır: hızla düşer. Tek başına kayıp çoğunlukla kablosuz ağdandır,
 * RED onarır; ancak %10'u aşınca ve en çok 48 kbps'e kadar düşürülür. Aynı ölçüm raporu ~5 sn boyunca yinelendiği için
 * bir düşüşten sonraki 5 saniyede yeniden düşürülmez.
 */
export function adaptBitrate(s, { loss, rtt }, full) {
  s.best = Math.min(rtt || Infinity, (s.best ?? Infinity) + Math.max(.5, (rtt - s.best) * .03 || 0)); // yol değişirse taban ~10 sn'de uyum sağlar
  const slow = rtt > s.best * 2 + 80, bad = slow || loss > .1;
  s.good = bad || loss > .05 ? 0 : (s.good || 0) + 1;
  s.rate = Math.min(full, s.rate ?? full);
  if (s.wait > 0) s.wait--;
  else if (bad) { s.rate = Math.max(Math.min(s.rate, slow ? 24000 : 48000), s.rate * .6); s.wait = 4; }
  if (s.good > 4) s.rate = Math.min(full, s.rate * 1.12);
  return s.rate = Math.round(s.rate);
}
