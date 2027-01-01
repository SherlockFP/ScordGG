# SCORD protokolü

Sunucu tek doğruluk kaynağıdır. HTTP istekleri durumu değiştirir, sonuç WebSocket ile **ilgili herkese (isteği yapan dahil)** yayınlanır.
Kimlikler zamana göre sıralı tam sayılardır (`id > last_read_id` = okunmamış). Zamanlar ms. Hata: HTTP 4xx + `{"detail": "Türkçe mesaj"}`.
Kimlik doğrulama: `scord_session` HttpOnly çerezi. JSON gövdesi en çok 1 MB. Dosyalar yalnızca `/uploads/...` adresleriyle, önce `POST /api/uploads` ile gönderilir.

## Biçimler

- **User** `{id, username, name, avatar, accent, status: online|idle|dnd|offline, custom:{emoji,text}, activity: null | {type:"voice", name, channel_id} | {type:"game"|"listen"|..., name}, look: null | {frame?,name?,card?,enter?,bubble?}}` (`look` = koleksiyondan takılanların kimlikleri; `activity` = kullanıcının elle girdiği etkinlik, bulunduğu ses kanalı kişiye göre değiştiği için `place` ile ayrıca gelir (nerede.py); `quiet_until`: odak saatinin bitişi (ms) ya da null; `bot:true` yalnızca demo botlarında bulunur, bkz. bots.py)
- **Me** = User + `{banner, bio, pronouns, birthday:"MM-DD"|"", dm_policy: everyone|friends, settings:{}, focus:null|{until,allow}}` (status burada seçilen değer; `invisible` olabilir)
- **Profile** = User + `{banner,bio,pronouns,birthday,created_at,relation:kind|null,note,mutual_servers:[{id,name,icon}],mutual_friends:[User],posts:int,badges:[{id,at}]}`
- **Role** `{id,name,color,position,perms,hoist,is_default}`
- **Channel** `{id,server_id|null,kind: text|voice|dm|group,name,icon,topic,category,position,slowmode(sn),bitrate(kbps),view_roles:[id],send_roles:[id],owner_id,last_message_id}`; özel kanallarda `members:[User]` ve `seen:{userId:last_read_id}` ("görüldü"; `settings.receipts=false` olanlar yer almaz); kişiye özel yanıtlarda `last_read_id, mentions`. Ses kanallarının da yazılı sohbeti vardır.
- **Server** `{id,name,icon,banner,description,owner_id,invite,public,welcome,welcome_channel,theme:null|{id,name,colors},perms,member_count,demo?:true,bots?:n,my_roles:[id],roles:[Role],emojis:[{id,name,url}],voice_rules:{replay,own_sounds},channels:[Channel]}`
- **Member** `{user:User,nick,joined_at,xp,timeout_until,roles:[id]}`
- **Message** `{id,channel_id,author:User,content,kind,reply_to:null|{id,author,content,kind,attachments:n}|{id,deleted:true},thread_id,thread:null|{count,last_id},attachments:[{url,name,size,type,w?,h?}],meta,reactions:[{emoji,users:[id]}],edited_at,pinned,created_at}`
  - `kind=text`; `voice`: `meta={duration(sn), wave:[0..100 × ≤64]}`, tek ses eki
  - `system`: `meta={event: join|leave|pin|call|event|level|streak|rename, ...}`, `content` hazır Türkçe metin
  - `poll`: `meta={question,options:[str],multi,closes_at|null,closed,votes:[[userId]]}`
  - `game`: `meta={game: xox|connect4|rps, players:[id|null,id|null], turn:id|null, board:[..], winner: id|"draw"|null, state: waiting|playing|done, moves?}`. Bkz. Oyunlar.
  - `roles`: `meta={title,text,multi,options:[{role_id,label,emoji}]}` rol seçme paneli; kimde hangi rol olduğu üyelerden okunur
  - `roll`: `meta={type: dice|coin, sides, result}`
- Emoji tepkisi: Unicode dizgesi ya da `:ad:id:` (sunucu emojisi). Mesaj metninde sunucu emojisi `<:ad:id>`, kişi `<@id>`, rol `<@&id>`, kanal `<#id>`, `@everyone`, `@here`. Çıkartma: içeriği tam olarak `<sticker:id>` olan mesaj.
- **Post** `{id,author:User,content,media:[{url,type,name}],visibility: friends|public,likes:n,liked:bool,comments:n,edited_at,created_at}`; **Comment** `{id,post_id,author,content,created_at}`
- **Story** `{id,author:User,media:null|{url,type},text,bg,created_at,expires_at,seen:bool,views?:[{user,reaction}]}` (`views` yalnızca sahibine)
- **Event** `{id,server_id,creator:User,title,description,location,cover,starts_at,going:[id]}`
- **Notification** `{id,kind,actor:User|null,data,seen,created_at}`; kind: `mention|reply {server_id,channel_id,message_id,text,where}`, `friend_request`, `friend_accept`, `post_like|post_comment {post_id,text}`, `story_reaction {story_id,reaction}`, `wave`, `event {server_id,event_id,title,starts_at}`, `level {server_id,level}`, `game {channel_id,message_id,game,joined}`, `badge {badge}`, `reminder {text,lost, message_id?,thread_id?, ...yer}` (bkz. saved.py), `schedule_failed {text,reason,where}`
- **Streak** (seri) `{user_id,count,best,day,my_day,their_day}`: arkadaşla ikinizin de yazdığı ardışık günler. Günler İstanbul'a göre 1970'ten beri sayılır (`floor((ms+3sa)/86400000)`), `day` ikinizin de yazdığı son gündür. Seri `day >= bugün-1` ise sürer; istemci buna kendisi bakar, sunucu bitti diye haber göndermez.
- **VoiceState** `{user:User,muted,deaf,video,screen,force_muted,replay,noclip,clip,seat,lean}`: `replay` "Ne dedi?" açık (başkalarının son 15 saniyesi o kişinin belleğinde), `noclip` yayınından klip alınamaz, `clip` yayınından klip tamponu tuttuğu kişinin kimliği ya da null (yayın bitince ya da sahibi `noclip` deyince null görünür), `seat` masadaki sandalyesi (oda içinde tek; açısı `js/voice/seats.js` `turnOf`), `lean` fısıldadığı kişi ya da null (mikrofonu ötekilere göndermeyi kesen gönderenin istemcisidir, sunucu yalnızca odaya gösterir)
- **Sound** `{id,server_id|null,name,url,length(sn),by}` ses panosuna yüklenmiş ses; `server_id` null ise kişisel

Yetki bitleri (1<<n): 0 ADMIN, 1 MANAGE_SERVER, 2 MANAGE_ROLES, 3 MANAGE_CHANNELS, 4 KICK, 5 BAN, 6 MANAGE_MESSAGES, 7 TIMEOUT, 8 SEND, 9 ATTACH, 10 CONNECT, 11 SPEAK, 12 STREAM, 13 MENTION_ALL, 14 MANAGE_EVENTS, 15 INVITE, 16 MOVE, 17 MUSIC (Müzik kontrolü; MOVE da aynı işi görür, eski moderatör rolleri değişmeden çalışsın diye).

## HTTP

Paylaşım bağlantıları: `/i/KOD` sunucu daveti, `/u/kullanici` arkadaş ekleme. Aynı `nonce` ile yinelenen gönderim ilk mesajı döndürür.

### auth.py `/api/auth`
`POST /register {username,password,name}` → Me · `POST /login {username,password}` → Me · `GET /me` → Me · `POST /logout` · `POST /password {current,new}` · `GET /sessions` · `POST /logout-all`

