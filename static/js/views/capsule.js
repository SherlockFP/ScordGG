// Zaman kapsülü: mühürleme penceresi ve sohbetteki kart. İçerik açılma anına dek sunucudan hiç gelmez.
import * as api from "../api.js";
import { PERM, S, can, channel, channelName } from "../store.js";
import { button, busy, confirmBox, field, fill, fullTime, h, icon, iconButton, modal, oops, pickFile, toast } from "../ui.js";
import { confetti } from "../art.js";
import { animate } from "../motion.js";
import { localInput } from "../when.js";
import { timeLeft } from "./message.js";

const SEEN = "scord_capsules"; // bu cihazda açılışı izlenenler; en yeni 300 tane
const seen = () => { try { return JSON.parse(localStorage.getItem(SEEN)) || []; } catch { return []; } };

export function card(el, m, fresh) {
  let box = null, state = "";
  const now = () => !m.meta.opened ? "sealed" : seen().includes(m.id) ? "open" : "ready";
  function draw(first) {
    const next = now(), mine = m.author.id === S.me.id; if (next === state) return;
    const was = state; state = next;
    const row = el.closest(".msg"); row?.classList.toggle("cap-open", next === "open");
    if (next === "open") return fill(el, h("p.cap-note", null, icon("hourglass", 14), `Zaman kapsülü, ${fullTime(m.created_at)} tarihinde mühürlendi`));
    const clock = h("b.poll-clock"); clock.tick = () => { const left = m.meta.open_at - Date.now(); clock.textContent = left > 0 ? `${timeLeft(m.meta.open_at)} sonra açılacak` : "Açılıyor…"; }; clock.tick();
    box = h("section.cap-card", { class: next, "aria-label": "Zaman kapsülü" }, h("div.cap-art", { "aria-hidden": "true" }, h("i.cap-glow"), h("i.cap-top"), h("i.cap-bottom"), h("span.cap-seal", null, icon(next === "ready" ? "sparkles" : "hourglass", 20))),
      h("div.cap-text", null, next === "ready" ? [h("b", null, "Kapsülün zamanı geldi"), h("small", null, `${fullTime(m.created_at)} tarihinde mühürlendi`), button("Kapsülü aç", open, { kind: "primary small", icon: "sparkles" })]
        : [clock, h("small", null, fullTime(m.meta.open_at)), h("small", null, mine ? "İçindekini o ana kadar sen de göremezsin." : "İçinde ne olduğunu kimse göremez."), mine && button("Vazgeç ve sil", busy(cancel), { kind: "small ghost" })]));
    fill(el, box);
    if (first && fresh && next === "sealed") animate(box.querySelector(".cap-seal"), [{ transform: "scale(2.6) rotate(-25deg)", opacity: 0 }, { transform: "scale(.9)", opacity: 1, offset: .6 }, { transform: "none" }], { duration: 520 });
    if (was === "sealed") animate(box, [{ transform: "none" }, { transform: "rotate(-1.5deg)" }, { transform: "rotate(1.5deg)" }, { transform: "rotate(-1deg)" }, { transform: "none" }], { duration: 500 });
  }
  async function cancel() {
    if (await confirmBox({ title: "Kapsülden vazgeçilsin mi?", body: "Kart ve içindekiler silinir, kimse ne yazdığını görmez.", label: "Sil", danger: true })) await api.del(`/capsules/${m.id}`);
  }
  function open() {
    localStorage.setItem(SEEN, JSON.stringify([...seen().filter(i => i !== m.id), m.id].slice(-300)));
    const part = (cls, to) => animate(box.querySelector(cls), [{ transform: "none" }, { transform: to[0], offset: .35 }, { transform: to[1], opacity: 0 }], { duration: 900, easing: "ease-in-out", fill: "forwards" });
    const a = part(".cap-top", ["translateX(-4px) rotate(-3deg)", "translate(-46px, -22px) rotate(-38deg)"]);
    part(".cap-bottom", ["translateX(4px) rotate(3deg)", "translate(46px, 22px) rotate(38deg)"]); part(".cap-seal", ["scale(1.25)", "scale(2.4)"]);
    animate(box.querySelector(".cap-glow"), [{ transform: "scale(.2)", opacity: 0 }, { transform: "scale(1)", opacity: 1, offset: .5 }, { transform: "scale(2.6)", opacity: 0 }], { duration: 1000 });
    const show = () => { draw(); const row = el.closest(".msg"), inside = row?.querySelector(".msg-content"); confetti(row || el); if (inside) animate(inside, [{ opacity: 0, transform: "translateY(14px) scale(.96)" }, {}], { duration: 420 }); row?.focus({ preventScroll: true }); };
    if (a) setTimeout(show, 760); else show();
  }
  el.update = next => { m = next; draw(); };
  draw(true);
}

