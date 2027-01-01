// Emoji verisi, arama ve seçici. Veri (static/emoji.json) ilk ihtiyaçta yüklenir.
import { S } from "./store.js";
import { fill, h, icon, iconButton, popover, spinner } from "./ui.js";
import { slide, spot } from "./motion.js";

const TONES = ["", "🏻", "🏼", "🏽", "🏾", "🏿"], GROUP_ICONS = ["smile", "hand", "leaf", "coffee", "map-pin", "trophy", "lightbulb", "heart", "flag"];
const RECENT = "scord_recent_emoji", CELL = 40;
let groups = null, loading, tone = +localStorage.getItem("scord_tone") || 0;

/** Aramada büyük/küçük harf ve Türkçe karakter farkını yok sayar. */
export const fold = s => s.toLocaleLowerCase("tr").normalize("NFD").replace(/\p{M}/gu, "").replaceAll("ı", "i");

export const loadEmoji = () => loading ||= fetch(new URL("../emoji.json", import.meta.url)).then(r => { if (!r.ok) throw new Error("Emojiler yüklenemedi."); return r.json(); })
  .then(raw => (groups = raw.map(([name, list], i) => ({ name, icon: GROUP_ICONS[i], items: list.map(([value, label, words, toned]) => { const codes = words.split("|")[0].split(" "); return { value, name: label, code: codes[0], codes, toned, key: fold(`${words.replace("|", " ")} ${label}`) }; }) }))))
  .catch(e => { loading = null; throw e; });

const withTone = i => i.toned && tone ? i.value.replace(/^(\p{Extended_Pictographic})\uFE0F?/u, `$1${TONES[tone]}`) : i.value;
const customs = () => [...S.servers.values()].filter(s => s.emojis.length).map(s => ({ name: s.name, server: s,
  items: s.emojis.map(e => ({ value: `:${e.name}:${e.id}:`, name: e.name, code: e.name, url: e.url, key: fold(e.name) })) }));

function find(q, custom = true) {
  const words = fold(q).replaceAll(":", "").split(/\s+/).filter(Boolean), out = [];
  if (!words.length) return out;
  for (const i of [...(custom ? customs() : []), ...(groups || [])].flatMap(g => g.items)) {
    if (!words.every(w => i.key.includes(w))) continue;
    out.push([i.key.split(" ").includes(words[0]) || i.key.startsWith(words[0]) ? 0 : (" " + i.key).includes(" " + words[0]) ? 1 : 2, i]);
  }
  return out.sort((a, b) => a[0] - b[0]).map(x => x[1]);
}
/** Eşzamanlıdır; veri henüz inmediyse yüklemeyi başlatır ve şimdilik sunucu emojileriyle yetinir. */
export function searchEmoji(q) {
  loadEmoji().catch(() => {});
  return find(q).map(i => ({ value: withTone(i), name: i.code, label: i.name, url: i.url }));
}
/** Tam kısa kod eşleşmesi: "smile" → "😄" */
export const emojiByCode = code => { const i = (groups || []).flatMap(g => g.items).find(i => i.codes.includes(code)); return i ? withTone(i) : null; };

const recents = () => JSON.parse(localStorage.getItem(RECENT) || "[]");
export function useEmoji(value) { localStorage.setItem(RECENT, JSON.stringify([value, ...recents().filter(v => v !== value)].slice(0, 32))); }
const alive = v => { const m = /^:[a-z0-9_]+:(\d+):$/.exec(v); return !m || [...S.servers.values()].some(s => s.emojis.some(e => e.id === +m[1])); };
export const quickEmojis = () => [...new Set([...recents().filter(alive), "👍", "❤️", "😂", "🎉", "😮", "😢"])].slice(0, 6);

