// Yapıştırılan metin ne? Arayüz içermez (bkz. tests/paste.mjs). Kararlar çekingendir: emin olunmayan metne dokunulmaz.
export const LANGS = [["", "Düz"], ["js", "JavaScript"], ["ts", "TypeScript"], ["python", "Python"], ["json", "JSON"], ["html", "HTML"], ["css", "CSS"], ["sql", "SQL"], ["bash", "Komut satırı"], ["java", "Java"], ["csharp", "C#"], ["cpp", "C ve C++"], ["rust", "Rust"], ["go", "Go"], ["php", "PHP"]];
export const EXT = { js: "js", ts: "ts", python: "py", json: "json", html: "html", css: "css", sql: "sql", bash: "sh", java: "java", csharp: "cs", cpp: "cpp", rust: "rs", go: "go", php: "php" };
const SIGNS = [
  ["php", /<\?php/], ["html", /^\s*<(?:!doctype html|html|div|head|body|section|ul|svg|script|form|table)\b[^]*<\/\w+>/i],
  ["sql", /^\s*(?:select\s[^]+\sfrom\s|insert\s+into\s|update\s+\S+\s+set\s|create\s+table\s|alter\s+table\s|delete\s+from\s)/i],
  ["rust", /\bfn\s+\w+\s*(?:<[^>]*>)?\([^)]*\)[^{;]*\{|\blet\s+mut\s|\bimpl\b[^]*\{/], ["go", /^package\s+\w+|\bfunc\s+(?:\([^)]*\)\s*)?\w+\(|\w+\s*:=\s/m],
  ["csharp", /\busing\s+System|\bnamespace\s+\w+|Console\.Write/], ["java", /\bpublic\s+(?:static\s+)?(?:class|void|final)\b|System\.out\.print/],
  ["cpp", /^\s*#include\s*[<"]|\bstd::|\bint\s+main\s*\(/m], ["python", /^\s*(?:def\s+\w+\(.*\).*:|class\s+\w+.*:|from\s+[\w.]+\s+import\s|import\s+\w+(?:\s+as\s+\w+)?\s*$|elif\s.*:|if\s+__name__)/m],
  ["ts", /\binterface\s+\w+\s*\{|:\s*(?:string|number|boolean)\b[\s;,)=]/], ["js", /\b(?:const|let|var)\s+[\w{[][^]*?=|\bfunction\s*\w*\s*\(|=>\s*[{(\w]|\bconsole\.log\(|\brequire\(|^\s*(?:import|export)\s.+from\s/m],
  ["css", /^\s*[.#@]?[\w-][\w\s.#:>,-]*\{\s*(?:[\w-]+\s*:[^;{}]+;\s*)+\}/m], ["bash", /^(?:#!\/|\$ |sudo |apt |npm |npx |pip |git (?:add|branch|checkout|clone|commit|diff|fetch|init|log|merge|pull|push|rebase|reset|stash|status|switch)\b|cd |mkdir |docker |curl |python |node )/gm],
];
/** Kod gibi duran metnin dili; "" dili belirsiz kod, null kod değil. */
export function codeLang(text) {
  const src = text.trim(); if (src.length < 12 || src.includes("```")) return null;
  if (/^[[{]/.test(src)) { try { JSON.parse(src); return "json"; } catch { /* aşağıda başka bir dil olabilir */ } }
  const lines = src.split("\n").filter(l => l.trim()); if (lines.length < 2) return null;
  const ends = lines.filter(l => /(?:[;{}[\],]|\)|=>|:)\s*$/.test(l)).length / lines.length, indent = lines.filter(l => /^(?: {2,}|\t)\S/.test(l)).length / lines.length;
  const prose = lines.filter(l => /^\s*[\p{L}][\p{L}\s,.'’!?-]{24,}$/u.test(l)).length / lines.length; // düz cümleler
  const lang = SIGNS.find(([id, re]) => id === "bash" ? (src.match(re) || []).length >= lines.length * .6 : re.test(src))?.[0];
  if (prose > .4) return null;
  if (lang === "sql" || lang === "html" || lang === "php") return lang;
  if (lang && (ends + indent > .3 || lang === "bash")) return lang;
  return ends > .5 && indent > .2 && /[(){}=<>]/.test(src) ? "" : null;
}
/** Sekmeyle ayrılmış hücreler (Excel, Sheets) → satırlar ya da null. Tırnaklı hücredeki satır sonu boşluk olur. */
export function tableOf(text) {
  const rows = [[""]]; let quoted = false; const src = text.replace(/\r\n?/g, "\n").replace(/\n+$/, "");
  if (!src.includes("\t")) return null;
  for (let i = 0; i < src.length; i++) {
    const c = src[i], row = rows.at(-1);
    if (quoted) { if (c !== '"') row[row.length - 1] += c; else if (src[i + 1] === '"') { row[row.length - 1] += '"'; i++; } else quoted = false; }
    else if (c === '"' && !row.at(-1)) quoted = true;
    else if (c === "\t") row.push(""); else if (c === "\n") rows.push([""]); else row[row.length - 1] += c;
  }
  const width = rows[0].length;
  return !quoted && width > 1 && width <= 20 && rows.length > 1 && rows.every(r => r.length === width) && !rows.every(r => !r[0].trim()) ? rows : null;
}
export const toMarkdown = rows => {
  const line = r => `| ${r.map(c => c.trim().replace(/\s+/g, " ").replaceAll("|", "\\|") || " ").join(" | ")} |`, number = i => rows.slice(1).every(r => /^[-+₺$€%]?\s*[\d.,]+\s*[%₺$€]?$/.test(r[i].trim()));
  return [line(rows[0]), `|${rows[0].map((_, i) => number(i) ? " ---: " : " --- ").join("|")}|`, ...rows.slice(1).map(line)].join("\n");
};
/** Panodaki tek başına bir web adresi mi? */
export const loneUrl = text => { const t = text.trim(); if (!/^https?:\/\/[^\s<>]{3,2000}$/i.test(t)) return null; try { return new URL(t).href.replaceAll("(", "%28").replaceAll(")", "%29"); } catch { return null; } };
export const isLong = text => text.length >= 1500 || text.split("\n").length >= 30;
