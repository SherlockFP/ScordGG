// Ortak albümler: liste, albüm sayfası, yükleme, açıklamalar ve yumuşak geçişli slayt gösterisi.
import * as api from "../api.js";
import { PERM, S, can, canSend, channel, channelName, on, serverOf } from "../store.js";
import { add, button, busy, confirmBox, empty, fill, h, icon, iconButton, menu, modal, oops, pickFile, promptBox, spinner, toast } from "../ui.js";
import { scene } from "../art.js";
import { animate, lite, still } from "../motion.js";

const mayAdd = id => { const c = channel(id); return !!c && canSend(c) && can(c.server_id, PERM.ATTACH); };
const where = a => { const c = channel(a.channel_id); return !c ? "" : c.server_id ? `#${c.name}` : channelName(c); };
const create = async channelId => { const name = await promptBox({ title: "Yeni albüm", label: "Albüm adı", placeholder: "Yaz tatili", max: 60, ok: "Oluştur" }); return name ? api.post(`/channels/${channelId}/albums`, { name }) : null; };

export function openAlbums(channelId, open = null) {
  const body = h("div.al"), here = channel(channelId); let turn = 0, current = open, show = null;
  const win = modal({ title: "Ortak albümler", size: "full al-win", bare: true, body, onclose: () => { turn++; offs.forEach(f => f()); } });
  const head = (title, sub, back, ...right) => h("header.al-head", null, back && iconButton("arrow-left", "Albümlere dön", () => list()), h("span.grow", null, h("h2.ellipsis", null, title), sub && h("small.ellipsis", null, sub)), right, iconButton("x", "Kapat", win.close));
  const failed = (e, retry) => fill(body, head("Ortak albümler"), empty(scene("hata", 150), "Albümler açılamadı", e.message, button("Tekrar dene", retry)));

  async function list(quiet) {
    const mine = ++turn; current = null; if (!quiet) fill(body, head("Ortak albümler"), spinner());
    try {
      const all = await api.get(`/channels/${channelId}/albums`); if (mine !== turn) return;
      const fresh = mayAdd(channelId) && button("Yeni albüm", busy(async () => { const a = await create(channelId); if (a) page(a.id); }), { kind: "small primary", icon: "folder-plus" });
      fill(body, head("Ortak albümler", here.server_id ? serverOf(here).name : channelName(here), false, all.length > 0 && fresh), all.length ? h("div.al-list", null, all.map((a, i) => h("button.al-tile", { type: "button", style: { "--i": Math.min(i, 12) }, onclick: () => page(a.id) },
        h("span.al-pile", { "aria-hidden": "true" }, a.covers.length ? a.covers.map(u => h("img", { src: u, alt: "", loading: "lazy" })).reverse() : icon("images", 30)), h("b.ellipsis", null, a.name), h("small.ellipsis", null, `${a.count} fotoğraf${here.server_id ? `, ${where(a)}` : ""}`))))
        : empty(scene("bos-kanal", 170), "Henüz albüm yok", "Birlikte çektiğiniz fotoğrafları tek yerde toplayın. Bu sohbeti gören herkes bakabilir.", fresh));
    } catch (e) { if (mine === turn) failed(e, () => list()); }
  }

  async function page(id, quiet) {
    const mine = ++turn; current = id; if (!quiet) fill(body, head("Albüm", "", true), spinner());
    try {
      const a = await api.get(`/albums/${id}`); if (mine !== turn) return;
      const allowed = mayAdd(a.channel_id), up = files => upload(a, files), scroll = body.querySelector(".al-grid")?.scrollTop || 0, was = body.contains(document.activeElement) && document.activeElement.getAttribute("aria-label");
      const more = a.editable && iconButton("ellipsis", "Albüm işlemleri", e => menu(e.currentTarget, [{ label: "Yeniden adlandır", icon: "pencil", run: async () => { const name = await promptBox({ title: "Albümün adı", value: a.name, max: 60 }); if (name) api.patch(`/albums/${id}`, { name }).catch(oops); } },
        { label: "Albümü sil", icon: "trash-2", danger: true, run: async () => { if (await confirmBox({ title: "Albüm silinsin mi?", body: `${a.name} ve içindeki ${a.count} fotoğraf albümden herkes için silinir. Sohbetteki mesajlar kalır.`, label: "Sil", danger: true })) api.del(`/albums/${id}`).then(() => list()).catch(oops); } }]));
      const grid = h("div.al-grid", { class: quiet ? "" : "in" }, a.items.map((i, n) => h("button.al-photo", { type: "button", "aria-label": `${i.caption || `${n + 1}. fotoğraf`}, büyüt`, style: { "--i": Math.min(n, 14), aspectRatio: i.w && i.h ? `${i.w}/${i.h}` : "1" }, onclick: () => { show = slides(a, n, false, () => { show = null; }); } }, h("img", { src: i.url, alt: i.caption, loading: "lazy", decoding: "async" }), i.caption && h("span.ellipsis", null, i.caption))));
      fill(body, head(a.name, `${a.count} fotoğraf, ${where(a)}`, true, a.items.length > 1 && button("Slayt", () => { show = slides(a, 0, true, () => { show = null; }); }, { kind: "small", icon: "play" }), allowed && button("Ekle", busy(async () => up(await pickFile("image/*", true))), { kind: "small primary", icon: "upload" }), more),
        a.items.length ? grid : empty(scene("bos-kanal", 170), "Bu albüm boş", allowed ? "Fotoğraf yükle ya da sohbetteki bir fotoğrafın menüsünden \"Albüme ekle\" de." : "Fotoğraf eklenince burada görünür.", allowed && button("Fotoğraf yükle", busy(async () => up(await pickFile("image/*", true))), { kind: "primary", icon: "upload" })));
      grid.scrollTop = scroll; if (was) body.querySelector(`[aria-label="${CSS.escape(was)}"]`)?.focus({ preventScroll: true }); show?.refresh(a);
      body.ondrop = allowed ? e => { e.preventDefault(); up([...e.dataTransfer.files].filter(f => f.type.startsWith("image/"))).catch(oops); } : null;
    } catch (e) { if (mine !== turn) return; if (e.status === 404) { toast("Bu albüm artık yok."); list(); } else failed(e, () => page(id)); }
  }
  body.ondragover = e => e.preventDefault();

  async function upload(a, files) {
    if (!files.length) return;
    const bar = h("div.al-up", { role: "status" }, h("span"), h("i")); body.append(bar); const items = []; let lost = null;
    for (const [n, f] of files.entries()) {
      bar.firstChild.textContent = `${n + 1}/${files.length} yükleniyor`;
      try { const img = await createImageBitmap(f).catch(() => null), up = await api.upload(await api.photo(f), p => { bar.lastChild.style.transform = `scaleX(${(n + p) / files.length})`; }); if (!up.type.startsWith("image/")) throw new Error(`${f.name} bir fotoğraf değil.`); items.push({ url: up.url, ...(img && { w: img.width, h: img.height }) }); }
      catch (e) { lost = e; break; }
    }
    try { for (let i = 0; i < items.length; i += 20) await api.post(`/albums/${a.id}/items`, { items: items.slice(i, i + 20) }); } catch (e) { lost = e; }
    bar.remove(); if (lost) oops(lost); else toast(`${items.length} fotoğraf eklendi.`, { kind: "ok", ms: 2500 });
    if (current === a.id) page(a.id, true);
  }
  const offs = [on("album", d => { if (d.id === current) page(current, true); else if (current === null && (d.channel_id === channelId || d.server_id && d.server_id === here.server_id)) list(true); }), on("message_delete", () => current && page(current, true))];
  open ? page(open) : list();
}

