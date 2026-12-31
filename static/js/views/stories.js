// 24 saatlik hikâyeler: tepsi, tam ekran izleyici ve oluşturucu.
import * as api from "../api.js";
import { S, on, user } from "../store.js";
import { ago, avatar, button, confirmBox, empty, fill, h, icon, iconButton, modal, oops, pickFile, segmented, toast, setIcon } from "../ui.js";
import { emojiNode } from "../format.js";
import { pickEmoji } from "../emoji.js";
import { batch } from "../keyed.js";
import { openDM } from "./friends.js";
import { openProfile } from "./profile.js";
import { checkFile, insertEmoji } from "./feed.js";

const BACKGROUNDS = [["mor", "Mor"], ["gece", "Gece"], ["mercan", "Mercan"], ["gunes", "Güneş"], ["orman", "Orman"], ["deniz", "Deniz"], ["seker", "Şeker"], ["kagit", "Kâğıt"]];
const REACTIONS = ["❤️", "😂", "😮", "😢", "🔥", "👏"];
const PHOTO_MS = 6000;

/** Hikâyenin yüzü; izleyici ve oluşturucu önizlemesi aynı çizimi kullanır. */
function face({ media, text = "", bg }, props = {}) {
  const len = [...text].length;
  return h("div.story-face", { "data-bg": media ? null : bg || "mor", class: media ? "media" : "", "data-len": len < 40 ? "s" : len < 120 ? "m" : "l" },
    media && (media.type.startsWith("video/") ? h("video", { src: media.url, playsInline: true, ...props }) : h("img", { src: media.url, alt: text || "Hikâye görseli", draggable: false })), text && h("p", null, text));
}
function grouped(list) {
  const map = new Map();
  for (const s of list) if (s.expires_at > Date.now()) (map.get(s.author.id) || map.set(s.author.id, []).get(s.author.id)).push(s);
  const order = g => g[0].author.id === S.me.id ? 0 : g.some(s => !s.seen) ? 1 : 2;
  return [...map.values()].sort((a, b) => order(a) - order(b) || b.at(-1).id - a.at(-1).id);
}
/** Tek hikâyeyi (bildirimden) açar. */
export async function openStory(id) {
  const groups = grouped(await api.get("/stories")), gi = groups.findIndex(g => g.some(s => s.id === id));
  if (gi < 0) throw new Error("Bu hikâyenin süresi dolmuş.");
  viewer(groups, gi, groups[gi].findIndex(s => s.id === id));
}

export function storyTray() {
  const el = h("div.stories", { role: "list", "aria-label": "Hikâyeler" });
  let list = null;
  const draw = () => {
    if (!list) return;
    const groups = grouped(list), own = groups[0]?.[0].author.id === S.me.id ? groups[0] : null;
    const start = g => Math.max(0, g[0].author.id === S.me.id ? 0 : g.findIndex(s => !s.seen));
    const left = el.scrollLeft;
    fill(el,
      h("div.story", { role: "listitem" }, h("button.story-open", { type: "button", "aria-label": own ? "Kendi hikâyeni aç" : "Hikâye ekle", onclick: () => own ? viewer(groups, 0, 0, draw) : storyComposer() }, h("span.story-ring", { class: own ? "seen" : "none" }, avatar(user(S.me.id), 60)), h("span.ellipsis", null, "Hikâyen")),
        h("button.story-add", { type: "button", "aria-label": "Hikâye ekle", onclick: () => storyComposer() }, icon("plus", 14))),
      groups.map((g, i) => g === own ? null : h("div.story", { role: "listitem" }, h("button.story-open", { type: "button", "aria-label": `${g[0].author.name}, ${g.some(s => !s.seen) ? "yeni hikâye" : "izlendi"}`, onclick: () => viewer(groups, i, start(g), draw) },
        h("span.story-ring", { class: g.every(s => s.seen) ? "seen" : "" }, avatar(user(g[0].author.id), 60)), h("span.ellipsis", null, user(g[0].author.id).name)))));
    el.scrollLeft = left;
  };
  const load = async () => {
    if (!list) fill(el, Array.from({ length: 5 }, () => h("div.story", null, h("i.skeleton.story-skel"))));
    try { list = await api.get("/stories"); draw(); } catch (e) { fill(el, h("p.muted", null, e.message), button("Tekrar dene", load, { kind: "small" })); }
  };
  const reload = batch(load, 300);
  const offs = [
    on("story", s => { if (!list) return; list = [...list.filter(x => x.id !== s.id), s]; draw(); }),
    on("story_delete", d => { if (!list) return; list = list.filter(s => s.id !== d.id); draw(); }), on("relation", reload)];
  load();
  return { el, destroy: () => { offs.forEach(f => f()); reload.cancel(); } };
}

