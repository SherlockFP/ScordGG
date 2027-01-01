// Yayın ve kamera seçenekleri: başlatma pencereleri, yayındayken açılan kutu, gerçek değerler ve kendi görüntünün küçük penceresi.
import { S, channel, on, pref, setPref, user } from "../store.js";
import { goChannel } from "../router.js";
import { avatar, button, busy, field, fill, h, icon, iconButton, modal, popover, range, segmented, select, setIcon, toggle } from "../ui.js";
import { V, captureShape, screenHasSound, smoothScreen, stopCamera, stopScreen } from "./engine.js";
import { deskTip, sourcePicker } from "./picker.js";
import { CAM_FPS, CAPTURE_MAX, MAX_KBPS, SCREEN_FPS, SIZES, videoBitrate } from "./tune.js";

const desk = window.scordDesktop;
const SIZE_NAME = { "4k": "4K", kaynak: "Kaynak" }, sizeName = id => SIZE_NAME[id] || id;
const mbps = kbps => (kbps / 1000).toLocaleString("tr", { maximumFractionDigits: kbps < 10_000 ? 1 : 0 });
const others = () => (S.voice.get(V.channelId) || []).filter(s => s.user.id !== S.me.id).length;

/** Ekranın yenileme hızı, art arda karelerin arasından ölçülür. Tarayıcı bunu başka yoldan söylemez. */
let hz = 0;
async function measureHz() {
  const at = []; for (let i = 0; i < 24; i++) at.push(await new Promise(requestAnimationFrame));
  const gaps = at.slice(1).map((t, i) => t - at[i]).sort((a, b) => a - b);
  return hz = Math.round(1000 / gaps[11]);
}
/** Etiketli bölmeli seçim; dar ekranda alt satıra taşar. */
const row = (label, options, value, onchange) => h("div.share-row", null, h("span.field-label", null, label), segmented(options, value, onchange, label));
/** İçerik ekranda kaldığı sürece tercih değişince yeniler. */
const follow = (el, fn) => { fn(); const off = on("prefs", key => el.isConnected ? fn(key) : off()); return el; };
const autoRate = () => { const [w, h] = SIZES[pref("screenSize")] || [screen.width * devicePixelRatio, screen.height * devicePixelRatio]; return Math.round(videoBitrate(w, h, pref("screenFps")) / 1000); };

/** Görüntü nereden gelsin: tarayıcının ekran seçicisi ya da OBS Sanal Kamera / yakalama kartı gibi kamera olarak görünen bir kaynak. */
function sourceRow() {
  const box = h("div.share-source");
  const draw = async ask => {
    const device = pref("screenDevice");
    let list = [], problem = "";
    if (device || ask) try {
      if (ask) (await navigator.mediaDevices.getUserMedia({ video: true })).getTracks().forEach(t => t.stop()); // izin verilmeden adlar boş gelir
      list = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === "videoinput" && d.deviceId);
      const obs = ask && !device && list.find(d => /obs|virtual|sanal/i.test(d.label));
      if (obs) return setPref("screenDevice", obs.deviceId), draw();
      if (!list.some(d => d.deviceId === device)) list.unshift({ deviceId: device, label: "Kaynak seç" }); // gerçek kamera kendiliğinden seçilmez, yanlışlıkla yayınlanmasın
    } catch (e) { problem = e.name === "NotAllowedError" ? "Kamera izni kapalı. Adres çubuğundan açabilirsin." : "Kaynak bulunamadı. OBS'te Sanal Kamerayı başlatıp tekrar dene."; }
    fill(box, row("Kaynak", [["", "Ekran ya da pencere"], ["obs", "OBS veya yakalama kartı"]], device || ask ? "obs" : "", v => v ? draw(true) : (setPref("screenDevice", ""), draw())),
      list.length > 0 && select(list.map((d, i) => [d.deviceId, d.label || `Kaynak ${i + 1}`]), device, v => setPref("screenDevice", v)),
      device || ask ? h("p.share-note", null, icon("info", 16), h("span", null, problem || "60 fps üstü için: OBS'te Ayarlar, Görüntü bölümünden FPS'i 120 yap, sonra Sanal Kamerayı Başlat. Bu kaynaktan ses gelmez.")) : null);
  };
  draw();
  return box;
}

