"""SQLite katmanı.

Tek bağlantı, yalnızca olay döngüsünden kullanılır: iki `await` arasındaki sorgular
birbirine karışmaz. Bu yüzden veritabanına dokunan uçlar `async def` olmalıdır.
shortcut: tek süreç, birden fazla worker gerekirse Postgres'e geçin.
"""
import os
import sqlite3
from contextlib import contextmanager
from pathlib import Path

LEGACY_FILE = Path(os.environ.get("SCORD_DATABASE_FILE", "rooms.json"))
DB_FILE = Path(os.environ.get("SCORD_DB", LEGACY_FILE.parent / "scord.db"))
UPLOAD_DIR = Path(os.environ.get("SCORD_UPLOADS", DB_FILE.parent / "uploads"))

SCHEMA = """
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY, username TEXT NOT NULL UNIQUE COLLATE NOCASE, name TEXT NOT NULL,
  pass TEXT NOT NULL, avatar TEXT, banner TEXT, accent TEXT NOT NULL DEFAULT '#f5a524',
  bio TEXT NOT NULL DEFAULT '', pronouns TEXT NOT NULL DEFAULT '', birthday TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'online', custom_emoji TEXT NOT NULL DEFAULT '', custom_text TEXT NOT NULL DEFAULT '',
  dm_policy TEXT NOT NULL DEFAULT 'everyone', settings TEXT NOT NULL DEFAULT '{}');
CREATE TABLE IF NOT EXISTS sessions(
  token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
  agent TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS servers(
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, icon TEXT, banner TEXT, description TEXT NOT NULL DEFAULT '',
  owner_id INTEGER NOT NULL, invite TEXT NOT NULL UNIQUE, public INTEGER NOT NULL DEFAULT 0,
  welcome TEXT NOT NULL DEFAULT '', welcome_channel INTEGER, legacy TEXT);
CREATE TABLE IF NOT EXISTS roles(
  id INTEGER PRIMARY KEY, server_id INTEGER NOT NULL REFERENCES servers ON DELETE CASCADE,
  name TEXT NOT NULL, color TEXT NOT NULL DEFAULT '', position INTEGER NOT NULL DEFAULT 0,
  perms INTEGER NOT NULL DEFAULT 0, hoist INTEGER NOT NULL DEFAULT 0, is_default INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS roles_server ON roles(server_id);
CREATE TABLE IF NOT EXISTS members(
  server_id INTEGER NOT NULL REFERENCES servers ON DELETE CASCADE, user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
  nick TEXT NOT NULL DEFAULT '', joined_at INTEGER NOT NULL, xp INTEGER NOT NULL DEFAULT 0, xp_at INTEGER NOT NULL DEFAULT 0,
  timeout_until INTEGER NOT NULL DEFAULT 0, position INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(server_id, user_id)) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS members_user ON members(user_id);
CREATE TABLE IF NOT EXISTS member_roles(
  server_id INTEGER NOT NULL, user_id INTEGER NOT NULL, role_id INTEGER NOT NULL REFERENCES roles ON DELETE CASCADE,
  PRIMARY KEY(server_id, user_id, role_id),
  FOREIGN KEY(server_id, user_id) REFERENCES members(server_id, user_id) ON DELETE CASCADE) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS bans(
  server_id INTEGER NOT NULL REFERENCES servers ON DELETE CASCADE, user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
  reason TEXT NOT NULL DEFAULT '', by_id INTEGER NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY(server_id, user_id)) WITHOUT ROWID;
-- Susturulmuşken ayrılanın kalan süresi: çıkıp girmek susturmayı kaldırmaz.
CREATE TABLE IF NOT EXISTS timeouts(
  server_id INTEGER NOT NULL REFERENCES servers ON DELETE CASCADE, user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
  until INTEGER NOT NULL, PRIMARY KEY(server_id, user_id)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS emojis(
  id INTEGER PRIMARY KEY, server_id INTEGER NOT NULL REFERENCES servers ON DELETE CASCADE, name TEXT NOT NULL, url TEXT NOT NULL,
  UNIQUE(server_id, name));
CREATE TABLE IF NOT EXISTS audit(
  id INTEGER PRIMARY KEY, server_id INTEGER NOT NULL REFERENCES servers ON DELETE CASCADE,
  actor_id INTEGER NOT NULL, action TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '');
CREATE INDEX IF NOT EXISTS audit_server ON audit(server_id, id);
CREATE TABLE IF NOT EXISTS events(
  id INTEGER PRIMARY KEY, server_id INTEGER NOT NULL REFERENCES servers ON DELETE CASCADE, creator_id INTEGER NOT NULL,
  title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', location TEXT NOT NULL DEFAULT '', cover TEXT,
  starts_at INTEGER NOT NULL, reminded INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS event_rsvp(
  event_id INTEGER NOT NULL REFERENCES events ON DELETE CASCADE, user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
  PRIMARY KEY(event_id, user_id)) WITHOUT ROWID;

-- kind: text | voice (sunucu), dm | group (özel). view_roles/send_roles: JSON rol listesi, boş = herkes.
CREATE TABLE IF NOT EXISTS channels(
  id INTEGER PRIMARY KEY, server_id INTEGER REFERENCES servers ON DELETE CASCADE, kind TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '', topic TEXT NOT NULL DEFAULT '', category TEXT NOT NULL DEFAULT '', icon TEXT,
  position INTEGER NOT NULL DEFAULT 0, slowmode INTEGER NOT NULL DEFAULT 0, bitrate INTEGER NOT NULL DEFAULT 96,
  view_roles TEXT NOT NULL DEFAULT '[]', send_roles TEXT NOT NULL DEFAULT '[]',
  owner_id INTEGER, dm_key TEXT UNIQUE, last_message_id INTEGER NOT NULL DEFAULT 0, legacy TEXT);
CREATE INDEX IF NOT EXISTS channels_server ON channels(server_id);
CREATE TABLE IF NOT EXISTS server_themes(server_id INTEGER PRIMARY KEY REFERENCES servers ON DELETE CASCADE, theme TEXT NOT NULL, name TEXT NOT NULL DEFAULT '', colors TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS table_scenes(channel_id INTEGER PRIMARY KEY REFERENCES channels ON DELETE CASCADE, scene TEXT NOT NULL); -- Masa görünümünün odadaki sahnesi
CREATE TABLE IF NOT EXISTS channel_looks(channel_id INTEGER PRIMARY KEY REFERENCES channels ON DELETE CASCADE, url TEXT NOT NULL, dim INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS channel_members(
  channel_id INTEGER NOT NULL REFERENCES channels ON DELETE CASCADE, user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
  closed INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(channel_id, user_id)) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS channel_members_user ON channel_members(user_id);
CREATE TABLE IF NOT EXISTS reads(
  user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE, channel_id INTEGER NOT NULL REFERENCES channels ON DELETE CASCADE,
  last_id INTEGER NOT NULL DEFAULT 0, mentions INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(user_id, channel_id)) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS reads_channel ON reads(channel_id);

-- kind: text | system | poll | game | voice. thread_id: konu başlığını açan mesaj.
CREATE TABLE IF NOT EXISTS messages(
  id INTEGER PRIMARY KEY, channel_id INTEGER NOT NULL REFERENCES channels ON DELETE CASCADE,
  author_id INTEGER, content TEXT NOT NULL DEFAULT '', kind TEXT NOT NULL DEFAULT 'text',
  reply_to INTEGER, thread_id INTEGER, attachments TEXT NOT NULL DEFAULT '[]', meta TEXT NOT NULL DEFAULT '{}',
  edited_at INTEGER, pinned INTEGER NOT NULL DEFAULT 0);
-- Gönderim anahtarı → mesaj: yanıtı kaybolan istek sunucu yeniden başlasa da ikinci kez yazılmaz.
CREATE TABLE IF NOT EXISTS sent(key TEXT PRIMARY KEY, message_id INTEGER NOT NULL) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS messages_channel ON messages(channel_id, id);
CREATE INDEX IF NOT EXISTS messages_thread ON messages(thread_id, id) WHERE thread_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS messages_author ON messages(author_id) WHERE kind <> 'system';
CREATE INDEX IF NOT EXISTS messages_reply ON messages(reply_to) WHERE reply_to IS NOT NULL;
CREATE INDEX IF NOT EXISTS messages_winner ON messages(json_extract(meta, '$.winner')) WHERE kind = 'game';
CREATE INDEX IF NOT EXISTS messages_pinned ON messages(channel_id) WHERE pinned = 1;
CREATE TABLE IF NOT EXISTS message_edits(
  message_id INTEGER NOT NULL REFERENCES messages ON DELETE CASCADE, content TEXT NOT NULL, at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS message_edits_message ON message_edits(message_id);
CREATE TABLE IF NOT EXISTS reactions(
  message_id INTEGER NOT NULL REFERENCES messages ON DELETE CASCADE, emoji TEXT NOT NULL,
  user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE, at INTEGER NOT NULL, PRIMARY KEY(message_id, emoji, user_id)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS poll_votes(
  message_id INTEGER NOT NULL REFERENCES messages ON DELETE CASCADE, user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
  option INTEGER NOT NULL, PRIMARY KEY(message_id, user_id, option)) WITHOUT ROWID;
CREATE VIRTUAL TABLE IF NOT EXISTS messages_fts USING fts5(content, content='messages', content_rowid='id', tokenize='unicode61 remove_diacritics 2');
CREATE TRIGGER IF NOT EXISTS messages_ai AFTER INSERT ON messages BEGIN
  INSERT INTO messages_fts(rowid, content) VALUES (new.id, new.content); END;
CREATE TRIGGER IF NOT EXISTS messages_ad AFTER DELETE ON messages BEGIN
  INSERT INTO messages_fts(messages_fts, rowid, content) VALUES ('delete', old.id, old.content); END;
CREATE TRIGGER IF NOT EXISTS messages_au AFTER UPDATE OF content ON messages BEGIN
  INSERT INTO messages_fts(messages_fts, rowid, content) VALUES ('delete', old.id, old.content);
  INSERT INTO messages_fts(rowid, content) VALUES (new.id, new.content); END;
CREATE TABLE IF NOT EXISTS uploads(
  id TEXT PRIMARY KEY, user_id INTEGER NOT NULL, name TEXT NOT NULL, size INTEGER NOT NULL, type TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS uploads_user ON uploads(user_id, size);

-- Kişisel kayıtlar. reminders.about=1: bir mesaj için kuruldu (mesaj silinince message_id boşalır, hatırlatıcı durur).
CREATE TABLE IF NOT EXISTS saved(
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
  message_id INTEGER NOT NULL REFERENCES messages ON DELETE CASCADE, UNIQUE(user_id, message_id));
CREATE INDEX IF NOT EXISTS saved_message ON saved(message_id);
-- "Cevap bekleyenler" listesinden kapatılanlar.
CREATE TABLE IF NOT EXISTS dismissed(
  user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE, message_id INTEGER NOT NULL REFERENCES messages ON DELETE CASCADE,
  PRIMARY KEY(user_id, message_id)) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS dismissed_message ON dismissed(message_id);
-- Yarım kalan mesajlar; gönderilince silinir. thread_id 0: kanalın kendisi. v: her yazışta artan sürüm.
CREATE TABLE IF NOT EXISTS drafts(
  user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE, channel_id INTEGER NOT NULL REFERENCES channels ON DELETE CASCADE,
  thread_id INTEGER NOT NULL DEFAULT 0, content TEXT NOT NULL, v INTEGER NOT NULL, PRIMARY KEY(user_id, channel_id, thread_id)) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS drafts_channel ON drafts(channel_id);
-- Odak saati: süreli "Rahatsız etme". prev: bitince dönülecek durum, allow: JSON ["u<kişi>" | "s<sunucu>"].
CREATE TABLE IF NOT EXISTS focus_hours(
  user_id INTEGER PRIMARY KEY REFERENCES users ON DELETE CASCADE, until INTEGER NOT NULL, prev TEXT NOT NULL, allow TEXT NOT NULL DEFAULT '[]');
CREATE TABLE IF NOT EXISTS reminders(
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
  message_id INTEGER REFERENCES messages ON DELETE SET NULL, about INTEGER NOT NULL DEFAULT 0, text TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS reminders_at ON reminders(at);
CREATE INDEX IF NOT EXISTS reminders_user ON reminders(user_id);
CREATE INDEX IF NOT EXISTS reminders_message ON reminders(message_id);
-- channel_id bilerek bağsızdır: kanal silinirse satır sessizce yok olmaz, sahibine haber verilir. error dolu: gönderilemedi, bekliyor.
CREATE TABLE IF NOT EXISTS scheduled(
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE, channel_id INTEGER NOT NULL,
  thread_id INTEGER, reply_to INTEGER, content TEXT NOT NULL DEFAULT '', attachments TEXT NOT NULL DEFAULT '[]',
  at INTEGER NOT NULL, error TEXT NOT NULL DEFAULT '');
CREATE INDEX IF NOT EXISTS scheduled_at ON scheduled(at);
CREATE INDEX IF NOT EXISTS scheduled_user ON scheduled(user_id);

-- kind: friend | out (istek gönderdi) | in (istek aldı) | blocked
CREATE TABLE IF NOT EXISTS relations(
  user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE, target_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
  kind TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY(user_id, target_id)) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS relations_target ON relations(target_id, kind);
CREATE TABLE IF NOT EXISTS notes(
  user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE, target_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
  text TEXT NOT NULL, PRIMARY KEY(user_id, target_id)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS notifications(
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
  kind TEXT NOT NULL, actor_id INTEGER, data TEXT NOT NULL DEFAULT '{}', seen INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS notifications_user ON notifications(user_id, id);
CREATE TABLE IF NOT EXISTS posts(
  id INTEGER PRIMARY KEY, author_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE, content TEXT NOT NULL DEFAULT '',
  media TEXT NOT NULL DEFAULT '[]', visibility TEXT NOT NULL DEFAULT 'friends', edited_at INTEGER);
CREATE INDEX IF NOT EXISTS posts_author ON posts(author_id, id);
CREATE TABLE IF NOT EXISTS post_likes(
  post_id INTEGER NOT NULL REFERENCES posts ON DELETE CASCADE, user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
  PRIMARY KEY(post_id, user_id)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS post_comments(
  id INTEGER PRIMARY KEY, post_id INTEGER NOT NULL REFERENCES posts ON DELETE CASCADE,
  author_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE, content TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS post_comments_post ON post_comments(post_id, id);
-- Akışın sosyal katmanı (akis.py). post_extra yalnızca alıntı, anket ya da dış bağlantı varsa yazılır; alıntılanan silinince quote_of durur.
CREATE TABLE IF NOT EXISTS post_extra(
  post_id INTEGER PRIMARY KEY REFERENCES posts ON DELETE CASCADE, quote_of INTEGER, link TEXT NOT NULL DEFAULT '',
  poll TEXT NOT NULL DEFAULT '', ends_at INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS post_extra_quote ON post_extra(quote_of) WHERE quote_of IS NOT NULL;
CREATE TABLE IF NOT EXISTS post_votes(
  post_id INTEGER NOT NULL REFERENCES posts ON DELETE CASCADE, user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
  option INTEGER NOT NULL, PRIMARY KEY(post_id, user_id)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS post_tags(
  tag TEXT NOT NULL, post_id INTEGER NOT NULL REFERENCES posts ON DELETE CASCADE, label TEXT NOT NULL, PRIMARY KEY(tag, post_id)) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS post_tags_post ON post_tags(post_id);
CREATE TABLE IF NOT EXISTS reposts(
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
  post_id INTEGER NOT NULL REFERENCES posts ON DELETE CASCADE, UNIQUE(post_id, user_id));
CREATE INDEX IF NOT EXISTS reposts_user ON reposts(user_id, id);
CREATE TABLE IF NOT EXISTS post_saves(
  user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE, post_id INTEGER NOT NULL REFERENCES posts ON DELETE CASCADE,
  at INTEGER NOT NULL, PRIMARY KEY(user_id, post_id)) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS post_saves_post ON post_saves(post_id);
CREATE TABLE IF NOT EXISTS post_hides(
  user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE, post_id INTEGER NOT NULL REFERENCES posts ON DELETE CASCADE,
  PRIMARY KEY(user_id, post_id)) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS post_hides_post ON post_hides(post_id);
CREATE TABLE IF NOT EXISTS comment_parents(
  comment_id INTEGER PRIMARY KEY REFERENCES post_comments ON DELETE CASCADE, parent_id INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS comment_likes(
  comment_id INTEGER NOT NULL REFERENCES post_comments ON DELETE CASCADE, user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
  PRIMARY KEY(comment_id, user_id)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS follows(
  user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE, target_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
  at INTEGER NOT NULL, PRIMARY KEY(user_id, target_id)) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS follows_target ON follows(target_id);
-- kind: kisi (value = kimlik) | kelime (value = küçük harfli). Yalnızca akışta geçerlidir.
CREATE TABLE IF NOT EXISTS feed_mutes(
  user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE, kind TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY(user_id, kind, value)) WITHOUT ROWID;
-- Gönderi silinse de rapor durur; content raporlandığı andaki metindir.
CREATE TABLE IF NOT EXISTS post_reports(
  id INTEGER PRIMARY KEY, post_id INTEGER NOT NULL, author_id INTEGER, reporter_id INTEGER NOT NULL, reason TEXT NOT NULL, note TEXT NOT NULL DEFAULT '',
  content TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'open', by_id INTEGER, UNIQUE(post_id, reporter_id));
CREATE TABLE IF NOT EXISTS stories(
  id INTEGER PRIMARY KEY, author_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE, media TEXT, text TEXT NOT NULL DEFAULT '',
  bg TEXT NOT NULL DEFAULT '', expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS story_views(
  story_id INTEGER NOT NULL REFERENCES stories ON DELETE CASCADE, user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
  reaction TEXT NOT NULL DEFAULT '', PRIMARY KEY(story_id, user_id)) WITHOUT ROWID;

-- Günler İstanbul'a göre sayılır (progress.today). day: ikisinin de yazdığı son gün; a_id < b_id.
CREATE TABLE IF NOT EXISTS streaks(
  a_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE, b_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
  a_day INTEGER NOT NULL DEFAULT 0, b_day INTEGER NOT NULL DEFAULT 0, day INTEGER NOT NULL DEFAULT 0,
  count INTEGER NOT NULL DEFAULT 0, best INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(a_id, b_id)) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS streaks_b ON streaks(b_id);
CREATE TABLE IF NOT EXISTS badges(
  user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE, id TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY(user_id, id)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS automod(server_id INTEGER PRIMARY KEY REFERENCES servers ON DELETE CASCADE, config TEXT NOT NULL);

-- Yönetim. reports/warnings: mesaj ve üyelik silinse de kayıt durur; content raporlandığı andaki metindir.
CREATE TABLE IF NOT EXISTS reports(
  id INTEGER PRIMARY KEY, server_id INTEGER NOT NULL REFERENCES servers ON DELETE CASCADE, channel_id INTEGER NOT NULL, message_id INTEGER NOT NULL,
  author_id INTEGER, reporter_id INTEGER NOT NULL, reason TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', content TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open', by_id INTEGER, done_at INTEGER, UNIQUE(message_id, reporter_id));
CREATE INDEX IF NOT EXISTS reports_server ON reports(server_id, status, id);
CREATE TABLE IF NOT EXISTS warnings(
  id INTEGER PRIMARY KEY, server_id INTEGER NOT NULL REFERENCES servers ON DELETE CASCADE, user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
  by_id INTEGER NOT NULL, reason TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS warnings_member ON warnings(server_id, user_id);
CREATE TABLE IF NOT EXISTS invites(
  code TEXT PRIMARY KEY, server_id INTEGER NOT NULL REFERENCES servers ON DELETE CASCADE, by_id INTEGER NOT NULL, created_at INTEGER NOT NULL,
  expires_at INTEGER, max_uses INTEGER NOT NULL DEFAULT 0, uses INTEGER NOT NULL DEFAULT 0) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS invites_server ON invites(server_id);
-- Geçici ses kanalı sohbeti: since'ten sonra yazılanlar `minutes` dakika sonra silinir.
CREATE TABLE IF NOT EXISTS ephemeral(channel_id INTEGER PRIMARY KEY REFERENCES channels ON DELETE CASCADE, minutes INTEGER NOT NULL, since INTEGER NOT NULL);
-- Site yöneticisinin başkalarının sunucularında yaptıkları.
CREATE TABLE IF NOT EXISTS site_owner(slot INTEGER PRIMARY KEY CHECK(slot=1), user_id INTEGER);
CREATE TABLE IF NOT EXISTS ban_key(slot INTEGER PRIMARY KEY CHECK(slot=1), value BLOB NOT NULL);
CREATE TABLE IF NOT EXISTS login_marks(
 token TEXT PRIMARY KEY REFERENCES sessions ON DELETE CASCADE, ip TEXT NOT NULL, device TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS marks_ip ON login_marks(ip);
CREATE INDEX IF NOT EXISTS marks_device ON login_marks(device);
CREATE TABLE IF NOT EXISTS site_bans(
 id INTEGER PRIMARY KEY, target INTEGER NOT NULL, username TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('account','ip','device')), value TEXT NOT NULL,
 reason TEXT NOT NULL, actor INTEGER NOT NULL, UNIQUE(kind,value));
CREATE TABLE IF NOT EXISTS site_log(id INTEGER PRIMARY KEY, actor_id INTEGER NOT NULL, server TEXT NOT NULL, action TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '');

-- Müzik botu. ref = "yt:kimlik" | "file:yükleme": geçmiş, silinen dosyayı temizlikten korumasın diye /uploads/ adresi yazılmaz.
CREATE TABLE IF NOT EXISTS music_history(
  id INTEGER PRIMARY KEY, channel_id INTEGER NOT NULL REFERENCES channels ON DELETE CASCADE, ref TEXT NOT NULL,
  title TEXT NOT NULL, artist TEXT NOT NULL DEFAULT '', length REAL NOT NULL DEFAULT 0, plays INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL,
  UNIQUE(channel_id, ref));
-- server_id boşsa kişisel liste.
CREATE TABLE IF NOT EXISTS music_playlists(
  id INTEGER PRIMARY KEY, owner_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE, server_id INTEGER REFERENCES servers ON DELETE CASCADE,
  name TEXT NOT NULL, items TEXT NOT NULL DEFAULT '[]');
CREATE INDEX IF NOT EXISTS music_playlists_owner ON music_playlists(owner_id);
CREATE INDEX IF NOT EXISTS music_playlists_server ON music_playlists(server_id);
CREATE TABLE IF NOT EXISTS music_settings(server_id INTEGER PRIMARY KEY REFERENCES servers ON DELETE CASCADE, dj INTEGER NOT NULL DEFAULT 0);

-- Ses panosuna yüklenen sesler: server_id doluysa sunucunun, user_id doluysa kişinin kendisinin. voice_rules satırı yoksa hepsi serbest.
CREATE TABLE IF NOT EXISTS sounds(
  id INTEGER PRIMARY KEY, server_id INTEGER REFERENCES servers ON DELETE CASCADE, user_id INTEGER REFERENCES users ON DELETE CASCADE,
  by_id INTEGER NOT NULL, name TEXT NOT NULL, url TEXT NOT NULL, length REAL NOT NULL);
CREATE INDEX IF NOT EXISTS sounds_server ON sounds(server_id);
CREATE INDEX IF NOT EXISTS sounds_user ON sounds(user_id);
CREATE TABLE IF NOT EXISTS voice_rules(server_id INTEGER PRIMARY KEY REFERENCES servers ON DELETE CASCADE, replay INTEGER NOT NULL, own_sounds INTEGER NOT NULL);

-- Günün Kelimesi: day = İstanbul günü (YYYY-MM-DD), guesses = JSON [sözcük], state: playing | won | lost
CREATE TABLE IF NOT EXISTS word_days(day TEXT PRIMARY KEY, word TEXT NOT NULL) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS word_plays(
  user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE, day TEXT NOT NULL, guesses TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'playing', PRIMARY KEY(user_id, day)) WITHOUT ROWID;

-- Canlı demo botları (bots.py). key: cast.json'daki karakter, "@meydan" gibi sunucu rehberi ya da boş (sessiz üye).
CREATE TABLE IF NOT EXISTS discord_lists(
 token TEXT PRIMARY KEY REFERENCES sessions ON DELETE CASCADE, guilds TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS discord_accounts(
 discord_id TEXT PRIMARY KEY, needs_password INTEGER NOT NULL DEFAULT 1, user_id INTEGER UNIQUE NOT NULL REFERENCES users ON DELETE CASCADE);
CREATE TABLE IF NOT EXISTS bots(user_id INTEGER PRIMARY KEY REFERENCES users ON DELETE CASCADE, key TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS bot_servers(server_id INTEGER PRIMARY KEY REFERENCES servers ON DELETE CASCADE, key TEXT NOT NULL);
-- Söylenenler: sahne kimliği ya da "r:kanal:tür:sıra" (hazır yanıt) → son söylendiği an, 0 = hiç. body: yapay zekânın yazdığı sahne. "ai:gün" satırında at o günkü çağrı sayısıdır. "p:sıra": botların açtığı anket; "t:konu:sunucu": at, konunun açıldığı gün.
CREATE TABLE IF NOT EXISTS bot_scenes(id TEXT PRIMARY KEY, at INTEGER NOT NULL, body TEXT NOT NULL DEFAULT '') WITHOUT ROWID;
-- Günlük görevler, yıldız ve koleksiyon (quests.py, cosmetics.py). day = progress.today().
CREATE TABLE IF NOT EXISTS quests(
  user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE, day INTEGER NOT NULL, id TEXT NOT NULL, slot INTEGER NOT NULL,
  done_at INTEGER, PRIMARY KEY(user_id, day, id)) WITHOUT ROWID;
-- Başka tabloda zamanı durmayan olayların günlük sayısı; ses türleri saniyedir.
CREATE TABLE IF NOT EXISTS day_counts(
  user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE, day INTEGER NOT NULL, key TEXT NOT NULL, n INTEGER NOT NULL,
  PRIMARY KEY(user_id, day, key)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS stars(user_id INTEGER PRIMARY KEY REFERENCES users ON DELETE CASCADE, earned INTEGER NOT NULL DEFAULT 0, spent INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS cosmetics(
  user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE, id TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY(user_id, id)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS cosmetics_worn(user_id INTEGER PRIMARY KEY REFERENCES users ON DELETE CASCADE, look TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS reactions_user ON reactions(user_id, at);
CREATE INDEX IF NOT EXISTS messages_games ON messages(id) WHERE kind = 'game';

-- Discord köprüsü (bridge.py). channel_id bilerek bağsızdır: kanal silinince Discord'daki webhook da kaldırılabilsin. sent: Discord'a gönderilen son SCORD mesajı,
-- cursor: görülen son Discord mesajı. webhook_token gizlidir, hiçbir uç döndürmez.
CREATE TABLE IF NOT EXISTS bridges(
  id INTEGER PRIMARY KEY, server_id INTEGER NOT NULL, channel_id INTEGER NOT NULL UNIQUE, guild_id INTEGER NOT NULL, guild_name TEXT NOT NULL,
  dc_id INTEGER NOT NULL UNIQUE, dc_name TEXT NOT NULL, webhook_id INTEGER NOT NULL, webhook_token TEXT NOT NULL, base TEXT NOT NULL,
  by_id INTEGER NOT NULL, by_name TEXT NOT NULL, paused INTEGER NOT NULL DEFAULT 0, error TEXT NOT NULL DEFAULT '', sent INTEGER NOT NULL, cursor INTEGER NOT NULL);
-- ours=1: SCORD'da yazıldı. place: Discord'da durduğu kanal ya da konu. edited: Discord'a gönderilen son düzenleme.
CREATE TABLE IF NOT EXISTS bridge_messages(
  discord_id INTEGER PRIMARY KEY, bridge_id INTEGER NOT NULL REFERENCES bridges ON DELETE CASCADE, message_id INTEGER NOT NULL,
  place INTEGER NOT NULL, ours INTEGER NOT NULL, edited INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS bridge_messages_message ON bridge_messages(message_id);
CREATE INDEX IF NOT EXISTS bridge_messages_bridge ON bridge_messages(bridge_id, message_id);
-- Discord kullanıcılarının tepkileri; user_id 0: botun SCORD'dakiler adına bıraktığı.
CREATE TABLE IF NOT EXISTS bridge_reactions(
  message_id INTEGER NOT NULL REFERENCES messages ON DELETE CASCADE, emoji TEXT NOT NULL, user_id INTEGER NOT NULL, PRIMARY KEY(message_id, emoji, user_id)) WITHOUT ROWID;

-- Eski rooms.json kimlikleri: aynı ad+parola ile kayıt olan kişi verisini geri alır.
CREATE TABLE IF NOT EXISTS legacy_members(legacy_id TEXT NOT NULL, server_id INTEGER NOT NULL REFERENCES servers ON DELETE CASCADE,
  role_id INTEGER, owner INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(legacy_id, server_id));
"""