### servers.py `/api`
- `POST /servers {name, template: bos|arkadas|oyun|calisma|muzik|gelistirici, icon?}` → Server · `PATCH /servers/{id} {name?,icon?,banner?,description?,public?,welcome?,welcome_channel?}` (MANAGE_SERVER) · `DELETE /servers/{id}` (sahip) · `POST /servers/{id}/owner {user_id}` (sahipliği devret)
- `PUT /servers/{id}/theme {theme: null|{id, name?, colors?}}` (MANAGE_SERVER) → `{theme}`: önerilen tema. `id` hazır temanın kimliği (`js/theme.js`) ya da `ozel`; `ozel` ise `colors` yedi renktir (42 hane, paylaşım koduyla aynı sıra). Sunucu kimseye uygulamaz; üyenin yanıtı kendi `serverThemes` tercihindedir. `server_update {id, theme}` yayınlanır, sunucu yedeğine girer.
- `POST /servers/{id}/leave` · `PUT /me/servers {ids:[...]}` sıralama · `POST /servers/{id}/invite` kodu yenile → `{invite}`
- `GET /invites/{code}` → `{server:{id,name,icon,banner,description,member_count,online}, joined}` · `POST /invites/{code}` katıl → Server · `GET /discover?q=` → herkese açık sunucular `[{id,name,icon,banner,description,member_count,online,joined}]` · `POST /servers/{id}/join` (yalnızca public)
- `GET /servers/{id}/members` → [Member] · `PATCH /servers/{id}/members/{uid} {nick?,roles?:[id],timeout_minutes?}` · `DELETE /servers/{id}/members/{uid}?reason=` at · `GET/PUT/DELETE /servers/{id}/bans[/{uid}] {reason}` → `[{user,reason,by:User,created_at}]`
- `POST /servers/{id}/channels {name,kind:text|voice,category?,topic?}` → Channel · `PATCH /channels/{id} {name?,topic?,category?,slowmode?,bitrate?,view_roles?,send_roles?}` · `DELETE /channels/{id}` · `PUT /channels/{id}/background {url|null, dim:60-95}` → Channel (MANAGE_CHANNELS; `url` kendi yüklediği görsel ya da kanalda zaten duran; `Channel.background` = `{url,dim}` | null, `dim` görselin üstündeki tema renginin yüzdesi) · `PUT /servers/{id}/channels/order {items:[{id,category}]}`
- `POST /servers/{id}/roles {name,color,perms,hoist}` → Role · `PATCH|DELETE /roles/{id}` · `PUT /servers/{id}/roles/order {ids}` (yüksekten düşüğe)
- `POST /servers/{id}/emojis {name,url}` · `DELETE /emojis/{id}` (MANAGE_SERVER; en çok 50; ad `[a-z0-9_]{2,24}`)
- `GET /servers/{id}/audit?before=` → `[{id,actor:User,action,detail,created_at}]` (MANAGE_SERVER) · `GET /servers/{id}/stats` → `{members,online,messages,messages_7d:[{day:"YYYY-MM-DD",count}],top_channels:[{id,name,count}],top_members:[{user,count}]}`

- Süreli davetler: `GET /servers/{id}/invites` (INVITE; MANAGE_SERVER hepsini, diğerleri kendininkini görür) → `[{code,by:User,uses,max_uses,expires_at|null,created_at}]` · `POST {minutes?:5-525600, max_uses?:0-1000}` · `DELETE /servers/{id}/invites/{code}`. Kod `/i/KOD` ve `/invites/{code}` ile kalıcı davet gibi çalışır; `GET /invites/{code}` yanıtında `expires_at` vardır. Kullanım yalnızca gerçek katılımda sayılır.
- `/discover` öğelerinde `owner` (ad) ve `channels` (herkese açık kanal sayısı), `/servers/{id}/stats` içinde `owner:User, created_at, channels, roles` vardır.
- `PATCH /channels/{id} {expire: dakika, 0-1440}`: yalnızca ses kanalı. Bundan sonra yazılanlar süresi dolunca silinir (dakikada bir, `message_delete` yayınlanır), sabitlenenler kalır. Channel'da `expire` olarak döner.

### bots.py: canlı demo
- Demo sunucularında `demo:true` ve `bots:n` bulunur: Server, `/discover` öğeleri, `/invites/{code}` içindeki `server`, `/servers/{id}/stats`, `/admin/servers`. Oralarda `member_count` (`stats.members`) ve `online` yalnızca insanları sayar. Öbür sunucularda bu iki alan yoktur. `/discover` gerçek sunucuları önce döndürür.
- Bot kullanıcıda `bot:true` vardır, `avatar` `/bots/2/{ad}.svg` ya da `/static/hazir/...` adresidir. Adlar: `0-9999` (maskot), `kisi-12`, `kedi-3` gibi açık lisanslı çizim, `harf-AY-3` (baş harf); sunucu simgesi `{meydan|oyun|kod}.svg`, kapağı `...-kapak.svg`, emojisi `simge-{ad}.svg`. `/bots/1/...` adresleri de çalışır. Demo sunucularının kendi emojileri vardır. Durumları ve yazdıkları insanlarınkiyle aynı olaylarla gelir (`user_update`, `typing`, `message`, `reaction`). Eski mesajları sessizce budanır (kanal başına en yeni 150), `message_delete` yayınlanmaz.
- Bota arkadaşlık isteği, özel mesaj ve el sallama 403 döner. Oyuna yalnızca demo sunucusunda çağrılabilir (başka yerde 422); açık oyuna 35-70 sn içinde kimse katılmazsa bir bot katılır. İçinde bot olan oyunun `meta.bot` alanı `true` olur ve rozet, görev, yıl özeti saymaz. Bot; kişi aramasında, arkadaş önerilerinde ve sıralamalarda yer almaz. `_bot` ile biten kullanıcı adı alınamaz (409).
- `/admin/overview`: `users`, `servers`, `messages` botsuz sayılardır; `bots`, `demo_servers`, `bot_messages` ayrıdır.

### moderation.py `/api`
- `POST /messages/{id}/report {reason: spam|harassment|safety|other, note?}`: yalnızca sunucu mesajları, kişi başı mesaj başına bir kez. Mesajları yönetebilenlere `report` bildirimi gider (raporlayanın adı bildirimde yoktur, kuyrukta vardır).
- `GET /servers/{id}/reports?status=open|resolved|dismissed|all&before=` (MANAGE_MESSAGES) → `{items:[{id,reason,note,status,created_at,done_at,reporter,author,by,channel_id,channel,content,message:Message|null}],next}` · `PATCH /reports/{id} {status}`. `content` raporlandığı andaki metindir, mesaj silinse de durur. Yetkili, göremediği kanalın raporunu görmez. Server'da `reports` bekleyen sayıdır, değişince `server_update {id,reports}` gelir. Sonuç raporlayana `report_done {server_id,resolved}` bildirimi olur.
- `GET|POST /servers/{id}/members/{uid}/warnings {reason}` (TIMEOUT ve üst rütbe; kişi kendininkini okuyabilir) · `DELETE /warnings/{id}`. Uyarılan `warning {server_id,text}` bildirimi alır.

### admin.py `/api/admin` (yalnızca `SCORD_ADMINS`; diğerlerine 404)
`GET /overview` · `GET /servers?q=` · `POST /servers/{id}/join` · `GET /log?before=`. Me'de `site_admin` alanı vardır. Site yöneticisi üye olduğu sunucuda sahip kadar yetkilidir, üye olmasa da sunucuyu silebilir ve sahipliği devredebilir; içeriği görmek için girmesi (üye listesinde görünmesi) gerekir. Yaptıkları sunucunun denetim kaydına "(site yöneticisi)" notuyla, ayrıca `site_log` tablosuna yazılır. Özel sohbetlere erişim vermez. Listedeki adlarla yeni hesap açılamaz.

