// Masanın geometrisi: sandalyenin açısı, perspektif, kimin sesi nereden gelir. Saf hesap, node tests/seats.mjs.
// Açılar tur cinsindendir (0-1). Herkes masanın ortasına bakar ve masayı kendi sandalyesinden görür: görüntüde solda duran soldan duyulur.

/** k. sandalyenin yeri: bitleri ters çevirir (0, 1/2, 1/4, 3/4, 1/8...). Sırayla gelenler karşılıklı oturur, masa büyüyünce kimse yerinden oynamaz. */
export function turnOf(k) { let t = 0; for (let f = .5; k > 0; k = Math.floor(k / 2), f /= 2) if (k % 2) t += f; return t; }
/** Gösterilecek sandalye sayısı: oturanları alır, boş yer bırakır. */
export function chairCount(seats) { let n = 8; while (n < 64 && n <= Math.max(seats.length, ...seats)) n *= 2; while (n <= Math.max(0, ...seats)) n *= 2; return n; }
/** -1/2 ile 1/2 tur arasına indirir: eksi sol, artı sağ. */
export const wrap = t => t - Math.round(t);
/** Benim sandalyemden bakınca ötekinin masa çevresindeki yeri (0 ben, 1/2 tam karşım). */
export const from = (mine, seat) => wrap(turnOf(seat) - turnOf(mine));

const POWER = { hafif: { angle: .55, fade: .08 }, tam: { angle: 1, fade: .18 } };
/** Sesin geldiği yön ve düzeyi: {x sağ, z arka, gain} ya da 3B ses kapalıyken null. gain en uzakta bile 0,82'nin altına inmez. */
export function hear(mine, seat, power) {
  const p = POWER[power]; if (!p) return null;
  const a = from(mine, seat) * 2 * Math.PI, x = Math.sin(a), ahead = 1 - Math.cos(a), bearing = Math.atan2(x, ahead) * p.angle;
  return { x: Math.sin(bearing), z: -Math.cos(bearing), gain: 1 - p.fade * Math.hypot(x, ahead) / 2 };
}

const FAR = 3.4, DEEP = .8; // göz uzaklığı ve derinlik: öndeki 1,31 kat, arkadaki 0,81 kat görünür
/** Masa çevresindeki nokta → ekran oranları; r masanın ortasına uzaklık (1 sandalye). */
export function project(t, r = 1) { const a = t * 2 * Math.PI, z = Math.cos(a) * r, s = FAR / (FAR - z * DEEP); return { x: Math.sin(a) * r * s, y: z * s, s }; }
/** r yarıçaplı çemberin ekrandaki elipsi (perspektifte çember yine elipstir, ortası biraz kayar). */
export function oval(r) { const back = project(.5, r).y, front = project(0, r).y; return { rx: r * FAR / Math.sqrt(FAR ** 2 - (r * DEEP) ** 2), cy: (front + back) / 2, ry: (front - back) / 2 }; }

const TALL = 1.24, BACK = project(.5).s, FRONT = project(0).s;
/** Sahneye sığan masa. people: [{at, big}] kişilerin yerleri (big: kamerası açık); head: masa başındaki ekranların payı (0-1).
 *  → {cx, cy, rx, ry, size, head: yükseklik, box(at, big) → [x, y, w, h]} */
export function fit(W, H, people, head = 0) {
  const top = H * head, room = H - top;
  let size = Math.max(34, Math.min(96, room * .25, W * .17));
  const shape = () => {
    const ry = Math.max(20, (room - size * TALL * (BACK + FRONT * .62)) / (BACK + FRONT)), edge = project(.25).s * size * .62;
    const rx = Math.max(40, Math.min((W / 2 - edge) / oval(1).rx, ry * 3.3, H * (.62 + people.length * .03)));
    const flat = Math.min(ry, rx * .6, H * (.24 + people.length * .01)), spare = (ry - flat) * (BACK + FRONT); // yer bolsa masa sahneyi doldurmaz, biraz aşağıda durur: arkadaki manzara görünür
    return { cx: W / 2, cy: top + spare * .85 + size * TALL * BACK + flat * BACK, rx, ry: flat, size, head: top };
  };
  let L = shape();
  for (let i = 0; i < 6; i++) { // kalabalıkta yüzler küçülür: yan yana iki kişi üst üste binmesin
    const at = people.map(p => ({ ...p, ...place(L, p.at) })); let need = 1;
    at.forEach((a, i) => at.slice(i + 1).forEach(b => { const gap = Math.max(Math.abs(a.x - b.x) / 1.02, Math.abs(a.y - b.y) / .9), want = size * ((a.big ? 1.5 : 1) * a.s + (b.big ? 1.5 : 1) * b.s) / 2; need = Math.min(need, gap / want); }));
    if (need >= 1 || size <= 34) break;
    size = Math.max(34, size * Math.max(.7, need)); L = shape();
  }
  return { ...L, box: (at, big) => box(L, at, big) };
}
const place = (L, at) => { const p = project(at); return { x: L.cx + p.x * L.rx, y: L.cy + p.y * L.ry, s: p.s }; };
/** Kişinin kutusu: arkadakiler masanın kenarında yükselir, öndeki sandalyesine ortalanır. */
function box(L, at, big) {
  const { x, y, s } = place(L, at), w = L.size * s * (big ? 1.5 : 1), h = L.size * s * TALL * (big ? 1.12 : 1), back = (1 - Math.cos(at * 2 * Math.PI)) / 2;
  return [x - w / 2, y - h * (.62 + .38 * back), w, h];
}