/** Yayının bütün seçenekleri. Değişiklik anında saklanır, süren yayına da anında uygulanır. */
export function screenOptions() {
  const mode = h("small"), rate = h("div.share-rate"), note = h("p.share-note"), sound = h("div");
  let manual = null;
  const drawRate = () => {
    const kbps = pref("screenKbps"), auto = `Otomatik (${mbps(autoRate())} Mbps)`;
    if (manual === !!kbps) { rate.querySelector("button").textContent = auto; return; } // sürgü sürüklenirken yerinde kalsın
    manual = !!kbps;
    fill(rate, row("Bit hızı", [["oto", auto], ["elle", "Elle ayarla"]], kbps ? "elle" : "oto", v => setPref("screenKbps", v === "elle" ? pref("screenKbps") || Math.max(500, Math.round(autoRate() / 500) * 500) : 0)),
      kbps ? range("İzleyici başına en çok", kbps / 1000, { min: .5, max: MAX_KBPS / 1000, step: .5, unit: " Mbps", onchange: v => setPref("screenKbps", v * 1000) }) : null);
  };
  const drawNote = () => {
    const n = others(), total = (pref("screenKbps") || autoRate()) * n;
    fill(note, icon("info", 16), h("span", null, `Gerçek kare hızını tarayıcın ve monitörünün yenileme hızı${hz ? ` (bu ekranda yaklaşık ${hz} Hz)` : ""} sınırlar. ${CAPTURE_MAX} FPS deneysel bir hedeftir. Gerçek hızı yayın istatistiklerinde görebilirsin.`, n > 1 ? ` Yayın her izleyiciye ayrı gider: ${n} kişi izlerse ${mbps(pref("screenKbps") ? total : total / Math.max(1, n / 2))} Mbps'ye kadar yükleme hızı kullanır.` : ""));
  };
  const drawSound = () => {
    const stuck = V.screen && !screenHasSound();
    fill(sound, toggle("Sistem sesini de paylaş", pref("screenAudio"), v => setPref("screenAudio", v), stuck ? "Bu yayının kaynağı sesle seçilmedi. Açarsan bir sonraki yayında geçerli olur." : desk ? "Bilgisayarda çalan her şey gider, SCORD'daki konuşmalar hariç." : "Tarayıcının kaynak penceresinde de ses kutusu işaretli olmalı."));
  };
  const el = h("div.share-opts", null, V.screen ? null : sourceRow(),
    row("Görüntü kalitesi", Object.keys(SIZES).map(id => [id, sizeName(id)]), pref("screenSize"), v => setPref("screenSize", v)),
    row("Kare hızı (FPS)", SCREEN_FPS.map(n => [n, n]), pref("screenFps"), v => setPref("screenFps", +v)),
    h("div.share-row", null, row("Öncelik", [["oto", "Otomatik"], ["netlik", "Netlik"], ["akici", "Akıcılık"]], pref("screenMode"), v => setPref("screenMode", v)), mode),
    rate, sound, toggle("Yayınımdan klip alınabilsin", pref("clipAllow"), v => setPref("clipAllow", v), "İzleyenler son 30 saniyeyi saklayabilir, kimin açtığını görürsün. Kapatınca tamponlar silinir."),
    row("Yayınıma kim çizebilir?", [["kapali", "Kimse"], ["arkadas", "Arkadaşlarım"], ["herkes", "İzleyen herkes"]], pref("streamDraw"), v => setPref("streamDraw", v)), note);
  if (!hz) measureHz().then(() => el.isConnected && drawNote());
  drawSound();
  return follow(el, key => {
    if (key && !key.startsWith("screen")) return;
    mode.textContent = `${pref("screenMode") === "oto" ? `Şu an ${smoothScreen() ? "akıcılık" : "netlik"}. ` : ""}${smoothScreen() ? pref("screenMode") === "oto" ? "Bağlantı yetmezse çözünürlük ve hareket birlikte, azar azar düşer." : "Bağlantı yetmezse çözünürlük düşer, hareket akıcı kalır." : "Bağlantı yetmezse kare hızı düşer, yazılar keskin kalır."}`;
    drawRate(); drawNote();
  });
}
const quick = (key, what) => toggle("Hızlı başlat", pref(key), v => setPref(key, v), `Bu pencere açılmadan son seçimlerinle ${what}.`);
const summary = () => `${sizeName(pref("screenSize"))}, ${pref("screenFps")} fps`;

