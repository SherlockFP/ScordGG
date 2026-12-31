// node tests/when.mjs
import assert from "node:assert";
import { parseWhen } from "../static/js/when.js";

const now = +new Date(2026, 2, 4, 15, 0); // çarşamba 15.00
const at = (...a) => +new Date(2026, ...a);
for (const [text, want, rest] of [
  ["20dk çayı kapat", now + 20 * 6e4, "çayı kapat"], ["1 saat 30 dakika sonra İlaç iç", now + 90 * 6e4, "İlaç iç"], ["2 gün", now + 2 * 864e5, ""],
  ["yarın 09:00 toplantı", at(2, 5, 9, 0), "toplantı"], ["Yarın", at(2, 5, 9, 0), ""], ["18.30'da maç", at(2, 4, 18, 30), "maç"], ["saat 14:00 uyan", at(2, 5, 14, 0), "uyan"],
  ["cuma 20:00 film", at(2, 6, 20, 0), "film"], ["çarşamba 20:00 film", at(2, 11, 20, 0), "film"], ["bugün 22:15 yat", at(2, 4, 22, 15), "yat"],
]) assert.deepEqual(parseWhen(text, now), { at: want, rest }, text);
for (const text of ["", "çayı kapat", "5 sandalye al", "bugün 09:00 geçti", "25:00", "3 günlük yol"]) assert.equal(parseWhen(text, now), null, text);
console.log("tamam");
