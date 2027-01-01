// Eklentilerin saf kısımları: bağlantı temizleme, metin kuralları, anahtar sözcük, CSS denetimi. Arayüzsüz, node tests/eklenti.mjs.
const KEEP = /(```[^]*?```|`[^`\n]*`)/, LINKS = /https?:\/\/[^\s<>()]+/g;
const outside = (text, fn) => text.split(KEEP).map((p, i) => i % 2 ? p : fn(p)).join("");

const TRACK = /^(utm_\w+|fbclid|gclid|gclsrc|dclid|gbraid|wbraid|msclkid|yclid|twclid|ttclid|igsh|igshid|mc_[ce]id|_hs(enc|mi)|mkt_tok|vero_id|oly_\w+_id|li_fat_id|ref_src|ref_url|_openstat|srsltid)$/i;
const SITE = [[/(^|\.)(youtube\.com|youtu\.be|spotify\.com)$/, /^(si|feature|pp)$/], [/(^|\.)(x|twitter)\.com$/, /^(s|t)$/], [/(^|\.)(amazon\.[a-z.]+)$/, /^(ref_?|pf_rd_\w+|pd_rd_\w+|qid|sr|crid|sprefix|dib|dib_tag)$/], [/(^|\.)tiktok\.com$/, /^(_r|_t|is_from_webapp|sender_device)$/]];
/** Tek adres. Kalan kısım bayt bayt aynı kalır, yeniden kodlanmaz. */
export function cleanUrl(url) {
  const q = url.indexOf("?"); if (q < 0) return url;
  const at = url.indexOf("#", q), hash = at < 0 ? "" : url.slice(at), query = url.slice(q + 1, at < 0 ? undefined : at);
  let host; try { host = new URL(url).hostname; } catch { return url; }
  const more = SITE.filter(([h]) => h.test(host)).map(([, p]) => p), parts = query.split("&"), left = parts.filter(p => { const k = p.split("=")[0]; return !TRACK.test(k) && !more.some(r => r.test(k)); });
  return left.length === parts.length ? url : url.slice(0, q) + (left.length ? `?${left.join("&")}` : "") + hash;
}
export const cleanLinks = text => outside(text, p => p.replace(LINKS, cleanUrl));

const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), low = s => s.toLocaleLowerCase("tr");
/** rules: [[eski, yeni]]. Yalnızca bütün sözcük; bağlantıya, koda ve bahsetmelere dokunmaz. Değişen parça yeniden taranmaz. */
export function applyRules(text, rules) {
  const map = new Map(rules.filter(([a]) => a).map(([a, b]) => [low(a), b])); if (!map.size) return text;
  const re = new RegExp(`(https?:\\/\\/\\S+|<[^>\\s]+>)|(?<![\\p{L}\\p{N}_])(${[...map.keys()].sort((a, b) => b.length - a.length).map(esc).join("|")})(?![\\p{L}\\p{N}_])`, "giu");
  return outside(text, p => p.replace(re, (m, skip) => skip ? m : map.get(low(m)) ?? m));
}
/** "eski => yeni" satırları ↔ kurallar */
export const parseRules = text => text.split("\n").map(l => l.split("=>")).filter(p => p.length > 1 && p[0].trim()).map(([a, ...b]) => [a.trim(), b.join("=>").trim()]).slice(0, 50);
export const showRules = rules => rules.map(([a, b]) => `${a} => ${b}`).join("\n");

/** İlk eşleşen anahtar sözcük ya da null. Sözcük başında aranır: "maç" → "maçta" da sayılır. */
export const hit = (text, words) => words.find(w => w && new RegExp(`(?<![\\p{L}\\p{N}])${esc(low(w))}`, "u").test(low(text))) || null;

/** Özel CSS dışarıdan dosya isteyemez (istek kimin neye baktığını sızdırabilir). Kaçış yazımı adı gizleyebildiği için ters bölü de yasak. Sorun yoksa null. */
export function cssProblem(css) {
  if (css.length > 8000) return "En fazla 8000 karakter olabilir.";
  if (css.includes("\\")) return "Ters bölü (\\) kullanılamaz.";
  // Açıklamalar ayıklanmadan bakılır: "/*" bir metnin içinde de olabilir, ayıklayınca arkasındaki url() gizlenirdi
  if (/@(import|font-face|namespace)/i.test(css)) return "@import ve @font-face kullanılamaz.";
  if (/(url|src|image|image-set|cross-fade|element)\s*\(/i.test(css.replace(/url\(\s*(?:(["'])data:image\/[^"'()]*\1|data:image\/[^"'()\s]*)\s*\)/gi, ""))) return "url() ile dışarıdan dosya çağrılamaz. Yalnızca data:image adresleri olur.";
  return null;
}
