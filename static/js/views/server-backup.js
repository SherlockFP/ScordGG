// Sunucu yedeği: indirme ve yedekten yeni sunucu kurma (scord/server_backup.py).
import * as api from "../api.js";
import { button, busy, h, icon, modal, oops, pickFile, toast } from "../ui.js";
import { enterServer } from "./server-modals.js";

/** Sunucu ayarları > Yedek (yalnızca sahibi). */
export function backup(ctx) {
  ctx.el.append(
    h("section.stat-card", null, h("h3", null, "Yedeği indir"), h("p", null, "Kanallar, roller, emojiler, koruma kuralları, üye listesi ve bütün mesajlar tek bir JSON dosyasında. Davet bağlantısı, raporlar ve özel mesajlar eklenmez."),
      h("a.btn.primary.at-start", { href: `/api/servers/${ctx.id}/backup`, download: "", onclick: () => toast("Yedek hazırlanıyor, indirme birazdan başlar.", { ms: 3000 }) }, icon("download", 18), h("span", null, "Sunucu yedeğini indir")),
      h("p.ss-note", null, icon("lock", 17), h("span", null, "Dosyada özel kanalların mesajları da vardır. Güvendiğin bir yerde sakla."))),
    h("section.stat-card", null, h("h3", null, "Yedekten kur"), h("p", null, "Dosyadaki sunucu yeni bir sunucu olarak kurulur, buradakine dokunulmaz. Eski mesajlar yazanın adıyla görünür ama hesaplara bağlanmaz. Fotoğraf ve dosyalar yalnızca bu sitede hâlâ duruyorsa gelir."),
      button("Yedek dosyası seç", busy(async () => { if (await restoreFile()) ctx.close(); }), { icon: "upload", kind: "at-start" })));
}

/** Eski SCORD'un indirdiği yedeği (version 1) yeni biçime çevirir. */
function fromOld(d) {
  const s = d.server, ids = new Map(s.channels.map((c, i) => [c.id, i + 1])), at = Date.parse(d.exportedAt) || Date.now();
  return { server: { name: s.name || "Eski sunucu", description: s.description || "" }, roles: [], emojis: [],
    channels: s.channels.map(c => ({ id: ids.get(c.id), kind: c.type === "voice" ? "voice" : "text", name: String(c.name || "kanal"), topic: String(c.topic || ""), category: String(c.category || (c.type === "voice" ? "Ses kanalları" : "Yazı kanalları")) })),
    messages: Object.entries(s.messages || {}).flatMap(([cid, list]) => ids.has(cid) && Array.isArray(list) ? list.map((m, i) => ({ id: `${cid}:${i}`, channel_id: ids.get(cid), author: { name: String(m.author || "Eski üye") }, content: String(m.text || ""), kind: "text", attachments: [], created_at: +m.timestamp || at - (list.length - i) * 1000 })) : []) };
}

/** Dosya seçtirir ve sunucuyu kurar → kurulduysa true. */
export async function restoreFile() {
  const file = await pickFile("application/json,.json"); if (!file) return false;
  let data;
  try { data = JSON.parse(await file.text()); if (data.version === 1) data = fromOld(data); if (!data.server?.name || !Array.isArray(data.channels) || !Array.isArray(data.messages)) throw 0; }
  catch { toast("Bu dosya bir SCORD sunucu yedeği değil.", { kind: "error" }); return false; }
  const bar = h("i"), note = h("p", { role: "status" }, "Kanallar ve roller kuruluyor…"), meter = h("div.quota", { role: "progressbar", "aria-label": "Yedek yükleniyor" }, bar);
  const box = modal({ title: `${data.server.name} kuruluyor`, bare: true, size: "small", body: h("div.restore", null, h("h2", null, `${data.server.name} kuruluyor`), note, meter) });
  box.el.addEventListener("cancel", e => { e.preventDefault(); e.stopImmediatePropagation(); }, true); // yarıda kapanmasın
  box.el.addEventListener("pointerdown", e => e.stopImmediatePropagation(), true);
  try {
    const { server, channels } = await api.post("/servers/import", { server: data.server, roles: data.roles || [], channels: data.channels, emojis: data.emojis || [], automod: data.automod || {} });
    const groups = new Map(data.channels.map(c => [c.id, []])); for (const m of data.messages) groups.get(m.channel_id)?.push(m);
    const total = data.messages.length || 1, last = [...groups].filter(([, l]) => l.length).at(-1)?.[0]; let sent = 0;
    for (const [cid, list] of groups) for (let i = 0; i < list.length;) {
      // İstek gövdesi 1 MB ile sınırlıdır: Türkçe harf en çok 3 bayt tutar
      let n = 0, size = 0; while (i + n < list.length && n < 200 && (size += (list[i + n].content || "").length * 3 + 1200) < 900_000) n++;
      const part = list.slice(i, i + Math.max(1, n)); i += part.length;
      const messages = part.map(m => ({ id: m.id, author: m.author?.name || "", content: (m.content || "").slice(0, 4000), kind: m.kind, reply_to: m.reply_to, thread_id: m.thread_id, files: (m.attachments || []).map(a => a.url).slice(0, 10), pinned: !!m.pinned, created_at: Math.floor(m.created_at) || 0 }));
      await api.post(`/channels/${channels[cid]}/import`, { messages, done: cid === last && i >= list.length });
      sent += part.length; bar.style.setProperty("--p", sent / total); note.textContent = `${sent.toLocaleString("tr-TR")} / ${data.messages.length.toLocaleString("tr-TR")} mesaj yüklendi`;
    }
    box.close(); enterServer(server.id); toast(`${server.name} yedekten kuruldu.`, { kind: "ok" });
    return true;
  } catch (e) { box.close(); oops(e); return false; }
}
