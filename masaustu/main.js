// SCORD masaüstü kabuğu: siteyi açar, ekran kaynağını siteye tıklamayla verir. Kararlar core.js içindedir.
const { app, BrowserWindow, Menu, Tray, desktopCapturer, globalShortcut, ipcMain, nativeImage, net, screen, session, shell } = require("electron");
const fs = require("node:fs"), path = require("node:path");
const { discordLogin, siteOf, originOf, outside, allowed, isSource, accelerator, onScreen, waiting } = require("./core.js");

// Windows 11 24H2'de ekran WGC yerine DXGI ile yakalansın: WGC saniyede yaklaşık 60 karede kalıyor. Bu ad yalnızca Chromium 150 ve öncesinde
// vardır (media/webrtc/webrtc_features.cc), bu yüzden Electron 43'te kalınıyor. Yükseltmeden önce README'deki "Sürüm" bölümünü okuyun.
app.commandLine.appendSwitch("disable-features", "AllowWgcScreenCapturer");
app.setAppUserModelId("gg.scord.masaustu");

const file = path.join(app.getPath("userData"), "masaustu.json");
let conf = {};
try { conf = JSON.parse(fs.readFileSync(file, "utf8")) || {}; } catch { /* ilk açılış */ }
const save = change => { Object.assign(conf, change); try { fs.writeFileSync(file, JSON.stringify(conf, null, 2)); } catch (e) { console.error("Ayar yazılamadı:", e.message); } };
const SITE = siteOf(process.env.SCORD_ADRES || conf.adres), HIDDEN = "--gizli";

let win, tray, quitting = false, picked = null, retry;
const show = () => { if (!win) return; if (win.isMinimized()) win.restore(); win.show(); win.focus(); };
const openOutside = url => { const safe = outside(url); if (safe) shell.openExternal(safe); };

// ── Site: uyuyorsa bekleme sayfası ──
const awake = ms => net.fetch(`${SITE}/healthz`, { cache: "no-store", signal: AbortSignal.timeout(ms) }).then(async r => r.ok && (await r.json()).ok === true).catch(() => false);
async function open() {
  clearTimeout(retry);
  if (await awake(2500)) return win?.loadURL(SITE).catch(() => {});
  wait();
}
function wait() {
  if (!win) return;
  clearTimeout(retry);
  if (!win.webContents.getURL().startsWith("data:")) win.loadURL(waiting(SITE)).catch(() => {});
  const again = async () => { if (await awake(20_000)) win?.loadURL(SITE).catch(() => {}); else retry = setTimeout(again, 3000); };
  retry = setTimeout(again, 1500);
}

// ── Köprü: yalnızca sitenin ana çerçevesinden gelen istek dinlenir ──
const trusted = frame => !!frame && frame === win?.webContents.mainFrame && originOf(frame.url) === SITE;
const handle = (name, fn) => ipcMain.handle(`scord:${name}`, (e, ...args) => { if (!trusted(e.senderFrame)) throw new Error("İzin yok."); return fn(...args); });
const bare = { width: 0, height: 0 };

