// Adres çubuğu tabanlı yönlendirme (#/...). Görünümler registerView ile kendini tanıtır.
import { S, emit } from "./store.js";

const views = new Map();
/** render(el, route) → temizlik fonksiyonu (ya da hiç). Aynı görünümde yalnızca parametre değişirse de yeniden çağrılır. */
export const registerView = (name, render) => views.set(name, render);
export const getView = name => views.get(name);

const decode = s => { try { return decodeURIComponent(s); } catch { return s; } }; // eksik kopyalanmış adres uygulamayı kilitlemesin
// Görünüm → adres eşlemesi
export function parse(hash = location.hash) {
  const [a, b, c] = hash.replace(/^#\/?/, "").split("/").map(decode);
  if (a === "k") return { name: "channel", channelId: +b, messageId: c ? +c : null };
  if (a === "s") return { name: { etkinlikler: "events", siralama: "leaderboard" }[c] || "server", serverId: +b };
  if (a === "davet") return { name: "invite", code: b };
  if (a === "arkadaslar") return { name: "friends", tab: b };
  if (a === "ekle") return { name: "add-friend", username: b };
  if (a === "kaydedilenler") return { name: "saved", tab: b };
  if (a === "akis") return { name: "feed", tab: b, tag: c };
  if (a === "gonderi") return { name: "feed", postId: +b };
  if (["gorevler", "koleksiyon", "yilim"].includes(a)) return { name: "quests", tab: a };
  return { name: { kesfet: "discover", bildirimler: "inbox", kelime: "word", mesajlar: "dms", sen: "me" }[a] || (a ? "lost" : "home") };
}
export const go = path => { if (location.hash === `#/${path}`) emit("route", (S.route = parse())); else if (history.state?.sokak) location.replace(`#/${path}`); else location.hash = `#/${path}`; }; // açık sokağın geçmiş kaydı yeni yerle değişir: Geri tek adımda önceki odaya döner
export const goChannel = (id, messageId) => go(`k/${id}${messageId ? `/${messageId}` : ""}`);
addEventListener("hashchange", () => { S.route = parse(); emit("route", S.route); });
