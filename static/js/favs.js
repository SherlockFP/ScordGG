// Favoriler: kanal ("k<id>") ve kişiler ("u<id>") listelerin başında durur. Hesapla birlikte gezer.
import { pref, setPref } from "./store.js";
import { toast } from "./ui.js";

const MAX = 50;
export const isFav = key => pref("favs").includes(key);
export function toggleFav(key) {
  const list = pref("favs");
  if (!isFav(key) && list.length >= MAX) return toast(`En fazla ${MAX} favori ekleyebilirsin.`, { kind: "error" });
  setPref("favs", isFav(key) ? list.filter(k => k !== key) : [...list, key]);
}
/** Menü satırı. */
export const favItem = key => ({ label: isFav(key) ? "Favorilerden çıkar" : "Favorilere ekle", icon: isFav(key) ? "star-off" : "star", run: () => toggleFav(key) });
/** Favori GIF'ler: yalnızca adres saklanır. */
export function toggleGif(url) {
  const list = pref("gifFavs"), has = list.includes(url);
  if (!has && list.length >= MAX) return toast(`En fazla ${MAX} GIF saklayabilirsin.`, { kind: "error" });
  setPref("gifFavs", has ? list.filter(u => u !== url) : [url, ...list]); toast(has ? "GIF favorilerden çıktı." : "GIF favorilere eklendi. İfade penceresindeki GIF sekmesinde.", { kind: "ok", ms: 2500 });
}
