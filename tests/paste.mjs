// node tests/paste.mjs
import assert from "node:assert";
import { codeLang, isLong, loneUrl, tableOf, toMarkdown } from "../static/js/paste.js";

const code = {
  js: "const a = 1;\nfunction f(x) {\n  return x + a;\n}", python: "def topla(a, b):\n    return a + b\n\nprint(topla(1, 2))", json: '{"ad": "Ada",\n "yas": 3}', html: "<div class=\"a\">\n  <p>Selam</p>\n</div>",
  css: ".kart {\n  color: red;\n  margin: 0;\n}", sql: "SELECT ad, yas\nFROM kisiler\nWHERE yas > 3", bash: "git pull\nnpm install\nnpm test", cpp: "#include <iostream>\nint main() {\n  std::cout << 1;\n}", java: "public class A {\n  public static void main(String[] a) {\n  }\n}",
  rust: "fn main() {\n    let mut a = 1;\n    a += 1;\n}", go: "package main\n\nfunc main() {\n\tx := 1\n}", csharp: "using System;\nclass A {\n  void B() { Console.WriteLine(1); }\n}", ts: "interface Kisi {\n  ad: string;\n  yas: number;\n}",
};
for (const [lang, text] of Object.entries(code)) assert.equal(codeLang(text), lang, lang);
for (const text of ["Selam, yarın geliyor musun?", "Alışveriş listesi:\n- süt\n- ekmek\n- yumurta", "Merhaba arkadaşlar, bugün toplantı var.\nSaat üçte buluşuyoruz, geç kalmayın.\nGörüşürüz.", "Adım (1):\nkapıyı aç\nAdım (2):\nışığı kapat", "git gel yapma\ngit hadi", "tek satır const a = 1;", "1. birinci\n2. ikinci", "Ali: geldim\nVeli: ben de\nAyşe: tamam"]) assert.equal(codeLang(text), null, text);

assert.deepEqual(tableOf("Ad\tPuan\r\nAda\t10\r\n\"iki\nsatır\"\t7\r\n"), [["Ad", "Puan"], ["Ada", "10"], ["iki\nsatır", "7"]]);
assert.equal(tableOf("a\tb"), null); assert.equal(tableOf("a\tb\nc"), null); assert.equal(tableOf("\tx = 1\n\ty = 2"), null); assert.equal(tableOf("düz\nmetin"), null);
assert.equal(toMarkdown([["Ad", "Puan"], ["A|B", "10"], ["", "7,5"]]), "| Ad | Puan |\n| --- | ---: |\n| A\\|B | 10 |\n|   | 7,5 |");
assert.equal(loneUrl(" https://tr.wikipedia.org/wiki/Ankara_(il) "), "https://tr.wikipedia.org/wiki/Ankara_%28il%29");
for (const t of ["javascript:alert(1)", "https://a.com b", "ftp://a.com/x", "selam"]) assert.equal(loneUrl(t), null);
assert(isLong("a".repeat(1500)) && !isLong("kısa"));
console.log("yapıştırma: tamam");
