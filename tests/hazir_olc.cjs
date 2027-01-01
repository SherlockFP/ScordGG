// Hazır zeminlerin yazı altına gelebilecek en koyu ve en açık rengini ölçer: node tests/hazir_olc.cjs [--yaz]   (playwright gerekir)
// Yumuşatma eğrisi uygulanmış çizimin 10 birimlik kareleri sıralanır, uçtaki binde ikiler alınır. --yaz: js/views/hazir-veri.js içindeki tabloyu günceller.
const { chromium } = require("playwright");
const fs = require("node:fs"), path = require("node:path");
const root = path.join(__dirname, ".."), file = path.join(root, "static/js/views/hazir-veri.js"), layer = fs.readFileSync(path.join(root, "static/js/views/hazir.js"), "utf8");

(async () => {
  let js = fs.readFileSync(file, "utf8"), off = 0;
  const build = layer.slice(layer.indexOf("const filters ="), layer.indexOf("document.body.append(filters)"));
  const browser = await chromium.launch(), page = await browser.newPage({ viewport: { width: 160, height: 100 } });
  for (const [row, id, old, ext] of [...js.matchAll(/^  \["([\w-]+)", .*?((?:"#\w{6} #\w{6}", ?){1}"#\w{6} #\w{6}")(?:, "(\w+)")?\],$/gm)].map(m => [m[0], m[1], m[2], m[3] || "svg"])) {
    const art = fs.readFileSync(path.join(root, `static/hazir/zemin/${id}.${ext}`)), out = [];
    for (const ton of ["gece", "gun"]) {
      fs.writeFileSync(path.join(root, "static/hazir/_olc.html"), `<body style="margin:0"><div style="width:160px;height:100px;background:url(zemin/${id}.${ext}${ton === "gun" ? "#gun" : ""}) center/cover;filter:url(#hz-${ton})"></div><script>${build}document.body.append(filters);</script>`);
      await page.goto(`file://${root}/static/hazir/_olc.html`); await page.waitForTimeout(60);
      const png = (await page.screenshot()).toString("base64");
      out.push(await page.evaluate(async src => {
        const img = new Image(); img.src = `data:image/png;base64,${src}`; await img.decode();
        const c = document.createElement("canvas"); c.width = 160; c.height = 100; const x = c.getContext("2d"); x.drawImage(img, 0, 0);
        const d = x.getImageData(0, 0, 160, 100).data, lin = v => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4, all = [];
        for (let i = 0; i < d.length; i += 4) all.push([.2126 * lin(d[i]) + .7152 * lin(d[i + 1]) + .0722 * lin(d[i + 2]), d[i], d[i + 1], d[i + 2]]);
        all.sort((a, b) => a[0] - b[0]);
        return [.002, .998].map(q => "#" + all[Math.floor(q * all.length)].slice(1).map(v => v.toString(16).padStart(2, "0")).join("")).join(" ");
      }, png));
    }
    const now = `"${out[0]}", "${out[1]}"`; if (now !== old) off++;
    js = js.replace(row, () => row.replace(old, now)); console.log(id.padEnd(16), ...out, `${(art.length / 1024).toFixed(1)} KB`);
  }
  await browser.close(); fs.unlinkSync(path.join(root, "static/hazir/_olc.html"));
  if (process.argv.includes("--yaz")) { fs.writeFileSync(file, js); console.log("tablo yazıldı"); } else if (off) console.log(`${off} zeminin tablosu eski, --yaz ile güncelle`);
})();