/** Tam ekran gösterici: iki katman üst üste durur, yeni gelen eskinin üzerine belirir. */
function slides(a, at, playing, onclose) {
  const HOLD = 4500; let timer = 0, front = null, id = a.items[at].id, gone = false;
  const stage = h("div.sl-stage"), cap = h("p.sl-cap"), info = h("small"), play = iconButton("pause", "Duraklat", () => toggle()), tools = h("span.row");
  const win = modal({ title: a.name, bare: true, size: "lightbox sl", onclose: () => { gone = true; clearTimeout(timer); document.removeEventListener("visibilitychange", wait); onclose(); }, body: [h("header.lb-head", null, h("span.grow", null, h("b.ellipsis", null, a.name), info), play, tools, iconButton("x", "Kapat", () => win.close())), stage, cap, iconButton("chevron-left", "Önceki", () => step(-1), { class: "lb-nav prev" }), iconButton("chevron-right", "Sonraki", () => step(1), { class: "lb-nav next" })] });
  const wait = () => { clearTimeout(timer); if (playing && !document.hidden) timer = setTimeout(step, HOLD, 1); };
  const label = () => { play.setAttribute("aria-label", playing ? "Duraklat" : "Slaytı oynat"); play.dataset.tip = playing ? "Duraklat" : "Slaytı oynat"; play.replaceChildren(icon(playing ? "pause" : "play")); play.hidden = a.items.length < 2; };
  function toggle() { playing = !playing; label(); wait(); }
  function step(d) { const n = a.items.length; if (!n) return win.close(); at = (at + d + n) % n; paint(); }
  function words() {
    const i = a.items[at], had = tools.contains(document.activeElement); info.textContent = `${at + 1}/${a.items.length}, ekleyen ${i.by.name}`; cap.textContent = i.caption;
    fill(tools, i.editable && iconButton("type", "Açıklama yaz", async () => { const was = playing; playing = false; wait(); const v = await promptBox({ title: "Fotoğrafın açıklaması", value: i.caption, max: 200, placeholder: "Burada ne oldu?" }); if (v !== null && v !== i.caption) api.patch(`/album-items/${i.id}`, { caption: v }).catch(oops); if (was && !gone) toggle(); }),
      h("a.icon-btn", { href: i.url, download: "", "aria-label": "İndir", "data-tip": "İndir" }, icon("download")),
      i.editable && iconButton("trash-2", "Albümden çıkar", async () => { if (await confirmBox({ title: "Fotoğraf çıkarılsın mı?", body: "Bu albümde artık görünmez.", label: "Çıkar", danger: true })) api.del(`/album-items/${i.id}`).catch(oops); }));
    if (had) (play.hidden ? tools.querySelector("a") : play).focus({ preventScroll: true }); // yenilenen düğme odağı götürmesin
  }
  async function paint() {
    clearTimeout(timer); const i = a.items[at], img = h("img", { src: i.url, alt: i.caption || "Albüm fotoğrafı", draggable: false }); id = i.id; words();
    await img.decode().catch(() => {}); if (gone || id !== i.id) return; // bu arada başka fotoğrafa geçildi
    const old = front; front = img; stage.append(img);
    const ms = playing ? 900 : 260, fade = animate(img, [{ opacity: 0 }, { opacity: 1 }], { duration: ms, easing: "ease-in-out" });
    if (old) { const out = animate(old, [{ opacity: 1 }, { opacity: 0 }], { duration: ms, easing: "ease-in-out", fill: "forwards" }); if (out) out.onfinish = out.oncancel = () => old.remove(); else old.remove(); }
    if (fade && playing && !lite()) animate(img, [{ transform: "scale(1)" }, { transform: `scale(1.06) translate(${at % 2 ? 1 : -1}%, 0)` }], { duration: HOLD + 1000, easing: "linear" }); // hafif yaklaşma
    const next = a.items[(at + 1) % a.items.length]; if (next && next !== i) new Image().src = next.url;
    wait();
  }
  win.el.addEventListener("keydown", e => { if (e.target.closest("dialog") !== win.el || e.target.matches("input, textarea")) return; const k = { ArrowLeft: () => step(-1), ArrowRight: () => step(1), " ": toggle }[e.key]; if (k && !(e.key === " " && e.target.matches("button, a"))) { e.preventDefault(); k(); } });
  let sx = null; stage.addEventListener("pointerdown", e => { sx = e.clientX; }); stage.addEventListener("pointerup", e => { const d = e.clientX - sx; if (sx !== null && Math.abs(d) > 50) step(d > 0 ? -1 : 1); else if (e.target === stage) win.close(); sx = null; });
  document.addEventListener("visibilitychange", wait);
  label(); paint();
  return { refresh(fresh) { a = fresh; if (!a.items.length) return win.close(); const n = a.items.findIndex(i => i.id === id); label(); if (n >= 0) { at = n; words(); } else { at = Math.min(at, a.items.length - 1); paint(); } } };
}

