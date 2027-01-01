// Ayarlar > Site yönetimi: yalnızca site yöneticilerinde görünür, yetkiyi sunucu denetler (scord/admin.py).
import * as api from "../api.js";
import { S, crowd } from "../store.js";
import { add, button, busy, confirmBox, dayOf, fileSize, fill, fullTime, h, icon, iconButton, oops, serverIcon, spinner, toast } from "../ui.js";
import { enterServer, loadError } from "./server-modals.js";

const num = n => n.toLocaleString("tr-TR");
export function siteAdmin(el, { card, close }) {
  const tiles = h("div.stat-tiles", null, spinner()), list = h("div.set-list", { "aria-live": "polite" }), total = h("small", { role: "status" }), log = h("div.set-list"), posts = h("div.rp-list", { "aria-live": "polite" }), older = h("div");
  const tile = (label, value) => h("div.stat-tile", null, h("small", null, label), h("strong", null, value));
  const overview = () => api.get("/admin/overview").then(d => fill(tiles, tile("Hesap", num(d.users)), tile("Çevrimiçi", num(d.online)), tile("Mesaj", num(d.messages)), tile("Dosyalar", fileSize(d.storage)))).catch(e => fill(tiles, loadError(e, overview)));
  let timer, turn = 0;
  const search = h("input.input", { type: "search", placeholder: "Sunucu ya da sahibinin kullanıcı adı", "aria-label": "Sunucu ara", oninput: () => { clearTimeout(timer); timer = setTimeout(load, 250); } });
  const row = s => h("div.set-item", null, serverIcon(s, 38), h("div.grow", null, h("b.ellipsis", null, s.name), h("small.ellipsis", null, `${s.owner ? `@${s.owner.username}` : "Sahipsiz"}, ${crowd(s)}${s.public ? ", keşfette" : ""}`)),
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
      if (!log.children.length) fill(log, h("p.muted", null, "Henüz bir işlem yapılmadı."));
      fill(older, items.length === 50 && button("Daha eskiler", () => loadLog(items.at(-1).id), { kind: "small" }));
    } catch (e) { oops(e); }
  }
  add(el, h("p.ss-note", null, icon("crown", 18), h("span", null, "Site yöneticisisin. Bütün sunuculara girebilir, onları yönetebilir ve silebilirsin. Özel mesajlar bu yetkinin dışındadır.")),
    tiles, ...banCards(card, () => { overview(); loadLog(); }), card("Raporlanan gönderiler", "Akıştaki gönderiler bir sunucuya bağlı olmadığı için raporları buraya düşer.", posts), card("Sunucular", null, search, total, list), card("Yönetici kaydı", "Genel yasaklar ve diğer sunuculardaki yönetici işlemleri.", log, older));
  overview(); load(); loadLog(); import("./feed-tools.js").then(m => m.postReports(posts)).catch(oops);
  return () => { turn++; clearTimeout(timer); };
}
export const isSiteAdmin = () => !!S.me?.site_admin;

function banCards(card, changed) {
  const labels = { account: "Hesap", ip: "IP adresi", device: "Windows cihazı" };
  const search = h("input.input", { placeholder: "@kullanıcı", "aria-label": "Yasaklanacak kullanıcı", maxLength: 25, required: true });
  const result = h("div"), active = h("div.set-list"), older = h("div");
  let turn = 0;
  async function load(before) {
    const current = ++turn;
    try {
      const rows = await api.get("/admin/bans", { before });
      if (current !== turn) return;
      if (!before) fill(active);
      add(active, rows.map(b => h("div.set-item", null, h("div.grow", { style: { overflowWrap: "anywhere" } },
        h("b", null, "@" + b.username + " · " + labels[b.kind]), h("small", null, fullTime(b.created_at) + " · " + b.reason)),
        button("Kaldır", busy(async () => {
          if (!await confirmBox({ title: "Yasak kaldırılsın mı?", body: "@" + b.username + " için yalnızca şu yasak kaldırılacak — " + labels[b.kind], label: "Kaldır" })) return;
          await api.del("/admin/bans/" + b.id);
          changed(); load(); toast("Yasak kaldırıldı.", { kind: "ok" });
        }), { kind: "small" }))));
      if (!active.children.length) fill(active, h("p.muted", null, "Etkin yasak yok."));
      fill(older, rows.length === 50 && button("Daha fazla", () => load(rows.at(-1).id), { kind: "small" }));
    } catch (e) { fill(active, loadError(e, () => load())); }
  }
  async function lookup() {
    const username = search.value.trim();
    if (!username) return search.focus();
    fill(result, spinner());
    try {
      const u = await api.get("/admin/ban-target", { username });
      if (username !== search.value.trim()) return;
      const checks = Object.entries(labels).map(([kind, label]) => {
        const available = kind === "account" || u[kind];
        const input = h("input", { type: "checkbox", checked: kind === "account", disabled: !available });
        return { kind, input, node: h("label.row", null, input, label, !available && h("small.muted", null, "Son girişte bilgi yok")) };
      });
      const reason = h("input.input", { placeholder: "Yasak gerekçesi", "aria-label": "Yasak gerekçesi", maxLength: 250 });
      fill(result, h("div.col", { style: { gap: "12px", marginTop: "12px" } },
        h("b", null, u.name + " · @" + u.username), checks.map(c => c.node), reason,
        button("Yasağı gözden geçir", busy(async () => {
          const kinds = checks.filter(c => c.input.checked).map(c => c.kind);
          if (!kinds.length) return toast("En az bir tür seç.");
          const why = reason.value.trim();
          if (!why) { reason.focus(); return toast("Gerekçe yaz."); }
          const warning = kinds.includes("ip") ? " Aynı IP adresindeki diğer kullanıcılar da etkilenir." : "";
          if (!await confirmBox({ title: "@" + u.username + " yasaklansın mı?", danger: true, label: "SCORD genelinde yasakla",
            body: kinds.map(k => labels[k]).join(", ") + " · " + why + ". Eşleşen oturumlar kapatılacak." + warning })) return;
          await api.post("/admin/bans", { user_id: u.id, kinds, reason: why });
          search.value = ""; fill(result); changed(); load(); toast("Yasak uygulandı.", { kind: "ok" });
        }), { kind: "danger" })));
    } catch (e) { if (username === search.value.trim()) fill(result, h("p.muted", null, e.message)); }
  }
  search.oninput = () => fill(result);
  load();
  return [card("SCORD genelinde yasakla", "IP ve cihaz bilgileri son etkin oturuma aittir. Ortak ağ ve cihazlarda başka hesaplar da etkilenebilir.",
    h("form.row", { onsubmit: e => { e.preventDefault(); lookup(); } }, search, h("button.btn", { type: "submit" }, "Bul")), result),
    card("Etkin yasaklar", "Her yasak ayrı kaldırılır.", active, older)];
}
