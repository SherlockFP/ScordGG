// Taslaklar: her cihazda yerel durur, sunucu üzerinden kişinin öteki cihazlarıyla eşitlenir. Kimsenin yazdığı sormadan ezilmez.
import * as api from "./api.js";
import { S, emit, on, pref } from "./store.js";

const LOCAL = "scord_drafts", SYNC = "scord_draft_sync", OWNER = "scord_draft_user", WAIT = 1500;
const load = key => { try { return JSON.parse(localStorage.getItem(key)) || {}; } catch { return {}; } }; // her seferinde okunur: başka sekme de yazmış olabilir
const store = (key, all, id, value) => { if (value) all[id] = value; else delete all[id]; localStorage.setItem(key, JSON.stringify(all)); };
const setLocal = (key, text) => store(LOCAL, load(LOCAL), key, text), setSync = (key, v, c) => store(SYNC, load(SYNC), key, v ? { v, c } : null);
const timers = new Map(), flying = new Map(), clashes = new Map(); // anahtar → sunucuya giden metin; anahtar → öteki cihazın metni
const keyOf = d => d.thread_id ? `${d.channel_id}:${d.thread_id}` : String(d.channel_id);

export const readDraft = key => load(LOCAL)[key] || "";
/** Öteki cihazda kalan farklı metin ya da "". */
export const clashOf = key => clashes.get(key) || "";
export const settle = key => clashes.delete(key);
export function writeDraft(key, text) {
  if (text === readDraft(key)) return;
  setLocal(key, text); later(key);
}
function later(key, ms = WAIT) { if (!pref("draftSync")) return; clearTimeout(timers.get(key)); timers.set(key, setTimeout(push, ms, key)); }
async function push(key) {
  timers.delete(key);
  if (!S.online || flying.has(key) || !pref("draftSync")) return; // bağlanınca "ready" kalanları gönderir
  const text = readDraft(key), known = load(SYNC)[key] || { v: 0, c: "" }, [channel, thread] = key.split(":").map(Number);
  if (text === known.c) return;
  flying.set(key, text);
  try {
    const r = await api.put(`/channels/${channel}/draft`, { content: text, thread_id: thread || null, base: known.v });
    if (r.conflict) { setSync(key, r.v, r.conflict.content); clash(key, r.conflict.content); } else setSync(key, r.v, text);
  } catch (e) { if (e.status === 404) setSync(key, 0); flying.delete(key); if (e.status === 429) later(key, 15_000); return; }
  flying.delete(key);
  if (!clashes.has(key) && readDraft(key) !== text) later(key); // beklerken yazmaya devam etti
}
function clash(key, text) { clashes.set(key, text); emit("draft:clash", key); }

function receive(d, v = d.v) {
  const key = keyOf(d), text = d.content, mine = readDraft(key), known = load(SYNC)[key] || { v: 0, c: "" };
  if (flying.get(key) === text) return; // kendi yazdığımızın yankısı; sonucu push() işler
  setSync(key, v, text);
  if (mine === known.c || mine === text) { setLocal(key, text); emit("draft:remote", { key, text }); } // aynı tarayıcının öteki sekmesi de kutusunu yeniler
  else if (!text || v === known.v) later(key, 0); // ötekinde gönderildi ya da silindi, buradaki yeni metin durur
  else clash(key, text);
}
on("draft", d => { if (pref("draftSync")) receive(d); });
on("ready", () => {
  const owner = localStorage.getItem(OWNER);
  if (owner && owner !== String(S.me.id)) { localStorage.removeItem(LOCAL); localStorage.removeItem(SYNC); } // oturumu düşen başka hesabın taslağı
  localStorage.setItem(OWNER, S.me.id);
  if (!pref("draftSync")) return;
  const server = new Map(S.drafts.map(d => [keyOf(d), d]));
  for (const key of new Set([...server.keys(), ...Object.keys(load(LOCAL)), ...Object.keys(load(SYNC))])) {
    const [channel_id, thread_id] = key.split(":").map(Number);
    receive(server.get(key) || { channel_id, thread_id, content: "", v: 0 });
  }
});
on("prefs", key => {
  if (key !== "draftSync") return;
  localStorage.removeItem(SYNC); clashes.clear();
  if (pref("draftSync")) Object.keys(load(LOCAL)).forEach(k => later(k, 0)); else api.del("/me/drafts").catch(e => emit("error", { message: e.message }));
});
addEventListener("pagehide", () => {
  for (const key of timers.keys()) {
    const [channel, thread] = key.split(":").map(Number), known = load(SYNC)[key];
    fetch(`/api/channels/${channel}/draft`, { method: "PUT", keepalive: true, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ content: readDraft(key), thread_id: thread || null, base: known?.v || 0 }) }).catch(() => {});
  }
});
