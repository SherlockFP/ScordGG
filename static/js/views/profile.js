// Profil kartı, tam profil penceresi ve kişi menüsü.
import * as api from "../api.js";
import { PERM, S, can, canSend, channel, channelName, display, memberOf, on, pref, putUser, relation, user } from "../store.js";
import { loadMembers, send } from "../socket.js";
import { add, ago, avatar, botTag, button, busy, confirmBox, copy, fill, h, icon, iconButton, menu, modal, oops, popover, promptBox, range, segmented, serverIcon, spinner, statusName, timeOf, toast, toggle } from "../ui.js";
import { emojiNode, format } from "../format.js";
import { go, goChannel } from "../router.js";
import { openServer, subline } from "../shell.js";
import { confetti } from "../art.js";
import { insertMention } from "./chat.js";
import { loadFeed, openSettings, statusModal, warnModal } from "../lazy.js";
import { V, joinVoice, setUserVolume, startCall } from "./voice.js";
import { isFor, setFor } from "../voice/person.js";
import { birthdayModal, openDM, startDM } from "./friends.js";
import { badgePage, badgeStrip } from "../badges.js";
import { streakHint, streakOf } from "../streaks.js";
import { cardFx, lookOf, named } from "../decor.js";
import { favItem } from "../favs.js";
import { acik } from "../kanca.js";

