# SCORD

[Rust Windows önizlemesi, Discord OAuth2 ve yerel kullanım](docs/SCORD-Windows.md)

Arkadaş grupları için sohbet, ses ve paylaşım uygulaması. FastAPI + SQLite sunucu, derleme gerektirmeyen JavaScript arayüz.

- **Sohbet:** özel mesaj ve gruplar (çevrimdışıyken de ulaşır, görüldü bilgisi), sunucular ve kanallar, konular, yanıtlar, tepkiler, anket, sesli mesaj, dosya, çıkartma, arama; kaydedilenler, hatırlatıcılar, zamanlanmış mesajlar, medya galerisi, sohbete özel bildirim düzeyi
- **Kolaylıklar:** yokken kaçırdıklarının özeti, cevap bekleyen mesajlar, gönderdiğini 5 saniye içinde geri alma, cihazlar arasında eşitlenen taslaklar, süreli odak saati, kod ve Excel tablosu tanıyan yapıştırma, göndermeden önce fotoğrafta kırpma ve gizleme, metin kısayolları (`;adres`), favoriler, "buraya kadar okudum" işareti
- **Hareket:** mesaj efektleri (konfeti, havai fişek, kalpler, biriken kar, farenin patlattığı balonlar, şimşek, fısıltı, çarpma, dev yazı; gönder düğmesine sağ tık, basılı tutma ya da `/efekt`), kutlama sözcükleri, kıpırdayan simgeler, yönlü geçişler, imleci izleyen maskot; yoğunluğu Sade, Normal ya da Coşkulu
- **Ses ve görüntü:** susarken ya da ekrana bakılmazken veri harcamaz, doğrudan kişiden kişiye, kanal başına 256 kbps'e kadar, 360p'den 4K'ya ve 15–300 FPS hedefli ekran paylaşımı (seçimler yayın kesilmeden değişir, gerçek değerler kutucukta yazar), kamera, birlikte YouTube izleme, ses efektleri, canlı ping ve paket kaybı
- **Ses kolaylıkları:** ses dengeleme, kaçırılan lafı tekrar dinleme (Ne dedi?), yayından son 30 saniyelik klip, oyunun üstünde duran mini pencere (Chrome ve Edge), ses değiştirici, mikrofon kontrolü ve sorun ipuçları, kendi ses efektlerin, kişiye özel düzey ve bağlantı özeti, ayarlanabilir kısayollar
- **Masa:** isteyen ses kanalını masa olarak görür. Herkes bir sandalyede oturur, yerini sürükleyerek değiştirir ve oturduğu yönden 3B duyulur (kulaklıkla). Beş sahne: kafe, kamp ateşi, toplantı, uzay, balkon gece. Birine eğilip fısıldayınca mikrofon yalnızca ona gönderilir
- **Müzik botu:** `!çal şarkı`, `!geç`, `!dur`, `!sıra` (`!p`, `!skip`, `!stop` de olur) ya da çaların kendisi: YouTube ve bilgisayardaki ses dosyaları herkeste aynı anda, sürüklenen sıra, tekrar, karıştırma, oylama, DJ modu, çalma listeleri, geçmiş, dosyalarda ekolayzer
- **Kişiden kişiye:** özel sohbette her boyutta dosyayı sunucuya yüklemeden doğrudan gönderme (kopunca kaldığı yerden sürer), ses kanalında ve aramada ortak çizim tahtası
- **Sosyal:** arkadaş bağlantısı, akış (takip, alıntı, anket, etiket, dış kaynaklardan gündem), 24 saatlik hikâyeler, profiller, seviye sıralaması, etkinlikler, sohbet içi oyunlar
- **Oyunlar:** satranç (saatli ya da süresiz, PGN), tavla, Curcuna (2-8 kişilik kart oyunu), XOX, Dörtle, taş kağıt makas, Çiz Bakalım, bilgi yarışması, günün kelimesi; sunucu kanallarında 4-16 kişilik turnuva (`/oyun satranç`)
- **Birlikte:** ortak boş zamanı bulan müsaitlik tablosu (`/musait`), tarihine dek kimsenin göremediği zaman kapsülü (`/kapsul`), slayt gösterili ortak albümler (`/album`), çark ve "kim seçecek?" kurası (`/karar`), tarayıcının ürettiği yağmur, şömine, kafe, tren, deniz sesleri (`/ortam`, istenirse odada herkese), izleyenlerin yayının üstüne çizmesi
- **Oyunlar:** birlikte Çiz Bakalım ve bilgi yarışması, her gün yeni bir Günün Kelimesi, ikili XOX, Dörtle ve taş-kağıt-makas
- **Görevler ve koleksiyon:** her gün üç küçük görev, yıldızla ya da rozetle açılan 24 avatar çerçevesi, ad, profil kartı, sese giriş ve baloncuk süsleri (hepsi ücretsiz, başkalarınınki kapatılabilir), SCORD yılın özeti ve paylaşılabilir görseli
- **Seri ve rozetler:** arkadaşlarla her gün yazışınca uzayan seriler, gerçek olaylardan kazanılan profil rozetleri
- **Sokak arayüzü (isteğe bağlı):** sunucular bina, kanallar pencere; sohbet ekranı kaplar, sokak altta durur, ışığı yanan pencerede okunmamış mesaj vardır. Başka kanala geçince yayın solda kalır, özel mesaja odadan çıkmadan yanıt verilir. Ayarlar > Görünüm > Arayüz'den ya da Ctrl+K ile açılır, tek tıkla klasiğe dönülür
- **Görünüm:** 37 hazır tema (12'si kendi yazı tipi, çizimleri ve sesi olan karakterli tema), üzerine gelince önizleme, favoriler, sunucuya özel tema, tema stüdyosu (kendi renklerin, kodla ya da sohbette paylaşma), sisteme ya da saate göre otomatik tema, arka plan görseli ve hareketli zeminler, balonlu ya da düz sohbet, yazı tipi, ölçek, yüksek kontrast, odak ve yayıncı modu, performans modu (yavaş bilgisayarda kendiliğinden açılır), kare sayacı
- **Discord köprüsü (isteğe bağlı):** kendi Discord botunla bir SCORD kanalını bir Discord kanalına bağlama: iki yönlü mesaj, yanıt, tepki, düzenleme, silme, resimler, konular, Discord'daki kanal listesini alma ([kurulumu](#discord-köprüsü))
- **Eklentiler:** Ayarlar > Eklentiler'de aranabilir 27 anahtar ve özel CSS: silinen mesajın izi, mesaj bağlantısı önizlemesi, klavyeyle yanıt, bağlantı temizleyici, metin kuralları, mercek, alıntı görseli, anahtar sözcük bildirimi, ilişki haberleri ve ötekiler. Kapalı olan indirilmez; "Hepsi" ve "Sade" hazır seçimleri vardır
- **Arkadaşların nerede:** arkadaşının açık sunucusu ve ses kanalı (yalnızca ortak sunucularda), tek tıkla katılma; kimin göreceğini herkes kendisi seçer
- **Emoji ve çıkartma her yerde:** sunucunun emojisi, hareketli emojisi ve çıkartması özel mesajda ve başka sunucuda da görünür
- **Yönetim:** roller ve yetkiler, özel kanallar, üyelerin kendi seçtiği roller, otomatik koruma (kelime, bağlantı, davet, spam), mesaj raporları ve uyarılar, zaman aşımı, atma, yasaklama, süreli davetler, denetim kaydı, istatistik, sunucu yedeği indirme ve yedekten kurma

## Çalıştırma

Windows'ta `run.bat` dosyasına çift tıklayın. Elle (Python 3.10+):

```bash
python -m pip install -r requirements.txt
```

```bash
python -m uvicorn server:app --port 8000
```

Sonra `http://localhost:8000`. Mikrofon ve kamera yalnızca `localhost` ya da **HTTPS** üzerinde çalışır; arkadaşlarınızın internetten bağlanması için HTTPS gerekir.

## Ayarlar (ortam değişkenleri)

| Değişken | Anlamı |
| --- | --- |
| `SCORD_DB`, `SCORD_UPLOADS` | Veritabanı (varsayılan `scord.db`) ve yüklenen dosyalar (`uploads/`). İkisini de yedekleyin. |
| `SCORD_DATABASE_URL` | Kalıcı diski olmayan barındırmada verilerin saklanacağı Postgres adresi (bkz. Render ücretsiz plan) |
| `SCORD_USER_QUOTA_MB` | Kişi başına dosya alanı, varsayılan 1024. Hiçbir yerde kullanılmayan dosyalar bir gün sonra kendiliğinden silinir. |
| `SCORD_TURN_URLS`, `SCORD_TURN_USERNAME`, `SCORD_TURN_CREDENTIAL` | TURN sunucusu. Bazı mobil ve kurumsal ağlarda ses için şarttır. |
| `SCORD_STUN_URLS` | Varsayılan Google STUN yerine kullanılacak adresler |
| `SCORD_YOUTUBE_KEY` | Müzik botunda şarkıyı adıyla aramayı açar. [Google Cloud](https://console.cloud.google.com/apis/library/youtube.googleapis.com) üzerinden "YouTube Data API v3" anahtarı alın (ücretsiz, günde yaklaşık 100 arama). Yoksa bağlantı ve ses dosyası çalar, ad araması yalnızca önceki şarkılara bakar |
| `SCORD_GIPHY_KEY` | GIF aramasını açar; yoksa GIF sekmesi görünmez |
| `SCORD_OWNER_ENABLED` | Yalnız scordgg.onrender.com üzerinde ilk geçişte bulunan @sherlock hesabını kimliğiyle yönetici olarak sabitler. Devre dışı bırakmak için 0 gir. [Yasak türleri ve veri kullanımı](docs/SCORD-Windows.md) |
| `SCORD_ADMINS` | Site yöneticilerinin kullanıcı adları, virgülle ayrılmış. **Önce hesabı açın, sonra yazın:** listedeki adla yeni hesap açılamaz. Ayarlar'da Site yönetimi bölümünü açar; bütün sunuculara girip yönetebilir, özel mesajları göremez. |
| `SCORD_IP_HEADER` | Giriş ve kayıt denemeleri adres başına sınırlıdır. Bir vekil sunucunun arkasındaysanız, istemci adresini **her istekte kendisi yazan** başlığın adı (nginx, Caddy: `X-Forwarded-For`, son adres alınır; Cloudflare: `CF-Connecting-IP`). Render'da kendiliğinden ayarlıdır. Vekil yoksa boş bırakın: istemci bu başlığı uydurabilir. Vekil varken boş kalırsa herkes aynı adresten görünür; sınırlar kimse kilitlenmesin diye on kat gevşer. |
| `SCORD_BOTS` | Canlı demo: üyeleri bot olan üç açık sunucu (bkz. aşağıda). `1` açar, `0` kapatıp siler. Boşsa yalnızca Render'da açıktır. |
| `SCORD_DISCORD_TOKEN` | Discord köprüsünü açar: kendi Discord **botunuzun** anahtarı (bkz. aşağıda). Yoksa Discord ile hiç bağlantı kurulmaz. |
| `SCORD_AI_KEY` | İsteğe bağlı: demo botları gerçek kişilere yapay zekâyla cevap verir ve yeni sohbetler yazar |
| `SCORD_AI_MODEL`, `SCORD_AI_URL`, `SCORD_AI_DAILY` | Gerekmez, sağlayıcı anahtardan tanınır. Elle seçmek için: model, OpenAI uyumlu adres ve günlük en çok çağrı |
| `SCORD_BOT_TOPICS` | `0`: demo botları hava, dizi, tatil ve tarihte bugün için açık kaynaklara sormaz |
| `SCORD_DATABASE_FILE` | Eski sürümün `rooms.json` dosyası |

### Render ücretsiz plan (kalıcı disk yok)

Ücretsiz planda sunucu her uyuduğunda diski silinir. İki yoldan birini seçin.

**Kolay yol: ücretsiz veritabanı (Neon)**

1. [neon.com](https://neon.com) üzerinde GitHub ile giriş yapıp bir proje açın (kart istemez). Bölge olarak Render servisinize yakın olanı seçin.
2. Projede **Connect** düğmesine basıp bağlantı adresini kopyalayın (`postgresql://...`). İçinde parola vardır, kimseyle paylaşmayın.
3. Render → servis → **Environment**: `SCORD_DATABASE_URL` adıyla yapıştırın ve kaydedin.
4. Yeniden yayınlanınca `/healthz` adresinde `"storage":"postgres"` yazmalı.

Uygulama hız için yine yerel kopyadan çalışır, değişiklikleri yaklaşık dakikada bir bu veritabanına kaydeder ve açılışta geri alır. Kimse yokken sorgu atmaz, böylece ücretsiz aylık süre bitmez. Dosyalara toplam 600 MB ayrılır. Render'ın kendi ücretsiz Postgres'i 30 gün sonra silindiği için önerilmez.

**Diğer yol: gizli GitHub deposu**


1. GitHub'da boş ve **private** bir depo açın, örneğin `scord-yedek`.
2. [Fine-grained token](https://github.com/settings/personal-access-tokens/new) oluşturun: Repository access → Only select repositories → bu depo; Permissions → Contents → **Read and write**. Başka izin vermeyin.
3. Render → servis → **Environment**:
   - `SCORD_BACKUP_REPO`: `kullaniciadi/scord-yedek`
   - `SCORD_BACKUP_TOKEN`: oluşturduğunuz anahtar (`github_pat_...`). Kimseyle paylaşmayın.
4. Yeniden yayınlanınca `/healthz` adresinde `"storage":"github"` yazmalı.

Değişiklikler yaklaşık dakikada bir kaydedilir, düzgün kapanışta kayıp olmaz; ani çökmede son dakika gidebilir. Depo herkese açıksa ya da GitHub'a ulaşılamıyorsa site boş açılmaz, sebebini gösterip bekler. Kişi başı dosya alanı bu kipte 100 MB'tır (`SCORD_USER_QUOTA_MB`). Yedek depoyu uygulamanın kod deposuyla aynı yapmayın: her dosya bir commit'tir, Render'ı sürekli yeniden yayınlatır.

### Canlı demo botları

Yeni gelen biri uygulamayı canlı görsün diye üç açık sunucu kurulur: SCORD Meydanı (1000 bot), Oyun Köyü (240) ve Kod ve Kahve (120). Aynı 1000 bottur; hepsinde **BOT** etiketi, sunucularda **Canlı demo** yazar, insan ve bot sayıları ayrı gösterilir. Sorulunca bot olduklarını söylerler. Botlar yalnızca demo sunucusunda açık biri varken konuşur, öbür sunuculara ve özel mesajlara giremez.

- **Sohbet:** yeni geleni ve selam vereni adıyla karşılar, 80'e yakın konuyu (oyun, film, yemek, öneri, şaka, SCORD'da bir şeyin nasıl yapıldığı) anlayıp kendi zevkine göre cevap verir, soru sorar, aynı gün söyleneni hatırlar. Anlamadığında anlamadığını söyler; fotoğraf, ses ve bağlantı açamaz. Söylenenler yalnızca bellekte, yalnızca o gün durur.
- **Oyun:** `/oyun` ile XOX, Dörtle, taş kağıt makas, satranç ve tavlada rakip seçilebilir; herkese açık kurulan oyuna bir dakika içinde kimse gelmezse bir bot oturur. Bota karşı oyunlar rozet, görev ve yıl özeti saymaz.
- **Anket ve tepki:** insanların anketine oy verir, arada kendileri de anket açar.
- **Susturmak:** bir kanala "susun" yazanın mesajlarına yarım saat karışmazlar, o kanalda 15 dakika sohbet açmazlar. "konuşun" geri getirir. Adıyla seslenilen bot yine cevap verir.
- **Gerçek konular:** günde birkaç kez, uyan kanalda ve kaynağıyla: hava ([Open-Meteo](https://open-meteo.com/), CC BY 4.0), dizi takvimi ([TVmaze](https://www.tvmaze.com/api), CC BY-SA), resmî tatil ([Nager.Date](https://date.nager.at/)), tarihte bugün ([Vikipedi](https://tr.wikipedia.org/), CC BY-SA). Anahtar istemez, kişi hakkında bilgi gönderilmez, kaynak kapalıysa konu atlanır. Open-Meteo'nun ücretsiz ucu ticari olmayan siteler içindir; site reklam ya da abonelik içeriyorsa `SCORD_BOT_TOPICS` = `0` yapın.

Render'da hiçbir ayar gerekmez. Yönetmek için Render → servis → **Environment**:

- **Kapatmak:** `SCORD_BOTS` = `0`. Yeniden başlayınca botlar, demo sunucuları ve **oradaki bütün mesajlar** (insanlarınki dahil) silinir, hesaplar durur. Tek bir demo sunucusunu Site yönetimi'nden de silebilirsiniz, geri gelmez.
- **Yapay zekâ (isteğe bağlı, tek değişken):** aşağıdakilerden birinin anahtarını `SCORD_AI_KEY` değerine yapıştırın, gerisi kendiliğinden ayarlanır. **Anahtarı yalnızca Render'daki bu alana yazın;** koda, GitHub'a, sohbete ya da ekran görüntüsüne koymayın.

  | Anahtar | Ücret | Kendiliğinden seçilen | Yazılanlara ne olur |
  | --- | --- | --- | --- |
  | [Groq](https://console.groq.com/keys) (`gsk_...`), önerilen | Ücretsiz, günde yaklaşık 100 istek (Ocak 2027) | `openai/gpt-oss-120b`, günde 90 çağrı | [Varsayılan olarak saklanmaz](https://console.groq.com/docs/your-data); hata ve kötüye kullanım incelemesi için en çok 30 gün ABD'de tutulabilir, panelden kapatılır |
  | [OpenRouter](https://openrouter.ai/keys) (`sk-or-...`) | Ücretsiz modellerde günde 50, dakikada 20 istek | `google/gemma-4-31b-it:free`, günde 45 çağrı | Ücretsiz modeli çalıştıran şirket (şu an Google) yazılanları saklayabilir ve eğitimde kullanabilir |
  | [OpenAI](https://platform.openai.com/api-keys) (`sk-...`) | Ücretli, panelden harcama sınırı koyun | `gpt-6-luna`, günde 200 çağrı | [Eğitimde kullanılmaz](https://developers.openai.com/api/docs/guides/your-data); kötüye kullanım kayıtları en çok 30 gün tutulur |

  Demo kanallarında yazılan son 15 satır, görünen adlar ve kişinin o gün botlara söylediği kısa cevaplar bu sağlayıcıya gönderilir; bu, sunucuların `hakkında` kanalında yazar. Özel mesajlar ve öbür sunucular hiç gönderilmez. Selam, teşekkür, uygulama soruları ve "bot musun" hazır sözle yanıtlanır, hak harcamaz. Sınır dolunca (429) sağlayıcının istediği kadar beklenir.
  Google Gemini anahtarı bilerek kendiliğinden tanınmaz: ücretsiz kullanımda yazılanlar eğitime ve insan incelemesine girer, 18 yaş altının kullanabileceği uygulamalara ve Avrupa'ya kapalıdır. Tanınmayan anahtar, `SCORD_AI_URL` verilmedikçe hiçbir yere gönderilmez.
- Anahtar yoksa ya da günlük hak biterse hazır sohbetler ve yanıtlar kullanılır. Hazır sohbetler akşam temposunda Meydan'da yaklaşık 5, Oyun Köyü ve Kod ve Kahve'de yaklaşık 2 saat izlenince biter; sonra en eskisinden başlayarak yinelenir.

GitHub yedeği bot sohbeti için sürekli çalışmaz: yalnızca botlar konuştuysa en çok saatte bir ve düzgün kapanırken kaydedilir, insanların yazdıkları eskisi gibi kaydedilir.

### Discord köprüsü

Bir SCORD kanalında yazılanlar bir Discord kanalında, oradakiler SCORD'da görünür. Discord'un izin verdiği yolla, yani kendi botunuzla çalışır. SCORD'a Discord hesabıyla girilmez: kişisel hesabı başka bir programla kullanmak Discord kurallarına aykırıdır ve hesabı kapattırır.

**Bir kez, siteyi işleten yapar (yaklaşık 5 dakika):**

1. [discord.com/developers/applications](https://discord.com/developers/applications) adresine Discord hesabınızla girin, sağ üstte **New Application** deyin, ad yazın (örneğin `SCORD Köprü`), **Create**.
2. Soldan **Bot** bölümünü açın. **Message Content Intent** anahtarını açıp **Save Changes** deyin. Bu kapalıysa bot bağlanamaz. (10.000 kişiden fazlasına ulaşan botlarda Discord ayrıca onay ister.)
3. Aynı sayfada **Reset Token** deyip çıkan anahtarı kopyalayın. Bu anahtar botun parolasıdır: **yalnızca Render'a yazın;** koda, GitHub'a, sohbete ya da ekran görüntüsüne koymayın. Sızarsa yine Reset Token ile yenileyin.
4. Botu sizden başkası sunucusuna ekleyemesin isterseniz önce **Installation** bölümünde Install Link'i **None** yapın, sonra **Bot** bölümünde **Public Bot** anahtarını kapatın.
5. Render → servis → **Environment** → **Add Environment Variable**: ad `SCORD_DISCORD_TOKEN`, değer kopyaladığınız anahtar. **Save Changes** deyin, site yeniden açılır.

**Her kanal için, SCORD sunucusunu yöneten yapar:**

6. SCORD'da sunucu adına basın → **Sunucu ayarları** → **Discord köprüsü**. Üstte "Bot Discord'a bağlı" yazmalı.
7. **Botu davet et** deyin, açılan Discord sayfasında sunucunuzu seçip onaylayın. Yalnızca dört izin istenir: kanalları görmek, mesaj geçmişini okumak, tepki eklemek, webhook'ları yönetmek.
8. SCORD kanalını seçip **Kod al**, sonra **Kopyala** deyin.
9. Discord'da bağlanacak kanala kodu yapıştırın (`/scord` yazınca komut çıkar, `kod` kutusuna kodu yazın) ve gönderin. Orada Kanalları Yönet ya da Webhook'ları Yönet yetkiniz olmalı. Kod 10 dakika geçerlidir. Komut görünmüyorsa Discord'u yenileyin.

Bağlanınca iki kanala da haber yazılır ve Discord'daki son 30 mesaj gelir. Aynı sayfadan duraklatabilir ya da kaldırabilirsiniz; Discord'daki yetkili de `/scord kod:kapat` ile kapatabilir. **Kanalları göster** düğmesi Discord'daki herkese açık kanalları kategorileriyle SCORD'da oluşturur, mesajlarını taşımaz.

Bilmeniz gerekenler:

- Bağlı kanala yazan herkesin adı, profil resmi ve yazdığı karşı tarafta görünür. SCORD'da başlıktaki **DISCORD** rozeti bunu söyler. Özel bir kanalı bağlarsanız içindekileri Discord'daki kanalı gören herkes okur.
- Bahsetmeler karşı tarafta yalnızca ad olarak görünür, kimseye bildirim gitmez.
- Silme, yazıldığı yerden işler: Discord'da silinen Discord mesajı SCORD'dan, SCORD'da silinen SCORD mesajı Discord'dan kalkar. Karşı tarafın yetkilisi yalnızca kendi tarafındaki kopyayı siler.
- Resim ve dosyalar SCORD'a kopyalanmaz, Discord'dan açılır. Köprü kaldırılınca ya da mesaj Discord'da silinince açılmaz olur.
- Render ücretsiz planda site uyurken köprü de uyur. Uyanınca Discord'daki son 100 mesaja bakılıp kaçanlar yazıldıkları saatle eklenir; bu sırada konuların içine yazılanlar gelmez.
- Discord'un sınırı 2000 karakterdir; uzun mesajın devamı SCORD'da okunur. Oyun, kapsül, plan gibi kartlar Discord'a gitmez.
- Discord ses kanallarına SCORD'dan girilemez, yalnızca yazılar taşınır.

### Ücretli barındırma

**Render gibi servislerde kalıcı disk bağlayın** ve `SCORD_DB` ile `SCORD_UPLOADS` değerlerini o diske verin; yoksa her yeniden başlatmada hesaplar ve mesajlar silinir. Tek süreç çalıştırın (`--workers` kullanmayın).

## Eski sürümden geçiş

İlk açılışta `rooms.json` içeri aktarılır, dosyaya dokunulmaz. Eski ad ve parolanızla kayıt olursanız sunucularınız ve mesajlarınız hesabınıza bağlanır. Yalnızca bu hesaplarda parola 8 karakterden kısa olabilir; girdikten sonra değiştirin. Eski kimlikler zayıf olduğu için bunu herkese açmadan önce yapın. Tarayıcıda duran eski özel mesajlar aktarılmaz.

## Masaüstü uygulaması (Windows)

`masaustu/` klasöründeki küçük Electron uygulaması canlı siteyi açar ve tarayıcının yapamadığı iki şeyi yapar: yayın kaynağı SCORD'un kendi penceresinde seçilir, ekran Windows 11'de 60 kareyle sınırlı olmayan yoldan (DXGI) yakalanır. Ayrıca mikrofon ve sağırlaştırma tuşları oyun öndeyken de çalışır, saatin yanına küçülür, Türkçe yazım denetimi yapar.

**Kurulum:** [son sürümden](https://github.com/SherlockFP/ScordGG/releases/latest) `SCORD-Kurulum` (kurulum) ya da `SCORD-Tasinabilir` (tek dosya) indirilir. Uygulama imzasızdır, Windows SmartScreen "bilgisayarınızı korudu" diye uyarır: *Ek bilgi*, sonra *Yine de çalıştır*.

**Derleme:** `cd masaustu && npm ci && npm start` denemek için; `npm run paket` Windows'ta iki dosyayı da üretir. GitHub'da Actions, "Masaüstü uygulaması", *Run workflow* aynı işi yapıp sürüm sayfasına ekler. Yeni sürümde önce `package.json` ve `package-lock.json` içindeki sürüm artırılır (`npm version 1.0.1 --no-git-tag-version`). Denemeler: `npm test`, uçtan uca için `uctan.cjs` başındaki komut.

**Adres:** başka bir sunucu için `SCORD_ADRES` ortam değişkeni ya da `%APPDATA%\SCORD\masaustu.json` içinde `"adres": "https://..."`.

**Sürüm:** Electron 43'te (Chromium 150) bilerek kalınır. Ekranı WGC yerine DXGI ile yakalatan `AllowWgcScreenCapturer` seçeneği Chromium 151'de kaldırıldı, yani Electron 44 ve sonrasında 60 kare sınırı geri gelir. Bedeli: **Electron 43'ün güvenlik desteği 5 Ocak 2027'de biter.** Uygulama yalnızca tek siteyi, korumalı alanda açar, bu riski azaltır ama sıfırlamaz. Güvenlik öne geçerse `package.json` içindeki iki sürüm numarası yükseltilir; kaynak seçici yine çalışır, yalnızca 60 kare üstü kaybolur.

**Uygulamanın sınırları:** 60 kare üstü için *pencere değil ekran* paylaşılmalı, Windows tek pencereyi her sürümde WGC ile yaklaşık 60 karede verir. Kare hızı monitörün yenileme hızını ve ekran kartının kodlama gücünü geçemez; Chromium bir karenin yakalanmasına sürenin en çok yarısını ayırır, bunu değiştiren bir seçenek yoktur. Paylaşılan ses bilgisayarın bütün sesidir (SCORD'un kendi sesi hariç). Bas konuş tuşu uygulama arkadayken çalışmaz. Kendini güncellemez, yeni sürüm elle indirilir.

## Sınırlar

- Chrome'un yeni sürümleri Windows 11'de (24H2 ve sonrası) ekranı en çok 60 karede yakalar. Masaüstü uygulaması bu sınırı aşmayı dener. Fazlası için yayın penceresinde kaynak olarak OBS Sanal Kamera seçilebilir; bu kaynaktan ses gelmez.
- Ses ve görüntü kişiden kişiye gider: gecikme düşüktür, ama yaklaşık 8 kişiden (kamerayla daha azından) sonra bağlantıyı zorlar.
- Doğrudan dosya gönderimi için iki kişinin de açık olması ve ağlarının doğrudan bağlantıya izin vermesi gerekir (TURN bilerek kullanılmaz). Chrome ve Edge masaüstünde doğrudan diske yazar; diğer tarayıcılar en çok 512 MB alabilir.
- Mesajlar sunucuda şifresiz durur; sunucuyu işleten okuyabilir. Ses ve görüntü WebRTC ile şifrelidir.
- E-posta ile parola kurtarma yoktur.

## Geliştirme

Protokol [docs/API.md](docs/API.md), arayüz [docs/ARAYUZ.md](docs/ARAYUZ.md).

```bash
python -m pip install httpx && python -m unittest discover -s tests -t .
```

```bash
node tests/voice_tune.mjs && node tests/board.mjs && node tests/theme.mjs
```

```bash
node tests/when.mjs && node tests/motion.mjs && node tests/paste.mjs && node tests/webm.mjs && node tests/sync.mjs
```

```bash
node tests/plan.mjs && node tests/ink.mjs && node tests/ambience.mjs
```

```bash
node tests/e2e.cjs && node tests/comfort.cjs && node tests/together.cjs && node tests/effects.cjs
node tests/e2e.cjs && node tests/comfort.cjs && node tests/music_sim.cjs && node tests/street.cjs && node tests/mobile.cjs && node tests/akis.cjs && node tests/bridge.cjs
```

Hız ölçümü (ağır örnek veri, yavaşlatılmış işlemci):

```bash
node tests/perf.cjs
```

Simgeler [Lucide](https://lucide.dev) (ISC), yazı tipleri Onest, Bricolage Grotesque ve karakterli temalarınki (OFL, metinleri `static/fonts/OFL-*.txt`). Tema çizimleri (`static/art`) bu proje için çizildi. Demo botlarının yüzleri Open Peeps, Notionists, Lorelei ve DiceBear (CC0), nesne ve emojileri Fluent Emoji (MIT); bağlantılar ve lisans metni `scord/botdata/yuzler-lisans.txt` içinde.