handle("sources", async () => {
  const displays = screen.getAllDisplays(), own = win.getMediaSourceId();
  const list = await desktopCapturer.getSources({ types: ["screen", "window"], thumbnailSize: { width: 480, height: 270 }, fetchWindowIcons: true });
  return list.filter(s => s.id !== own).map(s => {
    const d = displays.find(x => String(x.id) === s.display_id), k = d?.scaleFactor;
    return { id: s.id, name: s.name, thumb: s.thumbnail.isEmpty() ? "" : `data:image/jpeg;base64,${s.thumbnail.toJPEG(80).toString("base64")}`, icon: s.appIcon && !s.appIcon.isEmpty() ? s.appIcon.resize({ width: 32 }).toDataURL() : "",
      ...(d && { width: Math.round(d.size.width * k), height: Math.round(d.size.height * k), hz: Math.round(d.displayFrequency), main: d.id === screen.getPrimaryDisplay().id }) };
  });
});
handle("choose", async (id, sound) => {
  picked = null;
  if (!isSource(id) || typeof sound !== "boolean") throw new TypeError("Geçersiz kaynak.");
  const source = (await desktopCapturer.getSources({ types: [id.split(":")[0]], thumbnailSize: bare })).find(s => s.id === id);
  if (source) picked = { id, name: source.name, sound, at: Date.now() };
  return !!source;
});
/** Seçim bir kez ve on saniye geçerlidir; seçilmeden istenen ekran verilmez. */
function grant(request, callback) {
  const p = picked; picked = null;
  if (!p || Date.now() - p.at > 10_000 || !request.videoRequested || !request.userGesture || !trusted(request.frame)) return callback(null);
  callback({ video: { id: p.id, name: p.name }, ...(p.sound && request.audioRequested && process.platform === "win32" && { audio: "loopback" }) });
}

let pressedAt = {};
handle("hotkeys", keys => {
  if (!keys || typeof keys !== "object") throw new TypeError("Geçersiz kısayol.");
  globalShortcut.unregisterAll(); pressedAt = {};
  return ["mute", "deaf"].filter(id => {
    const combo = keys[id] && accelerator(keys[id]);
    if (!keys[id]) return false;
    try {
      return !combo || !globalShortcut.register(combo, () => { // Windows tuş basılı kaldıkça yineler: yalnızca ilki sayılır
        const now = Date.now(), held = now - (pressedAt[id] || 0) < 600; pressedAt[id] = now;
        if (!held && trusted(win?.webContents.mainFrame)) win.webContents.send("scord:hotkey", id);
      });
    } catch { return true; }
  });
});

let unread = 0;
handle("badge", n => {
  if (!Number.isInteger(n) || n < 0) throw new TypeError("Geçersiz sayı.");
  win.setOverlayIcon?.(n ? nativeImage.createFromPath(path.join(__dirname, "rozet.png")) : null, n ? `${n} okunmamış` : "");
  tray?.setToolTip(n ? `SCORD, ${n} okunmamış` : "SCORD");
  if (n > unread && !win.isFocused()) win.flashFrame(true);
  unread = n;
});
handle("show", show);

// Taşınabilir sürüm geçici klasörden çalışır; Windows açılışında asıl dosya başlatılmalı
const login = { path: process.env.PORTABLE_EXECUTABLE_FILE || process.execPath, args: [HIDDEN] };
const settings = () => ({ tray: !!conf.tray, autostart: app.getLoginItemSettings(login).openAtLogin });
function change(next) {
  if (typeof next?.tray === "boolean") save({ tray: next.tray });
  if (typeof next?.autostart === "boolean") app.setLoginItemSettings({ ...login, openAtLogin: next.autostart });
  drawTray(); return settings();
}
handle("settings", change);

