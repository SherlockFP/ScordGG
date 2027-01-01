// Başlangıç: oturumu kontrol eder, giriş ekranını ya da uygulamayı açar.
import * as api from "./api.js";
import { S, emit, on, putUser } from "./store.js";
import { connect, disconnect } from "./socket.js";
import { $, button, field, fill, h, iconButton, setIcon, toast } from "./ui.js";
import { scene } from "./art.js";
import { parse } from "./router.js";
import { mountShell } from "./shell.js";
import { applyPrefs } from "./look.js";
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

const app = $("#app");
let shell = null;

function authScreen(mode = "login") {
  shell?.(); shell = null; document.body.classList.remove("in-app");
  const register = mode === "register";
  const username = h("input.input", { name: "username", autocomplete: "username", required: true, minLength: 3, maxLength: 24, spellcheck: false, autocapitalize: "none", placeholder: "ornek.kullanici" });
  const name = h("input.input", { name: "name", autocomplete: "nickname", maxLength: 32, placeholder: "Arkadaşların seni nasıl görsün?" });
  const password = h("input.input", { type: "password", name: "password", autocomplete: register ? "new-password" : "current-password", required: true, minLength: register ? 8 : 1, maxLength: 200 });
  let face = null; // hazır profil resmi; hesap açılınca yazılır, fotoğraf sonra ayarlardan yüklenebilir
  const faceBtn = button("Profil resmi seç", async () => { const { pickReady } = await import("./views/hazir.js"), v = await pickReady("avatar", face); if (v) { face = v; faceBtn.replaceChildren(h("img", { src: v, width: 40, height: 40, alt: "", style: { borderRadius: "50%" } }), "Değiştir"); } }, { kind: "ghost", icon: "sparkles" });
  const error = h("p.auth-error", { role: "alert" });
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
    error, submit,
    h("p.auth-switch", null, register ? "Zaten hesabın var mı? " : "Hesabın yok mu? ", h("button", { type: "button", onclick: () => authScreen(register ? "login" : "register") }, register ? "Giriş yap" : "Hesap oluştur")));
  fill(app, h("div.auth", null,
    h("section.auth-form", null, h("img", { src: "/static/logo.svg", width: 72, height: 72, alt: "" }), form)));
  username.focus();
}

function start() {
  const note = h("span.muted", { role: "status" }, "Bağlanıyor…");
  setTimeout(() => { if (!note.isConnected) return; note.previousElementSibling.replaceWith(scene("bos-kanal", 230)); note.textContent = navigator.onLine ? "Sunucuya ulaşılamıyor, yeniden deneniyor. Sunucu uykudan uyanıyorsa bir dakika sürebilir." : "İnternet bağlantın yok. Bağlanınca kendiliğinden açılır."; }, 8000);
  fill(app, h("div.splash", null, h("img.logo", { src: "/static/logo.svg", width: 72, height: 72, alt: "" }), note));
  connect();
}

on("ready", () => {
  S.route = parse();
  putUser(S.me); importOld();
  if (!shell) { shell = mountShell(app); document.body.classList.add("in-app"); }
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