export function capsuleModal(channelId, want = "") {
  const ch = channel(channelId), text = h("textarea.input", { value: want, rows: 5, maxLength: 4000, placeholder: "Bir yıl sonraki bize not…", "aria-label": "Kapsülün içine" }), tray = h("div.cap-tray"), pics = [];
  const at = (add, h_ = 9) => { const d = new Date(); add(d); if (h_ !== null) d.setHours(h_, 0, 0, 0); return +d; };
  const presets = [["Bir saat sonra", () => at(d => d.setHours(d.getHours() + 1), null)], ["Yarın sabah", () => at(d => d.setDate(d.getDate() + 1))], ["Bir hafta", () => at(d => d.setDate(d.getDate() + 7), 20)], ["Bir ay", () => at(d => d.setMonth(d.getMonth() + 1), 20)], ["Yılbaşı gecesi", () => +new Date(new Date().getFullYear() + 1, 0, 1)], ["Bir yıl", () => at(d => d.setFullYear(d.getFullYear() + 1), 20)]];
  const time = h("input.input", { type: "datetime-local", value: localInput(presets[2][1]()), min: localInput(Date.now() + 6e4), max: localInput(Date.now() + 5 * 365 * 864e5), required: true }), chips = h("div.row.cap-chips", null, presets.map(([label, when]) => button(label, () => { time.value = localInput(when()); }, { kind: "small" })));
  const draw = () => fill(tray, pics.map(p => h("figure", null, h("img", { src: p.url, alt: p.name }), iconButton("x", "Çıkar", () => { api.del(`/uploads/${p.url.split("/").at(-1)}`).catch(console.warn); pics.splice(pics.indexOf(p), 1); draw(); }, { class: "small" }))), pics.length < 4 && can(ch.server_id, PERM.ATTACH) && button("Fotoğraf ekle", busy(async () => {
    for (const f of (await pickFile("image/*", true)).slice(0, 4 - pics.length)) { const up = await api.upload(await api.photo(f)), img = await createImageBitmap(f).catch(() => null); pics.push({ ...up, ...(img && { w: img.width, h: img.height }) }); draw(); }
  }), { kind: "small", icon: "image" }));
  draw();
  let sent = false;
  modal({ title: "Zaman kapsülü", subtitle: ch.kind === "dm" ? `${channelName(ch)} ile aranızda. Zamanı gelene kadar ikiniz de açamazsınız.` : "Zamanı gelene kadar kimse açamaz, sen bile.", body: [text, tray, h("div.field", null, h("span.field-label", null, "Ne zaman açılsın?"), chips, time)],
    onclose: () => sent || pics.forEach(p => api.del(`/uploads/${p.url.split("/").at(-1)}`).catch(console.warn)),
    actions: [{ label: "Vazgeç" }, { label: "Mühürle", kind: "primary", icon: "hourglass", run: async () => {
      if (!text.value.trim() && !pics.length) { text.focus(); toast("Kapsüle bir şey koy.", { kind: "error" }); return false; }
      const open_at = +new Date(time.value); if (!(open_at > Date.now())) { time.focus(); toast("Gelecekte bir zaman seç.", { kind: "error" }); return false; }
      await api.post(`/channels/${channelId}/capsules`, { content: text.value, attachments: pics.map(({ url, w, h }) => ({ url, w, h })), open_at }); sent = true;
    } }] });
  text.focus();
}
