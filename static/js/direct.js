// Doğrudan gönderim: dosya iki tarayıcı arasında WebRTC veri kanalından akar, sunucu yalnızca tanıştırır (dm_rtc). Arayüz içermez.
// Gönderen 1 MB'lık blokları SHA-256 özetiyle yollar; alıcı her bloğu doğrulayıp yazar ve onaylar. Bağlantı kopunca son onaylı bloktan sürer.
import { S, channel, dmPeer, emit, on, relation, user } from "./store.js";
import { send } from "./socket.js";

const BLOCK = 1 << 20, CHUNK = 64 * 1024, WINDOW = 16 * BLOCK, LOW = 1 << 20, HIGH = 4 << 20; // WINDOW: alıcının diske yetişemediği veri belleğini doldurmasın
const OPEN_MS = 20_000, LOST_MS = 90_000, RETRY_MS = 4000, ANSWER_MS = 600_000;
/** Diske akıtamayan tarayıcıda dosya bellekte toplanır; daha büyüğü sekmeyi çökertebilir. */
export const BLOB_MAX = 512 << 20;
export const canStream = () => "showSaveFilePicker" in window;
export const fits = size => canStream() || size <= BLOB_MAX;

export const transfers = new Map(); // kimlik → Transfer
const RUNNING = ["connecting", "active", "waiting", "saving"];
export const running = t => RUNNING.includes(t.state);
const safeName = n => String(n || "").replace(/[\\/:*?"<>|\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "_").replace(/^\.+|[. ]+$/g, "").slice(-150) || "dosya";
const digest = async buf => crypto.subtle ? btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest("SHA-256", buf)))) : null; // https dışında yok; orada boyut ve sıra denetlenir
class Stop extends Error { constructor(code) { super(code); this.code = code; } }

async function fileSink(name) {
  const pick = suggestedName => window.showSaveFilePicker({ suggestedName });
  const handle = await pick(name).catch(e => { if (e instanceof TypeError) return pick(`${name}.dosya`); throw e; }); // tarayıcının sevmediği uzantı
  const w = await handle.createWritable();
  return { write: b => w.write(b), close: () => w.close(), abort: () => w.abort().catch(() => {}) };
}
function blobSink() {
  let parts = [];
  return { write: async b => { parts.push(new Blob([b])); }, close: async () => new Blob(parts, { type: "application/octet-stream" }), abort: async () => { parts = []; } };
}

class Transfer {
  /** state: offer | connecting | active | waiting | saving | done | ended. code: bitiş nedeni, mine: biten taraf ben miyim */
  constructor(p) {
    Object.assign(this, { state: "offer", done: 0, speed: 0, left: null, gen: 0, opened: false, tries: 0, away: false, checked: true, code: null, mine: false, result: null, parts: [], held: 0, chain: Promise.resolve(), wake: () => {} }, p);
    transfers.set(this.id, this); beat();
  }
  changed() { emit("direct", this); }
  signal(data) { send("dm_rtc", { channel_id: this.channelId, sid: this.id, data }); }
  /** Bağlıyken karşıya en kısa yoldan, değilse sunucu üzerinden. */
  tell(data) { if (this.dc?.readyState === "open") this.dc.send(JSON.stringify(data)); this.signal(data); }
  set(state) { if (this.state !== state) { this.state = state; this.changed(); } }

  end(code, mine = true) {
    if (["done", "ended"].includes(this.state)) return;
    if (mine) this.tell({ end: code });
    this.sink?.abort(); this.sink = null;
    Object.assign(this, { code, mine }); this.set("ended");
    setTimeout(() => this.drop(), 300); // son haber veri kanalından çıkabilsin
  }
  complete() {
    this.done = this.size; this.set("done"); emit("direct:done", this);
    setTimeout(() => this.drop(), 1000);
  }
  drop() {
    clearTimeout(this.openTimer); clearTimeout(this.iceTimer);
    const { pc, dc } = this; this.pc = this.dc = null; this.parts = []; this.held = 0;
    if (dc) dc.onclose = dc.onmessage = null;
    if (pc) { pc.onconnectionstatechange = null; pc.close(); }
    this.wake();
  }

