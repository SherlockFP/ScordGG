// Müsaitlik hesabı (arayüzsüz, node tests/plan.mjs). Hücre sırası: gün gün, saat saat.
export const HOUR = 36e5;
/** Her hücrede boş olanların kimlikleri. */
export const free = (people, n) => Array.from({ length: n }, (_, i) => people.filter(p => p.cells[i] === "1").map(p => p.user.id));
/** En uygun aralıklar: önce en çok kişi, sonra en uzun, sonra en erken. past: geçmiş hücre mi. → [{at: hücre, len, count}] */
export function best(counts, hours, past = () => false, limit = 3) {
  const out = [];
  for (let level = Math.max(0, ...counts.filter((_, i) => !past(i))); level > 0 && out.length < limit; level--) {
    const runs = [];
    for (let i = 0; i < counts.length; i++) {
      if (counts[i] < level || past(i)) continue;
      let len = 1; while ((i + len) % hours && counts[i + len] >= level) len++;
      runs.push({ at: i, len, count: level }); i += len - 1;
    }
    const fresh = runs.filter(r => !out.some(o => o.at === r.at && o.len === r.len)); // daha kalabalık aralıkla aynısı
    out.push(...fresh.sort((a, b) => b.len - a.len || a.at - b.at));
  }
  return out.slice(0, limit);
}
