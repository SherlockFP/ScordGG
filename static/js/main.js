// Başlangıç: oturumu kontrol eder, giriş ekranını ya da uygulamayı açar.
import * as api from "./api.js";
import { S, channel, emit, on, pref, putUser } from "./store.js";
import { connect, disconnect } from "./socket.js";
import { $, button, field, fill, h, iconButton, setIcon, toast } from "./ui.js";
import { scene } from "./art.js";
import { parse } from "./router.js";
import { mountShell, openNav } from "./shell.js";
import { V } from "./voice/engine.js";
import { applyPrefs, arayuz, loadSheet } from "./look.js";
import { importOld } from "./legacy-prefs.js";
import "./perf.js";
import "./away.js";
import "./notify.js";
import "./switcher.js";
import "./views/chat.js";
import "./views/home.js";
import "./views/friends.js";
import "./views/inbox.js";
import "./views/saved.js";
import "./lazy.js";
import "./nerede.js";
import "./eklentiler.js";

const app = $("#app");
let shell = null;

/** Discord'dan dönüşün sonucu (scord/discord.py); adresten bir kez okunur. */
function fromDiscord() { const code = new URLSearchParams(location.search).get("discord"); if (code) history.replaceState(null, "", "/" + location.hash); return code; }

function authScreen(mode = "login") {
  shell?.(); shell = null; document.body.classList.remove("in-app");
  const register = mode === "register";
  const username = h("input.input", { name: "username", autocomplete: "username", required: true, minLength: 3, maxLength: 24, spellcheck: false, autocapitalize: "none", placeholder: "ornek.kullanici" });
  const name = h("input.input", { name: "name", autocomplete: "nickname", maxLength: 32, placeholder: "Arkadaşların seni nasıl görsün?" });
  const password = h("input.input", { type: "password", name: "password", autocomplete: register ? "new-password" : "current-password", required: true, minLength: register ? 8 : 1, maxLength: 200 });
  let face = null; // hazır profil resmi; hesap açılınca yazılır, fotoğraf sonra ayarlardan yüklenebilir
  const faceBtn = button("Profil resmi seç", async () => { const { pickReady } = await import("./views/hazir.js"), v = await pickReady("avatar", face); if (v) { face = v; faceBtn.replaceChildren(h("img", { src: v, width: 40, height: 40, alt: "", style: { borderRadius: "50%" } }), "Değiştir"); } }, { kind: "ghost", icon: "sparkles" });
  const error = h("p.auth-error", { role: "alert" });
  if (fromDiscord()) error.textContent = "Discord girişi tamamlanamadı. Tekrar deneyebilirsin.";
  const discord = h("div", { hidden: true },
    h("a.btn.wide.dc-login", { href: "/api/auth/discord/start" }, "Discord ile giriş yap"),
    h("small.muted", null, "İlk girişte ayrı bir SCORD profili açılır."));
  api.get("/auth/discord/status").then(r => { discord.hidden = !r.enabled; }).catch(() => {});
  const reveal = iconButton("eye", "Parolayı göster", () => {
    const shown = password.type === "text"; password.type = shown ? "password" : "text";
    reveal.setAttribute("aria-label", shown ? "Parolayı göster" : "Parolayı gizle"); setIcon(reveal, shown ? "eye" : "eye-off");
  });
  const submit = button(register ? "Hesap oluştur" : "Giriş yap", null, { kind: "primary wide" });
  submit.type = "submit";
  const form = h("form", { onsubmit: async e => {
    e.preventDefault(); error.textContent = ""; submit.disabled = true; submit.classList.add("loading");
    try {
      await api.post(`/auth/${mode}`, { username: username.value, password: password.value, name: name.value });
      if (register && face) await api.patch("/me", { avatar: face }).catch(() => {}); // hesap açıldı; resim ayarlardan da seçilebilir
      start();
    } catch (err) { error.textContent = err.message; submit.disabled = false; submit.classList.remove("loading"); }
  } },
    h("div", null, h("h1", null, register ? "Aramıza katıl" : "SCORD'a hoş geldin"), h("p.muted", { style: { marginTop: "6px" } }, register ? "Birkaç saniye sürer, e-posta gerekmez." : "Kaldığın yerden devam et.")),
    field("Kullanıcı adı", username, register && "Küçük harf, rakam, nokta ve alt çizgi. En az 3 karakter."),
    register && field("Görünen ad", name), register && faceBtn,
    field("Parola", h("div.pass-wrap", null, password, reveal), register && "En az 8 karakter. Kurtarma e-postası olmadığı için bir yere not et."),
    error, submit, discord,
    h("p.auth-switch", null, register ? "Zaten hesabın var mı? " : "Hesabın yok mu? ", h("button", { type: "button", onclick: () => authScreen(register ? "login" : "register") }, register ? "Giriş yap" : "Hesap oluştur")));
  fill(app, h("div.auth", null, h("div.auth-scene", { "aria-hidden": "true" }, h("div.tablo", null, ["su", "su b", "isik", "isik b", "vapur", "guverte", "yama", "kuyruk", "buhar", "buhar b", "yildiz"].map(c => h("i", { class: c })))),
    h("section.auth-form", null, h("img", { src: "/static/logo.svg", width: 72, height: 72, alt: "" }), form)));
  username.focus();
}

