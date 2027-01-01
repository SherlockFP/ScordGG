// Sunucu kurma, davet, kanal oluşturma ve kanal ayarları pencereleri.
import * as api from "../api.js";
import { PERM, S, can, channel, on, relation, serverOf, user } from "../store.js";
import { loadMembers } from "../socket.js";
import { add, avatar, busy, button, channelIcon, confirmBox, copy, empty, field, fill, h, icon, iconButton, modal, oops, pickFile, range, select, serverIcon, spinner, toast, toggle } from "../ui.js";
import { go, goChannel } from "../router.js";
import { openServer } from "../shell.js";
import { inviteCode } from "../format.js";
import { scene } from "../art.js";
import { timeLeft } from "./message.js";

export const inviteLink = code => `${location.origin}/i/${code}`;
/** Sunucuyu açar; WebSocket haberi henüz gelmediyse gelince açar. */
export function enterServer(id, then) {
  const enter = () => { openServer(id); then?.(); };
  if (S.servers.has(id)) return enter();
  const off = on("server_add", s => { if (s.id === id) { off(); enter(); } });
}

/** Görseli en uzun kenarı `max` olacak şekilde küçültüp yükler → url. GIF olduğu gibi gider (canlandırma kaybolmasın). */
export async function uploadImage(file, max = 512) {
  if (!/^image\/(png|jpeg|webp|gif|avif)$/.test(file.type)) throw new Error("PNG, JPG, WebP ya da GIF biçiminde bir görsel seç.");
  if (file.type !== "image/gif") {
    const img = await createImageBitmap(file).catch(() => { throw new Error("Bu görsel açılamadı."); });
    const k = max / Math.max(img.width, img.height);
    if (k < 1) {
      const c = h("canvas", { width: Math.max(1, Math.round(img.width * k)), height: Math.max(1, Math.round(img.height * k)) });
      const ctx = c.getContext("2d");
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(img, 0, 0, c.width, c.height);
      const blob = await new Promise(r => c.toBlob(r, "image/webp", .9));
      if (blob) file = new File([blob], "gorsel", { type: blob.type });
    }
    img.close();
  }
  return (await api.upload(file)).url;
}
/** Öğeye dosya bırakmayı ekler. */
export function dropFiles(el, fn) {
  el.addEventListener("dragover", e => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); el.classList.add("dropping"); } });
  el.addEventListener("dragleave", e => { if (!el.contains(e.relatedTarget)) el.classList.remove("dropping"); });
  el.addEventListener("drop", e => { if (!e.dataTransfer.files.length) return; e.preventDefault(); el.classList.remove("dropping"); fn([...e.dataTransfer.files]); });
}
/** Tıklayarak ya da sürükleyerek görsel seçilen alan. draw(url) içeriği verir, onchange(url|null) sonucu bildirir. */
export function imagePick(label, url, { max, draw, onchange, class: cls = "", ready }) { // ready: static/hazir türü, yüklemenin yanında hazır çizim de seçtirir
  const face = h("button.img-pick-face", { type: "button", "aria-label": label });
  const clear = iconButton("trash-2", "Görseli kaldır", () => set(null), { class: "small img-pick-clear" });
  const el = h("div.img-pick", { class: cls }, face, clear, ready && button("Hazırlar", async () => { const { pickReady } = await import("./hazir.js"), v = await pickReady(ready, url); if (v) set(v); }, { kind: "small img-pick-ready", icon: "sparkles" }));
  const paint = () => { fill(face, draw(url), h("span.img-pick-hint", { "aria-hidden": "true" }, icon("camera", 18))); clear.hidden = !url; };
  const set = v => { url = v; paint(); onchange(v); };
  const load = async file => {
    if (!file || el.classList.contains("loading")) return;
    el.classList.add("loading"); face.setAttribute("aria-busy", "true");
    try { set(await uploadImage(file, max)); } catch (e) { oops(e); } finally { el.classList.remove("loading"); face.removeAttribute("aria-busy"); }
  };
  face.onclick = async () => load(await pickFile("image/png,image/jpeg,image/webp,image/gif,image/avif"));
  dropFiles(el, files => load(files[0]));
  paint(); el.setUrl = set;
  return el;
}