### server_backup.py `/api`
- `GET /servers/{id}/backup` (yalnızca sahip) → JSON dosyası `{version:2, exported_at, server, roles, channels, emojis, automod, members, messages}`. Davet kodları, raporlar, denetim kaydı yoktur.
- `POST /servers/import {server,roles,channels,emojis,automod}` → `{server:Server, channels:{eski:yeni}}` yeni sunucu kurar; ardından bir saat içinde `POST /channels/{id}/import {messages:[{id,author,content,kind,reply_to,thread_id,files,pinned,created_at}] (en çok 200), done}`. Mesajlar hesaba bağlanmaz, yazanın adı metin olarak kalır.

### messages.py `/api`
- `GET /channels/{id}/messages?before=&after=&around=&limit=50&thread=` → `{messages:[artan sırada], more_before, more_after}` (thread verilmezse konu içi mesajlar gelmez)
- `POST /channels/{id}/messages {content,reply_to?,thread_id?,attachments?:[{url,w?,h?}],nonce?,voice?:{duration,wave},effect?,draft?:bool}` → Message (`effect`: konfeti, havai, kalp, kar, balon, simsek, fisilti, carpma, dev; `meta.effect` olarak saklanır, kişi başına dakikada 6, aşılırsa 429. `fisilti` metni bildirimde, hatırlatıcıda ve yanıt önizlemesinde görünmez; mesajın kendisinde vardır, gizlilik değil nezakettir. `draft`: yazma kutusundan gidiyor, bekleyen taslak da silinir)
- `PATCH /messages/{id} {content}` · `DELETE /messages/{id}` · `GET /messages/{id}/edits` → `[{content,at}]` · `PUT|DELETE /messages/{id}/reactions/{emoji}` (emoji URL-encoded) · `PUT|DELETE /messages/{id}/pin` · `GET /channels/{id}/pins`
- `POST /channels/{id}/read {message_id}` · `POST /servers/{id}/read` (tümü) · `GET /search?q=&server_id=&channel_id=&from=&has=image|file|link|voice&before=` → `{messages,more}`
- `POST /channels/{id}/polls {question,options,multi,hours?}` → Message · `PUT /messages/{id}/vote {options:[i]}` (boş=geri çek) · `POST /messages/{id}/close-poll`
- `POST /channels/{id}/roll {type:dice|coin,sides?}` → Message

### saved.py `/api` (yalnızca sahibi görür)
Yer bilgisi `{channel_id, server_id, where, peer}`: `where` kişinin gözünden sohbetin adı, `peer` birebir sohbette karşı taraf (listeden kaldırılmışsa `POST /dms` ile yeniden açılır).
- `PUT|DELETE /messages/{id}/save` (en çok 1000) · `GET /saved?q=&before=` → `{items:[{id,saved_at,message:Message, ...yer}], more}` (artık görülemeyen kanalların mesajları listelenmez)
- `POST /reminders {at, message_id? , text?}` → Reminder (biri zorunlu; en çok bir yıl sonrası, 100 tane) · `DELETE /reminders/{id}`. **Reminder** `{id,at,text,about:bool,message:Message|null, ...yer}`; `about` doğru ve `message` boşsa mesaj silinmiş ya da erişim kalkmıştır.

### scheduled.py `/api`
**Scheduled** `{id,at,content,error,thread_id,reply:bool,attachments, ...yer}`
- `POST /channels/{id}/scheduled {at,content,attachments?,reply_to?,thread_id?}` → Scheduled (en çok 50) · `PATCH /scheduled/{id} {content?,at?}` · `DELETE /scheduled/{id}` · `POST /scheduled/{id}/send` → Message (hemen gönder)
- Yetki, engel, otomatik koruma ve yavaş mod gönderilirken denetlenir. 429 alan ileti 10 dakika boyunca yeniden denenir. Gönderilemeyen silinmez: `error` dolar, `schedule_failed` bildirimi gider, yeni `at` verilince yeniden sıraya girer. Sunucu kapalıyken zamanı gelenler açılışta gider.

### catchup.py `/api`: kaçırdıkların ve cevap bekleyenler
- `GET /me/catchup?since=ms` → `{unread,mentions,questions,quiet,groups:[{...yer,last_read_id,last_message_id,unread,mentions,questions,polls,people:[User],writers:n,latest:Message|null,items:[{kind: mention|reply|question|poll|top, message}]}],events:[{id,server_id,title,starts_at,fresh}]}`. O an okunmamış mesajlardan hesaplanır; sayılar eksiksiz, örnekler kanal başına en yeni 600 mesajdan. Sessize alınan (`none`) sohbetler yalnızca `quiet` ile sayılır, engellenenler girmez. `top`: en az iki kişinin tepki verdiği. `since` yalnızca "yokken duyurulan" etkinlikler içindir
- `POST /me/read` bütün sohbetleri okundu sayar · `GET /me/next-mention?skip=id,id` → `{message:null|{id,channel_id,thread_id}}` sunuculardaki en eski okunmamış bahsetme
- `GET /me/waiting` → `{items:[{kind: question|mention|reply, message, ...yer}]}` son 14 gün: adıyla bahsedenler, yanıtlayanlar (iki sözcükten uzun ya da sorulu), özel mesajdaki sorular. Yanıt, tepki, konu açma, soranı anma, özel mesajda sonraki herhangi bir söz, sunucuda 20 mesaj içinde yazılan söz cevap sayılır · `PUT|DELETE /messages/{id}/dismiss` listeden çıkar, geri al

### drafts.py `/api`: taslaklar (yalnızca sahibi görür)
- `PUT /channels/{id}/draft {content,thread_id?,base}` → `{v}` ya da `{v,conflict:Draft}`. `base` istemcinin gördüğü son sürümdür; sunucudaki daha yeniyse hiçbir şey yazılmaz. Boş `content` siler · `DELETE /me/drafts` hepsini siler (eşitleme kapatılınca). **Draft** `{channel_id,thread_id,content,v}`. Mesaj `draft:true` ile gidince silinir; en çok 200 tane.

### focus.py `/api`: odak saati
- `PUT /me/focus {minutes:5-1440, allow:["u<kişi>"|"s<sunucu>"]}` durumu `dnd` yapar (görünmez kişi görünmez kalır) · `DELETE /me/focus`. Süre dolunca beş saniye içinde eski durum döner ve `me_update` gelir. Durumu elle değiştirmek odağı bitirir. İzinlileri istemci uygular (`store.js` `hushed`).

### gallery.py, storage.py `/api`
- `GET /channels/{id}/media?kind=image|video|file|link&before=` → `{items:[{message_id,thread_id,author:User,created_at, url,name,size,type,w?,h? | content}], next}` (`next` sonraki sayfanın `before` değeri; bağlantılarda mesaj metni döner)
- `GET /me/storage` → `{used,quota}` bayt. Kota dolunca `POST /uploads` 413 verir.
- Dosya temizliği: mesaj silinince ekleri başka yerde geçmiyorsa hemen, geri kalan sahipsiz dosyalar altı saatte bir (yüklendikten en az 24 saat sonra) silinir. Bütün tabloların bütün metin sütunları taranır; **dosyaya başvuran yeni bir özellik adresi `/uploads/...` biçiminde ve `core.asset` denetiminden geçirerek saklamalıdır**, yalnızca bellekte tutulan başvuru dosyayı korumaz.

### dms.py `/api`
`POST /dms {user_ids:[..]}` → Channel (1 kişi = dm, bulur ya da açar; 2–9 = group) · `PATCH /dms/{id} {name?,icon?}` (group) · `POST /dms/{id}/members {user_ids}` · `DELETE /dms/{id}` (dm: listeden gizle, group: ayrıl)

