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
// ── Görüntü ──
/** Yayın ve kamera boyutları; "kaynak" hiç küçültmez. */
export const SIZES = { "360p": [640, 360], "480p": [854, 480], "720p": [1280, 720], "1080p": [1920, 1080], "1440p": [2560, 1440], "4k": [3840, 2160], kaynak: null };
export const SCREEN_FPS = [15, 30, 60, 120, 144, 240, 300], CAM_FPS = [15, 30, 60];
export const MAX_KBPS = 50_000;
/** İzleyici başına bit hızı (bps). 1080p 30 karede ekran 6, kamera 3,6 Mbps; ikiye katlanan piksel ya da kare iki kat bit istemez. */
export const videoBitrate = (w, h, fps, cam = false) => Math.round(Math.min(MAX_KBPS, (cam ? 3600 : 6000) * (w * h / 2073600) ** .8 * (fps / 30) ** .585)) * 1000;
/** Tarayıcı istenen boyutu uygulamadıysa kodlayıcı küçültsün. Dik telefon kamerası ve 16:10 ekran boşuna küçülmez. */
export function downscale(w, h, size) {
  const box = SIZES[size], by = box && w && h ? Math.max(Math.max(w, h) / box[0], Math.min(w, h) / box[1]) : 1;
  return by > 1.3 ? by : 1;
}
/** Kodek sırası. hw: ekran kartının işlediği kodekler. Donanım varsa o, yoksa akıcılıkta en hafif, netlikte metni en iyi sıkıştıran öne geçer.
 * 60 kareden hızlısını ekran kartı onaylamadıysa VP8: H264 çoğu kartta 60'ta kalır. */
