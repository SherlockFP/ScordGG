// Rozetler: adları, çizimleri ve profildeki sayfaları. Kimin neyi kazandığına sunucu karar verir (scord/progress.py).
import * as api from "./api.js";
import { button, fill, h, icon, spinner } from "./ui.js";

const INK = "#1b1740", CREAM = "#fff8ea";
const path = (d, fill, more = "") => `<path d="${d}" fill="${fill}" ${more}/>`;
const line = (d, color, w = 3) => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
const HEX = "M32 3.5Q34 3.5 36 4.6L54 15Q57.5 17 57.5 21V43Q57.5 47 54 49L36 59.4Q32 61.6 28 59.4L10 49Q6.5 47 6.5 43V21Q6.5 17 10 15L28 4.6Q30 3.5 32 3.5Z";
const RIM = "M32 9Q33 9 34.4 9.8L50.4 19Q52.4 20.2 52.4 22.6V41.4Q52.4 43.8 50.4 45L34.4 54.2Q32 55.5 29.6 54.2L13.6 45Q11.6 43.8 11.6 41.4V22.6Q11.6 20.2 13.6 19L29.6 9.8Q31 9 32 9Z";
/** Altıgen madalya: koyu kenar, parlak yüz ve soldan gelen ışık. */
const medal = (deep, base, light, glyph) => path(HEX, deep) + path(RIM, base) + path("M13.6 19L29.6 9.8Q31 9 32 9L32 9L11.6 41.4V22.6Q11.6 20.2 13.6 19Z", light, 'opacity=".55"') + glyph;
const FLAME = "M33 13C35 21 45 25 45 37C45 45 39 50 32 50C25 50 19 45 19 37C19 31 22 28 24 24C25 28 27 29 28 29C29 24 28 18 33 13Z";
const flame = (deep, base, light, outer, inner, n) => medal(deep, base, light, path(FLAME, outer) + path("M32 32C33 36 38 38 38 43C38 47 35 49 32 49C29 49 26 47 26 43C26 39 31 37 32 32Z", inner))
  + `<g><rect x="${n > 99 ? 15 : 18}" y="45" width="${n > 99 ? 34 : 28}" height="16" rx="8" fill="${INK}" stroke="${light}" stroke-width="2"/><text x="32" y="57" text-anchor="middle" font-family="Bricolage, sans-serif" font-weight="800" font-size="12" fill="${CREAM}">${n}</text></g>`;
const bubble = (n, size) => path("M17 20H47Q52 20 52 25V37Q52 42 47 42H34L25 50V42H17Q12 42 12 37V25Q12 20 17 20Z", CREAM) + `<text x="32" y="${31 + size * .36}" text-anchor="middle" font-family="Bricolage, sans-serif" font-weight="800" font-size="${size}" fill="${INK}">${n}</text>`;
const star = (x, y, r, c) => path(`M${x} ${y - r}Q${x + r * .2} ${y - r * .2} ${x + r} ${y}Q${x + r * .2} ${y + r * .2} ${x} ${y + r}Q${x - r * .2} ${y + r * .2} ${x - r} ${y}Q${x - r * .2} ${y - r * .2} ${x} ${y - r}Z`, c);

// kimlik → [ad, başkasının profilinde, kendin için hedef, çizim]
const BADGES = {
  sunucu: ["Kurucu", "Kendi sunucusunu kurdu", "Bir sunucu kur", () => medal("#312a8c", "#6366f1", "#a5a8ff", line("M24 15V49", CREAM, 4) + path("M26 17Q33 13 38 17T49 17V33Q43 36 38 33T26 33Z", "#ffcf5c") + line("M18 49H30", CREAM, 4))],
  gonderi: ["İlk söz", "Akışta ilk gönderisini paylaştı", "Akışta bir gönderi paylaş", () => medal("#7a1f5e", "#d9489b", "#ff9bd2", path("M20 16H38L45 23V46Q45 48 43 48H20Q18 48 18 46V18Q18 16 20 16Z", CREAM) + path("M38 16L45 23H40Q38 23 38 21Z", "#e8c9d9") + line("M24 28H39M24 34H39M24 40H33", "#a8327a"))],
  etkinlik: ["Organizatör", "Bir etkinlik düzenledi", "Bir sunucuda etkinlik oluştur", () => medal("#0c5a57", "#17a398", "#7fe8dc", path("M18 19H46Q49 19 49 22V45Q49 48 46 48H18Q15 48 15 45V22Q15 19 18 19Z", CREAM) + path("M18 19H46Q49 19 49 22V27H15V22Q15 19 18 19Z", "#ff7a59") + line("M24 15V22M40 15V22", INK) + star(32, 37.5, 9, "#f5a524"))],
  galip: ["Galip", "Bir oyunu kazandı", "Sohbette bir oyun kazan", () => medal("#8a4b00", "#f0a020", "#ffdd8a", line("M21 21H15Q15 32 24 33M43 21H49Q49 32 40 33", CREAM, 3.4) + path("M21 16H43V27Q43 38 32 38Q21 38 21 27Z", CREAM) + path("M29.5 37H34.5V44H29.5ZM23 44H41Q42 44 42 45V49H22V45Q22 44 23 44Z", CREAM) + star(32, 26, 7, "#e08600"))],
  mesaj100: ["Sohbet kuşu", "100 mesaj yazdı", "100 mesaj yaz", () => medal("#12508a", "#3b9ae8", "#a5d8ff", bubble("100", 17))],
  mesaj1000: ["Söz ustası", "1000 mesaj yazdı", "1000 mesaj yaz", () => medal("#46168a", "#8b45e6", "#d2a8ff", bubble("1000", 14.5) + star(50, 17, 8, "#ffcf5c") + star(14, 47, 5.5, "#ffcf5c"))],
  seri7: ["Kıvılcım", "Bir arkadaşıyla 7 gün üst üste yazıştı", "Bir arkadaşınla 7 gün üst üste yazış", () => flame("#7a2e08", "#c2571b", "#ffb27a", "#ffb03a", "#fff2c2", 7)],
  seri30: ["Sönmeyen ateş", "Bir arkadaşıyla 30 gün üst üste yazıştı", "Bir arkadaşınla 30 gün üst üste yazış", () => flame("#7a1030", "#cc2e55", "#ff9bb0", "#ff7a4c", "#ffe08a", 30)],
  seri100: ["Efsane seri", "Bir arkadaşıyla 100 gün üst üste yazıştı", "Bir arkadaşınla 100 gün üst üste yazış", () => flame("#251a78", "#4f46d8", "#a9a4ff", "#7fe0ff", "#ffffff", 100)],
  gece: ["Gece kuşu", "Gece ikiyle beş arasında 20 mesaj yazdı", "Gece ikiyle beş arasında 20 mesaj yaz", () => medal("#0d1138", "#27307a", "#6a78d8", path("M38 14A18.5 18.5 0 1 0 50 39A15 15 0 0 1 38 14Z", "#ffe3a0") + star(45, 24, 6, CREAM) + star(20, 17, 3.6, CREAM) + star(49, 41, 3, CREAM))],
  eski: ["Eski toprak", "Eski SCORD'dan beri burada", "Eski SCORD'dan gelenlere verilir", () => medal("#3b1a78", "#7350ee", "#b9a3ff", path("M14 31Q14 21 24 22Q32 23.5 40 22Q50 21 50 31Q50 42 41 42Q35 42 32 37Q29 42 23 42Q14 42 14 31Z", CREAM) + '<ellipse cx="23.5" cy="32" rx="4" ry="5.4" fill="#1b1740"/><ellipse cx="40.5" cy="32" rx="4" ry="5.4" fill="#1b1740"/><circle cx="25" cy="30" r="1.4" fill="#fff"/><circle cx="42" cy="30" r="1.4" fill="#fff"/>' + line("M28.5 47Q32 49.5 35.5 47", CREAM, 2.6))],
};
export const badgeName = id => BADGES[id]?.[0] || "Yeni";

