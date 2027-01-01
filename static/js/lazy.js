// Ağır pencere ve sayfalar ilk açılışta indirilmez: buradaki kısa işlevler onları gerektiğinde yükler, boş kalınca da arkadan hazırlar.
import { on } from "./store.js";
import { button, empty, fill, oops, spinner } from "./ui.js";
import { getView, registerView } from "./router.js";

const settings = () => import("./views/settings.js"), server = () => import("./views/server-settings.js"), catchup = () => import("./views/catchup.js"), image = () => import("./views/image-edit.js"), hours = () => import("./views/focus-hours.js"), reports = () => import("./views/moderation.js"), stories = () => import("./views/stories.js"), feed = () => import("./views/feed.js"),
  discover = () => import("./views/discover.js"), events = () => import("./views/events.js"), leaderboard = () => import("./views/leaderboard.js"), word = () => import("./views/word.js"), quests = () => import("./views/quests.js"), effects = () => import("./effects.js"), mascot = () => import("./mascot.js");
/** Satranç, tavla ve turnuva kartları (views/games.js). */
export const tables = () => import("./views/tables.js");
const call = (load, name) => (...args) => load().then(m => m[name](...args)).catch(oops);

export const openSettings = call(settings, "openSettings"), statusModal = call(settings, "statusModal"), setTheme = call(settings, "setTheme");
export const openServerSettings = call(server, "openServerSettings"), createServerFlow = call(server, "createServerFlow"), inviteModal = call(server, "inviteModal"), createChannelModal = call(server, "createChannelModal"), channelSettings = call(server, "channelSettings"), enterServer = call(() => import("./views/server-modals.js"), "enterServer");
export const reportModal = call(reports, "reportModal"), warnModal = call(reports, "warnModal"), openStory = call(stories, "openStory");
export const openCatchup = call(catchup, "openCatchup"), editImage = call(image, "editImage"), focusHours = call(hours, "focusHours");
export const bridgePop = call(() => import("./views/discord.js"), "bridgePop");
export const loadFeed = feed, playEffect = call(effects, "play");

// Biten görevin haberi
on("quests", d => d.fresh.length && quests().then(m => m.celebrate(d)).catch(console.warn));

/** Dosyası gelince kendini aynı adla kaydeden görünüm; ondan sonra buraya uğranmaz. */
function later(names, load) {
  for (const name of names) registerView(name, (el, route) => {
    let clean, gone = false; const wait = setTimeout(() => fill(el, spinner()), 150);
    const run = () => load().then(() => { if (gone) return; clearTimeout(wait); fill(el); clean = getView(name)(el, route); })
      .catch(e => { clearTimeout(wait); if (!gone) fill(el, empty(null, "Sayfa açılamadı", e.message, button("Tekrar dene", () => location.reload(), { icon: "refresh-cw" }))); });
    run();
    return () => { gone = true; clearTimeout(wait); clean?.(); };
  });
}
later(["feed"], feed); later(["discover", "invite", "server"], discover); later(["events"], events); later(["leaderboard"], leaderboard); later(["word"], word); later(["quests"], quests); later(["lost"], mascot);

// İlk sayfa çizildikten sonra, tarayıcı boştayken birer birer: ilk tıklama da beklemez.
const idle = window.requestIdleCallback || (fn => setTimeout(fn, 300));
const off = on("ready", () => {
  off(); if (navigator.connection?.saveData) return;
  const queue = [settings, server, feed, discover, reports, events, leaderboard, word, mascot, effects], next = () => queue.length && idle(() => queue.shift()().catch(() => {}).then(next), { timeout: 5000 });
  setTimeout(next, 2500);
});
