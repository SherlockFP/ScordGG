# Arayüz yapısı

Derleme adımı yok: `static/js` içindeki ES modülleri doğrudan yüklenir. `scord/assets.py` sayfaya bunları sürümlü adresle (`/v/<sürüm>/...`, süresiz önbellek) yazar ve CSS dosyalarını birleştirir; dosya değişince sürüm de değişir. Bu yüzden modülden başka dosyaya `/static/...` yerine `new URL("...", import.meta.url)` ile ulaşın. Kütüphane eklenmez.

- `store.js` tek durum `S`, `on/emit`, yetki ve görünen ad yardımcıları, tercihler (`pref/setPref/DEFAULTS`). `socket.js` sunucu olaylarını **önce** `S`'ye işler, sonra aynı adla yayınlar; görünümler `on("message", ...)` ile dinler ve yalnızca kendi DOM'unu günceller.
- `ui.js` öğe kurma `h("div.sınıf", props, ...çocuk)`, `icon`, `button`, `iconButton`, `avatar`, `modal`, `confirmBox`, `promptBox`, `menu`, `popover`, `toast`, `busy`, `oops`, form parçaları, zaman. `format.js` mesaj metni. `api.js` HTTP. `router.js` görünümler: `registerView(ad, (el, route) => temizlik)`.
- `keyed.js` `keyed(kutu)` anahtarlı liste eşitleme, `batch(fn)` olay toplama. `views/stories.js` hikâye tepsisi, izleyici (`openStory(id)`) ve oluşturucu. `innerHTML` kullanılmaz (XSS). Zamanlayıcı ve dinleyiciler temizlik fonksiyonunda kaldırılır. Metin Türkçedir, cümle düzeninde yazılır.
- Renk, köşe, hareket süresi `css/base.css` değişkenlerinden gelir; süreler `calc(.2s * var(--speed))` ile yazılır (azaltılmış hareket böyle çalışır). Temaların hepsinde (açık tema `gun` dahil) okunur olmalı.
- Arayüz ölçeği `#app` ve kutuların içine `zoom` ile uygulanır, açılır kutunun kendisi ölçeklenmez. `getBoundingClientRect` ve `clientX` ekran pikselidir; `#app` içinde bunlardan stil yazıyorsanız `el.currentCSSZoom` ile bölün.
- Dar ekran sınırı 860 px. Dokunma hedefi en az 38 px.

## Görsel yön (bağlayıcı; başka bir yerdeki tasarım tarifiyle çelişirse bu geçerlidir)

