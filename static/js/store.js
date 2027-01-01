// Uygulamanın tek durumu + olay yayıcı. Görünümler on() ile dinler; durumu yalnızca socket.js ve main.js değiştirir.
export const S = {
  me: null,
  servers: new Map(),    // id → Server
  dms: new Map(),        // id → Channel
  users: new Map(),      // id → User (en güncel kart)
  relations: new Map(),  // userId → {kind, since}
  streaks: new Map(),    // userId → {count, best, day, my_day, their_day}, bkz. streaks.js
  members: new Map(),    // serverId → Map(userId → Member), ilk ihtiyaçta yüklenir
  voice: new Map(),      // channelId → [VoiceState]
  places: new Map(),     // userId → {voice, server_id, channel_id}: arkadaşların nerede
  unseen: 0,
  saved: new Set(),      // kaydedilen mesajların kimlikleri
  drafts: [],            // açılışta sunucudaki taslaklar, sonrası drafts.js'te
  reminders: [], scheduled: [], // sunucunun son gönderdiği tam listeler
  config: { ice: [], turn: false, gifs: false, max_upload: 25 * 1024 * 1024 },
  route: { name: "home" },
  online: false,         // WebSocket bağlı mı
  ping: null,            // sunucuya gidiş-dönüş (ms)
  retryAt: 0,            // bağlantı yokken sıradaki deneme zamanı
};

const listeners = new Map();
/** Dinler; aboneliği kaldıran fonksiyonu döndürür. Birden çok olay boşlukla ayrılır. */
export function on(events, fn) {
  const names = events.split(" ");
  for (const n of names) (listeners.get(n) || listeners.set(n, new Set()).get(n)).add(fn);
  return () => names.forEach(n => listeners.get(n)?.delete(fn));
}
export function emit(event, data) {
  for (const fn of [...(listeners.get(event) || [])]) {
    try { fn(data, event); } catch (e) { console.error(`[${event}]`, e); }
  }
}

export const PERM = Object.fromEntries(["ADMIN", "MANAGE_SERVER", "MANAGE_ROLES", "MANAGE_CHANNELS", "KICK", "BAN", "MANAGE_MESSAGES", "TIMEOUT",
  "SEND", "ATTACH", "CONNECT", "SPEAK", "STREAM", "MENTION_ALL", "MANAGE_EVENTS", "INVITE", "MOVE", "MUSIC"].map((n, i) => [n, 1 << i]));

export function channel(id) {
  if (S.dms.has(id)) return S.dms.get(id);
  for (const s of S.servers.values()) { const c = s.channels.find(c => c.id === id); if (c) return c; }
  return null;
}
export const serverOf = ch => ch?.server_id ? S.servers.get(ch.server_id) : null;
export const can = (serverId, perm) => !serverId || !!((S.servers.get(serverId)?.perms || 0) & perm);

/** Kanalda yazabilir miyim? (rol kısıtı dahil; son söz sunucunun) */
export function canSend(ch) {
  const s = serverOf(ch);
  if (!s) return true;
  if (!(s.perms & PERM.SEND)) return false;
  return !!(s.perms & PERM.ADMIN) || !ch.send_roles.length || ch.send_roles.some(r => s.my_roles.includes(r));
}

/** Görmeme izin verilen yer (scord/nerede.py) → etkinlik. Ses kanalı elle yazılanın önüne geçer, açık sunucu arkasında kalır. */
function whereIs(id, typed) {
  const p = S.places.get(id), s = p && S.servers.get(p.server_id), c = p?.channel_id && channel(p.channel_id);
  if (p?.voice && (c || s || !p.server_id)) return c ? { type: "voice", name: c.name, details: s?.name, channel_id: c.id } : { type: "voice", name: s?.name || "Özel arama", channel_id: null };
  return typed || (s ? { type: "server", name: s.name, server_id: s.id } : null);
}
/** Kartı günceller ve en güncel halini döndürür. typed: kişinin elle yazdığı etkinlik. */
export function putUser(u) {
  if (u?.id) { const next = { ...S.users.get(u.id), ...u }; if ("activity" in u) next.typed = u.activity; next.activity = whereIs(u.id, next.typed); S.users.set(u.id, next); }
  return S.users.get(u?.id) || u;
}
export const user = id => S.users.get(id) || { id, name: "Bilinmeyen", username: "?", accent: "#8a8f98", status: "offline", custom: { emoji: "", text: "" } };

