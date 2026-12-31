// Sohbete ya da sunucuya özel bildirim düzeyi: menü ve ayarlardaki liste aynı seçenekleri kullanır.
import { S, channel, ownLevel, setLevel } from "../store.js";
import { menu } from "../ui.js";

export const LEVEL_ICON = { all: "bell", mentions: "at-sign", none: "bell-off" };
/** [[düzey ya da "" (kendi seçimi yok), etiket]] */
export function levels(id) {
  const c = !S.servers.has(id) && channel(id), base = [["all", "Bütün mesajlar"], ["mentions", "Yalnızca bahsetmeler"], ["none", "Hiçbiri"]];
  return c?.server_id ? [["", "Sunucunun ayarı"], ...base] : base;
}
/** Seçili değer; varsayılanı seçmek kaydı siler. */
const standard = id => S.servers.has(id) ? "mentions" : channel(id)?.server_id ? "" : "all";
export const levelValue = id => ownLevel(id) || standard(id);
export const pickLevel = (id, v) => setLevel(id, v === standard(id) ? null : v);
export function levelMenu(anchor, id) {
  menu(anchor, [{ title: S.servers.has(id) ? "Sunucu bildirimleri" : "Bildirimler" }, ...levels(id).map(([v, label]) => ({ label, icon: LEVEL_ICON[v] || "undo-2", checked: levelValue(id) === v, run: () => pickLevel(id, v) }))]);
}
