// Çeviri: gelen mesajı tıklayınca, yazdığını (açıkken) gönderirken çevirir. Metin tarayıcıdan doğrudan Google'a gider, SCORD sunucusundan geçmez;
// bu yüzden her ikisi de kullanıcı istemeden çalışmaz ve ilk kullanımda sorulur.
import { on, pref, setPref } from "../store.js";
import { busy, button, confirmBox, field, fill, h, icon, iconButton, popover, select, spinner, toggle } from "../ui.js";
import { format } from "../format.js";

export const LANGS = [["tr", "Türkçe"], ["en", "İngilizce"], ["de", "Almanca"], ["fr", "Fransızca"], ["es", "İspanyolca"], ["it", "İtalyanca"], ["nl", "Felemenkçe"], ["pt", "Portekizce"], ["ru", "Rusça"], ["uk", "Ukraynaca"], ["ar", "Arapça"], ["fa", "Farsça"], ["az", "Azerbaycanca"], ["ja", "Japonca"], ["ko", "Korece"], ["zh-CN", "Çince"]];
export const langName = id => LANGS.find(l => l[0] === id)?.[1] || id.toUpperCase();
// Kod, bahsetme, emoji ve bağlantı çevrilmez; satırlar yerinde kalır
const KEEP = /(```[^]*?```|`[^`\n]*`|<(?:@&?|#)\d+>|<:\w+:\d+>|@(?:everyone|here)\b|https?:\/\/\S+|\n)/;

/** → {text, from}. Çevrilecek harf yoksa metni olduğu gibi döndürür. */
export async function translate(text, to) {
  const parts = text.split(KEEP), at = parts.flatMap((p, i) => i % 2 === 0 && /\p{L}/u.test(p) ? [i] : []);
  if (!at.length) return { text, from: to };
  const fail = () => { throw new Error("Çeviri servisi yanıt vermedi. Birazdan tekrar dene."); };
  const res = await fetch(`https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${to}&dt=t`, { method: "POST", credentials: "omit", referrerPolicy: "no-referrer", body: new URLSearchParams({ q: at.map(i => parts[i].trim()).join("\n") }), signal: AbortSignal.timeout(10_000) }).catch(fail);
  const data = res.ok ? await res.json().catch(fail) : fail();
  // shortcut: bahsetmenin iki yanı ayrı satır gibi çevrilir, bağlam biraz kaybolur; resmî bir çeviri anahtarı alınırsa işaretli metin gönderin
  const lines = (data[0] || []).map(x => x[0]).join("").split("\n");
  if (lines.length !== at.length) fail();
  at.forEach((i, n) => { parts[i] = /^\s*/.exec(parts[i])[0] + lines[n].trim() + /\s*$/.exec(parts[i])[0]; });
  return { text: parts.join(""), from: data[2] || "" };
}

/** Google'a gönderme izni: bir kez sorulur, hesapta saklanır. */
export async function consent() {
  if (pref("translateOk")) return true;
  const ok = await confirmBox({ title: "Google Çeviri kullanılsın mı?", body: "Çevrilecek metin tarayıcından doğrudan Google'a gönderilir ve Google onu kendi kurallarına göre işler. Yalnızca senin seçtiğin metin gider, SCORD hiçbir mesajı kendiliğinden çevirmez.", label: "Kabul et ve çevir" });
  if (ok) setPref("translateOk", true);
  return ok;
}

const done = new Map(); // mesaj metni + dil → çeviri; aynı mesaj ikinci kez gönderilmez
export async function translateMessage(el) {
  const { m } = el;
  if (!await consent()) return;
  el.querySelector(".msg-translated")?.remove();
  const to = pref("translateRead"), key = `${to}:${m.content}`, body = h("div", null, spinner()), box = h("div.msg-translated", { role: "status" }, icon("languages", 15), body);
  el.content.append(box);
  try {
    if (!done.has(key)) { done.set(key, await translate(m.content, to)); if (done.size > 200) done.delete(done.keys().next().value); }
    const r = done.get(key), same = r.text.trim() === m.content.trim();
    fill(body, h("div.msg-text", null, same ? "Bu mesaj zaten bu dilde görünüyor." : format(r.text, { channelId: m.channel_id })), h("small", null, `Google Çeviri, ${r.from ? `${langName(r.from)} → ` : ""}${langName(to)} `, h("button.linkish", { type: "button", onclick: () => box.remove() }, "Gizle")));
  } catch (e) { fill(body, h("small", null, `${e.message} `, h("button.linkish", { type: "button", onclick: () => translateMessage(el) }, "Tekrar dene"))); }
}

// ── Yazarken çevir ── Yalnızca açıldığı sohbette ve sayfa açık kaldıkça geçerlidir: unutulup özel bir sohbeti çevirmesin.
const typing = new Set();
export const translating = id => typing.has(id);
export function typingPop(anchor, id, onchange) {
  const lang = select(LANGS, pref("translateTo"), v => { setPref("translateTo", v); onchange(); });
  const row = toggle("Yazarken çevir", typing.has(id), async v => {
    const input = row.querySelector("input");
    if (v) { input.checked = false; pop.close(); if (!await consent()) return; typing.add(id); } else typing.delete(id);
    onchange();
  }, "Yalnızca bu sohbette, sayfayı kapatana kadar.");
  const pop = popover(anchor, h("div.tr-pop", null, row, field("Şu dile", lang), h("p.muted", null, "Gönder dediğinde mesajın Google'a gidip çevrilir, sohbete çevirisi yazılır.")), { side: "top" });
}
