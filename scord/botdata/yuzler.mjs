/* Bot yüzlerini üretir; site çalışırken gerekmez, yalnızca çizimler değişince. Çıktı scord/botdata/yuzler.json.xz, adresteki sayı (bots.py FACES) artırılır.
   Boş bir klasörde: npm i @dicebear/core@11.2.1 @dicebear/styles@11.2.1 svgo@4 && cp <depo>/scord/botdata/yuzler.mjs . && node yuzler.mjs | xz > <depo>/scord/botdata/yuzler.json.xz
   Lisanslar: yuzler-lisans.txt. Yalnızca CC0 DiceBear biçemleri ve MIT lisanslı Fluent Emoji kullanılır. */
import { Avatar, Style } from "@dicebear/core";
import { optimize } from "svgo";
import fs from "node:fs";

const out = {};
const SOFT = ["ffd9c7", "d3f1e6", "d6e6ff", "ffe9b8", "e6dcff", "ffd5e1", "dcefc4", "cfeef5", "f3e0cf"], DEEP = ["2b2f5a", "5a2b45", "1f4f4a", "6b3a22", "33406b", "4a2f6b"];
const calm = (all, ...bad) => all.filter(v => !bad.includes(v));
const read = s => JSON.parse(fs.readFileSync(`node_modules/@dicebear/styles/dist/${s}.min.json`));
const peeps = Object.keys(read("open-peeps").components.expression.variants);
// ad: [biçem, kaç tane, seçenekler]
const SETS = {
  kisi: ["jonna", 230, { backgroundColor: SOFT }], peep: ["open-peeps", 115, { backgroundColor: SOFT, maskProbability: 0, expressionVariant: calm(peeps, "monster", "cyclops", "angryWithFang", "rage", "veryAngry", "hectic", "fear") }],
  defter: ["notionists", 70, { backgroundColor: SOFT }], cizgi: ["lorelei", 45, { backgroundColor: SOFT }], piksel: ["pixel-art", 30, { backgroundColor: SOFT, scale: .9 }], voksel: ["voxel-art", 25, {}],
  kedi: ["cats", 75, {}], kopek: ["dogs", 65, {}], ayi: ["bears", 35, {}], filiz: ["sprouts", 35, {}], yaratik: ["critters", 28, {}], kil: ["clay", 20, {}],
  sekil: ["shape-face", 18, {}], bilye: ["marbles", 10, {}], manzara: ["landscape", 38, {}], sehir: ["skyline", 12, {}], gezegen: ["planets", 30, {}],
};
// gözle elenenler: küçük boyda burnu ağzı karışan, bıyığı çizgiye dönen, kadrajdan taşan
const WEAK = new Set("piksel-5 piksel-7 piksel-9 piksel-10 piksel-11 piksel-14 piksel-16 piksel-17 piksel-19 piksel-24 piksel-26 piksel-28 peep-25 peep-29 peep-62 peep-71 peep-96 peep-110".split(" "));
const save = (name, svg) => {
  const { data } = optimize(svg, { multipass: true, floatPrecision: 2, plugins: ["preset-default", "removeScripts", "removeTitle"] });
  if (/<(script|foreignObject|image|style|a|text)\b|\son\w+=|href="(?!#)|url\((?!#)|@import|data:/i.test(data)) throw new Error(`temiz değil: ${name}`);
  out[name] = data;
};
for (const [name, [style, count, options]] of Object.entries(SETS)) {
  const s = new Style(read(style));
  for (let i = 1; i <= count; i++) if (!WEAK.has(`${name}-${i}`)) save(`${name}-${i}`, new Avatar(s, { seed: `scord-${i}`, ...options }).toString());
}

// Fluent Emoji: yüz olarak zeminli (nesne-), sunucu emojisi olarak zeminsiz (simge-)
const fluent = async name => {
  const r = await fetch(`https://raw.githubusercontent.com/microsoft/fluentui-emoji/main/assets/${encodeURIComponent(name)}/Flat/${name.toLowerCase().replace(/[ -]/g, "_")}_flat.svg`);
  if (!r.ok) throw new Error(`${name}: ${r.status}`);
  return r.text();
};
const THINGS = ["Teapot", "Croissant", "Pretzel", "Cooking", "Cupcake", "Doughnut", "Honey pot", "Watermelon", "Lemon", "Cherries", "Strawberry", "Avocado", "Eggplant", "Olive", "Cactus", "Sunflower", "Tulip", "Hibiscus", "Four leaf clover", "Maple leaf", "Mushroom",
  "Evergreen tree", "Snail", "Butterfly", "Honeybee", "Lady beetle", "Turtle", "Dolphin", "Octopus", "Spouting whale", "Parrot", "Owl", "Fox", "Hedgehog", "Hatching chick", "Penguin", "Frog", "Sauropod", "Guitar", "Saxophone", "Violin", "Drum", "Radio", "Joystick",
  "Puzzle piece", "Basketball", "Roller skate", "Skateboard", "Kite", "Bicycle", "Motor scooter", "Sailboat", "Camping", "Camera", "Books", "Artist palette", "Yarn", "Potted plant", "Umbrella", "Crescent moon", "Rainbow", "Telescope", "Compass", "Popcorn"];
for (const [i, name] of THINGS.entries()) {
  const art = (await fluent(name)).replace(/<svg[^>]*>/, '<svg x="30" y="30" width="100" height="100" viewBox="0 0 32 32">'), back = i % 3 ? SOFT[(i + Math.floor(i / 9)) % SOFT.length] : DEEP[i / 3 % DEEP.length];
  save(`nesne-${i + 1}`, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160"><path d="M0 0h160v160H0z" fill="#${back}"/><circle cx="80" cy="80" r="66" fill="#fff" opacity=".14"/>${art}</svg>`);
}
const SIGNS = { nazar: "Nazar amulet", kedi_guldu: "Cat with tears of joy", lale: "Tulip", misir: "Popcorn", zar: "Game die", sicak: "Fire", kalp: "Red heart", parti: "Party popper", uyku: "Sleeping face",
  kol: "Video game", kupa: "Trophy", kilic: "Crossed swords", kalkan: "Shield", hedef: "Bullseye", kazma: "Pick", canavar: "Alien monster", kale: "Castle", elmas: "Gem stone", yuz: "Hundred points", hayalet: "Ghost",
  kahve: "Hot beverage", klavye: "Keyboard", laptop: "Laptop", disket: "Floppy disk", hata: "Bug", paket: "Package", gecti: "Check mark button", kaldi: "Cross mark", ampul: "Light bulb", disli: "Gear", beyin: "Brain", roket: "Rocket" };
for (const [name, source] of Object.entries(SIGNS)) save(`simge-${name}`, await fluent(source));
process.stdout.write(JSON.stringify(out));