/** Sohbetteki mesajın fotoğraflarını seçilen albüme koyar. */
export async function addToAlbum(m) {
  const pics = m.attachments.filter(x => x.type.startsWith("image/")), all = (await api.get(`/channels/${m.channel_id}/albums`)).filter(a => mayAdd(a.channel_id)), list = h("div.al-pick");
  const put = async a => { const r = await api.post(`/albums/${a.id}/items`, { message_id: m.id, items: pics.map(({ url, w, h }) => ({ url, w, h })) }); toast(r.added ? `${r.added} fotoğraf ${a.name} albümüne eklendi.` : `Zaten ${a.name} albümünde.`, { kind: "ok", action: { label: "Albümü aç", run: () => openAlbums(m.channel_id, a.id) } }); win.close(); };
  const win = modal({ title: "Albüme ekle", subtitle: pics.length > 1 ? `${pics.length} fotoğraf` : "", size: "small", body: list });
  add(list, all.map(a => h("button.al-row", { type: "button", onclick: busy(() => put(a)) }, a.covers[0] ? h("img", { src: a.covers[0], alt: "" }) : h("span", null, icon("images", 20)), h("span.grow", null, h("b.ellipsis", null, a.name), h("small.ellipsis", null, `${a.count} fotoğraf, ${where(a)}`)))),
    button("Yeni albüm", busy(async () => { const a = await create(m.channel_id); if (a) await put(a); }), { icon: "folder-plus", kind: all.length ? "" : "primary" }));
}
