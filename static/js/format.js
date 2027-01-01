// Mesaj metni → güvenli DOM. HTML üretilmez; her parça textContent ile yazılır.
import { S, channel, display, on, readable, serverOf } from "./store.js";
import { tint } from "./kanca.js";
import { h, icon } from "./ui.js";

// Sondaki noktalama bağlantıya katılmaz; açılıp kapanan ayraç katılır (…/Ankara_(il))
const LINK = String.raw`https?:\/\/(?:[^\s<>()]|\([^\s<>()]*\))*(?:[^\s<>().,:;"'\]!?]|\([^\s<>()]*\))`;
const INLINE = [
  [/^`([^`\n]+)`/, m => h("code", null, m[1])],
  [/^\*\*([^]+?)\*\*/, (m, c) => h("strong", null, inline(m[1], c))],
  [/^__([^]+?)__/, (m, c) => h("u", null, inline(m[1], c))],
  [/^~~([^]+?)~~/, (m, c) => h("s", null, inline(m[1], c))],
  [/^\|\|([^]+?)\|\|/, (m, c) => h("button.spoiler", { type: "button", "aria-label": "Gizli metin, göstermek için tıkla", onclick: e => { e.currentTarget.classList.add("shown"); e.currentTarget.removeAttribute("aria-label"); } }, h("span", null, inline(m[1], c)))],
  [/^\*([^\s*](?:[^*]*[^\s*])?)\*/, (m, c) => h("em", null, inline(m[1], c))],
  [/^_([^\s_](?:[^_]*[^\s_])?)_(?![\p{L}\p{N}])/u, (m, c) => h("em", null, inline(m[1], c))],
  [/^<@(\d+)>/, (m, c) => h("button.mention", { type: "button", class: +m[1] === S.me?.id ? "me" : "", "data-profile": m[1], style: tint(+m[1], c.serverId) }, "@" + display({ id: +m[1], name: "bilinmeyen" }, c.serverId).name)],
  [/^<@&(\d+)>/, (m, c) => { const r = S.servers.get(c.serverId)?.roles.find(r => r.id === +m[1]); return h("span.mention", { style: r?.color ? { color: readable(r.color) } : {} }, "@" + (r?.name || "silinmiş rol")); }],
  [/^<#(\d+)>/, m => { const ch = channel(+m[1]); return ch ? h("a.mention", { href: `#/k/${ch.id}` }, "#" + ch.name) : h("span.mention", null, "#erişilemeyen-kanal"); }],
  [/^<:([a-z0-9_]{2,24}):(\d+)>/, m => customEmoji(m[1], +m[2])],
  [/^@(everyone|here)\b/, m => h("span.mention.me", null, m[0])],
  [new RegExp(String.raw`^\[([^\[\]\n]{1,300})\]\((${LINK})\)`), m => named(m[1], m[2])],
  [new RegExp(`^${LINK}`), m => h("a", { href: m[0], target: "_blank", rel: "noopener noreferrer nofollow" }, m[0])],
];

const hostOf = url => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return ""; } };
/** [metin](adres). Yazı başka bir adres gibi görünüyorsa gerçek site de yazılır: bağlantı kılık değiştiremez. */
function named(text, url) {
  const host = hostOf(url), claims = /(?:https?:\/\/|www\.)?((?:[\p{L}\p{N}-]+\.)+\p{L}{2,})/iu.exec(text), fake = claims && hostOf(`https://${claims[1].toLowerCase()}`) !== host;
  return h("a.named", { href: url, target: "_blank", rel: "noopener noreferrer nofollow", "data-tip": url.length > 120 ? `${url.slice(0, 120)}…` : url }, words(text), fake && h("small", null, ` (${host})`));
}