export const memberOf = (serverId, userId) => S.members.get(serverId)?.get(userId);
/** Rol rengini temada okunur açıklığa çeker (metin için). */
export const readable = c => c ? `oklch(from ${c} clamp(var(--name-min), l, var(--name-max)) c h)` : "";
/** Sunucudaki görünen ad ve renk (rütbeli ilk renkli rol). */
export function display(u, serverId) {
  const fresh = user(u.id).username === "?" ? u : user(u.id);
  const m = serverId && memberOf(serverId, u.id);
  const role = m && S.servers.get(serverId)?.roles.find(r => r.color && m.roles.includes(r.id));
  return { ...fresh, name: m?.nick || fresh.name, color: readable(role?.color) };
}

/** Yalnızca metin konabilen yerlerde (ipucu, bildirim başlığı) bot adının yanına yazılır; öğe konabilen yerde ui.js botTag. */
export const named = u => u.discord ? `${u.name} (Discord${u.bot ? " botu" : ""})` : u.bot ? `${u.name} (bot)` : u.name;
/** Kaç kişi: botlar her zaman ayrı sayılır. */
export const crowd = s => `${s.bots ? `${s.bots} bot, ` : ""}${s.member_count} üye`;

export const dmPeer = ch => ch.members?.find(m => m.id !== S.me.id) || ch.members?.[0];
export function channelName(ch) {
  if (ch.kind === "dm") return user(dmPeer(ch)?.id).name;
  if (ch.kind === "group") return ch.name || ch.members.filter(m => m.id !== S.me.id).map(m => m.name).join(", ") || "Boş grup";
  return ch.name;
}
export const isUnread = ch => ch.last_message_id > (ch.last_read_id || 0);
/** Süren odak saati {until, allow} ya da null. */
export const focusHour = () => S.me?.focus?.until > Date.now() ? S.me.focus : null;
/** Bu kişiden ya da sunucudan gelen haber şu an susturulmuş mu? Odak saatinde izinliler geçer. */
export const hushed = (userId, serverId) => { const f = focusHour(); return f ? !f.allow.includes(`u${userId}`) && !f.allow.includes(`s${serverId}`) : S.me?.status === "dnd"; };
export const relation = id => S.relations.get(id)?.kind || null;

