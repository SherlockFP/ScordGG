// Doğrudan gönderim arayüzü: özel sohbetin altındaki aktarım kartları ve onay penceresi. Aktarımın kendisi direct.js içindedir.
import { S, channel, dmPeer, on, user } from "../store.js";
import { busy, button, confirmBox, fileSize, fill, h, icon, iconButton, oops, setIcon } from "../ui.js";
import { BLOB_MAX, dismiss, fits, offer, running, transfers } from "../direct.js";

/** Seçilen dosyaları önerir. ask: yükleme sınırını aşan dosya için önce sorar. */
export async function sendDirect(channelId, files, ask = false) {
  if (!files?.length) return;
  const peer = user(dmPeer(channel(channelId)).id).name;
  if (ask && !await confirmBox({ title: "Doğrudan gönderilsin mi?", label: "Doğrudan gönder",
    body: `${files.length > 1 ? `Seçtiğin ${files.length} dosya` : `${files[0].name} dosyası`} ${Math.round(S.config.max_upload / 1048576)} MB yükleme sınırını aşıyor. İkiniz de açıkken dosya, sunucuya hiç uğramadan senin cihazından ${peer} kişisinin cihazına gidebilir.` })) return;
  try { for (const f of files) offer(channelId, f); } catch (e) { oops(e); }
}

const span = s => s < 60 ? `${Math.max(1, Math.round(s))} sn` : s < 3600 ? `${Math.round(s / 60)} dk` : `${Math.floor(s / 3600)} sa ${Math.round(s % 3600 / 60)} dk`;
function ended(t, name) {
  if (t.code === "rejected") return t.mine ? "Dosyayı almadın." : `${name} dosyayı almak istemedi.`;
  if (t.code === "cancelled") return t.mine ? "Aktarımı iptal ettin." : `${name} aktarımı iptal etti.`;
  return { silent: t.mine ? `${name} yanıt vermedi.` : "Teklifin süresi doldu.", closed: `${name} sayfayı kapattı, aktarım yarıda kaldı.`, offline: `${name} çevrimdışı oldu ve geri dönmedi.`,
    route: "Ağlarınız arasında doğrudan yol bulunamadı. Biriniz başka bir ağa geçince yeniden deneyin.", refused: "Bu kişiye dosya gönderemezsin.",
    file: t.mine ? "Dosya okunamadı. Taşınmış ya da değiştirilmiş olabilir." : `${name} dosyayı okuyamadı, aktarım durdu.`,
    disk: t.mine ? "Dosya diske yazılamadı. Boş alanını kontrol et." : `${name} dosyayı diskine yazamadı.`, corrupt: "Gelen veri bozuk çıktı, aktarım durduruldu." }[t.code] || "Aktarım yarıda kaldı.";
}
function save(t) {
  const a = h("a", { href: URL.createObjectURL(t.result), download: t.name });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}
on("direct:done", t => { if (t.result) save(t); }); // diske akıtılamayan dosya bitince indirme olarak kaydedilir

function card(t) {
  const name = () => user(t.peer).name, text = h("small", { role: "status" }), numbers = h("small.dt-num"), bar = h("i.dt-bar", { role: "progressbar", "aria-label": `${t.name} aktarımı`, "aria-valuemin": 0, "aria-valuemax": 100 });
  const mark = h("span.dt-icon", null, icon(t.out ? "file-up" : "file-down", 20)), acts = h("div.dt-acts"), note = h("small.dt-note");
  const el = h("article.dt", { "aria-label": `${t.name}, doğrudan gönderim` }, mark, h("div.dt-main", null, h("b.ellipsis", { title: t.name }, t.name), text, numbers, note), acts, bar);
  let shown = "";
  function paint() {
    const { state } = t, live = state === "active", part = t.size ? t.done / t.size : 0;
    el.style.setProperty("--p", state === "done" ? 1 : part); bar.setAttribute("aria-valuenow", Math.round(part * 100));
    numbers.textContent = live ? [`${fileSize(t.done)} / ${fileSize(t.size)}`, t.speed && `${fileSize(t.speed)}/sn`, t.left !== null && t.speed && `${span(t.left)} kaldı`].filter(Boolean).join(" · ") : "";
    const key = state + t.away;
    if (key === shown) return;
    shown = key; el.dataset.state = state; numbers.hidden = !live;
    const size = fileSize(t.size), blocked = !t.out && !fits(t.size);
    text.textContent = { offer: t.away ? (t.out ? `${name()} çevrimdışı. Dönünce yeniden sorulacak.` : `${name()} çevrimdışı oldu. Dönerse dosyayı alabilirsin.`) : t.out ? `${size}. ${name()} kabul edince başlar.` : `${size}. ${name()} doğrudan cihazından göndermek istiyor.`,
      connecting: "Doğrudan bağlantı kuruluyor…", active: t.out ? `${name()} kişisine doğrudan gidiyor` : `${name()} kişisinden doğrudan geliyor`, waiting: "Bağlantı koptu. Geri gelince kaldığı yerden sürer.", saving: "Dosya kaydediliyor…",
      done: `${size}. ${t.out ? `${name()} dosyayı aldı` : "Dosya geldi"}${t.checked && !t.out ? ", bütünlüğü doğrulandı." : "."}`, ended: ended(t, name()) }[state];
    note.textContent = state !== "offer" || t.out ? "" : blocked ? `Bu tarayıcı doğrudan gelen dosyalarda en çok ${fileSize(BLOB_MAX)} alabiliyor. Bilgisayarda Chrome ya da Edge ile sınır yoktur.` : "Kabul edersen cihazlarınız doğrudan bağlanır ve IP adresiniz birbirinize görünür.";
    note.hidden = !note.textContent;
    setIcon(mark, state === "done" ? "circle-check" : state === "ended" ? "circle-x" : t.out ? "file-up" : "file-down");
    fill(acts, state === "offer" && !t.out ? [button("Reddet", () => { t.end("rejected"); dismiss(t); }, { kind: "small ghost" }), !blocked && button("Kabul et", busy(() => t.accept()), { kind: "small primary", disabled: t.away })]
      : state === "offer" || running(t) && state !== "saving" ? button("İptal et", () => t.end("cancelled"), { kind: "small ghost" })
      : state === "saving" ? null : [state === "done" && t.result && button("Kaydet", () => save(t), { kind: "small", icon: "download" }),
        state === "ended" && t.out && t.code !== "refused" && button("Yeniden gönder", () => { try { offer(t.channelId, t.file); dismiss(t); } catch (e) { oops(e); } }, { kind: "small" }), iconButton("x", "Kapat", () => dismiss(t), { class: "small" })]);
  }
  paint();
  return { el, paint };
}

/** Sohbetin aktarım kartları → {el, destroy} */
export function directDock(channelId) {
  const el = h("div.direct-dock", { hidden: true }), cards = new Map();
  const sync = t => {
    if (t.channelId !== channelId) return;
    if (!transfers.has(t.id)) { cards.get(t.id)?.el.remove(); cards.delete(t.id); }
    else if (cards.has(t.id)) cards.get(t.id).paint();
    else { const c = card(t); cards.set(t.id, c); el.append(c.el); el.scrollTop = el.scrollHeight; }
    el.hidden = !cards.size;
  };
  transfers.forEach(sync);
  const off = on("direct", sync);
  return { el, destroy: off };
}
