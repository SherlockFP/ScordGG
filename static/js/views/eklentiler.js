// Ayarlar > Eklentiler: aranabilir liste, hazır seçimler, eklenti seçenekleri ve SCORD'da zaten olanlar.
import { on, pref, setPref } from "../store.js";
import { add, button, field, fill, h, icon, segmented, toast, toggle } from "../ui.js";
import { fold } from "../emoji.js";
import { loadSheet } from "../look.js";
import { SADE, ac, acik, ayar, setAyar } from "../kanca.js";
import { cssProblem, parseRules, showRules } from "../eklenti/saf.js";

// [kimlik, ad, açıklama, simge, ek arama sözcükleri, "ozel"?]. ozel: bilgi paylaşır ya da alışkanlık değiştirir, "Hepsi" açmaz
export const LIST = [
  ["Sohbet", [
    ["silinenIz", "Silinen mesajın izi", "Biri mesajını silince yerinde sessiz bir \"Mesaj silindi\" satırı kalır. Ne yazdığı gösterilmez, silmek gerçekten siler.", "trash-2", "message logger deleted"],
    ["mesajKarti", "Mesaj bağlantısı önizlemesi", "Sohbete yapıştırılan SCORD mesaj bağlantısı, mesajın kendisini de gösterir. Göremediğin kanalınki açılmaz.", "message-square-text", "link embed"],
    ["tepkiYuzleri", "Kim tepki verdi", "Tepkinin yanında verenlerin yüzleri durur.", "smile-plus", "who reacted avatar"],
    ["kullaniciAdi", "Adın yanında kullanıcı adı", "Takma ad kullananları karıştırma: mesajlarda @kullanıcı da yazar.", "at-sign", "show me your name username"],
    ["rolRenkleri", "Rol rengi her yerde", "Ses kanalı listesinde, bahsetmelerde, yanıtlarda ve \"yazıyor\" satırında da rol rengi.", "palette", "role color everywhere"],
    ["spoilerAc", "Bütün spoiler'ları aç", "Gizli yazılar tıklamadan açık gelir.", "eye", "reveal all spoilers", "ozel"],
    ["topluKopya", "Art arda mesajları kopyala", "Mesaj menüsünde: aynı kişinin peş peşe yazdıkları tek seferde panoya.", "copy", "toplu"],
    ["alintiGorsel", "Alıntıyı görsele çevir", "Mesaj menüsünde: sözü yazanın yüzüyle bir görsele dönüştürür.", "quote", "quoter image resim"],
    ["hamMetin", "Ham metni gör", "Mesaj menüsünde: biçim işaretleriyle birlikte yazıldığı hali.", "code", "view raw"]]],
  ["Yazma", [
    ["hizliYanit", "Klavyeyle hızlı yanıt", "Yazma kutusunda Ctrl+↑ ile yanıtlayacağın mesajı, Ctrl+Shift+↑ ile düzenleyeceğin mesajını seç.", "reply", "quick reply kısayol"],
    ["onizleme", "Göndermeden önizle", "Kalın, kod, liste ya da bağlantı yazınca kutunun üstünde nasıl görüneceği belirir.", "eye", "preview message"],
    ["temizBaglanti", "Bağlantı temizleyici", "Gönderdiğin adreslerdeki izleme eklerini (utm, fbclid, si…) siler. Bağlantı aynı yere gider.", "link", "clear urls tracking"],
    ["metinDegistir", "Metin değiştir", "Gönderirken seçtiğin sözcükleri başka bir yazıyla değiştirir.", "repeat", "text replace kural otomatik düzelt"],
    ["favoriGif", "Favori GIF'ler", "Mesaj menüsünden ya da GIF aramasından yıldızla, ifade penceresinde en başta dursun.", "star", "favorite gif"]]],
  ["Gizlilik", [
    ["sessizYazma", "Sessiz yazma", "Yazarken karşı tarafta \"yazıyor\" görünmez.", "keyboard", "silent typing gizli"],
    ["dosyaAdi", "Dosya adını gizle", "Yüklediğin dosyanın adı rastgele bir adla değişir, uzantısı kalır.", "file-text", "anonymise file names"],
    ["gorselOrt", "Görselleri örtülü aç", "Fotoğraf ve videolar sen dokunana kadar örtülü durur. Kalabalıkta kullanışlıdır.", "image-off", "blur nsfw gizle spoiler", "ozel"],
    ["bakiyor", "Şu an bakıyor", "Özel sohbette karşı taraf da o sohbete bakıyorsa görürsün. Karşılıklıdır: ikiniz de açarsanız çalışır, açınca senin baktığın da görünür.", "eye", "ghost hayalet görüldü", "ozel"],
    ["saatDilimi", "Saat dilimimi paylaş", "Profilinde bulunduğun yerin saati yazar. Profilini açabilen herkes görür.", "clock", "timezone yerel saat", "ozel"]]],
  ["Haber ve ses", [
    ["iliskiHaber", "İlişki haberleri", "Biri arkadaş listenden çıkınca, bir sunucudan atılınca ya da sunucu silinince bildirim gelir. Engellenip engellenmediğini söylemez.", "user-minus", "relationship notifier arkadaşlıktan çıkardı"],
    ["yaziyor", "Kanal listesinde yazıyor", "Birinin yazdığı kanalın yanında üç nokta belirir.", "ellipsis", "typing indicator"],
    ["anahtar", "Anahtar sözcük bildirimi", "Sunucularda seçtiğin sözcük geçince haber gelir. Arama senin cihazında yapılır, liste yalnızca hesap ayarlarında durur.", "search", "keyword notify kelime"],
    ["aramaSuresi", "Arama süresi", "Ses panelinde odada ne kadar zamandır olduğun yazar.", "timer", "call timer"],
    ["sesliHaber", "Girene çıkana sesli haber", "Ses kanalına giren ve çıkanın adını tarayıcının sesi söyler.", "megaphone", "vc narrator", "ozel"]]],
  ["Görsel ve profil", [
    ["mercek", "Mercek", "Büyütülmüş fotoğrafta basılı tut. Tekerlek ya da + ve - ile yakınlaş.", "search", "image zoom lens büyüteç"],
    ["gorselAra", "Görseli internette ara", "Mesaj menüsünde: fotoğrafı Google Lens'te arar. Her seferinde sorar.", "globe", "reverse image search"],
    ["ortakGrup", "Ortak gruplar", "Profilin Ortak sekmesinde birlikte olduğunuz gruplar da listelenir.", "users", "mutual groups dm"]]],
];
// SCORD'da eklentisiz olanlar: [ad, açıklama, nereye ("bölüm", "ayar") ya da boş]
const READY = [
  ["Her yerde emoji ve çıkartma", "Üye olduğun bütün sunucuların emojisi, çıkartması ve hareketli GIF emojisi özel mesajda ve başka sunucuda da kullanılır. Karşı taraf o sunucuda olmasa da görür."],
  ["Yüksek kaliteli yayın", "4K'ya ve 300 FPS'e kadar ekran paylaşımı, 25 MB üstü dosyayı doğrudan gönderme. Hepsi ücretsiz.", ["ses", "Ekran paylaşımı"]],
  ["Arkadaşların nerede", "Arkadaşının açık sunucusu ve ses kanalı, tek tıkla katıl.", ["gizlilik", "Nerede olduğunu kim görsün?"]],
  ["Sessiz mesaj", "Mesajın başına /sessiz yaz: sayaç artar ama kimseye bildirim ve ses gitmez."],
  ["Tümünü okundu say", "Ana sayfadaki Özet'te ve sunucunun menüsünde."], ["Arkadaşlık tarihi", "Profilde kalbin üzerine gel."],
  ["Sesli mesaj hızı", "Oynatıcının sonundaki 1x düğmesi: 1,5x ve 2x."], ["Tepkilerin listesi", "Mesaj menüsünde \"Tepkileri gör\"."],
  ["Çeviri", "Mesaj menüsünde ve yazarken.", ["sohbet", "Çeviri"]], ["Metin kısayolları", ";adres yazınca kayıtlı metin açılır.", ["sohbet", "Metin kısayolları"]], ["Göndermeyi geri al", "Beş ya da on saniye içinde.", ["sohbet", "Göndermeyi geri al"]],
  ["Görsel bağlantıları", "Dış bağlantıdaki fotoğrafı kendiliğinden açma.", ["sohbet", "Görsel bağlantılarını kendiliğinden aç"]], ["Tema stüdyosu", "37 tema, kendi renklerin, sunucuya özel tema.", ["gorunum", "Tema"]], ["Yayıncı modu", "Yayındayken kullanıcı adı ve davet kodu gizlenir.", ["gorunum", "Tema"]],
  ["Klip ve \"Ne dedi?\"", "Yayından son 30 saniye, konuşmadan son 15 saniye.", ["ses", "Ne dedi?"]],
];
const ALL = LIST.flatMap(([, items]) => items);

