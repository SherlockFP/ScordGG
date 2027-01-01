// Tek mesajın çizimi, yerinde güncellenmesi, araç çubuğu ve menüsü. Liste ve kaydırma chat.js'tedir.
import * as api from "../api.js";
import { PERM, S, can, canSend, channel, channelName, display, dmPeer, emit, named, on, pref, relation, setPref, user } from "../store.js";
import { avatar, botTag, button, busy, confirmBox, copy, copyLink, dayOf, duration, empty, fileSize, fill, fullTime, h, icon, iconButton, menu, modal, oops, popover, serverIcon, spinner, timed, timeOf, toast, setIcon } from "../ui.js";
import { SPRING, animate, burst, roll, still } from "../motion.js";
import { borrow, emojiNode, format, plain, stickerUrl, urls, youtubeId } from "../format.js";
import { fold, pickEmoji, quickEmojis, useEmoji } from "../emoji.js";
import { confetti, scene, sticker } from "../art.js";
import { goChannel } from "../router.js";
import { gameCard } from "./games.js";
import { userMenu } from "./profile.js";
import { roleCard } from "./role-panel.js";
import { startCall } from "./voice.js";
import { sendMessage, textInput } from "./composer.js";
import { remindMenu, toggleSaved } from "./saved.js";
import { playItems, playText } from "./music.js";
import { reportModal } from "../lazy.js";
import { translateMessage } from "./translate.js";
import { bubbleOf, named as styled } from "../decor.js";
import { CODE as THEME } from "../theme.js";
import { themeCard } from "./theme-studio.js";
import { albumItem, isLate, lateCard } from "../together.js";
import { dress, watchEffect } from "../fx.js";
import { phone } from "../touch.js";
import { acik, hooks, tint } from "../kanca.js";

const STICKER = /^<sticker:([a-z0-9_-]+)>$/, GIF = /^https:\/\/[\w.-]+\.giphy\.com\/\S+$/;
const POST = new RegExp(`${location.origin.replaceAll(".", "\\.")}/#/gonderi/(\\d+)`); // akıştan paylaşılan gönderi
const calm = still;
const serverId = m => channel(m.channel_id)?.server_id || null;
const mine = m => m.author.id === S.me.id;
const canModerate = m => { const c = channel(m.channel_id); return c?.server_id ? can(c.server_id, PERM.MANAGE_MESSAGES) : c?.owner_id === S.me.id; };
const canPin = m => m.kind !== "system" && (!serverId(m) || canModerate(m));
export const canReact = m => !serverId(m) || can(serverId(m), PERM.SEND);
const canReport = m => !!serverId(m) && !mine(m) && m.kind !== "system" && m.author.id !== 0;
const canWrite = m => { const c = channel(m.channel_id); return !!c && canSend(c); };

export const canReply = m => m.kind !== "system" && !m.pending && !m.failed && canWrite(m);

/** Listelerde ve yanıtlarda kullanılan tek satırlık özet. */
export function summary(m) {
  if (STICKER.test(m.content)) return "Çıkartma";
  if (GIF.test(m.content)) return "GIF";
  if (m.meta?.effect === "fisilti") return "Fısıltı";
  if (m.content) return plain(m.content.replace(POST, "")) || "Gönderi";
  if (m.kind === "voice") return "Sesli mesaj";
  const n = Array.isArray(m.attachments) ? m.attachments.length : m.attachments;
  return n > 1 ? `${n} dosya` : n ? "Dosya" : m.kind === "game" ? "Oyun" : "Mesaj";
}

/** Benden bahsediyor ya da mesajımı yanıtlıyor mu? */
export function pinged(m) {
  if (mine(m)) return false;
  const roles = S.servers.get(serverId(m))?.my_roles || [];
  return m.reply_to?.author?.id === S.me.id || new RegExp(`<@${S.me.id}>|(?<![\\w@\\\\])@(?:everyone|here)\\b${roles.map(r => `|<@&${r}>`).join("")}`).test(m.content);
}

/** Mesaj öğesi. el.m güncel mesajdır; değişiklik updateMessage ile işlenir. fresh: şu an geldi (zar yuvarlansın). */
export function messageEl(m, { compact = false, thread = false, preview = false, fresh = false } = {}) {
  borrow(m.emojis);
  const el = h("article.msg", { class: [`k-${m.kind}`, mine(m) && "own", compact && "compact", preview && "preview"].filter(Boolean).join(" "), tabIndex: preview ? null : -1, dataset: { id: m.id, author: m.author.id }, "data-bub": bubbleOf(user(m.author.id)) });
  Object.assign(el, { m, inThread: thread, isPreview: preview });
  if (m.kind === "system") return systemRow(el, m, fresh);
  if (relation(m.author.id) === "blocked" && !preview) {
    function hide() {
      el.classList.add("blocked");
      el.classList.remove("pinged");
      return fill(el, h("div.msg-gutter", null, icon("ban", 16)), h("div.msg-main", null,
        h("p.muted", null, "Engellediğin birinin mesajı. ", h("button.linkish", { type: "button", onclick: reveal }, "Göster"))));
    }
    function reveal() {
      el.classList.remove("blocked");
      build(el, false);
      el.querySelector(":scope > .msg-main").append(button("Tekrar gizle", hide, { kind: "small ghost" }));
    }
    return hide();
  }
  return build(el, fresh);
}

function build(el, fresh) {
  const { m } = el, who = m.author.id ? { type: "button", "data-profile": m.author.id, oncontextmenu: e => userMenu(e, m.author.id, serverId(m)) } : { type: "button", disabled: true };
  el.classList.toggle("pinged", pinged(m));
  el.card = isLate(m) ? lateCard(m, fresh) : m.kind === "poll" ? pollCard(m) : m.kind === "roll" ? rollCard(m, fresh) : m.kind === "game" ? gameCard(m) : m.kind === "roles" ? roleCard(m) : null;
  el.content = h("div.msg-content"); el.reacts = h("div.reactions"); el.threadBox = h("div.thread-box"); el.flags = h("span.msg-flags");
  el.nameEl = h("button.msg-name.ellipsis", who);
  fill(el,
    m.reply_to && replyRow(m.reply_to),
    h("div.msg-gutter", null, h("button.msg-avatar", { ...who, tabIndex: -1, "aria-hidden": "true" }, avatar(user(m.author.id).username === "?" ? m.author : user(m.author.id), 40)), h("time", { ...timed(m.created_at) }, timeOf(m.created_at))),
    h("div.msg-main", null,
      h("header.msg-head", null, el.nameEl, botTag(m.author), h("time", { dateTime: new Date(m.created_at).toISOString(), ...timed(m.created_at) }, el.isPreview ? `${dayOf(m.created_at)} ${timeOf(m.created_at)}` : timeOf(m.created_at)), el.flags),
      el.content, el.card, el.reacts, el.threadBox));
  paintName(el); paintContent(el); paintFlags(el); paintReactions(el); paintThread(el); watchEffect(el, fresh);
  return el;
}

