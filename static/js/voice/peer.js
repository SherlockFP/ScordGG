// Tek kişiyle bağlantı: kusursuz pazarlık (perfect negotiation), kopunca ICE yenileme, ölçüm ve uyarlama.
import { S, pref } from "../store.js";
import { send as wsSend } from "../socket.js";
import { adaptBitrate, adaptBuffer, baseBuffer, tuneSdp } from "./tune.js";

const codecs = kind => RTCRtpReceiver.getCapabilities?.(kind)?.codecs || [];
const opusFirst = (() => {
  const c = codecs("audio"), pick = m => c.filter(x => x.mimeType.toLowerCase() === m);
  return [...pick("audio/red"), ...pick("audio/opus")]; // RED: her pakette bir öncekinin yedeği, kayıpta duyulmaz onarım
})();
const sharpFirst = (() => { // metin ve arayüz için VP9, kamera için donanımın sevdiği varsayılan
  const c = codecs("video"); return [...c.filter(x => x.mimeType === "video/VP9"), ...c.filter(x => x.mimeType !== "video/VP9")];
})();
const ROLES = ["mic", "cam", "screen", "saud"]; // alıcı-vericilerin sırası iki tarafta da budur
const VIDEO = { cam: 1, screen: 1 };

export class Peer {
  /** Dört yol baştan kurulur; kamera ya da ekran açmak yalnızca izi yerine koyar, yeniden pazarlık yapılmaz.
   *  host: {local: {rol: {track, stream}}, plan(): {bitrate, ptime, peers, viewers, video}, watched(): izleyen değişti, media(peer), state(peer), bye(peer), board(peer, veri|null)} */
  constructor(id, host, initiate) {
    Object.assign(this, { id, host, sid: Math.random().toString(36).slice(2, 10), rsid: null, started: initiate, ignoring: false, senders: {}, sent: {}, told: "", ron: [], media: {},
      polite: S.me.id > id, chain: Promise.resolve(), born: Date.now(), downSince: Date.now(), restarts: 0, out: {}, in: {}, stats: null, closed: false });
    const pc = this.pc = new RTCPeerConnection({ iceServers: S.config.ice, bundlePolicy: "max-bundle", rtcpMuxPolicy: "require", iceCandidatePoolSize: 1 });
    // Bağlıyken sinyal ve "ayrıldım" haberi sunucusuz da gider: WebSocket koptuğunda ses yönetilebilir kalır.
    this.dc = pc.createDataChannel("sinyal", { negotiated: true, id: 0 });
    this.dc.onmessage = e => { const d = JSON.parse(e.data); d.bye ? host.bye(this) : this.receive(d); };
    // Çizim tahtası: aynı bağlantıda ikinci kanal, ses pazarlığına dokunmaz. Karşıda yoksa iletiler sessizce düşer.
    this.board = pc.createDataChannel("tahta", { negotiated: true, id: 1 });
    this.board.onopen = () => host.board(this, null); this.board.onmessage = e => host.board(this, e.data);
    pc.onnegotiationneeded = () => { if (this.started) this.offer(); };
    pc.onicecandidate = e => e.candidate && this.run(() => this.send({ cand: e.candidate }));
    pc.onconnectionstatechange = () => this.connection();
    pc.oniceconnectionstatechange = () => this.connection();
    if (initiate) { for (const role of ROLES) pc.addTransceiver(VIDEO[role] ? "video" : "audio"); this.adopt(); }
  }
  adopt() {
    const shown = new MediaStream(); // ekran ile sesi eşzamanlı çalınsın; mikrofon görüntüyü beklemesin diye ayrı kalır
    this.pc.getTransceivers().forEach((t, i) => {
      const role = ROLES[i], list = VIDEO[role] ? role === "screen" ? sharpFirst : [] : opusFirst;
      this.senders[role] = t.sender; t.direction = "sendrecv";
      if (role === "screen" || role === "saud") t.sender.setStreams?.(shown);
      if (list.length) try { t.setCodecPreferences(list); } catch { /* tarayıcının kendi sırası da çalışır */ }
    });
    this.sync();
  }
  get connected() { return this.pc.connectionState === "connected"; }

