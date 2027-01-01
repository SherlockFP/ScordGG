// Akış: hikâye tepsisi, gönderi yazma, gönderi kartları, yorumlar, paylaşma.
import * as api from "../api.js";
import { S, canSend, channelName, dmPeer, on, relation, serverOf, user } from "../store.js";
import { add, ago, avatar, button, busy, confirmBox, copy, empty, fileSize, fill, fullTime, h, icon, iconButton, menu, modal, oops, pickFile, segmented, select, serverIcon, spinner, toast } from "../ui.js";
import { format } from "../format.js";
import { go, registerView } from "../router.js";
import { topbar } from "../shell.js";
import { scene } from "../art.js";
import { pickEmoji } from "../emoji.js";
import { batch } from "../keyed.js";
import { block, openProfile } from "./profile.js";
import { activePanel, openDM, suggestions } from "./friends.js";
import { storyTray } from "./stories.js";

const VISIBILITY = { friends: ["users", "Yalnızca arkadaşlar"], public: ["globe", "Herkes"] };
export function checkFile(f) {
  if (!/^(image|video)\//.test(f.type)) return toast("Yalnızca fotoğraf ve video ekleyebilirsin.", { kind: "error" }), false;
  if (f.size > S.config.max_upload) return toast(`Dosya çok büyük. En fazla ${fileSize(S.config.max_upload)} olabilir.`, { kind: "error" }), false;
  return true;
}
/** Emojiyi imlecin yerine yazar; sunucu emojisi mesaj biçimine çevrilir. */
export function insertEmoji(input, value) {
  input.setRangeText(value.replace(/^:(\w+):(\d+):$/, "<:$1:$2>"), input.selectionStart, input.selectionEnd, "end");
  input.focus(); input.dispatchEvent(new Event("input", { bubbles: true }));
}
const emojiButton = input => iconButton("smile", "Emoji ekle", async e => { const v = await pickEmoji(e.currentTarget, { custom: true }); if (v) insertEmoji(input, v); });

// ── Medya ──
function lightbox(media, i) {
  const stage = h("div.lb-stage", { onclick: e => { if (e.target === stage) m.close(); } }), count = h("span");
  const show = by => {
    i = (i + by + media.length) % media.length; const f = media[i];
    fill(stage, f.type.startsWith("video/") ? h("video", { src: f.url, controls: true, autoplay: true, playsInline: true }) : h("img", { src: f.url, alt: f.name }));
    count.textContent = media.length > 1 ? `${i + 1} / ${media.length}` : "";
  };
  const m = modal({ title: "Görsel", bare: true, size: "media-view", body: [stage, h("div.lb-bar", null, count, h("a.icon-btn", { href: media[i].url, target: "_blank", rel: "noopener", "aria-label": "Yeni sekmede aç" }, icon("external-link")), iconButton("x", "Kapat", () => m.close())),
    media.length > 1 && [iconButton("chevron-left", "Önceki", () => show(-1), { class: "lb-prev" }), iconButton("chevron-right", "Sonraki", () => show(1), { class: "lb-next" })]] });
  m.el.addEventListener("keydown", e => { if (media.length > 1 && e.target.tagName !== "VIDEO") { if (e.key === "ArrowRight") show(1); if (e.key === "ArrowLeft") show(-1); } });
  show(0);
}
function mediaGrid(media, ondouble) {
  let timer;
  return h("div.post-media", { "data-n": media.length }, media.map((f, i) => f.type.startsWith("video/") ? h("div.cell", null, h("video", { src: f.url, controls: true, preload: "metadata", playsInline: true }))
    : h("button.cell", { type: "button", "aria-label": "Görseli büyüt", onclick: e => { clearTimeout(timer); if (e.detail > 1) return ondouble(e); timer = setTimeout(() => lightbox(media, i), e.detail ? 230 : 0); } }, h("img", { src: f.url, alt: f.name, loading: "lazy", draggable: false })))); // çift dokunma beğenidir, tek dokunma büyütür
}

// ── Gönderi kartı ──
function postCard(p, { opened = false, ondelete = () => {} } = {}) {
  const own = p.author.id === S.me.id;
  const link = `${location.origin}/#/gonderi/${p.id}`;
  const text = h("div.post-text"), meta = h("small.post-meta"), likeN = h("span"), comN = h("span"), comments = h("div.post-comments", { hidden: true });
  const heart = h("button.post-act.like", { type: "button", onclick: () => like(!p.liked) }, h("i.post-heart", null, icon("heart", 20)), likeN);
  let list = null, el;
  const paint = () => {
    heart.setAttribute("aria-pressed", String(p.liked)); heart.setAttribute("aria-label", `${p.liked ? "Beğeniyi geri al" : "Beğen"}, ${p.likes} beğeni`);
    likeN.textContent = p.likes || "Beğen"; comN.textContent = p.comments || "Yorum yap";
  };
  const paintText = () => {
    fill(text, p.content && format(p.content)); text.hidden = !p.content;
    const [ic, label] = VISIBILITY[p.visibility];
    fill(meta, h("a", { href: `#/gonderi/${p.id}`, title: fullTime(p.created_at) }, ago(p.created_at)), h("span", { "data-tip": label, role: "img", "aria-label": label }, icon(ic, 13)), p.edited_at && h("span", { title: fullTime(p.edited_at) }, "düzenlendi"));
  };
  async function like(on) {
    if (p.liked === on) return;
    p.liked = on; p.likes += on ? 1 : -1; paint();
    if (on) { heart.classList.remove("pop"); void heart.offsetWidth; heart.classList.add("pop"); }
    try { const d = await (on ? api.put : api.del)(`/posts/${p.id}/like`, on ? {} : undefined); Object.assign(p, { likes: d.likes, liked: d.liked }); } catch (e) { p.liked = !on; p.likes += on ? -1 : 1; oops(e); }
    paint();
  }
  const double = e => {
    const r = el.getBoundingClientRect(), zoom = el.currentCSSZoom || 1;
    el.append(h("span.big-heart", { "aria-hidden": "true", style: { left: `${(e.clientX - r.left) / zoom}px`, top: `${(e.clientY - r.top) / zoom}px` }, onanimationend: ev => ev.currentTarget.remove() }, icon("heart", 92)));
    getSelection()?.removeAllRanges(); like(true);
  };

  // Yorumlar
  const comment = (c, fresh) => {
    const row = h("div.comment", { class: fresh ? "soc-in" : "", "data-comment": c.id }, h("button", { type: "button", "aria-label": `${c.author.name} profili`, onclick: e => openProfile(c.author.id, e.currentTarget) }, avatar(c.author, 32)),
      h("div.grow", null, h("div.comment-body", null, h("button.comment-name", { type: "button", onclick: e => openProfile(c.author.id, e.currentTarget) }, c.author.name), h("div", null, format(c.content))), h("small", { title: fullTime(c.created_at) }, ago(c.created_at))),
      (own || c.author.id === S.me.id) && iconButton("trash-2", "Yorumu sil", busy(async () => { await api.del(`/comments/${c.id}`); list.items.delete(c.id); row.remove(); }), { class: "small" }));
    return row;
  };
  const load = async () => {
    try {
      const all = await api.get(`/posts/${p.id}/comments`), fresh = all.filter(c => !list.items.has(c.id)), keep = new Set(all.map(c => c.id));
      for (const id of list.items) if (!keep.has(id)) { list.items.delete(id); list.box.querySelector(`[data-comment="${id}"]`)?.remove(); }
      fresh.forEach(c => { list.items.add(c.id); list.box.append(comment(c, list.ready)); });
      list.box.querySelector(".spinner")?.remove(); list.ready = true;
    } catch (e) { fill(list.box, h("p.muted", null, e.message), button("Tekrar dene", () => { fill(list.box, spinner()); load(); }, { kind: "small" })); }
  };
  const reload = batch(load, 250);
  const openComments = focus => {
    comments.hidden = false;
    if (!list) {
      const input = h("textarea", { rows: 1, maxLength: 1000, placeholder: "Yorum yaz", "aria-label": "Yorum yaz", onkeydown: e => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); } } });
      const form = h("form.comment-new", { onsubmit: async e => {
        e.preventDefault(); const value = input.value.trim(); if (!value || input.disabled) return;
        input.disabled = true;
        try { const c = await api.post(`/posts/${p.id}/comments`, { content: value }); input.value = ""; if (!list.items.has(c.id)) { list.items.add(c.id); list.box.append(comment(c, true)); } } catch (err) { oops(err); }
        input.disabled = false; input.focus();
      } }, avatar(user(S.me.id), 32), h("div.comment-field", null, input, emojiButton(input), h("button.icon-btn", { type: "submit", "aria-label": "Yorumu gönder" }, icon("send", 18))));
      list = { items: new Set(), box: h("div.comment-list", null, spinner()), input };
      fill(comments, list.box, form); load();
    }
    if (focus) list.input.focus();
  };
  const edit = () => {
    const input = h("textarea.input", { value: p.content, maxLength: 2000, rows: 5, "aria-label": "Gönderi metni" });
    const who = select(Object.entries(VISIBILITY).map(([v, [, l]]) => [v, l]), p.visibility); who.setAttribute("aria-label", "Kimler görebilir");
    modal({ title: "Gönderiyi düzenle", body: [input, h("label.field", null, h("span.field-label", null, "Kimler görebilir?"), who)], actions: [{ label: "Vazgeç" }, { label: "Kaydet", kind: "primary", run: async () => { api_.update(await api.patch(`/posts/${p.id}`, { content: input.value, visibility: who.value })); } }] });
    input.focus();
  };
  const remove = async () => { if (await confirmBox({ title: "Gönderi silinsin mi?", body: "Beğenileri ve yorumlarıyla birlikte kalıcı olarak silinir.", label: "Sil", danger: true })) { await api.del(`/posts/${p.id}`); ondelete(p.id); } };
  const more = e => menu(e.currentTarget, [
    { label: "Bağlantıyı kopyala", icon: "link", run: () => copy(link, "Gönderinin bağlantısı kopyalandı").catch(oops) },
    own && { label: "Düzenle", icon: "pencil", run: edit }, own && "-", own && { label: "Sil", icon: "trash-2", danger: true, run: () => remove().catch(oops) },
    !own && "-", !own && { label: "Yazanı engelle", icon: "ban", danger: true, run: () => block(p.author.id).then(() => relation(p.author.id) === "blocked" && ondelete(p.id)).catch(oops) }]);
  el = h("article.post", { "data-post": p.id, ondblclick: e => { if (!e.target.closest("button, a, video, textarea, .post-comments")) double(e); } },
    h("header", null, h("button.post-author", { type: "button", onclick: e => openProfile(p.author.id, e.currentTarget) }, avatar(p.author, 42), h("b.ellipsis", null, p.author.name)), meta, iconButton("ellipsis", "Gönderi seçenekleri", more)),
    text, p.media.length > 0 && mediaGrid(p.media, double),
    h("footer", null, heart, h("button.post-act", { type: "button", "aria-label": "Yorumlar", onclick: () => comments.hidden || !list ? openComments(true) : (comments.hidden = true) }, icon("message-circle", 20), comN),
      h("button.post-act", { type: "button", onclick: () => shareModal(p, link) }, icon("share-2", 20), h("span", null, "Paylaş"))), comments);
  paint(); paintText();
  if (opened) openComments();
  const api_ = {
    el, post: p, destroy: () => reload.cancel(),
    update(d) {
      const grew = d.comments !== undefined && d.comments !== p.comments;
      const { liked, ...rest } = d; Object.assign(p, rest); paint();
      if ("content" in d) paintText();
      if (grew && list && !comments.hidden) reload();
    },
  };
  return api_;
}