function start() {
  const note = h("span.muted", { role: "status" }, "Bağlanıyor…");
  setTimeout(() => { if (!note.isConnected) return; note.previousElementSibling.replaceWith(scene("bos-kanal", 230)); note.textContent = navigator.onLine ? "Sunucuya ulaşılamıyor, yeniden deneniyor. Sunucu uykudan uyanıyorsa bir dakika sürebilir." : "İnternet bağlantın yok. Bağlanınca kendiliğinden açılır."; }, 8000);
  fill(app, h("div.splash", null, h("img.logo", { src: "/static/logo.svg", width: 72, height: 72, alt: "" }), note));
  const asked = Date.now(), [, id, more] = /^#\/k\/(\d+)(\/)?/.exec(location.hash) || [];
  if (id && !more) api.warm(`/channels/${id}/messages?limit=50`, r => Date.now() - asked < 15_000 && (r.messages.at(-1)?.id || 0) >= (channel(+id)?.last_message_id || 0)); // mesajlar oturumla yan yana gelir, bir tur beklenmez
  connect();
}

const loadStreet = async () => { const [m, ok] = await Promise.all([import("./street.js"), loadSheet("street")]); if (!ok) throw new Error("street.css"); return m.street; };
if (arayuz() === "sokak") loadStreet().catch(() => {}); // oturum gelirken iner
/** Seçili arayüzü takar. Sökme ve takma aynı anda olur: açık sohbet, taslak, kaydırma ve arama kesilmez. */
async function mount() {
  let layout = null;
  if (arayuz() === "sokak") try { layout = await loadStreet(); } catch (e) { console.warn(e); toast("Sokak yüklenemedi, klasik arayüz açıldı.", { kind: "error" }); }
  if (!S.me || layout && arayuz() !== "sokak") return;
  const first = !shell;
  shell?.(); shell = mountShell(app, layout); document.body.classList.add("in-app");
  if (layout && first && S.route.name === "home" && (S.servers.size || [...S.relations.values()].some(r => r.kind === "friend"))) openNav(); // adreste yer yoksa bütün sokak karşılar
  emit("arayuz:ready");
  if (first) { offer(); const code = fromDiscord(); if (code) import("./views/discord-hesap.js").then(m => m.arrived(code)).catch(() => {}); }
}
on("arayuz", mount);
/** Yeni arayüz bir kez önerilir: çevresi olana, aramada değilken. İlk gününde olan önce SCORD'u tanısın (kimlik, açılış anını taşır: core.py new_id). */
const offer = () => setTimeout(() => { if (S.me && Date.now() - (S.me.id / 1024 + 1_704_067_200_000) > 864e5 && !pref("arayuzSoruldu") && arayuz() === "klasik" && !V.channelId && (S.servers.size || S.relations.size)) import("./views/layout-pick.js").then(m => m.offerStreet()).catch(() => {}); }, 6000);

on("ready", () => {
  S.route = parse();
  putUser(S.me); importOld();
  if (!shell) mount();
  else if (!["friends", "home"].includes(S.route.name)) emit("route", S.route); // yeniden bağlanınca açık görünüm eksik olanı baştan alır; bu ikisi "ready" ile kendini tazeler, yazılan yazı silinmesin
});
on("unauthorized", () => { disconnect(); S.me = null; authScreen(/^#\/(davet|ekle)\//.test(location.hash) ? "register" : "login"); });
on("error", d => toast(d.message, { kind: "error" }));

export async function logout() {
  await api.post("/auth/logout");
  localStorage.removeItem("scord_look"); localStorage.removeItem("scord_drafts"); localStorage.removeItem("scord_draft_sync");
  location.hash = ""; location.reload();
}

applyPrefs();
start(); // oturum yoksa "unauthorized" gelir ve giriş ekranı açılır