con: sqlite3.Connection = None  # type: ignore[assignment]


def connect(path=None):
    global con
    if con:
        con.close()
    path = Path(path or DB_FILE)
    path.parent.mkdir(parents=True, exist_ok=True)
    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    con = sqlite3.connect(path, isolation_level=None, check_same_thread=False)
    con.row_factory = sqlite3.Row
    for pragma in ("journal_mode=WAL", "synchronous=NORMAL", "foreign_keys=ON", "busy_timeout=5000", "cache_size=-32000"):
        con.execute(f"PRAGMA {pragma}")
    con.executescript(SCHEMA)
    con.execute("INSERT OR IGNORE INTO ban_key VALUES(1, randomblob(32))")
    # Bu dağıtıma özel, yalnız ilk geçişte zaten var olan hesabı sabitle.
    if os.getenv("RENDER_EXTERNAL_HOSTNAME") == "scordgg.onrender.com":
        con.execute("""INSERT OR IGNORE INTO site_owner VALUES(1,
          (SELECT id FROM users WHERE username='sherlock' AND id NOT IN (SELECT user_id FROM bots)))""")
    con.execute("DELETE FROM sent WHERE message_id < (SELECT max(message_id) FROM sent) - ?", (7 * 86400_000 << 10,))  # bir haftadan eskiler


