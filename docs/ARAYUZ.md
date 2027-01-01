# Arayüz yapısı

Derleme adımı yok: `static/js` içindeki ES modülleri doğrudan yüklenir. `scord/assets.py` sayfaya bunları sürümlü adresle (`/v/<sürüm>/...`, süresiz önbellek) yazar ve CSS dosyalarını birleştirir; dosya değişince sürüm de değişir. Bu yüzden modülden başka dosyaya `/static/...` yerine `new URL("...", import.meta.url)` ile ulaşın. Kütüphane eklenmez.

- `store.js` tek durum `S`, `on/emit`, yetki ve görünen ad yardımcıları, tercihler (`pref/setPref/DEFAULTS`). `socket.js` sunucu olaylarını **önce** `S`'ye işler, sonra aynı adla yayınlar; görünümler `on("message", ...)` ile dinler ve yalnızca kendi DOM'unu günceller.
- `ui.js` öğe kurma `h("div.sınıf", props, ...çocuk)`, `icon`, `button`, `iconButton`, `avatar`, `modal`, `confirmBox`, `promptBox`, `menu` (`{key}` verilirse en çok seçilen eylemler başa geçer), `popover`, `copyLink(yol, ne)`, saat ipucu `timed(ms)`, `toast`, `busy`, `oops`, form parçaları, zaman. `format.js` mesaj metni. `api.js` HTTP. `router.js` görünümler: `registerView(ad, (el, route) => temizlik)`.
- `keyed.js` `keyed(kutu, {move})` anahtarlı liste eşitleme (`move`: yeri değişen satırlar kayar), `batch(fn)` olay toplama. `views/stories.js` hikâye tepsisi, izleyici (`openStory(id)`) ve oluşturucu. `innerHTML` kullanılmaz (XSS). Zamanlayıcı ve dinleyiciler temizlik fonksiyonunda kaldırılır. Metin Türkçedir, cümle düzeninde yazılır.
- Renk, köşe, hareket süresi `css/base.css` değişkenlerinden gelir; süreler `calc(.2s * var(--speed))` ile yazılır (azaltılmış hareket böyle çalışır). Temaların hepsinde (açık tema `gun` dahil) okunur olmalı.
- **Hareket:** yalnızca `transform` ve `opacity` canlandırılır (`tests/motion.mjs` denetler); SVG içindekiler `translate/scale/rotate` değil `transform` yazar, yoksa her karede ana iş parçacığında yeniden çizilir. Yer değiştirme `motion.js` ile yapılır: yeni yer hemen yazılır, eskisinden dönüşümle kayılır; süre en çok 300 ms, giriş beklemez, aynı satır yeniden çizilince oynamaz. Azaltılmış harekette (`data-motion="az"` ya da sistem) `animate()` null döner. Süs canlandırması eklerken `css/perf.css` içindeki `[data-lite]` listesine de yazın.
- **Hareket yoğunluğu:** `moveLevel` tercihi kökte `data-move="sade|normal|coskulu"` ve `--move` (0, 1, 1.9) olur; yer değiştirme uzaklıkları `calc(… * var(--move))` ile yazılır. Azaltılmış hareket ve performans modu her zaman üste gelir. Simgenin kendi hareketi `css/motion.css` içinde `[data-i="ad"] { --ic: … }` satırıdır. `--dx/--dy` gibi değişkenleri geniş kutulara yazmayın: miras kaldığı için içindeki her satırın stili yenilenir. Ekranı kaplayan parlama saniyede birden çok olmaz.
- **Hız:** `body:has(...)` ve geniş alanlara `container-type` koymayın: ilki her DOM değişiminde bütün sayfanın, ikincisi her tuşta bütün mesajların stilini yeniden hesaplatır. Sohbetin genişliği `.chat[data-w="dar|orta|genis"]` ile bilinir (760 ve 900 px). `toLocaleString` yerine `ui.js` içindeki `timeOf/fullTime` (biçimleyici saklanır). Sonsuz animasyonlar pencere arkadayken kendiliğinden durur (`perf.js`); ölçüm için `node tests/perf.cjs`.
- **Yükleme:** ilk açılışta gerekmeyen pencere ve sayfalar `lazy.js` üzerinden çağrılır (`openSettings`, `openServerSettings`, akış, keşfet...). Bunları doğrudan `import` etmeyin, yoksa ilk açılışa geri dönerler.
- Arayüz ölçeği `#app` ve kutuların içine `zoom` ile uygulanır, açılır kutunun kendisi ölçeklenmez. `getBoundingClientRect` ve `clientX` ekran pikselidir; `#app` içinde bunlardan stil yazıyorsanız `el.currentCSSZoom` ile bölün.
- Dar ekran sınırı 860 px (`touch.js` `phone()`). Dokunma hedefi en az 40 px, yazı en az 12 px, yazı alanı en az 16 px (küçüğünde iOS sayfayı büyütür).
- **Telefon** (`css/phone.css`, `views/phone.js`): klasik arayüzde altta dört sekme ve onların üstünde ses şeridi durur (`body.docked`, yüksekliği `--dock`); yazarken (`body.kb-on`) ve büyük sahnede (`body.stage-full`) çekilir. Çekmece gezdirir: sunucuya dokunmak kanallarını getirir, kanala dokunmak gider. Kenar çubuğuna eklenen sayfa satırı `pageLinks` içine yazılırsa Sen sekmesinde de çıkar. `popover` ve `menu` telefonda kendiliğinden alttan açılan kutudur; konumunu elle yazmayın. `oncontextmenu` parmakla basılı tutunca da gelir, ayrıca dinleyici gerekmez. Yalnızca üzerine gelince görünen bilgi telefonda görünmez: menüye ya da dokunmaya da koyun. Geri tuşunun kapatması gereken yeni katman `onBack(kapat)` çağırır. Service worker yoktur, eklemeyin: eski sürüm sunar. Denetim `node tests/mobile.cjs`.

## Görsel yön (bağlayıcı; başka bir yerdeki tasarım tarifiyle çelişirse bu geçerlidir)

