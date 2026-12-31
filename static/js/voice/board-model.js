// Çizim tahtasının ortak durumu: hangi sırayla gelirse gelsin herkeste aynı sonuca varan kayıt kümesi. Tarayıcıya bağlı değildir.
export const W = 1600, H = 1000; // tahtanın ortak ölçüsü
const UNIT = 10, MAX_ITEMS = 3000, MAX_COORDS = 400_000; // tamamı birkaç MB: sonradan katılana tek seferde gider
export const MAX_STROKE = 3000; // tek çizgideki sayı (x ve y ayrı); daha uzunu parçalanır
export const units = v => Math.round(v * UNIT), px = v => v / UNIT;
const int = (v, max) => Number.isInteger(v) && v >= 0 && v <= max;
const time = v => int(v, 2 ** 40);
export const authorOf = id => parseInt(id);

/** Kayıt: {id: "kişi-ek", t: sıra saati, k: pen|erase|text, c: renk, w: kalınlık, p: [x, y, ...], s?: yazı} */
export const valid = i => !!i && /^\d+-[a-z0-9]{1,16}$/.test(i.id) && time(i.t) && ["pen", "erase", "text"].includes(i.k) && /^#[0-9a-f]{6}$/.test(i.c) && int(i.w, 200) && i.w > 0
  && Array.isArray(i.p) && i.p.length >= 2 && i.p.length % 2 === 0 && i.p.length <= MAX_STROKE + 2 && i.p.every((v, n) => int(v, (n % 2 ? H : W) * UNIT)) && (i.k !== "text" || typeof i.s === "string" && i.s.length > 0 && i.s.length <= 200);

export class Board {
  constructor() { this.items = new Map(); this.gone = new Map(); this.cleared = 0; this.clock = 0; this.coords = 0; }
  tick() { return ++this.clock; }
  get full() { return this.items.size >= MAX_ITEMS || this.coords >= MAX_COORDS; }
  /** Çizim sırası her cihazda aynıdır: silgi hep aynı çizgileri siler. */
  sorted() { return this.order ||= [...this.items.values()].sort((a, b) => a.t - b.t || (a.id < b.id ? -1 : 1)); }
  /** Kaydı ekler → "end" (en üste geldi), "mid" (araya girdi) ya da null (bilinen, silinmiş, geçersiz). */
  add(i) {
    if (!valid(i)) return null;
    this.clock = Math.max(this.clock, i.t);
    if (i.t <= this.cleared || this.gone.has(i.id) || this.items.has(i.id) || this.full) return null;
    const list = this.sorted(), last = list.at(-1), end = !last || last.t < i.t || last.t === i.t && last.id < i.id;
    this.items.set(i.id, i); this.coords += i.p.length;
    if (end) list.push(i); else this.order = null;
    return end ? "end" : "mid";
  }
  remove(id, t) {
    if (!/^\d+-[a-z0-9]{1,16}$/.test(id) || !time(t) || t <= this.cleared || this.gone.has(id) || this.gone.size > MAX_ITEMS * 4) return false;
    this.gone.set(id, t); this.clock = Math.max(this.clock, t);
    this.coords -= this.items.get(id)?.p.length || 0; this.order = null;
    this.items.delete(id);
    return true;
  }
  /** t anına kadarki her şey silinir; o sırada yolda olan daha eski çizgiler de geri gelmez. */
  clear(t) {
    if (!time(t) || t <= this.cleared) return false;
    this.cleared = t; this.clock = Math.max(this.clock, t); this.order = null;
    for (const [id, i] of this.items) if (i.t <= t) { this.items.delete(id); this.coords -= i.p.length; }
    for (const [id, at] of this.gone) if (at <= t) this.gone.delete(id);
    return true;
  }
  /** Bir kişinin geri alabileceği son kayıt. */
  lastOf(author) { return this.sorted().findLast(i => authorOf(i.id) === author); }
  /** İki tahta aynıysa eşittir; tam durum yalnızca farklıysa istenir. */
  digest() {
    let sum = 0;
    for (const id of [...this.items.keys(), ...this.gone.keys()]) { let x = 7; for (let n = 0; n < id.length; n++) x = Math.imul(x, 31) + id.charCodeAt(n) | 0; sum = sum + x | 0; }
    return `${this.cleared}:${this.items.size}:${this.gone.size}:${sum}`;
  }
}