  /** Pazarlık adımları sırayla yürür; aynı anda gelen mesajlar birbirinin durumunu bozamaz. */
  run(fn) { return this.chain = this.chain.then(() => this.closed ? null : fn()).catch(e => { if (!this.closed) console.warn("Ses bağlantısı:", e.message); }); }

  send(d) {
    const data = { ...d, sid: this.sid, to: this.rsid };
    if (S.online && this.host.joined()) wsSend("rtc", { to: this.id, data });
    else if (this.dc.readyState === "open") this.dc.send(JSON.stringify(data));
  }
  bye() { if (this.dc.readyState === "open") this.dc.send('{"bye":1}'); }

  /** Kurulu bağlantıda teklifi hep kural gereği tek taraf yapar, öteki ister: çakışan teklifin geri alınması Chrome'da gelen görüntüyü kalıcı durduruyor. */
  ask(want) { return this.run(() => this.send({ want })); }
  offer() {
    if (this.rsid && this.polite) return this.ask("offer");
    this.started = true;
    return this.run(async () => {
      if (this.pc.signalingState !== "stable") { this.again = true; return; }
      this.again = false;
      const d = await this.pc.createOffer();
      await this.local(d);
    });
  }
  async local(d) {
    await this.pc.setLocalDescription({ type: d.type, sdp: tuneSdp(d.sdp, this.host.plan()) });
    this.send({ desc: this.pc.localDescription, on: this.on(), watch: this.host.watching });
  }
  tellWatching() { if (this.rsid) this.run(() => this.send({ watch: this.host.watching })); }
  on() { return ROLES.filter(role => this.host.local[role]); }
  receive(d) {
    if (d.to && d.to !== this.sid) return; // önceki bağlantımıza yazılmış
    if (d.want) return void (d.sid === this.rsid && !this.polite && (d.want === "restart" ? this.restart() : this.offer()));
    return this.run(async () => {
      const { pc } = this;
      if (d.cand) {
        if (d.sid === this.rsid) await pc.addIceCandidate(d.cand).catch(e => { if (!this.ignoring) throw e; });
        return;
      }
      if (d.watch !== undefined && d.sid === this.rsid && this.watched !== d.watch) { this.watched = d.watch; this.applySenders(); this.host.watched(); }
      if (!d.desc) { if (d.on && d.sid === this.rsid) { this.ron = d.on; this.settle(); } return; }
      if (this.rsid && d.sid !== this.rsid) return;
      const offer = d.desc.type === "offer", clash = offer && pc.signalingState !== "stable";
      this.ignoring = clash && !this.polite;
      if (this.ignoring && !d.to) this.send({ desc: pc.localDescription, on: this.on() }); // teklifimizi önceki bağlantısı yutmuş olabilir
      if (this.ignoring || !offer && pc.signalingState !== "have-local-offer") return;
      this.rsid = d.sid; this.ron = d.on || []; this.watched = d.watch;
      await pc.setRemoteDescription({ type: d.desc.type, sdp: tuneSdp(d.desc.sdp, this.host.plan()) });
      if (offer) {
        if (!this.senders.mic) this.adopt();
        await this.local(await pc.createAnswer());
        this.started = true;
      }
      this.settle();
    });
  }

  /** Yerel izleri bağlantıya yansıtır (fısıltıda mikrofon izi bu kişiden çekilir, host.hears) ve karşıya hangilerinin açık olduğunu söyler. */
  sync() {
    for (const [role, s] of Object.entries(this.senders)) {
      const want = role === "mic" && !this.host.hears(this.id) ? null : this.host.local[role]?.track || null;
      if ((this.sent[role] || null) !== want) { this.sent[role] = want; const swap = s.replaceTrack(want).catch(e => console.warn("İz değiştirilemedi:", e.message)); if (role === "mic") this.swap = swap; }
    }
    const on = this.on();
    if (this.told !== `${on}` && this.pc.localDescription) this.run(() => this.send({ on: this.on() }));
    this.told = `${on}`;
  }