Sahibi SCORD'un önceki görünümünü şablon olarak istiyor: gece laciverti zemin, indigo vurgu, mor karede kulaklıklı kedi logosu (`static/logo.svg`), solda ray, yanında kenar çubuğu, sağda düz sohbet alanı, 14–18 px köşeli ince kenarlıklı kartlar. Amaç onu tanınır biçimde koruyup daha temiz, tutarlı ve akıcı yapmaktır; farklı bir marka yaratmak değil. Varsayılan tema **`klasik`** (`:root` değerleri). Amber/kehribar yalnızca `gece` temasıdır. Mor-pembe geçiş (`--accent-grad`) sadece ana eylem düğmesinde kullanılır. Maskot logodaki kedidir: koyu lacivert-mor tüy, beyaz kulaklık, nane yeşili minder, beyaz göz, şeftali gülüş; arkadaşları (tekir, van, duman, siyam) aynı ölçülerle `js/art.js` `COATS` içindedir. Demo botlarının yüzü ayrıdır (`scord/botart.py`). Giriş ekranı, gece Boğaz tablosunun (`static/gece.webp`, telefonda `gece-dik.webp`) üstünde tek karttır. Ekran görüntülerini `klasik` ve `gun` temasında kontrol edin.

**Yaşayan tablo:** `css/shell.css` `.tablo` her ekranda tablonun oranındadır, içindeki her katman tablonun yüzdesiyle yerleşir; yeni katman da böyle eklenmelidir. Işık ve su (`art/gece-isik-*.svg`, `art/gece-su-*.svg`) tabloyla aynı 1672×941 uzayındadır, `geceb` teması aynı dosyaları maske olarak kullanır. Kuyruk, arkası onarılmış bir yama (`gece-yama.webp`) ve kesilmiş kuyruktur (`gece-kuyruk.webp`). Tablo değişirse bu altı dosya da yeniden hazırlanmalıdır.

**Simgeler:** `icon-192/512.png`, `icon-maskable-512.png`, `icon-180.png`, `masaustu/simge.png` ve paylaşım kartı `og.jpg` logodan üretilmiştir; logo değişirse hepsi değişir. `app.py` `index` paylaşım kartına sitenin tam adresini yazar ve oturum çerezi yoksa tabloyu önceden ister.

## Botlar ve canlı demo (ürün kuralı, gevşetilmez)

Kullanıcıda `bot: true`, sunucuda `demo: true` ve `bots: n` gelir; `member_count` ve `online` yalnızca insanları sayar.

- **Kişi adı yazan her yer botu belli eder.** Öğe konabiliyorsa adın hemen ardına `ui.js` `botTag(u)`, yalnızca metin konabiliyorsa (ipucu, bildirim başlığı, `option`) `store.js` `named(u)` → "Ada (bot)". Sunucu adı gösteren tanıtım yerlerinde `demoTag(s)`, oyun kartında oyuncunun altında `botTag`, sayıda `crowd(s)` → "1000 bot, 3 üye". Anket altında oylar da ayrılır: "1 kişi, 5 bot oy verdi". Botlar üye sayısına katılmaz, üye panelinde kendi başlıkları vardır.
- Bot profilinde kısa "SCORD botu" satırı ve adın yanında rozet durur; arkadaşlık, özel mesaj, arama ve el sallama sunulmaz (`friendButton` bot için düğme yerine nedenini döndürür).
- Bot mesajı ses, bildirim ya da sekme sayacı üretmez; kişiden bahseder ya da onu yanıtlarsa `notification` ile gelir. Kanal "hepsi" düzeyinde olsa da böyledir.
- Demo sunucusunun okunmamış işareti `.quiet` sınıfıyla kısıktır. Kaçırdıkların yalnızca kişiye yönelik bot mesajlarını sayar, Cevap bekleyenler hiçbirini (`scord/catchup.py`).
- `views/home.js` `demo(liste?)` sunucusu olmayana davet kartıdır; keşfet de kullanır.
- **Yüzler:** `scord/botart.py`. Konuşan karakterin yüzü `CHOSEN` içinde elle seçilir, kalabalığınki karışık bir havuzdan gelir ve baş harfler dışında yinelenmez. Yüz insan çizimi olabilir, rozet bu yüzden hiçbir yerde düşürülemez. Çizimler `botdata/yuzler.mjs` ile üretilir, lisansları `botdata/yuzler-lisans.txt` içindedir: fotoğraf, marka ya da oyun ve film karakteri eklenmez. Çizim değişirse `bots.py` `FACES` sayısı artar, kurulu demo açılışta yenisini alır.

## Sokak: isteğe bağlı ikinci arayüz

Yukarıdaki görsel yön klasik arayüzü bağlar. Sokak onun yerine geçmez: Ayarlar > Görünüm > Arayüz'den, Ctrl+K'dan ya da bir kerelik öneriden seçilir, cihazda durur (`look.js` `arayuz()`, `setArayuz()`), dosyaları (`js/street*.js`, `css/street.css`, `art/cati.svg`) yalnızca seçilince iner. İnmezse klasik açılır.