### social.py `/api`
- `PATCH /me {name?,avatar?,banner?,accent?,bio?,pronouns?,birthday?,status?,custom?:{emoji,text},activity?:{type,name,details?}|null,dm_policy?,settings?}` → Me (`settings` alanı üst düzey anahtarlarla birleştirilir) · `DELETE /me {password}`
- `GET /users/{id}` → Profile · `GET /users/find?q=` → [User] (kullanıcı adı öneki) · `PUT /users/{id}/note {text}` · `POST /users/{id}/wave`
- `POST /friends {username}` ya da `{user_id}` (karşı tarafın `settings.friendRequests` değeri `none` ya da ortak sunucu yokken `servers` ise 403) · `PUT /friends/{uid}` kabul · `DELETE /friends/{uid}` reddet/iptal/çıkar · `PUT|DELETE /blocks/{uid}` · `GET /friends/suggestions` → `[{user,mutual_friends:n,mutual_servers:n}]`
- `GET /feed?before=&user=&scope=friends|explore` → `{posts,more}` · `POST /posts {content,media:[url],visibility,quote?,link?,poll?:{options,days:1|3|7}}` → Post · `GET /posts/{id}` · `PATCH|DELETE /posts/{id}` · `PUT|DELETE /posts/{id}/like` · `GET|POST /posts/{id}/comments {content,parent?}` · `DELETE /comments/{id}` · `PUT|DELETE /comments/{id}/like` → `{liked,likes}`
- **Akış** (`scord/akis.py`): `GET /akis?tab=sana|arkadas|takip|kisi|etiket|kayitlar&order=ilgi|tarih&before=&tag=&user=` → `{posts,more,next,rest?}`. `rest`: sıralanmış kalan kimlikler, `GET /akis/gonderiler?ids=1,2` (en çok 20) ile istenir; bitince `before=next` ile tarihe göre sürer. Post'a eklenenler: `reposts,reposted,quotes,saved,following,quote_id,quote:Post|null,link,poll:{options:[{text,votes|null}],total,mine,ends_at},mentions:[User],by:User|null` (yeniden paylaşan). `quote_id` doluyken `quote: null` ise alıntılanan gönderi silinmiş ya da bakana kapalıdır.
  - Sıralama: yenilik belirler; son 60 günde etkileştiğin kişi en çok 2, ilgi gören gönderi en çok 1,5 katına çıkar, aynı kişinin sonraki her gönderisi dörtte bir geriler. Metin yalnızca ilk bir saatte (ve oy verilmemişse) değişir, görünürlük her zaman. Yalnızca herkese açık gönderi alıntılanır ve yeniden paylaşılır. `@kullanici` kaydedilirken `<@id>` olur.
  - `PUT|DELETE /posts/{id}/repost|save|hide` · `POST /posts/{id}/vote {option}` → poll · `GET /posts/{id}/people?kind=begeni|paylasim` · `GET /posts/{id}/preview` → `{url,title,text,site}|null` (gönderideki ilk https bağlantısı, sunucu çeker) · `POST /posts/{id}/report {reason,note}`
  - `PUT|DELETE /users/{id}/follow` → `{following,follows_me,followers}` (profilde de var; bot takip edilemez) · `GET /akis/oneriler` · `GET /akis/etiketler?q=` son üç gün, yalnızca insanların herkese açık gönderileri, önce kişi sayısı · `GET|PUT|DELETE /akis/sessiz {kind:"kelime"|"kisi",value}`
  - Site yöneticisi: `GET /admin/post-reports` · `POST /admin/post-reports/{id} {remove}`
- **Gündem** (`scord/gundem.py`): `GET /gundem` → `{items:[{id,source,category,title,url,author,at,likes?,views?,media?}],sources:[{id,name,url,live}]}`. Kaynak 15 dakikada bir sorulur, iki saat ulaşılamayan listeden kalkar, `SCORD_GUNDEM=0` kapatır. Yalnızca başlık, yazar, zaman, bağlantı; haber metni ve görsel alınmaz. Öğenin kimliği `POST /posts` içinde `link` olarak verilir, kart metnini sunucu yazar. Kaynaklar ve dayanakları:
  - Bluesky: `public.api.bsky.app`, robots.txt'i açıkça izin verir. Etiketli gönderi ve hesap (yetişkin, şiddet, `!no-unauthenticated`) alınmaz. ShiftDelete.Net RSS: [yayın ilkeleri](https://shiftdelete.net/yayin-ilkeleri) değiştirilmeden, habere etkin bağlantıyla kısa alıntıya izin verir. Evrim Ağacı RSS: akışın `copyright` satırı paylaşıma açık olduğunu yazar. Vikipedi en çok okunanlar: Wikimedia API, CC BY-SA.
  - Koşulu alıntıyı yasakladığı için eklenmeyenler: TRT Haber, NTV, Hürriyet, Euronews. Koşulu doğrulanamadığı için eklenmeyenler: BBC Türkçe, DW, Webtekno, DonanımHaber ve spor siteleri; bu yüzden spor konusu yoktur.
- `GET /stories` → [Story] (kendin + arkadaşlar, 24 saat) · `POST /stories {media?,text,bg}` · `PUT /stories/{id}/view {reaction?}` · `DELETE /stories/{id}`
- `GET /notifications?before=&only=mention|social|other` · `DELETE /notifications/{id}` · `GET /notifications?before=` → `{items,more}` · `POST /notifications/seen` · `DELETE /notifications`
- `GET /birthdays` → arkadaşların yaklaşan (30 gün) doğum günleri `[{user,date:"MM-DD",days:n}]`

### community.py `/api`
- `GET /servers/{id}/events` · `POST /servers/{id}/events {title,description,location,cover?,starts_at}` (MANAGE_EVENTS) · `PATCH|DELETE /events/{id}` · `PUT|DELETE /events/{id}/rsvp`
- `GET /me/events` → bütün sunuculardan son 3 saatte başlayan ve 7 gün içindeki etkinlikler (en çok 30)
- `GET /servers/{id}/leaderboard` → `[{user,xp,level,rank}]` ilk 50 + kendin. Seviye: `floor(sqrt(xp/50))`; dakikada en çok bir mesaj 15–25 XP.
- `GET /auth/discord/account` → `{enabled, linked}`; `POST /auth/discord/link {password}` → `{url}` (Discord onay sayfası; state çerezi isteği yapan oturuma bağlıdır, tek kullanımlıktır), `POST /auth/discord/unlink {password}` (yalnızca SCORD parolası olan hesapta). Dönüş `/?discord=linked|taken|have|error|new` adresine gelir; `new` ilk giriştir.
- `POST /auth/discord/avatar` → `{url}` ilk girişten sonra 10 dakika içinde, bir kez: Discord resmini (en çok 1 MB, yalnızca `cdn.discordapp.com`) kişinin yüklemesi olarak saklar; kullanmak için `PATCH /me {avatar}`.
- `GET /discord/{kod}` → `{name,description,icon:data-url|null,members,online}` Discord davetinin tanıtımı
- `GET /gifs?q=` → `[{url,preview,title}]`; `GET /config` → `{ice:[RTCIceServer], turn:bool, gifs:bool, max_upload:bayt}`