// ── Tercihler: sunucuda hesaba bağlı saklanır, anında uygulanır ──
export const DEFAULTS = {
  theme: "klasik", accent: "", density: "rahat", fontSize: 15, motion: "tam", background: "yok",
  enterSends: true, clock24: true, showXp: true, embeds: true, shrink: true, receipts: true,
  sounds: true, effectPack: "classic", soundVolume: 60, desktop: false, notifyDm: true, notifyMention: true, notifyFriends: true, muted: {}, notify: {},
  micId: "", speakerId: "", cameraId: "", inputVolume: 100, outputVolume: 100, noise: true, echo: true, gain: true,
  voiceMode: "ses", pttKey: "Backquote", sensitivity: 35, quality: "yuksek", latency: "dusuk", userVolumes: {}, screenFps: 30,
  streamDraw: "arkadas", ambMix: {}, ambVolume: 60, // yayına kim çizebilir: kapali | arkadas | herkes; ambMix: {ortam sesi: 0-100}
  musicVolume: 50, musicDuck: false, duckAmount: 70, musicEq: { bass: 0, mid: 0, treble: 0 },
  emoticons: true, autoImages: false, translateOk: false, translateRead: "tr", translateTo: "en", voiceKeys: false, friendRequests: "everyone", // sonuncuyu sunucu da okur
  screenSize: "1080p", screenMode: "netlik", screenKbps: 0, screenAudio: true, screenQuick: false, screenDevice: "", globalKeys: true, deskTip: true, camSize: "720p", camFps: 30, camQuick: false, // 0 kbps = otomatik; "Quick" pencereyi atlar
  voiceFilter: "yok", selfPreview: true,
  voiceView: "kutular", spatial: "hafif", tableScene: "", // kutular | masa; 3B ses: kapali | hafif | tam (yalnızca masada); "" odanın sahnesi
  leveling: false, replay: false, replayRate: 1, clipAllow: true, micChecked: false, miniCompact: false, localMuted: {}, hiddenCams: {}, // replay: "Ne dedi?"; localMuted, hiddenCams: {kişi: true}, yalnızca bende
  boardVolume: 100, soundLevels: {}, hotkeys: {}, // soundLevels: {ses: 0-100}; hotkeys: {eylem: "Ctrl+Shift+M"}, bkz. hotkeys.js
  // Görünüm (bkz. look.js). theme: tema kimliği ya da "ozel-<id>"; themes: {id: {name, c: 42 hane}}; wall: {url, dim, blur, all} | null
  themes: {}, themeAuto: "kapali", themeDay: "gun", themeNight: "klasik", dayFrom: "06:00", dayTo: "18:00", font: "onest", zoom: 100, contrast: false,
  chatStyle: "duz", bubble: "yumusak", emojiSize: "orta", wall: null, wallMove: true, channelWalls: true, streamer: "yayin", focusSide: true,
  themeFont: true, themeSound: true, themeFavs: [], serverThemes: {}, // karakterli temanın yazı tipi ve sesi; yıldızlı temalar; {sunucu: önerdiği tema kabul edildi mi}
  // Kolaylıklar: undoSend saniye (0 kapalı), dblReact emoji ("" kapalı), catchupAfter saat (0 kapalı), snippets [{k, t}], favs ["k<kanal>" | "u<kişi>"], bookmarks {kanal: mesaj}, focusAllow son odak saatinin izinlileri
  undoSend: 5, dblReact: "❤️", swipeReply: true, smartPaste: true, formatBar: true, draftSync: true, usedFirst: true, catchupAfter: 3, snippets: [], favs: [], bookmarks: {}, focusAllow: [],
  moveLevel: "normal", msgFx: true, wordFx: true, // Hareket yoğunluğu: sade | normal | coskulu; mesaj efektleri ve kutlama sözcükleri (bkz. fx.js)
  decor: true, // başkalarının koleksiyon süsleri görünsün mü (decor.js)
  arayuzSoruldu: false, // Sokak bir kez önerildi mi; seçimin kendisi cihazdadır (look.js arayuz())
  eklenti: null, eklentiAyar: {}, gifFavs: [], whereabouts: "friends", tz: null, // bkz. kanca.js; eklenti null = hazır "Sade" seçimi; whereabouts: everyone | friends | nobody (sunucu okur)
  akisSira: "ilgi", gundemKapali: [], // Senin için sekmesi: ilgi | tarih; gösterilmeyen gündem kaynakları (bkz. views/feed-tools.js)
  perfMode: "oto", perfMeter: false, // Performans modu: kapali | oto | acik (bkz. perf.js)
};
export const pref = key => S.me?.settings?.[key] ?? DEFAULTS[key];
// Bildirim düzeyi: all | mentions | none. `muted` eski kayıttır (sessize alınmış = none), okunur ama artık yazılmaz.
/** Sohbete ya da sunucuya özel seçim; yoksa null. */
export const ownLevel = id => pref("notify")[id] || (pref("muted")[id] ? "none" : null);
export const isMuted = id => ownLevel(id) === "none";
/** Kanalda geçerli düzey: kanalınki, yoksa sunucununki; ikisi de yoksa sunucuda bahsetmeler, özel sohbette hepsi. */
export const levelOf = ch => ownLevel(ch.id) || (ch.server_id ? ownLevel(ch.server_id) || "mentions" : "all");
/** null: kendi seçimini kaldırır. */
export function setLevel(id, level) {
  const { [id]: _, ...notify } = pref("notify"), { [id]: old, ...muted } = pref("muted");
  if (old) setPref("muted", muted);
  setPref("notify", level ? { ...notify, [id]: level } : notify);
}
let pending = {}, flying = {}, timer;
/** Sunucudan gelen tercihlerin üstüne henüz yazılmamış olanları koyar; hızlı art arda değişiklik geri sıçramaz. */
export const withPending = settings => ({ ...settings, ...flying, ...pending });
export function setPref(key, value) {
  S.me.settings = { ...S.me.settings, [key]: value };
  pending[key] = value;
  emit("prefs", key);
  clearTimeout(timer);
  timer = setTimeout(async () => {
    const settings = flying = pending; pending = {};
    try { await (await import("./api.js")).patch("/me", { settings }); }
    catch (e) { emit("error", { message: "Tercihler kaydedilemedi. " + e.message }); }
    if (flying === settings) flying = {};
  }, 500);
}
// Beklerken sayfa kapanırsa son değişiklik yitmesin
addEventListener("pagehide", () => {
  if (Object.keys(pending).length) fetch("/api/me", { method: "PATCH", keepalive: true, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ settings: pending }) }).catch(() => {});
});
