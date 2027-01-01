// Hareket kuralları: node tests/motion.mjs. Yerleşimi ya da boyamayı her karede tetikleyen canlandırma geri sızmasın.
import assert from "node:assert";
import { readdirSync, readFileSync } from "node:fs";

const dir = new URL("../static/css/", import.meta.url), css = readdirSync(dir).map(f => readFileSync(new URL(f, dir), "utf8").replace(/\/\*[^]*?\*\//g, "")).join("\n");
const heavy = /^(all|width|height|top|left|right|bottom|inset|margin|padding|box-shadow|border-radius|border-width|font-size|max-height|flex)/;
for (const [, list] of css.matchAll(/transition:([^;}]+)/g)) for (const part of list.split(/,(?![^(]*\))/)) assert(!heavy.test(part.trim()), `transition: ${part.trim()}`);
// Yalnızca bir kez oynayan küçük öğeler: harf kutusunun dönerken renk değiştirmesi, uyarı çubuğunun kenarı, çizilen kazanma çizgisi
const ONCE = { "word-flip": ["background", "border-color", "color"], nudge: ["border-color"], draw: ["stroke-dashoffset"] };
const frames = [...css.matchAll(/@keyframes ([\w-]+) \{((?:[^{}]*\{[^{}]*\})+)/g)];
assert(frames.length > 40);
for (const [, name, body] of frames) for (const [, prop] of body.matchAll(/[{;]\s*([\w-]+)\s*:/g)) {
  assert(["transform", "translate", "scale", "rotate", "opacity", "clip-path", "animation-timing-function"].includes(prop) || ONCE[name]?.includes(prop), `@keyframes ${name}: ${prop}`);
  assert(!name.startsWith("a-") || ["transform", "opacity"].includes(prop), `@keyframes ${name} SVG içindedir, transform kullanmalı`);
}
assert(!/(body|html|:root)[^{},]*:has\(/.test(css), "body:has(...) her DOM değişiminde bütün sayfayı yeniden hesaplatır");
assert(!/\.chat \{[^}]*container/.test(css), "sohbetin tamamı stil kapsayıcısı olmamalı");
console.log("hareket: tamam");
