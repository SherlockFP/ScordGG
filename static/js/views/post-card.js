// Gönderi kartı: metin, medya, anket, alıntı, bağlantı, eylemler ve yorum dalları.
import * as api from "../api.js";
import { S, canSend, channelName, dmPeer, pref, putUser, relation, serverOf, user } from "../store.js";
import { ago, avatar, botTag, button, busy, confirmBox, copy, fill, fullTime, h, icon, iconButton, menu, modal, oops, select, serverIcon, spinner, toast } from "../ui.js";
import { format, urls, youtubeId } from "../format.js";
import { SPRING, animate, lite, roll } from "../motion.js";
import { batch } from "../keyed.js";
import { block, openProfile } from "./profile.js";
import { openDM } from "./friends.js";
import { VISIBILITY, composeModal, emojiButton, suggest } from "./feed-compose.js";
import { SOURCE_NAMES, mutePerson, muteWord, peopleModal, reportPost, setFollow } from "./feed-tools.js";

const EDIT_MS = 3600_000; // scord/akis.py ile aynı
const count = n => n < 1000 ? String(n) : `${(n / 1000).toLocaleString("tr-TR", { maximumFractionDigits: n < 10_000 ? 1 : 0 })} B`;
const spring = (el, from = .55) => { if (!lite()) animate(el, [{ transform: `scale(${from})` }, {}], { duration: 480, easing: SPRING }); };

// ── Medya ──
function lightbox(media, i) {
  const stage = h("div.lb-stage", { onclick: e => { if (e.target === stage) m.close(); } }), at = h("span");
  const show = by => {
    i = (i + by + media.length) % media.length; const f = media[i];
    fill(stage, f.type.startsWith("video/") ? h("video", { src: f.url, controls: true, autoplay: true, playsInline: true }) : h("img", { src: f.url, alt: f.name }));
    at.textContent = media.length > 1 ? `${i + 1} / ${media.length}` : "";
  };
  const m = modal({ title: "Görsel", bare: true, size: "media-view", body: [stage, h("div.lb-bar", null, at, h("a.icon-btn", { href: media[i].url, target: "_blank", rel: "noopener", "aria-label": "Yeni sekmede aç" }, icon("external-link")), iconButton("x", "Kapat", () => m.close())),
    media.length > 1 && [iconButton("chevron-left", "Önceki", () => show(-1), { class: "lb-prev" }), iconButton("chevron-right", "Sonraki", () => show(1), { class: "lb-next" })]] });
  m.el.addEventListener("keydown", e => { if (media.length > 1 && e.target.tagName !== "VIDEO") { if (e.key === "ArrowRight") show(1); if (e.key === "ArrowLeft") show(-1); } });
  show(0);
}
function mediaGrid(media, ondouble) {
  let timer;
  return h("div.post-media", { "data-n": media.length }, media.map((f, i) => f.type.startsWith("video/") ? h("div.cell", null, h("video", { src: f.url, controls: true, preload: "metadata", playsInline: true }))
    : h("button.cell", { type: "button", "aria-label": "Görseli büyüt", onclick: e => { clearTimeout(timer); if (e.detail > 1) return ondouble(e); timer = setTimeout(() => lightbox(media, i), e.detail ? 230 : 0); } }, h("img", { src: f.url, alt: f.name, loading: "lazy", draggable: false })))); // çift dokunma beğenidir, tek dokunma büyütür
}

