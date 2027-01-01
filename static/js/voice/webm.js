// Son N saniyenin WebM'i: kaydedicinin akışı bloklara ayrılıp bellekte tutulur, istenince geçerli bir dosya olarak yeniden yazılır. Saf (node tests/webm.mjs).
const CLUSTER = 0x1F43B675, SEGMENT = 0x18538067, TIME = 0xE7, SIMPLE = 0xA3, GROUP = 0xA0, BLOCK = 0xA1, TRACKS = 0x1654AE6B, EBML = 0x1A45DFA3, ENTRY = 0xAE, NUMBER = 0xD7, TYPE = 0x83;

/** [değer, bayt] | null: veri yetmedi. mark: kimlikte uzunluk biti değerin parçasıdır. Bilinmeyen boyut Infinity olur. */
function vint(b, at, mark) {
  if (at >= b.length) return null;
  const n = Math.clz32(b[at]) - 23; if (n > 8 || at + n > b.length) return null;
  let v = mark ? b[at] : b[at] & (255 >> n), ones = (b[at] & (255 >> n)) === 255 >> n;
  for (let i = 1; i < n; i++) { v = v * 256 + b[at + i]; ones &&= b[at + i] === 255; }
  return [!mark && ones ? Infinity : v, n];
}
const uint = b => b.reduce((v, x) => v * 256 + x, 0);
const join = (...parts) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out; };
const bytes = (v, n) => Uint8Array.from({ length: n }, (_, i) => Math.floor(v / 256 ** (n - 1 - i)) % 256);
const id = v => bytes(v, v > 0xFFFFFF ? 4 : v > 0xFFFF ? 3 : v > 0xFF ? 2 : 1);
const element = (name, data) => join(id(name), Uint8Array.of(1), bytes(data.length, 7), data); // boyut 8 baytla yazılır
function children(b) { const out = []; for (let at = 0; at < b.length;) { const i = vint(b, at, true), s = i && vint(b, at + i[1]); if (!s) break; at += i[1] + s[1]; out.push([i[0], b.subarray(at, at + s[0])]); at += s[0]; } return out; }

export class WebmRing {
  /** keep: tutulacak saniye */
  constructor(keep) { Object.assign(this, { keep: keep * 1000, rest: new Uint8Array(0), blocks: [], head: null, tracks: null, video: 1, base: 0 }); }
  push(chunk) {
    const b = this.rest.length ? join(this.rest, chunk) : chunk; let at = 0;
    for (;;) {
      const i = vint(b, at, true), s = i && vint(b, at + i[1]); if (!s) break;
      const from = at + i[1] + s[1];
      if (i[0] === SEGMENT || i[0] === CLUSTER) { at = from; continue; } // içine girilir
      if (from + s[0] > b.length) break;
      this.take(i[0], b.slice(from, from + s[0])); at = from + s[0];
    }
    this.rest = b.slice(at); this.trim();
  }
  take(name, data) {
    if (name === EBML) this.head = data;
    else if (name === TIME) this.base = uint(data);
    else if (name === TRACKS) { this.tracks = data; for (const [n, t] of children(data)) if (n === ENTRY) { const f = new Map(children(t)); if (uint(f.get(TYPE) || [0]) === 1) this.video = uint(f.get(NUMBER) || [1]); } }
    else if (name === SIMPLE || name === GROUP) {
      const inner = name === SIMPLE ? data : children(data).find(([n]) => n === BLOCK)?.[1]; if (!inner) return;
      const t = vint(inner, 0), rel = (inner[t[1]] << 8 | inner[t[1] + 1]) << 16 >> 16;
      this.blocks.push({ at: this.base + rel, video: t[0] === this.video, key: t[0] === this.video && (name === SIMPLE ? !!(inner[t[1] + 2] & 128) : !children(data).some(([n]) => n === 0xFB)), name, data, mark: inner.byteOffset - data.byteOffset + t[1] });
    }
  }
  /** Sondan `keep` saniye önceki ana kareden başlanır; öncesi atılır. */
  trim() {
    const end = this.blocks.at(-1)?.at; if (end === undefined) return;
    const first = this.blocks.findLastIndex(x => x.key && x.at <= end - this.keep); if (first > 0) this.blocks.splice(0, first);
  }
  get seconds() { const from = this.blocks.find(x => x.key); return from ? (this.blocks.at(-1).at - from.at) / 1000 : 0; }
  /** → dosyanın parçaları (Blob'a verilir) ya da görüntü yoksa null */
  cut() {
    const first = this.blocks.findIndex(x => x.key); if (first < 0 || !this.tracks) return null;
    const list = this.blocks.slice(first), zero = list[0].at, length = new DataView(new ArrayBuffer(8)), text = s => new TextEncoder().encode(s), out = [];
    length.setFloat64(0, list.at(-1).at - zero + 33);
    out.push(element(EBML, this.head), id(SEGMENT), new Uint8Array(8).fill(255, 1).fill(1, 0, 1),
      element(0x1549A966, join(element(0x2AD7B1, bytes(1e6, 3)), element(0x4489, new Uint8Array(length.buffer)), element(0x4D80, text("SCORD")), element(0x5741, text("SCORD")))), element(TRACKS, this.tracks));
    let start = null;
    for (const x of list) {
      const at = Math.max(0, x.at - zero);
      if (start === null || x.key || at - start > 5000) { start = at; out.push(id(CLUSTER), new Uint8Array(8).fill(255, 1).fill(1, 0, 1), element(TIME, bytes(at, 4))); }
      const data = x.data.slice(), rel = at - start; data[x.mark] = rel >> 8 & 255; data[x.mark + 1] = rel & 255;
      out.push(element(x.name, data));
    }
    return out;
  }
}