### progress.py `/api`
- Görevler: `GET /me/quests` → `{day,next_at,now,stars,items:[{id,text,icon,path|null,goal,progress,done,minutes,reward}],fresh:[id]}`. Günde üç görev, Türkiye günüyle; ilerleme veritabanındaki olaylardan (ses süresi ve birkaç istek `day_counts` tablosundan) okunur. İlerleyince aynı biçimde `quests` olayı gelir, `fresh` o an bitenlerdir. Yeni görev: `scord/quests.py` `QUESTS`.
- Koleksiyon: `GET /cosmetics` → `{stars,worn:{tür:kimlik},items:[{id,kind: frame|name|card|enter|bubble,name,price,badge|null,owned}]}` · `POST /cosmetics/{id}` yıldızla açar · `PUT /me/look {tür: kimlik|null}` takar, çıkarır (yalnızca gönderilen türler değişir) → takılanlar. Yıldız yalnızca görevlerden gelir.
- `GET /me/recap?period=YYYY|YYYY-MM` → yalnızca isteyenin kendi verisinden özet: `{period,periods,until,messages,active_days,top_day,hours:[24],people:[{user,count}],places:[{name,server,count}],loved,reactions_got,emojis,games,words,voice_minutes,badges,quests,friends}`. Artık göremediği kanallar çıkmaz.
- `GET /me/badges` → `[{id,at|null,goal,progress}]`. Kimlikler: `sunucu, gonderi, etkinlik, galip, mesaj100, mesaj1000, seri7, seri30, seri100, gece, eski`. Hepsi veritabanındaki olaylardan türetilir; hak edilen rozet olay anında bildirimle, eskiden hak edilmiş olan profil açılınca sessizce verilir.
- Seri uçları yoktur: `ready.streaks` ve `streak` olayı yeter. 7, 30, 100, 200, 365, 500 ve 1000. günde sohbete `system` mesajı (`meta={event:"streak",count}`) düşer.

### role_panels.py `/api`
- `POST /channels/{id}/role-panels {title,text?,multi,options:[{role_id,label?,emoji?}]}` → Message (MANAGE_ROLES; en çok 20 rol, hepsi kendi rolünün altında ve sıradan yetkili olmalı) · `PUT /messages/{id}/role-panel` aynı gövdeyle düzenler
- `PUT|DELETE /messages/{id}/roles/{role_id}` rolü al/bırak → `{roles:[id]}`. Rol her tıklamada yeniden denetlenir: varsayılan üye yetkilerinden (yaz, dosya, bağlan, konuş, yayın, davet) fazlasını taşıyorsa 409. `multi=false` ise paneldeki öteki roller bırakılır.

### bridge.py `/api`: Discord köprüsü
Yalnızca `SCORD_DISCORD_TOKEN` (bot anahtarı) varken çalışır; kişilerin Discord hesabı hiç istenmez. Uçlar MANAGE_SERVER ister.
- `GET /servers/{id}/discord` → `{state: kapali|baglaniyor|bagli|kopuk|anahtar|niyet, bot, invite:url|null, needs:[str], links:[Link]}`. **Link** `{channel_id,guild_id:str,guild,channel,paused,error,by:User,discord_by,created_at}`
- `POST /servers/{id}/discord/code {channel_id}` → `{code,expires_at}`: 10 dakikalık, tek kullanımlık. Discord'da `/scord kod:KOD` yazan kişinin o kanalda Kanalları Yönet ya da Webhook'ları Yönet yetkisi Discord'un yolladığı `member.permissions` ile denetlenir; `/scord kod:kapat` oradan ayırır.
- `PATCH /servers/{id}/discord/{channel_id} {paused}` (`false` hatalı köprüyü yeniden dener; duraklatılmışken yazılanlar sonradan gönderilmez) · `DELETE /servers/{id}/discord/{channel_id}` eşlemeyi ve webhook'u siler, mesajlar durur
- `GET /servers/{id}/discord/structure/{guild_id}` → `[{name,kind,category,topic,exists}]` bağlı Discord sunucusunda herkese açık kanallar · `POST` aynı adrese: eksikleri oluşturur → `{created}` (ayrıca MANAGE_CHANNELS)
- `GET /discord/avatars/{kişi}/{özet}`, `GET /discord/files/{mesaj}/{sıra}`: resim sunucumuzdan geçer, başka dosya Discord'un güncel adresine yönlenir.
- Gelen mesajda `author.id` 0, `author.discord` true (Discord botuysa `bot` da), kart `meta.discord={name,avatar,bot?}`. Tepkide `discord:n` Discord'daki kişi sayısıdır, `users` yalnızca SCORD üyeleri. Kanalda `discord: null|{guild,name,paused}`: kanalı gören herkes nereye gittiğini bilir.
- Yazma, düzenleme, silme ve tepki `messages.watch` ile haber verilir. Yeni bir yazma yolu `messages.create/publish_update/erase` kullanmalıdır, yoksa Discord'a gitmez. Köprüye yalnızca `text`, `voice`, `poll` türleri geçer.

### automod.py `/api`
`GET|PUT /servers/{id}/automod {words,links,domains,invites,burst,mentions,timeout}` (MANAGE_SERVER). Kurala takılan yeni ya da düzenlenen mesaj yazılmaz, 403 ile nedeni döner; `timeout` dakika > 0 ise üye ayrıca susturulur, her durumda denetim kaydına düşer. MANAGE_MESSAGES, MANAGE_SERVER, TIMEOUT, KICK ya da BAN yetkisi olanlara uygulanmaz.
- `words` bütün kelime eşleşir (Türkçe küçük harf, `I→ı`; sondaki `*` ekleri kapsar), `domains` alt alan adlarını da kapsar, `burst` 10 saniyede bu sunucudaki mesaj sayısı, `mentions` tek mesajdaki farklı bahsetme sayısı (0 = sınırsız)

### games.py `/api`
`POST /channels/{id}/games {game, opponent?:userId}` → Message · `POST /messages/{id}/join` · `POST /messages/{id}/move {move}` · `POST /messages/{id}/rematch` → yeni Message
- xox: board 9 hücre `null|0|1` (players dizini), move 0–8. connect4: 42 hücre (6 satır × 7 sütun, satır satır yukarıdan), move sütun 0–6. İkisinde de bitince `line:[hücre]`.
- rps: move `tas|kagit|makas`; iki taraf seçene dek `meta.chosen=[bool,bool]`, sonra `meta.moves=[a,b]`. 3'e ulaşan kazanır: `score:[n,n]`, `rounds:[[a,b]]`.

**Satranç ve tavla** aynı uçları kullanır. Kurulurken `minutes: 0|3|5|10` (kişi başına), tavlada `target: 1|3|5`. Yapılabilecek hamleler `meta.legal` içindedir, istemci kural bilmez. Ortak alanlar: `options, clock:[ms,ms]?, at` (yazıldığı an, sunucu saati)`, deadline, ply, reason` (`mat|pat|tekrar|elli|malzeme|anlasma|pes|sure|terk|mars|toplama`); saatsiz oyunda beraberlik teklifi ve hamleyi geri alma `deadline`ı uzatmaz; hiç başlamadan süresi dolan oyun `state: cancelled`. Saat iki taraf da ilk hamlesini yapınca işler, süresiz oyunda hamle başına 24 saat vardır (`referee.py`).
- Satranç (`chess.py`, `players[0]` beyaz): `move: "e2e4"|"e7e8q"|"berabere"` (teklif ya da kabul)`|"ret"|"pes"`; `meta={fen, moves:[uci], san:[..], check, offer: taraf|null}`. Üç tekrar, elli hamle ve yetersiz taş kendiliğinden berabere biter.
- Tavla (`tavla.py`, 24 hane; `players[0]` artı sayılar, 23'ten 0'a): `move: "zar"|"12/7"|"bar/20"|"3/off"|"geri"|"pes"`; `meta={points, bar, off, dice, left, steps:[[nereden,nereye,zar,kırdı]], roller, stuck, opening, score, target, hands}`. Mars iki sayıdır.

