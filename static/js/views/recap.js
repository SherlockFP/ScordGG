// SCORD yılın: kişinin kendi verisinden çıkan aylık ve yıllık özet kartları. Görüntü tarayıcıda çizilir; paylaşmadıkça hiçbir yere gitmez.
import * as api from "../api.js";
import { S, channel } from "../store.js";
import { avatar, busy, button, fill, h, icon, iconButton, modal, select, spinner, toast, toggle } from "../ui.js";
import { animate } from "../motion.js";
import { emojiNode, plain } from "../format.js";
import { badgeArt, badgeName } from "../badges.js";
import { confetti } from "../art.js";
import { goChannel } from "../router.js";
import { chatItems, choose } from "./message.js";
import { loadError } from "./server-modals.js";
import { countTo } from "./quests.js";

const num = n => n.toLocaleString("tr"), day = ms => new Date(ms).toLocaleDateString("tr-TR", { day: "numeric", month: "long", timeZone: "Europe/Istanbul" });
const label = p => p.length === 4 ? `${p} yılın` : new Date(`${p}-15T12:00`).toLocaleDateString("tr-TR", { month: "long", year: "numeric" });
const title = d => d.period.length === 4 ? `SCORD ${d.period}` : label(d.period);
/** En yoğun iki saatlik dilime göre → [lakap, açıklama]. */
function rhythm(hours) {
  const peak = hours.indexOf(Math.max(...hours)), night = [0, 1, 2, 3, 4].reduce((n, h) => n + hours[h], 0) / hours.reduce((a, b) => a + b, 0);
  const [who, text] = night > .25 || peak < 5 ? ["Gece kuşu", "Herkes uyurken sen buradaydın."] : peak < 11 ? ["Sabahçı", "Güne SCORD ile başlıyorsun."] : peak < 17 ? ["Gündüz insanı", "Gün ortasında hep bir lafın var."] : peak < 21 ? ["Akşamcı", "Akşam olunca sohbet sende başlar."] : ["Gece vardiyası", "En güzel laflar geç saatte çıkar."];
  return { peak, who, text };
}
const big = n => h("b.rc-big", { "data-count": n }, num(n));
const line = (ic, n, text) => h("li", null, icon(ic, 20), h("b", { "data-count": n }, num(n)), h("span", null, text));

