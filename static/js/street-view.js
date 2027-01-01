// Bütün sokak: her bina açık ve ayakta. İlk açılışta iner, kapanınca yıkılır; oda arkada takılı kalır, ses ve yayın sürer.
import { S, channel, channelName, pref, serverOf, user } from "./store.js";
import { avatar, button, fill, h, icon, iconButton, promptBox, serverIcon } from "./ui.js";
import { activeServer, dragsServer, homeItems, item, paint, ref, serverHead, serverItems } from "./shell.js";
import { homeRows, homeSign, hueOf, roof, rove, windows } from "./street.js";
import { keyed, userSig } from "./keyed.js";
import { animate } from "./motion.js";
import { go, goChannel } from "./router.js";
import { V, joinVoice } from "./views/voice.js";
import { inviteCode } from "./format.js";
import { createServerFlow, openSettings } from "./lazy.js";
import { setArayuz } from "./look.js";

/** close(chosen) → street.js kapatır. */
export function streetView({ root, main, close }) {
  const live = h("div.sv-live"), liveBox = h("section.sv-top", { "aria-label": "Şu an seste", hidden: true }, h("h2", null, icon("volume-2", 16), "Şu an seste"), live), blocks = h("div.sv-row");
  const say = h("p.sr-only", { role: "status" }), el = h("section.sokak-view", { "aria-label": "Sokak" }, say, liveBox, blocks), syncLive = keyed(live), syncBlocks = keyed(blocks), near = new Set(), built = new Map(), stops = rove(blocks), stopsLive = rove(live);
  const seen = new IntersectionObserver(list => { for (const e of list) if (e.isIntersecting && !near.has(e.target.dataset.id)) { near.add(e.target.dataset.id); furnish(e.target.dataset.id); } stops(); }, { root: blocks, rootMargin: "100%" });

  /** Kabuk bir kez kurulur; içi, bina görüşe bir ekran kala dolar. */
  const block = (id, name, props, more) => item(id, name, () => { const head = h("div.sign"), panes = h("div.panes"), node = h("section.block", { "data-id": id, role: "group", "aria-label": name, ...props }, head, panes, more); built.set(String(id), { node, head: keyed(head), panes: keyed(panes) }); seen.observe(node); return node; });
  const fillBlock = (id, head, rows) => { const b = built.get(String(id)); paint(b.head, [head]); paint(b.panes, windows(rows(), { max: 4, me: true })); };
  let everyone = false; // "sohbet daha" düğmesine basıldı
  const furnish = id => {
    if (id === "ev") return fillBlock(id, item("head", 0, homeSign), () => everyone ? homeItems() : homeRows(() => { everyone = true; furnish("ev"); stops(); }));
    const s = S.servers.get(+id); if (!s) return;
    dragsServer(built.get(id).node, s); fillBlock(id, item("head", [ref(s), s.name, s.banner, s.perms], () => h("div", { draggable: true }, serverHead(s))), () => serverItems(s));
  };
  const enterCode = async () => { const c = inviteCode(await promptBox({ title: "Davet kodun var mı?", label: "Kod ya da bağlantı", placeholder: "örnek: aB3xYz", max: 200, ok: "Katıl" }) || ""); if (c) go(`davet/${encodeURIComponent(c)}`); };

  function draw() {
    const servers = [...S.servers.values()];
    paint(syncBlocks, [
      block("ev", "Evin", { class: "home" }, h("footer.house-foot", null, button("Ayarlar", () => openSettings(), { icon: "settings", kind: "small" }), button("Klasik arayüz", () => setArayuz("klasik"), { icon: "panel-left", kind: "small ghost" }))),
      servers.map(s => block(s.id, s.name, { dataset: { id: s.id, roof: roof(s.id) }, style: { "--hue": hueOf(s.id) } })),
      item("arsa", 0, () => h("section.block.lot", { "aria-label": "Boş arsa" }, h("h2", null, "Boş arsa"), h("p", null, "Buraya kendi binanı dik ya da başkasınınkine uğra."), button("Sunucu kur", () => createServerFlow(), { icon: "plus", kind: "primary" }), button("Keşfet", () => go("kesfet"), { icon: "compass" }), button("Davet kodun var mı?", enterCode, { icon: "key-round", kind: "ghost" }))),
    ]);
    near.forEach(furnish);
    const rooms = [...S.voice].filter(([, l]) => l.length).map(([id, l]) => ({ c: channel(id), l })).filter(r => r.c); liveBox.hidden = !rooms.length;
    paint(syncLive, rooms.map(({ c, l }) => { const s = serverOf(c), mine = V.channelId === c.id; return item(c.id, [channelName(c), s?.name, mine, ...l.map(v => userSig(user(v.user.id)) + v.screen)], () => h("button.room", { type: "button", class: mine ? "mine" : "", "aria-label": `${channelName(c)}, ${s?.name || "özel arama"}, içeride ${l.map(v => user(v.user.id).name).join(", ")}${mine ? ", buradasın" : ". Katıl"}`, onclick: () => { if (!mine) joinVoice(c.id); goChannel(c.id); } },
      s ? serverIcon(s, 28) : icon("phone", 18), h("span.room-name", null, h("b.ellipsis", null, channelName(c)), h("small.ellipsis", null, mine ? "Buradasın" : s?.name || "Özel arama")), h("span.room-faces", null, l.slice(0, 4).map(v => h("span.voice-person", { "data-id": v.user.id, class: V.speaking.has(v.user.id) ? "speaking" : "" }, avatar(user(v.user.id), 24))), l.length > 4 && h("span.more", null, `+${l.length - 4}`)), l.some(v => v.screen) && h("span.live-tag", null, "YAYINDA"))); }));
    stops(); stopsLive();
  }

  blocks.addEventListener("wheel", e => { // binanın kendi içi kayıyorsa önce o kayar
    const own = e.target.closest(".panes"); if (e.deltaX || e.ctrlKey || own?.scrollHeight > own?.clientHeight + 1 || blocks.scrollWidth <= blocks.clientWidth) return;
    e.preventDefault(); blocks.scrollLeft += e.deltaMode ? e.deltaY * 30 : e.deltaY;
  }, { passive: false });
  // Sohbet Esc'i "okundu say" diye anlamasın diye tuş yakalama evresinde alınır
  const esc = e => { if (e.key !== "Escape" || document.querySelector("dialog[open], .popover:popover-open")) return; e.preventDefault(); e.stopPropagation(); close(); };
  document.addEventListener("keydown", esc, true);

  const ids = ["ev", ...S.servers.keys()], own = ids.indexOf(activeServer() || "ev"), fit = Math.ceil(innerWidth / 340);
  near.add(String(ids[own])); // önce benim binam çizilir, ekrandaki ötekiler hemen ardından birer karede dolar: açılış beklemez
  root.append(el); draw();
  const home = built.get(String(ids[own]))?.node, mark = home?.querySelector(".side-link.active") || home?.querySelector(".side-link");
  home?.scrollIntoView({ block: "nearest", inline: own ? "center" : "start" }); mark?.scrollIntoView({ block: "nearest", inline: "nearest" });
  mark?.focus({ preventScroll: true }); say.textContent = `Sokak, ${ids.length} bina`;
  const r = mark?.getBoundingClientRect(), z = el.currentCSSZoom || 1, origin = r ? `${(r.left + r.width / 2) / z}px ${(r.top + r.height / 2) / z}px` : "50% 50%"; let gone = false;
  animate(el, [{ opacity: 0, transform: "scale(1.15)", transformOrigin: origin }, { opacity: 1, transform: "none", transformOrigin: origin }], { duration: 220 });
  const back = animate(main, [{ opacity: 1, transform: "none" }, { opacity: 0, transform: "scale(.92)" }], { duration: 220 }), hide = () => gone || root.classList.add("in-street");
  back ? back.onfinish = hide : hide(); // content-visibility: oda boyanmaz ve odak almaz, ses ve yayın sürer. inert ya da visibility bütün mesajların stilini yeniden hesaplatırdı

  const rest = ids.slice(Math.max(0, own - 2), own + fit).map(String).filter(id => !near.has(id)), next = () => { if (gone || !rest.length) return; const id = rest.shift(); if (!near.has(id)) { near.add(id); furnish(id); } rest.length ? requestAnimationFrame(next) : stops(); };
  requestAnimationFrame(next);

  return { el, draw, destroy(chosen) {
    gone = true; back?.cancel(); seen.disconnect(); document.removeEventListener("keydown", esc, true); el.remove(); root.classList.remove("in-street");
    animate(main, [{ opacity: .3, transform: "scale(.94)" }, { opacity: 1, transform: "none" }], { duration: chosen ? 160 : 220 });
  } };
}