- **Model:** sunucu bina, kanal pencere, ana sayfa ve özel mesajlar "Evin", kişiler kaldırımda. Oda ekranı kaplar; altta bant ve kaldırım durur. "Sokağa çık" (Alt+G) bütün binaları açar. Yükseklik 900 ve üstünde bant 3, 640 ve üstünde 2, altında ve telefonda 1 sıradır (`html[data-sira]`).
- **Satır yazılmaz, dizilir:** `shell.js` içindeki `serverItems`, `homeItems`, `dmLink`, `favRow` klasik satırı anahtarıyla verir; `street.js` `windows(öğeler)` ses odasındakileri pencerenin içine alır, konuk yüzü ve ekran okuyucu adını ekler. Kanal satırına eklenen özellik iki arayüzde de çıkar. Klasik kenar çubuğuna **yeni bir satır ya da düğme** ekleyen onu bu işlevlerden birine koymalıdır; `tests/street.cjs` iki arayüzün listesini karşılaştırır.
- **Kabuk:** `mountShell(root, düzen)`; düzen `{before, after, draw, open, toggle, destroy}` verir. Sökme ve takma aynı anda olmalıdır: sohbet görünümü bir sonraki mikro görevde hâlâ ayrıksa yıkılır, taslak ve kaydırma gider.
- **Işık:** okunmamış = yalnızca simge camı, bahsetme = bütün pencere. Renk `--isik`, üstündeki yazı `--bg`; karşıtlığı `tests/theme.mjs` her temada denetler. Renk hiçbir zaman tek başına anlatmaz, `labelOf` aynı şeyi sözle söyler. Kimin hangi yazı kanalını okuduğu bilinmez ve ima edilmez.
- **Balkon:** sesteyken başka yere bakınca görüntü varsa sahne solda kalır (1100 piksel ve üstü). Aynı odanın iki sahnesi olmaz: sohbet kendisininkini bıraktıktan sonra takılır, ses odası çizilmeden sökülür. Orada büyütmek odaya götürür.
- **Canlandırma** yalnızca `motion.js` ile ve bir kezliktir; boştayken hiçbir şey oynamaz. Kurallar tema dosyasından sonra gelmeyebilir: karakterli temanın `.side-link`, `.badge`, `.topbar` kurallarını ezen seçici en az onlar kadar özgül yazılır.

## Karakterli temalar

İlk sıradaki `geceb` (Gece Boğazı) giriş ekranının tablosunu kullanır. Yedi rengi `theme.js` `CHARACTERS` içinde, biçimi `css/themes.css` içindeki `[data-char="kimlik"]` kurallarındadır. Dosya ilk açılışta inmez; yazı tipleri ve `static/art` çizimleri de yalnızca kullanan temada iner. Yeni karakterli tema: `CHARACTERS` satırı, `themes.css` bölümü (`.scene`, `.spinner`, `.mini[data-char]`, `--mascot`), `static/art/maskot-<kimlik>.svg`, `sfx.js` `VOICES` satırı; `node tests/theme.mjs` hepsini arar.

- Köşeler `--ctl` (denetim), `--card` (kutu), `--pill` (rozet, hap) değişkenlerinden gelir. Yazı tipi `--char-font`, başlık `--char-display`; kullanıcı Yazı tipi ayarında başka bir şey seçtiyse onunki geçerlidir.
- Zemin çizimi `.scene` içindeki en çok altı `<i>` katmanıdır; `look.js` onu görünen sohbet sütununa oturtur. Kullanıcının kendi görseli ya da seçtiği zemin varsa sahne gösterilmez.
- Çizimin yazı altına gelebilecek en zor rengi `CHARACTERS` satırının beşinci alanına yazılır; test yazı ve soluk yazıyı onun üzerinde de AA (4,5) ister.
- `color-mix` açık tonlarda `oklch` ile pembeye kayar; burada `oklab` kullanın.
- Türkçe harfleri (ğ ş İ) eksik olan yazı tipleri çoktur; eklemeden önce deneyin.

## Hazır çizimler

`static/hazir` altında beş klasör vardır: `zemin`, `avatar`, `sunucu`, `kanal`, `kapak`. Sunucu yalnızca klasörde gerçekten duran dosyaların adresini, o türün alanına kabul eder (`core.READY`, `core.asset(..., ready="tür")`). Yeni çizim: dosyayı klasöre, adını `hazir-veri.js` listesine ekleyin; `tests/hazir.mjs` ikisini karşılaştırır, boyutu ve içeriği denetler. Silinen dosyayı seçmiş kullanıcıda resim boş kalır, bu yüzden dosya silmeyin.

- `gece-bogazi.webp` bir tablodur: gündüz çizimi yoktur, açık temada aynı resim aydınlatılır.
- Öteki zeminlerin iki hâli aynı dosyadadır: düz adres gece, `#gun` gündüz (`#gun:target .sınıf` kuralları). Açık temada gündüz hâli kullanılır.
- Perde elle verilmez: `veilOf` çizimin ölçülmüş en koyu ve en açık renginin üzerinde metin 7, öteki yazılar 4,5 kontrast tutana kadar kalınlaşır. Çizim ya da yumuşatma eğrisi değişince `node tests/hazir_olc.cjs --yaz`.
- Katman kendi başına bir kez boyanır (`will-change`), üstündeki mesajlar değişince yeniden çizilmez. Hareket `css/hazir.css` `[data-move]` kurallarıdır; Performans modunda ve azaltılmış harekette gizlenir, pencere arkadayken durur.

## Eklentiler ve "arkadaşların nerede"

- Liste `views/eklentiler.js` `LIST` (ayar sayfası, açılınca iner), açık olanlar `eklenti` tercihinde (`null` = hiç dokunulmadı, `kanca.js` `SADE` geçerli; `scord/eklentiler.py` `SADE` ile aynı tutulur), seçenekleri `eklentiAyar` içindedir. `acik(id)` sorar, `ac(id, açık)` yazar.
- **Yeni eklenti:** `LIST` satırı; kodu `js/eklenti/<dosya>.js` içinde aynı adlı, söken işlevi döndüren işlev ve `eklentiler.js` `WHERE` satırı. Tek satırlık bir denetimse çekirdekte `acik("id")` yeter. Mesaj menüsü, gönderilen metin, çizilen içerik ve tepkiler için `kanca.js` `hook("menu"|"send"|"content"|"reactions", fn)`. Bilgi paylaşan ya da görünümü örten eklenti satırına `"ozel"` yazılır, "Hepsi" onu açmaz. Saf kısım `eklenti/saf.js`; `node tests/eklenti.mjs` liste, yükleyici, simge ve SADE eşliğini de denetler. Ekranlı deneme `node tests/eklenti.cjs`.
- **Nerede:** `S.places` (sunucudan, izinli ve ortak sunuculu kişiler) `putUser` içinde `activity` olur: ses kanalı > elle yazılan (`typed`) > açık sunucu (`type: "server"`). Görünümler yalnızca `user(id).activity` okur; yer değişince `user_update` yayınlanır. Yazı kanalı hiçbir zaman gönderilmez (`nerede.js`).
- **Silinenin izi:** satır yalnızca açık listededir, içeriği tutmaz; kanal yeniden açılınca ya da bağlantı yenilenince kaybolur. Silinen metni saklayan bir özellik eklenmez.
- **Kilitli kanal** satırı `serverItems` içindeki `lockedRows`; veri `server.locked` ile yalnızca sunucu ayarı açıksa gelir.
- **Özel CSS** `eklenti/css.js`: denetimi `saf.js` `cssProblem` (url, @import, ters bölü yok), deneme kutusu CSS'in ulaşamadığı kendi penceresindedir; Ctrl+Shift+0 ve `/?guvenli=1` kapatır.

