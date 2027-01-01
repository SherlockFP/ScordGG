// Arayüz seçimi: ayarlardaki iki hareketli önizleme ve bir kez gösterilen öneri.
import { S, on, pref, setPref } from "../store.js";
import { button, fill, h, icon, toast } from "../ui.js";
import { openNav } from "../shell.js";
import { arayuz, loadSheet, setArayuz } from "../look.js";

const KINDS = [["klasik", "Klasik", "Solda sunucular ve kanallar, ortada sohbet."], ["sokak", "Sokak", "Sunucular bina, kanallar pencere. Sohbet ekranı kaplar, sokak altta durur."]];
/** Küçük maket: öğeler yalnızca dönüşüm ve saydamlıkla oynar. */
const model = kind => h("div.ly-view", { "data-kind": kind, "aria-hidden": "true" }, kind === "klasik"
  ? [h("i.ly-rail"), h("i.ly-side"), h("i.ly-pick")] : [[30, 58, 44, 36, 50].map((w, n) => h("span.ly-house", { style: { "--w": `${w}px`, "--n": n } }, h("i"), h("i"), h("i"), h("i"))), h("i.ly-me"), h("i.ly-ground")],
  h("div.ly-chat", null, [70, 46, 82].map((w, n) => h("i", { style: { width: `${w}%`, "--n": n } }))));

/** → {el, destroy} */
export function layoutPicker() {
  loadSheet("street");
  const el = h("div.ly-picks", { role: "radiogroup", "aria-label": "Arayüz" }), draw = () => fill(el, KINDS.map(([id, name, text]) => h("button.ly", { type: "button", role: "radio", "aria-checked": String(arayuz() === id), onclick: () => { if (arayuz() !== id) choose(id); } }, model(id), h("b", null, name), h("small", null, text))));
  const off = on("arayuz", () => { const had = el.contains(document.activeElement); draw(); if (had) el.querySelector('[aria-checked="true"]').focus(); });
  draw(); return { el, destroy: off };
}
function choose(id) { setPref("arayuzSoruldu", true); setArayuz(id); }

/** Yeni arayüzü bir kez önerir; iki düğme de bir daha sordurmaz. */
export async function offerStreet() {
  await loadSheet("street"); if (!S.me || pref("arayuzSoruldu")) return;
  const card = h("aside.ly-offer", { role: "dialog", "aria-label": "Yeni arayüz" }, model("sokak"), h("div", null, h("h3", null, "Yeni bir arayüz var: Sokak"), h("p", null, "Aynı hesap, aynı ayarlar, bambaşka bir düzen."), h("div.row", null, button("Dene", () => { done(); choose("sokak"); const off = on("arayuz:ready", () => { off(); openNav();
    toast("Sokaktasın. Beğenmezsen bir tıkla dönersin.", { ms: 10_000, action: { label: "Klasiğe dön", run: () => setArayuz("klasik") } }); setTimeout(() => arayuz() === "sokak" && toast("Işığı yanan pencerede okumadığın mesaj var.", { ms: 8000 }), 11_000); }); }, { kind: "primary small" }), button("Kalsın", () => { setPref("arayuzSoruldu", true); done(); }, { kind: "ghost small" }))));
  const done = () => card.remove(), gone = on("arayuz unauthorized", () => { gone(); done(); });
  document.body.append(card);
}