/** Yayın başlamadan sorar. start() başlayamazsa ya da vazgeçilirse false döndürür ve pencere açık kalır. Uygulamada kaynak da burada seçilir; yayındayken açılırsa kaynağı değiştirir. */
export function screenDialog(start) {
  const live = V.screen, options = live ? null : [screenOptions(), quick("screenQuick", "yayın başlar")];
  const picker = desk && sourcePicker({ onpick: ready => { go.disabled = !ready; }, onstart: () => go.click() });
  const run = async () => { if (picker && (live || !pref("screenDevice")) && !await picker.choose()) return false; if (live) setPref("screenDevice", ""); return start(); };
  const m = modal({ title: live ? "Kaynağı değiştir" : "Ekranını paylaş", subtitle: live ? "Yayın kesilmez, izleyenler yeni kaynağı görür." : desk ? "Ne göstereceğini seç. Başlatana kadar kimse görmez." : "Hangi ekranı ya da pencereyi göstereceğini bir sonraki adımda tarayıcın sorar.",
    body: desk && !live ? h("div.share-desk", null, picker.el, h("div.share-side", null, options)) : [picker?.el, options], size: desk ? "share desk" : "share", onclose: () => picker?.stop(),
    actions: [{ label: "Vazgeç" }, { label: live ? "Kaynağı değiştir" : "Paylaşımı başlat", kind: "primary", icon: "monitor-up", run }] });
  const go = m.el.querySelector("footer .primary");
  if (!desk) return go.focus({ preventScroll: true });
  follow(m.el, key => { if (key && key !== "screenDevice") return; const camera = !live && !!pref("screenDevice"); picker.el.hidden = camera; go.disabled = !camera && !picker.ready(); });
}
/** Seçenek penceresini atlar. Uygulamada son kaynak hâlâ açıksa onu kullanır, değilse seçtirir. */
export async function quickScreen(start) {
  if (desk && !pref("screenDevice") && !await sourcePicker.again()) return screenDialog(start), false;
  return start();
}
/** Yayın düğmesinin yanındaki ok. */
export function screenPop(anchor, start) {
  const p = popover(anchor, h("div.share-pop", null, h("h3", null, V.screen ? "Yayın ayarları" : "Ekranını paylaş"), h("p.muted", null, V.screen ? "Değişiklikler süren yayına hemen uygulanır." : "Seçtiklerin bir sonraki yayında geçerli olur."),
    desk && V.screen && button("Kaynağı değiştir", () => { p.close(); screenDialog(start); }, { icon: "monitor-up", kind: "wide" }),
    screenOptions(), quick("screenQuick", "yayın başlar"),
    V.screen ? button("Yayını durdur", () => { p.close(); stopScreen(); }, { icon: "monitor-off", kind: "danger wide" }) : button(`Hemen başlat (${summary()})`, busy(async () => { if (await quickScreen(start) !== false || desk) p.close(); }), { icon: "zap", kind: "primary wide" })), { side: "top" });
  if (!V.screen) { const label = p.el.querySelector(".btn.primary span"); follow(p.el, () => { label.textContent = `Hemen başlat (${summary()})`; }); }
}

const camRow = () => [row("Görüntü kalitesi", Object.keys(SIZES).filter(id => !["1440p", "kaynak"].includes(id)).map(id => [id, sizeName(id)]), pref("camSize"), v => setPref("camSize", v)),
  row("Kare hızı (FPS)", CAM_FPS.map(n => [n, n]), pref("camFps"), v => setPref("camFps", +v))];
export const cameraOptions = () => h("div.share-opts", null, camRow());