  // ── Bağlantı ── her deneme yeni bir bağlantıdır; gen eski denemenin geciken sinyallerini ayırır
  link(gen) {
    this.drop(); this.gen = gen; this.sync = Promise.resolve();
    // TURN bilerek verilmez: dosya hiçbir sunucudan geçmesin, doğrudan yol yoksa açıkça söylensin
    const ice = S.config.ice.map(s => ({ ...s, urls: [s.urls].flat().filter(u => u.startsWith("stun")) })).filter(s => s.urls.length);
    const pc = this.pc = new RTCPeerConnection({ iceServers: ice }), dc = this.dc = pc.createDataChannel("dosya", { negotiated: true, id: 0 });
    dc.binaryType = "arraybuffer"; dc.bufferedAmountLowThreshold = LOW;
    pc.onicecandidate = e => e.candidate && this.signal({ gen, cand: e.candidate });
    pc.onconnectionstatechange = () => {
      clearTimeout(this.iceTimer);
      if (pc.connectionState === "failed") this.lost();
      else if (pc.connectionState === "disconnected") this.iceTimer = setTimeout(() => this.lost(), 5000);
    };
    dc.onclose = () => this.lost();
    dc.onbufferedamountlow = () => this.wake();
    dc.onmessage = e => this.receive(e.data);
    dc.onopen = () => { clearTimeout(this.openTimer); this.opened = true; this.until = 0; this.since = 0; this.set("active"); if (this.out) this.pump(dc).catch(e => (e instanceof Stop || this.dc === dc) && this.fail(e)); };
    this.openTimer = setTimeout(() => this.lost(), OPEN_MS);
    return pc;
  }
  /** Gönderen, alıcının elindeki son bayttan başlayarak bağlanır. */
  async connect(at) {
    this.done = at; if (this.state === "offer") { this.until = 0; this.set("connecting"); }
    const pc = this.link(this.gen + 1);
    await pc.setLocalDescription();
    this.signal({ gen: this.gen, desc: pc.localDescription });
  }
  lost() {
    if (!running(this) || this.state === "saving") return;
    this.drop();
    if (!this.opened && this.out && ++this.tries >= 2) return this.end("route");
    this.until ||= Date.now() + LOST_MS; this.speed = 0;
    this.set("waiting"); this.retryAt = Date.now() + 800;
  }
  fail(e) {
    if (e instanceof Stop) { if (running(this)) this.end(e.code); return; }
    console.warn("Doğrudan gönderim:", e);
    if (this.out) this.lost(); else if (running(this)) this.end("disk");
  }

  hear(d) {
    if (d.end) { if (d.end !== "done") this.end(d.end, false); return; }
    if (d.gone) { if (this.state === "offer" && !this.out) { this.away = true; this.until = Date.now() + LOST_MS; this.changed(); } return; } // kurulu aktarımı kopma denetimi yönetir
    if (d.done) { if (this.out && running(this)) { this.complete(); this.signal({ end: "done" }); } return; }
    if (this.out && d.accept) { if (this.state === "offer" || this.state === "waiting" && !this.pc) this.connect(Math.min(this.size, Math.max(0, +d.at || 0))).catch(e => this.pc && this.fail(e)); return; }
    if (!this.out && d.again) { if (this.state === "done") this.signal({ done: true }); else if (running(this) && this.state !== "saving") { this.drop(); this.set("waiting"); this.chain.then(() => running(this) && this.signal({ accept: true, at: this.done })); } return; }
    if (!d.gen || !running(this)) return;
    if (!this.out && d.desc && d.gen > this.gen) this.link(d.gen);
    const { pc } = this;
    if (!pc || d.gen !== this.gen) return;
    this.sync = this.sync.then(async () => {
      if (d.cand) return pc.addIceCandidate(d.cand);
      if (!d.desc) return;
      await pc.setRemoteDescription(d.desc);
      if (!this.out) { await pc.setLocalDescription(); this.signal({ gen: d.gen, desc: pc.localDescription }); }
    }).catch(e => this.pc === pc && console.warn("Doğrudan gönderim:", e.message));
  }

