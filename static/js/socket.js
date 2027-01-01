// WebSocket bağlantısı ve sunucu olaylarının S'ye işlenmesi. İşlenen her olay aynı adla emit edilir.
import { S, emit, putUser, channel, user, withPending } from "./store.js";
import { clock } from "./sync.js";

let ws, retry = 0, pingTimer, reconnectTimer, readyTimer, stopped = true, missed = 0;

export function connect() {
  stopped = false;
  clearTimeout(reconnectTimer);
  ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`);
  ws.onmessage = e => { const { t, d } = JSON.parse(e.data); receive(t, d); };
  // Bazı ara sunucular (Render) açılır açılmaz gelen 4001 kapanışını iletmez: oturum HTTP ile de sorulur, "ready" gelmeyen bağlantı yenilenir
  const mine = ws;
  fetch("/api/auth/me").then(r => { if ([401, 403].includes(r.status) && !stopped && ws === mine && !S.online) emit("unauthorized"); }).catch(() => {});
  readyTimer = setTimeout(drop, 12_000);
  ws.onclose = e => {
    clearInterval(pingTimer); clearTimeout(readyTimer);
    const was = S.online;
    S.online = false; S.ping = null;
    if (stopped) return;
    if (was) emit("offline");
    if (e.code === 4003 || e.code === 4001 && !was) return emit("unauthorized");
    const wait = Math.min(15000, 500 * 2 ** retry++) * (0.7 + Math.random() * 0.6);
    S.retryAt = Date.now() + wait; emit("retry"); // ses paneli geri sayar
    reconnectTimer = setTimeout(connect, wait);
  };
}
/** Kullanıcı isteyince: açık bağlantıyı bırakıp hemen yenisini kurar. */
export function reconnect() { if (stopped) return; clearTimeout(reconnectTimer); retry = 0; if (ws?.readyState < 2) drop(); clearTimeout(reconnectTimer); connect(); }
export function disconnect() { stopped = true; clearTimeout(reconnectTimer); clearTimeout(readyTimer); ws?.close(); }
addEventListener("online", () => { if (!stopped && !S.online && ws?.readyState === 3) { retry = 0; connect(); } });

/** Olay gönderir. Bağlantı yoksa düşer (kalıcı işler HTTP ile yapılır). */
export function send(t, d = null) {
  if (ws?.readyState === 1) ws.send(JSON.stringify({ t, d }));
}

/** Yanıtsız üç pingden sonra (uyku, ağ değişimi) tarayıcının fark etmesini beklemeden yeniden bağlanır. */
function ping() {
  if (++missed <= 3) return ask();
  drop();
}
const ask = () => send("ping", { at: performance.now() });
function drop() {
  const dead = ws, closed = dead.onclose;
  dead.onclose = dead.onmessage = null; dead.close(); closed({ code: 1006 });
}

function setPlaces(all) {
  const was = [...S.places.keys()]; S.places = new Map(Object.entries(all).map(([k, v]) => [+k, v]));
  for (const id of new Set([...was, ...S.places.keys()])) if (S.users.has(id)) putUser({ id });
}
function replaceChannel(ch) {
  const list = ch.server_id ? S.servers.get(ch.server_id)?.channels : null;
  const old = channel(ch.id);
  const next = { ...old, ...ch };
  if (list) { const i = list.findIndex(c => c.id === ch.id); if (i < 0) list.push(next); else list[i] = next; list.sort((a, b) => a.position - b.position || a.id - b.id); }
  else if (!ch.server_id) S.dms.set(ch.id, next);
}

const reducers = {
  ready(d) {
    S.config = d.config;
    d.me.settings = withPending(d.me.settings); S.me = d.me; putUser({ ...d.me, status: d.me.status === "invisible" ? "offline" : d.me.status });
    S.servers = new Map(d.servers.map(s => [s.id, s]));
    S.dms = new Map(d.dms.map(c => [c.id, c]));
    setPlaces(d.places || {});
    S.streaks = new Map(d.streaks.map(s => [s.user_id, s]));
    S.relations = new Map(d.relations.map(r => [r.user.id, { kind: r.kind, since: r.since }]));
    d.relations.forEach(r => putUser(r.user));
    d.dms.forEach(c => c.members.forEach(putUser));
    S.voice = new Map(Object.entries(d.voice).map(([k, v]) => [+k, v]));
    S.voice.forEach(v => v.forEach(s => putUser(s.user)));
    S.members.clear(); S.unseen = d.unseen; S.saved = new Set(d.saved); S.reminders = d.reminders; S.scheduled = d.scheduled; S.drafts = d.drafts || []; S.online = true; away = false; retry = missed = 0;
    clearTimeout(readyTimer); clearInterval(pingTimer); pingTimer = setInterval(ping, 5000); ping();
    for (let i = 1; i < 5; i++) setTimeout(ask, i * 250); // saat ilk saniyede otursun
  },
  pong({ at, now }) { missed = 0; S.ping = Math.round(performance.now() - at); if (now) clock.add(at, now); },
  message({ message: m }) {
    putUser(m.author);
    const ch = channel(m.channel_id);
    if (ch && !m.thread_id) {
      ch.last_message_id = Math.max(ch.last_message_id, m.id);
      if (m.author.id === S.me.id) ch.last_read_id = Math.max(ch.last_read_id || 0, m.id);
    }
  },
  message_update(m) { putUser(m.author); },
  message_delete(d) { const ch = channel(d.channel_id); if (ch) ch.last_message_id = d.last_message_id; },
  read(d) { const ch = channel(d.channel_id); if (ch) { ch.last_read_id = Math.max(ch.last_read_id || 0, d.last_read_id); ch.mentions = d.mentions; } },
  dm_read(d) { const ch = channel(d.channel_id); if (ch) ch.seen = { ...ch.seen, [d.user_id]: d.last_read_id }; },
  mention(d) { const ch = channel(d.channel_id); if (ch) ch.mentions = d.mentions; },
  typing(d) { putUser(d.user); },
  user_update(u) { const { typed, ...card } = putUser(u); Object.assign(u, card); if (u.id === S.me.id) { const { status, activity, ...rest } = u; Object.assign(S.me, rest, { activity: typed }); } },
  place(d) { d.place ? S.places.set(d.user_id, d.place) : S.places.delete(d.user_id); },
  places: setPlaces,
  me_update(m) { m.settings = withPending(m.settings); S.me = m; const { status, ...rest } = m; putUser(rest); },
  relation(d) { putUser(d.user); if (d.kind) S.relations.set(d.user.id, { kind: d.kind, since: d.since }); else S.relations.delete(d.user.id); },
  notification(n) { if (n.kind !== "friend_request") S.unseen++; if (n.actor) putUser(n.actor); },
  seen() { S.unseen = 0; },
  streak(s) { S.streaks.set(s.user_id, s); },
  saved(d) { S.saved[d.saved ? "add" : "delete"](d.message_id); },
  reminders(list) { S.reminders = list; },
  scheduled(list) { S.scheduled = list; },
  server_add(s) { S.servers.set(s.id, s); },
  server_refresh(s) { S.servers.set(s.id, s); },
  server_update(d) { const s = S.servers.get(d.id); if (s) Object.assign(s, d); },
  server_remove(d) { const s = S.servers.get(d.id); d.name = s?.name; d.mine = s?.owner_id === S.me.id; S.servers.delete(d.id); S.members.delete(d.id); },
  channel_create: replaceChannel,
  channel_update: replaceChannel,
  channel_delete(d) {
    if (d.server_id) { const s = S.servers.get(d.server_id); if (s) s.channels = s.channels.filter(c => c.id !== d.id); }
    else S.dms.delete(d.id);
  },
  channels_order(d) {
    const s = S.servers.get(d.server_id); if (!s) return;
    for (const i of d.items) { const c = s.channels.find(c => c.id === i.id); if (c) Object.assign(c, i); }
    s.channels.sort((a, b) => a.position - b.position || a.id - b.id);
  },
  member_add(d) { putUser(d.member.user); S.members.get(d.server_id)?.set(d.member.user.id, d.member); const s = S.servers.get(d.server_id); if (s) s[d.member.user.bot ? "bots" : "member_count"]++; },
  member_update(d) { putUser(d.member.user); S.members.get(d.server_id)?.set(d.member.user.id, d.member); },
  member_remove(d) { S.members.get(d.server_id)?.delete(d.user_id); const s = S.servers.get(d.server_id); if (s) s[S.users.get(d.user_id)?.bot ? "bots" : "member_count"]--; },
  emojis(d) { const s = S.servers.get(d.server_id); if (s) s.emojis = d.emojis; },
  voice(d) { if (d.states.length) S.voice.set(d.channel_id, d.states); else S.voice.delete(d.channel_id); d.states.forEach(s => putUser(s.user)); },
};

function receive(t, d) {
  reducers[t]?.(d);
  emit(t, d);
  // Yer değişince kişinin kartı değişmiş sayılır: listeler ve profil zaten bunu dinler
  if (t === "place" && S.users.has(d.user_id)) emit("user_update", putUser({ id: d.user_id }));
  if (t === "places") for (const id of S.places.keys()) if (S.users.has(id)) emit("user_update", user(id));
}

/** Sunucunun üyelerini bir kez yükler → Map(userId → Member) */
const loading = new Map();
export async function loadMembers(serverId) {
  if (S.members.has(serverId)) return S.members.get(serverId);
  if (!loading.has(serverId)) {
    loading.set(serverId, import("./api.js").then(api => api.get(`/servers/${serverId}/members`)).then(list => {
      list.forEach(m => putUser(m.user));
      S.members.set(serverId, new Map(list.map(m => [m.user.id, m])));
      emit("members", serverId);
      return S.members.get(serverId);
    }).finally(() => loading.delete(serverId)));
  }
  return loading.get(serverId);
}

// ── Otomatik "Boşta" ── 10 dakika dokunulmayınca; seste olan kişi boşta sayılmaz
let away = false, touched = Date.now();
const setAway = v => { if (away !== v) { away = v; send("idle", v); } };
for (const e of ["pointermove", "pointerdown", "keydown", "wheel"]) addEventListener(e, () => { touched = Date.now(); setAway(false); }, { passive: true, capture: true });
setInterval(() => setAway(Date.now() - touched > 600_000 && ![...S.voice.values()].flat().some(v => v.user.id === S.me?.id)), 20_000);