const cache = new Map();
export function badgeArt(id, size = 56) {
  if (!Object.hasOwn(BADGES, id)) return icon("medal", size);
  if (!cache.has(id)) cache.set(id, document.importNode(new DOMParser().parseFromString(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">${BADGES[id][3]()}</svg>`, "image/svg+xml").documentElement, true));
  const svg = cache.get(id).cloneNode(true);
  svg.setAttribute("class", "bdg-art"); svg.setAttribute("width", size); svg.setAttribute("height", size); svg.setAttribute("aria-hidden", "true");
  return svg;
}

const date = ms => new Date(ms).toLocaleDateString("tr-TR", { day: "numeric", month: "long", year: "numeric" });
/** Profil kartındaki küçük dizi. onopen rozet sayfasını açar. */
export const badgeStrip = (list, onopen) => list.length > 0 && h("button.bdg-strip", { type: "button", "aria-label": `Rozetler: ${list.map(b => badgeName(b.id)).join(", ")}`, onclick: onopen },
  list.slice(-8).map(b => h("span", { "data-tip": `${badgeName(b.id)}: ${BADGES[b.id]?.[1] || ""}` }, badgeArt(b.id, 32))), list.length > 8 && h("small", null, `+${list.length - 8}`));

const tile = (id, text, foot, locked) => h("li.bdg", { class: locked ? "locked" : "" }, h("span.bdg-face", null, badgeArt(id, 68), locked && h("i.bdg-lock", null, icon("lock", 12))), h("b", null, badgeName(id)), h("p", null, text), foot);
/** Tam profildeki sayfa. Kendi profilinde kilitli olanlar ilerlemeleriyle görünür. */
export function badgePage(user, self) {
  const box = h("div.bdg-page", null, self ? spinner() : null);
  const won = b => tile(b.id, BADGES[b.id]?.[1] || "", h("small", null, date(b.at)));
  if (!self) return fill(box, user.badges.length ? h("ul.bdg-grid", null, user.badges.map(won)) : h("p.muted", null, `${user.name} henüz rozet kazanmadı.`));
  const load = () => api.get("/me/badges").then(list => {
    const mine = list.filter(b => b.at).sort((a, b) => a.at - b.at), rest = list.filter(b => !b.at && b.id !== "eski").sort((a, b) => b.progress / b.goal - a.progress / a.goal); // "eski" artık kazanılamaz, hedef gibi gösterilmez
    fill(box, h("div.pf-sec", null, h("h3", null, `Kazandıkların (${mine.length})`), mine.length ? h("ul.bdg-grid", null, mine.map(won)) : h("p.muted", null, "İlk rozetin için aşağıdakilerden birini dene.")),
      rest.length > 0 && h("div.pf-sec", null, h("h3", null, "Sıradakiler"), h("ul.bdg-grid", null, rest.map(b => tile(b.id, BADGES[b.id]?.[2] || "",
        h("span.bdg-bar", null, h("i", { role: "progressbar", "aria-label": badgeName(b.id), "aria-valuemin": 0, "aria-valuemax": b.goal, "aria-valuenow": b.progress, style: { "--p": b.progress / b.goal } }), h("small", null, `${b.progress.toLocaleString("tr")}/${b.goal.toLocaleString("tr")}`)), true)))));
  }).catch(e => fill(box, h("p.muted", null, e.message), button("Tekrar dene", load, { kind: "small" })));
  load();
  return box;
}
