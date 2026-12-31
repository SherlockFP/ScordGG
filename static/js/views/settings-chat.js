// Ayarlar > Sohbet ve çeviri.
import { pref, setPref } from "../store.js";
import { add, h, select } from "../ui.js";
import { LANGS } from "./translate.js";

export function sohbet(el, { card, line, prefToggle }) {
  const lang = (key, label) => { const s = select(LANGS, pref(key), v => setPref(key, v)); s.ariaLabel = label; return h("div.set-level", null, s); };
  add(el, card("Yazarken", null,
      prefToggle("emoticons", "İfadeleri emojiye çevir", "Gönderirken :) 😊, :D 😄, <3 ❤️ olur. Olduğu gibi kalsın dersen başına ters bölü koy: \\:)")),
    card("Bağlantılar", null,
      prefToggle("autoImages", "Görsel bağlantılarını kendiliğinden aç", "Kapalıyken tıklayınca açılır. Açıkken görselin durduğu site, mesajı gördüğün anda IP adresini öğrenir.")),
    card("Çeviri", "Çeviri yalnızca sen isteyince çalışır ve metin Google'a gönderilir. Mesaj menüsündeki Çevir'i ya da yazma kutusundaki dil düğmesini kullan.",
      line("Mesajları şu dile çevir", "Başkalarının mesajları için.", lang("translateRead", "Okuma dili")),
      line("Yazdıklarımı şu dile çevir", "Yazarken çevir açıkken kullanılır.", lang("translateTo", "Yazma dili")),
      prefToggle("translateOk", "Google'a gönderme izni", "Kapatırsan bir sonraki çeviride yeniden sorulur.")));
}
