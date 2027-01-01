// Ayarlar > Sohbet ve çeviri.
import { touchy } from "../touch.js";
import { pref, setPref } from "../store.js";
import { add, button, confirmBox, field, fill, h, icon, iconButton, modal, segmented, select, toast } from "../ui.js";
import { emojiNode } from "../format.js";
import { fold, pickEmoji } from "../emoji.js";
import { LANGS } from "./translate.js";

export function sohbet(el, { card, line, prefToggle }) {
  const lang = (key, label) => { const s = select(LANGS, pref(key), v => setPref(key, v)); s.ariaLabel = label; return h("div.set-level", null, s); };
  const face = h("div"), drawFace = () => { const v = pref("dblReact"), b = button("", async () => { const next = await pickEmoji(b); if (next) { setPref("dblReact", next); drawFace(); } }, { "aria-label": "Çift tıklama tepkisini değiştir" }); b.append(v ? h("span.fav-react", null, emojiNode(v)) : "Kapalı");
    fill(face, line("Çift tıklayınca tepki ver", "Mesajın boş bir yerine çift tıkla. Yazıya çift tıklamak eskisi gibi sözcüğü seçer.", h("div.row", null, v && button("Kapat", () => { setPref("dblReact", ""); drawFace(); }, { kind: "ghost" }), b))); };
  drawFace();
  add(el, card("Yazarken", null,
      line("Göndermeyi geri al", "Mesaj hemen gider. Bu süre içinde tek tıkla silinir, yazısı ve dosyaları kutuya döner.", segmented([[0, "Kapalı"], [5, "5 sn"], [10, "10 sn"]], pref("undoSend"), v => setPref("undoSend", +v), "Göndermeyi geri alma süresi")),
      prefToggle("formatBar", "Biçim çubuğu", "Yazma kutusunda metin seçince kalın, italik, kod ve bağlantı düğmeleri çıkar."),
      prefToggle("smartPaste", "Akıllı yapıştırma", "Kodu kod bloğuna, Excel hücrelerini tabloya, çok uzun metni dosyaya çevirmeyi önerir. Seçili yazının üstüne yapıştırılan adres bağlantı olur."),
      prefToggle("draftSync", "Taslakları cihazlarımda eşitle", "Yarım kalan mesajın öteki cihazında da durur. Gönderince silinir, kapatınca sunucudaki kopyalar hemen silinir."),
      prefToggle("emoticons", "İfadeleri emojiye çevir", "Gönderirken :) 😊, :D 😄, <3 ❤️ olur. Olduğu gibi kalsın dersen başına ters bölü koy: \\:)")),
    snippets(card),
    card("Mesajlarda kısayollar", null, face,
      prefToggle("swipeReply", "Kaydırarak yanıtla", "Dokunmatik ekranda mesajı sağa kaydır."),
      prefToggle("usedFirst", "Sık kullandıklarım menülerde başta", `${touchy() ? "Basılı tutunca açılan" : "Sağ tık"} menülerinde en çok seçtiğin üç eylem öne geçer. Silme gibi geri alınamayanlar yerinde kalır.`)),
    card("Bağlantılar", null,
      prefToggle("autoImages", "Görsel bağlantılarını kendiliğinden aç", "Kapalıyken tıklayınca açılır. Açıkken görselin durduğu site, mesajı gördüğün anda IP adresini öğrenir.")),
    card("Çeviri", "Çeviri yalnızca sen isteyince çalışır ve metin Google'a gönderilir. Mesaj menüsündeki Çevir'i ya da yazma kutusundaki dil düğmesini kullan.",
      line("Mesajları şu dile çevir", "Başkalarının mesajları için.", lang("translateRead", "Okuma dili")),
      line("Yazdıklarımı şu dile çevir", "Yazarken çevir açıkken kullanılır.", lang("translateTo", "Yazma dili")),
      prefToggle("translateOk", "Google'a gönderme izni", "Kapatırsan bir sonraki çeviride yeniden sorulur.")));
}

// ── Metin kısayolları ── ";adres" → kayıtlı metin
const MANY = 50, BYTES = 10_000; // tercihlerin tamamı sunucuda 32 KB ile sınırlıdır
function snippets(card) {
  const list = h("div.set-list"), draw = () => {
    const all = pref("snippets");
    fill(list, all.length ? all.map(s => h("div.set-item", null, h("span.set-icon", null, icon("type", 19)), h("div.grow", null, h("b.ellipsis", null, `;${s.k}`), h("small.ellipsis", null, s.t.split("\n")[0])), iconButton("pencil", `;${s.k} düzenle`, () => edit(s)),
        iconButton("trash-2", `;${s.k} sil`, async () => { if (await confirmBox({ title: `;${s.k} silinsin mi?`, body: "Kayıtlı metin silinir, gönderdiğin mesajlar değişmez.", label: "Sil", danger: true })) { setPref("snippets", pref("snippets").filter(x => x !== s)); draw(); } })))
      : h("p.muted", null, "Henüz kısayol yok. Örneğin ;adres yazıp boşluğa basınca ev adresin yazılsın."), h("div.row", null, button("Kısayol ekle", () => edit(), { icon: "plus", disabled: all.length >= MANY })));
  };
  function edit(old) {
    const key = h("input.input", { value: old?.k || "", maxLength: 24, placeholder: "adres", autocapitalize: "none", spellcheck: false }), text = h("textarea.input", { value: old?.t || "", maxLength: 2000, rows: 5, placeholder: "Yazılacak metin" });
    modal({ title: old ? "Kısayolu düzenle" : "Yeni kısayol", size: "small", body: [field("Kısayol", key, "Başına noktalı virgül koyarak yazarsın. Harf, rakam, tire ve alt çizgi."), field("Metin", text)], actions: [{ label: "Vazgeç" }, { label: "Kaydet", kind: "primary", run: () => {
      const k = key.value.trim().replace(/^;+/, ""), t = text.value.trim(), all = pref("snippets"), stop = (m, el) => { toast(m, { kind: "error" }); el.focus(); return false; };
      if (!/^[\p{L}\p{N}_-]+$/u.test(k)) return stop("Kısayolda yalnızca harf, rakam, tire ve alt çizgi olabilir.", key);
      if (!t) return stop("Yazılacak metni gir.", text);
      if (all.some(x => x !== old && fold(x.k) === fold(k))) return stop(`;${k} zaten var.`, key);
      const next = old ? all.map(x => x === old ? { k, t } : x) : [...all, { k, t }];
      if (new Blob([JSON.stringify(next)]).size > BYTES) return stop("Kısayollar için ayrılan yer doldu. Birkaçını kısalt ya da sil.", text);
      setPref("snippets", next); draw();
    } }] });
    (old ? text : key).focus();
  }
  draw();
  return card("Metin kısayolları", "Sık yazdıklarını kısaltmayla yaz. Ctrl+Z kısaltmaya geri döndürür.", list);
}