/** Üye olmadığım sunucunun emojileri ve çıkartmaları: mesajla birlikte gelen adresler {"<emoji>" | "s<çıkartma>": adres} */
const lent = new Map();
export const borrow = map => { for (const [k, v] of Object.entries(map || {})) lent.set(k, v); };
on("reaction", d => borrow(d.emojis));
/** Sunucu çıkartmasının adresi ("s<id>"); silinmişse undefined. */
export const stickerUrl = key => { for (const s of S.servers.values()) { const x = s.stickers?.find(x => `s${x.id}` === key); if (x) return x.url; } return lent.get(key); };
/** Sunucu emojisini bulur; silinmiş ya da göremediğim bir sunucudansa :ad: olarak yazar. */
export function customEmoji(name, id) {
  for (const s of S.servers.values()) {
    const e = s.emojis.find(e => e.id === id);
    if (e) return emojiImg(name, e.url);
  }
  if (lent.has(String(id))) return emojiImg(name, lent.get(String(id)));
  return `:${name}:`;
}
const emojiImg = (name, src) => h("img.emoji", { src, alt: `:${name}:`, title: `:${name}:`, draggable: false });
/** Tepki değerini çizer: "👍" ya da ":ad:id:" */
export const emojiNode = value => { const m = /^:([a-z0-9_]+):(\d+):$/.exec(value); return m ? customEmoji(m[1], +m[2]) : value; };

// Metindeki emojiler ayrı öğeye alınır ki "Emoji boyutu" ayarı uygulanabilsin
const EMOJI = /(?:(?:\p{Emoji_Presentation}|\p{Extended_Pictographic}\uFE0F)(?:\p{Emoji_Modifier}|\uFE0F|\u200D\p{Extended_Pictographic})*)+/gu;
const words = text => { const out = []; let i = 0; for (const m of text.matchAll(EMOJI)) { if (m.index > i) out.push(text.slice(i, m.index)); out.push(h("span.emo", null, m[0])); i = m.index + m[0].length; } return i ? [...out, text.slice(i)].filter(Boolean) : [text]; };

function inline(src, ctx) {
  const out = [];
  let plain = "", i = 0;
  while (i < src.length) {
    // Özel karakter olmayan bölümleri hızla geç
    const c = src[i];
    if (c === "\\" && /[*_~`|<@[\\]/.test(src[i + 1] || "")) { plain += src[i + 1]; i += 2; continue; }
    let hit = null;
    if ("`*_~|<@h[".includes(c) && !(c === "_" && /[\p{L}\p{N}]$/u.test(plain)) && !(c === "h" && /[\p{L}\p{N}]$/u.test(plain))) {
      const rest = src.slice(i);
      for (const [re, make] of INLINE) { const m = re.exec(rest); if (m) { hit = [m, make]; break; } }
    }
    if (!hit) { plain += c; i++; continue; }
    if (plain) { out.push(...words(plain)); plain = ""; }
    out.push(hit[1](hit[0], ctx));
    i += hit[0][0].length;
  }
  if (plain) out.push(...words(plain));
  return out;
}

const EMOJI_ONLY = /^(?:(?:\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier}|\u200D\p{Extended_Pictographic})*|\p{Regional_Indicator}{2}|<:[a-z0-9_]+:\d+>)\s*){1,8}$/u;

/** Metni DocumentFragment olarak döndürür. */
export function format(text, { channelId, serverId = serverOf(channel(channelId))?.id } = {}) {
  const frag = document.createDocumentFragment(), ctx = { serverId };
  if (EMOJI_ONLY.test(text)) { frag.append(h("span.jumbo", null, inline(text, ctx))); return frag; }
  const parts = text.split(/```(?:([a-z0-9+#-]{1,16})\n)?([^]*?)```\n?/i);
  for (let i = 0; i < parts.length; i += 3) {
    if (parts[i]) blocks(parts[i], frag, ctx);
    if (parts[i + 2] !== undefined) {
      const code = parts[i + 2].replace(/^\n|\n$/g, "");
      frag.append(h("pre", { "data-lang": parts[i + 1] || "" }, h("code", null, code),
        h("button.copy-code", { type: "button", "aria-label": "Kodu kopyala", onclick: e => { navigator.clipboard.writeText(code); e.currentTarget.classList.add("done"); } }, icon("copy", 15))));
    }
  }
  return frag;
}

const RULE = /^[ \t]{0,9}\|?[ \t]{0,9}:?-{3,}:?[ \t]{0,9}(?:\|[ \t]{0,9}:?-{3,}:?[ \t]{0,9})+\|?[ \t]{0,9}$/; // sınırlı boşluk: uzun boş metinde geri izleme patlamasın
/** "| a | b |" → ["a", "b"]; kaçışlı \\| hücreyi bölmez. */
const cells = line => line.trim().replace(/^\||(?<!\\)\|$/g, "").split(/(?<!\\)\|/).map(c => c.trim());

