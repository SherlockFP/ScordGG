// Hazır çizimler: liste, dosyalar, boyut ve her temada okunurluk. node tests/hazir.mjs
import assert from "node:assert";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { CHARACTERS, PRESETS } from "../static/js/theme.js";
import { READY, ZEMIN, ratio, urlOf, veilOf } from "../static/js/views/hazir-veri.js";

const root = new URL("..", import.meta.url), COUNT = { zemin: 17, avatar: 40, sunucu: 24, kanal: 24, kapak: 12 }, MAX = { zemin: 26.5, avatar: 4, sunucu: 4, kanal: 1, kapak: 14 };
for (const [kind, items] of Object.entries(READY)) {
  assert.deepEqual(items.map(x => `${x.id}.${x.ext || "svg"}`).sort(), readdirSync(new URL(`static/hazir/${kind}`, root)).sort(), `${kind}: liste ile dosyalar ayrı`);
  assert.equal(items.length, COUNT[kind]); assert.equal(new Set(items.map(x => x.name)).size, items.length, `${kind}: aynı ad iki kez`);
  for (const { id, name, ext } of items) {
    if (ext === "webp") { assert(name && statSync(new URL(urlOf(kind, id).slice(1), root)).size < 120 * 1024, `${id}: büyük`); continue; }
    const svg = readFileSync(new URL(urlOf(kind, id).slice(1), root), "utf8");
    assert(name && svg.length < MAX[kind] * 1024, `${kind}/${id}: ${(svg.length / 1024).toFixed(1)} KB`);
    assert(svg.startsWith("<svg xmlns=") && !/<(script|foreignObject|image|text|animate)|\bon\w+=|https?:(?!\/\/www\.w3\.org\/2000\/svg)|class="[^"]*" class=/.test(svg), `${kind}/${id}: çizim dışında içerik`);
    if (kind === "zemin") assert(svg.includes('id="gun"') && svg.includes("#gun:target"), `${id}: gündüz hâli yok`);
  }
}
assert.equal(ZEMIN.filter(z => z.move).length, 6);
const css = readFileSync(new URL("static/css/hazir.css", root), "utf8");
for (const { move } of ZEMIN) assert(!move || css.includes(`[data-move="${move}"] b`), `${move}: hareketi yok`);

// Perde: yedi renkli ve karakterli temaların hepsinde metin 7, ikincil yazı 4,5 (düz zeminde daha azsa o kadar)
const rgb = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)); let thick = 0;
for (const [id, c] of [...PRESETS.map(t => [t[0], t[2]]), ...CHARACTERS.map(t => [t[0], t[3]])]) for (const art of ZEMIN) {
  const back = rgb(c.main), text = rgb(c.text), soft = rgb(c.soft), worst = (ratio(back, [255, 255, 255]) < 3 ? art.gun : art.gece).map(rgb), veil = veilOf(worst, back, [text, soft, soft]) / 100;
  thick = Math.max(thick, veil); assert(veil >= .3 && veil <= .96);
  for (const w of worst) { const under = back.map((v, i) => v * veil + w[i] * (1 - veil)); assert(ratio(text, under) >= Math.min(7, ratio(text, back)) - .05 && ratio(soft, under) >= Math.min(4.5, ratio(soft, back)) - .05, `${id} ${art.id}`); }
}
assert.equal(veilOf([[255, 255, 255]], [10, 10, 10], [[240, 240, 240], [200, 200, 200], [200, 200, 200]]) > 70, true, "beyaz zemin koyu temada kalın perde ister");
console.log(`hazır çizimler: tamam (en kalın perde %${Math.round(thick * 100)})`);