/** Verisi olmayan konu kart açmaz; en az iki, en çok sekiz kart çıkar. */
function cardsOf(d) {
  const r = d.messages && rhythm(d.hours), max = Math.max(...d.hours, 1), won = d.games.won, play = d.games.played + d.words.played, out = [];
  out.push(["a", [h("p.rc-kicker", null, title(d)), h("h2", null, `Selam ${S.me.name}`), d.messages ? [big(d.messages), h("p", null, `mesaj yazdın, ${num(d.active_days)} ayrı günde buradaydın.`)] : h("p", null, "Bu dönemde az konuşmuşsun ama boş geçmemiş.")]]);
  if (d.messages > 4) out.push(["b", [h("p.rc-kicker", null, "Ritmin"), h("h2", null, r.who), h("p", null, r.text), h("div.rc-hours", { role: "img", "aria-label": `En yoğun saatin ${r.peak}.00` }, d.hours.map((n, i) => h("i", { class: i === r.peak ? "peak" : "", style: { "--v": Math.max(.03, n / max), "--i": i } }))), h("div.rc-axis", { "aria-hidden": "true" }, ["00", "06", "12", "18", "24"].map(t => h("span", null, t))),
    d.top_day && h("p", null, "En hareketli günün ", h("b", null, day(d.top_day.at)), `: ${num(d.top_day.count)} mesaj.`)]]);
  if (d.people.length) out.push(["c", [h("p.rc-kicker", null, "En çok yazıştıkların"), h("ol.rc-people", { class: `n${d.people.length}` }, d.people.map(p => h("li", null, avatar(p.user, 84), h("b.ellipsis", null, p.user.name), h("small", null, `${num(p.count)} mesaj`)))), h("p", null, d.people.length > 1 ? `Ama en çok ${d.people[0].user.name}.` : "Aranızdan su sızmıyor.")]]);
  if (d.places.length) out.push(["d", [h("p.rc-kicker", null, "Takıldığın yer"), h("h2", null, `#${d.places[0].name}`), h("p", null, `${d.places[0].server} sunucusunda ${num(d.places[0].count)} mesaj.`), d.places.length > 1 && h("ul.rc-list", null, d.places.slice(1).map(p => h("li", null, icon("hash", 18), h("b.ellipsis", null, p.name), h("span", null, `${p.server}, ${num(p.count)}`))))]]);
  if (d.reactions_got || d.emojis.length) out.push(["e", [h("p.rc-kicker", null, "Duygular"), d.emojis.length > 0 && h("div.rc-emojis", { role: "img", "aria-label": "En çok verdiğin tepkiler" }, d.emojis.map((e, i) => h("span", { style: { "--i": i } }, emojiNode(e.emoji)))), d.reactions_got > 0 && [big(d.reactions_got), h("p", null, "tepki topladın.")],
    d.loved && h("button.rc-quote", { type: "button", onclick: () => { current?.close(); goChannel(d.loved.channel_id, d.loved.id); } }, h("span", null, plain(d.loved.text)), h("small", null, `En çok sevilen mesajın, ${d.loved.count} kişi`))]]);
  if (play || d.voice_minutes) out.push(["f", [h("p.rc-kicker", null, "Oyun ve ses"), h("ul.rc-list.big", null, d.games.played > 0 && line("gamepad-2", d.games.played, `oyun oynadın${won ? `, ${num(won)} kez kazandın` : ""}`), d.words.played > 0 && line("spell-check", d.words.played, `günün kelimesi, ${num(d.words.won)} doğru`),
    d.voice_minutes > 0 && (d.voice_minutes < 120 ? line("headphones", d.voice_minutes, "dakika birlikte konuştun") : line("headphones", Math.round(d.voice_minutes / 60), "saat birlikte konuştun")))]]);
  if (d.badges.length || d.quests || d.friends) out.push(["g", [h("p.rc-kicker", null, "Cebine koydukların"), d.badges.length > 0 && h("div.rc-badges", null, d.badges.slice(0, 6).map((b, i) => h("span", { style: { "--i": i } }, badgeArt(b, 72), h("small", null, badgeName(b))))), h("ul.rc-list.big", null, d.friends > 0 && line("heart-handshake", d.friends, "yeni arkadaş"), d.quests > 0 && line("list-checks", d.quests, "görev tamamladın"))]]);
  return out;
}

