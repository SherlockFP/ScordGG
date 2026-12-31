// Ses sahnesi: kutucuklar, ekran odağı, denetim çubuğu, tepkiler.
import { PERM, S, can, channel, channelName, emit, on, pref, relation, setPref, user, display } from "../store.js";
import { send } from "../socket.js";
import { avatar, button, duration, empty, fill, h, icon, iconButton, menu, oops, popover, range } from "../ui.js";
import { emojiNode, plain } from "../format.js";
import { pickEmoji, quickEmojis } from "../emoji.js";
import { scene } from "../art.js";
import { userMenu } from "../views/profile.js";
import { SOUNDBOARD } from "../sfx.js";
import { cameraItems, measured, metaParts, screenPop, streamInfo } from "./share.js";
import { V, setPtt, stageShown, startCamera, volumeOf } from "./engine.js";
import { mic } from "./mic.js";
import { board as drawing, boardView, toggleBoard } from "./board.js";
import { watchPlayer, watchQueue, watching } from "./watch.js";
import { botOf } from "../music.js";
import { botTile, openMusic } from "../views/music.js";
import { beginScreen, joinVoice, leaveVoice, ringing, setUserVolume, toggleCamera, toggleDeaf, toggleMute, toggleScreen } from "../views/voice.js";

const GAP = 10;
const canScreen = () => !!navigator.mediaDevices?.getDisplayMedia;
export const MIC_TEXT = {
  denied: "Mikrofon izni kapalı, şu an yalnızca dinliyorsun. Adres çubuğundaki site izinlerinden mikrofonu açabilirsin.",
  missing: "Mikrofon bulunamadı, şu an yalnızca dinliyorsun. Bir mikrofon takınca kendiliğinden bağlanır.",
  busy: "Mikrofon başka bir uygulamada açık olabilir, şu an yalnızca dinliyorsun.",
  insecure: "Tarayıcı mikrofonu yalnızca güvenli (https) bağlantıda açar, şu an yalnızca dinliyorsun.",
};

// ── Açılır kutular ──
export function soundboard(anchor) {
  popover(anchor, h("div.soundboard", null, h("h3", null, "Ses efektleri"), h("p.muted", null, "Odadaki herkes duyar."),
    h("div.sound-grid", null, SOUNDBOARD.map(s => h("button.sfx", { type: "button", onclick: e => { e.currentTarget.animate?.([{ scale: .9 }, { scale: 1 }], { duration: pref("motion") === "az" ? 0 : 260, easing: "ease-out" }); send("sound", { sound: s.id }); } }, icon(s.icon, 20), h("span", null, s.label))))), { side: "top" });
}
function reactions(anchor) {
  const react = emoji => send("voice_emoji", { emoji });
  const p = popover(anchor, h("div.quick-react", null, quickEmojis().map(e => h("button", { type: "button", "aria-label": `${e} gönder`, onclick: () => react(e) }, emojiNode(e))),
    iconButton("plus", "Başka emoji", async () => { p.close(); const e = await pickEmoji(anchor, { side: "top" }); if (e) react(e); })), { side: "top" });
}
const devices = async kind => (await navigator.mediaDevices?.enumerateDevices?.() || []).filter(d => d.kind === kind && d.deviceId);
const deviceItems = (list, key, fallback) => [{ label: fallback, checked: !pref(key), run: () => setPref(key, "") },
  ...list.filter(d => d.deviceId !== "default" && d.deviceId !== "communications").map((d, i) => ({ label: d.label || `Cihaz ${i + 1}`, checked: pref(key) === d.deviceId, run: () => setPref(key, d.deviceId) }))];
