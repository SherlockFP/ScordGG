// Tema düzenleyici, kodla paylaşma ve sohbetteki tema kartı.
import { S, pref, setPref } from "../store.js";
import { button, copy, field, fill, h, icon, iconButton, menu, modal, oops, promptBox, toast } from "../ui.js";
import { CHARACTERS, PARTS, cleanName, decode, encode, pack, problems, repair, surprise, unpack } from "../theme.js";
import { activeTheme, allThemes, colorsOf, keepsAccent, loadCharacters, paintTheme, serverTheme, tryColors } from "../look.js";
import { goChannel } from "../router.js";
import { answerServerTheme } from "./server-theme.js";
import { chatItems, choose } from "./message.js";
import { sendMessage } from "./composer.js";

const LIMIT = 24; // tercihlerin tamamı 32 KB sınırına takılmasın
/** Temanın küçük resmi. colors verilmezse kimlikten bulunur. */
export const miniTheme = (id, colors) => paintTheme(h("div.mini", { "aria-hidden": "true" }, h("i.m-rail", null, h("i"), h("i"), h("i")), h("i.m-side", null, h("i"), h("i.on"), h("i"), h("i")), h("i.m-main", null, h("i.m-row", null, h("i"), h("i")), h("i.m-row", null, h("i"), h("i")), h("i.m-row", null, h("i"), h("i")), h("i.m-box", null, h("i")))), id, colors);

/** Temayı seçer: otomatik geçiş ve ayrı seçilmiş vurgu rengi temanın önüne geçmesin diye kapanır. */
export function useTheme(id) {
  if (pref("themeAuto") !== "kapali") { setPref("themeAuto", "kapali"); toast("Otomatik tema kapandı."); }
  if (serverTheme() && serverTheme() !== id) { answerServerTheme(false); toast("Bu sunucunun teması senin için kapandı. Sunucu menüsünden yeniden açabilirsin."); }
  if (!keepsAccent(id) && pref("accent")) setPref("accent", "");
  setPref("theme", id);
}
/** Kendi temalarıma ekler → tema kimliği; yer yoksa null. */
function store(name, colors, key) {
  const all = pref("themes"), twin = !key && Object.entries(all).find(([, t]) => t.c === pack(colors));
  if (twin) return `ozel-${twin[0]}`;
  if (!key && Object.keys(all).length >= LIMIT) { toast(`En çok ${LIMIT} tema kaydedebilirsin. Önce kullanmadığın birini sil.`, { kind: "error" }); return null; }
  key ||= Date.now().toString(36);
  setPref("themes", { ...all, [key]: { name: cleanName(name), c: pack(colors) } });
  return `ozel-${key}`;
}
export function removeTheme(id) {
  const key = id.slice(5), { [key]: old, ...rest } = pref("themes"); if (!old) return;
  const used = Object.fromEntries([["theme", "klasik"], ["themeDay", "gun"], ["themeNight", "klasik"]].filter(([k]) => pref(k) === id));
  for (const [k, v] of Object.entries(used)) setPref(k, v);
  setPref("themes", rest);
  toast(`${old.name} silindi.`, { action: { label: "Geri al", run: () => { setPref("themes", { ...pref("themes"), [key]: old }); for (const k of Object.keys(used)) setPref(k, id); } } });
}

// css değişkeni oklch olabilir; tarayıcıya bir nokta boyatıp onaltılığa çeviririz
function computed() {
  const g = h("canvas", { width: 1, height: 1 }).getContext("2d", { willReadFrequently: true }), css = getComputedStyle(document.documentElement);
  const read = v => { g.fillStyle = css.getPropertyValue(v); g.fillRect(0, 0, 1, 1); return "#" + [...g.getImageData(0, 0, 1, 1).data].slice(0, 3).map(x => x.toString(16).padStart(2, "0")).join(""); };
  return { bg: read("--bg"), side: read("--bg-side"), main: read("--bg-main"), raise: read("--bg-raise"), text: read("--text"), soft: read("--text-3"), accent: read("--accent") };
}