/** Kamera açılmadan önce: önizleme, aygıt, kalite. Önizleme kimseye gitmez. */
export function cameraDialog(start) {
  let stream = null, turn = 0;
  const video = h("video", { muted: true, playsInline: true, autoplay: true }), off = h("div.cam-off", null, icon("video-off", 26), h("span", null, "Kamera açılıyor…")), real = h("small.cam-real"), device = h("div");
  const stop = () => { turn++; stream?.getTracks().forEach(t => t.stop()); stream = null; };
  const view = h("div.cam", null, video, off, real);
  const open = async () => {
    stop(); const mine = turn;
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: captureShape("cam", pref("cameraId")) });
      if (mine !== turn) return s.getTracks().forEach(t => t.stop());
      stream = s; video.srcObject = s; view.classList.add("on");
      const { width, height, frameRate } = s.getVideoTracks()[0].getSettings();
      real.textContent = `Kameranın verdiği: ${width}×${height}, ${Math.round(frameRate)} fps`;
      const list = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === "videoinput" && d.deviceId);
      if (list.length > 1) fill(device, field("Kamera", select([["", "Sistem varsayılanı"], ...list.map((d, i) => [d.deviceId, d.label || `Kamera ${i + 1}`])], pref("cameraId"), v => setPref("cameraId", v))));
    } catch (e) { if (mine === turn) { view.classList.remove("on"); real.textContent = ""; off.lastChild.textContent = e.name === "NotAllowedError" ? "Kamera izni kapalı. Adres çubuğundan açabilirsin." : e.name === "NotFoundError" ? "Kamera bulunamadı." : "Kamera açılamadı. Başka bir uygulama kullanıyor olabilir."; } }
  };
  const unwatch = on("prefs", key => ["cameraId", "camSize", "camFps"].includes(key) && open());
  const m = modal({ title: "Kamera", subtitle: "Kameran seçtiğini desteklemiyorsa en yakın değere iner.", body: [view, device, cameraOptions(), quick("camQuick", "kamera açılır")], size: "share",
    onclose: () => { unwatch(); stop(); }, actions: [{ label: "Vazgeç" }, { label: "Kamerayı aç", kind: "primary", icon: "video", run: () => { stop(); return start(); } }] });
  m.el.querySelector("footer .primary").focus({ preventScroll: true });
  open();
}
/** Kamera düğmesinin yanındaki menünün kalite satırları. */
export const cameraItems = () => [{ title: "Kamera kalitesi" }, ...Object.keys(SIZES).filter(id => !["1440p", "kaynak"].includes(id)).map(id => ({ label: sizeName(id), checked: pref("camSize") === id, run: () => setPref("camSize", id) })),
  { title: "Kare hızı" }, ...CAM_FPS.map(n => ({ label: `${n} fps`, checked: pref("camFps") === n, run: () => setPref("camFps", n) }))];