// ── Sunucu ekle ──
const TEMPLATES = [
  ["arkadas", "Arkadaş grubu", "Muhabbet, plan ve film gecesi", "coffee", ["#genel", "#planlar", "Sohbet odası"], 32],
  ["oyun", "Oyun ekibi", "Takım kur, klip paylaş, lobide buluş", "gamepad-2", ["#takım-arıyorum", "#klipler", "Lobi"], 285],
  ["calisma", "Çalışma grubu", "Sorular, kaynaklar ve sessiz odalar", "book-open", ["#soru-cevap", "#kaynaklar", "Sessiz çalışma"], 155],
  ["muzik", "Müzik", "Dinleme odası ve yüksek ses kalitesi", "music", ["#ne-dinliyorsun", "#ekipman", "Dinleme odası"], 350],
  ["gelistirici", "Yazılım ekibi", "Yardım, kod inceleme ve toplantı", "code", ["#yardım", "#kod-inceleme", "Günlük toplantı"], 230],
  ["bos", "Kendim kuracağım", "Bir yazı ve bir ses kanalıyla başla", "plus", ["#genel", "Genel"], 270],
];
const previewChannel = c => h("li", null, icon(c[0] === "#" ? "hash" : "volume-2", 13), h("span.ellipsis", null, c.replace("#", "")));

export function createServerFlow() {
  let name = "", image = null;
  const page = h("div.flow-page");
  const box = modal({ title: "Sunucu ekle", bare: true, size: "flow", body: page });
  const show = (back, title, text, ...content) => {
    page.classList.toggle("back", !back); page.classList.toggle("next", !!back);
    fill(page, h("header.flow-head", null, back && iconButton("arrow-left", "Geri", back), h("div.grow", null, h("h2", null, title), h("p", null, text)), iconButton("x", "Kapat", box.close)), content);
  };

  function pick() {
    const code = h("input.input", { placeholder: "Davet bağlantısı ya da kodu", "aria-label": "Davet bağlantısı ya da kodu", maxLength: 200, spellcheck: false, autocapitalize: "none" });
    show(null, "Sunucunu kur", "Bir başlangıç seç, kanalların hazır gelsin. Hepsini sonra değiştirebilirsin.",
      h("div.template-grid", null, TEMPLATES.map(t => h("button.template", { type: "button", style: { "--hue": t[5] }, onclick: () => details(t) },
        h("span.template-top", null, h("span.template-icon", null, icon(t[3], 20)), h("ul", { "aria-hidden": "true" }, t[4].map(previewChannel))),
        h("b", null, t[1]), h("small", null, t[2])))),
      h("form.flow-join", { onsubmit: e => { e.preventDefault(); const dc = discordCode(code.value), c = inviteCode(code.value); if (!c) return code.focus(); if (dc) return discordInvite(dc); box.close(); go(`davet/${encodeURIComponent(c)}`); } },
        h("b", null, "Davetin mi var?"), h("div.row", null, code, h("button.btn", { type: "submit" }, "Davete bak"))),
      button("Discord sunucularım", discordServers, { icon: "external-link", kind: "wide" }),
      h("div.flow-restore", null, h("span.grow.muted", null, "Elinde bir sunucu yedeği mi var?"), button("Yedekten kur", busy(async () => { const { restoreFile } = await import("./server-backup.js"); if (await restoreFile()) box.close(); }), { kind: "small ghost", icon: "upload" })));
  }
  function details(t) {
    const input = h("input.input", { value: name, maxLength: 50, placeholder: `${S.me.name} ve arkadaşları`, required: true, autocomplete: "off", oninput: () => { name = input.value; pic.querySelector(".server-icon b")?.replaceWith(serverIcon({ id: t[5], name: name || "?" }).firstChild); } });
    const pic = imagePick("Sunucu simgesi seç", image, { ready: "sunucu", max: 512, class: "round", onchange: v => { image = v; }, draw: url => serverIcon({ id: t[5], name: name || "?", icon: url }, 88) });
    const submit = button("Sunucuyu oluştur", null, { kind: "primary wide" });
    submit.type = "submit";
    const create = busy(async () => {
      const s = await api.post("/servers", { name: input.value, template: t[0], icon: image });
      box.close(); enterServer(s.id, () => inviteModal(s.id));
    });
    show(pick, "Adını koy", `${t[1]} şablonuyla kuruyorsun. Simge isteğe bağlı.`,
      h("form.flow-form", { onsubmit: e => { e.preventDefault(); create({ currentTarget: submit }); } }, pic, h("div.col", null, field("Sunucu adı", input), submit)));
    input.focus();
  }
  pick();
}