/** Yeni hali işler; yalnızca değişen parçaya dokunur. */
export function updateMessage(el, m) {
  const old = el.m; el.m = m; borrow(m.emojis);
  if (m.kind === "system" || el.classList.contains("blocked")) return;
  if (old.content !== m.content || old.edited_at !== m.edited_at) { if (!el.editor) { paintContent(el); animate(el.content, [{ opacity: .2, transform: "translateX(-5px)" }, {}], { duration: 260 }); } el.classList.toggle("pinged", pinged(m)); }
  if (m.kind === "poll" || m.kind === "roles" || isLate(m)) el.card.update(m);
  if (m.kind === "game" && JSON.stringify(old.meta) !== JSON.stringify(m.meta)) { if (el.card.update) el.card.update(m); else { const next = gameCard(m); el.card.replaceWith(next); el.card = next; } }
  if (old.pinned !== m.pinned) { paintFlags(el); if (m.pinned) animate(el.flags, [{ transform: "translateY(-16px) scale(2.2) rotate(28deg)", opacity: 0 }, {}], { duration: 420, easing: SPRING }); }
  paintReactions(el); paintThread(el);
}
export function paintName(el) {
  if (!el.nameEl) return;
  const { m } = el, d = m.author.id ? display(m.author, serverId(m)) : m.author;
  el.nameEl.textContent = d.name; el.nameEl.style.color = d.color || ""; el.nameEl.dataset.named = m.author.id; const fx = styled(d)["data-fx"]; fx ? el.nameEl.dataset.fx = fx : delete el.nameEl.dataset.fx;
  if (m.author.id && acik("kullaniciAdi") && d.username !== "?") el.nameEl.append(h("small.msg-at", null, ` @${d.username}`));
}
function paintFlags(el) {
  fill(el.flags, el.m.meta?.silent && h("span", { role: "img", "data-tip": "Bildirim göndermeden yollandı", "aria-label": "Sessiz mesaj" }, icon("bell-off", 13)), el.m.pinned && h("span", { role: "img", "data-tip": "Sabitlenmiş", "aria-label": "Sabitlenmiş" }, icon("pin", 13)),
    S.saved.has(el.m.id) && !el.isPreview && h("span", { role: "img", "data-tip": "Kaydedildi", "aria-label": "Kaydedildi" }, icon("bookmark", 13)));
}
on("saved", d => document.querySelectorAll(`.msg[data-id="${d.message_id}"]`).forEach(el => { if (el.flags) paintFlags(el); if (el === barFor && bar) { bar.remove(); barFor = null; if (el.matches(":hover")) showToolbar(el); } }));

function replyRow(r) {
  const gone = r.deleted, who = !gone && display(r.author);
  return h("button.msg-reply", { type: "button", dataset: { reply: r.id }, disabled: gone, onclick: e => { const el = e.currentTarget.closest(".msg"); emit("chat:jump", { id: r.id, el }); } },
    h("i.reply-line", { "aria-hidden": "true" }), gone ? h("span.ellipsis", null, "Yanıtlanan mesaj silinmiş.") : [avatar(who, 18), h("b", { style: tint(r.author.id, channel(S.route.channelId)?.server_id) }, who.name), botTag(who), h("span.ellipsis", null, summary(r))]);
}
/** Yanıtlanan mesaj değişince ya da silinince önizlemeyi tazeler. */
export function refreshReply(el, ref) { el.m.reply_to = ref; el.querySelector(":scope > .msg-reply")?.replaceWith(replyRow(ref)); }

/** Yuvarlak gün sayısına ulaşan seri; canlı gelirse konfetiyle. */
function streakRow(el, m, fresh) {
  const n = m.meta.count, card = h("div.streak-card", { class: fresh ? "live" : "" }, h("span.streak-big", { class: n > 99 ? "wide" : "", "aria-hidden": "true" }, icon("flame", 52), h("b", null, n)), h("div", null, h("strong", null, m.content), h("small", null, `${dayOf(m.created_at)} ${timeOf(m.created_at)}`)));
  if (fresh) requestAnimationFrame(() => confetti(card));
  return fill(el, h("div.msg-gutter"), h("div.msg-main", null, card));
}
const SYSTEM_ICONS = { trace: "trash-2", capsule: "hourglass", plan: "calendar-clock", join: "user-plus", leave: "log-out", pin: "pin", call: "phone", event: "calendar", level: "sparkles", rename: "pencil", bridge: "arrow-right-left" };
function systemRow(el, m, fresh) {
  const e = m.meta.event, other = m.author.id && !mine(m);
  if (e === "streak") return streakRow(el, m, fresh);
  let extra = null;
  if (e === "join" && serverId(m) && other && !m.author.bot) extra = button("El salla", busy(async b => { const t = b.currentTarget; await api.post(`/users/${m.author.id}/wave`); t.disabled = true; toast(`${m.author.name} kişisine el salladın.`, { kind: "ok" }); }), { kind: "small", icon: "hand" });
  if (e === "pin" || e === "capsule" || e === "plan") extra = h("button.linkish", { type: "button", onclick: () => emit("chat:jump", { id: m.meta.message_id, el }) }, "Mesaja git");
  if (e === "event" && serverId(m)) extra = h("a", { href: `#/s/${serverId(m)}/etkinlikler` }, "Etkinliğe bak");
  if (e === "call" && !serverId(m) && m.meta.duration !== undefined) extra = button(other ? "Geri ara" : "Tekrar ara", () => startCall(m.channel_id), { kind: "small", icon: "phone" });
  const text = m.meta.missed ? h("span.missed", null, format(m.content, { channelId: m.channel_id })) : h("span", null, format(m.content, { channelId: m.channel_id }));
  return fill(el, h("div.msg-gutter", null, icon(SYSTEM_ICONS[e] || "info", 18)), h("div.msg-main", null, text, h("time", { ...timed(m.created_at) }, timeOf(m.created_at)), extra));
}

// ── İçerik ──
function paintContent(el) {
  const { m } = el, box = el.content, st = STICKER.exec(m.content), art = st && (sticker(st[1], 148) || serverSticker(st[1])), gif = GIF.test(m.content), post = pref("embeds") && m.kind === "text" && POST.exec(m.content), text = post ? m.content.replace(post[0], "").trim() : m.content;
  fill(box);
  const theme = THEME.exec(m.content);
  if (theme) box.append(themeCard(theme[1], theme[2]));
  else if (art) box.append(h("div.msg-sticker", null, art));
  else if (gif) box.append(h("button.att-img.gif", { type: "button", "aria-label": "GIF'i büyüt", onclick: e => lightbox(e.currentTarget) }, h("img", { src: m.content, alt: "GIF", loading: "lazy" })));
  else if ((!el.card || m.kind === "capsule" && m.meta.opened) && (text || post && m.edited_at)) box.append(h("div.msg-text", null, format(text, { channelId: m.channel_id }), m.edited_at && [" ", h("button.edited", { type: "button", ...timed(m.edited_at), onclick: () => showHistory(m) }, "(düzenlendi)")]));
  if (post) box.append(postLink(+post[1]));
  if (m.kind === "voice" && m.attachments[0]) box.append(audioPlayer(m.attachments[0].url, m.meta));
  else if (m.attachments.length) box.append(attachments(m.attachments));
  if (pref("embeds") && !gif && m.kind === "text") box.append(...[...new Set(urls(m.content).map(youtubeId).filter(Boolean))].slice(0, 3).map(youtube), ...imageLinks(m.content).map(linkImage));
  if (m.meta?.effect) dress(el);
  for (const f of hooks.content) f(el);
}
const serverSticker = key => { const src = stickerUrl(key); return src ? h("img.server-sticker", { src, alt: "Çıkartma", loading: "lazy", draggable: false }) : /^s\d+$/.test(key) && h("em.muted", null, "Bu çıkartma artık yok"); };

