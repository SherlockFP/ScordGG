# SCORD Windows önizlemesi

Windows x64 ZIP dosyasının tamamını bir klasöre çıkarıp scord.exe dosyasını aç. Windows WebView2 Runtime gerekir. Python ve sunucu paketin içindedir. Derleme imzasızdır.

## Yerel kullanım

Pencere açıkken aynı bilgisayardaki tarayıcıdan http://127.0.0.1:8765 adresine girebilirsin. İlk açılışta Hesap oluştur düğmesini kullan. Başka bir tarayıcı profiliyle ikinci bir test hesabı açabilirsin. Veriler %LOCALAPPDATA%\SCORD\Preview klasöründedir. Pencere kapanınca yerel sunucu da durur.

Bu önizleme internetteki SCORD hesaplarından ayrıdır. Telefon ve arkadaşlarınla kullanmak için kaynak sürümündeki sunucuyu HTTPS ve WebSocket destekli bir adrese yayımla. README içindeki sunucu kurulumunu izle. Paket içindeki portable.py yalnızca yerel deneme içindir. scord.exe --online komutu depodaki mevcut canlı adresi açar. Orada hangi sürüm yayımlanmışsa onu görürsün.

## Discord

Discord ile giriş ilk kullanımda ayrı bir SCORD profili açar. Kullanıcı adına bakarak mevcut bir hesapla birleşmez. Ayarlar → Hesabım bölümünde girişten sonraki ilk beş dakika içinde yerel parola oluşturabilirsin. Hesap silme onayı için bu parola gerekir.

Sunucu ekle → Discord sunucularım ekranında giriş anında üye olduğun en fazla 200 sunucu görünür. Sunucu bağlantısı resmî Discord sayfasına gider. Yeni bir davet için Sunucu ekle alanına discord.gg bağlantısını yapıştır. Mesajlar, üyelik ve sesli görüşmeler Discord tarafından yönetilir. SCORD içinde Discord oturum bilgisi veya erişim anahtarı saklanmaz. Sunucu adları ve kimlikleri ilgili SCORD oturumuyla tutulur. Çıkış o oturumun listesini siler.

### Sunucu işletmecisi için

[Discord Developer Portal](https://discord.com/developers/applications) içinde OAuth2 yönlendirme adresini kaydet. Sunucu ortamında DISCORD_CLIENT_ID, DISCORD_CLIENT_SECRET ve DISCORD_REDIRECT_URI değişkenlerini tanımla. Yerel denemede http://127.0.0.1:8765/api/auth/discord/callback adresini kullan. Canlıda kendi HTTPS alan adının sonuna /api/auth/discord/callback ekle. Gizli anahtarı istemciye, depoya veya dağıtılan pakete ekleme. Yapılandırma yokken giriş düğmesi gizlidir. Kullanılan kapsamlar identify ve guilds. [OAuth2 belgesi](https://docs.discord.com/developers/topics/oauth2)

## Ses, görüntü ve sosyal özellikler

- Yeni profillerde Netlik önceliklidir. Hızlı hareket için Akıcılık seçilebilir. Ekran paylaşımında 300 FPS deneysel bir istektir. Yayın kutusundaki istatistikler seçilen, yakalanan ve gönderilen değerleri ayırır. İşlemci, kodlayıcı, kaynak ve yükleme hızı sonucu sınırlar. Her izleyici ayrı bağlantı kullanır.
- Arkadaşlık bildirimleri açıkken biri seni arkadaşlıktan çıkardığında çevrimiçiysen haber alırsın. Engelleme ve reddedilen istekler için bu uyarı çıkmaz.
- Arkadaşlar listesi paylaşılan ses etkinliğinde erişebildiğin ortak SCORD sunucusunu ve kanalını gösterir. Engellenmiş kişinin sana iletilmiş mesajını Göster ve Tekrar gizle ile yönetebilirsin.
- Ayarlar → Bildirimler → Ses paketi altında varsayılan Klasik sesleri veya isteğe bağlı Pulse paketini seçebilirsin. Pulse, [QuietStack Labs CC0](https://quietstacklabs.itch.io/cc0-game-ui-sfx-starter) efektlerini ilk kullanımda yükler. Yavaş bağlantıda yerleşik senteze döner. Ses panosunda Parazit, Darbe, Tok vuruş, Uçuş ve Şarj bulunur.
- Mikrofon ses algıladığında kendi kutunda yeşil çerçeve, seviye çubukları ve **Konuşuyorsun** görünür. Gösterge yerel ses algısını bildirir. Karşı tarafın sesi duyduğunu doğrulamaz.

## Site yönetimi

Ayarlar → Site yönetimi → Sunucular bölümünden yönetici olarak katıl. Özel mesajlar kapsam dışındadır. SCORD genelinde yasakla bölümüne tam kullanıcı adını yaz, Bul düğmesini kullan, türleri seç ve gerekçe gir. Etkin yasaklar bölümünde her birini ayrı kaldırabilirsin. Kaldırmak eski oturumları yeniden açmaz. Yönetici işlemleri kayda geçer.

IP ve cihaz seçimi için son geçerli oturumun güncel istemciyle açılmış olması gerekir. Bilgi eksikse ilgili seçim kapanır. IP yasağı tek adrese uygulanır. Aynı ağdaki başka kullanıcılar etkilenebilir. SCORD_IP_HEADER yalnız güvenilir vekil sunucunun her istekte yeniden yazdığı bir başlık olmalıdır.

Windows istemcisi Windows SystemIdentification değerini SCORD adresine özgü bir özete dönüştürür. Sunucu IP ve cihaz işaretlerini anahtarlı özet olarak saklar. Ham donanım kimliği sunucuya gönderilmez. Cihaz sinyali istemciye bağlıdır. Tarayıcıda ve eski istemcilerde bulunmayabilir. Tüm erişimi engellemek için hesap yasağı da seçilmelidir.

Yalnız scordgg.onrender.com dağıtımında ilk geçişte mevcut @sherlock hesabının sayısal kimliği sabitlenir. O sırada hesap yoksa gelecekte aynı adı alan birine otomatik yetki verilmez. SCORD_OWNER_ENABLED=0 bu atamayı kapatır. Diğer kurulumlarda mevcut SCORD_ADMINS ayarı geçerlidir. Yerel denemede önce hesabı oluştur, uygulamayı kapat ve PowerShell üzerinden $env:SCORD_ADMINS="sherlock" ayarıyla scord.exe dosyasını yeniden aç.

## Kaynaktan derleme

Windows x64 üzerinde Rust ve WebView2 gerekir. desktop klasöründe cargo build --release --locked çalıştır. GNU araç zincirinde WebView2Loader.dll dosyasının x64 sürümünü exe ile aynı dizine koy. Sunucuyu ayrıca başlatmak için proje kökünde python -m pip install -r requirements.txt ve ardından python -m uvicorn server:app --host 127.0.0.1 --port 8765 çalıştır. Bu durumda scord.exe --local kullan.

Tek tıkla çalışan paket için scord.exe yanına portable.py, scord ve static klasörlerini koy. runtime klasörüne Windows x64 Python 3.13 embeddable sürümünü ve Lib/site-packages altına requirements.txt bağımlılıklarını yerleştir. python313._pth dosyasında python313.zip, nokta, iki nokta ve Lib/site-packages ayrı satırlarda olmalı. Testler için python -m unittest discover, node tests/voice_tune.mjs ve Playwright kuruluysa node tests/discord.cjs ve node tests/e2e.cjs çalıştır. Rust testi desktop içinde cargo test --release ile çalışır.