// ── Gerçek değerler ──
const LIMIT = { cpu: "işlemci yetişmediği için kısılıyor", bandwidth: "bağlantı yettiği kadar" };
const outs = role => Object.entries(V.stats.peers || {}).map(([id, p]) => [+id, p.video?.out[role]]).filter(([, v]) => v);
/** Kutucuktaki ölçüm: başkasının görüntüsünde bize gelen, kendimizinkinde giden (izleyen yoksa yakalanan). */
export function measured(id, role) {
  if (id !== S.me.id) return V.stats.peers?.[id]?.video?.in[role] || null;
  const best = outs(role).filter(([, v]) => v.kbps > 0).sort((a, b) => b[1].kbps - a[1].kbps)[0];
  return best ? best[1] : V.stats.capture?.[role] || null;
}
export const metaParts = v => v && v.w ? [`${v.w}×${v.h}`, v.fps !== null && `${v.fps} fps`, v.kbps && `${mbps(v.kbps)} Mbps`, v.codec].filter(Boolean) : [];
export function streamInfo(anchor, id, role) {
  const box = h("div.share-info"), me = id === S.me.id, line = (label, text) => h("div", null, h("dt", null, label), h("dd", null, text));
  if (me && role === "screen" && !hz) measureHz();
  const draw = () => {
    const got = measured(id, role), cap = V.stats.capture?.[role], list = me ? outs(role) : [], kbps = role === "screen" && pref("screenKbps");
    fill(box, h("h3", null, me ? role === "screen" ? "Yayının" : "Kameran" : role === "screen" ? `${user(id).name} yayında` : user(id).name),
      h("dl", null, me ? [line("Seçtiğin", `${sizeName(pref(`${role}Size`))}, ${pref(`${role}Fps`)} fps${kbps ? `, en çok ${mbps(kbps)} Mbps` : ""}`), cap && line("Yakalanan", metaParts(cap).join(", ")), role === "screen" && hz ? line("Monitörün", `yaklaşık ${hz} Hz`) : null,
        list.map(([uid, v]) => h("div", null, h("dt", null, avatar(user(uid), 20), h("span.ellipsis", null, user(uid).name)), h("dd", null, v.kbps ? metaParts(v).join(", ") : "şu an izlemiyor", v.kbps > 0 && LIMIT[v.limit] ? h("small", null, LIMIT[v.limit]) : null))), !list.length && line("Giden", "henüz izleyen yok")]
        : line("Sana gelen", got ? metaParts(got).join(", ") || "ilk kare bekleniyor" : "ölçülüyor")),
      h("p.share-note", null, icon("info", 16), h("span", null, `Gerçek kare hızını tarayıcı ve ${me ? "monitörünün" : "yayıncının monitörünün"} yenileme hızı sınırlar. ${role === "screen" ? "Ekran hareketsizken yeni kare üretilmez, sayı düşer." : ""}`)),
      me && role === "screen" && !pref("screenDevice") && pref("screenFps") > 60 && hz > 75 && cap?.fps > 40 && cap.fps <= 63 ? [h("p.share-note", null, icon("info", 16), h("span", null, desk ? "Windows tek pencereyi yaklaşık 60 karede verir. Fazlası için pencereyi değil, ekranın kendisini paylaş." : "Chrome'un yeni sürümleri Windows 11'de ekranı 60 karede yakalıyor. Fazlası için yayını durdur, başlatırken kaynak olarak OBS'i seç.")), deskTip()] : null);
  };
  draw();
  const off = on("voice:stats", draw);
  popover(anchor, box, { onclose: off });
}

// ── Kendi görüntün ── başka bir kanala geçince de yayında olduğun gözünün önünde kalır
let closed = false;
const video = h("video", { muted: true, autoplay: true, playsInline: true }), label = h("span.ellipsis"), stopBtn = iconButton("monitor-off", "Durdur", e => { e.stopPropagation(); V.screen ? stopScreen() : stopCamera(); }, { class: "small" });
const self = h("section.self-view", { hidden: true, "aria-label": "Kendi görüntün" }, h("button.self-open", { type: "button", "aria-label": "Yayına dön", onclick: () => goChannel(V.channelId) }, video),
  h("div.self-bar", null, label, stopBtn, iconButton("x", "Küçük pencereyi gizle", () => { closed = true; drawSelf(); }, { class: "small" })));
document.body.append(self);
function drawSelf() {
  const stream = V.local.screen || V.local.cam;
  if (!stream) closed = false;
  self.hidden = !stream || closed || !pref("selfPreview") || S.route.channelId === V.channelId || !channel(V.channelId);
  const show = self.hidden ? null : stream;
  if (video.srcObject !== show) { video.srcObject = show; if (show) video.play().catch(() => {}); }
  self.classList.toggle("mirror", !V.local.screen);
  label.textContent = V.local.screen ? "Yayındasın" : "Kameran açık";
  const stop = V.local.screen ? "Yayını durdur" : "Kamerayı kapat"; stopBtn.setAttribute("aria-label", stop); stopBtn.dataset.tip = stop; setIcon(stopBtn, V.local.screen ? "monitor-off" : "video-off");
}
on("voice:me voice:media route ready", drawSelf);
on("prefs", key => key === "selfPreview" && drawSelf());
