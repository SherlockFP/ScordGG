// Masaüstü uygulamasındaki ekran ve pencere seçici. Tarayıcıda window.scordDesktop yoktur, yalnızca deskTip kullanılır.
import { pref, setPref } from "../store.js";
import { fill, h, icon, iconButton, segmented, toast } from "../ui.js";

const desk = window.scordDesktop, kindOf = id => id.split(":")[0];
let last = ""; // son paylaşılan kaynak; bu oturumda açık kaldıkça "Hızlı başlat" onu kullanır

const take = async id => { const open = await desk.choose(id, pref("screenAudio")); if (open) last = id; return open; };
/** Canlı önizlemeli ızgara. onpick(seçili mi), onstart(): çift tıklama ya da Enter → {el, choose, ready, stop} */
export function sourcePicker({ onpick, onstart }) {
  const cards = new Map(), grid = h("div.src-grid", { role: "radiogroup", "aria-label": "Yayın kaynağı" }), empty = h("p.src-empty", { role: "status" }, "Ekranlar ve pencereler aranıyor…"), hint = h("p.share-note");
  let kind = "screen", picked = "", timer, off = false;
  const paint = () => {
    for (const [id, c] of cards) c.el.hidden = kindOf(id) !== kind;
    const any = [...cards.keys()].some(id => kindOf(id) === kind);
    empty.hidden = any; if (!any && cards.size) empty.textContent = kind === "window" ? "Açık pencere bulunamadı. Simge durumuna küçültülen pencereler burada görünmez." : "Ekran bulunamadı.";
    fill(hint, kind === "window" && pref("screenFps") > 60 && desk.platform === "win32" ? [icon("info", 16), h("span", null, "Windows tek pencereyi yaklaşık 60 karede verir. Daha hızlı yayın için Ekranlar sekmesinden oyunun açık olduğu ekranı seç.")] : null);
  };
  const pick = id => { picked = id; onpick(!!id); };
  const make = (s, n) => {
    const img = h("img", { alt: "", draggable: false }), name = h("b.ellipsis"), input = h("input", { type: "radio", name: "src", value: s.id, onchange: () => pick(s.id) });
    const el = h("label.src", { ondblclick: () => { input.checked = true; pick(s.id); onstart(); }, onkeydown: e => { if (e.key === "Enter") { e.preventDefault(); input.checked = true; pick(s.id); onstart(); } } },
      input, h("span.src-view", null, icon("monitor-up", 26), img), h("span.src-name", null, s.icon && h("img", { src: s.icon, alt: "", width: 18, height: 18 }), name, s.hz ? h("small", null, `${s.width}×${s.height}, ${s.hz} Hz`) : null));
    return { el, update: d => { if (d.thumb) img.src = d.thumb; img.hidden = !d.thumb; name.textContent = kindOf(d.id) === "screen" ? `Ekran ${n}${d.main ? " (ana)" : ""}` : d.name; el.title = name.textContent; } };
  };
  const draw = list => {
    for (const [id, c] of cards) if (!list.some(s => s.id === id)) { c.el.remove(); cards.delete(id); if (picked === id) pick(""); }
    let n = 0;
    for (const s of list) {
      if (kindOf(s.id) === "screen") n++;
      if (!cards.has(s.id)) { const c = make(s, n); cards.set(s.id, c); grid.append(c.el); }
      cards.get(s.id).update(s);
    }
    paint();
  };
  const load = async () => {
    try { const list = await desk.sources(); if (off) return; draw(list); }
    catch (e) { if (!off && !cards.size) { empty.hidden = false; empty.textContent = "Kaynaklar alınamadı. Pencereyi kapatıp yeniden dene."; console.warn(e); } }
    if (!off) timer = setTimeout(load, 2000);
  };
  load(); paint();
  return {
    el: h("div.src-picker", null, h("div.src-head", null, segmented([["screen", "Ekranlar"], ["window", "Pencereler"]], kind, v => {
      kind = v; if (picked && kindOf(picked) !== v) { grid.querySelector("input:checked").checked = false; pick(""); } paint();
    }, "Kaynak türü")), grid, empty, hint),
    ready: () => !!picked,
    stop: () => { off = true; clearTimeout(timer); },
    async choose() { if (await take(picked)) return true; toast("Seçtiğin pencere kapanmış. Başka bir kaynak seç.", { kind: "error" }); return false; },
  };
}
/** Son kaynağı yeniden seçer → hâlâ açık mı */
sourcePicker.again = async () => !!last && take(last).catch(() => false);

/** Windows'taki tarayıcıya uygulamayı haber veren sessiz satır; kapatılınca bir daha çıkmaz. */
export function deskTip() {
  if (desk || !pref("deskTip") || !/Windows/.test(navigator.userAgent)) return null;
  const el = h("p.desk-tip", null, icon("download", 16), h("span", null, h("a", { href: "https://github.com/SherlockFP/ScordGG/releases/latest", target: "_blank", rel: "noopener noreferrer" }, "SCORD masaüstü uygulaması"), " ile kaynağı doğrudan SCORD içinde seçersin, monitörün hızlıysa ekranı 60 fps üstünde paylaşmayı dener. İmzasız olduğu için Windows ilk açılışta uyarır."),
    iconButton("x", "Bu öneriyi gizle", () => { setPref("deskTip", false); el.remove(); }, { class: "small" }));
  return el;
}