async function discordServers() {
  const list = h("div.dc-servers", null, spinner());
  modal({ title: "Discord sunucularım", subtitle: "Giriş anındaki liste. Sohbet Discord’da açılır.", body: list, actions: [{ label: "Kapat" }] });
  try {
    const { guilds } = await api.get("/auth/discord/guilds");
    const external = { target: "_blank", rel: "noopener noreferrer" };
    fill(list, guilds?.length ? guilds.map(g => h("a.btn", { ...external, href: "https://discord.com/channels/" + g.id },
      h("span.ellipsis", null, g.name), icon("external-link", 16))) :
      h("p.muted", null, guilds ? "Discord hesabında sunucu bulunamadı." : "Liste için oturumu kapatıp Discord ile giriş yap. SCORD hesapları otomatik birleştirilmez."),
      h("a.btn.primary", { ...external, href: "https://discord.com/servers" }, "Discord’da sunucu keşfet"));
  } catch (e) { fill(list, h("p.muted", null, e.message)); }
}

// ── Discord daveti ──
const discordCode = v => /(?:discord\.gg|discord(?:app)?\.com\/invite)\/([A-Za-z0-9-]{2,32})/i.exec(v)?.[1];
/** Discord bağlantısı yapıştırılınca boş bir hata yerine sunucuyu tanıtır; katılım Discord'dadır. */
function discordInvite(code) {
  const body = h("div.dc-card", null, spinner());
  modal({ title: "Discord sunucusu", size: "small", body, actions: [{ label: "Kapat" }] });
  api.get(`/discord/${code}`).then(d => fill(body, d.icon ? h("img", { src: d.icon, alt: "", width: 72, height: 72 }) : serverIcon({ id: 235, name: d.name }, 72), h("h3", null, d.name), d.description && h("p", null, d.description),
    h("div.srv-counts", null, h("span", null, h("i.dot.on"), `${d.online.toLocaleString("tr-TR")} çevrimiçi`), h("span", null, h("i.dot"), `${d.members.toLocaleString("tr-TR")} üye`)),
    h("p.muted", null, "Bu bir Discord sunucusu, SCORD'da açılamaz. Katılmak için Discord hesabın gerekir. Kendi sunucunsa kanallarını Sunucu ayarları > Discord köprüsü ile buraya bağlayabilirsin."), h("a.btn.primary", { href: `https://discord.gg/${code}`, target: "_blank", rel: "noopener noreferrer" }, icon("external-link", 17), h("span", null, "Discord'da katıl")))).catch(e => fill(body, h("p.muted", null, e.message)));
}

