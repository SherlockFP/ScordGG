// Birlikte izleme: YouTube oynatıcısını odanın ortak konumuna kilitler. API yalnızca ilk video açılınca yüklenir.
import { S, emit, on } from "../store.js";
import { send } from "../socket.js";
import { button, duration, fill, h, icon, iconButton, popover, toast } from "../ui.js";
import { V } from "./engine.js";

let room = null, offset = 0; // room: {channel_id, state}; offset: sunucu saati - bizim saatimiz
const titles = new Map();
export const watching = channelId => room?.channel_id === channelId ? room.state : null;
on("watch", d => { room = d; offset = d.now + (S.ping || 0) / 2 - Date.now(); emit("voice:watch"); });
on("voice:me", () => { if (room && room.channel_id !== V.channelId) { room = null; emit("voice:watch"); } });

const position = s => s.playing ? s.pos + (Date.now() + offset - s.at) / 1000 : s.pos;
const act = (action, more) => send("watch", { action, ...more });

let api;
const loadApi = () => api ||= new Promise((resolve, reject) => {
  window.onYouTubeIframeAPIReady = () => resolve(window.YT);
  document.head.append(h("script", { src: "https://www.youtube.com/iframe_api", onerror: e => { e.target.remove(); api = null; reject(new Error("YouTube'a ulaşılamadı.")); } }));
});

/** Kutuyu düğmenin üstüne alttan tutturur: içeriği açıkken büyüse de ekrandan taşmaz. */
export function above(el, anchor) {
  const top = anchor.getBoundingClientRect().top;
  Object.assign(el.style, { top: "auto", bottom: `${innerHeight - top + 8}px`, maxHeight: `${top - 16}px` });
}

const YT_LINK = /(?:youtu\.be\/|[?&]v=|\/(?:shorts|embed|live)\/)[\w-]{11}/;
function addForm(done) {
  const input = h("input.input", { placeholder: "YouTube bağlantısı yapıştır", "aria-label": "YouTube bağlantısı", inputMode: "url", maxLength: 300 });
  return h("form.watch-add", { onsubmit: e => {
    e.preventDefault();
    const url = input.value.trim();
    if (!YT_LINK.test(url)) { input.focus(); return toast("Geçerli bir YouTube bağlantısı yapıştır.", { kind: "error" }); }
    act("add", { url }); input.value = ""; done?.();
  } }, input, h("button.btn.primary", { type: "submit" }, "Ekle"));
}
/** Sıra ve ekleme kutusu. */
export function watchQueue(anchor) {
  const list = h("div.watch-list");
  const draw = () => {
    const s = watching(V.channelId);
    fill(list, s ? s.queue.map((v, i) => h("div.watch-item", { class: i === s.index ? "current" : "" },
      h("button.watch-go", { type: "button", "aria-label": i === s.index ? "Şu an oynuyor" : "Bu videoya geç", disabled: i === s.index, onclick: () => act("skip", { index: i }) },
        h("img", { src: `https://i.ytimg.com/vi/${v.id}/mqdefault.jpg`, alt: "", loading: "lazy" }), i === s.index && icon("audio-lines", 18)),
      h("span.grow", null, h("b", null, titles.get(v.id) || v.title), h("small", null, `Ekleyen: ${v.by.name}`)),
      iconButton("x", "Sıradan çıkar", () => act("remove", { index: i }), { class: "small" }))) : h("p.muted", null, "Bir bağlantı ekle, video odadaki herkeste aynı anda başlasın."));
  };
  const off = on("voice:watch", draw);
  draw();
  const p = popover(anchor, h("div.watch-pop", null, h("h3", null, "Birlikte izle"), addForm(), list), { side: "top", onclose: off });
  above(p.el, anchor); p.el.querySelector("input").focus();
}