function attachments(list) {
  const type = a => a.type.split("/")[0], images = list.filter(a => type(a) === "image"), rest = list.filter(a => type(a) !== "image");
  return h("div.atts", null,
    images.length ? h("div.att-grid", { class: images.length === 1 ? "one" : `n${Math.min(images.length, 5)}` }, images.map(a => imageBox(a, images.length === 1))) : null,
    rest.map(a => type(a) === "video" ? h("video", { src: a.url, controls: true, preload: "metadata", playsInline: true, "aria-label": a.name, style: a.w ? { aspectRatio: `${a.w}/${a.h}`, ...fit(a) } : {} })
      : type(a) === "audio" ? audioPlayer(a.url, { name: a.name })
      : h("a.file-card", { href: a.url, download: a.name }, icon("file-text", 22), h("span.grow", null, h("b.ellipsis", null, a.name), h("small", null, fileSize(a.size))), icon("download", 18))));
}
const fit = a => ({ width: `${Math.round(Math.min(a.w, 420, 340 * a.w / a.h))}px` });
function imageBox(a, single) {
  const img = h("img", { alt: a.name, loading: "lazy", decoding: "async", draggable: false, width: a.w || null, height: a.h || null, onerror: e => e.target.parentElement.classList.add("broken"), onload: e => e.target.parentElement.classList.add("ready"), src: a.url });
  return h("button.att-img", { type: "button", "aria-label": `${a.name}, büyüt`, dataset: { name: a.name }, style: single && a.w ? { ...fit(a), aspectRatio: `${a.w}/${a.h}` } : {}, onclick: e => lightbox(e.currentTarget) }, img);
}

/** go: verilirse "Mesaja git" düğmesi çıkar (galeri). Tam ekran görsel; ok tuşlarıyla listedeki diğer görseller arasında gezilir. */
export function lightbox(from, go) {
  const all = [...from.closest(".msgs, .gal, .msg:not(.msgs *)").querySelectorAll(".att-img:not(.broken)")];
  let i = all.indexOf(from);
  const img = h("img", { alt: "", draggable: false, onclick: () => stage.classList.toggle("zoom") }), name = h("b.ellipsis"), info = h("small"), stage = h("div.lb-stage", { onclick: e => { if (e.target === stage) m.close(); } }, img);
  const down = h("a.icon-btn", { "aria-label": "İndir", "data-tip": "İndir" }, icon("download")), open = h("a.icon-btn", { target: "_blank", rel: "noopener", "aria-label": "Yeni sekmede aç", "data-tip": "Yeni sekmede aç" }, icon("external-link"));
  const prev = iconButton("chevron-left", "Önceki", () => show(i - 1), { class: "lb-nav prev" }), next = iconButton("chevron-right", "Sonraki", () => show(i + 1), { class: "lb-nav next" });
  function show(n) {
    if (!all[n]) return;
    const dir = Math.sign(n - i); i = n;
    const src = all[i].querySelector("img").src, msg = all[i].m || all[i].closest(".msg").m; // galeride mesajın kendisi değil, özeti vardır
    stage.classList.remove("zoom"); img.src = src; name.textContent = named(display(msg.author, serverId(msg)));
    info.textContent = [fullTime(msg.created_at), all.length > 1 && `${i + 1}/${all.length}`].filter(Boolean).join(", ");
    down.href = open.href = src; down.download = all[i].dataset.name || "gorsel";
    prev.disabled = !i; next.disabled = i === all.length - 1;
    if (dir) animate(img, [{ opacity: 0, transform: `translateX(${dir * 40}px)` }, {}], { duration: 220 });
  }
  /** Küçük resimle büyük görsel arasındaki dönüşüm. Küçük resim kırpılmışsa fazlası clip-path ile gizlenir. */
  function between() {
    const small = all[i].getBoundingClientRect(), big = img.getBoundingClientRect(); // img: henüz canlandırılmıyor
    if (!small.width || !big.width || small.bottom < 0 || small.top > innerHeight || stage.classList.contains("zoom")) return null;
    const k = Math.max(small.width / big.width, small.height / big.height), cx = Math.max(0, (big.width - small.width / k) / 2), cy = Math.max(0, (big.height - small.height / k) / 2);
    return { transformOrigin: "0 0", transform: `translate(${small.left - big.left - cx * k}px, ${small.top - big.top - cy * k}px) scale(${k})`, clipPath: `inset(${cy}px ${cx}px round ${10 / k}px)` };
  }
  const whole = { transformOrigin: "0 0", transform: "none", clipPath: "inset(0px 0px round 8px)" };
  function leave() {
    const to = !still() && between(), thumb = all[i]; if (!to) return 0;
    thumb.style.visibility = "hidden"; setTimeout(() => { thumb.style.visibility = ""; }, 210);
    animate(img, [whole, to], { duration: 210, fill: "forwards" });
    return 210;
  }
  const m = modal({ title: "Görsel", bare: true, size: "lightbox", onleave: leave, body: [h("header.lb-head", null, h("span.grow", null, name, info), go && iconButton("message-circle", "Mesaja git", () => { m.close(); go(all[i].m); }), open, down, iconButton("x", "Kapat", () => m.close())), stage, prev, next], onclose: () => from.isConnected && from.focus({ preventScroll: true }) });
  m.el.addEventListener("keydown", e => { if (e.key === "ArrowLeft") show(i - 1); if (e.key === "ArrowRight") show(i + 1); });
  show(i);
  if (still()) return;
  const thumb = all[i], fly = () => { const at = m.el.isConnected && between(); if (!at) return; thumb.style.visibility = "hidden"; const a = animate(img, [at, whole], { duration: 280 }); if (a) a.onfinish = a.oncancel = () => { thumb.style.visibility = ""; }; };
  img.complete && img.naturalWidth ? fly() : img.decode?.().then(fly, () => {});
}

const posts = new Map(); // gönderi id → istek; mesaj yeniden çizilince baştan sorulmaz
on("post_update post_delete", d => posts.delete(d.id)); on("relation", () => posts.clear());
/** Paylaşılan gönderinin küçük kartı. Yüksekliği sabittir, gelince sohbet kaymaz. */
function postLink(id) {
  const body = h("span.grow", null, h("i.skeleton"), h("i.skeleton")), el = h("a.post-link", { href: `#/gonderi/${id}` }, body);
  if (!posts.has(id)) posts.set(id, api.get(`/posts/${id}`));
  posts.get(id).then(p => {
    const pic = p.media.find(f => f.type.startsWith("image/"));
    fill(el, h("span.grow", null, h("span.post-link-who", null, avatar(p.author, 22), h("b.ellipsis", null, p.author.name), h("small", null, "Gönderi")),
      h("span.post-link-text", null, plain(p.content) || (pic ? "Fotoğraf paylaştı" : "Video paylaştı"))), pic ? h("img", { src: pic.url, alt: "", loading: "lazy" }) : p.media.length > 0 && h("span.post-link-video", null, icon("play", 22)));
  }).catch(e => { posts.delete(id); el.classList.add("gone"); fill(el, icon(e.status === 404 ? "lock" : "wifi-off", 20), h("span.grow", null, h("b", null, e.status === 404 ? "Bu gönderiyi göremiyorsun" : "Gönderi yüklenemedi"), h("small", null, e.status === 404 ? "Silinmiş ya da yalnızca arkadaşlarına açık." : "Açmak için dokun."))); });
  return el;
}