// ── Davet ──
const LIFE = [["30", "30 dakika"], ["360", "6 saat"], ["1440", "1 gün"], ["10080", "1 hafta"], ["43200", "30 gün"], ["", "Süresiz"]], USES = [["0", "Sınırsız"], ["1", "1 kişi"], ["5", "5 kişi"], ["10", "10 kişi"], ["25", "25 kişi"], ["100", "100 kişi"]];
/** Süresi ya da kişi sayısı sınırlı bağlantılar. */
function limitedInvites(id) {
  let minutes = "1440", uses = "0", items = [];
  const list = h("div.inv-list", { "aria-live": "polite" });
  const left = i => [i.expires_at ? `${timeLeft(i.expires_at)} kaldı` : "Süresiz", i.max_uses ? `${i.uses}/${i.max_uses} kişi` : `${i.uses} kişi katıldı`, i.by.id !== S.me.id && i.by.name].filter(Boolean).join(", ");
  const draw = () => fill(list, items.map(i => h("div.inv-row", null, h("span.grow", null, h("b.secret", null, i.code), h("small.ellipsis", null, left(i))), iconButton("copy", `${i.code} bağlantısını kopyala`, () => copy(inviteLink(i.code), "Süreli davet kopyalandı"), { class: "small" }),
    iconButton("trash-2", `${i.code} davetini kaldır`, busy(async () => { await api.del(`/servers/${id}/invites/${i.code}`); items = items.filter(x => x !== i); draw(); }), { class: "small" }))));
  const life = select(LIFE, minutes, v => { minutes = v; }), max = select(USES, uses, v => { uses = v; });
  const el = h("details.inv-more", { ontoggle: () => { if (el.open && !el.dataset.asked) { el.dataset.asked = 1; api.get(`/servers/${id}/invites`).then(r => { items = r; draw(); }).catch(oops); } } }, h("summary", null, icon("timer", 17), h("span.grow", null, "Süreli ya da sınırlı davet"), icon("chevron-right", 16)),
    h("div.inv-form", null, field("Geçerlilik", life), field("En çok", max), button("Oluştur", busy(async () => { const i = await api.post(`/servers/${id}/invites`, { minutes: minutes ? +minutes : null, max_uses: +uses }); items.unshift(i); draw(); copy(inviteLink(i.code), "Süreli davet kopyalandı"); }), { icon: "plus" })), list);
  return el;
}
export function inviteModal(id) {
  const s = () => S.servers.get(id);
  if (!s()?.invite) return toast("Bu sunucuya davet gönderme yetkin yok.", { kind: "error" });
  const link = h("input.input.secret", { readOnly: true, "aria-label": "Davet bağlantısı", onfocus: e => e.target.select() }), code = h("b.secret");
  const search = h("input.input", { type: "search", placeholder: "Arkadaş ara", "aria-label": "Arkadaş ara", oninput: () => draw() });
  const list = h("div.sel-list", null, spinner()), sent = new Set();
  const paint = () => { const i = s()?.invite; if (!i) return box.close(); link.value = inviteLink(i); code.textContent = i; };
  let people = null;
  const row = u => {
    const b = button(sent.has(u.id) ? "Gönderildi" : "Davet et", busy(async () => {
      const dm = await api.post("/dms", { user_ids: [u.id] });
      await api.post(`/channels/${dm.id}/messages`, { content: `${s().name} sunucusuna gel: ${inviteLink(s().invite)}` });
      sent.add(u.id);
      r.replaceWith(r = row(u));
    }), { kind: "small", icon: sent.has(u.id) ? "check" : "send" });
    if (sent.has(u.id)) { b.disabled = true; b.classList.add("is-sent"); }
    let r = h("div.sel-row", null, avatar(u, 36, { status: true }), h("span.grow", null, h("b.ellipsis", null, u.name), h("small.ellipsis", null, `@${u.username}`)), b);
    return r;
  };
  function draw() {
    if (!people) return;
    const q = search.value.trim().toLocaleLowerCase("tr"), found = people.filter(u => `${u.name} ${u.username}`.toLocaleLowerCase("tr").includes(q));
    search.hidden = people.length < 6;
    fill(list, found.length ? found.map(row) : h("p.muted.sel-none", null, people.length ? "Bu adla bir arkadaşın yok." : [...S.relations.values()].some(r => r.kind === "friend") ? "Arkadaşlarının hepsi zaten burada." : "Arkadaş eklediğinde onları buradan tek dokunuşla davet edebilirsin."));
  }
  const offs = [on("server_update server_refresh", d => { if (d.id === id) paint(); }), on("server_remove", d => { if (d.id === id) box.close(); })];
  const box = modal({ title: "Arkadaşlarını davet et", subtitle: `${s().name} sunucusuna`, onclose: () => offs.forEach(f => f()), body: [
    h("div.invite-share", null, h("div.row", null, link, button("Kopyala", () => copy(link.value, "Davet bağlantısı kopyalandı"), { kind: "primary", icon: "copy" })),
      h("div.invite-code", null, h("span.grow", null, "Kod: ", code), can(id, PERM.MANAGE_SERVER) && button("Bağlantıyı yenile", async () => {
        if (await confirmBox({ title: "Bağlantı yenilensin mi?", body: "Eski bağlantı ve kod artık çalışmaz. Daha önce paylaştıysan yenisini göndermen gerekir.", label: "Yenile" }))
          api.post(`/servers/${id}/invite`).then(() => toast("Yeni davet bağlantısı hazır.", { kind: "ok" })).catch(oops);
      }, { kind: "ghost small", icon: "refresh-cw" }))), limitedInvites(id),
    h("div.sel-head", null, h("h3", null, "Doğrudan gönder"), search), list] });
  search.hidden = true;
  paint();
  loadMembers(id).then(members => { people = [...S.relations.keys()].filter(u => relation(u) === "friend" && !members.has(u)).map(user).sort((a, b) => a.name.localeCompare(b.name, "tr")); draw(); })
    .catch(e => fill(list, h("p.muted.sel-none", null, e.message)));
}

