# SCORD

Arkadaş grupları için sohbet, ses ve paylaşım uygulaması. FastAPI + SQLite sunucu, derleme gerektirmeyen JavaScript arayüz.

- **Sohbet:** özel mesaj ve gruplar (çevrimdışıyken de ulaşır, görüldü bilgisi), sunucular ve kanallar, konular, yanıtlar, tepkiler, anket, sesli mesaj, dosya, çıkartma, arama; kaydedilenler, hatırlatıcılar, zamanlanmış mesajlar, medya galerisi, sohbete özel bildirim düzeyi
- **Ses ve görüntü:** susarken ya da ekrana bakılmazken veri harcamaz, doğrudan kişiden kişiye, kanal başına 256 kbps'e kadar, ekran paylaşımı, kamera, birlikte YouTube izleme, ses efektleri, canlı ping ve paket kaybı
- **Kişiden kişiye:** özel sohbette her boyutta dosyayı sunucuya yüklemeden doğrudan gönderme (kopunca kaldığı yerden sürer), ses kanalında ve aramada ortak çizim tahtası
- **Sosyal:** arkadaş bağlantısı, akış, 24 saatlik hikâyeler, profiller, seviye sıralaması, etkinlikler, sohbet içi oyunlar
- **Oyunlar:** birlikte Çiz Bakalım ve bilgi yarışması, her gün yeni bir Günün Kelimesi, ikili XOX, Dörtle ve taş-kağıt-makas
- **Seri ve rozetler:** arkadaşlarla her gün yazışınca uzayan seriler, gerçek olaylardan kazanılan profil rozetleri
- **Yönetim:** roller ve yetkiler, özel kanallar, üyelerin kendi seçtiği roller, otomatik koruma (kelime, bağlantı, davet, spam), zaman aşımı, atma, yasaklama, denetim kaydı, istatistik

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
| `SCORD_USER_QUOTA_MB` | Kişi başına dosya alanı, varsayılan 1024. Hiçbir yerde kullanılmayan dosyalar bir gün sonra kendiliğinden silinir. |
| `SCORD_TURN_URLS`, `SCORD_TURN_USERNAME`, `SCORD_TURN_CREDENTIAL` | TURN sunucusu. Bazı mobil ve kurumsal ağlarda ses için şarttır. |
| `SCORD_STUN_URLS` | Varsayılan Google STUN yerine kullanılacak adresler |
| `SCORD_GIPHY_KEY` | GIF aramasını açar; yoksa GIF sekmesi görünmez |
| `SCORD_IP_HEADER` | Giriş ve kayıt denemeleri adres başına sınırlıdır. Bir vekil sunucunun arkasındaysanız, istemci adresini **her istekte kendisi yazan** başlığın adı (nginx, Caddy: `X-Forwarded-For`, son adres alınır; Cloudflare: `CF-Connecting-IP`). Render'da kendiliğinden ayarlıdır. Vekil yoksa boş bırakın: istemci bu başlığı uydurabilir. Vekil varken boş kalırsa herkes aynı adresten görünür; sınırlar kimse kilitlenmesin diye on kat gevşer. |
| `SCORD_DATABASE_FILE` | Eski sürümün `rooms.json` dosyası |

### Render ücretsiz plan (kalıcı disk yok)

Ücretsiz planda sunucu her uyuduğunda diski silinir. Verileri ücretsiz bir Supabase projesine yedekletin:

1. [supabase.com](https://supabase.com) üzerinde bir proje açın.
2. Render → servis → **Environment** bölümüne iki değer ekleyin:
   - `SCORD_BACKUP_URL`: projenin adresi (`https://....supabase.co`)
   - `SCORD_BACKUP_KEY`: Settings → API Keys altındaki gizli anahtar (`sb_secret_...` ya da `service_role`). Kimseyle paylaşmayın.
3. Yeniden yayınlanınca `/healthz` adresinde `"storage":"supabase"` yazmalı.

Klasör ve tablo açmanız gerekmez. Değişiklikler yaklaşık 10 saniyede bir kaydedilir, düzgün kapanışta kayıp olmaz; ani çökmede son saniyeler gidebilir. Supabase'e ulaşılamıyorsa site boş açılmaz, sebebini gösterip bekler. Kişi başı dosya alanı bu kipte 100 MB'tır (`SCORD_USER_QUOTA_MB`).

### Ücretli barındırma

**Render gibi servislerde kalıcı disk bağlayın** ve `SCORD_DB` ile `SCORD_UPLOADS` değerlerini o diske verin; yoksa her yeniden başlatmada hesaplar ve mesajlar silinir. Tek süreç çalıştırın (`--workers` kullanmayın).

## Eski sürümden geçiş

İlk açılışta `rooms.json` içeri aktarılır, dosyaya dokunulmaz. Eski ad ve parolanızla kayıt olursanız sunucularınız ve mesajlarınız hesabınıza bağlanır. Yalnızca bu hesaplarda parola 8 karakterden kısa olabilir; girdikten sonra değiştirin. Eski kimlikler zayıf olduğu için bunu herkese açmadan önce yapın. Tarayıcıda duran eski özel mesajlar aktarılmaz.

## Sınırlar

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
node tests/voice_tune.mjs && node tests/board.mjs
```

```bash
node tests/when.mjs
```

```bash
node tests/e2e.cjs
```

Simgeler [Lucide](https://lucide.dev) (ISC), yazı tipleri Onest ve Bricolage Grotesque (OFL).