const PICTURE = /^https:\/\/[^/?#]+\/[^?#]*\.(?:png|jpe?g|gif|webp|avif)(?:\?[^#]*)?$/i;
const imageLinks = text => [...new Set(urls(text).filter(u => PICTURE.test(u) && new URL(u).origin !== location.origin))].slice(0, 3);
/** Başka sitedeki görsel. İndirmek o siteye IP adresini verir, bu yüzden tercih açılmadıkça tıklamayı bekler. */
function linkImage(url) {
  const host = new URL(url).hostname, box = h("div.link-img");
  const load = () => {
    const img = h("img", { alt: `${host} görseli`, referrerPolicy: "no-referrer", decoding: "async", loading: "lazy", draggable: false, onerror: () => { box.classList.add("gone"); fill(box, icon("image-off", 18), h("span", null, `${host} görseli açılamadı.`)); }, onload: e => e.target.parentElement.classList.add("ready") });
    img.src = url; // referrerPolicy'den sonra: ilk istek de adresimizi taşımasın
    fill(box, h("button.att-img", { type: "button", "aria-label": `${host} görseli, büyüt`, onclick: e => lightbox(e.currentTarget) }, img));
  };
  if (pref("autoImages")) load();
  else fill(box, h("button.link-img-ask", { type: "button", onclick: load }, icon("image", 20), h("span", null, h("b", null, "Görseli göster"), h("small.ellipsis", null, host))));
  return box;
}

function youtube(id) {
  const box = h("div.yt", null,
    h("button.yt-thumb", { type: "button", "aria-label": "YouTube videosunu oynat", onclick: () => box.firstChild.replaceWith(h("iframe", { src: `https://www.youtube-nocookie.com/embed/${id}?autoplay=1`, title: "YouTube videosu", allow: "autoplay; encrypted-media; picture-in-picture; fullscreen", allowFullscreen: true, referrerPolicy: "strict-origin-when-cross-origin" })) },
      h("img", { src: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`, alt: "", loading: "lazy", onerror: e => e.target.remove() }), h("span.yt-play", null, icon("play", 24))),
    h("a.yt-link", { href: `https://www.youtube.com/watch?v=${id}`, target: "_blank", rel: "noopener noreferrer" }, "YouTube'da aç", icon("external-link", 14)));
  return box;
}

let playing = null;
export const stopAudio = () => playing?.pause();
/** Dalga biçimli oynatıcı; ses dosyaları için dalga yoksa düz çubuk çizilir. */
function audioPlayer(url, { duration: total = 0, wave = [], name } = {}) {
  const audio = new Audio(); audio.preload = "none"; audio.src = url;
  const bars = wave.length ? wave : Array(40).fill(0), d = bars.map((v, i) => { const y = 1.5 + v / 100 * 13; return `M${i * 4 + 2} ${16 - y}V${16 + y}`; }).join("");
  const layer = () => { const NS = "http://www.w3.org/2000/svg", svg = document.createElementNS(NS, "svg"), p = document.createElementNS(NS, "path"); svg.setAttribute("viewBox", `0 0 ${bars.length * 4} 32`); svg.setAttribute("preserveAspectRatio", "none"); svg.setAttribute("aria-hidden", "true"); p.setAttribute("d", d); svg.append(p); return svg; };
  const time = h("time"), track = h("div.wave", { role: "slider", tabIndex: 0, "aria-label": "Konum", "aria-valuemin": 0 }, layer(), layer());
  const len = () => total || (isFinite(audio.duration) ? audio.duration : 0);
  let raf = 0;
  const paint = () => {
    const at = audio.currentTime, l = len();
    track.style.setProperty("--p", `${l ? Math.min(100, at / l * 100) : 0}%`);
    time.textContent = duration(at || audio.paused === false ? at : l); track.setAttribute("aria-valuemax", Math.round(l)); track.setAttribute("aria-valuenow", Math.round(at)); track.setAttribute("aria-valuetext", duration(at));
  };
  const loop = () => { paint(); raf = audio.paused ? 0 : requestAnimationFrame(loop); };
  const toggleBtn = iconButton("play", "Oynat", () => {
    if (!audio.paused) return audio.pause();
    playing?.pause(); playing = audio; audio.playbackRate = rate();
    if (pref("speakerId")) audio.setSinkId?.(pref("speakerId")).catch(() => {}); // çıkarılmış aygıtta varsayılana düşer
    audio.play().catch(() => toast("Ses oynatılamadı. Dosya bu tarayıcıda desteklenmiyor olabilir.", { kind: "error" }));
  }, { class: "play" });
  const state = on => { toggleBtn.setAttribute("aria-label", on ? "Duraklat" : "Oynat"); toggleBtn.dataset.tip = on ? "Duraklat" : "Oynat"; setIcon(toggleBtn, on ? "pause" : "play"); };
  const rate = () => +localStorage.getItem("scord_rate") || 1, rateBtn = h("button.rate", { type: "button", "aria-label": "Oynatma hızı", onclick: () => { const r = { 1: 1.5, 1.5: 2, 2: 1 }[rate()] || 1; localStorage.setItem("scord_rate", r); audio.playbackRate = r; rateBtn.textContent = `${r}x`.replace(".", ","); } }, `${rate()}x`.replace(".", ","));
  const seek = s => { audio.currentTime = Math.max(0, Math.min(len(), s)); paint(); };
  Object.assign(audio, { onplay: () => { state(true); loop(); }, onpause: () => { state(false); paint(); }, onended: () => { audio.currentTime = 0; state(false); paint(); }, onloadedmetadata: paint });
  track.onpointerdown = e => { const r = track.getBoundingClientRect(), move = x => seek((x - r.left) / r.width * len()); track.setPointerCapture(e.pointerId); move(e.clientX); track.onpointermove = p => move(p.clientX); track.onpointerup = track.onpointercancel = () => { track.onpointermove = null; }; };
  track.onkeydown = e => { const s = { ArrowLeft: -5, ArrowRight: 5 }[e.key]; if (s) { e.preventDefault(); e.stopPropagation(); seek(audio.currentTime + s); } };
  if (!total) audio.preload = "metadata";
  paint();
  return h("div.audio", { class: name ? "file" : "" }, toggleBtn, h("div.grow", null, name && h("b.ellipsis", null, name), track), time, rateBtn, name && h("a.icon-btn.small", { href: url, download: name, "aria-label": "İndir", "data-tip": "İndir" }, icon("download")),
    name && iconButton("disc-3", "Ses kanalında herkese çal", () => playItems([{ kind: "file", id: url.split("/").at(-1), title: name.replace(/\.\w+$/, "") }]), { class: "small" }));
}

// ── Anket ──
export function timeLeft(ms) {
  const s = Math.max(0, Math.ceil((ms - Date.now()) / 1000));
  if (s >= 86400) return `${Math.floor(s / 86400)} gün ${Math.floor(s % 86400 / 3600)} sa`; if (s >= 3600) return `${Math.floor(s / 3600)} sa ${Math.floor(s % 3600 / 60)} dk`;
  return s >= 60 ? `${Math.floor(s / 60)} dk` : `${s} sn`;
}
const clocks = document.getElementsByClassName("poll-clock");
setInterval(() => { for (const c of [...clocks]) c.tick?.(); }, 1000);

function pollCard(m) {
  const multi = m.meta.multi, foot = h("footer"), el = h("div.poll", { role: "group", "aria-label": `Anket: ${m.meta.question}` });
  const vote = busy(async e => {
    const i = +e.currentTarget.dataset.i, now = m.meta.votes.flatMap((v, n) => v.includes(S.me.id) ? [n] : []);
    const options = now.includes(i) ? now.filter(n => n !== i) : multi ? [...now, i] : [i];
    el.update(await api.put(`/messages/${m.id}/vote`, { options }));
  });
  const rows = m.meta.options.map((o, i) => h("button.poll-opt", { type: "button", role: multi ? "checkbox" : "radio", dataset: { i }, onclick: vote }, h("i.poll-mark", null, icon("check", 13)), h("span.poll-label", null, o), h("span.poll-faces"), h("b.poll-pct"), h("i.poll-bar")));
  el.update = next => {
    m = next;
    const v = m.meta.votes, ids = new Set(v.flat()), voters = ids.size, botVoters = [...ids].filter(id => user(id).bot).length, who = [voters > botVoters && `${voters - botVoters} kişi`, botVoters && `${botVoters} bot`].filter(Boolean).join(", "), top = Math.max(1, ...v.map(x => x.length)), closed = m.meta.closed || (m.meta.closes_at && m.meta.closes_at <= Date.now());
    el.classList.toggle("closed", !!closed); el.classList.toggle("voted", v.flat().includes(S.me.id));
    rows.forEach((r, i) => {
      const n = v[i]?.length || 0, pct = voters ? Math.round(n / voters * 100) : 0;
      r.disabled = closed || !canReact(m); r.setAttribute("aria-checked", String(!!v[i]?.includes(S.me.id))); r.setAttribute("aria-label", `${m.meta.options[i]}, ${n} oy`);
      r.style.setProperty("--p", pct / 100); r.classList.toggle("top", closed && n === top && n > 0);
      roll(r.querySelector(".poll-pct"), pct, `%${pct}`); fill(r.querySelector(".poll-faces"), (v[i] || []).slice(-3).map(id => avatar(user(id), 20)));
    });
    const clock = h("span"); if (!closed && m.meta.closes_at) { clock.className = "poll-clock"; clock.tick = () => { if (m.meta.closes_at <= Date.now()) el.update(m); else clock.textContent = `${timeLeft(m.meta.closes_at)} kaldı`; }; clock.tick(); } else if (closed) clock.textContent = "Anket kapandı";
    fill(foot, h("button.linkish", { type: "button", disabled: !voters, onclick: e => voterList(e.currentTarget, m) }, `${who || "Kimse"} oy ver${voters ? "di" : "medi"}`), multi && !closed && h("span", null, "Birden çok seçilebilir"), clock.textContent && clock,
      !closed && (mine(m) || canModerate(m)) && h("button.linkish", { type: "button", onclick: async () => { if (await confirmBox({ title: "Anketi kapat", body: "Kapanan ankete artık oy verilemez.", label: "Kapat" })) api.post(`/messages/${m.id}/close-poll`).catch(oops); } }, "Anketi kapat"));
  };
  fill(el, h("header", null, icon("chart-column", 18), h("h3", null, m.meta.question)), h("div.poll-opts", { role: multi ? "group" : "radiogroup" }, rows), foot);
  el.update(m);
  return el;
}
const people = ids => ids.map(id => h("button.person", { type: "button", "data-profile": id }, avatar(user(id), 26), h("span.ellipsis", null, user(id).name), botTag(user(id))));
function voterList(anchor, m) {
  popover(anchor, h("div.people-pop", null, m.meta.options.map((o, i) => m.meta.votes[i]?.length ? h("section", null, h("h4", null, o), people(m.meta.votes[i])) : null)));
}

// ── Zar ve yazı tura ──
const PIPS = [[], [4], [0, 8], [0, 4, 8], [0, 2, 6, 8], [0, 2, 4, 6, 8], [0, 2, 3, 5, 6, 8]];
const die = n => h("span.die", null, Array.from({ length: 9 }, (_, i) => h("i", { class: PIPS[n].includes(i) ? "on" : "" })));
function rollCard(m, fresh) {
  const { type, sides, result } = m.meta, animate = fresh && !calm();
  const label = h("b"), sub = h("small", null, type === "coin" ? "Yazı tura" : `${sides} yüzlü zar`), stage = h("div.roll-stage"), el = h("div.roll", { class: `r-${type}` }, stage, h("span", null, label, sub));
  const done = () => { label.textContent = type === "coin" ? (result === "yazi" ? "Yazı geldi" : "Tura geldi") : `${result} geldi`; el.classList.add("done"); };
  if (type === "coin") fill(stage, h("span.coin", { class: result }, h("i", null, "Y"), h("i", null, "T")));
  const face = n => fill(stage, sides === 6 ? die(n) : h("span.poly", null, n));
  if (type === "dice") face(result);
  if (!animate) { done(); return el; }
  el.classList.add("rolling"); label.textContent = type === "coin" ? "Dönüyor…" : "Yuvarlanıyor…";
  const t = type === "dice" ? setInterval(() => face(1 + Math.floor(Math.random() * sides)), 80) : 0;
  setTimeout(() => { clearInterval(t); el.classList.remove("rolling"); if (type === "dice") face(result); done(); if (type === "dice" && result === sides) confetti(stage); }, 900);
  return el;
}

// ── Silinenin izi ── İçerik hiçbir yerde tutulmaz; ardışık silmeler tek satırda sayılır.
export function traceOf({ m }, n = 1) {
  return messageEl({ id: m.id, channel_id: m.channel_id, thread_id: m.thread_id, author: m.author, kind: "system", content: n > 1 ? `${n} mesaj silindi` : "Mesaj silindi", meta: { event: "trace", n }, attachments: [], reactions: [], created_at: m.created_at });
}

// ── Tepkiler ──
const names = ids => { const n = ids.map(id => id === S.me.id ? "Sen" : user(id).username === "?" ? null : named(display({ id }, channel(S.route.channelId)?.server_id))).filter(Boolean).slice(0, 8), more = ids.length - n.length; return (n.length ? n.join(", ") + (more ? ` ve ${more} kişi daha` : "") : `${ids.length} kişi`); };
/** SCORD'dakilerle Discord'dakilerin toplamı ve kimler. */
const countOf = r => r.users.length + (r.discord || 0), whoOf = r => [r.users.length && names(r.users), r.discord && `Discord'dan ${r.discord} kişi`].filter(Boolean).join(", ");
const sparkle = (b, emoji) => { const box = b.parentElement, at = h("span.burst-at", { style: { left: `${b.offsetLeft + 16}px`, top: `${b.offsetTop + 14}px` } }); box.append(at); burst(at, () => emojiNode(emoji)); if (at.childElementCount) setTimeout(() => at.remove(), 600); else at.remove(); };
export function paintReactions(el) {
  const { m, reacts: box } = el;
  if (!box) return;
  const have = new Map([...box.querySelectorAll(".reaction")].map(b => [b.dataset.emoji, b])), first = !el.painted; el.painted = true;
  for (const r of m.reactions) {
    let b = have.get(r.emoji); have.delete(r.emoji);
    const n = countOf(r);
    if (!b) {
      b = h("button.reaction", { type: "button", class: first ? "" : "pop", dataset: { emoji: r.emoji, n }, onclick: () => react(el.m, r.emoji), onpointerenter: () => { b.dataset.tip = whoOf(b.r); } }, h("span", null, emojiNode(r.emoji)), h("b", null, n));
      box.insertBefore(b, box.querySelector(".add-reaction"));
      if (!first && b.isConnected && r.users.includes(S.me.id)) sparkle(b, r.emoji);
    } else if (+b.dataset.n !== n) { if (n > +b.dataset.n && r.users.at(-1) === S.me.id) sparkle(b, r.emoji); b.lastChild.replaceWith(h("b", { class: n > +b.dataset.n ? "up" : "down" }, n)); b.dataset.n = n; }
    b.r = r; b.dataset.tip = whoOf(r); b.setAttribute("aria-pressed", String(r.users.includes(S.me.id))); b.setAttribute("aria-label", `${r.emoji.startsWith(":") ? r.emoji.split(":")[1] : r.emoji}, ${n} tepki`);
    b.disabled = !canReact(m);
  }
  have.forEach(b => b.remove());
  const add = box.querySelector(".add-reaction");
  if (m.reactions.length && !add && !el.isPreview && canReact(m)) box.append(iconButton("smile-plus", "Tepki ekle", e => pickReaction(el.m, e.currentTarget), { class: "add-reaction" }));
  if (!m.reactions.length) add?.remove();
  for (const f of hooks.reactions) f(el);
}
/** Tepkiyi hemen gösterir, sunucu reddederse geri alır. */
export async function react(m, emoji) {
  const before = m.reactions, has = before.find(r => r.emoji === emoji)?.users.includes(S.me.id), show = reactions => emit("reaction", { message_id: m.id, channel_id: m.channel_id, reactions });
  show(has ? before.map(r => r.emoji === emoji ? { ...r, users: r.users.filter(u => u !== S.me.id) } : r).filter(countOf)
    : before.some(r => r.emoji === emoji) ? before.map(r => r.emoji === emoji ? { ...r, users: [...r.users, S.me.id] } : r) : [...before, { emoji, users: [S.me.id] }]);
  try { await api[has ? "del" : "put"](`/messages/${m.id}/reactions/${encodeURIComponent(emoji)}`); if (!has) useEmoji(emoji); } catch (e) { show(before); oops(e); }
}
async function pickReaction(m, anchor) {
  const el = anchor.closest(".msg"); el?.classList.add("held");
  const v = await pickEmoji(anchor, { side: "left" });
  el?.classList.remove("held");
  if (v && !m.reactions.find(r => r.emoji === v)?.users.includes(S.me.id)) react(m, v);
}
function showReactions(m) {
  modal({ title: "Tepkiler", size: "small", body: m.reactions.map(r => h("section.react-list", null, h("h4", null, emojiNode(r.emoji), ` ${countOf(r)}`), h("div", null, people(r.users)), r.discord && h("p.muted", null, `Discord'dan ${r.discord} kişi`))) });
}

export function paintThread(el) {
  const t = el.m.thread;
  if (!el.threadBox || el.inThread) return;
  fill(el.threadBox, t?.count ? h("button.thread-link", { type: "button", onclick: () => emit("chat:thread", { m: el.m }) }, icon("messages-square", 16), h("b", null, `${t.count} yanıt`), h("span", null, "Konuyu aç"), icon("chevron-right", 15)) : null);
}

// ── Araç çubuğu ── (tek öğe; fare ya da odak hangi mesajdaysa oraya taşınır)
let bar, barFor;
export function showToolbar(el) {
  if (el === barFor && bar?.parentElement === el) return;
  const { m } = el; barFor = el; bar?.remove();
  if (m.kind === "system" || m.pending || m.failed || el.editor || el.isPreview || el.classList.contains("blocked")) return;
  const reactable = canReact(m);
  bar = h("div.msg-tools", { role: "toolbar", "aria-label": "Mesaj işlemleri" },
    reactable && quickEmojis().slice(0, 3).map(v => h("button.icon-btn.quick", { type: "button", "aria-label": `${v} tepkisi ver`, onclick: () => react(el.m, v) }, emojiNode(v))),
    reactable && iconButton("smile-plus", "Tepki ekle", e => pickReaction(el.m, e.currentTarget)),
    canWrite(m) && iconButton("reply", "Yanıtla", () => emit("chat:reply", { m: el.m, thread: el.inThread })),
    canWrite(m) && !el.inThread && iconButton("messages-square", "Konu aç", () => emit("chat:thread", { m: el.m })),
    mine(m) && m.kind === "text" && iconButton("pencil", "Düzenle", () => startEdit(el)),
    iconButton(S.saved.has(m.id) ? "bookmark-check" : "bookmark", S.saved.has(m.id) ? "Kaydı kaldır" : "Kaydet", () => toggleSaved(m), { class: S.saved.has(m.id) ? "on" : "" }),
    iconButton("ellipsis", "Diğer", e => messageMenu(e, el)));
  el.append(bar);
}
export function hideToolbar() { if (bar && !bar.matches(":focus-within")) { bar.remove(); barFor = null; } }

export function messageMenu(e, el) {
  const { m } = el;
  if (m.pending || m.failed || el.isPreview || m.meta?.event === "trace") return;
  const sys = m.kind === "system", anchor = e.type === "contextmenu" ? e : e.currentTarget || el;
  const picked = selected()?.el === el ? selected().text : ""; // menü açılınca seçim kaybolabilir
  if (e.type === "contextmenu") e.preventDefault();
  el.classList.add("held");
  const quick = phone() && !sys && canReact(m), sheet = menu(anchor, [
    phone() && !sys && { title: `${display(m.author, serverId(m)).name}, ${fullTime(m.created_at)}` },
    quick && h("div.sheet-react", { role: "group", "aria-label": "Hızlı tepki" }, quickEmojis().slice(0, 6).map(v => h("button", { type: "button", "aria-label": `${v} tepkisi ver`, "aria-pressed": String(!!m.reactions.find(r => r.emoji === v)?.users.includes(S.me.id)), onclick: () => { sheet.close(); react(el.m, v); } }, emojiNode(v))), iconButton("smile-plus", "Başka tepki", () => { sheet.close(); pickReaction(el.m, el); })),
    !quick && !sys && canReact(m) && { label: "Tepki ekle", icon: "smile-plus", run: () => pickReaction(m, el.querySelector(".msg-tools") || el) },
    !sys && canWrite(m) && { label: "Yanıtla", icon: "reply", run: () => emit("chat:reply", { m, thread: el.inThread }) },
    !sys && canWrite(m) && !el.inThread && { label: "Konu aç", icon: "messages-square", run: () => emit("chat:thread", { m }) },
    m.kind === "text" && m.content && !STICKER.test(m.content) && canWrite(m) && { label: "Alıntıla", icon: "quote", run: () => emit("chat:quote", { m, thread: el.inThread, text: picked || m.content.replace(/<@&?\d+>|<#\d+>|<:\w+:\d+>/g, plain) }) },
    mine(m) && m.kind === "text" && { label: "Düzenle", icon: "pencil", run: () => startEdit(el) },
    !sys && "-",
    !sys && { label: S.saved.has(m.id) ? "Kaydı kaldır" : "Kaydet", icon: S.saved.has(m.id) ? "bookmark-check" : "bookmark", run: () => toggleSaved(m) },
    !sys && { label: "Bana hatırlat", icon: "alarm-clock", run: () => remindMenu(anchor.isConnected === false ? el : anchor, m) },
    m.kind === "text" && urls(m.content).some(youtubeId) && { label: "Ses kanalında çal", icon: "disc-3", run: () => playText(urls(m.content).find(youtubeId)).catch(oops) },
    ["text", "voice"].includes(m.kind) && { label: "İlet", icon: "forward", run: () => forward(m) }, albumItem(m), !sys && "-",
    m.content && !STICKER.test(m.content) && { label: "Metni kopyala", icon: "copy", run: () => copy(picked || getSelection().toString() || m.content.replace(/<@&?\d+>|<#\d+>|<:\w+:\d+>/g, plain)) },
    phone() && m.content && !STICKER.test(m.content) && { label: "Metni seç", icon: "type", run: () => modal({ title: "Metni seç", size: "small", body: h("div.msg-text.pick-text", null, format(m.content, { channelId: m.channel_id })) }) },
    m.kind === "text" && !STICKER.test(m.content) && /\p{L}/u.test(m.content.replace(/https?:\S+|<[^>]*>/g, "")) && { label: "Çevir", icon: "languages", run: () => translateMessage(el) },
    { label: "Bağlantıyı kopyala", icon: "link", run: () => copyLink(`k/${m.channel_id}/${m.id}`, "Mesajın bağlantısı") },
    !el.inThread && { label: "Buradan okunmadı say", icon: "mail-open", run: () => emit("chat:unread", { m }) },
    !el.inThread && { label: markOf(m.channel_id) === m.id ? "Kaldığın yer işaretini kaldır" : "Buraya kadar okudum", icon: "book-marked", run: () => toggleMark(m) },
    m.edited_at && { label: "Düzenleme geçmişi", icon: "history", run: () => showHistory(m) },
    m.reactions.length > 0 && { label: "Tepkileri gör", icon: "users", run: () => showReactions(m) },
    canPin(m) && { label: m.pinned ? "Sabitlemeyi kaldır" : "Sabitle", icon: m.pinned ? "pin-off" : "pin", run: () => togglePin(m) },
    ...[...hooks.menu].flatMap(f => f(m, el) || []),
    (mine(m) && !sys || canModerate(m) || canReport(m)) && "-",
    canReport(m) && { label: "Mesajı raporla", icon: "flag", danger: true, run: () => reportModal(m) },
    (mine(m) && !sys || canModerate(m)) && { label: "Sil", icon: "trash-2", danger: true, hint: e.shiftKey ? "Hemen" : "", run: () => remove(m, e.shiftKey) },
  ], { key: "message", onclose: () => el.classList.remove("held") });
}
// ── Kaldığın yer ── Sohbet başına bir işaret; okundu bilgisinden bağımsızdır, kişi kaldırana dek durur.
export const markOf = channelId => pref("bookmarks")[channelId] || 0;
function toggleMark(m) {
  const { [m.channel_id]: old, ...rest } = pref("bookmarks"), all = Object.entries(rest).sort((a, b) => b[1] - a[1]).slice(0, 99);
  setPref("bookmarks", { ...Object.fromEntries(all), ...(old === m.id ? {} : { [m.channel_id]: m.id }) });
  toast(old === m.id ? "İşaret kaldırıldı." : "Kaldığın yer işaretlendi. Alt+K ile buraya dönersin.", { kind: "ok", ms: 3000 });
}
// ── Alıntı ── Mesaj metninin bir parçası seçilince yanında küçük bir düğme belirir.
/** Tek bir mesajın metni içindeki seçim → {el, text, range} ya da null. */
function selected() {
  const s = getSelection(); if (!s.rangeCount || s.isCollapsed) return null;
  const range = s.getRangeAt(0), node = range.commonAncestorContainer, box = (node.nodeType === 1 ? node : node.parentElement).closest(".msg-text"), el = box?.closest(".msg"), text = s.toString().trim();
  return el?.m && !el.isPreview && text ? { el, text, range } : null;
}
const quotePop = h("div.quote-pop", { popover: "manual" }, h("button", { type: "button", onpointerdown: e => e.preventDefault(), onclick: () => { const s = selected(); quotePop.hidePopover(); if (s) { getSelection().removeAllRanges(); emit("chat:quote", { m: s.el.m, thread: s.el.inThread, text: s.text }); } } }, icon("quote", 15), "Alıntıla"));
document.body.append(quotePop);
function offerQuote() {
  const s = selected(), show = s && canWrite(s.el.m) && s.el.m.kind === "text" && !document.querySelector(".popover");
  if (!show) return quotePop.matches(":popover-open") && quotePop.hidePopover();
  const r = s.range.getBoundingClientRect(), below = matchMedia("(pointer: coarse)").matches || r.top < 60; // dokunmatikte üstte tarayıcının kendi menüsü durur
  if (!quotePop.matches(":popover-open")) quotePop.showPopover();
  quotePop.style.left = `${Math.max(8, Math.min(innerWidth - quotePop.offsetWidth - 8, r.left + (r.width - quotePop.offsetWidth) / 2))}px`;
  quotePop.style.top = `${below ? Math.min(innerHeight - 50, r.bottom + 10) : r.top - quotePop.offsetHeight - 6}px`;
}
let quoteTimer; const soonQuote = () => { clearTimeout(quoteTimer); quoteTimer = setTimeout(offerQuote, 120); };
document.addEventListener("pointerup", soonQuote); document.addEventListener("selectionchange", () => { if (getSelection().isCollapsed) soonQuote(); });
document.addEventListener("scroll", () => quotePop.matches(":popover-open") && quotePop.hidePopover(), true); on("route", () => quotePop.matches(":popover-open") && quotePop.hidePopover());

/** Seçili mesajda kısayollar: Shift+tık ya da Shift+Delete onay sormadan siler. */
export function messageKey(e, el) {
  const { m } = el;
  if (m.pending || m.failed || m.kind === "system") return;
  const k = e.key.toLocaleLowerCase("tr");
  if (e.key === "ContextMenu" || e.key === "Enter") { e.preventDefault(); showToolbar(el); messageMenu({ type: "key", currentTarget: el.querySelector(".msg-tools") || el, shiftKey: e.shiftKey }, el); }
  else if (e.key === "Delete" && (mine(m) || canModerate(m))) remove(m, e.shiftKey);
  else if (e.ctrlKey || e.metaKey || e.altKey) return;
  else if (k === "r" && canWrite(m)) { e.preventDefault(); emit("chat:reply", { m, thread: el.inThread }); }
  else if (k === "e" && mine(m) && m.kind === "text") { e.preventDefault(); startEdit(el); }
}

export const togglePin = m => api[m.pinned ? "del" : "put"](`/messages/${m.id}/pin`).then(() => m.pinned && toast("Sabitleme kaldırıldı.", { kind: "ok" })).catch(oops);
export async function remove(m, now) {
  if (now || await confirmBox({ title: "Mesaj silinsin mi?", body: m.thread?.count ? "Mesajla birlikte konusundaki yanıtlar da silinir. Bu işlem geri alınamaz." : `“${summary(m).slice(0, 120)}” kalıcı olarak silinecek. Shift tuşuna basılı tutarsan bu soru sorulmaz.`, label: "Sil", danger: true })) api.del(`/messages/${m.id}`).catch(oops);
}

export function startEdit(el) {
  if (el.editor || el.m.kind !== "text") return;
  const { m } = el, done = () => { const had = el.editor?.el.contains(document.activeElement); el.editor?.destroy(); el.editor = null; el.classList.remove("editing"); paintContent(el); if (had) emit("chat:focus", { thread: el.inThread }); };
  const save = async () => {
    const content = el.editor.value().trim();
    if (content === m.content) return done();
    if (!content && !m.attachments.length) return remove(m);
    try { await api.patch(`/messages/${m.id}`, { content }); done(); } catch (e) { oops(e); }
  };
  el.editor = textInput(m.channel_id, { value: m.content, label: "Mesajı düzenle", onsubmit: save, onescape: done, always: true });
  bar?.remove(); el.classList.add("editing");
  fill(el.content, h("div.msg-edit", null, el.editor.el, h("footer", null, h("small", null, "Vazgeçmek için Esc, kaydetmek için Enter"), h("span.grow"), button("Vazgeç", done, { kind: "small ghost" }), button("Kaydet", save, { kind: "small primary" }))), m.attachments.length ? attachments(m.attachments) : null);
  el.editor.focus(true);
  el.scrollIntoView({ block: "nearest" });
}

function showHistory(m) {
  const body = h("div.history", null, spinner());
  modal({ title: "Düzenleme geçmişi", body });
  const row = (at, content, note) => h("section", null, h("small", null, fullTime(at), note), h("div.msg-text", null, content ? format(content, { channelId: m.channel_id }) : h("em.muted", null, "Metin yoktu")));
  api.get(`/messages/${m.id}/edits`).then(list => fill(body, row(m.edited_at, m.content, ", şu anki hali"), list.reverse().map(e => row(e.at, e.content))))
    .catch(e => fill(body, empty(scene("hata", 160), "Geçmiş açılamadı", e.message)));
}

// ── Seçim penceresi ve iletme ──
/** items: [{id, name, hint, node}] → seçilen kimlikler ya da null. */
export function choose({ title, subtitle, items, label, max = 10, none = "Eşleşen yok.", selected = [] }) {
  return new Promise(resolve => {
    let result = null;
    const chosen = new Set(selected), list = h("div.choose-list", { role: "group", "aria-label": title });
    const draw = q => { const found = items.filter(i => fold(`${i.name} ${i.hint || ""}`).includes(fold(q))).slice(0, 100); fill(list, found.length ? found.map(i => h("label.choose", null, i.node, h("span.grow", null, h("b.ellipsis", null, i.name), i.hint && h("small.ellipsis", null, i.hint)), h("input", { type: "checkbox", checked: chosen.has(i.id), onchange: e => { if (!e.target.checked) chosen.delete(i.id); else if (chosen.size < max) chosen.add(i.id); else { e.target.checked = false; toast(`En fazla ${max} seçim yapabilirsin.`); } } }))) : h("p.muted", null, none)); };
    const search = h("input.input", { type: "search", placeholder: "Ara", "aria-label": "Ara", oninput: () => draw(search.value) });
    draw("");
    modal({ title, subtitle, size: "small", body: [search, list], onclose: () => resolve(result), actions: [{ label: "Vazgeç" }, { label, kind: "primary", run: () => { if (!chosen.size && !selected.length) { toast("Önce birini seç."); return false; } result = [...chosen]; } }] });
    search.focus();
  });
}
/** Yazabildiğim bütün sohbetler, en son konuşulan önce: choose() öğeleri. */
export function chatItems() {
  return [...[...S.dms.values()].map(c => ({ c, hint: c.kind === "group" ? `${c.members.length} kişi` : "Özel mesaj", node: c.kind === "dm" ? avatar(user(dmPeer(c).id), 32) : h("span.choose-icon", null, icon("users", 17)) })),
    ...[...S.servers.values()].flatMap(s => s.channels.filter(canSend).map(c => ({ c, hint: s.name, node: serverIcon(s, 32) })))]
    .sort((a, b) => b.c.last_message_id - a.c.last_message_id).map(i => ({ ...i, id: i.c.id, name: i.c.server_id ? `#${i.c.name}` : channelName(i.c) }));
}
async function forward(m) {
  const targets = await choose({ title: "Mesajı ilet", subtitle: summary(m).slice(0, 80), items: chatItems(), label: "İlet", max: 5, none: "Bu adla bir sohbet yok." });
  if (!targets) return;
  try {
    // Sunucu yalnızca kişinin kendi yüklediği dosyayı kabul eder; ekler bu yüzden yeniden yüklenir
    const attachments = await Promise.all(m.attachments.map(async a => ({ ...await api.upload(new File([await (await fetch(a.url)).blob()], a.name, { type: a.type })), w: a.w, h: a.h })));
    const raw = STICKER.test(m.content) || GIF.test(m.content) || THEME.test(m.content), quiet = m.content.replace(/<@&?\d+>/g, plain).replace(/@(everyone|here)\b/g, "@\u200b$1");
    const content = raw ? m.content : [`*İletildi: ${display(m.author, serverId(m)).name.replace(/[*_~`|<@\\]/g, "\\$&")}*`, quiet && quiet.split("\n").map(l => `> ${l}`).join("\n")].filter(Boolean).join("\n").slice(0, 4000);
    await Promise.all(targets.map(id => sendMessage(id, { content: m.kind === "voice" ? "" : content, attachments, voice: m.kind === "voice" ? m.meta : undefined }, true)));
    toast(targets.length > 1 ? `${targets.length} sohbete iletildi.` : "Mesaj iletildi.", { kind: "ok", action: targets.length === 1 && targets[0] !== S.route.channelId ? { label: "Git", run: () => goChannel(targets[0]) } : null });
  } catch (e) { oops(e); }
}

// Ad ve renk değişiklikleri görünen mesajlara yerinde işlenir
on("user_update members member_update", d => document.querySelectorAll(d?.id ? `.msg[data-author="${d.id}"]` : d?.member ? `.msg[data-author="${d.member.user.id}"]` : ".msg").forEach(paintName));