/** Gönderiyi sohbete iletme: özel mesajlar, arkadaşlar ve yazabildiğin kanallar. */
function shareModal(p, link) {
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

// ── Gönderi listesi: sonsuz kaydırma + canlı güncelleme (akış ve profil kullanır) ──
export function postFeed({ user: author, scope, empty: none = "", onempty, onnew } = {}) {
  const list = h("div.post-list"), tail = h("div.post-tail"), el = h("div.posts", null, list, tail), cards = new Map(), query = { user: author, scope };
  let more = true, loading = false, alive = true, last;
  const card = (p, fresh) => { const c = postCard(p, { ondelete: remove }); if (fresh) c.el.classList.add("soc-in"); cards.set(p.id, c); return c.el; };
  const check = () => { if (!cards.size && !more) fill(tail, onempty ? onempty() : h("p.muted.post-none", null, none)); };
  function remove(id) { const c = cards.get(id); if (!c) return; cards.delete(id); c.destroy(); c.el.classList.add("gone"); setTimeout(() => { c.el.remove(); check(); }, 200); }
  async function load() {
    if (loading || !more) return; loading = true;
    fill(tail, cards.size ? spinner() : [0, 1].map(() => h("div.post.skel", null, h("header", null, h("i.skeleton"), h("b.skeleton")), h("p.skeleton"), h("p.skeleton"))));
    try {
      const d = await api.get("/feed", { ...query, before: last });
      if (!alive) return;
      more = d.more; last = d.posts.at(-1)?.id; fill(tail);
      list.append(...d.posts.filter(p => !cards.has(p.id)).map(p => card(p)));
      check();
    } catch (e) { fill(tail, h("div.post-none", null, h("p.muted", null, e.message), button("Tekrar dene", () => { more = true; load(); }, { kind: "small" }))); more = false; }
    finally { loading = false; }
    if (more && alive) { watcher.unobserve(tail); watcher.observe(tail); } // kısa sayfada kuyruk hâlâ görünür olabilir
  }
  const watcher = new IntersectionObserver(e => { if (e[0].isIntersecting) load(); }, { rootMargin: "700px" });
  const prepend = posts => { if (!cards.size) fill(tail); list.prepend(...posts.filter(p => !cards.has(p.id)).map(p => card(p, true))); };
  const offs = [on("post_update", d => cards.get(d.id)?.update(d)), on("post_delete", d => remove(d.id)),
    on("relation", d => { if (d.kind === "blocked") for (const [id, c] of [...cards]) if (c.post.author.id === d.user.id) remove(id); }),
    on("post", p => { if (cards.has(p.id) || (author && p.author.id !== author) || (scope === "explore" && p.visibility !== "public")) return; if (p.author.id === S.me.id || author) prepend([p]); else onnew?.(p); })];
  watcher.observe(tail);
  return { el, prepend, destroy: () => { alive = false; watcher.disconnect(); offs.forEach(f => f()); cards.forEach(c => c.destroy()); } };
}

// ── Gönderi yazma ──
const draft = { text: "", files: [], visibility: "friends" }; // görünüm değişse de taslak kaybolmaz
function postComposer() {
  const input = h("textarea", { rows: 1, maxLength: 2000, value: draft.text, placeholder: "Arkadaşlarınla bir şey paylaş", "aria-label": "Yeni gönderi", oninput: () => { draft.text = input.value; paint(); }, onkeydown: e => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); submit.click(); } },
    onpaste: e => { if (e.clipboardData.files.length) { e.preventDefault(); take([...e.clipboardData.files]); } } });
  const thumbs = h("div.pc-media"), left = h("small");
  const send = busy(async () => {
    const media = [];
    for (const f of draft.files) media.push(f.url ||= (await api.upload(await api.photo(f.file), p => f.bar.style.setProperty("scale", `${p} 1`))).url);
    await api.post("/posts", { content: input.value, media, visibility: draft.visibility });
    draft.files.forEach(f => URL.revokeObjectURL(f.src)); draft.files = []; draft.text = input.value = ""; drawThumbs();
  });
  const submit = button("Paylaş", async e => { el.inert = true; await send(e); el.inert = false; paint(); }, { kind: "primary small" }); // yazmak düğmeyi yeniden açıp ikinci kez göndermesin
  const paint = () => { submit.disabled = !input.value.trim() && !draft.files.length; const n = 2000 - input.value.length; left.textContent = n < 200 ? n : ""; el.classList.toggle("filled", !submit.disabled); };
  const drawThumbs = () => fill(thumbs, draft.files.map(f => h("div.pc-thumb", null, f.file.type.startsWith("video/") ? h("video", { src: f.src, muted: true }) : h("img", { src: f.src, alt: f.file.name }), f.bar = h("i.pc-bar", { style: { scale: f.url ? "1 1" : "0 1" } }), iconButton("x", "Kaldır", () => { URL.revokeObjectURL(f.src); draft.files.splice(draft.files.indexOf(f), 1); drawThumbs(); paint(); }, { class: "small" }))));
  const take = files => {
    for (const file of files.filter(checkFile)) { if (draft.files.length === 4) { toast("Bir gönderiye en fazla 4 dosya ekleyebilirsin."); break; } draft.files.push({ file, src: URL.createObjectURL(file) }); }
    drawThumbs(); paint();
  };
  const who = select(Object.entries(VISIBILITY).map(([v, [, l]]) => [v, l]), draft.visibility, v => { draft.visibility = v; }); who.setAttribute("aria-label", "Kimler görebilir");
  const el = h("section.post-new", { "aria-label": "Gönderi yaz", ondragover: e => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); el.classList.add("drop"); } }, ondragleave: e => { if (!el.contains(e.relatedTarget)) el.classList.remove("drop"); }, ondrop: e => { e.preventDefault(); el.classList.remove("drop"); take([...e.dataTransfer.files]); } },
    h("div.pc-top", null, avatar(user(S.me.id), 42), input), thumbs,
    h("div.pc-foot", null, iconButton("images", "Fotoğraf ya da video", async () => take(await pickFile("image/*,video/*", true))), emojiButton(input), h("span.grow"), left, who, submit));
  drawThumbs(); paint();
  return el;
}