/** Seçici gövdesi. onpick(değer) her seçimde çağrılır. Arama kutusunda odak kalır, ok tuşları ızgarada gezer. */
export function emojiPanel({ custom = true, onpick }) {
  const list = h("div.ep-list", { role: "listbox", id: "ep-list", "aria-label": "Emojiler", tabIndex: -1 }), tabs = h("div.ep-tabs", { role: "tablist", "aria-label": "Emoji grupları" });
  const face = h("span.ep-face"), title = h("b.ellipsis"), code = h("small.ellipsis");
  const search = h("input.input", { type: "search", placeholder: "Emoji ara", "aria-label": "Emoji ara", role: "combobox", "aria-expanded": "true", "aria-controls": "ep-list", autocomplete: "off" });
  let sections = [], cursor = null, cols = 8;

  const glyph = i => i.url ? h("img", { src: i.url, alt: "", loading: "lazy", draggable: false }) : withTone(i);
  const cell = (i, s, n) => h("button.ep-cell", { type: "button", role: "option", id: `ep-${s}-${n}`, tabIndex: -1, "aria-label": i.name, "aria-selected": "false", dataset: { s, n } }, glyph(i));
  const draw = (s, on) => { if (s.drawn === on) return; s.drawn = on; fill(s.grid, on ? s.items.map((i, n) => cell(i, s.index, n)) : null); };
  const io = new IntersectionObserver(es => es.forEach(e => draw(sections[e.target.dataset.s], e.isIntersecting)), { root: list, rootMargin: "240px 0px" });

  function point(s, n, scroll = true) {
    list.querySelector("[aria-selected=true]")?.setAttribute("aria-selected", "false");
    const sec = sections[s], i = sec?.items[n];
    cursor = i ? [s, n] : null;
    if (!i) { fill(face); title.textContent = code.textContent = ""; search.removeAttribute("aria-activedescendant"); return; }
    draw(sec, true);
    const el = sec.grid.children[n];
    el.setAttribute("aria-selected", "true"); search.setAttribute("aria-activedescendant", el.id);
    if (scroll) el.scrollIntoView({ block: "nearest" });
    fill(face, glyph(i)); title.textContent = i.name; code.textContent = i.code ? `:${i.code}:` : "";
  }
  function show(next) {
    io.disconnect();
    sections = next.filter(g => g.items.length).map((g, index) => ({ ...g, index, drawn: false }));
    fill(list, sections.map(s => {
      s.grid = h("div.ep-grid", { dataset: { s: s.index }, style: { height: `${Math.ceil(s.items.length / cols) * CELL}px`, gridTemplateColumns: `repeat(${cols}, 1fr)` } });
      return s.el = h("section", { "aria-label": s.name }, s.name && h("h4", null, s.name), s.grid);
    }));
    sections.forEach(s => io.observe(s.grid));
    list.scrollTop = 0;
    if (!sections.length) fill(list, h("p.ep-none", null, "Bu aramayla eşleşen emoji yok."));
    point(0, 0, false);
  }
  function all() {
    const byValue = new Map([...(custom ? customs() : []), ...groups].flatMap(g => g.items).map(i => [i.value, i]));
    const bare = v => byValue.get(v) || byValue.get(v.replace(/[\u{1F3FB}-\u{1F3FF}]/u, "")) || { value: v, name: v };
    const recent = recents().filter(v => alive(v) && (custom || !v.startsWith(":"))).slice(0, 24).map(v => ({ ...bare(v), value: v, toned: 0 }));
    show([{ name: "Son kullanılanlar", icon: "clock", items: recent }, ...(custom ? customs() : []), ...groups]);
    fill(tabs, sections.map((s, i) => h("button", { type: "button", role: "tab", "aria-selected": "false", "aria-label": s.name, "data-tip": s.name, tabIndex: -1, onclick: () => { list.scrollTop = sections[i].el.offsetTop - list.offsetTop; search.focus(); } },
      s.server ? s.server.icon ? h("img", { src: s.server.icon, alt: "" }) : h("b", null, [...s.name][0].toLocaleUpperCase("tr")) : icon(s.icon, 18))));
    mark();
  }
  const mark = () => {
    if (!tabs.children.length) return;
    let n = sections.findLastIndex(s => s.el.offsetTop - list.offsetTop <= list.scrollTop + 8);
    const t = tabs.children[Math.max(0, n)], old = tabs.querySelector('[aria-selected="true"]'); if (t === old) return; // kaydırırken her karede dokunulmaz
    const from = spot(old, "::before"); old?.setAttribute("aria-selected", "false"); t.setAttribute("aria-selected", "true"); slide(from, t, "::before");
  };
  const refresh = () => { if (!groups) return; const q = search.value.trim(); tabs.classList.toggle("off", !!q); if (q) show([{ name: "", items: find(q, custom).slice(0, 160) }]); else all(); };
  const pick = (s, n, keep) => { const i = sections[s]?.items[n]; if (!i) return; const v = withTone(i); useEmoji(v); onpick(v, keep); };

  let raf = 0;
  list.addEventListener("scroll", () => { raf ||= requestAnimationFrame(() => { raf = 0; if (!search.value) mark(); }); }, { passive: true });
  list.addEventListener("click", e => { const c = e.target.closest(".ep-cell"); if (c) pick(+c.dataset.s, +c.dataset.n, e.shiftKey); });
  list.addEventListener("pointermove", e => { const c = e.target.closest(".ep-cell"); if (c && c.getAttribute("aria-selected") !== "true") point(+c.dataset.s, +c.dataset.n, false); });
  search.addEventListener("input", refresh);
  search.addEventListener("keydown", e => {
    if (e.key === "Enter") { e.preventDefault(); if (cursor) pick(...cursor, e.shiftKey); return; }
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -cols, ArrowDown: cols }[e.key];
    if (!step || !cursor || (Math.abs(step) === 1 && search.value && search.selectionStart < search.value.length)) return;
    e.preventDefault();
    let [s, n] = cursor;
    const col = n % cols, size = sections[s].items.length;
    if (step === cols && n + step >= size) { if (Math.floor(n / cols) < Math.floor((size - 1) / cols)) n = size - 1; else if (sections[s + 1]) n = Math.min(col, sections[++s].items.length - 1); }
    else if (n + step >= size) { if (sections[s + 1]) { s++; n = 0; } }
    else if (n + step < 0) { if (sections[s - 1]) { s--; const l = sections[s].items.length; n = step === -1 ? l - 1 : Math.min(l - 1, Math.floor((l - 1) / cols) * cols + col); } }
    else n += step;
    point(s, n);
  });

  const toneRow = h("div.ep-tones", { role: "radiogroup", "aria-label": "Ten rengi" }, TONES.map((t, i) => h("button", { type: "button", role: "radio", "aria-checked": String(i === tone), "aria-label": ["Varsayılan", "Açık", "Orta açık", "Orta", "Orta koyu", "Koyu"][i] + " ten rengi",
    onclick: e => { tone = i; localStorage.setItem("scord_tone", i); [...toneRow.children].forEach(b => b.setAttribute("aria-checked", String(b === e.currentTarget))); const y = list.scrollTop; refresh(); list.scrollTop = y; } }, "✋" + t)));
  const el = h("div.ep", null, h("div.ep-search", null, icon("search", 17), search), tabs, list, h("footer.ep-foot", null, face, h("span.grow", null, title, code), toneRow));
  function start() {
    fill(list, spinner());
    loadEmoji().then(() => { if (!el.isConnected) return; cols = Math.max(6, Math.floor((list.clientWidth - 12) / CELL)); refresh(); })
      .catch(e => fill(list, h("div.ep-none", null, e.message, h("button.btn.small", { type: "button", onclick: start }, "Tekrar dene"))));
  }
  return { el, start: () => { start(); if (matchMedia("(hover: hover)").matches) search.focus({ preventScroll: true }); }, destroy: () => io.disconnect() };
}

/** Emoji seçtirir → Unicode ya da ":ad:id:"; vazgeçilirse null. */
export function pickEmoji(anchor, { custom = true, side = "bottom" } = {}) {
  return new Promise(resolve => {
    let value = null;
    const panel = emojiPanel({ custom, onpick: v => { value = v; pop.close(); } });
    const pop = popover(anchor, panel.el, { side, class: "expr", onclose: () => { panel.destroy(); resolve(value); } });
    panel.start();
  });
}