## Modüller ve dışa verdikleri

| Dosya | Dışa verilenler |
| --- | --- |
| `art.js` | `scene(ad, boyut?)` → SVG öğesi: giris, bos-kanal, arkadas-yok, akis-bos, bildirim-yok, sunucu-yok, etkinlik-yok, arama-yok, ses-bos, davet, hata, oyun, kutlama · `STICKERS` `[{id,label}]`, `sticker(id, boyut)` · `confetti(el?)` |
| `emoji.js` | `pickEmoji(anchor, {custom=true, side})` → `Promise<string\|null>` (Unicode ya da `:ad:id:`) · `searchEmoji(q)` → `[{value,name}]` · `quickEmojis()` son kullanılanlar |
| `streaks.js` | `streakOf(userId)` → `{count,best,done,mine,theirs,ending}` ya da null, `streakHint(id)`, `flame(id, {label})` → öğe ya da null, `streakSig(id)`. Gün dönünce ve 18.00'de yerel `streak` olayı yayınlar |
| `badges.js` | `badgeArt(id, boyut)`, `badgeName(id)`, `badgeStrip(liste, onopen)`, `badgePage(profil, kendisiMi)`; yeni rozet hem buraya hem `scord/progress.py` `BADGES` sözlüğüne eklenir |
| `views/chat.js` | "channel" görünümü (ses kanalında üstte `voiceStage`); `insertMention(userId)` |
| `views/message.js` | `messageEl(m, {compact, thread})`, mesaj menüsü, seçimden alıntı (`chat:quote`), `lightbox(öğe, git?)`, `pinged(m)` |
| `views/composer.js` | `composer(channel, {threadId})` → `{el, focus, insert, setReply, addFiles, destroy}` |
| `views/format-bar.js` | `formatBar({input, wrap, code, quote, link})` metin seçilince beliren biçim çubuğu (tek öğe) |
| `views/image-edit.js` | `editImage(dosya)` → yeni `File` \| null (`lazy.js` üzerinden): kırp, çiz, gizle. Gizleme pikselleri gerçekten yok eder |
| `views/catchup.js`, `away.js` | `openCatchup(since?)` (`lazy.js` üzerinden); `away.js` uzun aradan ve odak saatinden sonra özeti önerir |
| `views/focus-hours.js` | `focusHours()` (`lazy.js` üzerinden). Durum `store.js`: `focusHour()`, `hushed(kişi, sunucu)`; bildirim ya da ses çıkaran yeni özellik `status === "dnd"` yerine `hushed` sorar |
| `drafts.js` | `readDraft(anahtar)`, `writeDraft(anahtar, metin)`, `clashOf/settle`. Anahtar `kanal` ya da `kanal:konu`. Yerel kopya hemen, sunucu 1,5 sn sonra yazılır; iki cihaz ayrı yazdıysa `draft:clash` ile sorulur |
| `paste.js` | yapıştırılan metni tanır (arayüzsüz, `node tests/paste.mjs`): `codeLang`, `tableOf`, `toMarkdown`, `loneUrl`, `isLong` |
| `gestures.js` | `gestures(liste, {react, reply, can})` çift tık ve sağa kaydırma |
| `favs.js` | `isFav/toggleFav/favItem(anahtar)`; anahtar `k<kanal>` ya da `u<kişi>`, `favs` tercihinde durur |
| `views/games.js` | `gameCard(m)` → öğe; `startGameModal(channelId, opponentId?, ad?)` |
| `views/tables.js` | satranç, tavla ve turnuva kartları (`lazy.js` `tables()` ile, ilk kart görülünce; stil `css/tables.css`): `mount(el, son)` kartı doldurur ve `el.update(m)` verir, kart yeniden kurulmaz; `openGame(mesajId)` büyük pencere; `dragger(kutu, {start, drop})`. Yeni tahta: `{el, update(g, eski, {mine, myTurn, name}), side, say, chip, moves?}` |
| `views/chess.js`, `views/tavla.js`, `views/cup.js` | tahtalar ve turnuva ağacı; kural bilmezler, `meta.legal` içindekini oynatırlar. Tahta renkleri `--accent`'ten türer, taş ve kart renkleri temaya göre değişmez |
| `views/curcuna.js` | Curcuna masası (`party.js` açar; stil `css/curcuna.css`) |
| `views/party.js` | `PARTY` (Çiz Bakalım, Bilgi yarışması), `partyCard(m)`, `openParty({id, channel_id, meta})` oyun penceresi. Yeni topluca oyun: sunucuda `Room` alt sınıfı, burada `{el, update, tick?, listen?, destroy?}` |
| `views/paint.js` | `paintBoard({onops})` → `{canvas, tools, apply(ops), reset(ops), setEditable, destroy}` |
| `decor.js` | koleksiyon süsleri: `dress(avatar, kişi)` (`ui.js` `avatar` kendisi çağırır), `named(kişi)` avatarın yanında durmayan adların `h()` özellikleri, `lookOf`, `bubbleOf`, `cardFx(kimlik)`, `entrance(kutucuk, kişi)`, `loadSheet(ad)` gerekince css indirir. `.avatar + b` ve `.avatar + .grow > b` ad efektini kendiliğinden alır. Süs canlandırması yalnızca üzerine gelince ve `.fx-live` içinde oynar. Yeni parça: `scord/cosmetics.py` `ITEMS` + `css/cosmetics.css` (çerçevede `art/cer-<kimlik>.svg`, yüz 136 birimlik çizimin ortasındaki r=50 daire) |
| `views/quests.js`, `views/collection.js`, `views/recap.js` | "quests" görünümü (`#/gorevler`, `#/koleksiyon`, `#/yilim`), stil `css/quests.css`. `entrance.js` sese giriş efektleri |
| `views/word.js` | "word" görünümü (`#/kelime`, Günün kelimesi) |
| `views/role-panel.js` | `roleCard(m)` → öğe (`update(m)`), `rolePanelModal(serverId, {channelId, message})` |
| `views/discord.js` | `discord(ctx)` sunucu ayarlarının "discord" bölümü (stil `css/discord.css`), `bridgePop(anchor, kanal.discord)` bağlı kanalın başlığındaki açıklama. Discord'dan yazanın rozeti `botTag(u)`, metinde `named(u)` ile gelir; hesabı yoktur (`id` 0), profili açılmaz |
| `views/automod.js` | `automod(ctx)` sunucu ayarlarının "koruma" bölümü |
| `views/moderation.js` | `reportModal(m)`, `reports(ctx)` rapor kuyruğu, `warnModal(serverId, user)`; `REASONS` ve `reasonText(id)` `format.js` içindedir |
| `views/translate.js` | `translateMessage(el)`, `translate(metin, dil)`, `typingPop(anchor, kanalId, onchange)`, `translating(kanalId)`. Metin tarayıcıdan doğrudan Google'a gider; tıklama ve bir kerelik onay olmadan çağırmayın |
| `views/connection.js` | `netChip()` kenar çubuğundaki sunucu pingi satırı ve açıklaması |
| `views/server-backup.js` | `backup(ctx)`, `restoreFile()` |
| `views/site-admin.js`, `views/settings-chat.js` | ayarların "site" ve "sohbet" bölümleri |
| `views/members.js` | `membersPanel(channel)` → `{el, destroy}` |
| `views/profile.js` | `openProfile(userId, anchor?)`, `userMenu(event, userId, serverId?)` |
| `views/home.js` | "home" görünümü: sunucusu ve arkadaşı olmayana karşılama, olana okunmamışlar, seriler, etkinlikler ve seste olanlar |
| `views/friends.js` | "friends" görünümü; `startDM(userIds)`, `newDmModal()` |
| `views/feed.js` | "feed" görünümü: sekmeler (`#/akis/<sekme>`), `#/akis/etiket/<ad>`, `#/akis/kayitlar`, tek gönderi; `postFeed({user} ya da {tab})` sonsuz liste. Gönderiye girip dönünce liste ve yer beş dakika durur |
| `views/post-card.js` | `postCard(p)` → `{el, update, destroy}`, yorum dalları, `quoteCard`, `linkCard`, `shareModal(p, adres)`; `rich(metin, bahsedilenler)` #etiketleri bağlantı yapar |
| `views/feed-compose.js` | `postComposer({quote, link, onsent})`, `composeModal`, `suggest(kutu)` @kişi ve #etiket önerisi. Yazı taslağı cihazda durur |
| `views/feed-tools.js` | `followButton(id, durum)`, `feedSettings()`, sessize alma, rapor, `postReports(kutu)`. Yerel olaylar: `follow {id, following}`, `feed_mute {person?}` |
| `views/gundem.js` | Gündem sekmesi. Dış öğe hiçbir zaman gönderi kartı gibi çizilmez, kaynağının adı hep yazılır |
| `views/inbox.js` | "inbox" görünümü; "Cevap bekleyenler" sekmesi |
| `views/saved.js` | "saved" görünümü (mesajlar, hatırlatıcılar, zamanlanmış); `toggleSaved(m)`, `remindMenu(anchor, m)`, `remindText(ayrıştırılmış, metin)`, `scheduleMenu(anchor, run)`, `askTime({...})`, `openSpot({channel_id,message_id,thread_id,peer})`, `whenText(ms)` |
| `when.js` | `parseWhen("20 dk çay")` → `{at, rest}` \| null (arayüzsüz, `tests/when.mjs`), `atHour(saat, gün)`, `localInput(ms)` |
| `views/gallery.js` | `gallery(kanalId, git)` → `{body, destroy}` medya paneli |
| `views/notify-level.js` | `levelMenu(anchor, id)`, `levels(id)`, `levelValue(id)`, `pickLevel(id, düzey)`. Düzeyin kendisi `store.js`: `levelOf(ch)`, `ownLevel(id)`, `setLevel(id, all\|mentions\|none\|null)`; eski `muted` tercihi `none` sayılır |
| `views/discover.js` | "discover" ve "invite" görünümleri |
| `views/events.js`, `views/leaderboard.js` | "events", "leaderboard" görünümleri |
| `views/server-settings.js` | `openServerSettings(id, bolum?)` (`genel, roller, uyeler, kanallar, emojiler, sesler, raporlar, yasaklar, koruma, discord, kayitlar, istatistik, yedek, tehlike`), `createServerFlow()`, `inviteModal(id)`, `createChannelModal(id, kategori?)`, `channelSettings(kanalId)` |
| `views/server-modals.js` | sunucu kurma, davet, kanal pencereleri (server-settings.js üzerinden dışa verilir); `enterServer(id)`, `uploadImage(file, enUzunKenar)`, `imagePick(...)`, `loadError(e, tekrar)` |
| `views/settings.js` | `openSettings(bolum?)`, `statusModal()` |
| `views/voice.js` | `V` `{channelId, muted, deaf, video, screen, stats}`, `joinVoice(id)`, `leaveVoice()`, `toggleMute/Deaf/Camera/Screen()`, `setUserVolume(userId, yüzde)`, `voiceDock()` → öğe, `voiceStage(channel)` → `{el, destroy}`, `startCall(kanalId)` |
| `music.js` | müzik botunun motoru: `M` `{state, hushed, hidden, trouble}`, `botOf(kanalId)`, `act(eylem, ek)`, `position()`, `mayControl()`, `addText/addItems/addFiles/addPlaylist`. YouTube çerçevesi çalarda sabit durur, taşınırsa baştan yüklenir; en küçük boyu 200×200 pikseldir ve gizliyken çalmaz |
| `sync.js` | ortak çalmanın saati ve sabrı (saf, `node tests/sync.mjs`): `clock.now()` sunucu saati (en hızlı pinglerden), `keeper({near, far})` ne zaman atlanacağı ve çalma hızı. Müzik botu ve birlikte izleme bunu kullanır; konumu tek bir olayın gecikmesinden hesaplamayın, ağ oynadıkça ses atlar. Değişiklikten sonra `node tests/music_sim.cjs` |
| `views/music.js` | `openMusic(bolum?)` çalar (`body` üzerinde, kanal değişince kapanmaz), `botRow`, `botTile`, `playText(q, nereye?)`, `playItems(items)`, `MUSIC_COMMANDS`, `musicCommand(metin)`. Stil `css/music.css` |
| `voice/engine.js` | WebRTC motoru (arayüz içermez). `screen*`/`cam*` tercihleri süren yayına yeniden başlatmadan uygulanır (`reshape`, `tuneVideo`); `V.stats.capture` yakalanan, `V.stats.peers[id].video.{in,out}` gerçekten gelen ve giden boyut, fps, kbps, kodek |
| `voice/tune.js` | ses ve görüntü kararları (saf, `node tests/voice_tune.mjs`): `SIZES`, `SCREEN_FPS`, `videoBitrate(w,h,fps,kamera?)`, `codecOrder(akıcı, donanım)`, `downscale`, `adaptBitrate` (tıkanınca önce görüntü, sonra ses kısılır), `levelGain` (ses dengeleme), `linkAdvice`, `micAdvice`, `echoing`, `howling`, `squeeze`, `genitive("Ayşe")` → "Ayşe'nin" |
| `hotkeys.js` | ayarlanabilir ses kısayolları: `HOTKEYS`, `hotkey(eylem)`, `keysOf(birleşim)`, `comboOf(olay)`, `conflict(birleşim, eylem\|"ptt")` → neden ya da null, `onHotkey(eylem, fn)`, `pressed(olay)`. Yeni genel kısayol eklerken `TAKEN` listesine de yazın |
| `voice/effects.js` | ses değiştirici (saf): `FILTERS`, `effect(ad, hız)` → örnek işlevi. Kapı (`gate.js`) içinde, kendi mikrofonumuza uygulanır; `bas` ve `radyo` süzgeci `gate.js` içindedir |
| `voice/take.js` | kısa kayıtlar: `recordMic(sn)`, `treat(kayıt, filtre?)` gerçek ses yolundan geçirir, `playTake(kayıt, {rate})` yalnızca bende çalar |
| `voice/miccheck.js` | `micCheck({join?})` mikrofon kontrolü penceresi; ilk sunucu kanalına katılmadan bir kez sorulur (`micChecked`), aramada sorulmaz |
| `voice/replay.js`, `voice/ring-worklet.js` | "Ne dedi?": `replayLast()`, `listeners()` odada açık olanlar. Canlı sesin yoluna dokunmaz, izden ikinci bir dal dinler |
| `voice/clip.js`, `voice/webm.js` | klip: `startClip(id)`, `stopClip()`, `takeClip()`, `clipPop(anchor, id)`, `clippers()`. `WebmRing` kaydın son 30 saniyesini bloklar halinde tutar, `cut()` geçerli dosya yazar (saf, `node tests/webm.mjs`). Safari'de yoktur |
| `voice/mini.js` | `toggleMini()` mini pencere (Document Picture-in-Picture, yalnızca Chrome ve Edge; düğmesi `canMini` ile gizlenir). Kendi belgesi vardır: ana sayfanın CSS'i ve simgeleri kopyalanır, `data-tip` ipuçları orada çalışmaz |
| `voice/hints.js` | `V.hint` `{id,icon,text,label,run}`: ses gelmeyen mikrofon, hoparlör yankısı, ötme. Kararlar `tune.js` içindedir |
| `voice/person.js` | `personPanel(anchor, id, sunucu)` kişiye özel panel, `setFor(tercih, id, açık)`, `isFor(tercih, id)` |
| `voice/duck.js` | `ducked()` 0-1 kat, `duckOptions()`: biri konuşurken müzik ve birlikte izleme birlikte kısılır |
| `voice/soundboard.js` | `soundboard(anchor)` pano, `addSound(sunucu\|null, {choose})`, `serverSounds(ctx)` sunucu ayarlarının "sesler" bölümü |
| `voice/share.js` | yayın ve kamera pencereleri `screenDialog(başlat)`, `cameraDialog(başlat)`, ortak seçenekler `screenOptions()`, `cameraOptions()`, yayındayken `screenPop(anchor, başlat)`, ölçümler `measured(id, rol)`, `streamInfo(...)`, başka sayfadayken kendi görüntünün küçük penceresi |
| `voice/picker.js` | yalnızca masaüstü uygulamasında: `sourcePicker({onpick, onstart})` ekran ve pencere ızgarası, `sourcePicker.again()` son kaynak; `deskTip()` Windows tarayıcısına kapatılabilir öneri |
| `voice/board.js`, `voice/board-model.js` | çizim tahtası: `boardView(kanal)` → `{el, destroy}`, `toggleBoard()`, `board` `{open, others}`; `board-model.js` ortak durum (saf, `node tests/board.mjs`) |
| `voice/table.js`, `voice/table-art.js`, `voice/seats.js` | Masa görünümü (`voiceView` tercihi). Kutucukları `stage.js` kurar, masada yerlerini `ready` → `voiceTable(kanal, sahne, kutular)` `{place, show, click, toss, options, destroy}` verir. `table-art.js` sahne çizimleri (`SCENES`, `sceneArt`, `thing`), renkleri `css/table.css` içinde `light-dark(gündüz, gece)`; stil ve çizimler masaya oturunca iner. `seats.js` geometri (saf, `node tests/seats.mjs`): `turnOf`, `from`, `hear`, `fit`. Yeni sahne: `SCENES`, `ART`, `THING`, `table.css` satırı ve `scord/looks.py` `Scene` |
| `direct.js`, `views/direct.js` | doğrudan gönderim: `offer(kanalId, dosya)`, `transfers`; arayüzü `sendDirect(kanalId, dosyalar, sor?)`, `directDock(kanalId)` → `{el, destroy}` |
| `sfx.js` | `play(ad)`: message, dm, mention, join, leave, mute, unmute, deafen, undeafen, stream, streamEnd, friend, friendYes, serverJoin, serverLeave, call, ring, end, error, success; `SOUNDBOARD` `[{id,label,icon}]`, `playSound(id)` |
| `notify.js` | masaüstü bildirimi, ses, sekme başlığındaki sayaç |
| `switcher.js` | Ctrl+K ve kısayollar; `document` üzerinde `scord:switcher` olayını dinler |
| `shell.js` | `topbar(ikon, başlık, ...sağ)`, `openServer(id)`, `serverMenu`, `toggleMuted(id)`, `subline(user)`, `openNav/closeNav` |
| `main.js` | `logout()` |
| `theme.js` | arayüzsüz tema verisi: `THEMES` (css), `PRESETS` (yedi renkli), `CHARACTERS` (karakterli, aşağıya bakın), `contrast`, `problems`, `repair`, `surprise`, `encode/decode` (`<tema:Ad:42 hane>`), `within`. Yeni tema: `PRESETS` dizisine bir satır, sonra `node tests/theme.mjs` |
| `street.js`, `street-view.js` | Sokak arayüzü: `street({root, main, listen})` düzeni, `windows(öğeler)`, `rove(kutu)` ok tuşlarıyla gezme; `streetView(...)` bütün sokak |
| `views/discord-hesap.js` | `discordLine(satır)` Hesabım bölümündeki Discord bağı, `arrived(kod)` Discord'dan dönüşün sonucu |
| `views/door.js` | `door(anchor, kanalId)` Kapıdan yanıtla: odadan çıkmadan özel mesaja yanıt |
| `views/layout-pick.js` | `layoutPicker()` ayarlardaki Arayüz kartları, `offerStreet()` bir kerelik öneri |
| `look.js` | `applyPrefs()` görünüm tercihlerini sayfaya yazar; `activeTheme()`, `allThemes()`, `colorsOf(id)`, `paintTheme(öğe, id)`, `tryColors(renkler\|null)`, `tryTheme(id\|null)` seçmeden gösterir, `loadCharacters()`, `serverTheme()`, `focusMode()/setFocusMode()`. Kimlik ya da davet gösteren öğeye `.secret` sınıfı verin, yayıncı modunda bulanır |
| `together.js` | ilk açılışta inen ince kabuk: `TOGETHER` komutları (artı menüsünde `group: true` ile tek satırın altında toplanır; menüye yeni satır eklemeden önce oraya koyun), `isLate/lateCard(m, fresh)` dosyası sonra inen mesaj kartı (modül `card(öğe, m, fresh)` verir, `öğe.update` yazar), `openAlbums`, `addToAlbum`, `openAmbience`, `ambSlot`. Stil `css/together.css` |
| `views/plan.js`, `plan-model.js` | müsaitlik kartı, boyama tablosu, kurma penceresi; `best(sayılar, saat)` en uygun aralıklar (saf, `node tests/plan.mjs`) |
| `views/capsule.js`, `views/albums.js`, `views/decide.js` | zaman kapsülü; albümler ve slayt; çark ve kura. Çarkın durduğu yer `meta.result` ile bellidir, canlandırma yalnızca oraya varır |
| `views/ambience.js`, `voice/ambience-synth.js` | ortam sesleri: 24 saniyelik dikişsiz döngüler Worker içinde hesaplanır (saf, `node tests/ambience.mjs`). Kendi `AudioContext`'i vardır, son ses susunca kapatılır |
| `voice/ink.js`, `voice/ink-model.js` | yayına çizme, tahtanın veri kanalında `k: "y…"` iletileri. İzleyen yalnızca yayıncıya yollar; izni (`streamDraw`) yayıncı denetler ve dağıtır. Katman `voice:tile {node,id}` olayıyla kutucuğa yerleşir (`node tests/ink.mjs`) |
| `touch.js` | `phone()`, `touchy()`, `onBack(kapat)`, `dragClose(kutu, kapat)`, `swipeDrawer(...)`; basılı tutma ve klavye algılama yüklenince çalışır |
| `views/phone.js` | `phoneDock(listen)` alt çubuk ve ses şeridi, "dms" (`#/mesajlar`) ve "me" (`#/sen`) görünümleri, `install()` ve bir kerelik kurulum önerisi |
| `motion.js` | `animate(öğe, kareler, seçenek)`, `spot(öğe, sözde?)` → yer, `slide(yer, öğe, sözde?)` kayan seçim göstergesi, `flip(() => öğeler, değiştir)` yer değiştiren liste, `burst(kutu, yap)`, `melt(iskelet, kutu, içerik)` iskeletin erimesi, `roll(öğe, sayı, metin?)` değişen sayı, `still()` azaltılmış hareket, `lite()` performans modu |
| `fx.js` | mesaj efektleri: `EFFECTS`, `watchEffect(satır, yeniMi)` ekranda görününce bir kez oynatır (odak yokken bekler, altında 12'den çok yeni mesaj varsa atlar, oynayanlar `scord_fx` içinde), `dress(satır)` etiket, dev boy ve fısıltı örtüsü, `effectCommand`, `wordEffect`; `enterFrom` gidilen yönü `--dx/--dy` olarak yazar |
| `effects.js` | çizim motoru (`lazy.js` `playEffect(ad, satır?)`): tek tuval `.fx-canvas`, tek parçacık havuzu, bitince döngü durur ve tuval kalkar. Yeni efekt: `RUN` içine işlev, `EFFECTS` satırı, sunucuda `messages.Effect` |
| `mascot.js` | `cheer({art, title, text})` kutlama kartı, çizimlerde `.look` grubunun imleci izlemesi, müzik botu çalarken kökte `data-muzik` (kulaklık tempo tutar), "lost" görünümü (`#/bilinmeyen`, silinmiş kanal), sese katılma ve ayrılma, ilk arkadaş ve seviye kutlaması. `art.js` `face(duygu, boyut)` küçük yüz |
| `perf.js` | `liteOn()`, `forgetAuto()`, `isSlow(ortanca, enİyi)`; performans modu (`perfMode`: kapali, oto, acik → kökte `data-lite`), otomatik algılama (kararı `scord_perf_auto` ile cihazda durur), kare ve bellek sayacı (`perfMeter`), arkadayken `body.asleep` |
| `lazy.js` | ağır dosyaları gerektiğinde yükleyen işlevler ve görünümler, `loadFeed()` |
| `views/settings-nav.js` | `NAV`, `SECTIONS` ayar bölümleri |
| `resize.js` | `resizer({key,min,max,label,from,apply,width})` panel genişletme tutamacı |
| `legacy-prefs.js` | `TABLE`: eski localStorage anahtarı → yeni tercih, "ready" ile bir kez taşınır |
| `views/theme-studio.js` | `themeEditor(id?)`, `useTheme(id)`, `shareTheme(anchor, id)`, `importTheme()`, `themeCard(ad, kod)`, `miniTheme(id, renkler?)` |
| `views/theme-picker.js` | `themePicker(seç, kapat)` → `{el, destroy}` ayarlardaki tema seçici (gruplar, arama, favori, rastgele, önizleme, uygulamada dene) |
| `views/hazir.js`, `views/hazir-veri.js` | hazır çizimler (`static/hazir/<tür>`): `pickReady(tür, şimdiki)` → adres ya da null (avatar, sunucu, kanal, kapak), `pickBackdrop({url, dim}, başlık?)` → `{url, dim}`; `dress(kutu, look)` zemin katmanı (çağıran `look.js` `dress`, ilk kullanımda indirir). Liste ve perde hesabı `hazir-veri.js` içindedir (saf, `node tests/hazir.mjs`) |
| `views/server-theme.js` | `serverThemeItem(sunucu)` menü satırı, `serverThemeField(ctx, mini)` yönetici seçimi, `answerServerTheme(evet, id?)`; bir kerelik soruyu kendisi gösterir |
| `views/pulse.js` | `pulse()` ana sayfadaki bağlantı kartı |

Doğrudan gönderim ve tahta stilleri `css/p2p.css` içindedir. Tahtanın kağıdı ve kalem renkleri temaya göre değişmez, herkes aynı resmi görür.

**Uzak sesin yolu:** %100'e kadar doğrudan `<audio>` çalar. WebAudio yolu ölçümde yaklaşık 19 ms ekler, bu yüzden yalnızca yükseltme gerektiğinde (kişi düzeyi %100 üstü ya da ses dengelemenin kısık kişiyi yükseltmesi) kullanılır. Uzak sesi dinleyen yeni özellik çalma yolunu değiştirmez, `heardVoices()` izlerinden ayrı bir dal açar. Masada 3B ses açıkken (`spotOf(kişi)` dolu) her ses bir HRTF `PannerNode`'dan geçer: WebAudio yoluna yaklaşık 6 ms daha ekler, sesi en çok %18 kısar. Kutular görünümünde ya da 3B ses kapalıyken `spotOf` null döner ve doğrudan yol aynen kalır. Uzak iz her durumda (sessiz de olsa) bir `<audio>` öğesine bağlı durmalıdır, yoksa Chrome WebAudio'ya ses akıtmaz. Masaüstü Chrome'da yankı giderme sekmenin bütün çıkışını, WebAudio dahil, örnek alır.

**Fısıltı:** `leanTo(kişi)` mikrofon izini öteki bağlantılardan çeker (`replaceTrack(null)`), yeni gelen bağlantı da izsiz kurulur (`host.hears`). Fısıldanan giderse ya da başka kanala taşınırsak mikrofon kapanır, söz odaya dökülmez.

Yerel olaylar: `arayuz` (arayüz seçimi değişti), `arayuz:ready` (kabuk takıldı), `street` (bütün sokak açıldı ya da kapandı), `voice:lean-lost` (fısıldanan gitti, mikrofon kapandı), `voice:heard` (kişinin sesi, düzeyi ya da izi değişti), `voice:duck` (kat), `voice:hint`, `voice:replay` (açıldı, kapandı; yönetici kapattıysa `"yasak"`), `voice:mini`, `retry` (bağlantı yokken sıradaki deneme `S.retryAt`), `voice:music` (müzik durumu değişti), `music:tick` (konum), `music:upload`, `music:lists`, `direct` (aktarım değişti), `direct:offer`, `direct:done`, `voice:board {from, data|null, gone?}` (tahta kanalı), `voice:board-open`, `voice:stage` (sahne büyüdü ya da küçüldü; `.voice-stage.expanded` sohbeti örterken mesaj görüldü sayılmaz ve bildirimi gelir), `board` (tahta çizimi değişti), `route`, `prefs` (anahtar), `focus-mode`, `perf` (otomatik performans modu açıldı ya da kapandı), `offline`, `members` (sunucu id), `voice:me` (V değişti), `voice:level {userId, speaking}`, `voice:stats`, `seen` (bildirimler okundu), `dms`.

**Masaüstü uygulaması** (`masaustu/`, Electron): siteyi olduğu gibi açar, `window.scordDesktop` köprüsünü ekler: `sources()`, `choose(id, ses)`, `hotkeys({mute, deaf})`, `onHotkey(fn)`, `badge(n)`, `show()`, `settings({tray, autostart})`, `version`, `platform`. Köprü yoksa site tarayıcı yolunu kullanır. Yayın başlatmak için önce `choose`, hemen ardından `getDisplayMedia` çağrılır; ikisi de kullanıcı dokunuşu ister ve seçim tek kullanımlıktır, bu yüzden araya uzun bekleme koymayın. Yeni köprü işlevi eklerken `main.js` içinde `handle(...)` kullanın (köken denetimini yapar) ve gelen değeri doğrulayın. Site eski uygulama sürümleriyle de açılır: yeni işlevi `?.` ile çağırın.