  // ── Gönderen ──
  async pump(dc) {
    const live = () => this.dc === dc && dc.readyState === "open" && this.state === "active", rest = test => { if (!test() || !live()) return; return new Promise(r => { this.wake = r; }).then(() => rest(test)); };
    let at = this.done;
    while (at < this.size && live()) {
      const buf = await this.file.slice(at, at + BLOCK).arrayBuffer().catch(() => { throw new Stop("file"); }), hash = await digest(buf);
      await rest(() => at + buf.byteLength - this.done > WINDOW);
      for (let o = 0; o < buf.byteLength; o += CHUNK) {
        if (dc.bufferedAmount > HIGH) await rest(() => dc.bufferedAmount > LOW);
        if (!live()) return;
        dc.send(new Uint8Array(buf, o, Math.min(CHUNK, buf.byteLength - o)));
      }
      dc.send(JSON.stringify({ at, n: buf.byteLength, hash }));
      at += buf.byteLength;
    }
  }

  // ── Alıcı ──
  /** Düğme tıklamasıyla çağrılır: kayıt yeri penceresi kullanıcı hareketi ister. */
  async accept() {
    let sink = null;
    if (canStream()) try { sink = await fileSink(this.name); } catch (e) { if (e.name === "AbortError") return; if (this.size > BLOB_MAX) throw new Error("Kayıt dosyası açılamadı. Başka bir klasör dene.", { cause: e }); }
    sink ||= blobSink();
    if (this.state !== "offer" || this.away) return void sink.abort(); // pencere açıkken vazgeçildi
    this.sink = sink; this.set("connecting");
    this.openTimer = setTimeout(() => this.lost(), OPEN_MS);
    this.signal({ accept: true, at: 0 });
  }
  receive(data) {
    if (typeof data !== "string") {
      if (this.out) return;
      this.parts.push(data); this.held += data.byteLength;
      if (this.held > BLOCK) this.fail(new Stop("corrupt"));
      return;
    }
    const m = JSON.parse(data);
    if (m.ack !== undefined) { if (this.out) { this.done = Math.max(this.done, Math.min(this.size, +m.ack || 0)); this.wake(); } return; }
    if (m.n === undefined) return this.hear(m);
    if (this.out) return;
    const { parts, dc } = this; this.parts = []; this.held = 0;
    this.chain = this.chain.then(() => this.dc === dc && this.state === "active" && this.block(parts, m)).catch(e => this.fail(e));
  }
  async block(parts, { at, n, hash }) {
    const buf = await new Blob(parts).arrayBuffer();
    if (buf.byteLength !== n || at !== this.done || at + n > this.size) throw new Stop("corrupt");
    if (!hash || !crypto.subtle) this.checked = false; else if (await digest(buf) !== hash) throw new Stop("corrupt");
    if (!this.sink) return; // bu arada iptal edildi
    await this.sink.write(buf); this.done += n;
    if (this.dc?.readyState === "open") this.dc.send(JSON.stringify({ ack: this.done }));
    if (this.done < this.size) return;
    this.set("saving"); this.result = await this.sink.close() || null; this.sink = null;
    this.tell({ done: true }); this.complete();
  }
}