const VOLUME = "scord_watch_volume";
/** Sahnedeki oynatıcı → {el, destroy} */
export function watchPlayer() {
  let player, ready = false, loadedId = "", seekAt = 0, lead = .15, stuck = 0, dead = false, dragging = false;
  let volume = +(localStorage.getItem(VOLUME) ?? 60);
  const holder = h("div.watch-video"), cover = h("div.watch-cover");
  const play = iconButton("pause", "Duraklat", () => { const s = state(); if (s) act(s.playing ? "pause" : "play", { pos: Math.max(0, position(s)) }); });
  const time = h("span.watch-time", null, "0:00"), title = h("b.ellipsis");
  const seek = h("input.range", { type: "range", min: 0, max: 1, step: 1, value: 0, "aria-label": "Konum" });
  const paint = el => el.style.setProperty("--p", `${el.value / (el.max || 1) * 100}%`);
  seek.oninput = () => { dragging = true; paint(seek); time.textContent = duration(+seek.value); };
  seek.onchange = () => { dragging = false; act("seek", { pos: +seek.value }); };
  const vol = h("input.range.watch-vol", { type: "range", min: 0, max: 100, value: volume, "aria-label": "Video sesi (yalnızca sende)", oninput: () => { volume = +vol.value; paint(vol); localStorage.setItem(VOLUME, volume); player?.setVolume?.(volume); if (volume) player?.unMute?.(); } });
  paint(vol);
  const el = h("div.watch", null, holder, cover, h("div.watch-bar", null, play, iconButton("skip-forward", "Sonraki video", () => act("skip")), title, seek, time,
    icon("volume-2", 17), vol, iconButton("list", "Sıra", e => watchQueue(e.currentTarget)), iconButton("x", "Birlikte izlemeyi bitir", () => act("stop"))));
  const state = () => watching(V.channelId);
  const say = (...x) => { cover.classList.toggle("on", !!x.length); fill(cover, x); };

  function tick(changed) {
    const s = state(), v = s?.queue[s.index];
    if (!v || !ready) return;
    const want = Math.max(0, position(s)), YTS = window.YT.PlayerState;
    if (v.id !== loadedId) {
      loadedId = v.id; stuck = 0; seekAt = Date.now(); say();
      player[s.playing ? "loadVideoById" : "cueVideoById"]({ videoId: v.id, startSeconds: want });
    }
    const st = player.getPlayerState(), len = player.getDuration() || 0, at = player.getCurrentTime() || 0;
    const name = player.getVideoData?.()?.title;
    if (name && player.getVideoData().video_id === v.id) titles.set(v.id, name);
    title.textContent = titles.get(v.id) || v.title;
    if (play.dataset.on !== String(s.playing)) {
      play.dataset.on = s.playing; const l = s.playing ? "Duraklat" : "Oynat";
      play.dataset.tip = l; play.setAttribute("aria-label", l); play.replaceChildren(icon(s.playing ? "pause" : "play"));
    }
    if (!dragging) { seek.max = Math.max(1, Math.floor(len)); seek.value = Math.min(want, len || want); paint(seek); time.textContent = `${duration(Math.min(want, len || want))}${len ? ` / ${duration(len)}` : ""}`; }
    if (s.playing && st !== YTS.PLAYING && st !== YTS.BUFFERING && st !== YTS.ENDED) {
      player.playVideo();
      if (++stuck === 6) say(button("Videoyu başlat", () => { stuck = 0; say(); player.playVideo(); }, { kind: "primary", icon: "play" })); // tarayıcı otomatik oynatmayı engelledi
    } else if (s.playing) { if (stuck >= 6 && st === YTS.PLAYING) say(); stuck = 0; }
    else if (st === YTS.PLAYING || st === YTS.BUFFERING) player.pauseVideo();
    // 0,25 sn üstü kaymada atlanır (biten video da: aynı video sırada iki kez olabilir ya da biri geri sarmıştır). Atlamanın kendisi de zaman aldığından bir sonrakinde o kadar ileri hedeflenir.
    const drift = at - want;
    if (Math.abs(drift) > .25 && st !== YTS.BUFFERING && (changed || Date.now() - seekAt > 2500) && (!len || want < len - 1)) {
      if (s.playing && Date.now() - seekAt < 6000 && Math.abs(drift) < 3) lead = Math.min(2, Math.max(0, lead - drift));
      player.seekTo(want + (s.playing ? lead : 0), true); seekAt = Date.now();
    }
  }
  const mount = () => {
    fill(cover, h("div.spinner")); cover.classList.add("on");
    loadApi().then(YT => {
      if (dead) return;
      const slot = h("div"); fill(holder, slot);
      player = new YT.Player(slot, { host: "https://www.youtube-nocookie.com", width: "100%", height: "100%",
        playerVars: { autoplay: 1, controls: 0, disablekb: 1, playsinline: 1, rel: 0, iv_load_policy: 3, origin: location.origin },
        events: {
          onReady: () => { ready = true; player.setVolume(volume); say(); tick(true); },
          onStateChange: e => { if (e.data === YT.PlayerState.ENDED && state()?.queue[state().index]?.id === loadedId) act("skip"); },
          onError: () => say(h("p", null, "Bu video burada oynatılamıyor."), button("Sonrakine geç", () => act("skip"), { icon: "skip-forward" })),
        } });
    }).catch(e => { if (!dead) say(h("p", null, e.message), button("Tekrar dene", mount, { icon: "refresh-cw" })); });
  };
  mount();
  const timer = setInterval(tick, 500), off = on("voice:watch", () => tick(true));
  return { el, destroy() { dead = true; clearInterval(timer); off(); player?.destroy?.(); } };
}
