// Ana sayfadaki bağlantı kartı: sunucuya gecikme ve o an kurulu doğrudan hatlar.
import { S, on } from "../store.js";
import { fill, h, icon } from "../ui.js";
import { V } from "../voice/engine.js";

const pings = []; // son 24 ölçüm, sayfa değişince de sürer
on("pong", () => { pings.push(S.ping); if (pings.length > 24) pings.shift(); });
on("offline", () => { pings.length = 0; });

export function pulse() {
  const stats = h("dl.pulse-stats"), bars = h("div.pulse-bars", { "aria-hidden": "true" }), dot = h("i.pulse-dot");
  const draw = () => {
    const peers = Object.values(V.stats.peers || {}), relayed = peers.filter(p => p.relay).length, direct = peers.length - relayed, top = Math.max(80, ...pings);
    dot.classList.toggle("off", !S.online);
    fill(stats, [["Sinyal", S.online ? "Bağlı" : "Kopuk", S.online ? "Mesajlar anında gelir" : "Yeniden deneniyor"], ["Gecikme", S.ping === null ? "Ölçülüyor" : `${S.ping} ms`, "Sunucuya gidiş dönüş"],
      ["Doğrudan hat", String(direct), !V.channelId ? "Sese girince kurulur" : !peers.length ? "Kanalda yalnızsın" : relayed ? `${relayed} kişi aktarmalı` : "Sunucudan geçmez"]].map(([name, value, hint]) => h("div", null, h("dt", null, name), h("dd", null, h("b", null, value), h("small", null, hint)))));
    fill(bars, pings.map(p => h("i", { class: p > 250 ? "bad" : p > 120 ? "mid" : "", style: { height: `${Math.max(8, p / top * 100)}%` } })));
  };
  draw();
  const off = on("pong ready offline voice:stats voice:me", draw);
  return { el: h("section.pulse", { "aria-label": "Bağlantı nabzı" }, h("header", null, icon("activity", 18), h("h3", null, "Bağlantı nabzı"), dot, bars), stats,
    h("p", null, "Gecikme yalnızca mesajların yoludur. Ses, kamera ve yayın ağların izin verdiğinde kişiden kişiye gider; sesteki ping, konuştuğun kişiyle aranızdaki gerçek mesafedir.")), destroy: off };
}