/** Tek bir eklentiyi açar ya da kapatır; saat dilimi ayrıca profile yazılır. */
function set(id, on) {
  if (id === "saatDilimi") setPref("tz", on ? Intl.DateTimeFormat().resolvedOptions().timeZone || null : null);
  ac(id, on);
}
function preset(name) {
  const want = name === "hepsi" ? ALL.filter(p => p[5] !== "ozel").map(p => p[0]) : name === "sade" ? SADE : [], kept = ALL.filter(p => p[5] === "ozel" && acik(p[0]) && name === "hepsi").map(p => p[0]);
  if (!kept.includes("saatDilimi") && pref("tz")) setPref("tz", null);
  setPref("eklenti", Object.fromEntries([...want, ...kept, ...(acik("ozelCss") ? ["ozelCss"] : [])].map(id => [id, true])));
  toast(name === "hepsi" ? `${want.length} eklenti açıldı. Bilgi paylaşan ya da görünümü örten ${ALL.length - want.length} tanesi senin seçimine bırakıldı.` : name === "sade" ? `${want.length} temel eklenti açık, gerisi kapalı.` : "Bütün eklentiler kapatıldı.", { kind: "ok" });
}

export function pluginPage(el, { card, show }) {
  loadSheet("eklenti");
  const rows = new Map(), none = h("p.muted", { hidden: true }, "Bu aramayla eşleşen eklenti yok."), count = h("small", { role: "status" });
  const extra = { metinDegistir: rulesBox, anahtar: wordsBox };
  const row = ([id, name, text, ic, more = ""], group) => {
    const box = h("div.ek", { dataset: { id } }, h("span.set-icon", null, icon(ic, 19)), h("div.grow", null, toggle(name, acik(id), v => set(id, v), text), h("div.ek-more")));
    rows.set(id, { box, group, key: fold(`${name} ${text} ${more} ${group}`), input: box.querySelector("input"), more: box.querySelector(".ek-more") });
    return box;
  };
  const cards = LIST.map(([group, items]) => card(group, null, h("div.ek-list", null, items.map(p => row(p, group)))));
  const ready = card("SCORD'da zaten var", "Bunlar için eklenti açman gerekmez.", h("div.ek-ready", null, READY.map(([name, text, to]) => { const x = h(to ? "button" : "div", { class: "ek-has", type: to && "button", onclick: to && (() => show(to)) }, icon("circle-check", 17), h("span.grow", null, h("b", null, name), h("small", null, text)), to && icon("chevron-right", 16)); x.key = fold(`${name} ${text}`); return x; })));
  const css = cssCard(card);
  let only = "hepsi";
  const filter = () => {
    const words = fold(search.value).split(/\s+/).filter(Boolean), fits = key => words.every(w => key.includes(w)); let n = 0;
    for (const [id, r] of rows) { const ok = fits(r.key) && (only === "hepsi" || acik(id)); r.box.hidden = !ok; n += ok; }
    cards.forEach(c => { c.hidden = !c.querySelector(".ek:not([hidden])"); });
    let has = 0; for (const x of ready.querySelectorAll(".ek-has")) { x.hidden = !fits(x.key) || only !== "hepsi"; has += !x.hidden; }
    ready.hidden = !has; css.hidden = !fits(fold("özel css stil görünüm kod")) || only !== "hepsi" && !acik("ozelCss"); none.hidden = n + has > 0 || !css.hidden;
  };
  const draw = () => {
    for (const [id, r] of rows) { const on = acik(id); r.input.checked = on; if (extra[id] && on !== !!r.more.firstChild) fill(r.more, on && extra[id]()); }
    count.textContent = `${ALL.filter(p => acik(p[0])).length} / ${ALL.length} açık`; filter();
  };
  const search = h("input.input", { type: "search", placeholder: "Eklentilerde ara", "aria-label": "Eklentilerde ara", oninput: filter });
  add(el, card("Hazır seçimler", "Hepsi SCORD'un kendi özelliğidir ve ücretsizdir. Kapalı eklenti indirilmez, hiçbir şey harcamaz.",
      h("div.row.ek-presets", null, button("Hepsi", () => preset("hepsi"), { icon: "zap" }), button("Sade", () => preset("sade"), { icon: "leaf" }), button("Hepsini kapat", () => preset(""), { kind: "ghost" }), h("span.grow"), count)),
    h("div.ek-bar", null, h("div.ek-search", null, icon("search", 17), search), segmented([["hepsi", "Tümü"], ["acik", "Açık olanlar"]], only, v => { only = v; filter(); }, "Hangileri")), none, cards, css, ready);
  draw();
  const off = on("prefs", k => k === "eklenti" && draw()), sync = on("me_update", draw);
  return () => { off(); sync(); };
}

