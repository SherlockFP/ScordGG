// Siteye verilen tek köprü. Yalıtılmış dünyada çalışır: sayfa buradaki kullanıcı dokunuşu denetimini değiştiremez.
const { contextBridge, ipcRenderer } = require("electron");

if (location.origin === process.argv.find(a => a.startsWith("--scord-site="))?.slice(13)) {
  const touched = () => navigator.userActivation.isActive, call = (name, ...args) => ipcRenderer.invoke(`scord:${name}`, ...args);
  let listed = 0;
  contextBridge.exposeInMainWorld("scordDesktop", {
    version: process.argv.find(a => a.startsWith("--scord-surum="))?.slice(14), platform: process.platform,
    /** Ekranlar ve pencereler. İlk istek tıklama ister; seçici açık kaldıkça art arda yenilenebilir. */
    async sources() {
      if (!touched() && Date.now() - listed > 10_000) throw new Error("Önce bir düğmeye bas.");
      const list = await call("sources"); listed = Date.now(); return list;
    },
    /** Sıradaki getDisplayMedia bu kaynağı alır → kaynak hâlâ açık mı */
    choose: (id, sound) => touched() ? call("choose", id, sound) : Promise.reject(new Error("Önce bir düğmeye bas.")),
    /** {mute, deaf} → SCORD arkadayken de dinlenir; {} bırakır. Alınamayanların listesi döner. */
    hotkeys: keys => call("hotkeys", keys),
    onHotkey: fn => { ipcRenderer.on("scord:hotkey", (_, id) => fn(id)); },
    badge: n => call("badge", n),
    show: () => call("show"),
    /** {tray, autostart}; yalnızca verilen değişir, son durum döner. */
    settings: change => call("settings", change),
  });
}
