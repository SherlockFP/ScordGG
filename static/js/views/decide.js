// Hızlı karar: seçenek çarkı, "kim seçecek?" kurası, zar ve yazı tura penceresi. Sonuç sunucudan gelir; burada yalnızca oraya varan gösteri oynar.
import * as api from "../api.js";
import { S, canSend, channel, display, serverOf, user } from "../store.js";
import { loadMembers } from "../socket.js";
import { avatar, button, busy, field, fill, h, icon, modal, oops, segmented, select, toast } from "../ui.js";
import { confetti } from "../art.js";
import { fold } from "../emoji.js";
import { animate, still } from "../motion.js";

const SPIN = 4200;
const svg = (tag, attrs, ...kids) => { const el = document.createElementNS("http://www.w3.org/2000/svg", tag); for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v); el.append(...kids); return el; };
const cut = (s, n) => [...s].length > n ? `${[...s].slice(0, n - 1).join("")}…` : s;
/** Dilimler tepeden saat yönüne dizilir. */
function wheel(options) {
  const n = options.length, a = Math.PI * 2 / n, at = (t, r) => `${(Math.sin(t) * r).toFixed(2)} ${(-Math.cos(t) * r).toFixed(2)}`, long = n > 12 ? 12 : 15;
  return svg("svg", { viewBox: "-100 -100 200 200", "aria-hidden": "true" }, ...options.map((o, i) => {
    const text = svg("text", { transform: `rotate(${(i + .5) * 360 / n - 90}) translate(92 0)`, "text-anchor": "end", "dominant-baseline": "central", "font-size": Math.min(12, 150 / n + 3) }, cut(o, long));
    return svg("g", {}, n === 1 ? svg("circle", { r: 98, fill: "oklch(.8 .12 280)" }) : svg("path", { d: `M0 0L${at(i * a, 98)}A98 98 0 ${a > Math.PI ? 1 : 0} 1 ${at((i + 1) * a, 98)}Z`, fill: `oklch(${i % 2 ? .76 : .84} .115 ${Math.round(280 + i * 360 / n) % 360})` }), text);
  }));
}
const again = (m, body) => busy(() => api.post(`/channels/${m.channel_id}/decide`, { type: m.meta.type, title: m.meta.title, ...body }));

