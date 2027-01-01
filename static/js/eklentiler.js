// Açık eklentileri yükler, kapatılanı söker. Kapalı eklentinin dosyası hiç inmez. Liste ve ayar sayfası: views/eklentiler.js.
import { on } from "./store.js";
import { acik } from "./kanca.js";
import { loadSheet } from "./look.js";

const FILES = { mesaj: () => import("./eklenti/mesaj.js"), yazma: () => import("./eklenti/yazma.js"), gorsel: () => import("./eklenti/gorsel.js"), haber: () => import("./eklenti/haber.js"), css: () => import("./eklenti/css.js") };
/** eklenti → dosyası; aynı adlı işlev kurar ve söken işlevi döndürür. Burada olmayanlar çekirdekte tek bir acik() denetimidir. */
const WHERE = { mesajKarti: "mesaj", tepkiYuzleri: "mesaj", topluKopya: "mesaj", alintiGorsel: "mesaj", hamMetin: "mesaj", spoilerAc: "mesaj",
  hizliYanit: "yazma", temizBaglanti: "yazma", metinDegistir: "yazma", onizleme: "yazma", mercek: "gorsel", gorselAra: "gorsel", gorselOrt: "gorsel", favoriGif: "gorsel",
  yaziyor: "haber", anahtar: "haber", aramaSuresi: "haber", sesliHaber: "haber", bakiyor: "haber", ozelCss: "css" };
const running = new Map(); // eklenti → söken işlevin sözü

export function sync() {
  for (const [id, file] of Object.entries(WHERE)) {
    const want = acik(id), now = running.get(id);
    if (want && !now) { loadSheet("eklenti"); const p = FILES[file]().then(m => m[id]()); running.set(id, p); p.catch(e => { console.error(`[eklenti ${id}]`, e); running.delete(id); }); } // biri bozulursa ötekiler ve sohbet çalışmayı sürdürür
    else if (!want && now) { running.delete(id); now.then(off => off?.()).catch(() => {}); }
  }
}
on("prefs", k => k === "eklenti" && sync());
on("me_update", sync); // öteki cihazda değişmiş olabilir
const idle = window.requestIdleCallback || (fn => setTimeout(fn, 300));
on("ready", () => idle(sync, { timeout: 1500 }));
