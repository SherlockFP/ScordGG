// Üye paneli. Yalnızca görünen satırlar DOM'dadır; binlerce üyede de akıcı kalır.
import { PERM, S, crowd, dmPeer, display, on, user } from "../store.js";
import { loadMembers } from "../socket.js";
import { avatar, botTag, button, fill, h, icon, iconButton } from "../ui.js";
import { subline } from "../shell.js";
import { batch, keyed, userSig } from "../keyed.js";
import { openProfile, profileCard, userMenu } from "./profile.js";
import { newDmModal } from "./friends.js";

const ROW = 46, HEAD = 38, OVER = 240;
const byName = new Intl.Collator("tr", { sensitivity: "base", numeric: true }).compare;

/** Kanalın üyeleri → {el, destroy}. Dar ekranda kapat düğmesi el üzerinde "close" olayı yayınlar. */
export function membersPanel(ch) {
  const el = h("aside.members", { "aria-label": ch.kind === "dm" ? "Profil" : "Üyeler" });
  const requestClose = () => el.dispatchEvent(new CustomEvent("close"));
  const closeButton = () => iconButton("x", "Kapat", requestClose, { class: "members-close" });
  if (ch.kind === "dm") {
    const card = profileCard(dmPeer(ch).id);
    el.classList.add("dm"); el.append(card.el, closeButton());
    return { el, destroy: card.destroy };
  }
  const sid = ch.server_id, server = () => S.servers.get(sid);
  const count = h("small"), search = h("input", { type: "search", placeholder: "Üye ara", "aria-label": "Üye ara", oninput: () => { scroller.scrollTop = 0; layout(); } });
  const canvas = h("div.members-canvas", { role: "list" }), scroller = h("div.members-scroll", { onscroll: () => paint() }, canvas), sync = keyed(canvas);
  fill(el, h("header", null, h("h2", null, "Üyeler ", count), !sid && iconButton("user-plus", "Kişi ekle", () => newDmModal(S.dms.get(ch.id) || ch), { class: "small" }), closeButton()),
    h("div.members-search", null, icon("search", 15), search), scroller);

  let items = [];
  const people = () => {
    if (!sid) return (S.dms.get(ch.id) || ch).members.map(m => ({ u: user(m.id), roles: [], owner: (S.dms.get(ch.id) || ch).owner_id === m.id }));
    const s = server(), map = S.members.get(sid); if (!s || !map) return null;
    const now = s.channels.find(c => c.id === ch.id) || ch, open = new Set([...now.view_roles, ...s.roles.filter(r => r.perms & PERM.ADMIN).map(r => r.id)]);
    return [...map.values()].filter(m => !now.view_roles.length || m.user.id === s.owner_id || m.roles.some(r => open.has(r)))
      .map(m => ({ u: display(m.user, sid), roles: m.roles, owner: s.owner_id === m.user.id, timeout: m.timeout_until > Date.now() }));
  };
  function layout() {
    const all = people(); if (!all) return;
    const q = search.value.trim().toLocaleLowerCase("tr"), hoisted = sid ? server().roles.filter(r => r.hoist && !r.is_default) : [];
    const groups = new Map([...hoisted.map(r => [r.id, { title: r.name, list: [] }]), ["on", { title: "Çevrimiçi", list: [] }], ["bot", { title: "Çevrimiçi botlar", list: [] }], ["off", { title: "Çevrimdışı", list: [] }], ["botoff", { title: "Çevrimdışı botlar", list: [] }]]);
    for (const p of all) {
      if (q && !p.u.name.toLocaleLowerCase("tr").includes(q) && !p.u.username.toLowerCase().includes(q)) continue;
      groups.get(p.u.bot ? p.u.status === "offline" ? "botoff" : "bot" : p.u.status === "offline" ? "off" : hoisted.find(r => p.roles.includes(r.id))?.id || "on").list.push(p);
    }
    let y = 0; items = [];
    for (const [id, g] of groups) {
      if (!g.list.length) continue;
      items.push({ key: `h${id}`, y, title: g.title, n: g.list.length }); y += HEAD;
      for (const p of g.list.sort((a, b) => byName(a.u.name, b.u.name))) { items.push({ key: p.u.id, y, p }); y += ROW; }
      y += 6;
    }
    canvas.style.height = `${y}px`; const bots = all.filter(p => p.u.bot).length; count.textContent = bots ? crowd({ bots, member_count: all.length - bots }) : all.length;
    paint();
    if (!items.length) fill(canvas, h("p.muted.members-none", null, "Bu adla kimse yok.")), sync([], { key: Number, sig: String, make: h });
    else canvas.querySelector(".members-none")?.remove();
  }
  function paint() {
    const top = scroller.scrollTop - OVER, bottom = scroller.scrollTop + (scroller.clientHeight || 900) + OVER;
    const shown = items.filter(i => i.y + ROW > top && i.y < bottom);
    const nodes = sync(shown, { key: i => i.key, sig: i => i.p ? `${userSig(i.p.u)}${i.p.owner}${i.p.timeout}` : `${i.title}${i.n}`, make: i => i.p ? row(i.p) : h("h3", null, i.title, h("span", null, i.n)) });
    for (const i of shown) nodes.get(i.key).style.transform = `translateY(${i.y}px)`;
  }
  const row = ({ u, owner, timeout }) => h("div.member", { role: "listitem", class: u.status === "offline" ? "off" : "" }, h("button", { type: "button", onclick: e => openProfile(u.id, e.currentTarget), oncontextmenu: e => userMenu(e, u.id, sid) },
    avatar(u, 34, { status: true }), h("span.grow", null, h("b.ellipsis", { style: u.color ? { color: u.color } : {} }, u.name), subline(u, sid)), botTag(u),
    timeout && h("span", { "data-tip": "Susturuldu" }, icon("timer", 15)), owner && h("span.crown", { "data-tip": sid ? "Sunucu sahibi" : "Grubu kuran" }, icon("crown", 15))));

  const load = async () => {
    if (!sid || S.members.has(sid)) return layout();
    fill(canvas, Array.from({ length: 8 }, (_, i) => h("div.member-skel", { style: { transform: `translateY(${HEAD + i * ROW}px)` } }, h("i.skeleton"), h("b.skeleton", { style: { width: `${45 + i * 17 % 40}%` } }))));
    try { await loadMembers(sid); fill(canvas); layout(); }
    catch (e) { fill(canvas, h("div.members-none", null, h("p.muted", null, e.message), button("Tekrar dene", load, { kind: "small" }))); }
  };
  const later = batch(layout, 250), mine = d => (d.server_id || d.id) === (sid || ch.id) && later();
  const outside = e => { if (innerWidth <= 860 && el.isConnected && !el.contains(e.target) && !e.target.closest("dialog, .popover, .topbar")) requestClose(); };
  document.addEventListener("pointerdown", outside);
  const size = new ResizeObserver(() => items.length && paint()); size.observe(scroller);
  const offs = [on("user_update", u => { if (sid ? S.members.get(sid)?.has(u.id) : ch.members.some(m => m.id === u.id)) later(); }),
    on("member_add member_update member_remove server_update server_refresh channel_update", mine), on("members", id => id === sid && later()), on("ready", load)];
  load();
  return { el, destroy: () => { offs.forEach(f => f()); later.cancel(); size.disconnect(); document.removeEventListener("pointerdown", outside); } };
}
