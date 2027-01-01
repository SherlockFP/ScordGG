// Eklentilerin çekirdekle buluştuğu yer: hangisi açık ve hangi ana takılıyor. Arayüzsüzdür, ilk açılışta iner.
import { S, display, pref, setPref } from "./store.js";

/** Hiç dokunmamış kişide açık olanlar ve "Sade" hazır seçimi. scord/eklentiler.py SADE ile aynı. */
export const SADE = ["iliskiHaber", "silinenIz", "yaziyor", "rolRenkleri", "mesajKarti", "hizliYanit"];
export const acik = id => { const e = pref("eklenti"); return e ? !!e[id] : SADE.includes(id); };
export const ac = (id, on) => setPref("eklenti", { ...(pref("eklenti") || Object.fromEntries(SADE.map(k => [k, true]))), [id]: on });
/** Eklentinin kendi seçenekleri: words [..], rules [[eski, yeni]], css "..." */
export const ayar = (key, fallback) => pref("eklentiAyar")[key] ?? fallback;
export const setAyar = (key, value) => setPref("eklentiAyar", { ...pref("eklentiAyar"), [key]: value });

/** send(metin) → metin · menu(m, el) → menü satırları · content(el) içerik çizildi · reactions(el) tepkiler çizildi */
export const hooks = { send: new Set(), menu: new Set(), content: new Set(), reactions: new Set() };
/** Takar; söken işlevi döndürür. */
export const hook = (name, fn) => { hooks[name].add(fn); return () => hooks[name].delete(fn); };

/** Rol rengi her yerde: h() için stil. Kapalıyken ya da renksizken boştur. */
export const tint = (userId, serverId) => { const color = userId && serverId && acik("rolRenkleri") && S.users.has(userId) && display({ id: userId }, serverId).color; return color ? { color } : {}; };
