// Ayarlar > Site yönetimi: yalnızca SCORD_ADMINS'teki hesaplarda görünür, yetkiyi sunucu denetler (scord/admin.py).
import * as api from "../api.js";
import { S } from "../store.js";
import { add, button, busy, confirmBox, dayOf, fileSize, fill, fullTime, h, icon, iconButton, oops, serverIcon, spinner, toast } from "../ui.js";
import { enterServer, loadError } from "./server-modals.js";

const num = n => n.toLocaleString("tr-TR");
export function siteAdmin(el, { card, close }) {
  const tiles = h("div.stat-tiles", null, spinner()), list = h("div.set-list", { "aria-live": "polite" }), total = h("small", { role: "status" }), log = h("div.set-list"), older = h("div");
  const tile = (label, value) => h("div.stat-tile", null, h("small", null, label), h("strong", null, value));
  const overview = () => api.get("/admin/overview").then(d => fill(tiles, tile("Hesap", num(d.users)), tile("Çevrimiçi", num(d.online)), tile("Mesaj", num(d.messages)), tile("Dosyalar", fileSize(d.storage)))).catch(e => fill(tiles, loadError(e, overview)));
  let timer, turn = 0;
  const search = h("input.input", { type: "search", placeholder: "Sunucu ya da sahibinin kullanıcı adı", "aria-label": "Sunucu ara", oninput: () => { clearTimeout(timer); timer = setTimeout(load, 250); } });
  const row = s => h("div.set-item", null, serverIcon(s, 38), h("div.grow", null, h("b.ellipsis", null, s.name), h("small.ellipsis", null, `${s.owner ? `@${s.owner.username}` : "Sahipsiz"}, ${num(s.member_count)} üye${s.public ? ", keşfette" : ""}`)),
    button(s.joined ? "Aç" : "Gir", busy(async () => {
      if (!s.joined) { if (!await confirmBox({ title: `${s.name} sunucusuna gir`, body: "Üye olarak görünürsün ve bütün yetkilerin olur. Girişin ve yaptıkların denetim kaydına “site yöneticisi” olarak yazılır.", label: "Gir" })) return; await api.post(`/admin/servers/${s.id}/join`); }
      close(); enterServer(s.id);
    }), { kind: "small" }),
    iconButton("trash-2", `${s.name} sunucusunu sil`, busy(async () => {
      if (!await confirmBox({ title: `${s.name} silinsin mi?`, body: `${num(s.member_count)} üye için bütün kanallar ve mesajlar kalıcı olarak silinir. Geri alınamaz.`, label: "Sunucuyu sil", danger: true })) return;
      await api.del(`/servers/${s.id}`); toast(`${s.name} silindi.`, { kind: "ok" }); load(); overview(); loadLog();
    })));
  async function load() {
    const mine = ++turn;
    try { const d = await api.get("/admin/servers", { q: search.value.trim() }); if (mine !== turn) return; total.textContent = d.total > d.items.length ? `${num(d.total)} sunucudan ilk ${d.items.length} tanesi` : `${num(d.total)} sunucu`; fill(list, d.items.length ? d.items.map(row) : h("p.muted", null, "Eşleşen sunucu yok.")); }
    catch (e) { if (mine === turn) fill(list, loadError(e, load)); }
  }
  async function loadLog(before) {
    try {
      const items = await api.get("/admin/log", { before });
      if (!before) log.replaceChildren();
      add(log, items.map(x => h("div.set-item", null, h("div.grow", null, h("b", null, `${x.actor.name}: ${x.action}`), h("small", null, [x.server, x.detail].filter(Boolean).join(", "))), h("small", { title: fullTime(x.created_at) }, dayOf(x.created_at)))));
      if (!log.children.length) fill(log, h("p.muted", null, "Başkalarının sunucularında henüz bir işlem yapılmadı."));
      fill(older, items.length === 50 && button("Daha eskiler", () => loadLog(items.at(-1).id), { kind: "small" }));
    } catch (e) { oops(e); }
  }
  add(el, h("p.ss-note", null, icon("crown", 18), h("span", null, "Site yöneticisisin. Bütün sunuculara girebilir, onları yönetebilir ve silebilirsin. Özel mesajlar bu yetkinin dışındadır.")),
    tiles, card("Sunucular", null, search, total, list), card("Yönetici kaydı", "Site yöneticilerinin başkalarının sunucularında yaptıkları. Sunucu silinse de burada kalır.", log, older));
  overview(); load(); loadLog();
  return () => { turn++; clearTimeout(timer); };
}
export const isSiteAdmin = () => !!S.me?.site_admin;
