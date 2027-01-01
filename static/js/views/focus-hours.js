// "Odak saati" penceresi: süreli Rahatsız etme, izin verilen kişi ve sunucularla.
import * as api from "../api.js";
import { S, focusHour, pref, setPref, user } from "../store.js";
import { avatar, button, field, fill, h, icon, iconButton, modal, oops, segmented, serverIcon, timeOf, toast } from "../ui.js";
import { choose } from "./message.js";

const TIMES = [[25, "25 dk"], [50, "50 dk"], [60, "1 sa"], [120, "2 sa"], [240, "4 sa"], [0, "Saat seç"]];
const nameOf = k => k[0] === "s" ? S.servers.get(+k.slice(1))?.name : user(+k.slice(1)).username !== "?" && user(+k.slice(1)).name;

export function focusHours() {
  const on = focusHour(); let minutes = 50, allow = (on?.allow || pref("focusAllow")).filter(nameOf);
  const soon = new Date(Date.now() + 3600_000), clock = h("input.input", { type: "time", value: `${String(soon.getHours()).padStart(2, "0")}:${String(soon.getMinutes()).padStart(2, "0")}`, oninput: () => paint() }), until = field("Bitiş saati", clock); until.hidden = true;
  const note = h("p.muted", { role: "status" }), people = h("div.chips");
  const length = () => { if (minutes) return minutes; const [hh, mm] = clock.value.split(":").map(Number), at = new Date(); at.setHours(hh, mm, 0, 0); if (at <= Date.now()) at.setDate(at.getDate() + 1); return Math.round((at - Date.now()) / 60_000); };
  const paint = () => { const n = length(); note.textContent = n >= 5 ? `Bildirimler ve sesler ${timeOf(Date.now() + n * 60_000)} saatine kadar susar, sonra durumun kendiliğinden eski haline döner.` : "En az 5 dakika seç."; };
  const drawAllow = () => fill(people, allow.map(k => h("span.chip", null, k[0] === "s" ? icon("users", 14) : avatar(user(+k.slice(1)), 18), nameOf(k), iconButton("x", `${nameOf(k)} iznini kaldır`, () => { allow = allow.filter(x => x !== k); drawAllow(); }, { class: "small" }))),
    button(allow.length ? "Değiştir" : "Kişi ya da sunucu seç", async () => {
      const friends = [...S.relations].filter(([, r]) => r.kind === "friend").map(([id]) => user(id));
      const picked = await choose({ title: "Kimler haber verebilsin?", subtitle: "Bunlardan gelen mesaj, bahsetme ve aramalar odak saatinde de bildirilir.", label: "Tamam", max: 50, none: "Bu adla bir kişi ya da sunucu yok.", selected: allow,
        items: [...friends.map(u => ({ id: `u${u.id}`, name: u.name, hint: u.username, node: avatar(u, 32, { status: true }) })), ...[...S.servers.values()].map(s => ({ id: `s${s.id}`, name: s.name, hint: "Sunucu", node: serverIcon(s, 32) }))] });
      if (picked) { allow = picked; drawAllow(); }
    }, { kind: "small ghost", icon: "plus" }));
  drawAllow(); paint();
  const start = async () => {
    const n = length(); if (!(n >= 5)) { clock.focus(); return false; }
    try { await api.put("/me/focus", { minutes: n, allow }); } catch (e) { oops(e); return false; }
    setPref("focusAllow", allow); toast(`Odak saati ${timeOf(Date.now() + n * 60_000)} saatine kadar açık.`, { kind: "ok", ms: 3000 });
  };
  modal({ title: "Odak saati", subtitle: on ? `${timeOf(on.until)} saatine kadar açık. Yeni süre şu andan başlar.` : "Bir süre rahatsız edilme. Durumunda ne zamana kadar odaklandığın görünür.", size: "small", body: [Object.assign(segmented(TIMES, minutes, v => { minutes = +v; until.hidden = minutes > 0; paint(); if (!minutes) clock.focus(); }, "Süre"), { style: "flex-wrap: wrap" }), until, h("div.field", null, h("span.field-label", null, "Yine de haber verebilecekler"), people), note],
    actions: [on ? { label: "Odağı bitir", run: () => api.del("/me/focus").catch(oops) } : { label: "Vazgeç" }, { label: on ? "Süreyi yenile" : "Başlat", kind: "primary", icon: "moon-star", run: start }] });
}