// ── Pencere ──
function drawTray() {
  const now = settings();
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: "SCORD'u aç", click: show }, { type: "separator" },
    { label: "Kapatınca burada çalışsın", type: "checkbox", checked: now.tray, click: i => change({ tray: i.checked }) },
    { label: "Bilgisayar açılınca başlat", type: "checkbox", checked: now.autostart, click: i => change({ autostart: i.checked }) },
    { type: "separator" }, { label: "Çık", click: () => app.quit() },
  ]));
}
function create() {
  const ses = session.defaultSession, at = onScreen(conf.pencere, screen.getAllDisplays().map(d => d.workArea)) ? conf.pencere : { width: 1280, height: 800 };
  ses.setPermissionRequestHandler((_, permission, done, details) => done(allowed(permission, originOf(details.requestingUrl), SITE)));
  ses.setPermissionCheckHandler((_, permission, origin) => allowed(permission, originOf(origin), SITE));
  ses.setDisplayMediaRequestHandler(grant);
  const languages = ["tr", "tr-TR", "en-US"].filter(l => ses.availableSpellCheckerLanguages.includes(l));
  if (languages.length) ses.setSpellCheckerLanguages(languages);

  win = new BrowserWindow({ ...at, minWidth: 400, minHeight: 500, show: !process.argv.includes(HIDDEN), backgroundColor: "#141519", title: "SCORD", icon: path.join(__dirname, "simge.png"), autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, "preload.js"), sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: true, additionalArguments: [`--scord-site=${SITE}`, `--scord-surum=${app.getVersion()}`] } });
  if (conf.buyuk && !process.argv.includes(HIDDEN)) win.maximize();
  const wc = win.webContents, stay = e => { if (originOf(e.url) !== SITE && !discordLogin(e.url)) { e.preventDefault(); openOutside(e.url); } };
  wc.on("will-navigate", stay); wc.on("will-redirect", e => { if (e.isMainFrame) stay(e); });
  wc.on("will-attach-webview", e => e.preventDefault());
  wc.setWindowOpenHandler(({ url }) => { openOutside(url); return { action: "deny" }; });
  wc.on("did-fail-load", (_, code, __, ___, main) => { if (main && code !== -3) wait(); }); // -3: yerine başka sayfa açıldı
  wc.on("did-navigate", (_, url, status) => { if (originOf(url) !== SITE) return; clearTimeout(retry); if (status >= 500) wait(); });
  wc.once("did-finish-load", () => wc.setZoomLevel(Number(conf.yakinlik) || 0));
  wc.on("did-start-navigation", d => { if (d.isMainFrame && !d.isSameDocument) globalShortcut.unregisterAll(); });
  wc.on("render-process-gone", () => { globalShortcut.unregisterAll(); open(); });
  wc.on("context-menu", (_, p) => { // sitenin kendi menüsü açıldıysa bu olay gelmez
    const items = p.dictionarySuggestions.map(w => ({ label: w, click: () => wc.replaceMisspelling(w) }));
    if (p.misspelledWord) items.push({ label: "Sözlüğe ekle", click: () => ses.addWordToSpellCheckerDictionary(p.misspelledWord) }, { type: "separator" });
    if (p.isEditable) items.push({ role: "cut", label: "Kes" }, { role: "copy", label: "Kopyala" }, { role: "paste", label: "Yapıştır" }, { role: "selectAll", label: "Tümünü seç" });
    else if (p.selectionText.trim()) items.push({ role: "copy", label: "Kopyala" });
    if (items.length) Menu.buildFromTemplate(items).popup({ window: win });
  });
  win.on("focus", () => win.flashFrame(false));
  win.on("close", e => {
    save({ pencere: win.getNormalBounds(), buyuk: win.isMaximized(), yakinlik: wc.getZoomLevel() });
    if (conf.tray && !quitting) { e.preventDefault(); win.hide(); }
  });
  win.on("closed", () => { win = null; clearTimeout(retry); });
  open();
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", show);
  app.on("before-quit", () => { quitting = true; });
  app.on("window-all-closed", () => app.quit());
  app.whenReady().then(() => {
    Menu.setApplicationMenu(Menu.buildFromTemplate([{ label: "SCORD", submenu: [
      { role: "reload", label: "Yenile" }, { role: "zoomIn", label: "Yakınlaştır", accelerator: "CommandOrControl+Plus" }, { role: "zoomIn", accelerator: "CommandOrControl+=", visible: false }, { role: "zoomOut", label: "Uzaklaştır" }, { role: "resetZoom", label: "Gerçek boyut" },
      { role: "togglefullscreen", label: "Tam ekran" }, { role: "toggleDevTools", label: "Geliştirici araçları" }, { type: "separator" }, { label: "Çık", click: () => app.quit() }] }]));
    tray = new Tray(nativeImage.createFromPath(path.join(__dirname, "simge.png")).resize({ width: 32 })); tray.setToolTip("SCORD"); tray.on("click", show); drawTray();
    create();
  });
}