// ── Kanal ──
let listNo = 0;
function categoryField(server, value) {
  const id = `kategoriler-${++listNo}`, input = h("input.input", { value, maxLength: 40, list: id, placeholder: "Kategorisiz", autocomplete: "off" });
  return { input, el: h("div", null, field("Kategori", input, "Listeden seç ya da yeni bir ad yaz."), h("datalist", { id }, [...new Set(server.channels.map(c => c.category).filter(Boolean))].map(c => h("option", { value: c })))) };
}
const textName = name => name.toLocaleLowerCase("tr").replace(/\s+/g, "-");

export function createChannelModal(id, category = "", kind = "text") {
  const s = S.servers.get(id); if (!s) return;
  const name = h("input.input", { maxLength: 40, required: true, placeholder: kind === "voice" ? "Yeni oda" : "yeni-kanal", autocomplete: "off", oninput: () => { if (kind === "text") { const at = name.selectionStart; name.value = textName(name.value); name.setSelectionRange(at, at); } } });
  const topic = h("input.input", { maxLength: 300, placeholder: "Bu kanalda ne konuşuluyor?" }), cat = categoryField(s, category), topicField = field("Konu", topic); topicField.hidden = kind === "voice";
  const kinds = h("div.kind-cards", { role: "radiogroup", "aria-label": "Kanal türü" }, [["text", "hash", "Yazı kanalı", "Mesaj, görsel, anket ve oyun"], ["voice", "volume-2", "Ses kanalı", "Sesli sohbet, kamera ve ekran paylaşımı"]].map(([v, ic, title, text]) =>
    h("label.kind-card", null, h("input", { type: "radio", name: "kanal-turu", value: v, checked: v === kind, onchange: () => { kind = v; topicField.hidden = v === "voice"; name.placeholder = v === "voice" ? "Yeni oda" : "yeni-kanal"; } }), icon(ic), h("span", null, h("b", null, title), h("small", null, text)))));
  const save = async () => {
    if (!name.value.trim()) { name.focus(); return false; }
    const ch = await api.post(`/servers/${id}/channels`, { name: name.value, kind, category: cat.input.value, topic: kind === "text" ? topic.value : "" });
    if (kind === "text") channel(ch.id) ? goChannel(ch.id) : waitChannel(ch.id);
  };
  const box = modal({ title: "Kanal oluştur", body: [kinds, field("Kanal adı", name), cat.el, topicField], actions: [{ label: "Vazgeç" }, { label: "Kanalı oluştur", kind: "primary", run: save }] });
  name.focus();
  name.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); box.el.querySelector("footer .primary").click(); } });
}
const waitChannel = id => { const off = on("channel_create", c => { if (c.id === id) { off(); goChannel(id); } }); };

