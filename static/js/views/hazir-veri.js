// Hazır çizimlerin listesi ve perde hesabı; arayüzsüzdür, node tests/hazir.mjs dener. Galeri ve katman: hazir.js
// [dosya, ad, telefonda ortalanacak yer (%), hareketi, gece ve gün çiziminde yazının altına gelebilecek en koyu ve en açık renk]
// Son iki alanı node tests/hazir_olc.cjs ölçer; çizim değişince yeniden çalıştırılır.
export const ZEMIN = [
  ["gece-bogazi", "Gece Boğazı", 97, null, "#07030d #f73f22", "#68686a #fed793", "webp"],
  ["yagmur", "Camda yağmur", 64, "yagmur", "#15122f #b25c62", "#b4bfd9 #f6f4f3"],
  ["sis-dag", "Sisli dağlar", 70, "sis", "#0c1737 #957685", "#788c94 #fbf9f4"],
  ["neon-sokak", "Neon sokak", 62, null, "#120f27 #b26f27", "#9d99b6 #fcf7f7"],
  ["derin-deniz", "Derin deniz", 66, "deniz", "#04183c #3c84a9", "#73aaba #fbfdfc"],
  ["kamp", "Göl kıyısında kamp", 68, "kamp", "#0a1725 #8a7bb2", "#a47d7f #fcfbf1"],
  ["kutuphane", "Kütüphane", 76, null, "#140d0f #ad754e", "#a3918e #f7f9f3"],
  ["atari", "Oyun salonu", 62, null, "#100c1c #f938a1", "#827d9d #fdf6f9"],
  ["cati-kati", "Çatı katı", 62, null, "#191330 #997a7f", "#9d8d97 #fdfdfd"],
  ["bulut-ustu", "Bulutların üstü", 62, null, "#181f67 #967c8e", "#c0a4ff #fdfdfd"],
  ["bahar", "Bahar dalları", 74, "bahar", "#391d51 #9b78a5", "#b9988f #fdfdfd"],
  ["kuzey", "Kuzey ışıkları", 72, "kuzey", "#0b1235 #7c7eae", "#88a7b9 #f7f9fa"],
  ["col-gecesi", "Çöl gecesi", 70, null, "#12154e #9e7982", "#ce9d8d #fbfaf4"],
  ["tren", "Tren camı", 70, null, "#131e38 #977b8d", "#c2a288 #fcfbf5"],
  ["akiskan", "Akışkan", 50, null, "#18113d #aa6eaa", "#d1bae4 #f7f6ff"],
  ["kagit", "Kâğıt kesiği", 62, null, "#19194a #9d798c", "#9e95c2 #fdfdfd"],
  ["yildiz-haritasi", "Yıldız haritası", 63, null, "#11193d #a97046", "#f8d193 #fbf5e7"],
].map(([id, name, at, move, gece, gun, ext = "svg"]) => ({ id, name, at, move, gece: gece.split(" "), gun: gun.split(" "), ext })); // tablo tek dosyadır: gündüzü css/hazir.css aydınlatması verir
const list = text => text.split("|").map(x => { const [id, name] = x.split(":"); return { id, name }; });
/** Tür → seçenekler. Dosya adları sunucuda klasörden okunur (core.READY); tests/hazir.mjs ikisinin aynı olduğunu denetler. */
export const READY = {
  zemin: ZEMIN,
  avatar: list("maskot:Maskot|kedi:Kedi|tilki:Tilki|tavsan:Tavşan|ayi:Ayı|panda:Panda|koala:Koala|kopek:Köpek|rakun:Rakun|geyik:Geyik|kirpi:Kirpi|aslan:Aslan|kaplan:Kaplan|fil:Fil|baykus:Baykuş|penguen:Penguen|ordek:Ördek|kurbaga:Kurbağa|ahtapot:Ahtapot|kopek-baligi:Köpek balığı|tek-boynuz:Tek boynuz|ejderha:Ejderha|astronot:Astronot|robot:Robot|uzayli:Uzaylı|hayalet:Hayalet|ninja:Ninja|korsan:Korsan|buyucu:Büyücü|sovalye:Şövalye|dalgic:Dalgıç|dj:DJ|vampir:Vampir|havali:Havalı|cay:Çay|kaset:Kaset|mantar:Mantar|kaktus:Kaktüs|bulut:Bulut|ay:Ay"),
  sunucu: list("kale:Kale|roket:Roket|oyun-kolu:Oyun kolu|kilic:Kılıç ve kalkan|zar:Zar|satranc:Satranç|top:Futbol topu|araba:Araba|gitar:Gitar|kulaklik:Kulaklık|film:Film|palet:Palet|kitap:Kitaplar|kod:Kod|kahve:Kahve|pizza:Pizza|gezegen:Gezegen|dag:Dağ|agac:Ağaç|yanardag:Yanardağ|gemi:Gemi|ates:Ateş|tac:Taç|hazine:Hazine"),
  kanal: list("duyuru:Duyuru|saka:Şaka|oyun:Oyun|muzik:Müzik|film:Film|kitap:Kitap|cizim:Çizim|kamera:Fotoğraf|kod:Kod|robot:Bot|soru:Soru|fikir:Fikir|hedef:Hedef|takvim:Takvim|kahve:Kahve|yemek:Yemek|spor:Spor|kupa:Kupa|pati:Hayvanlar|harita:Gezi|pazar:Alışveriş|roket:Roket|gece:Gece|kalp:Kalp"),
  kapak: list("mor-tepeler:Mor tepeler|gece-sehri:Gece şehri|uzay:Uzay|retro:Retro|deniz-alti:Deniz altı|orman:Orman|kis:Kış|bulutlar:Bulutlar|cicekler:Çiçek tarlası|col:Çölde akşam|kaleler:Kaleler|cay-saati:Çay saati"),
};
export const urlOf = (kind, id) => `/static/hazir/${kind}/${id}.${kind === "zemin" && ZEMIN.find(z => z.id === id)?.ext || "svg"}`;

export const luma = c => { const [r, g, b] = c.map(v => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return .2126 * r + .7152 * g + .0722 * b; };
export const ratio = (a, b) => { const [x, y] = [luma(a), luma(b)].sort((p, q) => q - p); return (x + .05) / (y + .05); };
/** Yazıların okunması için gereken en az perde (%): metin 7, ötekiler 4,5 (düz zeminde zaten daha azsa o kadar). Soluk yazı zemin üstünde koyulaştırılır, bkz. css/hazir.css --text-3. */
export function veilOf(worst, back, [text, soft, faint]) {
  const need = [[text, Math.min(7, ratio(text, back))], [soft, Math.min(4.5, ratio(soft, back))], [faint, Math.min(4.5, ratio(faint, back))]];
  for (let p = 24; p < 96; p++) if (worst.every(w => { const under = back.map((v, i) => v * p / 100 + w[i] * (1 - p / 100)); return need.every(([c, r]) => ratio(c, under) >= r); })) return Math.min(96, p + 6); // pay: hareketli katman, başka ekran oranındaki kırpma
  return 96;
}