  settle() {
    if (this.pc.signalingState !== "stable") return;
    this.applySenders();
    const media = {};
    this.pc.getTransceivers().forEach((t, i) => { if (this.ron.includes(ROLES[i])) media[ROLES[i]] = t.receiver.track; });
    this.media = media;
    this.micReceiver = media.mic && this.pc.getReceivers().find(r => r.track === media.mic);
    this.setBuffer(this.in.target ?? baseBuffer(pref("latency")));
    this.host.media(this);
    if (this.again) this.offer();
  }
  setBuffer(ms) {
    const r = this.micReceiver;
    if (r) {
      if ("jitterBufferTarget" in r) r.jitterBufferTarget = ms; else if ("playoutDelayHint" in r) r.playoutDelayHint = ms / 1000;
    }
  }
  applySenders() {
    const { bitrate, peers, viewers, video } = this.host.plan();
    this.out.rate = Math.min(bitrate, this.out.full === bitrate ? this.out.rate ?? bitrate : bitrate); this.out.full = bitrate;
    for (const [role, s] of Object.entries(this.senders)) {
      const p = s.getParameters(), e = p.encodings?.[0];
      if (!e) continue;
      const voice = role === "mic", picture = VIDEO[role], v = video[role];
      e.active = !picture || this.watched !== false; // karşıda sahne kapalıysa görüntü yollanmaz
      e.priority = e.networkPriority = voice ? "high" : picture ? "low" : "medium"; // görüntü sesi asla sıkıştırmasın
      if (!picture) e.maxBitrate = voice ? this.out.rate : 160_000;
      if (v) {
        e.maxBitrate = Math.round(v.bitrate / (v.manual ? 1 : Math.max(1, viewers / 2)) * (this.out.video ?? 1)); // elle seçilen hız kalabalıkta bölünmez
        e.maxFramerate = v.fps;
        e.scaleResolutionDownBy = v.scale * (role === "screen" ? 1 : peers > 5 ? 2 : peers > 2 ? 1.5 : 1);
        if (role === "screen") p.degradationPreference = v.balanced ? "balanced" : v.smooth ? "maintain-framerate" : "maintain-resolution";
        const codec = v.codecs && v.codecs.map(name => p.codecs?.find(c => c.mimeType === `video/${name}` && !/packetization-mode=0/.test(c.sdpFmtpLine))).find(Boolean);
        if (codec) { const { payloadType, ...c } = codec; e.codec = c; } else delete e.codec; // yeniden pazarlık istemeden kodek değişir; bilmeyen tarayıcı yok sayar
      }
      s.setParameters(p).catch(() => {}); // pazarlık sürüyorsa settle() yeniden uygular
    }
  }

  // ── Kopma ve onarım ──
  connection() {
    if (this.closed) return;
    const s = this.pc.connectionState;
    if (s === "connected") { this.downSince = 0; this.restarts = 0; clearTimeout(this.timer); this.timer = null; }
    else {
      this.downSince ||= Date.now();
      if (s === "failed") this.restart();
      else if (this.pc.iceConnectionState === "disconnected" && !this.timer) this.timer = setTimeout(() => { this.timer = null; if (!this.connected) this.restart(); }, this.polite ? 2500 : 1200);
    }
    this.host.state(this);
  }
  restart() {
    if (this.closed || Date.now() - (this.restartAt || 0) < 3000) return;
    this.restartAt = Date.now(); this.restarts++;
    if (this.rsid && this.polite) return this.ask("restart");
    this.run(async () => {
      if (this.pc.signalingState === "have-local-offer") await this.pc.setLocalDescription({ type: "rollback" }); // yanıtı kaybolmuş teklif yolu tıkamasın
      this.pc.restartIce();
    });
  }
  close() { this.closed = true; clearTimeout(this.timer); this.pc.close(); }