### eklentiler.py `/api`
- `PUT /servers/{id}/locked {show}` (MANAGE_SERVER) → `{show_locked}`. Açıkken Server `locked:[{id,name,kind,category,position}]` taşır: kişinin göremediği kanalların yalnızca adı ve yeri. Kapalıyken boştur. Değişince `server_update {id,show_locked,locked}` kişiye özel gider.
- `POST /servers/{id}/stickers {name,url}` · `DELETE /stickers/{id}` (MANAGE_SERVER; en çok 30) → Server `stickers:[{id,name,url}]`, `server_update {id,stickers}`. Mesaj metni `<sticker:s<id>>`.
- Başka sunucunun emojisi ve çıkartması: Message'da ve `reaction` olayında `emojis:{"<emoji kimliği>"|"s<çıkartma kimliği>": adres}`. Yazan o sunucunun üyesi değilse adres verilmez.
- `settings.eklenti:{ad:bool}` açık eklentiler. Sunucu ikisini okur: `iliskiHaber` (bildirim `unfriend` ve `server_gone {server,reason: kicked|banned|deleted}`; engelleme ile çıkarma aynı bildirimi üretir, ayırt edilemez) ve `bakiyor`. `settings.tz` verilirse Profile `tz` alanında döner.
- `POST /channels/{id}/messages {silent:true}`: `meta.silent`; sayaç artar, istemciler ses ve bildirim çıkarmaz.

### nerede.py: arkadaşların nerede (WebSocket)
İstemci `where {server_id|null, dm|null}` gönderir (`dm` yalnızca `bakiyor` açıkken). `settings.whereabouts`: `friends` (varsayılan), `everyone` (ortak sunucudakiler), `nobody`. Sunucu izinlilere `place {user_id, place: null|{voice:bool, server_id|null, channel_id|null}}` yollar; bağlanınca `ready.places`, üyelik değişince `places {kişi: yer}`. Bakan o sunucunun üyesi değilse hiçbir şey gitmez, kanalı göremiyorsa `channel_id` boştur, `server_id` de boşsa özel aramadadır. Görünmez, engelli ve boşta (sunucu için) kişi paylaşılmaz. Özel sohbette iki taraf da `bakiyor` açtıysa `reading {channel_id,on}`.

### cup.py `/api`: turnuva
`POST /channels/{id}/cup {game: xox|connect4|rps|satranc|tavla, minutes?, target?}` (yalnızca sunucu kanalı) · `POST /messages/{id}/cup/join|leave|start|cancel` (`start` ve `cancel`: kuran ya da MANAGE_MESSAGES; sürerken `leave` çekilmektir) · `GET /messages/{id}/game` → `{message, now}` herhangi bir oyun mesajı ve sunucu saati.
`meta={game:"turnuva", of, options, host, players, gone, state, winner, rounds:[[{a,b,winner,message,draws}]]}`; kişi yerine `0` boş ya da gelmemiş, `null` daha belli değil. Maçlar turnuva mesajının konusunda `meta.cup` taşıyan sıradan oyunlardır (yazarı yoktur, rövanşı olmaz, hamle başına 10 dakika). Berabere biten maç taraflar değişerek yinelenir, ikinci beraberlikten sonra taş kağıt makas oynanır. Maçı açılana `game {cup:true, match}` bildirimi gider.

### party.py `/api`: topluca oynananlar
Lobi ve sonuç mesajda (`kind=game`), süren oyun sunucunun belleğindedir; sunucu yeniden başlarsa süren oyun `cancelled` olur.
`meta={game: ciz|bilgi|curcuna, players:[id] (ilki kuran), state: waiting|playing|done|cancelled, rounds (ciz, curcuna) | category|null (bilgi), results?:[{id,score,rank}], rematch?}`.
- `GET /party/categories` → [ad] · `POST /channels/{id}/party {game, rounds?:1-5, category?}` → Message · `POST /messages/{id}/party/join` (oyun sürerken de olur) · `/leave` (kuran ayrılırsa sıradaki kurucu sayılır) · `/start` (yalnızca kuran; ciz en az 2, bilgi 1 kişi) · `/again` → aynı ayarlarla yeni lobi, başkası açtıysa o. En çok ciz 10, bilgi 30 kişi.
- Canlı kısım WebSocket'tedir: istemci `party_open {message_id}` gönderir, `party` durumunu alır; `party_close` ya da kopunca "bağlı değil" sayılır ama oyundan çıkmaz. Kopan çizeni 12 saniye bekler.
- **Curcuna** (`curcuna.py`, 2-8 kişi, başlayınca katılınmaz): istemci `curcuna_play {message_id, card, suit?}`, `curcuna_take`, `curcuna_pass`, `curcuna_call`, `curcuna_catch` gönderir. Kart: takım (`n c y a`, takımsız `*`) + değer (`1-9`, `d` dur, `o` dön, `i` +2, `h` takım seç, `k` takım seç +4). `party` durumu `{hand, can, drawn, counts, up, top, suit, pending, way, deck, called, risk, event, shown?}` taşır; `hand` ve `can` yalnızca kişinin kendisinindir. Tur 30 saniye, bağlı olmayanınki 6 saniyedir.
- Puan: doğruya `100 + 200 × kalan süre oranı`; çizene en çok 150, bilenlerin oranınca.

### daily.py `/api`: Günün Kelimesi
`GET /word` ve `POST /word {guess, day}` → `{day, number, state: playing|won|lost, tries, now, next_at, guesses:[{word, marks:"0-2 ×5"}], answer|null, stats:{played,won,streak,best,dist:[6]}, friends:null|[{user,won,marks:[..]}]}`. `marks`: 2 doğru yerde, 1 başka yerde, 0 yok. `answer` ve `friends` yalnızca oyun bitince dolar. Gün İstanbul saatine göre değişir; eski `day` 409 döner. Sözcük ilk istekte rastgele seçilip `word_days` tablosuna yazılır. Beş Türkçe harfin her dizilişi tahmin sayılır.

### music.py `/api/music`: müzik botu
Durum bellektedir, ses sunucudan geçmez: tarayıcılar YouTube'u kendi oynatıcısıyla, yüklenmiş ses dosyasını doğrudan çalar ve ortak konuma kilitlenir. Oda boşalınca müzik durur, 30 sn içinde dönen olmazsa silinir. Bot birlikte izlemeyi duraklatır, birlikte izleme de botu.
- **Track** `{key,kind: yt|file,id (video kimliği | yükleme adı),title,artist,length(sn, bilinmiyorsa 0),by:{id,name}}`; `key` her çalışta yenilenir.
- `POST /{kanal}/add {q | items:[{kind,id,title?,artist?,length?}] | playlist, where: end|next|now}` → `{added,skipped,title,started}` (o ses kanalında olmak gerekir, yoksa 409; sırada en çok 100). `q` YouTube bağlantısı ya da şarkı adıdır. YouTube listesini istemci IFrame oynatıcısıyla okuyup `items` olarak yollar.
- `GET /{kanal}/search?q=` → `{youtube:bool,error,items:[Track + from: youtube|local]}`. `SCORD_YOUTUBE_KEY` yoksa ya da kota dolduysa yalnızca geçmişte ve listelerde arar, nedeni `error` alanındadır. Başlıklar YouTube oEmbed'den gelir.
- `GET /{kanal}/history` → son 100 (`plays`, `at` ile) · `GET /playlists?server_id=` → kişisel + sunucununkiler `[{id,name,server_id|null,owner,editable,items}]` · `POST /playlists {name,server_id?,items}` · `PATCH|DELETE /playlists/{id} {name?,items?}` (sahibi ya da Müzik kontrolü; en çok 50 liste, 200 şarkı)
- Yetki: herkes ekler, kendi eklediğini çıkarır ve geçer, geçmek için oy verir (odanın yarısından çoğu). Gerisi başlatan kişi ya da Müzik kontrolü yetkisidir. DJ modunda (sunucuya kaydedilir) ekleme dahil yalnızca yetki sahipleri; özel aramada herkes.