/** Dosyayı özel sohbetteki kişiye önerir. */
export function offer(channelId, file) {
  const ch = channel(channelId), peer = ch?.kind === "dm" && user(dmPeer(ch).id);
  if (!peer) throw new Error("Doğrudan gönderim yalnızca iki kişilik sohbetlerde çalışır.");
  if (!S.online) throw new Error("Sunucuya bağlı değilsin. Bağlantı gelince tekrar dene.");
  if (peer.status === "offline") throw new Error(`${peer.name} çevrimdışı görünüyor. Doğrudan gönderim için ikinizin de açık olması gerekir.`);
  if (!file.size) throw new Error(`${file.name} boş ya da bir klasör.`);
  const id = crypto.getRandomValues(new Uint32Array(4)).reduce((s, n) => s + n.toString(36), "").padEnd(8, "0").slice(0, 32);
  const t = new Transfer({ id, channelId, peer: peer.id, out: true, file, name: file.name, size: file.size, until: Date.now() + ANSWER_MS });
  propose(t); t.changed();
  return t;
}
const propose = t => t.signal({ offer: { name: t.name.slice(-200), size: t.size } });
export function dismiss(t) { t.result = null; transfers.delete(t.id); emit("direct", t); }

on("dm_rtc", ({ from, channel_id, sid, data }) => {
  const t = transfers.get(sid);
  if (from === S.me.id) { if (data.taken && t && !t.out) dismiss(t); return; } // başka cihazımda yanıtlandı
  if (t) {
    if (t.channelId !== channel_id || t.peer !== from) return;
    if (data.offer) { if (t.state === "offer" && t.away) { t.away = false; t.until = 0; t.changed(); } return; }
    return t.hear(data);
  }
  const o = data.offer;
  if (!o || !Number.isSafeInteger(o.size) || o.size < 1 || relation(from) === "blocked" || [...transfers.values()].filter(x => !x.out && x.state === "offer").length >= 20) return;
  const fresh = new Transfer({ id: sid, channelId: channel_id, peer: from, out: false, name: safeName(o.name), size: o.size });
  fresh.changed(); emit("direct:offer", fresh);
});
on("ready", () => { for (const t of transfers.values()) { if (t.out && t.state === "offer") propose(t); if (t.state === "waiting") t.retryAt = 0; } });
on("user_update", u => { for (const t of transfers.values()) if (t.out && t.state === "offer" && t.peer === u.id && t.away !== (u.status === "offline")) { t.away = !t.away; if (!t.away) propose(t); t.changed(); } });
on("relation", d => { if (d.kind === "blocked") for (const t of transfers.values()) if (t.peer === d.user.id) t.state === "offer" && !t.out ? dismiss(t) : t.end("cancelled"); });
on("error", d => { if (d.for === "dm_rtc") for (const t of transfers.values()) if (!t.opened && t.state !== "done") t.end("refused", false); });

// ── Nabız ── hız, kalan süre, yeniden deneme ve bekleme süresi
let ticker = 0;
function beat() {
  ticker ||= setInterval(() => {
    const now = Date.now(); let busy = false;
    for (const t of transfers.values()) {
      if (t.state === "ended" || t.state === "done") continue;
      busy = true;
      if (t.until && now > t.until) { t.end(t.state === "offer" && t.out ? "silent" : "offline"); continue; }
      if (t.state === "waiting" && t.out && !t.pc && now >= t.retryAt) { t.retryAt = now + RETRY_MS; t.signal({ again: true }); }
      if (t.state !== "active") continue;
      if (!t.since) { t.since = now; t.was = t.done; t.speed = 0; continue; }
      const rate = (t.done - t.was) / (now - t.since) * 1000;
      t.speed = t.speed ? t.speed * .75 + rate * .25 : rate; t.since = now; t.was = t.done;
      t.left = t.speed > 1000 ? (t.size - t.done) / t.speed : null;
      t.changed();
    }
    if (!busy) { clearInterval(ticker); ticker = 0; }
  }, 500);
}
addEventListener("beforeunload", e => { if ([...transfers.values()].some(running)) e.preventDefault(); });
addEventListener("pagehide", () => { for (const t of transfers.values()) if (running(t) || t.state === "offer" && t.out) t.tell({ end: "closed" }); });
