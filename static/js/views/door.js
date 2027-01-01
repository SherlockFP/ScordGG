// Kapıdan yanıtla: odadan çıkmadan okunmamış özel sohbete yanıt. Göndermeden kapatınca okunmamış kalır.
import * as api from "../api.js";
import { channel, channelName, on } from "../store.js";
import { button, fill, h, oops, popover, spinner } from "../ui.js";
import { goChannel } from "../router.js";
import { markRead } from "./chat.js";
import { composer } from "./composer.js";
import { messageEl } from "./message.js";

export function door(anchor, id) {
  const c = channel(id), list = h("div.door-list", null, spinner()), box = composer(c);
  const off = on("chat:pending", m => { if (m.channel_id === id) setTimeout(() => { pop.close(); markRead(id).catch(oops); }); }); // kutu önce kendi işini bitirsin
  const pop = popover(anchor, h("section.door", { "aria-label": `${channelName(c)}: kapıdan yanıtla` }, h("header", null, h("h3.ellipsis", null, channelName(c)), button("Sohbeti aç", () => { pop.close(); goChannel(id); }, { kind: "small ghost", icon: "arrow-right" })), list, box.el), { side: "top", class: "door-pop", onclose() { off(); box.destroy(); } });
  // Yazı kutusu Esc'i yutup yalnızca odağı bırakır: bırakacak başka işi yoksa kapı da kapanır
  pop.el.addEventListener("keydown", e => { if (e.key === "Escape") setTimeout(() => { if (!pop.el.contains(document.activeElement) && !document.querySelector(".popover .popover")) pop.close(); }); }, true);
  box.focus();
  api.get(`/channels/${id}/messages`, { limit: 4 }).then(r => { fill(list, r.messages.map(m => messageEl(m, { preview: true }))); list.scrollTop = list.scrollHeight; }, e => fill(list, h("p.muted", null, e.message)));
}