const QUALITY = [["dusuk", "Veri tasarrufu"], ["yuksek", "Yüksek"], ["muzik", "Müzik (işlemesiz stereo)"]], LATENCY = [["dusuk", "En düşük gecikme"], ["dengeli", "Dengeli"], ["kararli", "Kararlı bağlantı"]];
async function micMenu(e) {
  const at = e.currentTarget, [ins, outs] = await Promise.all([devices("audioinput"), devices("audiooutput")]);
  menu(at, [{ title: "Mikrofon" }, ...deviceItems(ins, "micId", "Sistem varsayılanı"), ...(outs.length && "setSinkId" in HTMLMediaElement.prototype ? [{ title: "Hoparlör" }, ...deviceItems(outs, "speakerId", "Sistem varsayılanı")] : []),
    { title: "Kalite" }, ...QUALITY.map(([v, label]) => ({ label, checked: pref("quality") === v, run: () => setPref("quality", v) })),
    { title: "Gecikme" }, ...LATENCY.map(([v, label]) => ({ label, checked: pref("latency") === v, run: () => setPref("latency", v) }))], { side: "top" });
}
async function camMenu(e) {
  const at = e.currentTarget, cams = await devices("videoinput");
  menu(at, [{ title: "Kamera" }, ...deviceItems(cams, "cameraId", "Sistem varsayılanı"), ...cameraItems(),
    V.video && matchMedia("(pointer: coarse)").matches && { label: "Kamerayı çevir", icon: "refresh-cw", run: () => startCamera(V.local.cam?.getVideoTracks()[0].getSettings().facingMode === "environment" ? "user" : "environment").catch(oops) }], { side: "top" });
}
function volumePop(anchor, id, role) {
  popover(anchor, h("div.volume-pop", null, range(role === "saud" ? "Yayın sesi" : `${user(id).name}`, volumeOf(id, role), { max: 200, oninput: v => setUserVolume(role === "saud" ? `${id}:ekran` : id, v) })), { side: "top" });
}

// ── Denetim çubuğu ──
/** Durumu değişince simgesi yerinde değişen düğme. */
function control(cls, onclick, more) {
  const b = h("button.vc", { type: "button", class: cls, onclick });
  const el = more ? h("span.vc-split", null, b, h("button.vc-more", { type: "button", "aria-label": more[0], "data-tip": more[0], onclick: more[1] }, icon("chevron-up", 14))) : b;
  let shown;
  return { el, b, set(ic, label, state = "") {
    if (shown === ic + label + state) return;
    shown = ic + label + state;
    b.dataset.state = state; b.setAttribute("aria-label", label); b.dataset.tip = label; b.replaceChildren(icon(ic, 20));
    el.classList.toggle("active", state === "on");
  } };
}