### sounds.py `/api`: ses panosu ve ses kuralları
- `GET /sounds?server_id=` → `{server:[Sound], mine:[Sound]}` · `POST /sounds {name (24),url,length (en çok 10),server_id?}` → Sound (`url` kendi yüklediği ses dosyası, en çok 1 MB; sunucuya eklemek MANAGE_SERVER ister; sunucuda 50, kişide 20 tane) · `DELETE /sounds/{id}` (kişisel: sahibi, sunucunun: MANAGE_SERVER). Süreyi istemci ölçer, çalan taraf ayrıca 10 saniyede keser. Sunucu yedeğine girmez.
- `PUT /channels/{id}/scene {scene: kafe|kamp|toplanti|uzay|balkon|null}` (MANAGE_CHANNELS, yalnızca ses kanalı) → Channel. Masa görünümünün odadaki sahnesi, `Channel.scene` alanında durur; kişi `tableScene` tercihiyle kendinde başkasını seçebilir.
- `PUT /servers/{id}/voice-rules {replay,own_sounds}` (MANAGE_SERVER ya da TIMEOUT) → aynısı. Satır yoksa ikisi de açıktır. `replay:false` açık olan herkeste "Ne dedi?" bayrağını hemen söndürür, istemci tamponunu siler.

### availability.py `/api`: müsaitlik bulucu
Mesaj `kind=plan`, `meta={title, days:[ms] (her günün ilk saati, en çok 7), hours:1-24, picked: null|{start,event_id|null}}`. Saatler mutlak zamandır. `cells` gün gün, saat saat `"0101..."`.
- `POST /channels/{id}/availability {title,days,hours}` → Message · `GET /messages/{id}/availability` → `{people:[{user,cells}]}` · `PUT /messages/{id}/availability {cells}` (hepsi 0 ise siler; seçildiyse ya da günleri geçtiyse 409)
- `POST /messages/{id}/availability/pick {start}` → Message: tabloyu açan ya da MANAGE_MESSAGES/MANAGE_EVENTS. Seçende MANAGE_EVENTS varsa etkinlik de açılır.

### capsules.py `/api`: zaman kapsülü
- `POST /channels/{id}/capsules {content,attachments?:[{url,w?,h?}] (4, görsel ya da video),open_at}` → Message (`kind=capsule`, `meta={open_at,opened}`; 1 dakika - 5 yıl, kişi başı 50 kapalı) · `DELETE /capsules/{mesaj}` yalnızca yazan, açılmadan.
- İçerik açılana dek yalnızca `capsules` tablosundadır; yazana bile hiçbir yanıtta gitmez. Zamanı gelince üç saniye içinde `message_update` (içerik, ekler) ve `system` mesajı (`event:"capsule"`) gelir.

### albums.py `/api`: ortak albümler
Albüm bir sohbete bağlıdır: kanalı gören görür, SEND ve ATTACH yetkisi olan ekler. Sohbette 50 albüm, albümde 500 fotoğraf; dosyalar yükleyenin kotasındadır.
- `GET /channels/{id}/albums` → `[{id,channel_id,name,by,covers:[url],count,editable}]` (sunucuda görülebilen öteki kanallarınki de) · `POST /channels/{id}/albums {name}` · `PATCH|DELETE /albums/{id}` (açan ya da MANAGE_MESSAGES)
- `GET /albums/{id}` → albüm + `items:[{id,url,w,h,caption,by,created_at,editable}]` · `POST /albums/{id}/items {items:[{url,w?,h?}] (20), message_id?}` → `{added}`. `message_id` ile o mesajın fotoğrafı eklenir; albümü görenlerin hepsi mesajı da görebilmelidir (fotoğrafın sahibi serbest). Başkasınınki mesajla birlikte silinir.
- `PATCH /album-items/{id} {caption}` · `DELETE /album-items/{id}`: ekleyen, dosyanın sahibi ya da MANAGE_MESSAGES.

### decide.py `/api`
`POST /channels/{id}/decide {type: wheel|who, title?, options?:[2-24], users?:[2-24]}` → Message (`kind=roll`, `meta={type,title,options,users,result: dizin}`). Sonucu sunucu `secrets` ile seçer.

### media.py
`POST /api/uploads` ham gövde, başlıklar `Content-Type`, `X-Filename` (encodeURIComponent) → `{url,name,size,type}` (en çok 25 MB) · `DELETE /api/uploads/{id}` (vazgeçilen ya da düzenlenip değiştirilen dosya; yalnızca yükleyen, kullanılıyorsa durur) · `GET /uploads/{id}` (Range destekli; görsel/ses/video dışındakiler indirme olarak)

## WebSocket `/ws`: `{"t":ad,"d":veri}`

Bağlanınca `ready {config,me,servers:[Server],dms:[Channel],relations:[{kind:friend|in|out|blocked,since,user}],streaks:[Streak],unseen:n (arkadaşlık istekleri hariç),voice:{channelId:[VoiceState]},calls:[{channel_id,from:User,age:ms}] (kişiyi şu anda çaldıran aramalar),saved:[mesajId],reminders:[Reminder],scheduled:[Scheduled],drafts:[Draft]}`. Kapanış kodları: 4001 = oturum yok ya da kapatıldı, 1009 = ileti 128 bin karakteri aştı, 1013 = istemci yetişemedi ya da 20'den fazla bağlantısı var. `rtc` ve `dm_rtc` dışındaki istemci olayları en çok 4096 karakterdir.

