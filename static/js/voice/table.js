// Masa görünümü: sahnedeki kutucuklar masanın çevresine oturur. Kutucukları stage.js kurar ve boyar, burada yalnızca yerleri, sandalyeler ve sahne vardır.
// Görüntü her zaman kendi sandalyemden: ben öndeyim, solumdaki solda görünür ve soldan duyulur (seats.js hear).
import * as api from "../api.js";
import { PERM, S, can, channel, on, pref, setPref, user } from "../store.js";
import { GLIDE, animate, lite } from "../motion.js";
import { button, fill, h, icon, oops, popover, segmented, setIcon } from "../ui.js";
import { ac, panner } from "./ctx.js";
import { V, sit } from "./engine.js";
import { personPanel } from "./person.js";
import { chairCount, fit, from, oval, project, turnOf, wrap } from "./seats.js";
import { SCENES, sceneArt, thing } from "./table-art.js";

/** css/table.css yalnızca masaya ilk oturuşta iner → voiceTable */
export const ready = new Promise((done, fail) => document.head.append(h("link", { rel: "stylesheet", href: new URL("../../css/table.css", import.meta.url).href, onload: () => done(voiceTable), onerror: () => fail(new Error("Masa görünümü yüklenemedi. Bağlantını kontrol edip sayfayı yenile.")) })));

const TURN = { duration: 560, easing: GLIDE }, INNER = .5, HEADS = ["watch", "screen", "board"];
const sceneOf = ch => pref("tableScene") || ch.scene || "kafe";