const date = (ms, year = true) => new Date(ms).toLocaleDateString("tr-TR", { day: "numeric", month: "long", year: year ? "numeric" : undefined });
export const birthdayText = md => date(new Date(`2000-${md}T12:00`), false);
const isToday = md => { const d = new Date(); return md === `${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const level = xp => Math.floor(Math.sqrt(xp / 50));
const here = () => S.route.serverId || channel(S.route.channelId)?.server_id || null;
/** İçeriği sonradan büyüyen açılır kutuyu ekranda tutar. */
const keepInside = box => { if (box.offsetTop + box.offsetHeight > innerHeight - 8) box.style.top = `${Math.max(8, innerHeight - 8 - box.offsetHeight)}px`; };

// ── Ortak eylemler ──
export async function callUser(id) {
  const ch = await openDM(id);
  goChannel(ch.id);
  startCall(ch.id);
}
export async function wave(id) {
  await api.post(`/users/${id}/wave`);
  toast(`${user(id).name} el salladığını görecek.`, { kind: "ok", ms: 2500 });
}
export async function unfriend(id) {
  if (await confirmBox({ title: "Arkadaşlıktan çıkar", body: `${user(id).name} arkadaş listenden çıkacak. Arkadaşlara açık gönderilerinizi artık göremezsiniz.`, label: "Çıkar", danger: true })) await api.del(`/friends/${id}`);
}
export async function block(id) {
  if (await confirmBox({ title: `${user(id).name} engellensin mi?`, body: "Sana yazamaz, arayamaz ve gönderilerini göremez. Arkadaşsanız arkadaşlığınız da biter.", label: "Engelle", danger: true })) {
    await api.put(`/blocks/${id}`); toast(`${user(id).name} engellendi.`, { kind: "ok" });
  }
}
export async function accept(id, from) { confetti(from); await api.put(`/friends/${id}`); }

/** İlişkinin şu anki haline göre tek düğme: ekle, iptal et, kabul et, arkadaşsınız, engeli kaldır. */
export function friendButton(id, { small = false } = {}) {
  if (user(id).bot) return h("small.muted", null, "Bot, arkadaş eklenemez");
  const [label, ic, kind, run, tip] = {
    friend: ["Arkadaşsınız", "user-check", "", e => { menu(e.currentTarget, [{ label: "Arkadaşlıktan çıkar", icon: "user-minus", danger: true, run: () => unfriend(id).catch(oops) }]); }],
    out: ["İstek gönderildi", "clock", "", () => api.del(`/friends/${id}`), "İsteği geri çek"],
    in: ["İsteği kabul et", "user-plus", "primary", e => accept(id, e.currentTarget)],
    blocked: ["Engeli kaldır", "ban", "", () => api.del(`/blocks/${id}`)],
  }[relation(id)] || ["Arkadaş ekle", "user-plus", "primary", () => api.post("/friends", { user_id: id })];
  return button(label, busy(run), { icon: ic, kind: small ? `small ${kind && "soft"}` : kind, "data-tip": tip });
}

/** Saat dilimini paylaşan kişinin yerel saati. */
function zoneLine(tz) {
  try {
    if (!tz) return null;
    const clock = z => new Date(new Date().toLocaleString("en-US", { timeZone: z })), d = Math.round((clock(tz) - clock()) / 36e5 * 2) / 2;
    return h("p.pf-line", null, icon("clock", 15), `Orada saat ${new Date().toLocaleTimeString("tr-TR", { timeZone: tz, hour: "2-digit", minute: "2-digit" })}${d ? `, senden ${String(Math.abs(d)).replace(".", ",")} saat ${d > 0 ? "ileride" : "geride"}` : ", seninle aynı"}`);
  } catch { return null; } // tarayıcının tanımadığı dilim
}

// ── Profil kartı ──
const ACTIVITY = { voice: ["volume-2", "Seste"], game: ["gamepad-2", "Oynuyor"], listen: ["music", "Dinliyor"], watch: ["tv", "İzliyor"], server: ["building-2", "Sunucuda"] };
export const activityMeta = a => ACTIVITY[a.type] || ["activity", "Şu an"];

/** Kart ya da (full) tam profil içeriği → {el, destroy}. close: içinden gezinince kabı kapatır. */
export function profileCard(id, { close = () => {}, full = false, onsize = () => {} } = {}) {
  const sid = here(), self = id === S.me.id, offs = [];
  let p = { ...user(id) }, loaded = false;
  const cover = h("div.pf-cover"), face = h("div.pf-face"), tools = h("div.pf-tools"), head = h("div.pf-head"), live = h("div.pf-live"),
    roles = h("div.pf-sec"), body = h("div.pf-body", null, spinner());
  const leave = fn => (...a) => { close(); return fn(...a); };

  const drawTop = () => {
    const m = sid && memberOf(sid, id), shown = sid ? display(p, sid) : p, s = S.servers.get(sid);
    cover.style.background = p.banner ? `center/cover url("${p.banner}")` : p.accent;
    const c = p.custom || {}, card = lookOf(p)?.card;
    if (card !== cover.nextSibling?.dataset?.card) { if (cover.nextSibling?.matches?.(".pf-fx")) cover.nextSibling.remove(); if (card) cover.after(cardFx(card)); }
    fill(face, avatar(p, full ? 104 : 84, { status: true }),
      c.text || c.emoji ? h("div.pf-bubble", { class: c.text ? "" : "only" }, c.emoji && h("span.pf-emoji", null, emojiNode(c.emoji)), c.text && h("span", null, c.text))
        : self && h("button.pf-bubble.add", { type: "button", onclick: leave(() => statusModal()) }, icon("plus", 14), "Durum ekle"));
    const badges = [
      s?.owner_id === id && ["crown", "Sunucu sahibi"], relation(id) === "friend" && ["heart-handshake", `${date(S.relations.get(id).since)} tarihinden beri arkadaşsınız`],
      p.birthday && isToday(p.birthday) && ["cake", "Bugün doğum günü"], p.created_at && Date.now() - p.created_at < 14 * 864e5 && !p.bot && ["sparkles", "SCORD'da yeni"],
    ].filter(Boolean);
    fill(head,
      h("div.pf-name", null, h("h2", { ...named(shown), "data-text": shown.name }, shown.name), botTag(p), badges.map(([ic, tip]) => h("span.pf-badge", { "data-tip": tip, role: "img", "aria-label": tip }, icon(ic, 15)))),
      h("p.pf-user", { class: self ? "secret" : "" }, "@", p.username, m?.nick && m.nick !== p.name && ` · ${p.name}`, p.pronouns && ` · ${p.pronouns}`),
      p.bot && h("p.pf-bot", null, "SCORD botu"),
      p.status && h("span.sr-only", null, statusName(p.status)), p.quiet_until > Date.now() && h("p.pf-line", null, icon("moon-star", 15), `Odaklanıyor, bitiş ${timeOf(p.quiet_until)}`));
    const a = p.activity, ch = a?.type === "voice" && channel(a.channel_id);
    fill(live, a && h("div.pf-activity", null, h("span.pf-act-icon", null, icon(activityMeta(a)[0], 20)),
      h("div.grow", null, h("small", null, activityMeta(a)[1]), h("b.ellipsis", null, a.name), a.details && h("small.ellipsis", null, a.details), a.since && Date.now() - a.since > 60_000 && h("small", null, `${ago(a.since)} önce başladı`)),
      ch && !self && V.channelId !== ch.id && button("Katıl", leave(() => { joinVoice(ch.id); goChannel(ch.id); }), { kind: "small" })));
  };
  const drawTools = () => {
    const blocked = relation(id) === "blocked";
    if (p.bot) return fill(tools, iconButton("ellipsis", "Daha fazla", e => userMenu(e, id, sid)));
    fill(tools, self ? [button("Profili düzenle", leave(() => openSettings("profil")), { icon: "pencil", kind: full ? "" : "small" }), iconButton("sparkles", "Koleksiyon: çerçeve, ad ve kart süsleri", leave(() => go("koleksiyon")))] : [
      full && !blocked && button("Mesaj", busy(async () => { await startDM(id); close(); }), { icon: "message-circle", kind: "primary" }),
      full && friendButton(id),
      !blocked && iconButton("hand", "El salla", busy(async e => { e.currentTarget.classList.add("waving"); await wave(id); }), { onanimationend: e => e.currentTarget.classList.remove("waving") }),
      !blocked && iconButton("phone", "Ara", busy(async () => { await callUser(id); close(); })),
      iconButton("ellipsis", "Daha fazla", e => userMenu(e, id, sid)),
    ]);
  };
  const followLine = () => {
    const box = h("div.pf-follow", null, h("span.grow", null, h("b", null, p.followers), " takipçi", p.follows_me && ", seni takip ediyor"));
    if (!self) import("./feed-tools.js").then(m => box.append(m.followButton(id, p.following))).catch(oops);
    return box;
  };
  const drawRoles = () => {
    const s = S.servers.get(sid), m = sid && memberOf(sid, id);
    if (!m) return fill(roles);
    const mine = s.roles.filter(r => m.roles.includes(r.id));
    fill(roles, h("h3", null, s.name),
      h("div.pf-roles", null, mine.map(r => h("span.chip", null, h("i.role-dot", { style: { background: r.color || "var(--text-3)" } }), r.name)), !mine.length && h("small", null, "Rolü yok"),
        canRole(sid, id) && iconButton("plus", "Rolleri düzenle", e => rolesMenu(e.currentTarget, sid, id), { class: "small" })),
      h("p.pf-line", null, icon("calendar", 15), `${date(m.joined_at)} tarihinde katıldı`),
      pref("showXp") && h("p.pf-line", null, icon("trophy", 15), `Seviye ${level(m.xp)}, ${m.xp.toLocaleString("tr")} XP`));
  };
  const noteBox = () => {
    let timer, saved = p.note;
    const state = h("small", { "aria-live": "polite" });
    const save = async () => {
      clearTimeout(timer);
      if (input.value === saved) return;
      const text = input.value;
      try { await api.put(`/users/${id}/note`, { text }); saved = p.note = text; state.textContent = "Kaydedildi"; } catch (e) { state.textContent = "Kaydedilemedi"; oops(e); }
    };
    const input = h("textarea.pf-note", { value: p.note, maxLength: 500, rows: 1, placeholder: "Yalnızca senin göreceğin bir not ekle", "aria-label": "Kişisel not",
      oninput: () => { state.textContent = ""; clearTimeout(timer); timer = setTimeout(save, 700); }, onblur: save });
    offs.push(save);
    return h("div.pf-sec", null, h("h3", null, "Notun", state), input);
  };
  const streak = h("div.pf-sec");
  const drawStreak = () => {
    const s = streakOf(id), n = s?.count > 1;
    fill(streak, s && (n || s.done) && h("p.pf-line", null, h("span.streak", { class: s.ending ? "ending" : s.done ? "done" : "" }, icon(s.ending ? "hourglass" : "flame", 16)), n ? `${s.count} günlük seri. ${streakHint(id, s)}${s.best > s.count ? ` En uzunu ${s.best} gün.` : ""}` : "Bugün ikiniz de yazdınız. Yarın da yazışırsanız seri başlar."));
  };
  const about = () => [
    badgeStrip(p.badges || [], () => full ? body.querySelector('[data-value="rozetler"]').click() : leave(() => fullProfile(id, "rozetler"))()),
    p.bio && h("div.pf-bio", null, format(p.bio)), loaded && !p.bot && relation(id) !== "blocked" && followLine(), live, streak, roles,
    h("div.pf-sec", null, full && h("h3", null, "Bilgiler"),
      p.birthday && h("p.pf-line", null, icon("cake", 15), `Doğum günü ${birthdayText(p.birthday)}`, !self && isToday(p.birthday) && button("Kutla", leave(() => birthdayModal(p, 0)), { kind: "small" })),
      h("p.pf-line", null, icon("user-round", 15), `${date(p.created_at)} tarihinden beri SCORD'da`),
      !self && zoneLine(p.tz)),
    !self && noteBox(),
  ];
  const person = (u, sub) => h("button.pf-person", { type: "button", onclick: e => { close(); openProfile(u.id); } }, avatar(user(u.id), 36, { status: true }), h("span.grow", null, h("b.ellipsis", null, u.name), sub));
  const mutual = () => h("div.pf-mutual-all", null,
    h("div.pf-sec", null, h("h3", null, `Ortak arkadaşlar (${p.mutual_friends.length})`), p.mutual_friends.length ? h("div.pf-people", null, p.mutual_friends.map(f => person(f, h("small", null, "@", f.username)))) : h("p.muted", null, "Henüz ortak arkadaşınız yok.")),
    h("div.pf-sec", null, h("h3", null, `Ortak sunucular (${p.mutual_servers.length})`), p.mutual_servers.length ? h("div.pf-people", null, p.mutual_servers.map(s => h("button.pf-person", { type: "button", onclick: leave(() => openServer(s.id)) }, serverIcon(s, 36), h("b.ellipsis", null, s.name)))) : h("p.muted", null, "Aynı sunucuda değilsiniz.")),
    acik("ortakGrup") && h("div.pf-sec", null, h("h3", null, `Ortak gruplar (${groups().length})`), groups().length ? h("div.pf-people", null, groups().map(c => h("button.pf-person", { type: "button", onclick: leave(() => goChannel(c.id)) }, h("span.avatar", { style: { "--size": "36px", "--accent-user": "#8fb7d9" } }, h("b", null, icon("users", 17))), h("b.ellipsis", null, channelName(c))))) : h("p.muted", null, "Birlikte olduğunuz bir grup yok.")));
  const groups = () => [...S.dms.values()].filter(c => c.kind === "group" && c.members.some(m => m.id === id));

  const drawBody = () => {
    if (!full) {
      const f = p.mutual_friends, n = p.mutual_servers.length;
      const box = h("input.input", { placeholder: `${p.name} kişisine yaz`, "aria-label": `${p.name} kişisine mesaj`, maxLength: 4000 });
      return fill(body, about(),
        !self && (f.length || n) ? h("button.pf-mutual", { type: "button", onclick: leave(() => fullProfile(id, "ortak")) }, f.length ? h("span.faces", null, f.slice(0, 3).map(u => avatar(u, 24))) : icon("users", 17),
          [f.length && `${f.length} ortak arkadaş`, n && `${n} ortak sunucu`].filter(Boolean).join(", ")) : null,
        relation(id) !== "blocked" && !self && !p.bot && h("form.pf-send", { onsubmit: async e => {
          e.preventDefault(); const text = box.value.trim(); if (!text) return;
          box.disabled = true;
          try { const ch = await openDM(id); await api.post(`/channels/${ch.id}/messages`, { content: text }); close(); goChannel(ch.id); } catch (err) { oops(err); box.disabled = false; box.focus(); }
        } }, box, h("button.icon-btn", { type: "submit", "aria-label": "Gönder" }, icon("send", 18))),
        h("div.pf-foot", null, !self && !p.bot && friend, button("Profilin tamamı", leave(() => fullProfile(id)), { kind: self || p.bot ? "wide" : "" })));
    }
    const pane = h("div.pf-pane");
    let posts, turn = 0;
    const show = tab => {
      const mine = ++turn; posts?.destroy(); posts = null;
      if (tab === "gonderiler") { fill(pane, spinner()); loadFeed().then(({ postFeed }) => { if (mine !== turn) return; posts = postFeed({ user: id, empty: self ? "Henüz bir şey paylaşmadın." : `${p.name} henüz bir şey paylaşmadı.` }); fill(pane, posts.el); }).catch(oops); } else fill(pane, tab === "ortak" ? mutual() : tab === "rozetler" ? badgePage(p, self) : about());
      drawTop(); drawRoles();
    };
    offs.push(() => { turn = -1; posts?.destroy(); });
    fill(body, segmented([["hakkinda", "Hakkında"], ["gonderiler", p.posts ? `Gönderiler (${p.posts})` : "Gönderiler"], ["rozetler", p.badges?.length ? `Rozetler (${p.badges.length})` : "Rozetler"], !self && ["ortak", "Ortak"]].filter(Boolean), full, show, "Profil bölümleri"), pane);
    show(full);
  };
  const friend = h("span.pf-friend");
  const drawFriend = () => fill(friend, friendButton(id));

  const load = async () => {
    fill(body, spinner());
    try {
      const [d] = await Promise.all([api.get(`/users/${id}`), sid && loadMembers(sid).catch(() => {})]);
      p = { ...d, activity: putUser(d).activity }; loaded = true; drawTop(); drawRoles(); drawBody();
    } catch (e) { fill(body, h("p.muted", null, e.message), button("Tekrar dene", load, { kind: "small" })); }
    onsize();
  };
  offs.push(on("user_update", u => { if (u.id === id) { Object.assign(p, u); drawTop(); } }),
    on("follow", d => { if (d.id === id) Object.assign(p, d, { id }); }),
    on("relation", d => { if (d.user.id === id) { drawTop(); drawTools(); drawFriend(); drawStreak(); const send = el.querySelector(".pf-send"); if (send) send.hidden = d.kind === "blocked"; } }),
    on("member_update server_update server_refresh", d => { if ((d.server_id || d.id) === sid && loaded) { drawTop(); drawRoles(); } }));
  offs.push(on("streak", drawStreak));
  drawTop(); drawTools(); drawFriend(); drawStreak(); load();
  const el = h("div.pf.fx-live", { class: full ? "full" : "", onclick: e => { const t = e.target.closest("[data-profile]"); if (t) { close(); openProfile(+t.dataset.profile); } } }, cover, h("div.pf-top", null, face, tools), head, body);
  return { el, destroy: () => offs.forEach(f => f()) };
}