def rows(sql, *args):
    return con.execute(sql, args).fetchall()


def one(sql, *args):
    return con.execute(sql, args).fetchone()


def val(sql, *args):
    r = con.execute(sql, args).fetchone()
    return r[0] if r else None


def run(sql, *args):
    return con.execute(sql, args)


def insert(table, **cols):
    con.execute(f"INSERT INTO {table}({','.join(cols)}) VALUES({','.join('?' * len(cols))})", tuple(cols.values()))


def update(table, id_, **cols):
    if cols:
        con.execute(f"UPDATE {table} SET {','.join(c + '=?' for c in cols)} WHERE id=?", (*cols.values(), id_))


quiet_changes = 0  # yedeklemeyi gerektirmeyen yazmalar (bkz. cloud.save)


@contextmanager
def quiet():
    """İçindeki yazmalar tek başına yedek yükletmez: bot sohbeti. İç içe ve `await` ile kullanmayın."""
    global quiet_changes
    before = con.total_changes
    try:
        yield
    finally:
        quiet_changes += con.total_changes - before


@contextmanager
def tx():
    """Birden çok yazmayı tek parça yapar. İçinde `await` kullanmayın."""
    con.execute("BEGIN IMMEDIATE")
    try:
        yield
        con.execute("COMMIT")
    except BaseException:
        con.execute("ROLLBACK")
        raise