/** Ses kanalının (ya da özel aramanın) sahnesi → {el, destroy} */
export function voiceStage(ch) {
  const tiles = new Map(), offs = [];
  let focus = null, auto = null, player = null, canvas = null, frame = 0, view = "", clock;
  const board = h("div.vs-tiles"), floats = h("div.vs-floats", { "aria-hidden": "true" }), notice = h("div.vs-notice", { role: "status" }), info = h("div.vs-info"), pops = h("div.vs-pops", { role: "status" });
  const c = {
    mic: control("vc-mic", () => toggleMute(), ["Mikrofon ve ses ayarları", micMenu]), deaf: control("vs-wide", () => toggleDeaf()),
    cam: control("", () => toggleCamera(), ["Kamera ayarları", camMenu]), screen: control("", () => toggleScreen(), ["Yayın ayarları", e => screenPop(e.currentTarget, beginScreen)]),
    talk: control("vc-talk", null), react: control("", e => reactions(e.currentTarget)), board: control("vs-wide", e => soundboard(e.currentTarget)),
    watch: control("vs-wide", e => watchQueue(e.currentTarget)), music: control("vs-wide", () => openMusic("ekle")), draw: control("vs-wide", () => toggleBoard()), size: control("vs-wide", () => resize()), full: control("vs-wide", () => fullscreen()),
    more: control("vs-narrow", e => { const at = e.currentTarget; menu(at, [
      { label: V.deaf ? "Sesi aç" : "Sağırlaştır", icon: V.deaf ? "headphones" : "headphone-off", run: toggleDeaf }, { label: "Ses efektleri", icon: "music", run: () => soundboard(at) },
      { label: "Birlikte izle", icon: "tv", run: () => watchQueue(at) }, { label: "Müzik çal", icon: "disc-3", run: () => openMusic("ekle") }, { label: drawing.open ? "Tahtayı kapat" : "Çizim tahtası", icon: "brush", run: toggleBoard }, { label: el.classList.contains("expanded") ? "Sohbeti göster" : "Sahneyi büyüt", icon: "message-square-text", run: resize },
      document.fullscreenEnabled && { label: "Tam ekran", icon: "maximize", run: fullscreen }], { side: "top" }); }),
    leave: control("vc-leave", () => leaveVoice()),
  };
  c.talk.b.append("Bas konuş");
  c.talk.b.setAttribute("aria-label", "Konuşmak için basılı tut");
  c.talk.b.onpointerdown = e => {
    c.talk.b.setPointerCapture(e.pointerId); setPtt(true);
    for (const up of ["pointerup", "pointercancel"]) addEventListener(up, () => setPtt(false), { once: true }); // pencerede: basılıyken sahne kapanırsa mikrofon açık kalmasın
  };
  c.talk.b.oncontextmenu = e => e.preventDefault();
  const bar = h("div.vs-bar", { role: "toolbar", "aria-label": "Ses denetimleri" }, c.mic.el, c.talk.el, c.deaf.el, c.cam.el, c.screen.el, h("i.vs-sep"), c.react.el, c.board.el, c.music.el, c.watch.el, c.draw.el, c.more.el, h("i.vs-sep"), c.size.el, c.full.el, c.leave.el);
  const live = [board, floats, info, pops, notice, bar], el = h("section.voice-stage", { "aria-label": "Ses sahnesi" });

  const resize = () => { el.classList.toggle("expanded"); drawBar(); emit("voice:stage"); };
  const fullscreen = () => document.fullscreenElement ? document.exitFullscreen() : el.requestFullscreen?.().catch(() => {});
  const inside = () => V.channelId === ch.id;

  function drawBar() {
    const forced = states().find(s => s.user.id === S.me.id)?.force_muted, noMic = MIC_TEXT[mic.state];
    c.mic.set(V.muted || forced || noMic ? "mic-off" : "mic", forced ? "Bir yönetici mikrofonunu kapattı" : V.muted ? "Mikrofonu aç" : "Mikrofonu kapat", V.muted || forced || noMic ? "off" : "");
    c.deaf.set(V.deaf ? "headphone-off" : "headphones", V.deaf ? "Sesi aç" : "Sağırlaştır", V.deaf ? "off" : "");
    const allowed = can(ch.server_id, PERM.STREAM);
    c.cam.el.hidden = !allowed || !navigator.mediaDevices; c.screen.el.hidden = !allowed || !canScreen(); c.talk.el.hidden = pref("voiceMode") !== "ptt";
    c.cam.set(V.video ? "video" : "video-off", V.video ? "Kamerayı kapat" : "Kamerayı aç", V.video ? "on" : "");
    c.screen.set(V.screen ? "monitor-off" : "monitor-up", V.screen ? "Yayını durdur" : "Ekranını paylaş", V.screen ? "on" : "");
    c.react.set("smile-plus", "Tepki gönder"); c.board.set("music", "Ses efektleri"); c.music.set("disc-3", "Müzik botu", botOf(ch.id) ? "on" : ""); c.watch.set("tv", "Birlikte izle", watching(ch.id) ? "on" : ""); c.draw.set("brush", drawing.open ? "Tahtayı kapat" : "Çizim tahtası", drawing.open || drawing.others ? "on" : ""); c.more.set("ellipsis", "Diğer");
    c.size.set(el.classList.contains("expanded") ? "message-square-text" : "panel-top", el.classList.contains("expanded") ? "Sohbeti göster" : "Sahneyi büyüt");
    c.full.set(document.fullscreenElement ? "minimize" : "maximize", document.fullscreenElement ? "Tam ekrandan çık" : "Tam ekran"); c.leave.set("phone-off", "Ayrıl"); drawInfo();
    const text = V.blocked ? "Tarayıcı sesi beklemeye aldı." : noMic;
    if (notice.dataset.text !== (text || "")) {
      notice.dataset.text = text || "";
      fill(notice, text && [icon(V.blocked ? "volume-x" : "mic-off", 16), h("span", null, text), V.blocked ? button("Sesi başlat", () => {}, { kind: "small" }) : button("Tekrar dene", () => import("./mic.js").then(m => m.open()), { kind: "small" })]);
    }
  }
  const drawInfo = () => { const ms = V.stats.rtt; fill(info, h("span", null, duration((Date.now() - V.since) / 1000)), ms !== null && ms !== undefined ? h("span", null, `${ms} ms`) : V.status === "connected" && states().length < 2 && !ringing() && h("span", null, "Tek başınasın"), V.status !== "connected" && h("span.warn", null, V.status === "connecting" ? "Bağlanıyor…" : "Yeniden bağlanıyor…")); };

  // ── Kutucuklar ── konumları hesapla yazılır, öğeler hiç yer değiştirmez: video ve oynatıcı kesilmez
  const states = () => S.voice.get(ch.id) || [];
  function wanted() {
    const list = [];
    if (watching(ch.id)) list.push({ key: "watch", kind: "watch" });
    if (botOf(ch.id)) list.push({ key: "music", kind: "music" });
    if (drawing.open) list.push({ key: "board", kind: "board" });
    for (const s of states()) {
      const id = s.user.id, m = id === S.me.id ? V.local : V.media.get(id) || {};
      if (s.screen && m.screen || id === S.me.id && m.screen) list.push({ key: `${id}:screen`, kind: "screen", id, s, stream: m.screen });
      list.push({ key: `${id}`, kind: "user", id, s, stream: id === S.me.id || s.video ? m.cam : null });
    }
    if (ringing() === ch.id) for (const m of ch.members || []) if (!states().some(s => s.user.id === m.id)) list.push({ key: `${m.id}:ring`, kind: "ring", id: m.id });
    return list;
  }
  function makeTile(t) {
    if (t.kind === "watch") { player = watchPlayer(); return h("div.tile.t-watch", null, player.el); }
    if (t.kind === "music") return botTile();
    if (t.kind === "board") { canvas = boardView(ch); const node = h("div.tile.t-board", { onclick: () => { if (!node.classList.contains("focused")) { focus = "board"; layout(); } } }, canvas.el); return node; }
    const label = h("span.tile-name"), tools = h("div.tile-tools"), video = t.kind !== "ring" && h("video", { muted: true, autoplay: true, playsInline: true, hidden: true });
    const me = t.id === S.me.id, screen = t.kind === "screen";
    if (screen && !me) tools.append(iconButton("volume-2", "Yayın sesi", e => volumePop(e.currentTarget, t.id, "saud"), { class: "small" }));
    if (t.kind === "user" && !me) tools.append(iconButton("volume-2", "Ses düzeyi", e => volumePop(e.currentTarget, t.id, "mic"), { class: "small" }));
    if (video && document.pictureInPictureEnabled) tools.append(iconButton("picture-in-picture-2", "Küçük pencere", () => (document.pictureInPictureElement === video ? document.exitPictureInPicture() : video.requestPictureInPicture()).catch(oops), { class: "small on-video" }));
    const meta = video && h("button.tile-meta", { type: "button", hidden: true, "aria-label": "Gerçek görüntü değerleri", "data-tip": "Gerçek değerler", onclick: e => streamInfo(e.currentTarget, t.id, screen ? "screen" : "cam") });
    if (video) tools.append(iconButton("maximize", "Tam ekran", () => { focus = t.key; layout(); if (!document.fullscreenElement) fullscreen(); }, { class: "small on-video" }));
    const node = h("div.tile", { class: `t-${t.kind}`, tabIndex: 0, role: "group", style: { "--tile": user(t.id).accent || "#8a8f98" }, "data-key": t.key,
      onclick: e => { if (t.kind !== "ring" && !e.target.closest("button")) { focus = focus === t.key || focus === null && auto === t.key ? "" : t.key; layout(); } },
      onkeydown: e => { if (e.target === node && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); node.click(); } },
      oncontextmenu: e => { if (!me) userMenu(e, t.id, ch.server_id); } }, avatar(user(t.id), 88), video || null, label, meta || null, tools);
    return node;
  }
  function paintTile(t, node) {
    if (t.kind === "music") return node.paint();
    if (t.kind === "watch" || t.kind === "board") return;
    const u = display(user(t.id), ch.server_id), me = t.id === S.me.id, name = node.querySelector(".tile-name"), video = node.querySelector("video"), s = t.s;
    const marks = t.kind === "user" ? [s.force_muted ? "shield" : s.muted ? "mic-off" : null, s.deaf && "headphone-off"].filter(Boolean) : t.kind === "screen" ? ["monitor-up"] : [];
    const text = t.kind === "screen" ? (me ? "Senin yayının" : `${u.name} yayında`) : t.kind === "ring" ? `${u.name} aranıyor…` : u.name, sig = text + marks;
    if (node.dataset.sig !== sig) { node.dataset.sig = sig; node.setAttribute("aria-label", text); fill(name, marks.map(m => icon(m, 14)), h("span.ellipsis", null, text)); }
    if (video && video.srcObject !== (t.stream || null)) { video.srcObject = t.stream || null; video.hidden = !t.stream; if (t.stream) video.play().catch(() => {}); }
    node.classList.toggle("has-video", !!t.stream); node.classList.toggle("mirror", me && t.kind === "user" && t.stream?.getVideoTracks()[0]?.getSettings().facingMode !== "environment");
    node.classList.toggle("speaking", t.kind === "user" && V.speaking.has(t.id));
    paintMeta(t, node);
  }
  /** Seçilen değil, o an gerçekten gelen ya da giden boyut, kare hızı, bit hızı ve kodek. */
  function paintMeta(t, node) {
    const el = node.querySelector(".tile-meta"); if (!el) return;
    const parts = t.stream ? metaParts(measured(t.id, t.kind === "screen" ? "screen" : "cam")) : [], sig = parts.join();
    if (el.dataset.sig === sig) return;
    el.dataset.sig = sig; el.hidden = !sig; fill(el, parts.map(p => h("span", null, p)));
  }
  function draw() {
    const mode = inside() ? "live" : states().length ? "peek" : ch.server_id ? "empty" : "none";
    if (mode !== view) {
      view = mode; el.dataset.view = mode; el.hidden = mode === "none";
      if (mode === "live") { fill(el, live); clock ||= setInterval(drawInfo, 1000); drawInfo(); }
      else { clear(); clearInterval(clock); clock = null; el.classList.remove("expanded"); if (document.fullscreenElement === el) document.exitFullscreen(); }
    }
    if (mode === "live") { drawBar(); drawTiles(); }
    else if (mode !== "none") {
      const people = states().map(s => user(s.user.id)), allowed = can(ch.server_id, PERM.CONNECT);
      const join = button(ch.server_id ? "Sese katıl" : "Aramaya katıl", () => joinVoice(ch.id), { kind: "primary", icon: ch.server_id ? "volume-2" : "phone", disabled: !allowed });
      const names = people.slice(0, 3).map(p => p.name).join(", ") + (people.length > 3 ? ` ve ${people.length - 3} kişi daha` : "");
      fill(el, mode === "empty" ? empty(scene("ses-bos", 170), "Burası şimdilik sessiz", allowed ? "İlk sen katıl, çevrimiçi olanlar seni burada görsün." : "Bu kanala bağlanma yetkin yok.", join)
        : h("div.vs-peek", null, h("div.vs-faces", null, people.slice(0, 6).map(p => avatar(p, 56))), h("h3", null, names), h("p.muted", null, ch.server_id ? `${channelName(ch)} kanalında konuşuyor` : "Aramada"), join));
    }
  }
  function drawTiles() {
    const list = wanted(), keys = new Set(list.map(t => t.key));
    for (const [key, node] of tiles) if (!keys.has(key)) { if (key === "watch") { player.destroy(); player = null; } if (key === "board") { canvas.destroy(); canvas = null; } if (node.querySelector("video")) node.querySelector("video").srcObject = null; node.remove(); tiles.delete(key); if (focus === key) focus = null; }
    for (const t of list) {
      let node = tiles.get(t.key);
      if (!node) { node = makeTile(t); node.classList.add("enter"); tiles.set(t.key, node); board.append(node); if (t.kind === "screen" && focus === "") focus = null; }
      paintTile(t, node);
    }
    order = list; layout();
  }
  let order = [];
  function layout() { cancelAnimationFrame(frame); frame = requestAnimationFrame(place); }
  function place() {
    const W = board.clientWidth, H = board.clientHeight, n = order.length;
    if (!W || !n) return;
    auto = order.find(t => t.kind === "watch")?.key || order.findLast(t => t.kind === "screen" && t.id !== S.me.id)?.key || order.find(t => t.kind === "board")?.key || null;
    const main = focus === "" ? null : tiles.has(focus) ? focus : auto, put = (key, x, y, w, hh) => {
      const st = tiles.get(key).style; st.left = `${Math.round(x)}px`; st.top = `${Math.round(y)}px`; st.width = `${Math.round(w)}px`; st.height = `${Math.round(hh)}px`;
      tiles.get(key).classList.toggle("focused", key === main);
    };
    const rest = order.filter(t => t.key !== main).map(t => t.key);
    if (main) {
      if (!rest.length) return put(main, 0, 0, W, H);
      const side = W / H > 1.5, across = side ? H : W, thick = side ? Math.min(180, W * .24) : Math.min(100, H * .3);
      const len = Math.min(side ? thick * .66 : thick * 1.5, (across - GAP * (rest.length - 1)) / rest.length), start = (across - len * rest.length - GAP * (rest.length - 1)) / 2;
      put(main, 0, 0, side ? W - thick - GAP : W, side ? H : H - thick - GAP);
      rest.forEach((k, i) => side ? put(k, W - thick, start + i * (len + GAP), thick, len) : put(k, start + i * (len + GAP), H - thick, len, thick));
      return;
    }
    let best = { area: 0 };
    for (let cols = 1; cols <= n; cols++) {
      const rows = Math.ceil(n / cols);
      let w = (W - GAP * (cols - 1)) / cols, hh = (H - GAP * (rows - 1)) / rows;
      w = Math.min(w, hh * 1.78); hh = Math.min(hh, w / 1.05);
      if (w * hh > best.area) best = { area: w * hh, cols, rows, w, hh };
    }
    const { cols, rows, w, hh } = best, top = (H - rows * hh - GAP * (rows - 1)) / 2;
    order.forEach((t, i) => {
      const r = Math.floor(i / cols), inRow = r === rows - 1 ? n - r * cols : cols, left = (W - inRow * w - GAP * (inRow - 1)) / 2;
      put(t.key, left + (i % cols) * (w + GAP), top + r * (hh + GAP), w, hh);
    });
  }
  function clear() { player?.destroy(); canvas?.destroy(); player = canvas = null; tiles.forEach(n => { const v = n.querySelector("video"); if (v) v.srcObject = null; }); tiles.clear(); board.replaceChildren(); floats.replaceChildren(); pops.replaceChildren(); order = []; focus = null; }

  /** Tepki ya da ses efekti, gönderenin kutucuğundan yükselir. */
  function float(userId, content) {
    const box = tiles.get(String(userId)); if (!box || floats.childElementCount > 30) return;
    const item = h("span.vs-float", { style: { left: `${box.offsetLeft + box.offsetWidth * (.3 + Math.random() * .4)}px`, top: `${box.offsetTop + box.offsetHeight * .7}px`, "--sway": `${Math.random() * 50 - 25}px` } }, content);
    floats.append(item); setTimeout(() => item.remove(), 2200);
  }

  /** Büyütülmüş sahne sohbeti örterken gelen mesaj kısa süre üstte görünür; tıklayınca sohbet açılır. */
  function pop({ message: m, server_id }) {
    if (m.channel_id !== ch.id || !server_id || view !== "live" || m.author.id === S.me.id || m.kind === "system" || relation(m.author.id) === "blocked") return;
    if (!el.classList.contains("expanded") && document.fullscreenElement !== el) return;
    const text = [...(plain(m.content) || "Bir ek gönderdi")], b = h("button.vs-pop", { type: "button", onclick: async () => {
      if (document.fullscreenElement) await document.exitFullscreen();
      if (el.classList.contains("expanded")) resize();
      pops.replaceChildren(); emit("chat:focus", {});
    } }, avatar(user(m.author.id), 24), h("b.ellipsis", null, display(user(m.author.id), ch.server_id).name), h("span", null, text.length > 40 ? `${text.slice(0, 40).join("")}…` : text.join("")));
    pops.append(b); while (pops.childElementCount > 3) pops.firstChild.remove();
    setTimeout(() => { b.classList.add("out"); setTimeout(() => b.remove(), 300); }, 4000);
  }

  const listen = (e, fn) => offs.push(on(e, fn));
  listen("message", pop);
  const mine = d => d.channel_id === ch.id;
  listen("voice", d => mine(d) && draw());
  listen("voice:me voice:media voice:watch voice:music voice:ringing ready server_refresh", draw);
  // Tahta büyük alan ister: açılınca öne gelir ve sahne büyür, kapanınca sahne eski boyuna döner
  let grew = false;
  listen("voice:board-open", () => {
    if (view !== "live") return;
    if (drawing.open && !tiles.has("board")) { focus = "board"; if (!el.classList.contains("expanded")) { grew = true; el.classList.add("expanded"); } }
    else if (!drawing.open && grew) { grew = false; el.classList.remove("expanded"); emit("voice:stage"); }
    draw();
  });
  listen("prefs", k => view === "live" && ["voiceMode", "quality"].includes(k) && drawBar());
  listen("user_update member_update", d => { const id = d.id || d.member?.user.id; if (states().some(s => s.user.id === id)) draw(); });
  listen("channel_update", d => { if (d.id === ch.id) { ch = channel(ch.id) || ch; draw(); } });
  listen("voice:level", ({ userId, speaking }) => tiles.get(String(userId))?.classList.toggle("speaking", speaking));
  listen("voice:stats", () => order.forEach(t => tiles.has(t.key) && paintMeta(t, tiles.get(t.key))));
  listen("voice:mic-level", v => { if (view === "live") c.mic.b.style.setProperty("--level", V.muted ? 0 : Math.min(1, Math.sqrt(v) * 1.7).toFixed(2)); });
  listen("voice:ptt", down => c.talk.b.classList.toggle("down", down));
  listen("voice_emoji", d => mine(d) && float(d.user_id, emojiNode(d.emoji)));
  listen("sound", d => { const s = mine(d) && SOUNDBOARD.find(s => s.id === d.sound); if (s) float(d.user_id, h("span.chip", null, icon(s.icon, 15), s.label)); });
  const ro = new ResizeObserver(() => { board.classList.add("still"); place(); requestAnimationFrame(() => board.classList.remove("still")); });
  ro.observe(board);
  document.addEventListener("fullscreenchange", drawBar);
  draw(); stageShown(1);
  return { el, shrink() { if (el.classList.contains("expanded")) resize(); }, destroy() { stageShown(-1); offs.forEach(f => f()); ro.disconnect(); clear(); clearInterval(clock); cancelAnimationFrame(frame); document.removeEventListener("fullscreenchange", drawBar); } };
}