export function openProfile(userId, anchor) {
  if (!userId) return; // silinmiş hesap
  if (!anchor?.isConnected) return fullProfile(userId);
  anchor = anchor.querySelector(".avatar") || anchor; // geniş satırlarda kart yüzün yanında açılsın
  const holder = h("div.pf-pop");
  const r = anchor.getBoundingClientRect(), side = r.left > innerWidth / 2 ? "left" : "right";
  let card;
  const pop = popover(anchor, holder, { side, class: "pf-popover", onclose: () => card.destroy() });
  card = profileCard(userId, { close: pop.close, onsize: () => keepInside(pop.el) });
  holder.append(card.el);
  if (side === "left") pop.el.style.left = `${Math.max(8, Math.min(innerWidth - 8 - pop.el.offsetWidth, r.left - pop.el.offsetWidth - 10))}px`;
  keepInside(pop.el);
}

export function fullProfile(id, tab = "hakkinda") {
  let card;
  const m = modal({ title: user(id).name, bare: true, size: "pf-modal", onclose: () => card.destroy() });
  card = profileCard(id, { full: tab, close: m.close });
  add(m.body, card.el, iconButton("x", "Kapat", m.close, { class: "pf-close" }));
}

// ── Kişi menüsü ──
const rankOf = (s, uid, roles) => s.owner_id === uid || uid === S.me.id && S.me.site_admin ? Infinity : Math.max(0, ...s.roles.filter(r => roles.includes(r.id)).map(r => r.position));
/** Üyeyi yönetebilir miyim? Son söz sunucunun; burası yalnızca boşuna düğme göstermez. */
function outranks(sid, uid) {
  const s = S.servers.get(sid), m = memberOf(sid, uid);
  return !!s && !!m && uid !== S.me.id && rankOf(s, S.me.id, s.my_roles) > rankOf(s, uid, m.roles);
}
const canRole = (sid, uid) => can(sid, PERM.MANAGE_ROLES) && (uid === S.me.id || outranks(sid, uid)) && assignable(sid).length > 0;
export const assignable = sid => { const s = S.servers.get(sid), top = rankOf(s, S.me.id, s.my_roles); return s.roles.filter(r => !r.is_default && r.position < top); };