// ── Paylaşılacak görsel ── 1080×1350. Kişi, sunucu ve kanal adları yalnızca istenirse yazılır.
const INK = "#fff", SOFT = "#ffffffc4";
async function draw(d, names) {
  await document.fonts.load("800 80px Bricolage", "Ağşİ"); await document.fonts.load("600 32px Onest", "Ağşİ");
  const c = document.createElement("canvas"), g = c.getContext("2d"), W = c.width = 1080, H = c.height = 1350, r = d.messages && rhythm(d.hours);
  const bg = g.createLinearGradient(0, 0, W, H); [["0", "#4338ca"], [".55", "#8b3fd6"], ["1", "#e0468f"]].forEach(([k, v]) => bg.addColorStop(+k, v)); g.fillStyle = bg; g.fillRect(0, 0, W, H);
  g.fillStyle = "#ffffff12"; for (const [x, y, s] of [[980, 120, 260], [60, 1180, 330], [900, 1250, 150]]) { g.beginPath(); g.arc(x, y, s, 0, 7); g.fill(); }
  /** Sığmayan yazı küçülür, yine sığmazsa kısalır. */
  const text = (s, x, y, size, { w = W - 160, color = INK, weight = 800, font = "Bricolage", align = "left" } = {}) => { g.fillStyle = color; g.textAlign = align; do g.font = `${weight} ${size}px ${font}, sans-serif`; while (g.measureText(s).width > w && (size -= 2) > 26); let t = [...s]; while (g.measureText(t.join("")).width > w && t.length > 2) t = [...t.slice(0, -2), "…"]; g.fillText(t.join(""), x, y); };
  const box = (x, y, w, hh) => { g.fillStyle = "#14103a47"; g.beginPath(); g.roundRect(x, y, w, hh, 36); g.fill(); };
  const logo = new Image(); logo.src = "/static/logo.svg"; await logo.decode().catch(() => {}); if (logo.naturalWidth) g.drawImage(logo, 80, 76, 84, 84);
  text(title(d), 188, 138, 52); text(names ? S.me.name : "Benim özetim", 80, 250, 40, { color: SOFT, weight: 600, font: "Onest" });
  box(80, 290, 920, 300); text(num(d.messages), 130, 450, 150, { w: 820 }); text(`mesaj, ${num(d.active_days)} aktif gün`, 130, 530, 40, { color: SOFT, weight: 600, font: "Onest" });
  const stats = [r && [r.who, `en yoğun saat ${String(r.peak).padStart(2, "0")}.00`], d.reactions_got > 0 && [num(d.reactions_got), "tepki topladım"], d.games.played > 0 && [num(d.games.played), d.games.won ? `oyun, ${num(d.games.won)} galibiyet` : "oyun oynadım"], d.voice_minutes > 0 && [d.voice_minutes < 120 ? `${d.voice_minutes} dk` : `${num(Math.round(d.voice_minutes / 60))} saat`, "sesli sohbet"],
    d.words.won > 0 && [num(d.words.won), "günün kelimesi bulundu"], d.badges.length > 0 && [num(d.badges.length), "yeni rozet"], d.friends > 0 && [num(d.friends), "yeni arkadaş"], d.quests > 0 && [num(d.quests), "görev tamam"]].filter(Boolean).slice(0, names && (d.people.length || d.places.length) ? 4 : 6);
  stats.forEach(([a, b], i) => { const x = 80 + i % 2 * 470, y = 620 + Math.floor(i / 2) * 200; box(x, y, 450, 180); text(a, x + 36, y + 92, 66, { w: 380 }); text(b, x + 36, y + 142, 30, { w: 380, color: SOFT, weight: 600, font: "Onest" }); });
  if (names) { const y = 620 + Math.ceil(stats.length / 2) * 200; [d.people[0] && ["En çok yazıştığım", d.people[0].user.name], d.places[0] && ["Takıldığım yer", `#${d.places[0].name}, ${d.places[0].server}`]].filter(Boolean).forEach(([a, b], i) => { box(80, y + i * 130, 920, 114); text(a, 116, y + i * 130 + 70, 30, { w: 300, color: SOFT, weight: 600, font: "Onest" }); text(b, 964, y + i * 130 + 72, 42, { w: 530, align: "right" }); }); }
  text("SCORD", W / 2, 1306, 30, { color: SOFT, align: "center" });
  return new File([await new Promise(done => c.toBlob(done, "image/png"))], `scord-${d.period}.png`, { type: "image/png" });
}

let current = null;
function shareCard(d) {
  let names = false, file = null, url = null, turn = 0;
  const img = h("img", { alt: "Paylaşılacak görsel", width: 1080, height: 1350 }), frame = h("div.rc-shot", null, img);
  const paint = async () => { const mine = ++turn, f = await draw(d, names); if (mine !== turn) return; file = f; URL.revokeObjectURL(url); img.src = url = URL.createObjectURL(f); };
  const send = async () => {
    const ids = await choose({ title: "Özetini gönder", subtitle: "Yalnızca seçtiğin sohbetlere gider.", items: chatItems(), label: "Gönder", max: 5, none: "Bu adla bir sohbet yok." }); if (!ids?.length) return;
    for (const id of ids) await api.post(`/channels/${id}/messages`, { content: "", attachments: [{ url: (await api.upload(file)).url, w: 1080, h: 1350 }] });
    toast(ids.length > 1 ? `${ids.length} sohbete gönderildi.` : "Gönderildi.", { kind: "ok", action: channel(ids[0]) && { label: "Sohbete git", run: () => { current?.close(); goChannel(ids[0]); } } });
  };
  const save = () => { h("a", { href: url, download: file.name }).click(); };
  const el = [h("p.rc-kicker", null, "Hepsi bu"), frame, toggle("Kişi, sunucu ve kanal adları görünsün", names, v => { names = v; paint(); }),
    h("div.rc-acts", null, button("İndir", busy(async () => save()), { icon: "download", kind: "primary" }), navigator.canShare?.({ files: [new File([], "a.png", { type: "image/png" })] }) && button("Paylaş", busy(() => navigator.share({ files: [file] }).catch(e => { if (e.name !== "AbortError") throw e; })), { icon: "share-2" }), button("Sohbete gönder", busy(send), { icon: "send" })), h("p.rc-private", null, icon("lock", 14), "Bu özeti yalnızca sen görüyorsun.")];
  paint().catch(() => fill(frame, h("p", null, "Görsel bu tarayıcıda hazırlanamadı.")));
  return { el, drop: () => { turn = -1; URL.revokeObjectURL(url); } };
}