// ── İzleyici ──
function viewer(source, gi, si, onchange = () => {}) {
  const groups = source.map(g => [...g]), holds = new Set();
  let anim, video, turn = 0;
  const bars = h("div.sv-bars"), stage = h("div.sv-stage"), who = h("button.sv-who", { type: "button", onclick: () => { const id = current().author.id; m.close(); openProfile(id); } }), foot = h("div.sv-foot"), fx = h("div.sv-fx", { "aria-hidden": "true" });
  const pauseButton = iconButton("pause", "Duraklat", () => holds.has("user") ? release("user") : hold("user"));
  const soundButton = iconButton("volume-2", "Sesi kapat", () => { video.muted = !video.muted; paintButtons(); });
  const menuButton = iconButton("trash-2", "Hikâyeyi sil", remove);
  const current = () => groups[gi][si];
  const paintButtons = () => {
    const paused = holds.has("user"), set = (b, ic, label) => { setIcon(b, ic); b.setAttribute("aria-label", label); b.dataset.tip = label; };
    set(pauseButton, paused ? "play" : "pause", paused ? "Devam et" : "Duraklat");
    soundButton.hidden = !video; if (video) set(soundButton, video.muted ? "volume-x" : "volume-2", video.muted ? "Sesi aç" : "Sesi kapat");
  };
  function hold(why) { holds.add(why); anim?.pause(); video?.pause(); paintButtons(); m.el.classList.toggle("held", holds.has("press")); }
  function release(why) { holds.delete(why); m.el.classList.toggle("held", holds.has("press")); if (!holds.size) { anim?.play(); video?.play().catch(() => {}); } paintButtons(); }
  function step(by) {
    if (by > 0 && si < groups[gi].length - 1) si++;
    else if (by < 0 && si > 0) si--;
    else if (groups[gi + by]) { gi += by; si = by < 0 ? groups[gi].length - 1 : Math.max(0, groups[gi].findIndex(s => !s.seen)); }
    else if (by > 0) return m.close(); // sondan sonra kapanır, baştan önce ilk hikâye yeniden başlar
    show();
  }
  function show() {
    const s = current(), t = ++turn, own = s.author.id === S.me.id;
    anim?.cancel(); anim = null; video?.pause(); video = null; fx.replaceChildren();
    ["press", "views"].forEach(w => holds.delete(w));
    fill(bars, groups[gi].map((_, i) => h("i", { class: i < si ? "done" : "" }, h("b"))));
    fill(who, avatar(user(s.author.id), 36), h("span", null, h("b.ellipsis", null, own ? "Hikâyen" : user(s.author.id).name), h("small", null, ago(s.created_at))));
    const f = face(s);
    fill(stage, f);
    const run = ms => {
      if (t !== turn) return;
      anim = bars.children[si].firstChild.animate([{ transform: "scaleX(0)" }, { transform: "none" }], { duration: ms, fill: "forwards" });
      anim.onfinish = () => t === turn && step(1);
      if (holds.size) anim.pause();
    };
    const broken = () => { if (t !== turn) return; fill(stage, h("div.sv-broken", null, icon("triangle-alert", 28), "Bu hikâye yüklenemedi.")); run(3000); };
    const img = f.querySelector("img"); video = f.querySelector("video");
    if (video) {
      const v = video;
      v.onloadedmetadata = () => { run((Number.isFinite(v.duration) ? Math.min(v.duration, 60) : 15) * 1000); if (!holds.size) v.play().catch(() => { v.muted = true; paintButtons(); v.play().catch(() => {}); }); };
      v.onwaiting = () => anim?.pause(); v.onplaying = () => holds.size || anim?.play(); v.onerror = broken;
    } else if (img) { img.onload = () => run(PHOTO_MS); img.onerror = broken; if (img.complete && img.naturalWidth) { img.onload = null; run(PHOTO_MS); } }
    else run(Math.max(PHOTO_MS, s.text.length * 60));
    menuButton.hidden = !own;
    fill(foot, own ? ownFoot(s, t) : reply(s));
    paintButtons();
    const next = groups[gi][si + 1] || groups[gi + 1]?.[0];
    if (next?.media?.type.startsWith("image/")) new Image().src = next.media.url;
    if (!s.seen) { s.seen = true; api.put(`/stories/${s.id}/view`).then(onchange).catch(e => { s.seen = false; console.warn(e); }); }
  }
  function burst(emoji) {
    for (let i = 0; i < 7; i++) fx.append(h("span", { style: { left: `${12 + Math.random() * 76}%`, animationDelay: `${i * 70}ms`, fontSize: `${26 + Math.random() * 22}px` }, onanimationend: e => e.currentTarget.remove() }, emoji));
  }
  function reply(s) {
    const input = h("input", { placeholder: `${user(s.author.id).name} kişisine yanıt ver`, "aria-label": "Hikâyeye yanıt", maxLength: 1000, onfocus: () => hold("reply"), onblur: () => release("reply") });
    return [h("div.sv-react", null, REACTIONS.map(e => h("button", { type: "button", "aria-label": `${e} tepkisi ver`, onclick: ev => { burst(e); ev.currentTarget.classList.remove("hit"); void ev.currentTarget.offsetWidth; ev.currentTarget.classList.add("hit"); api.put(`/stories/${s.id}/view`, { reaction: e }).catch(oops); } }, e))),
      h("form.sv-reply", { onsubmit: async e => {
        e.preventDefault(); const text = input.value.trim(); if (!text) return;
        input.value = ""; input.blur();
        try { const ch = await openDM(s.author.id); await api.post(`/channels/${ch.id}/messages`, { content: `> Hikâyene yanıt${s.text ? `: ${s.text.replace(/\s+/g, " ").slice(0, 80)}` : ""}\n${text}` }); toast("Yanıtın özel mesaj olarak gitti.", { kind: "ok", ms: 2500 }); } catch (err) { input.value = text; oops(err); }
      } }, input, h("button.icon-btn", { type: "submit", "aria-label": "Gönder" }, icon("send", 18)))];
  }
  function ownFoot(s, t) {
    const b = h("button.sv-views", { type: "button", onclick: views });
    const paint = () => fill(b, icon("eye", 18), s.views?.length ? `${s.views.length} kişi gördü` : "Henüz gören olmadı", s.views?.length ? h("span.faces", null, s.views.slice(-3).map(v => avatar(v.user, 24))) : null);
    paint();
    api.get("/stories").then(list => { const f = list.find(x => x.id === s.id); if (f && t === turn) { s.views = f.views; paint(); } }).catch(() => {}); // eldeki sayı yeter
    return b;
  }
  function views() {
    const s = current(); hold("views");
    modal({ title: "Görenler", size: "small", onclose: () => release("views"), body: s.views?.length ? h("div.fr-list", null, s.views.map(v => h("div.sv-viewer", null, avatar(v.user, 36), h("b.grow.ellipsis", null, v.user.name), v.reaction && h("span.inbox-reaction", null, emojiNode(v.reaction))))) : empty(null, "Henüz gören olmadı", "Arkadaşların hikâyeni açtığında burada listelenir.") });
  }
  async function remove() {
    const s = current(); hold("views");
    if (await confirmBox({ title: "Hikâye silinsin mi?", body: "Arkadaşların artık göremez.", label: "Sil", danger: true })) try { await api.del(`/stories/${s.id}`); } catch (e) { oops(e); }
    release("views");
  }
  let pressed = 0;
  stage.addEventListener("pointerdown", e => { if (e.button) return; pressed = e.timeStamp; stage.setPointerCapture(e.pointerId); hold("press"); });
  stage.addEventListener("pointerup", e => {
    if (!pressed) return;
    const quick = e.timeStamp - pressed < 250, r = stage.getBoundingClientRect(); pressed = 0;
    release("press");
    if (document.activeElement?.tagName === "INPUT") return document.activeElement.blur();
    if (quick) step(e.clientX - r.left < r.width / 3 ? -1 : 1);
  });
  stage.addEventListener("pointercancel", () => { pressed = 0; release("press"); });
  const m = modal({ title: "Hikâye", bare: true, size: "story-modal", onclose: () => { turn++; anim?.cancel(); video?.pause(); off(); document.removeEventListener("visibilitychange", visible); onchange(); },
    body: [h("div.sv-card", null, stage, h("div.sv-head", null, bars, h("div.row", null, who, h("span.grow"), pauseButton, soundButton, menuButton, iconButton("x", "Kapat", () => m.close()))), fx), foot,
      iconButton("chevron-left", "Önceki", () => step(-1), { class: "sv-nav prev" }), iconButton("chevron-right", "Sonraki", () => step(1), { class: "sv-nav next" })] });
  m.el.addEventListener("keydown", e => {
    if (e.target.tagName === "INPUT") return;
    if (e.key === "ArrowRight") step(1); else if (e.key === "ArrowLeft") step(-1); else if (e.key === " " && e.target.tagName !== "BUTTON") { e.preventDefault(); pauseButton.click(); }
  });
  const visible = () => document.hidden ? hold("hidden") : release("hidden");
  document.addEventListener("visibilitychange", visible);
  const off = on("story_delete", d => {
    const g = groups.findIndex(g => g.some(s => s.id === d.id)); if (g < 0) return;
    const i = groups[g].findIndex(s => s.id === d.id), here = g === gi && i === si;
    groups[g].splice(i, 1);
    if (g === gi && i < si) si--;
    if (!groups[g].length) { groups.splice(g, 1); if (g < gi) gi--; if (here) si = 0; }
    if (!groups[gi]) return m.close();
    if (here) { si = Math.min(si, groups[gi].length - 1); show(); }
  });
  m.body.tabIndex = -1; m.body.focus();
  show();
}

