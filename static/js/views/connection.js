// Kenar çubuğundaki bağlantı satırı ve "pingim neden var?" sorusunun yanıtı.
import { S, on } from "../store.js";
import { button, fill, h, icon, popover } from "../ui.js";
import { reconnect } from "../socket.js";
import { V } from "./voice.js";

const grade = ms => ms === null ? "yok" : ms > 250 ? "zayif" : ms > 120 ? "orta" : "iyi";
const WORDS = { iyi: "hızlı", orta: "biraz yavaş", zayif: "yavaş", yok: "" };

function details(anchor) {
  const box = h("div.net-pop");
  const draw = () => {
    const g = grade(S.online ? S.ping : null), item = (ic, title, text) => h("section", null, icon(ic, 19), h("div", null, h("b", null, title), h("p", null, text)));
    fill(box, h("header", null, h("h3", null, "Bağlantın"), h("strong", { class: g }, S.online ? S.ping === null ? "Ölçülüyor" : `${S.ping} ms` : "Bağlı değil")),
      item("message-circle", "Bu sayı sunucu pingin", "Mesajların, bildirimlerin ve kimin çevrimiçi olduğu sunucudan geçer. Karşı taraf kapalıyken de mesajın ulaşsın diye böyledir."),
      item("arrow-right-left", "Ses, görüntü ve doğrudan dosya kişiden kişiye", "Sesteyken arkadaşına olan ping ayrı ölçülür ve ses panelinde görünür. Oradaki sinyal simgesine basınca doğrudan mı, aktarmalı mı gittiğini de görürsün."),
      !S.online ? h("p.net-tip", null, "İnternetin açıksa VPN, reklam engelleyici ya da kurum ağı WebSocket bağlantısını kesiyor olabilir. Birini kapatıp yeniden dene.")
        : g === "zayif" || g === "orta" ? h("p.net-tip", null, `Sunucuya bağlantın ${WORDS[g]}. İndirme sürüyorsa durdur, Wi-Fi zayıfsa yönlendiriciye yaklaş, VPN açıksa kapatıp dene.`) : null,
      button("Bağlantıyı yenile", () => { reconnect(); draw(); }, { icon: "refresh-cw", kind: "small", hidden: !!V.channelId }));
  };
  draw();
  const off = on("pong offline ready", draw);
  popover(anchor, box, { side: "top", onclose: off });
}

/** Seste değilken görünür; sesteyken aynı bilgiyi ses paneli verir. */
export function netChip() {
  const text = h("span"), el = h("button.net-chip", { type: "button", onclick: () => details(el) }, icon("signal", 14), text, icon("info", 13));
  const draw = () => {
    el.hidden = !!V.channelId; el.dataset.grade = grade(S.online ? S.ping : null);
    text.textContent = !S.online ? "Yeniden bağlanıyor…" : S.ping === null ? "Bağlandı" : `Sunucu pingi ${S.ping} ms`;
    el.setAttribute("aria-label", `${text.textContent}. Bağlantı ayrıntıları`);
  };
  on("pong offline ready voice:me", draw); draw();
  return el;
}