function blocks(src, frag, ctx) {
  const lines = src.split("\n");
  let quote = null, list = null, first = true;
  for (let n = 0; n < lines.length; n++) {
    const line = lines[n];
    if (line.includes("|") && RULE.test(lines[n + 1] || "")) {
      const aligns = cells(lines[n + 1]).map(c => /^:-+:$/.test(c) ? "center" : /-:$/.test(c) ? "right" : null), head = cells(line), row = (tag, list) => h("tr", null, aligns.map((a, i) => h(tag, { style: a ? { textAlign: a } : {} }, inline(list[i] || "", ctx))));
      if (head.length === aligns.length) {
        const body = []; n += 2;
        while (n < lines.length && lines[n].includes("|") && lines[n].trim()) body.push(row("td", cells(lines[n++])));
        n--; quote = list = null; first = true;
        frag.append(h("div.md-table", { tabIndex: 0, role: "region", "aria-label": "Tablo" }, h("table", null, h("thead", null, row("th", head)), h("tbody", null, body))));
        continue;
      }
    }
    const q = /^> ?(.*)/.exec(line), li = /^(?:[-*]|(\d{1,9})[.)]) (.+)/.exec(line), hd = /^(#{1,3}) (.+)/.exec(line);
    if (q) { quote ||= frag.appendChild(h("blockquote")); if (quote.childNodes.length) quote.append("\n"); quote.append(...inline(q[1], ctx)); list = null; first = true; continue; }
    if (li) {
      const tag = li[1] ? "OL" : "UL", task = !li[1] && /^\[([ xX])\](?: (.*))?$/.exec(li[2]), done = task && task[1] !== " ";
      if (list?.tagName !== tag) list = frag.appendChild(li[1] ? h("ol", { start: +li[1] }) : h("ul"));
      list.append(task ? h("li.task", { class: done ? "done" : "" }, h("i", { role: "img", "aria-label": done ? "Yapıldı" : "Yapılmadı" }, done && icon("check", 12)), h("span", null, inline(task[2] || "", ctx))) : h("li", null, inline(li[2], ctx)));
      quote = null; first = true; continue;
    }
    quote = list = null;
    if (hd) { frag.append(h("h" + (hd[1].length + 2) + ".md", null, inline(hd[2], ctx))); first = true; continue; }
    if (!first) frag.append("\n");
    frag.append(...inline(line, ctx));
    first = false;
  }
}

/** Önizleme/bildirim için düz metin. */
export function plain(text) {
  return text.replace(/<tema:([^<>:\n]{1,24}):[0-9a-f]{42}>/gi, "Tema: $1").replace(/<@&?(\d+)>/g, (_, id) => "@" + (S.users.get(+id)?.name || "biri")).replace(/<#(\d+)>/g, (_, id) => "#" + (channel(+id)?.name || "kanal"))
    .replace(new RegExp(String.raw`\[([^\[\]\n]{1,300})\]\(${LINK}\)`, "g"), "$1").replace(new RegExp(RULE.source, "gm"), " ")
    .replace(/<:([a-z0-9_]+):\d+>/g, ":$1:").replace(/[*_~`|]{2,}|`/g, "").replace(/\s+/g, " ").trim();
}

const YT = /^https?:\/\/(?:(?:www\.|m\.|music\.)?youtube\.com\/(?:watch\?(?:[^#\s]*&)?v=|shorts\/|embed\/|live\/)|youtu\.be\/)([\w-]{11})/;
export const youtubeId = url => YT.exec(url)?.[1] || null;
export const urls = text => [...text.replace(/```[^]*?```|`[^`]*`/g, "").matchAll(new RegExp(LINK, "g"))].map(m => m[0]);

/** Davet bağlantısından ya da koddan kod. */
export const inviteCode = value => value.trim().replace(/[/?#]+$/, "").split(/[/#]/).pop();
// Rapor sebepleri: bildirim kutusu da adlarını yazar
export const REASONS = [["spam", "Spam ya da istenmeyen içerik"], ["harassment", "Taciz ya da nefret söylemi"], ["safety", "Güvenlik riski"], ["other", "Diğer"]];
export const reasonText = id => REASONS.find(r => r[0] === id)?.[1] || "Rapor";