  // ── Ölçüm ──
  /** Bu kişiye şu an görüntü gidiyor mu? */
  get showing() { return this.watched !== false && !!(this.host.local.cam || this.host.local.screen); }
  async measure() {
    const { pc } = this, all = await pc.getStats();
    if (this.closed) return;
    const by = {};
    let pair;
    for (const r of all.values()) {
      if (r.type === "transport") pair = all.get(r.selectedCandidatePairId) || pair;
      else if (r.type === "candidate-pair" && r.nominated && r.state === "succeeded") pair ||= r;
      else if (r.type === "inbound-rtp" && r.trackIdentifier === this.media.mic?.id) by.in = r;
      else if (r.type === "outbound-rtp" && r.mid === this.midOf("mic")) by.out = r;
      else if (r.kind === "video") for (const role in VIDEO) if (r.type === "inbound-rtp" && r.trackIdentifier === this.media[role]?.id) by[`in ${role}`] = r; else if (r.type === "outbound-rtp" && this.host.local[role] && r.mid === this.midOf(role)) by[`out ${role}`] = r;
    }
    by.remote = by.out && all.get(by.out.remoteId);
    const was = this.last || {}, now = performance.now(), dt = (now - (was.at || now - 1000)) / 1000;
    const d = (r, k) => Math.max(0, (by[r]?.[k] || 0) - (was[r]?.[k] || 0));
    const got = d("in", "packetsReceived"), lost = d("in", "packetsLost"), played = d("in", "jitterBufferEmittedCount");
    const loss = got + lost ? lost / (got + lost) : 0;
    const concealed = d("in", "totalSamplesReceived") ? (d("in", "concealedSamples") - d("in", "silentConcealedSamples")) / d("in", "totalSamplesReceived") : 0;
    const rtt = Math.round((pair?.currentRoundTripTime ?? by.remote?.roundTripTime ?? 0) * 1000), jitter = Math.round((by.in?.jitter || 0) * 1000);
    if (by.in && got) this.setBuffer(adaptBuffer(this.in, { concealed, jitter, loss }, baseBuffer(pref("latency"))));
    if (by.remote) {
      const { rate, video = 1 } = this.out;
      this.out.rate = adaptBitrate(this.out, { loss: by.remote.fractionLost || 0, rtt }, this.host.plan().bitrate, this.showing);
      if (Math.abs(this.out.rate - rate) > 1000 || (this.out.video ?? 1) !== video) this.applySenders();
    }
    const video = { in: {}, out: {} };
    for (const way in video) for (const role in VIDEO) {
      const key = `${way} ${role}`, r = by[key]; if (!r || !was[key]) continue; // ilk ölçümde fark alınamaz
      video[way][role] = { w: r.frameWidth || 0, h: r.frameHeight || 0, fps: Math.round(d(key, way === "in" ? "framesDecoded" : "framesEncoded") / dt), kbps: Math.round(d(key, way === "in" ? "bytesReceived" : "bytesSent") * 8 / dt / 1000),
        codec: all.get(r.codecId)?.mimeType.slice(6) || "", limit: r.qualityLimitationReason || "none", source: all.get(r.mediaSourceId)?.framesPerSecond ?? null };
    }
    this.last = { at: now, ...by };
    this.stats = {
      rtt, jitter, loss, concealed, bitrate: Math.round(d("in", "bytesReceived") * 8 / dt / 1000), sent: Math.round(d("out", "bytesSent") * 8 / dt / 1000),
      target: Math.round(this.out.rate / 1000), buffer: played ? Math.round(d("in", "jitterBufferDelay") / played * 1000) : this.stats?.buffer || 0,
      relay: [pair?.localCandidateId, pair?.remoteCandidateId].some(id => all.get(id)?.candidateType === "relay"),
      red: this.senders.mic?.getParameters().codecs?.[0]?.mimeType === "audio/red", state: pc.connectionState, level: by.in?.audioLevel || 0, video,
    };
  }
  midOf(role) { return this.pc.getTransceivers().find(t => t.sender === this.senders[role])?.mid; }
}