// ── Seçenekler ──
function rulesBox() {
  const note = h("small", { role: "status" }), area = h("textarea.input", { rows: 4, maxLength: 4000, spellcheck: false, placeholder: "slm => selam\nnbr => ne haber", value: showRules(ayar("rules", [])), onchange: () => { const r = parseRules(area.value); setAyar("rules", r); note.textContent = r.length ? `${r.length} kural kayıtlı.` : "Henüz kural yok."; } });
  return field("Kurallar", area, h("span", null, "Her satıra bir tane: eski => yeni. Yalnızca bütün sözcük değişir, bağlantıya ve koda dokunulmaz. ", note));
}
function wordsBox() {
  const input = h("input.input", { maxLength: 500, placeholder: "maç, halı saha, doğum günü", value: ayar("words", []).join(", "), onchange: () => { const w = [...new Set(input.value.split(",").map(s => s.trim()).filter(s => s.length > 1))].slice(0, 20); setAyar("words", w); input.value = w.join(", "); } });
  return field("Sözcükler", input, "Virgülle ayır, en az iki harf, en çok 20 tane. Sessize aldığın ve odak saatindeki yerlerden gelmez.");
}
function cssCard(card) {
  const error = h("p.set-error", { role: "alert" }), area = h("textarea.input.ek-css", { rows: 8, maxLength: 8000, spellcheck: false, "aria-label": "Özel CSS", placeholder: ".msg-name { letter-spacing: .02em; }", value: ayar("css", "") });
  const state = h("small"), paint = () => { state.textContent = acik("ozelCss") ? "Şu an uygulanıyor." : "Şu an kapalı."; offBtn.hidden = !acik("ozelCss"); };
  const apply = async () => {
    const css = area.value.trim(), bad = cssProblem(css); error.textContent = bad || ""; if (bad) return area.focus();
    if (!css) { setAyar("css", ""); ac("ozelCss", false); return paint(); }
    const m = await import("../eklenti/css.js"), was = acik("ozelCss") && ayar("css", "");
    m.tryCss(css, () => { setAyar("css", css); ac("ozelCss", true); paint(); toast("Özel CSS kaydedildi.", { kind: "ok" }); }, () => { if (was) m.useCss(was); else m.dropCss(); toast("Eski görünüme dönüldü."); });
  };
  const offBtn = button("Kapat", () => { ac("ozelCss", false); paint(); }, { kind: "ghost" });
  const box = card("Özel CSS", "Yalnızca senin ekranını değiştirir, başkası görmez. Dışarıdan dosya çağıramaz. Başkasının verdiği kodu anlamadan yapıştırma.", area, error,
    h("div.row", null, button("Dene ve kaydet", apply, { icon: "play" }), offBtn, h("span.grow"), state),
    h("small", null, `Ekran bozulursa: 15 saniye içinde "Kalsın" demezsen kendiliğinden geri alınır. Sonradan bozulursa Ctrl+Shift+0 ya da adresin sonuna ?guvenli=1 (${location.host}/?guvenli=1) güvenli modu açar.`));
  paint(); return box;
}
