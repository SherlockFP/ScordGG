// Ses panosu: 12 hazır efekt, sunucunun ve kişinin yüklediği sesler. Düzeyler yalnızca dinleyende geçerlidir.
import * as api from "../api.js";
import { PERM, S, can, channel, on, pref, setPref } from "../store.js";
import { send } from "../socket.js";
import { still } from "../motion.js";
import { add, busy, button, confirmBox, field, fill, h, icon, iconButton, modal, oops, pickFile, popover, range, segmented, spinner, toast, toggle } from "../ui.js";
import { SOUNDBOARD, playSound, soundLevel } from "../sfx.js";
import { V } from "./engine.js";
import { above } from "./watch.js";

const MAX_BYTES = 1024 * 1024, MAX_SECONDS = 10, ACCEPT = "audio/*,.mp3,.ogg,.wav,.m4a,.flac,.opus";
export const loadSounds = serverId => api.get("/sounds", { server_id: serverId });

/** Dosya seçtirir, süresini ölçer, adını sorar, yükler. serverId null ise kişisel; choose: ikisi arasında sor. */
export async function addSound(serverId, { choose = false } = {}) {
  const file = await pickFile(ACCEPT); if (!file) return;
  if (file.size > MAX_BYTES) throw new Error("Ses dosyası en fazla 1 MB olabilir. Daha kısa ya da mp3 biçiminde bir dosya dene.");
  const { ac } = await import("./ctx.js"), buffer = await ac().decodeAudioData(await file.arrayBuffer()).catch(() => { throw new Error("Bu ses dosyası açılamadı. mp3, ogg, wav ya da m4a dene."); });
  if (buffer.duration > MAX_SECONDS + .3) throw new Error(`Ses en fazla ${MAX_SECONDS} saniye olabilir, seçtiğin ${Math.round(buffer.duration)} saniye sürüyor.`);
  let scope = serverId ? "server" : "me";
  const name = h("input.input", { value: file.name.replace(/\.\w+$/, "").replace(/[_-]+/g, " ").slice(0, 24), maxLength: 24 }), url = URL.createObjectURL(file), audio = new Audio(url);
  const m = modal({ title: "Ses ekle", subtitle: `${buffer.duration.toFixed(1).replace(".", ",")} saniye`, size: "small", onclose: () => { audio.pause(); URL.revokeObjectURL(url); },
    body: [field("Adı", name), button("Dinle", () => { audio.currentTime = 0; audio.volume = Math.min(1, pref("soundVolume") / 100); audio.play().catch(oops); }, { icon: "play" }),
      choose && serverId ? h("div.field", null, h("span.field-label", null, "Kim çalabilir?"), segmented([["server", "Sunucudaki herkes"], ["me", "Yalnızca ben"]], scope, v => { scope = v; }, "Kim çalabilir?")) : null],
    actions: [{ label: "Vazgeç" }, { label: "Ekle", kind: "primary", run: async () => {
      if (!name.value.trim()) { name.focus(); return false; }
      const up = await api.upload(file.type.startsWith("audio/") ? file : new File([file], file.name, { type: "audio/mpeg" }));
      await api.post("/sounds", { name: name.value, url: up.url, length: buffer.duration, server_id: scope === "server" ? serverId : null });
      toast("Ses eklendi.", { kind: "ok" });
    } }] });
  name.focus(); name.select(); return m;
}
const setLevel = (id, v) => { const { [id]: _, ...rest } = pref("soundLevels"); setPref("soundLevels", v === 100 ? rest : { ...rest, [id]: v }); };
/** Sesin satırı: dinle, bendeki düzeyi, sil. */
export function soundRow(s, { editable = false } = {}) {
  const id = s.url ? `c${s.id}` : s.id, name = s.name || s.label;
  return h("div.snd-row", null, iconButton("play", `${name}: yalnızca bende dinle`, () => playSound(id, s.url).catch(oops), { class: "small" }), range(name, soundLevel(id), { oninput: v => setLevel(id, v) }),
    editable && iconButton("trash-2", `${name} sesini sil`, async () => { if (await confirmBox({ title: `${name} silinsin mi?`, body: "Ses panosundan kalkar, kimse çalamaz.", label: "Sil", danger: true })) api.del(`/sounds/${s.id}`).catch(oops); }, { class: "small" }));
}

