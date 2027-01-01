// Sunucu teması: yöneticinin önerdiği tema. Hiçbir üyeye kendiliğinden uygulanmaz; bir kez sorulur, sonra sunucu menüsünden açılıp kapanır.
import * as api from "../api.js";
import { S, channel, on, pref, setPref } from "../store.js";
import { field, fill, h, oops, select, toast } from "../ui.js";
import { CHARACTERS, PRESETS, THEMES, unpack } from "../theme.js";
import { loadCharacters } from "../look.js";

const current = () => S.route.serverId || channel(S.route.channelId)?.server_id;
/** Temanın adı; bu sürümün tanımadığı temada null. */
const nameOf = t => t && (t.id === "ozel" ? t.name || "Özel tema" : [...THEMES, ...PRESETS, ...CHARACTERS].find(x => x[0] === t.id)?.[1] || null);
export const answerServerTheme = (yes, id = current()) => setPref("serverThemes", { ...pref("serverThemes"), [id]: yes });

/** Sunucu menüsündeki satır; sunucunun teması yoksa null. */
export const serverThemeItem = s => nameOf(s.theme) && { label: "Sunucu temasını kullan", checked: !!pref("serverThemes")[s.id], run: () => {
  const yes = !pref("serverThemes")[s.id]; answerServerTheme(yes, s.id);
  toast(yes ? `${s.name} içindeyken ${nameOf(s.theme)} görünecek.` : "Bu sunucuda da kendi teman görünecek.", { kind: "ok" });
} };

on("route ready server_update", () => {
  const s = S.me && S.servers.get(current()), name = s && nameOf(s.theme); if (!name || s.id in pref("serverThemes")) return;
  answerServerTheme(false, s.id); // bir kez sorulur: yanıtlanmazsa kapalı kalır
  toast(`Yöneticiler ${name} temasını öneriyor. Yalnızca bu sunucudayken görünür.`, { title: `${s.name} için tema`, ms: 20_000, action: { label: "Kullan", run: () => answerServerTheme(true, s.id) } });
});

/** Sunucu ayarlarındaki seçim: hemen kaydedilir. */
export function serverThemeField(ctx, mini) {
  const box = h("div.srv-theme"), own = () => Object.entries(pref("themes"));
  const draw = () => {
    const t = ctx.server.theme, value = !t ? "" : t.id === "ozel" ? `ozel-${own().find(([, x]) => x.c === t.colors)?.[0] || "?"}` : t.id;
    const list = [["", "Yok"], ...CHARACTERS, ...THEMES, ...PRESETS, ...own().map(([id, x]) => [`ozel-${id}`, x.name])].map(([v, n]) => [v, n]);
    if (value === "ozel-?") list.push([value, t.name || "Özel tema"]);
    if (CHARACTERS.some(c => c[0] === t?.id)) loadCharacters();
    fill(box, field("Sunucu teması", select(list, value, async v => {
      const mine = v.startsWith("ozel-") && pref("themes")[v.slice(5)];
      try { const r = await api.put(`/servers/${ctx.id}/theme`, { theme: v ? mine ? { id: "ozel", name: mine.name, colors: mine.c } : { id: v } : null }); if (ctx.server) ctx.server.theme = r.theme; toast(r.theme ? "Sunucu teması kaydedildi." : "Sunucu teması kaldırıldı.", { kind: "ok", ms: 1800 }); } catch (e) { oops(e); }
      draw();
    }), "Her üyeye bir kez sorulur, kabul edenler yalnızca bu sunucudayken görür."), t && nameOf(t) && mini(t.id, t.id === "ozel" ? unpack(t.colors) : undefined));
  };
  draw(); ctx.on("server_update server_refresh", draw);
  return box;
}