// ── Görünüm ──
let scope = "friends";
registerView("feed", (el, route) => {
  const page = h("div.page.feed-page"), offs = [];
  if (route.postId) {
    const holder = h("div.post-list", null, spinner());
    let card;
    add(el, topbar("newspaper", "Gönderi", button("Akışa dön", () => go("akis"), { kind: "small", icon: "arrow-left" })), fill(page, h("div.feed-col", null, holder)));
    const gone = () => fill(holder, empty(scene("hata", 160), "Gönderi bulunamadı", "Silinmiş ya da yalnızca arkadaşlarına açık olabilir.", button("Akışa dön", () => go("akis"), { kind: "primary" })));
    api.get(`/posts/${route.postId}`).then(p => { card = postCard(p, { opened: true, ondelete: gone }); fill(holder, card.el); }).catch(e => e.status === 404 ? gone() : fill(holder, h("p.muted", null, e.message)));
    offs.push(on("post_update", d => d.id === route.postId && card?.update(d)), on("post_delete", d => d.id === route.postId && gone()), () => card?.destroy());
    return () => offs.forEach(f => f());
  }
  const tray = storyTray(), aside = activePanel(), holder = h("div"), tips = h("section.fr-suggest"), pill = h("button.new-pill", { type: "button", hidden: true, onclick: () => { feed.prepend(waiting.reverse()); waiting = []; drawPill(); page.scrollTo({ top: 0, behavior: "smooth" }); } });
  let feed, waiting = [];
  const drawPill = () => { pill.hidden = !waiting.length; fill(pill, icon("arrow-up", 16), h("span.faces", null, [...new Map(waiting.map(p => [p.author.id, p.author])).values()].slice(-3).map(u => avatar(u, 22))), `${waiting.length} yeni gönderi`); };
  const open = () => {
    feed?.destroy(); waiting = []; drawPill();
    feed = postFeed({ scope, onnew: p => { if (!waiting.some(w => w.id === p.id)) waiting.push(p); drawPill(); },
      onempty: () => scope === "friends" ? empty(scene("akis-bos", 190), "Akışın seni bekliyor", "İlk gönderiyi sen paylaş ya da yeni arkadaşlar ekle.", button("Arkadaş ekle", () => go("arkadaslar"), { icon: "user-plus" }), button("Keşfete bak", () => tabs.querySelector('[data-value="explore"]').click(), { icon: "compass" })) : empty(scene("akis-bos", 190), "Henüz herkese açık gönderi yok", "Gönderini “Herkes” seçeneğiyle paylaşırsan ilk sen görünürsün.") });
    fill(holder, feed.el);
  };
  const tabs = segmented([["friends", "Arkadaşlar", "users"], ["explore", "Keşfet", "compass"]], scope, v => { scope = v; open(); }, "Akış");
  offs.push(on("post_delete", d => { waiting = waiting.filter(p => p.id !== d.id); drawPill(); }));
  aside.el.append(tips); suggestions(tips, 5).catch(e => console.warn(e));
  offs.push(on("relation", d => tips.querySelectorAll(`[data-row="${d.user.id}"]`).forEach(r => r.redraw())));
  add(el, topbar("newspaper", "Akış", tabs), h("div.feed-wrap", null, pill, fill(page, h("div.feed-grid", null, h("div.feed-col", null, tray.el, postComposer(), holder), aside.el))));
  open();
  return () => { feed.destroy(); tray.destroy(); aside.destroy(); offs.forEach(f => f()); };
});