/** Panoyu açar. */
export function soundboard(anchor) {
  const sid = channel(V.channelId)?.server_id || null, manage = !!sid && can(sid, PERM.MANAGE_SERVER), box = h("div.snd-lists"); let own = null, levels = false;
  const play = (s, id) => h("button.sfx", { type: "button", class: soundLevel(id) ? "" : "hushed", "data-sound": id, onclick: e => { e.currentTarget.animate?.([{ scale: .9 }, { scale: 1 }], { duration: still() ? 0 : 260, easing: "ease-out" }); send("sound", { sound: id }); } }, icon(soundLevel(id) ? s.icon || "music" : "volume-x", 20), h("span.ellipsis", null, s.label || s.name));
  const group = (title, list, editable) => list.length ? h("section", null, h("h4", null, title), levels ? list.map(s => soundRow(s, { editable })) : h("div.sound-grid", null, list.map(s => play(s, s.url ? `c${s.id}` : s.id)))) : null;
  const draw = () => {
    const allowed = S.servers.get(sid)?.voice_rules?.own_sounds !== false;
    fill(box, levels && range("Bütün efektler", pref("boardVolume"), { oninput: v => setPref("boardVolume", v) }), own?.error ? h("p.muted", null, own.error) : own ? [group("Bu sunucunun sesleri", own.server, manage), allowed ? group("Senin seslerin", own.mine, true) : own.mine.length ? h("p.muted", null, "Bu sunucuda kişisel sesler kapalı.") : null] : spinner(), group("Hazır sesler", SOUNDBOARD));
  };
  const load = () => loadSounds(sid).then(d => { own = d; draw(); }, e => { own = { error: e.message }; draw(); });
  const tune = iconButton("sliders-horizontal", "Bendeki düzeyler", () => { levels = !levels; tune.setAttribute("aria-pressed", String(levels)); hint.textContent = levels ? "Bu düzeyler yalnızca sende geçerli. Sıfır, o sesi sende susturur." : "Odadaki herkes duyar."; draw(); }, { class: "small", "aria-pressed": "false" }), hint = h("p.muted", null, "Odadaki herkes duyar.");
  draw(); load();
  const p = popover(anchor, h("div.soundboard", null, h("header", null, h("h3", null, "Ses efektleri"), tune, iconButton("upload", "Ses yükle", busy(async () => { p.close(); await addSound(manage ? sid : null, { choose: manage }); }), { class: "small" })), hint, box), { side: "top", onclose: on("sounds", load) });
  above(p.el, anchor); // içerik sonradan gelip büyüse de düğmeleri örtmesin
}

/** Sunucu ayarlarındaki "Ses" bölümü: kurallar ve sunucunun sesleri. */
export function serverSounds(ctx) {
  const rules = h("section.stat-card"), list = h("section.stat-card"), manage = can(ctx.id, PERM.MANAGE_SERVER); let all = null;
  const set = (key, v) => api.put(`/servers/${ctx.id}/voice-rules`, { ...ctx.server.voice_rules, [key]: v }).catch(e => { oops(e); drawRules(); });
  const drawRules = () => fill(rules, h("h3", null, "Kurallar"), toggle("\"Ne dedi?\" kullanılabilsin", ctx.server.voice_rules.replay, v => set("replay", v), "Üyeler son 15 saniyeyi kendi belleğinde tutup yeniden dinleyebilir, odadakiler bunu görür. Kapatırsan açık olanlar hemen söner."),
    toggle("Kişisel sesler çalınabilsin", ctx.server.voice_rules.own_sounds, v => set("own_sounds", v), "Kapalıysa yalnızca hazır sesler ve sunucunun sesleri çalar."));
  const drawList = () => fill(list, h("h3", null, "Sunucunun sesleri"), h("p", null, "En fazla 50 ses, her biri 10 saniye ve 1 MB. Düzeyler yalnızca sende geçerlidir."), all ? all.length ? all.map(s => soundRow(s, { editable: manage })) : h("p.muted", null, "Henüz ses eklenmemiş.") : spinner(), manage && button("Ses ekle", busy(() => addSound(ctx.id)), { icon: "upload" }));
  const load = () => loadSounds(ctx.id).then(d => { all = d.server; drawList(); }).catch(oops);
  add(ctx.el, rules, list); drawRules(); drawList(); load();
  ctx.on("server_update server_refresh", drawRules); ctx.on("sounds", load);
}