function rolesMenu(anchor, sid, uid) {
  const s = S.servers.get(sid);
  const list = h("div.menu", { role: "menu" }, h("div.menu-title", null, "Roller"), assignable(sid).map(r => {
    const has = () => memberOf(sid, uid).roles.includes(r.id);
    const mark = h("i.check", null, has() && icon("check", 15));
    const b = h("button", { type: "button", role: "menuitemcheckbox", "aria-checked": String(has()), disabled: !has() && !!(r.perms & ~s.perms), onclick: busy(async () => {
      const now = memberOf(sid, uid).roles, roles = now.includes(r.id) ? now.filter(x => x !== r.id) : [...now, r.id];
      const m = await api.patch(`/servers/${sid}/members/${uid}`, { roles });
      S.members.get(sid)?.set(uid, m); b.setAttribute("aria-checked", String(has())); fill(mark, has() && icon("check", 15));
    }) }, h("i.role-dot", { style: { background: r.color || "var(--text-3)" } }), h("span", null, r.name), mark);
    return b;
  }));
  popover(anchor, list, { class: "menu-pop" });
}
const TIMEOUTS = [[5, "5 dakika"], [15, "15 dakika"], [60, "1 saat"], [1440, "1 gün"], [10080, "1 hafta"], [40320, "28 gün"]];

