// Günün Kelimesi: tahta, Türkçe klavye, istatistik, arkadaş sonuçları ve paylaşım.
import * as api from "../api.js";
import { on } from "../store.js";
import { add, avatar, busy, button, copy, fill, h, icon, spinner, toast } from "../ui.js";
import { confetti } from "../art.js";
import { goChannel, registerView } from "../router.js";
import { topbar } from "../shell.js";
import { play } from "../sfx.js";
import { chatItems, choose } from "./message.js";
import { sendMessage } from "./composer.js";
import { loadError } from "./server-modals.js";

const SIZE = 5, ROWS = ["ertyuıopğü", "asdfghjklşi", "zcvbnmöç"], CLASS = ["none", "near", "hit"], MARK = ["yok", "başka yerde", "doğru yerde"], BOX = ["⬛", "🟨", "🟩"];
const upper = c => c.toLocaleUpperCase("tr"), lower = c => c.toLocaleLowerCase("tr");
const speed = () => +getComputedStyle(document.documentElement).getPropertyValue("--speed");
const wait = ms => new Promise(r => setTimeout(r, ms));
const two = n => String(n).padStart(2, "0");

registerView("word", el => {
  let d = null, typed = "", locked = false, gone = false, offset = 0;
  const board = h("div.word-board", { role: "group", "aria-label": "Tahminlerin" }), keys = new Map(), status = h("p.sr-only", { role: "status" }), side = h("div.word-side"), page = h("div.word-page", null, spinner());
  const cap = (k, label, content, cls = "") => { const b = h("button.word-key", { type: "button", class: cls, "aria-label": label, onclick: e => { press(k); if (e.detail) b.blur(); } }, content); keys.set(k, b); return b; };
  const keyboard = h("div.word-keys", { "aria-label": "Klavye", role: "group" }, ROWS.map((row, i) => h("div", null, i === 2 && cap("enter", "Tahmini gönder", icon("check", 20), "wide"), [...row].map(c => cap(c, upper(c), upper(c))), i === 2 && cap("back", "Harfi sil", icon("delete", 20), "wide"))));
  const clock = h("b.word-clock");
  add(el, topbar("spell-check", "Günün kelimesi"), h("div.page", null, page), status);

  const tile = (c, mark, i, cls = "") => h("i.word-tile", { class: [mark === undefined ? c && "typed" : CLASS[mark], cls].filter(Boolean).join(" "), style: { "--i": i }, "aria-label": c ? `${upper(c)}${mark === undefined ? "" : `, ${MARK[mark]}`}` : null, role: c ? "img" : null }, upper(c || ""));
  function drawBoard(flip = -1) {
    fill(board, Array.from({ length: d.tries }, (_, r) => {
      const g = d.guesses[r], live = r === d.guesses.length && d.state === "playing";
      return h("div.word-row", { class: r === flip ? "flip" : "" }, Array.from({ length: SIZE }, (_, i) => g ? tile(g.word[i], +g.marks[i], i) : tile(live ? typed[i] : "", undefined, i, live && i === typed.length - 1 ? "pop" : "")));
    }));
  }
  function drawKeys() {
    const best = {};
    for (const g of d.guesses) [...g.word].forEach((c, i) => { best[c] = Math.max(best[c] ?? 0, +g.marks[i]); });
    for (const [c, b] of keys) if (c.length === 1) { b.classList.remove(...CLASS); if (c in best) { b.classList.add(CLASS[best[c]]); b.setAttribute("aria-label", `${upper(c)}, ${MARK[best[c]]}`); } }
  }
  const text = () => `**Günün kelimesi #${d.number}** ${d.state === "won" ? d.guesses.length : "X"}/${d.tries}\n${d.guesses.map(g => [...g.marks].map(m => BOX[m]).join("")).join("\n")}`;
  const share = busy(async () => {
    const ids = await choose({ title: "Sonucunu paylaş", subtitle: "Harfler görünmez, yalnızca renkler gider.", items: chatItems(), label: "Paylaş", max: 5, none: "Bu adla bir sohbet yok." });
    if (!ids) return;
    for (const id of ids) await sendMessage(id, { content: text() }, true);
    toast(ids.length > 1 ? `${ids.length} sohbette paylaşıldı.` : "Sonucun paylaşıldı.", { kind: "ok", action: ids.length === 1 ? { label: "Git", run: () => goChannel(ids[0]) } : null });
  });
  function drawSide() {
    const s = d.stats, over = d.state !== "playing", most = Math.max(1, ...s.dist), mine = d.state === "won" ? d.guesses.length - 1 : -1;
    const cell = (n, label) => h("div", null, h("b", null, n), h("small", null, label));
    fill(side,
      over && h("section.word-card.word-result", null, h("h2", null, d.state === "won" ? ["Muhteşem!", "Harika!", "Çok iyi!", "Güzel!", "Bildin!", "Son anda!"][mine] : "Bu kez olmadı"), h("p", null, "Kelime ", h("b", null, upper(d.answer)), d.state === "won" ? ` ve ${d.guesses.length}. tahminde bildin.` : " idi."),
        h("div.row", null, button("Sonucunu paylaş", share, { kind: "primary", icon: "share-2" }), button("Kopyala", () => copy(text().replaceAll("**", "")), { icon: "copy" })), h("p.word-next", null, icon("timer", 16), "Yeni kelimeye ", clock)),
      h("section.word-card", null, h("h3", null, "İstatistiğin"), h("div.word-stats", null, cell(s.played, "Oyun"), cell(`%${s.played ? Math.round(s.won / s.played * 100) : 0}`, "Başarı"), cell(s.streak, "Seri"), cell(s.best, "En uzun seri")),
        s.played ? h("ol.word-dist", { "aria-label": "Kaçıncı tahminde bildin" }, s.dist.map((n, i) => h("li", { class: i === mine ? "today" : "" }, h("span", null, i + 1), h("i", { style: { "--w": n / most } }, h("b", null, n))))) : h("p.muted", null, "İlk oyununu bitirince dağılımın burada görünür.")),
      over ? h("section.word-card", null, h("h3", null, "Arkadaşların bugün"), d.friends.length ? h("ul.word-friends", null, d.friends.map(f => h("li", null, h("button.game-face", { type: "button", "data-profile": f.user.id, "aria-label": f.user.name }, avatar(f.user, 36)), h("span.grow", null, h("b.ellipsis", null, f.user.name), h("small", null, f.won ? `${f.marks.length}. tahminde bildi` : "Bilemedi")),
          h("span.word-mini", { "aria-hidden": "true" }, f.marks.map(m => h("span", null, [...m].map(x => h("i", { class: CLASS[x] })))))))) : h("p.muted", null, "Henüz bitiren arkadaşın yok. Sonuçlar geldikçe burada görünür."))
        : h("section.word-card.word-help", null, h("h3", null, "Nasıl oynanır?"), h("p", null, "Altı tahminde beş harfli kelimeyi bul. Her gün gece yarısı herkes için aynı yeni kelime gelir."),
          [["hit", "K", "Harf kelimede ve doğru yerde"], ["near", "E", "Harf kelimede ama başka yerde"], ["none", "L", "Harf kelimede yok"]].map(([c, l, t]) => h("div", null, h("i.word-tile", { class: c, "aria-hidden": "true" }, l), t)), h("small", null, "Beş Türkçe harfin her dizilişi tahmin sayılır.")));
  }
  function drawAll(flip) { drawBoard(flip); drawKeys(); drawSide(); keyboard.hidden = d.state !== "playing"; page.classList.toggle("over", d.state !== "playing"); tick(); }

  async function submit() {
    if (typed.length < SIZE) return complain("Beş harf gerekli.");
    locked = true;
    try {
      const r = await api.post("/word", { guess: typed, day: d.day });
      if (gone) return;
      const row = r.guesses.length - 1, last = r.guesses[row];
      d = r; typed = ""; drawBoard(row);
      status.textContent = [...last.word].map((c, i) => `${upper(c)} ${MARK[last.marks[i]]}`).join(", ");
      await wait((SIZE * 160 + 350) * speed()); // renkler çevrilmeden klavye ve sonuç ele vermesin
      if (gone) return;
      drawKeys();
      if (r.state !== "playing") {
        if (r.state === "won") { board.children[row].classList.add("won"); play("success"); confetti(board.children[row]); } else play("end");
        await wait(900 * speed());
        if (gone) return;
        drawAll();
        side.scrollIntoView({ block: "nearest", behavior: speed() ? "smooth" : "auto" });
      }
    } catch (e) { if (e.status === 409) { typed = ""; await load(); } complain(e.message); }
    finally { locked = false; }
  }
  function complain(message) {
    toast(message, { ms: 2200 });
    const row = board.children[d.guesses.length]; if (!row) return;
    row.classList.remove("shake"); void row.offsetWidth; row.classList.add("shake");
  }
  function press(k) {
    if (!d || locked || d.state !== "playing") return;
    if (k === "enter") return submit();
    if (k === "back") typed = typed.slice(0, -1); else if (typed.length < SIZE) typed += k; else return;
    drawBoard();
  }
  const onkey = e => {
    if (e.ctrlKey || e.metaKey || e.altKey || document.querySelector("dialog[open], .popover:popover-open") || e.target.closest?.("input, textarea")) return;
    if (e.key === "Enter") { if (e.target.closest?.("button, a")) return; e.preventDefault(); return press("enter"); }
    if (e.key === "Backspace") return press("back");
    const c = e.key.length === 1 && lower(e.key);
    if (c && keys.has(c)) { e.preventDefault(); press(c); }
  };
  document.addEventListener("keydown", onkey);

  function tick() {
    if (!d) return;
    const s = Math.max(0, Math.ceil((d.next_at - Date.now() - offset) / 1000));
    clock.textContent = `${two(Math.floor(s / 3600))}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`;
    if (!s && !locked) { d = null; typed = ""; load(); }
  }
  const timer = setInterval(tick, 1000), dateLine = h("p.word-no");
  async function load() {
    try {
      const r = await api.get("/word"); if (gone) return;
      d = r; offset = r.now - Date.now();
      if (!board.isConnected) fill(page, h("div.word-main", null, dateLine, board, keyboard), side);
      dateLine.textContent = `${new Date(`${d.day}T12:00`).toLocaleDateString("tr-TR", { day: "numeric", month: "long", weekday: "long" })}, #${d.number}`;
      drawAll();
    } catch (e) { if (!gone) fill(page, loadError(e, load)); }
  }
  load();
  const off = on("word_friend", () => { if (d && d.state !== "playing" && !locked) load(); });
  return () => { gone = true; clearInterval(timer); document.removeEventListener("keydown", onkey); off(); };
});