// ── Oluşturucu ──
export function storyComposer() {
  let media = null, bg = BACKGROUNDS[Math.floor(Math.random() * BACKGROUNDS.length)][0], url = null, mode = "yazi";
  const preview = h("div.sc-preview"), side = h("div.sc-side"), progress = h("div.up-bar", { hidden: true }, h("i"));
  const text = h("textarea.input", { maxLength: 300, rows: 3, placeholder: "Aklından ne geçiyor?", "aria-label": "Hikâye metni", oninput: () => paint() });
  const paint = () => {
    const f = preview.querySelector(".story-face");
    if (media && f?.classList.contains("media")) { f.querySelector("p")?.remove(); if (text.value.trim()) f.append(h("p", null, text.value)); } // videoyu baştan başlatma
    else fill(preview, mode === "foto" && !media ? h("button.sc-drop", { type: "button", onclick: choose }, icon("images", 30), h("b", null, "Fotoğraf ya da video seç"), h("small", null, "Buraya sürükleyip bırakabilirsin")) : face({ media: media && { url, type: media.type }, text: text.value.trim() || (media ? "" : "Aklından ne geçiyor?"), bg }, { muted: true, loop: true, autoplay: true }));
    m.el.querySelector("footer .btn.primary").disabled = mode === "foto" ? !media : !text.value.trim();
  };
  const take = file => { if (!file || !checkFile(file)) return; if (url) URL.revokeObjectURL(url); media = file; url = URL.createObjectURL(file); mode = "foto"; tabs.querySelector('[data-value="foto"]').setAttribute("aria-checked", "true"); tabs.querySelector('[data-value="yazi"]').setAttribute("aria-checked", "false"); fill(preview); drawSide(); paint(); };
  async function choose() { take(await pickFile("image/*,video/*")); }
  const drawSide = () => fill(side, tabs, text, h("div.row", null, button("Emoji", async e => { const v = await pickEmoji(e.currentTarget, { custom: false }); if (v) { insertEmoji(text, v); paint(); } }, { icon: "smile", kind: "small" }), media && button("Değiştir", choose, { icon: "image", kind: "small" })),
    mode === "yazi" && h("div.sc-bgs", { role: "radiogroup", "aria-label": "Arka plan" }, BACKGROUNDS.map(([id, label]) => h("button.story-face", { type: "button", role: "radio", "aria-checked": String(id === bg), "aria-label": label, "data-tip": label, "data-bg": id, onclick: e => { bg = id; side.querySelectorAll(".sc-bgs button").forEach(b => b.setAttribute("aria-checked", String(b === e.currentTarget))); paint(); } }))),
    progress, h("p.sc-hint", null, icon("clock", 15), "Arkadaşların 24 saat boyunca görebilir."));
  const tabs = segmented([["yazi", "Yazı", "pencil"], ["foto", "Fotoğraf ya da video", "camera"]], mode, v => { mode = v; if (v === "yazi") { if (url) URL.revokeObjectURL(url); media = url = null; } fill(preview); drawSide(); paint(); if (v === "foto" && !media) choose(); }, "Hikâye türü");
  const m = modal({ title: "Yeni hikâye", size: "large story-new", body: h("div.sc", { ondragover: e => e.preventDefault(), ondrop: e => { e.preventDefault(); take(e.dataTransfer.files[0]); } }, preview, side), onclose: () => url && URL.revokeObjectURL(url),
    actions: [{ label: "Vazgeç" }, { label: "Paylaş", kind: "primary", icon: "send", run: async () => {
      let sent = null;
      if (media) { progress.hidden = false; sent = (await api.upload(await api.photo(media), p => progress.firstChild.style.setProperty("scale", `${p} 1`)).finally(() => { progress.hidden = true; })).url; }
      await api.post("/stories", { media: sent, text: text.value, bg: sent ? "" : bg });
      toast("Hikâyen yayında.", { kind: "ok", ms: 2500 });
    } }] });
  drawSide(); paint(); text.focus();
}