/** Tema düzenleyici. id: düzenlenecek kendi temam; verilmezse o anki görünümden yeni tema başlar. */
export function themeEditor(id = null) {
  const saved = id && pref("themes")[id.slice(5)], first = saved ? unpack(saved.c) : computed();
  let c = { ...first }, done = false;
  const past = []; // geri alma
  const name = h("input.input", { value: saved?.name || `${S.me.name.slice(0, 16)} teması`, maxLength: 24, "aria-label": "Tema adı" });
  const warn = h("div.studio-warn", { role: "status" }), inputs = {};
  const paint = () => {
    tryColors(c);
    for (const [k] of PARTS) { inputs[k].pick.value = c[k]; if (document.activeElement !== inputs[k].hex) inputs[k].hex.value = c[k]; }
    const list = problems(c);
    warn.className = `studio-warn ${list.length ? "bad" : "good"}`;
    fill(warn, icon(list.length ? "triangle-alert" : "circle-check", 18), h("div.grow", null, list.length ? list.map(t => h("p", null, t)) : h("p", null, "Bütün yazılar rahat okunuyor.")), list.length > 0 && button("Düzelt", () => change(repair(c)), { kind: "small" }));
    undo.disabled = !past.length;
  };
  /** burst: aynı kaydırıcı ya da renk penceresi hareketinin parçaları tek adımda geri alınır */
  let burst = "", timer; const change = (next, tag = "") => { if (!tag || tag !== burst) past.push(c); burst = tag; clearTimeout(timer); timer = setTimeout(() => { burst = ""; }, 700); c = { ...next }; paint(); };
  const rows = PARTS.map(([k, label, hint]) => {
    const pick = h("input", { type: "color", "aria-label": `${label} rengi`, oninput: e => change({ ...c, [k]: e.target.value }, k) });
    const hex = h("input.input", { maxLength: 7, spellcheck: false, "aria-label": `${label} renk kodu`, oninput: () => { const v = hex.value.trim().replace(/^#?/, "#"); if (/^#[0-9a-f]{6}$/i.test(v)) change({ ...c, [k]: v.toLowerCase() }, k); }, onblur: () => { hex.value = c[k]; } });
    inputs[k] = { pick, hex };
    return h("div.studio-row", null, h("label.studio-pick", null, pick), h("div.grow", null, h("b", null, label), h("small", null, hint)), hex);
  });
  const undo = button("Geri al", () => { if (past.length) { c = past.pop(); burst = ""; paint(); } }, { icon: "undo-2", kind: "small" });
  const sample = h("div.studio-sample", { "aria-hidden": "true", inert: true },
    h("div.ss-side", null, h("small", null, "Yazı kanalları"), h("span.side-link.active", null, icon("hash", 16), "genel"), h("span.side-link", null, icon("hash", 16), "oyun"), h("span.side-link.unread", null, icon("volume-2", 16), "Lobi", h("span.badge", null, "3"))),
    h("div.ss-main", null, h("p", null, h("b", null, "Ayşe "), h("small", null, "21.04")), h("p", null, "Bu akşam oyun var mı? ", h("span.mention", null, "@sen")), h("p", null, "Kurallar için ", h("a", null, "buraya bak"), "."),
      h("div.row", null, h("span.btn.small.primary", null, "Katıl"), h("span.btn.small", null, "Sonra"), h("input.switch", { type: "checkbox", checked: true, tabIndex: -1 })), h("div.composer-box", null, h("small", null, "#genel kanalına yaz"))));
  const keep = () => {
    const made = store(name.value, c, id?.slice(5)); if (!made) return false;
    done = true; tryColors(null); useTheme(made); toast(id ? "Tema güncellendi." : "Tema kaydedildi.", { kind: "ok", ms: 2200 });
  };
  modal({ title: id ? "Temayı düzenle" : "Tema stüdyosu", subtitle: "Değişiklikler kaydetmeden önce bütün uygulamada görünür.", size: "large studio",
    body: [h("div.studio-top", null, field("Ad", name), h("div.row", null, undo, button("Şaşırt", () => change(surprise()), { icon: "shuffle", kind: "small" }), button("Kodla doldur", async () => { const t = await askCode(); if (t) { if (!saved) name.value = t.name; change(t.colors); } }, { icon: "copy", kind: "small" }))),
      h("div.studio-grid", null, h("div.studio-rows", null, rows), h("div.col", null, sample, warn))],
    actions: [{ label: "Vazgeç" }, { label: "Kaydet ve kullan", kind: "primary", run: keep }], onclose: () => { clearTimeout(timer); if (!done) tryColors(null); } });
  paint();
}

/** Tema kodu sorar → {name, colors} ya da null. */
export async function askCode() {
  const text = await promptBox({ title: "Tema kodu", body: "Arkadaşının gönderdiği kodu yapıştır.", placeholder: "<tema:Ad:...>", max: 400, ok: "Kullan" }); if (text === null) return null;
  const t = decode(text); if (!t) toast("Bu bir tema kodu değil. Kod <tema: ile başlar.", { kind: "error" });
  return t;
}
export async function importTheme() { const t = await askCode(), id = t && store(t.name, t.colors); if (id) { useTheme(id); toast(`${t.name} eklendi.`, { kind: "ok" }); } }

export function shareTheme(anchor, id) {
  const colors = colorsOf(id) || computed(), name = allThemes().find(t => t[0] === id)?.[1] || "Tema", code = encode(name, colors);
  menu(anchor, [{ label: "Sohbete gönder", icon: "send", run: async () => {
    const to = await choose({ title: `${name} temasını gönder`, subtitle: "Alanlar tek dokunuşla kullanabilir.", items: chatItems(), label: "Gönder", max: 5, none: "Bu adla bir sohbet yok." }); if (!to) return;
    try { await Promise.all(to.map(c => sendMessage(c, { content: code, attachments: [] }, true))); toast("Tema gönderildi.", { kind: "ok", action: to.length === 1 && to[0] !== S.route.channelId ? { label: "Git", run: () => goChannel(to[0]) } : null }); } catch (e) { oops(e); }
  } }, { label: "Kodu kopyala", icon: "copy", run: () => copy(code, "Tema kodu kopyalandı") }]);
}

/** Sohbete gelen tema. */
export function themeCard(name, packed) {
  const colors = unpack(packed), char = CHARACTERS.find(c => pack(c[3]) === packed.toLowerCase())?.[0]; // karakterli tema herkeste var: kod yalnızca renklerini taşır, biçimiyle birlikte açılır
  if (char) loadCharacters();
  const apply = button("Kullan", () => {
    const before = [pref("theme"), pref("themeAuto"), pref("accent")], id = char || store(name, colors); if (!id || id === activeTheme()) return id && toast("Bu temayı zaten kullanıyorsun.");
    useTheme(id); toast(`${name} uygulandı.`, { kind: "ok", action: { label: "Geri al", run: () => ["theme", "themeAuto", "accent"].forEach((k, i) => setPref(k, before[i])) } });
  }, { kind: "small primary", icon: "palette" });
  return h("div.theme-card", null, char ? miniTheme(char) : miniTheme(null, colors), h("div", null, h("b.ellipsis", null, name), h("small", null, "SCORD teması"), h("div.row", null, apply, iconButton("copy", "Kodu kopyala", () => copy(encode(name, colors), "Tema kodu kopyalandı"), { class: "small" }))));
}