/** Rol seçimi: açılınca en az bir rol ister, kapalıyken boş liste (kısıt yok) döner. */
function roleLimit(server, label, hint, value) {
  const picked = new Set(value), roles = server.roles.filter(r => !r.is_default), box = h("div.srv-role-chips", { hidden: !value.length });
  const unknown = value.filter(id => !roles.some(r => r.id === id)).map(id => ({ id, name: "Silinmiş rol", color: "" }));
  add(box, [...roles, ...unknown].map(r => h("label.srv-role-check", { style: { "--role": r.color || "var(--text-3)" } },
    h("input", { type: "checkbox", checked: picked.has(r.id), onchange: e => { e.target.checked ? picked.add(r.id) : picked.delete(r.id); } }), h("i"), r.name)));
  if (!box.children.length) box.append(h("p.muted", null, "Önce sunucu ayarlarından bir rol oluştur."));
  let active = !!value.length;
  return { el: h("div", null, toggle(label, active, v => { active = v; box.hidden = !v; }, hint), box),
    value: () => active ? [...picked] : [], valid: () => !active || !!picked.size };
}
const SLOW = [0, 5, 10, 30, 60, 300, 900, 3600, 21600];
const slowLabel = s => !s ? "Kapalı" : s < 60 ? `${s} saniye` : s < 3600 ? `${s / 60} dakika` : `${s / 3600} saat`;
const qualityHint = k => k < 64 ? "En az veri. Zayıf mobil bağlantılar için." : k < 96 ? "Net konuşma, düşük veri." : k < 128 ? "Dengeli. Sohbet odaları için önerilir." : k < 192 ? "Zengin ses. Müzik ve yayın için." : "En yüksek kalite. Herkesin bağlantısı iyiyse seç.";