export function codecOrder(smooth, hw, fps = 30) {
  const base = smooth && fps > 60 ? ["VP8", "H264", "VP9", "AV1"] : smooth ? ["H264", "VP8", "VP9", "AV1"] : ["VP9", "AV1", "H264", "VP8"];
  const fast = (smooth ? ["H264", "AV1", "VP9", "VP8"] : ["AV1", "VP9"]).filter(c => hw.includes(c));
  return [...new Set([...fast, ...base])];
}
/** Uygulamanın istek sınırı. Gerçek hız kaynağa ve kodlayıcıya bağlı. */
export const CAPTURE_MAX = Math.max(...SCREEN_FPS);
/** Yayının gerçekten hangi hızda yakalandığı: 60 üstü ancak ölçülünce geçerli olur. Yoksa 60 kare gelen ekran 300'e göre kodlanıp boşuna bulanır. s: durum */
export function realFps(s, got, want) {
  if (want <= 60) return want;
  s.fast = got > 75 ? Math.min(3, (s.fast || 0) + 1) : got > 20 ? Math.max(-3, (s.fast || 0) - 1) : s.fast || 0; // duran ekranda kare gelmez, o sayılmaz
  if (s.fast >= 2) s.high = true; else if (s.fast <= -2) s.high = false;
  if (!s.high) { delete s.rate; return 60; }
  // 118 fps veren kaynağa 300 fps bütçesi ayırma. Küçük oynamalar kodeği yeniden seçtirmesin.
  if (got > 75 && Number.isFinite(got) && (!s.rate || Math.abs(got - s.rate) > s.rate * .12))
    s.rate = Math.round(got);
  return Math.min(want, s.rate || 60);
}
/** Yakalanan kare 60'ı rahat geçtiği halde giden yaklaşık 60'ta mı takılıyor? Art arda dört ölçümde öyleyse true: kodek değiştirilmeli. s: durum */
export function stuckAt60(s, v) {
  s.stuck = v && v.source > 80 && v.fps > 20 && v.fps <= 66 && v.limit !== "bandwidth" ? (s.stuck || 0) + 1 : 0;
  return s.stuck >= 4 && !(s.stuck = 0);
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
 * video: bu kişiye görüntü de gidiyor. Hattı dolduran odur, önce onun payı (s.video, 0,4-1) kısılır; ses ancak görüntü dibe inince düşer.
 * Görüntünün asıl hızını tarayıcının tıkanıklık denetimi bulur; daha çok kısmak yayını gereksiz yere bulandırır.
 */
export function adaptBitrate(s, { loss, rtt }, full, video = false) {
  s.best = Math.min(rtt || Infinity, (s.best ?? Infinity) + Math.max(.5, (rtt - s.best) * .03 || 0)); // yol değişirse taban ~10 sn'de uyum sağlar
  const slow = rtt > s.best * 2 + 80, bad = slow || loss > .1;
  s.good = bad || loss > .05 ? 0 : (s.good || 0) + 1;
  s.rate = Math.min(full, s.rate ?? full);
  if (s.wait > 0) s.wait--;
  else if (bad && video && (s.video ?? 1) > .4) { s.video = Math.max(.4, (s.video ?? 1) * .75); s.wait = 4; }
  else if (bad) { s.rate = Math.max(Math.min(s.rate, slow ? 24000 : 48000), s.rate * .6); s.wait = 4; }
  if (s.good > 4) { if (s.rate < full) s.rate = Math.min(full, s.rate * 1.12); else s.video = Math.min(1, (s.video ?? 1) * 1.12); }
  return s.rate = Math.round(s.rate);
}

// ── Ses dengeleme ──
/**
 * Kişinin yükseltme ya da kısma katı. Konuşurken ölçülen yüksekliğin yavaş ortalamasından hesaplanır, susunca olduğu yerde kalır:
 * arka plan gürültüsü yükselmez, ses "nefes almaz". Ses örneklerine dokunmaz, yalnızca düzeyi ayarlar.
 * s: kişinin belleği; level: 0-1 anlık düzey; dt: saniye.
 */
export function levelGain(s, level, dt) {
  s.db ??= 0;
  if (level > .006) {
    s.heard = (s.heard || 0) + dt;
    s.power = s.power === undefined ? level ** 2 : s.power + (level ** 2 - s.power) * (1 - Math.exp(-dt / Math.min(5, .5 + s.heard)));
    const off = Math.max(-16, Math.min(10, -23 - 10 * Math.log10(s.power))) - s.db; // hedef -23 dBFS
    if (s.heard > .8 && Math.abs(off) > (s.moving ? .3 : 1.5)) { s.moving = true; s.db += Math.max(-5 * dt, Math.min(2.5 * dt, off)); } else s.moving = false;
  }
  return 10 ** (s.db / 20);
}

// ── Sade dille öneriler ──
/** Berk'in, Ayşe'nin, Umut'un */
export function genitive(name) {
  const v = [...name.toLocaleLowerCase("tr")].filter(c => "aıoueiöü".includes(c)).at(-1), end = { a: "ın", ı: "ın", o: "un", u: "un", e: "in", i: "in", ö: "ün", ü: "ün" }[v] || "in";
  return `${name}'${/[aıoueiöü]$/i.test(name.toLocaleLowerCase("tr")) ? "n" : ""}${end}`;
}
/** Kişiyle bağlantının durumu → {grade: iyi|orta|zayif, text}. crowd: başka kişilerle bağlantılar (hepsi kötüyse sorun bizdedir). */
export function linkAdvice(s, name, crowd = []) {
  if (!s) return { grade: "orta", text: "Bağlantı ölçülüyor." };
  const shaky = p => p.loss > .03 || p.concealed - p.loss > .04 || p.jitter > 45, slow = p => p.rtt > 250;
  const mine = crowd.length && crowd.every(p => shaky(p) || slow(p));
  if (mine && (shaky(s) || slow(s))) return { grade: "zayif", text: "Herkesle bağlantın zayıf, sorun büyük olasılıkla senin internetinde. Süren indirmeleri durdur, Wi-Fi yerine kablo dene." };
  if (s.loss > .08 || s.concealed - s.loss > .1) return { grade: "zayif", text: `${genitive(name)} interneti çok dalgalı, sesi kesik gelebilir. Kamerasını kapatması ya da modeme yaklaşması işe yarar.` };
  if (shaky(s)) return { grade: "orta", text: `${genitive(name)} interneti dalgalı. Sesi arada takılabilir, SCORD kayıpları onarmaya çalışıyor.` };
  if (slow(s)) return { grade: "orta", text: `${name} ile aranızdaki yol uzun, sesi yaklaşık ${Math.round(s.rtt / 2 + s.buffer)} ms geç gelir. VPN açıksa kapatmayı deneyin.` };
  if (s.relay) return { grade: "iyi", text: `${name} ile bağlantın iyi, ama ağınız izin vermediği için bir aktarma sunucusundan geçiyor.` };
  return { grade: "iyi", text: `${name} ile bağlantın iyi.` };
}
/** Mikrofon kaydının değerlendirmesi → [{kind: ok|warn|error, text, fix?}]. fix: gain | noise | volume-up | volume-down */
export function micAdvice(pcm, rate) {
  const n = Math.round(rate * .02), rms = [];
  let top = 0, clipped = 0;
  for (let i = 0; i + n <= pcm.length; i += n) { let sum = 0; for (let k = i; k < i + n; k++) { const v = Math.abs(pcm[k]); sum += v * v; if (v > top) top = v; if (v > .985) clipped++; } rms.push(Math.sqrt(sum / n)); }
  const order = [...rms].sort((a, b) => a - b), floor = order[Math.floor(order.length * .1)] || 0, loud = order[Math.floor(order.length * .9)] || 0, db = v => 20 * Math.log10(v || 1e-6);
  if (top < .0002) return [{ kind: "error", text: "Mikrofonundan hiç ses gelmiyor. Kulaklığın üstündeki sessize alma düğmesine bak ya da aşağıdan başka bir mikrofon seç." }];
  const out = [], speech = db(loud);
  if (speech < -44 || speech - db(floor) < 8) out.push({ kind: "warn", text: speech - db(floor) < 8 && speech > -40 ? "Konuşman arka plan sesinden ayrılmıyor. Daha sessiz bir yerde ya da mikrofona yakın dene." : "Sesin neredeyse hiç duyulmuyor. Mikrofona yaklaş, doğru mikrofonun seçili olduğuna bak.", fix: "volume-up" });
  else if (speech < -33) out.push({ kind: "warn", text: "Sesin biraz kısık. Mikrofona yaklaş ya da mikrofon düzeyini yükselt.", fix: "volume-up" });
  else if (clipped > rate * .002 || speech > -9) out.push({ kind: "warn", text: "Sesin çok yüksek, patlıyor. Mikrofondan biraz uzaklaş ya da düzeyi düşür.", fix: "volume-down" });
  else out.push({ kind: "ok", text: "Ses düzeyin iyi, arkadaşların seni rahat duyar." });
  if (db(floor) > -48 && speech - db(floor) >= 8) out.push({ kind: "warn", text: "Arkada belirgin bir uğultu var. Gürültü engellemeyi açmak ya da fanı uzaklaştırmak işe yarar.", fix: "noise" });
  return out;
}

// ── Mikrofon sorunları ── rows: [{me: mikrofon düzeyi, them: başkaları konuşuyor mu}], ~90 ms arayla, son 12 saniye
/** Hoparlörün sesi mikrofona giriyor mu: ben yalnızca onlar konuşurken, hem de hep "konuşuyorsam" evet. Sohbet eden iki kişi sırayla konuşur. */
export function echoing(rows) {
  const on = .012, late = rows.map((r, i) => ({ me: r.me > on, them: rows.slice(Math.max(0, i - 3), i + 1).some(x => x.them) })); // yankı ~0,3 sn geriden gelebilir
  const during = late.filter(r => r.them), quiet = late.filter(r => !r.them), share = list => list.filter(r => r.me).length / (list.length || 1);
  return during.length > 35 && quiet.length > 22 && share(during) > .7 && share(quiet) < .1;
}
/** Ötme: konuşmadan farklı olarak 3 saniye boyunca hiç kısılmayan yüksek ses. */
export const howling = rows => { const last = rows.slice(-33).map(r => r.me); return last.length === 33 && Math.min(...last) > .12 && Math.max(...last) / Math.min(...last) < 2.5; };

/** Uzun sessizlikleri kısaltır, baştakini atar: 15 saniyelik tekrar boş beklemeyle geçmesin. */
export function squeeze(pcm, rate, keep = .35) {
  const n = Math.round(rate * .02), max = Math.round(keep / .02), out = new Float32Array(pcm.length);
  let at = 0, quiet = max; // baştaki sessizlik hiç alınmaz
  for (let i = 0; i < pcm.length; i += n) {
    const part = pcm.subarray(i, i + n); let sum = 0; for (const v of part) sum += v * v;
    quiet = Math.sqrt(sum / part.length) > .003 ? 0 : quiet + 1;
    if (quiet <= max) { out.set(part, at); at += part.length; }
  }
  return out.slice(0, at);
}