export function card(el, m, fresh) {
  const { type, title, options, users, result } = m.meta, who = type === "who", list = who ? users : options, live = fresh && !still() && !document.hidden;
  const name = i => who ? users[i] === S.me.id ? "Sen" : display(user(users[i]), channel(m.channel_id)?.server_id).name : options[i];
  const label = h("b"), stage = h("div.kr-stage"), rest = list.filter((_, i) => i !== result), key = who ? "users" : "options";
  const box = h("section.kr-card", { class: type, "aria-label": title || (who ? "Kura" : "Çark") }, h("header", null, icon(who ? "users" : "shuffle", 17), h("b.grow", null, title || (who ? "Kim seçecek?" : "Çark"))), stage, h("p.kr-result", { role: "status" }, label),
    h("footer", null, h("small", { "data-tip": "Sonucu sunucu rastgele seçer, kimse değiştiremez ve herkes aynısını görür." }, icon("shield-check", 13), "Adil seçim"), h("span.grow"), canSend(channel(m.channel_id) || {}) && [button("Tekrar", again(m, { [key]: list }), { kind: "small ghost", icon: "repeat" }), rest.length > 1 && button(who ? "Onsuz seç" : "Çıkarıp çevir", again(m, { [key]: rest }), { kind: "small ghost", icon: "user-minus" })]));
  if (!who) { const b = box.querySelector("footer .btn:last-child .icon use"); b?.setAttribute("href", "#i-scissors"); }
  const done = () => { box.classList.remove("busy"); box.classList.add("done"); label.textContent = who && users[result] === S.me.id ? "Sen seçildin" : name(result); };
  if (who) {
    const faces = users.map((id, i) => h("span.kr-face", null, avatar(user(id), 42), h("small.ellipsis", null, name(i)))); fill(stage, faces);
    const end = () => { faces.forEach((f, i) => { f.classList.toggle("lit", i === result); f.classList.toggle("dim", i !== result); }); done(); if (live) { animate(faces[result], [{ transform: "scale(1)" }, { transform: "scale(1.35)" }, { transform: "none" }], { duration: 500 }); confetti(faces[result]); } };
    if (!live) end();
    else { // ışık yüzden yüze atlar, yavaşlayarak seçilende durur
      const hops = Math.max(2, Math.ceil(16 / users.length)) * users.length + result; let n = 0;
      const hop = () => { if (!el.isConnected) return end(); faces.forEach((f, i) => f.classList.toggle("lit", i === n % users.length)); if (n++ === hops) return setTimeout(end, 350); setTimeout(hop, 45 + 330 * (n / hops) ** 4); };
      setTimeout(hop, 100);
    }
  } else {
    const disc = h("div.kr-disc", null, wheel(options)), pin = h("i.kr-pin", { "aria-hidden": "true" }), slice = 360 / options.length;
    const stop = 360 - (result + .5) * slice + ((m.id / 1024 | 0) % 61 - 30) / 100 * slice; // dilimin içinde, herkeste aynı yerde durur
    fill(stage, pin, disc); disc.style.transform = `rotate(${stop}deg)`;
    const spin = live && animate(disc, [{ transform: "rotate(0deg)" }, { transform: `rotate(${stop + 360 * 6}deg)` }], { duration: SPIN, easing: "cubic-bezier(.15, .6, .1, 1)" });
    if (spin) { animate(pin, Array.from({ length: 25 }, (_, i) => ({ transform: `rotate(${i % 2 ? -16 : 0}deg)` })), { duration: SPIN * .8, easing: "ease-out" }); spin.onfinish = () => { done(); confetti(stage); }; spin.oncancel = done; } else done();
  }
  if (!box.classList.contains("done")) { box.classList.add("busy"); label.textContent = who ? "Seçiliyor…" : "Dönüyor…"; }
  fill(el, box); el.update = () => {};
}