export function channelSettings(id) {
  const ch = channel(id), s = serverOf(ch);
  if (!s) return;
  const voice = ch.kind === "voice", fix = voice ? v => v : textName;
  const name = h("input.input", { value: ch.name, maxLength: 40, onchange: () => { name.value = fix(name.value.trim()); } });
  const topic = h("textarea.input", { value: ch.topic, maxLength: 300, rows: 2, placeholder: "Bu kanalda ne konuşuluyor?" });
  const cat = categoryField(s, ch.category);
  let slowmode = ch.slowmode, bitrate = ch.bitrate, chIcon = ch.icon, back = ch.background?.url || null, dim = ch.background?.dim || 88;
  const iconRow = h("div.ch-face"), drawIcon = () => fill(iconRow, h("span", null, channelIcon({ server_id: 1, icon: chIcon }, voice ? "volume-2" : "hash", 22)),
    button("Simge seç", async () => { const v = await (await import("./hazir.js")).pickReady("kanal", chIcon); if (v) { chIcon = v; drawIcon(); } }, { kind: "small", icon: "sparkles" }), chIcon && button("Kaldır", () => { chIcon = null; drawIcon(); }, { kind: "small ghost" }));
  drawIcon();
  const dimmer = range("Perde", dim, { min: 60, max: 95, oninput: v => { dim = v; face.style.setProperty("--ch-dim", `${v}%`); } });
  const face = imagePick("Arka plan görseli seç", back, { max: 2048, class: "wall-pick", onchange: v => { back = v; paintDim(); }, draw: url => url ? [h("img", { src: url, alt: "" }), h("span.wall-pick-text", null, h("b", null, `#${ch.name}`), "Yazılar böyle görünür.")] : h("span.wall-pick-none", null, "Görsel seç ya da buraya bırak") });
  const paintDim = () => { dimmer.hidden = !back || back.startsWith("/static/hazir/"); face.style.setProperty("--ch-dim", `${Math.max(dim, 60)}%`); }; // hazır zeminin perdesi kendi penceresinde seçilir
  paintDim();
  const hint = h("small", null, qualityHint(bitrate));
  let expire = ch.expire || 0;
  const view = roleLimit(s, "Özel kanal", "Yalnızca seçtiğin roller görebilir. Yöneticiler her zaman görür.", ch.view_roles);
  const write = roleLimit(s, "Yazmayı sınırla", "Herkes okur, yalnızca seçtiğin roller yazar.", ch.send_roles);
  const save = async () => {
    for (const r of [view, write]) if (!r.valid()) { toast("Kanalı kısıtlamak için en az bir rol seç.", { kind: "error" }); return false; }
    const next = { name: name.value, icon: chIcon, topic: topic.value, category: cat.input.value, slowmode, bitrate, ...(voice && { expire }), view_roles: view.value(), send_roles: write.value() };
    const same = (a, b) => JSON.stringify([a].flat().sort()) === JSON.stringify([b].flat().sort());
    const changed = Object.fromEntries(Object.entries(next).filter(([k, v]) => !same(v, ch[k])));
    const look = back !== (ch.background?.url || null) || back && dim !== ch.background.dim;
    if (look) await api.put(`/channels/${id}/background`, { url: back, dim });
    if (Object.keys(changed).length) await api.patch(`/channels/${id}`, changed);
    if (look || Object.keys(changed).length) { toast("Kanal ayarları kaydedildi.", { kind: "ok", ms: 2000 }); }
  };
  const offs = [on("channel_delete", d => { if (d.id === id) box.close(); }), on("server_remove server_refresh", d => { if (d.id === s.id && !channel(id)) box.close(); })];
  const box = modal({ title: voice ? ch.name : `#${ch.name}`, subtitle: voice ? "Ses kanalı ayarları" : "Yazı kanalı ayarları", onclose: () => offs.forEach(f => f()),
    body: [field("Kanal adı", name), h("div.field", { role: "group", "aria-label": "Kanal simgesi" }, h("span.field-label", null, "Simge"), iconRow), !voice && field("Konu", topic), cat.el,
      voice && h("div", null, range("Ses kalitesi", bitrate, { min: 32, max: 256, step: 16, unit: " kbps", oninput: v => { hint.textContent = qualityHint(v); }, onchange: v => { bitrate = v; } }), hint),
      field("Yavaş mod", select([...new Set([...SLOW, slowmode])].sort((a, b) => a - b).map(v => [v, slowLabel(v)]), slowmode, v => { slowmode = +v; }), "Bir kişinin iki mesajı arasında beklemesi gereken süre."),
      h("div.field", { role: "group", "aria-label": "Kanal arka planı" }, h("span.field-label", null, "Arka plan"), face, button("Hazır zeminler", async () => { const look = await (await import("./hazir.js")).pickBackdrop({ url: back, dim }, `#${ch.name} için zemin`); if (look) { dim = look.dim; face.setUrl(look.url); } }, { kind: "small", icon: "wallpaper" }), dimmer, h("small", null, "Kanaldaki herkes görür. İsteyen kendi görünüm ayarından kapatabilir.")),
      voice && field("Sohbet kendini silsin", select([[0, "Kapalı"], [60, "1 saat sonra"], [360, "6 saat sonra"], [1440, "1 gün sonra"], ...([0, 60, 360, 1440].includes(expire) ? [] : [[expire, `${expire} dakika sonra`]])], expire, v => { expire = +v; }), "Bundan sonra yazılan mesajlar süresi dolunca herkes için silinir. Sabitlenenler ve eski mesajlar kalır."),
      h("div.srv-boxed", null, view.el, write.el)],
    actions: [{ label: "Kanalı sil", kind: "ghost danger-text push", icon: "trash-2", run: async () => {
      if (!await confirmBox({ title: `${ch.name} silinsin mi?`, body: "Kanal ve içindeki bütün mesajlar kalıcı olarak silinir.", label: "Kanalı sil", danger: true })) return false;
      await api.del(`/channels/${id}`);
    } }, { label: "Vazgeç" }, { label: "Kaydet", kind: "primary", run: save }] });
}

export const loadError = (e, retry) => empty(scene("hata"), "Yüklenemedi", e.message, button("Tekrar dene", retry, { icon: "refresh-cw" }));