Sahibi SCORD'un önceki görünümünü şablon olarak istiyor: gece laciverti zemin, indigo vurgu, mor yuvarlak maskeli logo (`static/logo.svg`), solda ray, yanında kenar çubuğu, sağda düz sohbet alanı, 14–18 px köşeli ince kenarlıklı kartlar. Amaç onu tanınır biçimde koruyup daha temiz, tutarlı ve akıcı yapmaktır; farklı bir marka yaratmak değil. Varsayılan tema **`klasik`** (`:root` değerleri). Amber/kehribar yalnızca `gece` temasıdır. Mor-pembe geçiş (`--accent-grad`) sadece ana eylem düğmesinde kullanılır. Maskot: mor yuvarlak gövde, beyaz göz maskesi, koyu gözler. Giriş ekranı ortada tek karttır. Ekran görüntülerini `klasik` ve `gun` temasında kontrol edin.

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
| `views/games.js` | `gameCard(m)` → öğe; `startGameModal(channelId, opponentId?, ad?)` |
| `views/party.js` | `PARTY` (Çiz Bakalım, Bilgi yarışması), `partyCard(m)`, `openParty({id, channel_id, meta})` oyun penceresi. Yeni topluca oyun: sunucuda `Room` alt sınıfı, burada `{el, update, tick?, listen?, destroy?}` |
| `views/paint.js` | `paintBoard({onops})` → `{canvas, tools, apply(ops), reset(ops), setEditable, destroy}` |
| `views/word.js` | "word" görünümü (`#/kelime`, Günün kelimesi) |
| `views/role-panel.js` | `roleCard(m)` → öğe (`update(m)`), `rolePanelModal(serverId, {channelId, message})` |
| `views/automod.js` | `automod(ctx)` sunucu ayarlarının "koruma" bölümü |
| `views/moderation.js` | `reportModal(m)`, `reports(ctx)` rapor kuyruğu, `warnModal(serverId, user)`, `reasonText(id)` |
| `views/translate.js` | `translateMessage(el)`, `translate(metin, dil)`, `typingPop(anchor, kanalId, onchange)`, `translating(kanalId)`. Metin tarayıcıdan doğrudan Google'a gider; tıklama ve bir kerelik onay olmadan çağırmayın |
| `views/connection.js` | `netChip()` kenar çubuğundaki sunucu pingi satırı ve açıklaması |
| `views/server-backup.js` | `backup(ctx)`, `restoreFile()` |
| `views/site-admin.js`, `views/settings-chat.js` | ayarların "site" ve "sohbet" bölümleri |
| `views/members.js` | `membersPanel(channel)` → `{el, destroy}` |
| `views/profile.js` | `openProfile(userId, anchor?)`, `userMenu(event, userId, serverId?)` |
| `views/home.js` | "home" görünümü: sunucusu ve arkadaşı olmayana karşılama, olana okunmamışlar, seriler, etkinlikler ve seste olanlar |
| `views/friends.js` | "friends" görünümü; `startDM(userIds)`, `newDmModal()` |
| `views/feed.js` | "feed" görünümü (akış + hikâyeler) |
| `views/inbox.js` | "inbox" görünümü |
| `views/saved.js` | "saved" görünümü (mesajlar, hatırlatıcılar, zamanlanmış); `toggleSaved(m)`, `remindMenu(anchor, m)`, `remindText(ayrıştırılmış, metin)`, `scheduleMenu(anchor, run)`, `askTime({...})`, `openSpot({channel_id,message_id,thread_id,peer})`, `whenText(ms)` |
| `when.js` | `parseWhen("20 dk çay")` → `{at, rest}` \| null (arayüzsüz, `tests/when.mjs`), `atHour(saat, gün)`, `localInput(ms)` |
| `views/gallery.js` | `gallery(kanalId, git)` → `{body, destroy}` medya paneli |
| `views/notify-level.js` | `levelMenu(anchor, id)`, `levels(id)`, `levelValue(id)`, `pickLevel(id, düzey)`. Düzeyin kendisi `store.js`: `levelOf(ch)`, `ownLevel(id)`, `setLevel(id, all\|mentions\|none\|null)`; eski `muted` tercihi `none` sayılır |
| `views/discover.js` | "discover" ve "invite" görünümleri |
| `views/events.js`, `views/leaderboard.js` | "events", "leaderboard" görünümleri |
| `views/server-settings.js` | `openServerSettings(id, bolum?)` (`genel, roller, uyeler, kanallar, emojiler, raporlar, yasaklar, koruma, kayitlar, istatistik, yedek, tehlike`), `createServerFlow()`, `inviteModal(id)`, `createChannelModal(id, kategori?)`, `channelSettings(kanalId)` |
| `views/server-modals.js` | sunucu kurma, davet, kanal pencereleri (server-settings.js üzerinden dışa verilir); `enterServer(id)`, `uploadImage(file, enUzunKenar)`, `imagePick(...)`, `loadError(e, tekrar)` |
| `views/settings.js` | `openSettings(bolum?)`, `statusModal()` |
| `views/voice.js` | `V` `{channelId, muted, deaf, video, screen, stats}`, `joinVoice(id)`, `leaveVoice()`, `toggleMute/Deaf/Camera/Screen()`, `setUserVolume(userId, yüzde)`, `voiceDock()` → öğe, `voiceStage(channel)` → `{el, destroy}`, `startCall(kanalId)` |
| `music.js` | müzik botunun motoru: `M` `{state, hushed, hidden, trouble}`, `botOf(kanalId)`, `act(eylem, ek)`, `position()`, `mayControl()`, `addText/addItems/addFiles/addPlaylist`. YouTube çerçevesi çalarda sabit durur, taşınırsa baştan yüklenir; en küçük boyu 200×200 pikseldir ve gizliyken çalmaz |
| `views/music.js` | `openMusic(bolum?)` çalar (`body` üzerinde, kanal değişince kapanmaz), `botRow`, `botTile`, `playText(q, nereye?)`, `playItems(items)`, `MUSIC_COMMANDS`, `musicCommand(metin)`. Stil `css/music.css` |
| `voice/engine.js` | WebRTC motoru (arayüz içermez). `screen*`/`cam*` tercihleri süren yayına yeniden başlatmadan uygulanır (`reshape`, `tuneVideo`); `V.stats.capture` yakalanan, `V.stats.peers[id].video.{in,out}` gerçekten gelen ve giden boyut, fps, kbps, kodek |
| `voice/tune.js` | ses ve görüntü kararları (saf, `node tests/voice_tune.mjs`): `SIZES`, `SCREEN_FPS`, `videoBitrate(w,h,fps,kamera?)`, `codecOrder(akıcı, donanım)`, `downscale`, `adaptBitrate` (tıkanınca önce görüntü, sonra ses kısılır) |
| `voice/share.js` | yayın ve kamera pencereleri `screenDialog(başlat)`, `cameraDialog(başlat)`, ortak seçenekler `screenOptions()`, `cameraOptions()`, yayındayken `screenPop(anchor, başlat)`, ölçümler `measured(id, rol)`, `streamInfo(...)`, başka sayfadayken kendi görüntünün küçük penceresi |
| `voice/board.js`, `voice/board-model.js` | çizim tahtası: `boardView(kanal)` → `{el, destroy}`, `toggleBoard()`, `board` `{open, others}`; `board-model.js` ortak durum (saf, `node tests/board.mjs`) |
| `direct.js`, `views/direct.js` | doğrudan gönderim: `offer(kanalId, dosya)`, `transfers`; arayüzü `sendDirect(kanalId, dosyalar, sor?)`, `directDock(kanalId)` → `{el, destroy}` |
| `sfx.js` | `play(ad)`: message, dm, mention, join, leave, mute, unmute, deafen, undeafen, stream, streamEnd, friend, friendYes, serverJoin, serverLeave, call, ring, end, error, success; `SOUNDBOARD` `[{id,label,icon}]`, `playSound(id)` |
| `notify.js` | masaüstü bildirimi, ses, sekme başlığındaki sayaç |
| `switcher.js` | Ctrl+K ve kısayollar; `document` üzerinde `scord:switcher` olayını dinler |
| `shell.js` | `topbar(ikon, başlık, ...sağ)`, `openServer(id)`, `serverMenu`, `toggleMuted(id)`, `subline(user)`, `openNav/closeNav` |
| `main.js` | `logout()` |
| `theme.js` | arayüzsüz tema verisi: `THEMES` (css), `PRESETS` (yedi renkli), `contrast`, `problems`, `repair`, `surprise`, `encode/decode` (`<tema:Ad:42 hane>`), `within`. Yeni tema: `PRESETS` dizisine bir satır, sonra `node tests/theme.mjs` |
| `look.js` | `applyPrefs()` görünüm tercihlerini sayfaya yazar; `activeTheme()`, `allThemes()`, `colorsOf(id)`, `paintTheme(öğe, id)`, `tryColors(renkler\|null)`, `focusMode()/setFocusMode()`. Kimlik ya da davet gösteren öğeye `.secret` sınıfı verin, yayıncı modunda bulanır |
| `resize.js` | `resizer({key,min,max,label,from,apply,width})` panel genişletme tutamacı |
| `legacy-prefs.js` | `TABLE`: eski localStorage anahtarı → yeni tercih, "ready" ile bir kez taşınır |
| `views/theme-studio.js` | `themeEditor(id?)`, `useTheme(id)`, `shareTheme(anchor, id)`, `importTheme()`, `themeCard(ad, kod)`, `miniTheme(id, renkler?)` |
| `views/pulse.js` | `pulse()` ana sayfadaki bağlantı kartı |

Doğrudan gönderim ve tahta stilleri `css/p2p.css` içindedir. Tahtanın kağıdı ve kalem renkleri temaya göre değişmez, herkes aynı resmi görür.

Yerel olaylar: `voice:music` (müzik durumu değişti), `music:tick` (konum), `music:upload`, `music:lists`, `direct` (aktarım değişti), `direct:offer`, `direct:done`, `voice:board {from, data|null, gone?}` (tahta kanalı), `voice:board-open`, `voice:stage` (sahne büyüdü ya da küçüldü; `.voice-stage.expanded` sohbeti örterken mesaj görüldü sayılmaz ve bildirimi gelir), `board` (tahta çizimi değişti), `route`, `prefs` (anahtar), `focus-mode`, `offline`, `members` (sunucu id), `voice:me` (V değişti), `voice:level {userId, speaking}`, `voice:stats`, `seen` (bildirimler okundu), `dms`.