export function openRecap(d) {
  const share = shareCard(d), cards = [...cardsOf(d), ["h", share.el]]; let at = -1;
  const bars = h("div.rc-bars", { role: "tablist", "aria-label": "Kartlar" }, cards.map((_, i) => h("button", { type: "button", role: "tab", "aria-label": `${i + 1}. kart`, onclick: () => show(i) }, h("i")))), stage = h("div.rc-stage", { "aria-live": "polite" });
  const prev = iconButton("chevron-left", "Önceki", () => show(at - 1)), next = button("Devam", () => show(at + 1), { kind: "primary", icon: "arrow-right" });
  const body = h("div.rc", { tabIndex: -1, onkeydown: e => { if (e.target.closest("input")) return; if (e.key === "ArrowRight") show(at + 1); if (e.key === "ArrowLeft") show(at - 1); } }, h("header", null, bars, iconButton("x", "Kapat", () => m.close())), stage, h("footer", null, prev, next));
  const m = current = modal({ title: "SCORD yılın", bare: true, size: "rc-modal", body, onclose: () => { share.drop(); current = null; } });
  let sx = null; stage.onpointerdown = e => { sx = e.target.closest("button, input, label") ? null : e.clientX; }; stage.onpointerup = e => { const dx = sx === null ? 0 : e.clientX - sx; if (Math.abs(dx) > 48) show(at + (dx < 0 ? 1 : -1)); sx = null; };
  function show(i) {
    if (!cards[i] || i === at) return;
    const dir = i > at ? 1 : -1, [tone, content] = cards[i], card = h("section.rc-card", { class: `t-${tone}` }, content); at = i;
    [...bars.children].forEach((b, n) => { b.classList.toggle("done", n <= i); b.setAttribute("aria-selected", String(n === i)); });
    fill(stage, card); prev.disabled = !i; next.hidden = i === cards.length - 1;
    animate(card, [{ transform: `translateX(${dir * 40}px) scale(.98)`, opacity: 0 }, {}], { duration: 280 });
    [...card.children].forEach((c, n) => animate(c, [{ transform: "translateY(16px)", opacity: 0 }, {}], { duration: 300, delay: 60 + n * 70, fill: "backwards" }));
    for (const b of card.querySelectorAll("[data-count]")) countTo(b, +b.dataset.count, 0, 900);
    if (tone === "h") confetti(stage);
  }
  show(0); body.focus({ preventScroll: true });
}

export function recapTab(box) {
  let d = null, turn = 0;
  const load = async period => {
    const mine = ++turn; fill(box, spinner());
    try { const r = await api.get("/me/recap", { period }); if (mine !== turn) return; d = r; paint(); } catch (e) { if (mine === turn) fill(box, loadError(e, () => load(period))); }
  };
  const paint = () => {
    const any = d.messages || d.reactions_got || d.games.played || d.words.played || d.voice_minutes || d.friends || d.quests || d.emojis.length || d.badges.length, now = d.until >= Date.now() - 60_000;
    fill(box, h("section.rc-door", null, h("i.rc-orb", { "aria-hidden": "true" }), h("i.rc-orb", { "aria-hidden": "true" }), h("h2", null, title(d)), h("p", null, any ? now ? "Şu ana kadarki özetin hazır. Dönem sürdükçe değişir." : "Özetin hazır. Birkaç kart, bir dakika." : "Bu dönemde anlatacak bir şey bulamadık. Başka bir dönem seçebilirsin."),
      any && button("Başlat", () => openRecap(d), { kind: "primary", icon: "play" }), h("label.rc-when", null, h("span", null, "Dönem"), select(d.periods.map(p => [p, label(p)]), d.period, v => load(v)))),
      h("p.rc-private", null, icon("lock", 14), "Yalnızca kendi verinden, sen açınca hesaplanır. Kimse göremez; paylaşmak istersen son kartta görsel olarak alırsın. Sesli sohbet süresi bu özellik geldiğinden beri sayılır."));
  };
  load();
  return () => { turn = -1; };
}