// ── Metin ── format()'ın çıktısındaki düz yazıda #etiketler bağlantıya dönüşür
const TAG = /(?<![\p{L}\p{N}_/#&])#([\p{L}\p{N}_]{2,50})/gu;
export function rich(content, mentions = []) {
  mentions.forEach(putUser);
  const frag = format(content), walk = document.createTreeWalker(frag, NodeFilter.SHOW_TEXT), nodes = [];
  while (walk.nextNode()) if (walk.currentNode.data.includes("#") && !walk.currentNode.parentElement?.closest("a, code, button")) nodes.push(walk.currentNode);
  for (const n of nodes) {
    const out = []; let i = 0;
    for (const m of n.data.matchAll(TAG)) { if (!/\p{L}/u.test(m[1])) continue; out.push(n.data.slice(i, m.index), h("a.tag", { href: `#/akis/etiket/${encodeURIComponent(m[1])}` }, m[0])); i = m.index + m[0].length; }
    if (i) n.replaceWith(...out, n.data.slice(i));
  }
  return frag;
}
/** <@12> → @ada: düzenleme kutusunda okunur hâli. */
const plainMentions = (content, mentions = []) => content.replace(/<@(\d+)>/g, (raw, id) => { const u = mentions.find(m => m.id === +id); return u ? `@${u.username}` : raw; });

// ── Kart içi kartlar ──
/** SCORD dışından gelen içerik: kaynağı her zaman adıyla yazılır. */
export const linkCard = l => h("a.out-card", { href: l.url, target: "_blank", rel: "noopener noreferrer nofollow" }, h("small", null, icon("external-link", 13), `${l.source_name || SOURCE_NAMES[l.source]}, SCORD dışından`), h("b", null, l.title), l.author && h("small", null, l.author));
export function quoteCard(q) {
  const pic = q.media.find(f => f.type.startsWith("image/"));
  return h("a.quote-card", { href: `#/gonderi/${q.id}` }, h("span.grow", null, h("span.quote-who", null, avatar(q.author, 20), h("b.ellipsis", null, q.author.name), h("small", null, ago(q.created_at))),
    h("span.quote-text", null, rich(q.content, q.mentions)), !q.content && h("small", null, pic ? "Fotoğraf" : "Video"), q.poll && h("small", null, "Anket")), pic && h("img", { src: pic.url, alt: "", loading: "lazy" }));
}
const previews = new Map(); // gönderi kimliği → istek
function previewCard(p) {
  const url = pref("embeds") && !p.link && !p.quote_id && urls(p.content).find(u => u.startsWith("https://") && !u.startsWith(location.origin)); if (!url) return null;
  const box = h("div");
  if (!previews.has(p.id)) previews.set(p.id, api.get(`/posts/${p.id}/preview`).catch(() => null));
  previews.get(p.id).then(d => d && box.replaceWith(h("a.out-card", { href: d.url, target: "_blank", rel: "noopener noreferrer nofollow" }, h("small", null, icon(youtubeId(d.url) ? "play-square" : "link", 13), d.site), h("b", null, d.title), d.text && h("span", null, d.text))));
  return box;
}
function pollBox(p) {
  const el = h("div.post-poll");
  const draw = grow => {
    const q = p.poll, over = q.ends_at <= Date.now(), shown = q.options[0].votes !== null, best = Math.max(...q.options.map(o => o.votes || 0)), hours = Math.ceil((q.ends_at - Date.now()) / 3600_000);
    fill(el, q.options.map((o, i) => {
      if (!shown) return h("button.poll-pick", { type: "button", onclick: busy(async () => { p.poll = await api.post(`/posts/${p.id}/vote`, { option: i }); draw(true); }) }, o.text);
      const share = q.total ? o.votes / q.total : 0, bar = h("i", { style: { transform: `scaleX(${share})` } });
      if (grow) animate(bar, [{ transform: "scaleX(0)" }, {}], { duration: 420 });
      return h("div.poll-row", { class: [o.votes && o.votes === best && "top", q.mine === i && "mine"].filter(Boolean).join(" ") }, bar, h("span.grow", null, o.text, q.mine === i && h("span", { role: "img", "aria-label": "senin oyun" }, icon("check", 14))), h("b", null, `%${Math.round(share * 100)}`));
    }), h("small", null, `${q.total} oy, ${over ? "anket bitti" : hours > 48 ? `${Math.round(hours / 24)} gün kaldı` : hours > 1 ? `${hours} saat kaldı` : "bir saatten az kaldı"}${shown ? "" : ". Sonuçlar oy verince görünür."}`));
  };
  draw(); return el;
}

// ── Kart ──
export function postCard(p, { opened = false, ondelete = () => {}, onquote = () => {} } = {}) {
  putUser(p.author);
  const own = p.author.id === S.me.id, link = `${location.origin}/#/gonderi/${p.id}`;
  const text = h("div.post-text"), meta = h("small.post-meta"), extra = h("div.post-extra"), stats = h("div.post-stats"), comments = h("div.post-comments", { hidden: true });
  const act = (cls, ic, run, tip) => { const n = h("span.n"), mark = h("i.act-icon", null, icon(ic, 19)); const b = h(`button.post-act.${cls}`, { type: "button", "data-tip": tip, onclick: run }, mark, h("span.n-box", null, n)); return Object.assign(b, { n, mark }); };
  const talk = act("talk", "message-circle", () => comments.hidden || !thread ? openComments(true) : (comments.hidden = true)), again = act("again", "repeat", e => shareAgain(e.currentTarget)), heart = act("like", "heart", () => like(!p.liked)), keep = act("keep", "bookmark", () => save(!p.saved)), send = act("send", "share-2", () => shareModal(p, link), "Sohbette paylaş");
  heart.mark.className = "act-icon post-heart";
  let thread = null, el;
  const number = (b, n) => { b.n.hidden = !n; roll(b.n, n, n ? count(n) : ""); };
  const paint = () => {
    heart.setAttribute("aria-pressed", String(p.liked)); heart.setAttribute("aria-label", `${p.liked ? "Beğeniyi geri al" : "Beğen"}, ${p.likes} beğeni`); number(heart, p.likes);
    again.setAttribute("aria-pressed", String(p.reposted)); again.setAttribute("aria-label", `Yeniden paylaş ya da alıntıla, ${p.reposts + p.quotes} kez`); number(again, p.reposts + p.quotes);
    again.disabled = p.visibility !== "public"; again.dataset.tip = again.disabled ? "Yalnızca arkadaşlara açık, yeniden paylaşılamaz" : "Yeniden paylaş";
    talk.setAttribute("aria-label", `Yorumlar, ${p.comments}`); number(talk, p.comments);
    keep.setAttribute("aria-pressed", String(p.saved)); keep.setAttribute("aria-label", p.saved ? "Kaydedilenlerden çıkar" : "Kaydet"); send.setAttribute("aria-label", "Sohbette paylaş");
    if (opened) fill(stats, p.likes > 0 && h("button", { type: "button", onclick: () => peopleModal(p.id, "begeni") }, h("b", null, count(p.likes)), " beğeni"), p.reposts > 0 && h("button", { type: "button", onclick: () => peopleModal(p.id, "paylasim") }, h("b", null, count(p.reposts)), " yeniden paylaşım"), p.quotes > 0 && h("span", null, h("b", null, count(p.quotes)), " alıntı"));
  };
  const paintText = () => {
    fill(text, p.content && rich(p.content, p.mentions)); text.hidden = !p.content;
    const [ic, label] = VISIBILITY[p.visibility];
    fill(meta, h("span.ellipsis.post-at", null, `@${p.author.username}`), h("a", { href: `#/gonderi/${p.id}`, title: fullTime(p.created_at) }, ago(p.created_at)), h("span", { "data-tip": label, role: "img", "aria-label": label }, icon(ic, 13)), p.edited_at && h("span", { title: fullTime(p.edited_at) }, "düzenlendi"));
  };
  /** Düğme hemen değişir; sunucu kabul etmezse eski hâline döner. */
  async function flip(b, flag, n, on, call) {
    if (p[flag] === on) return;
    const was = n && p[n]; p[flag] = on; if (n) p[n] += on ? 1 : -1; paint(); if (on) spring(b.mark);
    try { const d = await call(); p[flag] = d[flag]; if (n) p[n] = d[n]; } catch (e) { p[flag] = !on; if (n) p[n] = was; oops(e); }
    paint();
  }
  const like = on => { if (on && !p.liked) { heart.classList.remove("pop"); void heart.offsetWidth; heart.classList.add("pop"); } return flip(heart, "liked", "likes", on, () => (on ? api.put : api.del)(`/posts/${p.id}/like`)); };
  const save = on => flip(keep, "saved", null, on, () => (on ? api.put : api.del)(`/posts/${p.id}/save`));
  const shareAgain = b => menu(b, [
    { label: p.reposted ? "Yeniden paylaşımı geri al" : "Yeniden paylaş", icon: "repeat", run: () => flip(again, "reposted", "reposts", !p.reposted, () => (p.reposted ? api.put : api.del)(`/posts/${p.id}/repost`)) },
    { label: "Alıntıla", icon: "quote", run: () => composeModal({ quote: p, onsent: q => { p.quotes++; paint(); onquote(q); } }) }]);
  const double = e => {
    const r = el.getBoundingClientRect(), zoom = el.currentCSSZoom || 1;
    el.append(h("span.big-heart", { "aria-hidden": "true", style: { left: `${(e.clientX - r.left) / zoom}px`, top: `${(e.clientY - r.top) / zoom}px` }, onanimationend: ev => ev.currentTarget.remove() }, icon("heart", 92)));
    getSelection()?.removeAllRanges(); like(true);
  };
  const openComments = focus => { comments.hidden = false; thread ||= commentThread(p, own, comments); if (focus) thread.focus(); };

  const edit = () => {
    const fixed = Date.now() - p.created_at > EDIT_MS ? "Metin yalnızca ilk bir saatte değiştirilebilir." : p.poll?.total ? "Oy verilmiş anketin metni değiştirilemez." : "", before = plainMentions(p.content, p.mentions);
    const input = h("textarea.input", { value: before, maxLength: 2000, rows: 5, disabled: !!fixed, "aria-label": "Gönderi metni" });
    const who = select(Object.entries(VISIBILITY).map(([v, [, l]]) => [v, l]), p.visibility); who.setAttribute("aria-label", "Kimler görebilir");
    modal({ title: "Gönderiyi düzenle", subtitle: fixed || `Metni ${Math.max(1, Math.round((EDIT_MS - Date.now() + p.created_at) / 60_000))} dakika daha değiştirebilirsin.`, body: [input, h("label.field", null, h("span.field-label", null, "Kimler görebilir?"), who)], actions: [{ label: "Vazgeç" }, { label: "Kaydet", kind: "primary", run: async () => { card.update(await api.patch(`/posts/${p.id}`, { ...(!fixed && input.value !== before ? { content: input.value } : {}), visibility: who.value })); } }] });
    (fixed ? who : input).focus();
  };
  const remove = async () => { if (await confirmBox({ title: "Gönderi silinsin mi?", body: "Beğenileri ve yorumlarıyla birlikte kalıcı olarak silinir.", label: "Sil", danger: true })) { await api.del(`/posts/${p.id}`); ondelete(p.id); } };
  const hide = async () => {
    await api.put(`/posts/${p.id}/hide`); card.hiding = true;
    const line = h("div.post-hidden", null, icon("eye-off", 17), h("span.grow", null, "Bu gönderiyi bir daha görmeyeceksin."), button("Geri al", busy(async () => { await api.del(`/posts/${p.id}/hide`); card.hiding = false; line.remove(); el.classList.remove("folded"); }), { kind: "small" }));
    el.classList.add("folded"); el.prepend(line); line.querySelector("button").focus();
  };
  const first = p.author.name.split(" ")[0];
  const more = e => menu(e.currentTarget, [
    { label: "Bağlantıyı kopyala", icon: "link", run: () => copy(link, "Gönderinin bağlantısı kopyalandı").catch(oops) },
    p.likes > 0 && { label: "Kimler beğendi?", icon: "heart", run: () => peopleModal(p.id, "begeni") }, p.reposts > 0 && { label: "Kimler yeniden paylaştı?", icon: "repeat", run: () => peopleModal(p.id, "paylasim") },
    ...own ? ["-", { label: "Düzenle", icon: "pencil", run: edit }, { label: "Sil", icon: "trash-2", danger: true, run: () => remove().catch(oops) }] : [
      { label: p.following ? `${first} takibini bırak` : `${first} kişisini takip et`, icon: p.following ? "user-minus" : "user-plus", run: () => setFollow(p.author.id, !p.following).then(d => toast(d.following ? `${p.author.name} takip ediliyor.` : "Takibi bıraktın.", { kind: "ok", ms: 2200 })).catch(oops) }, "-",
      { label: "Bu gönderiyi gizle", icon: "eye-off", run: () => hide().catch(oops) }, { label: `${first} kişisini akışta sessize al`, icon: "volume-x", run: () => mutePerson(p.author).catch(oops) }, { label: "Kelime sessize al", icon: "type", run: () => muteWord().catch(oops) }, "-",
      { label: "Raporla", icon: "flag", danger: true, run: () => reportPost(p, () => ondelete(p.id)) }, { label: "Yazanı engelle", icon: "ban", danger: true, run: () => block(p.author.id).then(() => relation(p.author.id) === "blocked" && ondelete(p.id)).catch(oops) }]]);
  const open = e => openProfile(p.author.id, e.currentTarget);
  el = h("article.post", { "data-post": p.id, class: opened ? "opened" : "", "aria-label": `${p.author.name}: gönderi`, ondblclick: e => { if (!e.target.closest("button, a, video, textarea, input, .post-comments")) double(e); } },
    p.by && h("button.post-by", { type: "button", onclick: e => openProfile(p.by.id, e.currentTarget) }, icon("repeat", 14), p.by.id === S.me.id ? "Yeniden paylaştın" : `${p.by.name} yeniden paylaştı`),
    h("button.post-face", { type: "button", tabIndex: -1, "aria-hidden": "true", onclick: open }, avatar(p.author, 42)),
    h("header", null, h("button.post-author", { type: "button", onclick: open }, h("b.ellipsis", null, p.author.name), botTag(p.author)), meta, iconButton("ellipsis", "Gönderi seçenekleri", more)),
    h("div.post-main", null, text, extra, stats, h("footer", null, talk, again, heart, keep, send)), comments);
  fill(extra, p.media.length > 0 && mediaGrid(p.media, double), p.poll && pollBox(p), p.link && linkCard(p.link), p.quote ? quoteCard(p.quote) : p.quote_id && h("p.quote-gone", null, icon("lock", 15), "Alıntılanan gönderi silinmiş ya da sana açık değil."), previewCard(p));
  paint(); paintText();
  if (opened) openComments();
  const card = {
    el, post: p, hiding: false, destroy: () => thread?.destroy(),
    update(d) {
      const grew = d.comments !== undefined && d.comments !== p.comments;
      for (const k of ["likes", "comments", "reposts", "content", "visibility", "edited_at", "mentions"]) if (d[k] !== undefined) p[k] = d[k]; // kişiye özel alanlar yayından alınmaz
      paint(); if ("content" in d) paintText();
      if (grew && thread && !comments.hidden) thread.reload();
    },
  };
  return card;
}

// ── Yorumlar: yanıtlar yorumun altına dizilir, üçüncü kattan sonra daha fazla içeri girmez ──
function commentThread(p, own, box) {
  const list = h("div.comment-list", null, spinner()), rows = new Map(); let ready = false, parent = null;
  const input = h("textarea", { rows: 1, maxLength: 1000, placeholder: "Yorum yaz", "aria-label": "Yorum yaz" }), hints = suggest(input), to = h("div.comment-to", { hidden: true });
  input.addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); } else if (e.key === "Escape" && parent) { e.stopPropagation(); answer(null); } });
  const answer = c => { parent = c; to.hidden = !c; fill(to, c && [icon("corner-down-right", 14), h("span.grow.ellipsis", null, `${c.author.name} kişisine yanıt`), iconButton("x", "Yanıtı bırak", () => answer(null), { class: "small" })]); input.placeholder = c ? "Yanıtını yaz" : "Yorum yaz"; if (c) input.focus(); };
  function row(c) {
    putUser(c.author);
    const up = rows.get(c.parent_id), depth = up ? Math.min(up.depth + 1, 3) : 0, kids = h("div.comment-kids"), open = e => openProfile(c.author.id, e.currentTarget), n = h("span"), heart = h("button.comment-act", { type: "button", onclick: async () => {
      c.liked = !c.liked; c.likes += c.liked ? 1 : -1; draw(); if (c.liked) spring(heart.firstChild);
      try { Object.assign(c, await (c.liked ? api.put : api.del)(`/comments/${c.id}/like`)); } catch (e) { c.liked = !c.liked; c.likes += c.liked ? 1 : -1; oops(e); } draw();
    } }, h("i.act-icon", null, icon("heart", 15)), n);
    const draw = () => { heart.setAttribute("aria-pressed", String(c.liked)); heart.setAttribute("aria-label", `Yorumu ${c.liked ? "beğenmekten vazgeç" : "beğen"}, ${c.likes} beğeni`); n.textContent = c.likes || ""; };
    draw();
    const line = h("div.comment", { "data-comment": c.id, class: ready ? "soc-in" : "" }, h("button", { type: "button", tabIndex: -1, "aria-hidden": "true", onclick: open }, avatar(c.author, 32)),
      h("div.grow", null, h("div.comment-body", null, h("button.comment-name", { type: "button", onclick: open }, c.author.name, " ", botTag(c.author)), up && up.depth === 3 && h("small", null, ` ${up.c.author.name} kişisine`), h("div", null, rich(c.content, c.mentions))),
        h("div.comment-foot", null, h("small", { title: fullTime(c.created_at) }, ago(c.created_at)), heart, h("button.comment-act", { type: "button", onclick: () => answer(c) }, "Yanıtla"))),
      (own || c.author.id === S.me.id) && iconButton("trash-2", "Yorumu sil", busy(async () => { await api.del(`/comments/${c.id}`); drop(c.id); }), { class: "small" }));
    rows.set(c.id, { c, line, kids, depth });
    const host = !up ? list : up.depth === 3 ? up.line.parentElement : up.kids;
    host.append(line, kids);
  }
  /** Yanıtı olan yorum silinince yeri belli kalır, yanıtlar durur. */
  const drop = id => { const r = rows.get(id); if (!r || r.gone) return; if (parent?.id === id) answer(null); if (r.kids.childElementCount) { r.gone = true; r.line.replaceWith(h("p.comment-gone", null, "Bu yorum silindi.")); } else { rows.delete(id); r.line.remove(); r.kids.remove(); } };
  const load = async () => {
    try {
      const all = await api.get(`/posts/${p.id}/comments`), keep = new Set(all.map(c => c.id));
      list.querySelector(":scope > .spinner")?.remove();
      for (const id of [...rows.keys()]) if (!keep.has(id)) drop(id);
      all.filter(c => !rows.has(c.id)).forEach(row); ready = true;
    } catch (e) { if (ready) return; fill(list, h("p.muted", null, e.message), button("Tekrar dene", () => { fill(list, spinner()); load(); }, { kind: "small" })); }
  };
  const form = h("form.comment-new", { onsubmit: async e => {
    e.preventDefault(); const value = input.value.trim(); if (!value || input.disabled) return;
    input.disabled = true;
    try { const c = await api.post(`/posts/${p.id}/comments`, { content: value, parent: parent?.id }); input.value = ""; if (!rows.has(c.id)) row(c); answer(null); } catch (err) { oops(err); }
    input.disabled = false; input.focus();
  } }, avatar(user(S.me.id), 32), h("div.comment-field", null, to, h("div.comment-line", null, input, emojiButton(input), h("button.icon-btn", { type: "submit", "aria-label": "Yorumu gönder" }, icon("send", 18)))), hints);
  fill(box, list, form); load();
  const reload = batch(load, 250);
  return { focus: () => input.focus(), reload, destroy: () => reload.cancel() };
}

