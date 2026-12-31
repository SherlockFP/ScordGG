// "20 dk çayı kapat", "yarın 09:00 toplantı", "18.30" → zaman. Arayüz içermez (bkz. tests/when.mjs).
const UNITS = [[/^(?:sn|saniye)$/, 1e3], [/^(?:dk|dakika)$/, 6e4], [/^(?:sa|saat)$/, 36e5], [/^(?:g[uü]n)$/, 864e5], [/^hafta$/, 6048e5]];
const DAYS = ["pazar", "pazartesi", "salı", "çarşamba", "perşembe", "cuma", "cumartesi"];
const SPAN = /^(\d{1,4})\s*(sn|saniye|dk|dakika|saat|sa|g[uü]n|hafta)(?!\p{L})\s*/u;
const CLOCK = /^(?:saat\s+)?([01]?\d|2[0-3])[:.]([0-5]\d)(?:['’]?(?:da|de|ta|te)(?!\p{L}))?(?!\d)\s*/u;

/** Baştaki zamanı okur → {at, rest} ya da zaman yoksa null. */
export function parseWhen(text, now = Date.now()) {
  const src = text.trim(), low = src.toLocaleLowerCase("tr"); // Türkçe küçültme uzunluğu değiştirmez, konumlar aynı kalır
  const done = (at, i) => at > now ? { at, rest: src.slice(i).trim() } : null;
  let i = 0, ms = 0, m;
  while ((m = SPAN.exec(low.slice(i)))) { ms += m[1] * UNITS.find(([re]) => re.test(m[2]))[1]; i += m[0].length; }
  if (ms) return done(now + ms, i + (/^sonra(?!\p{L})\s*/u.exec(low.slice(i))?.[0].length || 0));
  const day = new RegExp(`^(bugün|bugun|yarın|yarin|${DAYS.join("|")})(?!\\p{L})\\s*`, "u").exec(low), at = new Date(now);
  if (day) i = day[0].length;
  m = CLOCK.exec(low.slice(i));
  if (!day && !m) return null;
  const add = !day || /^bug/.test(day[1]) ? 0 : /^yar/.test(day[1]) ? 1 : (DAYS.indexOf(day[1]) - at.getDay() + 7) % 7 || 7;
  at.setDate(at.getDate() + add); at.setHours(m ? +m[1] : 9, m ? +m[2] : 0, 0, 0);
  if (!day && +at <= now) at.setDate(at.getDate() + 1); // yalnızca saat yazıldıysa ve geçtiyse yarın
  return done(+at, i + (m?.[0].length || 0));
}
/** Bugünden `days` gün sonra saat h:00 */
export const atHour = (h, days = 0) => { const d = new Date(); d.setDate(d.getDate() + days); return d.setHours(h, 0, 0, 0); };
/** <input type="datetime-local"> değeri */
export const localInput = ms => new Date(ms - new Date(ms).getTimezoneOffset() * 6e4).toISOString().slice(0, 16);