export async function userMenu(event, id, serverId = null) {
  // Alt menüler aynı noktada açılsın diye konum saklanır; currentTarget olay bitince boşalır.
  event.preventDefault?.(); event.stopPropagation?.();
  const at = event instanceof Element ? event : event.type === "click" ? event.currentTarget : event;
  if (!id) return;
  if (serverId && !S.members.has(serverId)) await loadMembers(serverId).catch(() => {});
  const s = S.servers.get(serverId), m = serverId && memberOf(serverId, id), self = id === S.me.id, rel = relation(id), u = user(id), human = !self && !u.bot;
  const run = fn => () => Promise.resolve(fn()).catch(oops), patch = body => api.patch(`/servers/${serverId}/members/${id}`, body);
  const over = outranks(serverId, id), may = bit => over && can(serverId, bit);
  const room = [...S.voice].find(([, list]) => list.some(v => v.user.id === id)), roomCh = room && channel(room[0]), vs = room?.[1].find(v => v.user.id === id);
  const inServerVoice = !!roomCh && !!serverId && roomCh.server_id === serverId, talking = !self && !!room && room[0] === V.channelId;
  const view = S.route.name === "channel" && channel(S.route.channelId);
  const moves = inServerVoice && may(PERM.MOVE) ? s.channels.filter(c => c.kind === "voice" && c.id !== room[0]) : [];
  const mod = !m ? [] : [
    (self || may(PERM.MANAGE_SERVER)) && { label: "Takma adı değiştir", icon: "pencil", run: run(async () => { const nick = await promptBox({ title: "Takma ad", label: "Bu sunucuda görünen ad", value: m.nick, placeholder: u.name, max: 32 }); if (nick !== null) await patch({ nick }); }) },
    canRole(serverId, id) && { label: "Rolleri düzenle", icon: "shield", run: () => rolesMenu(at, serverId, id) },
    inServerVoice && may(PERM.TIMEOUT) && { label: vs.force_muted ? "Mikrofon engelini kaldır" : "Mikrofonunu kapat", icon: vs.force_muted ? "mic" : "mic-off", run: () => send("voice_mod", { user_id: id, action: vs.force_muted ? "unmute" : "mute" }) },
    inServerVoice && vs.screen && may(PERM.TIMEOUT) && { label: "Yayınını durdur", icon: "monitor-off", danger: true, run: () => send("voice_mod", { user_id: id, action: "stop_screen" }) },
    inServerVoice && vs.video && may(PERM.TIMEOUT) && { label: "Kamerasını kapat", icon: "video-off", danger: true, run: () => send("voice_mod", { user_id: id, action: "stop_cam" }) },
    moves.length && { label: "Başka kanala taşı", icon: "arrow-right", run: () => menu(at, [{ title: "Taşınacak kanal" }, ...moves.map(c => ({ label: c.name, icon: "volume-2", run: () => send("voice_mod", { user_id: id, action: "move", channel_id: c.id }) }))]) },
    inServerVoice && may(PERM.MOVE) && { label: "Sesten çıkar", icon: "phone-off", danger: true, run: () => send("voice_mod", { user_id: id, action: "kick" }) },
    may(PERM.TIMEOUT) && { label: "Uyar", icon: "triangle-alert", run: () => warnModal(serverId, u) },
    may(PERM.TIMEOUT) && (m.timeout_until > Date.now() ? { label: "Susturmayı kaldır", icon: "timer", run: run(() => patch({ timeout_minutes: 0 })) }
      : { label: "Sustur", icon: "timer", danger: true, run: () => menu(at, [{ title: "Ne kadar süreyle?" }, ...TIMEOUTS.map(([n, label]) => ({ label, run: run(async () => { await patch({ timeout_minutes: n }); toast(`${u.name} ${label} yazamayacak ve konuşamayacak.`, { kind: "ok" }); }) }))]) }),
    may(PERM.KICK) && { label: "Sunucudan at", icon: "user-x", danger: true, run: run(async () => { const reason = await promptBox({ title: `${u.name} sunucudan atılsın mı?`, body: "Yeni bir davetle geri dönebilir.", label: "Sebep (isteğe bağlı)", max: 300, ok: "At" }); if (reason !== null) await api.del(`/servers/${serverId}/members/${id}?reason=${encodeURIComponent(reason)}`); }) },
    may(PERM.BAN) && { label: "Yasakla", icon: "gavel", danger: true, run: run(async () => { const reason = await promptBox({ title: `${u.name} yasaklansın mı?`, body: "Yasak kaldırılana kadar bu sunucuya giremez.", label: "Sebep (isteğe bağlı)", max: 300, ok: "Yasakla" }); if (reason !== null) await api.put(`/servers/${serverId}/bans/${id}`, { reason }); }) },
  ].filter(Boolean);
  const pop = menu(at, [
    u.bot && { title: "Bot: arkadaşlık, mesaj ve arama kapalı" },
    { label: "Profili aç", icon: "user", run: () => fullProfile(id) },
    human && rel !== "blocked" && { label: "Mesaj gönder", icon: "message-circle", run: run(() => startDM(id)) },
    human && rel !== "blocked" && { label: "Ara", icon: "phone", run: run(() => callUser(id)) },
    human && rel !== "blocked" && { label: "El salla", icon: "hand", run: run(() => wave(id)) },
    view && canSend(view) && (!view.server_id || m) && { label: "Bahset", icon: "at-sign", run: () => insertMention(id) },
    human && rel !== "blocked" && favItem(`u${id}`),
    { label: "Kullanıcı adını kopyala", icon: "copy", run: run(() => copy(u.username, "Kullanıcı adı kopyalandı")) },
    !self && "-",
    !self && { friend: { label: "Arkadaşlıktan çıkar", icon: "user-minus", danger: true, run: run(() => unfriend(id)) }, out: { label: "Arkadaşlık isteğini geri çek", icon: "user-x", run: run(() => api.del(`/friends/${id}`)) },
      in: { label: "Arkadaşlık isteğini kabul et", icon: "user-check", run: run(() => accept(id)) } }[rel],
    human && !rel && { label: "Arkadaş ekle", icon: "user-plus", run: run(async () => { await api.post("/friends", { user_id: id }); toast("Arkadaşlık isteği gönderildi.", { kind: "ok" }); }) },
    !self && (rel === "blocked" ? { label: "Engeli kaldır", icon: "ban", run: run(() => api.del(`/blocks/${id}`)) } : { label: "Engelle", icon: "ban", danger: true, run: run(() => block(id)) }),
    mod.length && "-", ...mod,
  ], { key: "user" });
  if (talking) {
    pop.el.querySelector(".menu").prepend(h("div.menu-volume", { onkeydown: e => e.stopPropagation() },
      range("Ses düzeyi", pref("userVolumes")[id] ?? 100, { max: 200, oninput: v => setUserVolume(id, v) }),
      toggle("Bende sustur", isFor("localMuted", id), v => setFor("localMuted", id, v)), (vs?.video || isFor("hiddenCams", id)) && toggle("Kamerasını gizle", isFor("hiddenCams", id), v => setFor("hiddenCams", id, v))), h("hr"));
    keepInside(pop.el);
  }
}