/** Sohbete iletme: özel mesajlar, arkadaşlar ve yazabildiğin kanallar. p: gönderi ya da {title} taşıyan gündem öğesi. */
export function shareModal(p, link) {
  const dms = [...S.dms.values()].sort((a, b) => b.last_message_id - a.last_message_id), known = new Set(dms.filter(c => c.kind === "dm").map(c => dmPeer(c)?.id));
  const targets = [
    ...dms.map(c => ({ name: channelName(c), sub: c.kind === "dm" ? "Özel mesaj" : `${c.members.length} kişilik grup`, face: () => c.kind === "dm" ? avatar(user(dmPeer(c).id), 36) : h("span.share-icon", null, icon("users", 18)), to: async () => c.id })),
    ...[...S.relations].filter(([id, r]) => r.kind === "friend" && !known.has(id)).map(([id]) => ({ name: user(id).name, sub: "Arkadaş", face: () => avatar(user(id), 36), to: async () => (await openDM(id)).id })),
    ...[...S.servers.values()].flatMap(s => s.channels.filter(c => c.kind === "text" && canSend(c)).map(c => ({ name: `#${c.name}`, sub: s.name, face: () => serverIcon(serverOf(c), 36), to: async () => c.id }))),
  ];
  const list = h("div.ppl-list"), note = h("input.input", { placeholder: "Bir şey ekle (isteğe bağlı)", "aria-label": "Eklenecek mesaj", maxLength: 500 });
  const search = h("input.input", { type: "search", placeholder: "Kişi ya da kanal ara", "aria-label": "Kişi ya da kanal ara", oninput: () => draw() });
  const rows = targets.map(t => ({ t, el: h("div.ppl", null, t.face(), h("span.grow", null, h("b.ellipsis", null, t.name), h("small.ellipsis", null, t.sub)), button("Gönder", busy(async e => {
    const b = e.currentTarget;
    await api.post(`/channels/${await t.to()}/messages`, { content: [note.value.trim(), link].filter(Boolean).join("\n") });
    b.replaceWith(h("span.chip", null, icon("check", 14), "Gönderildi"));
  }), { kind: "small" })) }));
  const draw = () => { const q = search.value.trim().toLocaleLowerCase("tr"), shown = rows.filter(r => `${r.t.name} ${r.t.sub}`.toLocaleLowerCase("tr").includes(q)).slice(0, 60); fill(list, shown.length ? shown.map(r => r.el) : h("p.muted.ppl-none", null, targets.length ? "Eşleşen kimse yok." : "Paylaşabileceğin bir sohbet yok.")); };
  modal({ title: "Paylaş", subtitle: p.visibility === "friends" ? `Bu gönderiyi yalnızca ${p.author.id === S.me.id ? "senin" : `${p.author.name} kişisinin`} arkadaşları açabilir.` : null, size: "ppl-modal", body: [search, list, note], actions: [{ label: "Bağlantıyı kopyala", icon: "link", run: () => copy(link) }, { label: "Bitti", kind: "primary" }] });
  draw(); search.focus();
}