### Sunucudan
- `message {message,nonce,server_id}` · `message_update Message` · `message_delete {id,channel_id,thread_id,last_message_id}` · `reaction {message_id,channel_id,reactions}` · `typing {channel_id,thread_id,user}` · `read {channel_id,last_read_id,mentions}` (kendi cihazlarına) · `dm_read {channel_id,user_id,last_read_id}` (özel sohbette karşı taraf okudu) · `mention {channel_id,mentions}` (yeni okunmamış bahsetme sayısı)
- `user_update User` · `me_update Me` · `relation {user,kind|null,since}` · `notification Notification` · `streak Streak` (arkadaşlardan biri günün ilk mesajını yazdı) · `seen null` (bildirimler başka sekmede okundu) · `saved {message_id,saved}` · `draft Draft` (kendi cihazlarına; `v:0` silindi) · `reminders [Reminder]` · `scheduled [Scheduled]` (ikisi de her değişiklikte tam liste)
- `server_add Server` · `server_update {id, ...değişen alanlar}` · `server_remove {id,reason: left|kicked|banned|deleted}` · `server_refresh Server` (rol/yetki/kanal görünürlüğü değişince kişiye özel tam hal)
- `channel_create Channel` · `channel_update Channel` · `channel_delete {id,server_id}` (özel sohbetler için de; oluşturma kişiye özel haldedir) · `channels_order {server_id,items:[{id,category,position}]}` · `channel_history {channel_id}` (Discord'dan eski mesajlar araya girdi, baştan alın) · `discord {server_id}` (köprü durumu değişti; yöneticilere)
- `member_add {server_id,member}` · `member_update {server_id,member}` · `member_remove {server_id,user_id}` · `emojis {server_id,emojis}`
- `availability {message_id,user,cells}` · `album {channel_id,server_id,id}` (albüm değişti, yeniden alın) · `ambience {channel_id,state:null|{levels:{yagmur|somine|kafe|tren|deniz:0-100},by:User}}` (oda havası; odadakilere ve yeni katılana). İstemci `ambience {levels|null}` gönderir: odada olmalı; başkasının ayarını o odadayken yalnızca MUSIC ya da MOVE değiştirir, oda boşalınca silinir
- `event_update {server_id,event}` · `event_delete {server_id,id}` · `story Story` · `story_delete {id}` · `post Post + {friend}` (arkadaşlara, herkese açıksa takipçilere; her alıcıya kendi gördüğü hâli) · `post_update {id,likes?,comments?,reposts?}` · `post_delete {id}`
- `dm_rtc {from,channel_id,sid,data}` (doğrudan dosya gönderimi, bkz. Kişiden kişiye)
- Ses: `voice {channel_id,states:[VoiceState]}` · `voice_joined {channel_id,peers:[userId],session}` (yalnızca katılana) · `voice_kicked {reason: moved|elsewhere|removed, channel_id, by?:User|null}` (`by` taşıyan ya da çıkaran yetkili) · `voice_muted {channel_id,muted,by:User}` (yalnızca susturulana: bir yetkili mikrofonunu kapattı ya da açtı) · `voice_stop {channel_id,what:screen|video,by:User}` (yetkili yayını ya da kamerayı durdurdu; istemci yakalamayı bırakır) · `rtc {from,channel_id,data}` · `sound {channel_id,user_id,sound,url?,name?}` (`sound` hazır sesin adı ya da yüklenmiş ses için `c<id>`; ikincisinde `url` ve `name` da gelir) · `sounds {server_id|null}` (liste değişti, yeniden alın) · `call {channel_id,from:User}` (özel sohbette arama başladı) · `call_end {channel_id}` · `call_busy {channel_id,user}` (arayana: aranan başka bir seste, telefonu yine çalıyor) · `watch {channel_id,state|null,now}` · `voice_emoji {channel_id,user_id,emoji}`
- Oyun: `party_start {message_id,channel_id,game,by:User}` (oyunculara) · `party {message_id,game,phase,turn,host,ends_at,total,now,players:[{id,here,score,gained,done}],users?:[User],...}` kişiye özel tam durum · `party_draw {message_id,turn,ops}` · `party_chat {message_id,kind: guess|correct|close|inner|join|leave,user_id,text}` (`close` yalnızca tahmin edene, `inner` yalnızca bilenlere ve çizene) · `word_friend {day}` (arkadaş günün kelimesini bitirdi)
  - ciz: `phase` ready|choose|draw|drawn|wait, `round, rounds, drawer, reason: time|all|left, word|null, choices` (çizene), `mask:[harf|""|" "]`, açılışta `ops`. bilgi: `phase` ready|question|answer|wait, `rounds, question:{category,text,options}, picked, answered`, yanıt açılınca `answer, counts:[4]`. Biten: `phase` done|cancelled, `results`.
- Müzik: `music {channel_id,state|null,now}` (odadakilere; `state={current:Track,queue,past,playing,pos,at,repeat: off|one|all,dj,host:id,votes:[id],need}`, konum hesabı `watch` ile aynı; yeni parçada `at` yaklaşık 0,4 sn ileridedir, herkes o anda başlatır) · `music_bot {channel_id,track:{kind,id,title,artist,playing}|null}` (kanalı gören herkese; açılışta `ready.music` = `{kanal: track}`) · `music_note {channel_id,text}`
- `pong d` (`ping {at}` gönderilirse `{at, now: sunucu saati}` döner) · `error {message,for}`

### İstemciden
- `ping any` · `idle bool` · `typing {channel_id,thread_id?}`
- `voice_join {channel_id,muted,deaf,session?,seat?}` (`seat`: kopmadan önceki sandalye; doluysa ilk boş olan verilir; `session`: kopunca geri dönerken önceki `voice_joined` değeri; bu arada başka cihazdan katılındıysa `voice_kicked elsewhere` gelir) · `voice_leave` · `voice_state {muted?,deaf?,video?,screen?,replay?,noclip?,clip?:userId|null,seat?:0-63,lean?:userId|null}` (dolu sandalye 409, odada olmayana `lean` 422; `replay` sunucu izin vermiyorsa, `clip` o kişi yayında değilse ya da `noclip` ise 403) · `voice_mod {user_id,action:mute|unmute|stop_screen|stop_cam|kick|move,channel_id?}` (`move`, `kick` MOVE; diğerleri TIMEOUT ister, hedefin rütbesi daha düşük olmalı) · `rtc {to,data}` (yalnızca aynı ses kanalındakiler) · `sound {sound}` (`c<id>` yalnızca bu sunucunun ya da gönderenin kendi sesi olabilir) · `voice_emoji {emoji}` · `call_decline {channel_id}`
- `party_open {message_id}` · `party_close` · `party_pick {message_id,index}` · `party_guess {message_id,text}` · `party_answer {message_id,turn,index}` · `party_draw {message_id,turn,ops}`. Tuval 1000×750; `ops`: `["s",renk 0-11,kalınlık 0-3,x,y,…]` çizgi, `["p",x,y,…]` sürdür, `["f",renk,x,y]` doldur, `["u"]` geri al, `["c"]` temizle. İstemci 120 ms'de bir toplu gönderir.
- `dm_rtc {channel_id,sid,data}` (yalnızca engelsiz birebir sohbetin iki üyesi; `sid` `[a-z0-9]{8,32}`; `data` nesne, en çok 16 bin karakter; dakikada en çok 30 yeni aktarım)
- `music {action, key?, ...}`: `play|pause|prev|shuffle|clear|stop`, `seek {pos}`, `next|vote|end|fail {key}`, `jump|remove {key}`, `move {key,to}`, `repeat {mode}`, `dj {on}`, `meta {key,length,title?}` (oynatıcının öğrendiği süre). `end` ve `fail` yalnızca `key` hâlâ çalan parçaysa geçer; `fail` odanın çoğunluğunda oynamayan parçayı atlar.
- `watch {action: add|play|pause|seek|skip|remove|stop, url?,title?,pos?,index?}`. `state={queue:[{id,title,by:User}],index,playing,pos(sn),at(ms)}`; geçerli konum = playing ? pos + (sunucu_şimdi-at)/1000 : pos. Sunucu saati farkı `now` alanından bulunur.

Bir kullanıcı aynı anda tek ses kanalındadır ve tek bağlantıdan konuşur; ikinci sekmeden katılırsa ilki `voice_kicked elsewhere` alır.

## Kişiden kişiye (WebRTC veri kanalları)

İçerik sunucudan geçmez, sunucu yalnızca tanıştırır.

**Doğrudan gönderim.** Sunucu `dm_rtc` iletisini karşı tarafın bütün bağlantılarına yollar; ilk yanıt veren bağlantı aktarımın sahibi olur, kişinin diğer bağlantıları `data:{taken:true}` alır. Taraflardan birinin bağlantısı kapanınca öbürüne `data:{gone:true}` gider; geri dönen istemci aynı `sid` ile sürdürür. `data` içeriği istemciler arasındadır:
`offer {name,size}` → `accept:true, at` (alıcının elindeki bayt) → `gen, desc` / `gen, cand` (her deneme yeni bağlantıdır, `gen` artar) · `again:true` (gönderen kopunca konum sorar, alıcı yine `accept` yollar) · `done:true` · `end: rejected|cancelled|closed|route|offline|silent|file|disk|corrupt|done`.
Kanal `dosya` (negotiated, id 0): 64 KB'lık ikili parçalar, her 1 MB blok sonunda `{at,n,hash}` (SHA-256, base64); alıcı doğrulayıp yazınca `{ack:bayt}`. Onaysız en çok 16 MB yolda olur. TURN adresleri kullanılmaz.

**Ses bağlantısı.** `sinyal` (id 0) ve `tahta` (id 1) kanalları. Tahta iletileri: `hi {d:özet,o:açık}`, `want`, `s {c,g}` + `i {list,d}` (tam durum), `a` (süren çizgi), `x` (vazgeçildi), `i` (biten kayıt), `d` (geri al), `c {t}` (temizle), `m {p}` (imleç), `o {o}`. Kayıtlar sıra saatiyle (`t`) birleşir; hangi sırayla gelirse gelsin sonuç aynıdır. Kanalı bilmeyen eski istemci `hi` göndermez.