// ── Pencere ──
export function decideModal(channelId, want = "") {
  const ch = channel(channelId), s = serverOf(ch), title = h("input.input", { value: want, maxLength: 100, placeholder: "Bu akşam ne yapıyoruz?" }), body = h("div.col");
  let mode = "wheel", sides = 6, people = [], query = ""; const picked = new Set([S.me.id]);
  const text = h("textarea.input", { rows: 6, placeholder: "Pizza\nDöner\nMantı", "aria-label": "Seçenekler, her satıra bir tane" }), view = h("div.kr-stage.preview", { "aria-hidden": "true" }), count = h("small");
  const options = () => text.value.split(/\n|,|;/).map(o => o.trim().slice(0, 40)).filter(Boolean);
  const drawWheel = () => { const o = options(); fill(view, h("div.kr-disc", null, wheel(o.length ? o.slice(0, 24) : ["?"]))); count.textContent = o.length > 24 ? "En fazla 24 seçenek olur." : `${o.length} seçenek. Her satıra bir tane yaz, virgülle de ayırabilirsin.`; };
  text.oninput = drawWheel;
  const grid = h("div.kr-people", { role: "group", "aria-label": "Aralarından seçilecekler" }), quick = h("div.row.kr-quick"), total = h("small");
  const choose = ids => { picked.clear(); ids.slice(0, 24).forEach(i => picked.add(i)); drawPeople(); };
  function drawPeople() {
    const shown = people.filter(u => fold(display(u, s?.id).name).includes(fold(query))).sort((a, b) => picked.has(b.id) - picked.has(a.id)).slice(0, 48);
    fill(grid, shown.map(u => h("button.kr-person", { type: "button", "aria-pressed": String(picked.has(u.id)), onclick: e => { if (picked.has(u.id)) picked.delete(u.id); else if (picked.size < 24) picked.add(u.id); else return toast("En fazla 24 kişi seçebilirsin."); e.currentTarget.setAttribute("aria-pressed", String(picked.has(u.id))); tell(); } }, avatar(u, 36, { status: true }), h("span.ellipsis", null, u.id === S.me.id ? "Sen" : display(u, s?.id).name))));
    tell();
  }
  const tell = () => { total.textContent = `${picked.size} kişi arasından biri seçilecek.`; };
  const search = h("input.input", { type: "search", placeholder: "Kişi ara", "aria-label": "Kişi ara", oninput: () => { query = search.value; drawPeople(); } });
  function setPeople(list) {
    people = list; const voice = [...S.voice.values()].find(v => v.some(x => x.user.id === S.me.id))?.map(x => x.user.id).filter(i => list.some(u => u.id === i)) || [], online = list.filter(u => user(u.id).status !== "offline").map(u => u.id);
    search.hidden = list.length < 13;
    fill(quick, voice.length > 1 && button("Sestekiler", () => choose(voice), { kind: "small", icon: "volume-2" }), button("Çevrimiçi olanlar", () => choose(online), { kind: "small" }), list.length <= 24 && button("Herkes", () => choose(list.map(u => u.id)), { kind: "small" }), button("Temizle", () => choose([]), { kind: "small ghost" }));
    choose(voice.length > 1 ? voice : list.length <= 8 ? list.map(u => u.id) : online.slice(0, 24));
  }
  const draw = () => {
    fill(body, (mode === "wheel" || mode === "who") && field("Soru", title), { wheel: [h("div.kr-make", null, h("div.field", null, h("span.field-label", null, "Seçenekler"), text, count), view)], who: [h("div.field", null, h("span.field-label", null, "Kimler arasından?"), quick, search, grid, total)],
      coin: h("p.muted", null, "Yazı mı, tura mı? Para sohbette döner, sonucu herkes görür."), dice: field("Zar", select([4, 6, 8, 10, 12, 20, 100].map(n => [n, `${n} yüzlü`]), sides, v => { sides = +v; })) }[mode]);
    title.placeholder = mode === "who" ? "Filmi kim seçecek?" : "Bu akşam ne yapıyoruz?";
    go.querySelector("span").textContent = { wheel: "Çarkı çevir", who: "Birini seç", coin: "Parayı at", dice: "Zarı at" }[mode];
  };
  const win = modal({ title: "Hızlı karar", body: [segmented([["wheel", "Çark"], ["who", "Kim seçecek?"], ["coin", "Yazı tura"], ["dice", "Zar"]], mode, v => { mode = v; draw(); }, "Karar türü"), body],
    actions: [{ label: "Vazgeç" }, { label: "Çarkı çevir", kind: "primary", icon: "shuffle", run: async () => {
      if (mode === "coin" || mode === "dice") return void await api.post(`/channels/${channelId}/roll`, { type: mode, sides });
      const o = options(), n = mode === "who" ? picked.size : o.length;
      if (n < 2 || n > 24) { toast(mode === "who" ? "En az iki kişi seç." : n ? "2 ile 24 arasında seçenek yaz." : "En az iki seçenek yaz.", { kind: "error" }); return false; }
      await api.post(`/channels/${channelId}/decide`, { type: mode, title: title.value, options: o, users: [...picked] });
    } }] });
  const go = win.el.querySelector("footer .primary");
  drawWheel(); draw(); text.focus();
  const visible = m => !ch.view_roles?.length || m.user.id === s.owner_id || s.roles.some(r => (r.is_default || m.roles.includes(r.id)) && r.perms & 1) || m.roles.some(r => ch.view_roles.includes(r));
  if (!s) setPeople(ch.members); else loadMembers(s.id).then(map => setPeople([...map.values()].filter(visible).map(m => m.user))).catch(oops);
}