/** Masa → {place, show, click, toss, options, destroy} */
function voiceTable(ch, stage, board) {
  const art = h("div.masa-scene"), top = h("div.masa-table", null, h("i.masa-shadow"), h("i.masa-leg"), h("i.masa-rim"), h("i.masa-top", null, h("i.masa-grain")), h("i.masa-fire", null, h("i"), h("i"), h("i"), h("i")));
  const layer = h("div.masa", null, top), chairs = new Map(), spots = new Map(), offs = [];
  let L = null, shown = "", last = null, drag = null;
  stage.prepend(art); board.prepend(layer); stage.classList.add("masa-on");

  const states = () => S.voice.get(ch.id) || [], stateOf = id => states().find(s => s.user.id === id);
  function paintScene() {
    const id = sceneOf(channel(ch.id) || ch); if (id === shown) return; shown = id;
    stage.dataset.scene = id;
    const svg = sceneArt(id), old = art.lastElementChild; art.append(svg);
    const a = old && animate(svg, [{ opacity: 0 }, { opacity: 1 }], { duration: 300 }); if (a) a.onfinish = () => old.remove(); else old?.remove();
    spots.forEach(s => s.querySelector(".masa-thing").replaceWith(thing(id)));
  }

  // ── Yerleşim ──
  const put = (el, x, y, w, hh, z) => Object.assign(el.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${hh}px`, zIndex: z });
  /** Yeni yer hemen yazılır, eskisinden oraya masanın çevresinden dolanarak gelinir. boxAt: tur → [x, y, w]. */
  function orbit(el, at, boxAt, quietly) {
    const busy = el.orbit?.playState === "running" ? el.orbit.effect.getComputedTiming().progress : 1, was = el.at === undefined ? undefined : el.was + wrap(el.at - el.was) * busy;
    el.at = at; if (was === undefined || Math.abs(wrap(at - was)) < 1e-6) { el.was = at; return; }
    el.was = was; el.orbit?.cancel(); el.orbit = null;
    if (quietly || document.hidden) return;
    el.glide?.cancel();
    const way = wrap(at - was), [x, y, w] = boxAt(at);
    el.orbit = animate(el, Array.from({ length: 13 }, (_, i) => { const [a, b, c] = boxAt(was + way * i / 12), k = c / w; return { transform: `translate(${a - x + (c - w) / 2}px, ${b - y + (c - w) / 2}px) scale(${k})` }; }), TURN);
  }
  const depth = at => Math.round(50 + Math.cos(at * 2 * Math.PI) * 30); // 50: masanın kendisi
  const chairAt = at => { const p = project(at, 1.02), w = L.size * p.s * .82; return [L.cx + p.x * L.rx - w / 2, L.cy + p.y * L.ry - w * .18, w]; };
  const spotAt = at => { const p = project(at, INNER), w = L.size * p.s * 1.5; return [L.cx + p.x * L.rx - w / 2, L.cy + p.y * L.ry - w / 2, w]; };

  function place(order, tiles, tilePut, W, H, quietly) {
    last = [order, tiles, tilePut, W, H];
    const heads = order.filter(t => HEADS.includes(t.kind)), music = order.find(t => t.kind === "music"), sitting = order.filter(t => t.kind === "user"), ringing = order.filter(t => t.kind === "ring");
    const mine = stateOf(S.me.id)?.seat ?? 0, taken = sitting.map(t => t.s.seat), free = []; for (let k = 0; free.length < ringing.length; k++) if (!taken.includes(k)) free.push(k);
    const people = [...sitting.map(t => ({ t, seat: t.s.seat, big: !!t.stream })), ...ringing.map((t, i) => ({ t, seat: free[i] }))].map(p => ({ ...p, at: from(mine, p.seat) }));
    L = fit(W, H, people, heads.length ? (H > 460 ? .56 : .5) : 0);
    // Masa: tam daireler perspektifte elips olur, çizim yalnızca esnetilir
    const o = oval(.74), x = L.cx - o.rx * L.rx, y = L.cy + (o.cy - o.ry) * L.ry, w = 2 * o.rx * L.rx, hh = 2 * o.ry * L.ry;
    put(top, x, y, w, hh, 50); top.style.setProperty("--thick", `${Math.round(Math.max(7, hh * .09))}px`); top.style.setProperty("--floor", `${Math.round(hh * .62)}px`);
    // Döşeme arka sandalyelerin ardında başlar: çizimin 560. satırı ufka oturur, her yönü kaplayacak kadar büyür
    const SW = stage.clientWidth, SH = stage.clientHeight, line = board.offsetTop + L.cy + project(.5).y * L.ry - L.size * .2, k = Math.max(SW / 1600, line / 560, (SH - line) / 1140);
    for (const [n, v] of [["left", (SW - 1600 * k) / 2], ["top", line - 560 * k], ["width", 1600 * k], ["height", 1700 * k]]) art.style.setProperty(`--art-${n}`, `${v.toFixed(1)}px`);
    // Ekranlar masanın başında, yan yana
    if (heads.length) {
      const gap = 10, room = (W - gap * (heads.length - 1)) / heads.length, hgt = L.head - 14, wide = Math.min(room, hgt * 16 / 9), x0 = (W - wide * heads.length - gap * (heads.length - 1)) / 2;
      heads.forEach((t, i) => { const el = tiles.get(t.key); el.style.zIndex = 12; tilePut(t.key, x0 + i * (wide + gap), 0, wide, Math.min(hgt, wide * 9 / 16)); });
    }
    if (music) { const fire = shown === "kamp", s = Math.min(hh * .5, L.size * 1.05) * (fire ? .74 : 1), el = tiles.get(music.key); el.style.zIndex = 51; tilePut(music.key, L.cx - s * .7 - (fire ? w * .27 : 0), y + hh * .42 - s * .62, s * 1.4, s); }
    for (const p of people) {
      const el = tiles.get(p.t.key), b = L.box(p.at, p.big); el.style.zIndex = depth(p.at) + (p.at === 0 ? 5 : 0);
      tilePut(p.t.key, ...b); orbit(el, p.at, at => L.box(at, p.big), quietly); el.ariaDescription = !p.at ? "" : Math.abs(p.at) > .45 ? "karşında" : p.at > 0 ? "sağında" : "solunda";
      const to = p.t.s?.lean && people.find(q => q.t.id === p.t.s.lean); // eğilen, eğildiği kişiye doğru kayar
      const c = to && L.box(to.at, to.big), d = to && [c[0] + c[2] / 2 - b[0] - b[2] / 2, c[1] - b[1]], n = to && Math.hypot(...d) || 1;
      el.classList.toggle("leaning", !!to); el.style.setProperty("--lx", to ? `${(d[0] / n * b[2] * .2).toFixed(1)}px` : "0px"); el.style.setProperty("--ly", to ? `${(d[1] / n * b[2] * .13).toFixed(1)}px` : "0px"); el.style.setProperty("--tilt", to ? `${Math.sign(d[0]) * 9}deg` : "0deg");
    }
    paintSeats(people, taken, mine, quietly);
    paintSpots(people, quietly);
  }
  function paintSeats(people, taken, mine, quietly) {
    const held = layer.contains(document.activeElement) && document.activeElement, count = chairCount(taken), named = people.filter(p => p.t.kind === "user").sort((a, b) => a.at - b.at);
    layer.classList.toggle("crowd", count > 8);
    for (const [k, el] of chairs) if (k >= count && !taken.includes(k)) { el.remove(); chairs.delete(k); }
    const all = [...new Set([...Array(count).keys(), ...taken])].sort((a, b) => (from(mine, a) + 1) % 1 - (from(mine, b) + 1) % 1); // Tab sırası masanın çevresinde soldan sağa değil, sağımdan başlayıp dolanır
    for (const k of all) {
      let el = chairs.get(k);
      if (!el) { el = h("button.masa-chair", { type: "button", onclick: () => sit(k) }, h("i"), icon("plus", 14)); chairs.set(k, el); }
      const at = from(mine, k), full = taken.includes(k), [x, y, w] = chairAt(at);
      put(el, x, y, w, w * .62, depth(at) - 1 - (Math.abs(at) > .25 ? 2 : 0)); orbit(el, at, chairAt, quietly);
      el.disabled = full || ch.id !== V.channelId; el.classList.toggle("full", people.some(p => p.seat === k));
      if (!full) { const near = d => named.map(p => ({ n: p.t.id === S.me.id ? "sen" : user(p.t.id).name, d: ((p.at - at) * d + 2) % 1 })).sort((a, b) => a.d - b.d)[0]?.n, l = near(-1), r = near(1); el.setAttribute("aria-label", l === r ? `Boş sandalye: buraya otur` : `Boş sandalye, ${l} ile ${r} arası: buraya otur`); el.dataset.tip = "Buraya otur"; }
    }
    if (all.some((k, i) => layer.children[i + 1] !== chairs.get(k))) layer.replaceChildren(top, ...all.map(k => chairs.get(k)), ...spots.values());
    if (held) (held.disabled ? last[1].get(String(S.me.id)) : held)?.focus({ preventScroll: true }); // oturduğum sandalye düğmelikten çıkar, odak bana geçer
  }
  /** Kişinin önündeki eşya ve konuşunca masada yayılan halka. */
  function paintSpots(people, quietly) {
    const here = new Set(people.map(p => p.t.key)), flat = L.ry / L.rx;
    for (const [k, el] of spots) if (!here.has(k)) { el.remove(); spots.delete(k); }
    for (const p of people) {
      let el = spots.get(p.t.key);
      if (!el) { el = h("div.masa-spot", { "aria-hidden": "true" }, h("div.masa-flat", null, h("i"), h("i"), h("i")), thing(shown)); spots.set(p.t.key, el); layer.append(el); }
      const [x, y, w] = spotAt(p.at); put(el, x, y, w, w, 50); orbit(el, p.at, spotAt, quietly);
      el.style.setProperty("--tile", user(p.t.id).accent || "#8a8f98"); el.style.setProperty("--flat", Math.max(.34, Math.min(1, flat * 1.3)).toFixed(2)); el.classList.toggle("speaking", V.speaking.has(p.t.id));
    }
  }

  // ── Oturma ── kendi yüzünü boş sandalyeye sürükle
  board.addEventListener("pointerdown", grab);
  function grab(e) {
    const el = e.target.closest?.(`.tile[data-key="${S.me.id}"]`); if (!el || e.button || stage.classList.contains("masa-off") || e.target.closest("button")) return;
    const zoom = board.currentCSSZoom || 1, x0 = e.clientX, y0 = e.clientY; drag = { el, moved: false, to: null };
    const move = ev => {
      const dx = (ev.clientX - x0) / zoom, dy = (ev.clientY - y0) / zoom; if (!drag.moved && Math.hypot(dx, dy) < 7) return;
      if (!drag.moved) { drag.moved = true; el.classList.add("held"); layer.classList.add("choosing"); el.setPointerCapture(e.pointerId); }
      el.style.transform = `translate(${dx}px, ${dy}px)`;
      const r = board.getBoundingClientRect(), x = (ev.clientX - r.left) / zoom, y = (ev.clientY - r.top) / zoom; let best = null, near = L.size * 1.5;
      for (const [k, c] of chairs) { c.classList.remove("near"); const d = Math.hypot(c.offsetLeft + c.offsetWidth / 2 - x, c.offsetTop + c.offsetHeight / 2 - y); if (!c.disabled && d < near) { near = d; best = k; } }
      drag.to = best; chairs.get(best)?.classList.add("near");
    };
    const drop = ev => {
      el.removeEventListener("pointermove", move); for (const n of ["pointerup", "pointercancel"]) removeEventListener(n, drop);
      const { moved, to } = drag, was = el.style.transform; el.style.transform = ""; el.classList.remove("held"); layer.classList.remove("choosing"); chairs.forEach(c => c.classList.remove("near"));
      if (moved && was) animate(el, [{ transform: was }, { transform: "none" }], { duration: 220 });
      if (moved && to !== null && ev.type === "pointerup") sit(to);
      setTimeout(() => { drag = null; }); // bırakınca gelen tıklama paneli açmasın
    };
    el.addEventListener("pointermove", move); for (const n of ["pointerup", "pointercancel"]) addEventListener(n, drop);
  }
  /** Kişiye tıklama: düzey, fısıltı ve (kamerası açıksa) büyütme. Ekranlarda Kutular'daki gibi büyür. → işlendi mi */
  function click(t, node, e) {
    if (t.kind === "ring" || e.target.closest("button")) return true;
    if (stage.classList.contains("masa-off") || t.kind !== "user") return false;
    if (drag?.moved) return true;
    if (t.id === S.me.id) return !t.stream;
    personPanel(node, t.id, ch.server_id); return true;
  }

  /** Ses efekti: gönderenin önünden masaya atılır, ortada döner ve kaybolur. → gösterildi mi */
  function toss(id, ic, label) {
    const spot = spots.get(String(id)); if (!spot || !L || stage.classList.contains("masa-off")) return false;
    const size = Math.max(38, L.size * .62), x = L.cx + (Math.random() - .5) * L.rx * .5, y = L.cy + (Math.random() * .4 - .1) * L.ry, sx = spot.offsetLeft + spot.offsetWidth / 2 - x, sy = spot.offsetTop + spot.offsetHeight / 2 - y, side = Math.sign(sx) || 1;
    const coin = h("div.masa-coin", { role: "img", "aria-label": `${user(id).name}: ${label}`, style: { left: `${x - size / 2}px`, top: `${y - size / 2}px`, width: `${size}px`, height: `${size}px`, "--tile": user(id).accent || "#8a8f98" } }, h("span", null, ic), h("b", null, label));
    layer.append(coin);
    animate(coin.firstChild, [{ transform: `translate(${sx}px, ${sy}px) scale(.5) rotate(0)`, opacity: 0 }, { transform: `translate(${sx * .5}px, ${sy * .5 - L.size * 1.1}px) scale(1.15) rotate(${-side * 300}deg)`, opacity: 1, offset: .4 }, { transform: `translate(0, 0) scale(1) rotate(${-side * 540}deg)`, offset: .72 }, { transform: `translate(${-side * 7}px, -6px) rotate(${-side * 556}deg)`, offset: .84 }, { transform: `translate(${-side * 9}px, 0) rotate(${-side * 540}deg)` }], { duration: lite() ? 320 : 720, easing: "ease-out", fill: "forwards" });
    setTimeout(() => { const a = animate(coin, [{ opacity: 1 }, { opacity: 0 }], { duration: 300 }); if (a) a.onfinish = () => coin.remove(); else coin.remove(); }, 2400);
    return true;
  }

  offs.push(on("voice:level", ({ userId, speaking }) => spots.get(String(userId))?.classList.toggle("speaking", speaking)), on("prefs", k => k === "tableScene" && repaint()), on("channel_update", d => d.id === ch.id && repaint()));
  const repaint = () => { paintScene(); if (last) place(...last, true); };
  paintScene();
  return {
    place, click, toss, options: anchor => tableOptions(anchor, ch),
    /** Bir kutucuk büyütülünce masa çekilir, Kutular'ın odaklı düzeni görünür. */
    show(v) { stage.classList.toggle("masa-off", !v); if (!v && last) last[1].forEach(el => { el.style.zIndex = ""; el.at = undefined; el.orbit?.cancel(); }); },
    destroy() { this.show(false); offs.forEach(f => f()); board.removeEventListener("pointerdown", grab); art.remove(); layer.remove(); stage.classList.remove("masa-on", "masa-off"); delete stage.dataset.scene; },
  };
}

// ── Ayarlar ve deneme ──
const mono = () => ac().destination.maxChannelCount < 2;
function tableOptions(anchor, room) {
  const body = h("div.masa-pop"), demo = h("div.masa-demo", { "aria-hidden": "true" }, icon("headphones", 24), h("i"));
  let stop = null;
  const draw = () => {
    const ch = channel(room.id) || room, own = pref("tableScene"), may = ch.kind === "voice" && can(ch.server_id, PERM.MANAGE_CHANNELS), current = sceneOf(ch), name = id => SCENES.find(s => s[0] === id)[1];
    fill(body, h("h3", null, "Sahne"), h("div.masa-scenes", { role: "radiogroup", "aria-label": "Sahne" }, SCENES.map(([id, label]) => h("button", { type: "button", role: "radio", "aria-checked": String(id === current), onclick: () => { setPref("tableScene", id === (ch.scene || "kafe") ? "" : id); draw(); } }, h("span", { "data-scene": id }, sceneArt(id)), label))),
      h("p.muted", null, own ? `Yalnızca sende ${name(own)} görünüyor. Odanınki: ${name(ch.scene || "kafe")}.` : "Odanın sahnesindesin, herkes aynı yerde."),
      may && own && button(`${name(own)} sahnesini odanınki yap`, () => api.put(`/channels/${ch.id}/scene`, { scene: own }).then(c => { Object.assign(channel(c.id) || {}, { scene: c.scene }); setPref("tableScene", ""); draw(); }).catch(oops), { kind: "small", icon: "users" }),
      h("h3", null, "3B ses"), segmented([["kapali", "Kapalı"], ["hafif", "Hafif"], ["tam", "Tam"]], pref("spatial"), v => { setPref("spatial", v); stop?.(); try_.disabled = v === "kapali"; }, "3B ses"),
      h("div.masa-try", null, demo, try_), h("p.muted", null, mono() ? "Bağlı hoparlörün tek kanallı görünüyor, yönler duyulmaz. Kulaklık takınca etkisini alırsın." : "Herkesi oturduğu yönden duyarsın. Kulaklıkla en iyi çalışır, telefonun hoparlöründe yön duyulmaz. Kapalıyken ses yaklaşık 25 milisaniye daha erken gelir."));
  };
  const say = (ic, text) => { setIcon(try_, ic); try_.lastChild.textContent = text; };
  const try_ = button("Nasıl duyuluyor?", () => { if (stop) return stop(); say("square", "Durdur"); stop = around(demo.lastChild, () => { stop = null; say("play", "Nasıl duyuluyor?"); }); }, { kind: "small", icon: "play", disabled: pref("spatial") === "kapali" });
  draw();
  popover(anchor, body, { onclose: () => stop?.() });
}
/** Kısa deneme: bir ses masanın çevresini bir kez dolaşır, nokta aynı anda aynı yerdedir. → durdur */
function around(dot, done) {
  const c = ac(), N = 16, STEP = .3, t0 = c.currentTime + .08, all = new GainNode(c, { gain: .5 * (pref("outputVolume") / 100) }); all.connect(c.destination);
  const hit = c.createBuffer(1, c.sampleRate * .22, c.sampleRate), d = hit.getChannelData(0); // geniş bantlı tıkırtı: kulak yönü en kolay bunda bulur
  for (let i = 0; i < d.length; i++) { const t = i / c.sampleRate; d[i] = (Math.sin(2 * Math.PI * 660 * t) * .5 + Math.sin(2 * Math.PI * 1980 * t) * .25) * Math.exp(-t * 26) + (Math.random() * 2 - 1) * .7 * Math.exp(-t * 90); }
  const power = pref("spatial") === "tam" ? 1 : .7;
  for (let i = 0; i < N; i++) { const a = i / N * 2 * Math.PI, src = new AudioBufferSourceNode(c, { buffer: hit }); src.connect(panner({ x: Math.sin(a) * power, z: -Math.cos(a) })).connect(all); src.start(t0 + i * STEP); }
  const move = animate(dot, Array.from({ length: N + 1 }, (_, i) => ({ transform: `rotate(${i / N}turn) translateY(-27px)` })), { duration: N * STEP * 1000, delay: 80, easing: "linear" });
  const end = () => { clearTimeout(timer); move?.cancel(); all.disconnect(); done(); }, timer = setTimeout(end, N * STEP * 1000 + 300);
  return end;
}
