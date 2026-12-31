// Başlangıç: oturumu kontrol eder, giriş ekranını ya da uygulamayı açar.
import * as api from "./api.js";
import { S, emit, on, pref, putUser } from "./store.js";
import { connect, disconnect } from "./socket.js";
import { $, button, field, fill, h, iconButton, setIcon, toast } from "./ui.js";
import { parse } from "./router.js";
import { mountShell } from "./shell.js";
import "./notify.js";
import "./switcher.js";
import "./views/chat.js";
import "./views/home.js";
import "./views/friends.js";
import "./views/feed.js";
import "./views/inbox.js";
import "./views/saved.js";
import "./views/discover.js";
import "./views/events.js";
import "./views/leaderboard.js";
import "./views/word.js";

const app = $("#app");
let shell = null;

export function applyPrefs() {
  const root = document.documentElement, st = S.me?.settings || JSON.parse(localStorage.getItem("scord_look") || "{}");
  const get = k => S.me ? pref(k) : st[k];
  root.dataset.theme = get("theme") || "klasik";
  root.dataset.motion = get("motion") || "tam";
  root.dataset.density = get("density") || "rahat";
  document.body.dataset.bg = get("background") || "yok";
  root.style.setProperty("--msg-size", `${get("fontSize") || 15}px`);
  const accent = get("accent");
  if (accent) {
    root.style.setProperty("--accent", accent);
    const [r, g, b] = [1, 3, 5].map(i => parseInt(accent.slice(i, i + 2), 16) / 255).map(c => c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4);
    root.style.setProperty("--on-accent", .2126 * r + .7152 * g + .0722 * b > .18 ? "#15120b" : "#fff");
    root.style.setProperty("--accent-grad", "none");
  } else { root.style.removeProperty("--accent-grad"); root.style.removeProperty("--accent"); root.style.removeProperty("--on-accent"); }
  if (S.me) localStorage.setItem("scord_look", JSON.stringify(Object.fromEntries(["theme", "motion", "density", "background", "fontSize", "accent"].map(k => [k, pref(k)]))));
}
on("prefs me_update ready", applyPrefs);

function authScreen(mode = "login") {
  shell?.(); shell = null;
  const register = mode === "register";
  const username = h("input.input", { name: "username", autocomplete: "username", required: true, minLength: 3, maxLength: 24, spellcheck: false, autocapitalize: "none", placeholder: "ornek.kullanici" });
  const name = h("input.input", { name: "name", autocomplete: "nickname", maxLength: 32, placeholder: "Arkadaşların seni nasıl görsün?" });
  const password = h("input.input", { type: "password", name: "password", autocomplete: register ? "new-password" : "current-password", required: true, minLength: register ? 8 : 1, maxLength: 200 });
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
      start();
    } catch (err) { error.textContent = err.message; submit.disabled = false; submit.classList.remove("loading"); }
  } },
    h("div", null, h("h1", null, register ? "Aramıza katıl" : "SCORD'a hoş geldin"), h("p.muted", { style: { marginTop: "6px" } }, register ? "Birkaç saniye sürer, e-posta gerekmez." : "Kaldığın yerden devam et.")),
    field("Kullanıcı adı", username, register && "Küçük harf, rakam, nokta ve alt çizgi. En az 3 karakter."),
    register && field("Görünen ad", name),
    field("Parola", h("div.pass-wrap", null, password, reveal), register && "En az 8 karakter. Kurtarma e-postası olmadığı için bir yere not et."),
    error, submit,
    h("p.auth-switch", null, register ? "Zaten hesabın var mı? " : "Hesabın yok mu? ", h("button", { type: "button", onclick: () => authScreen(register ? "login" : "register") }, register ? "Giriş yap" : "Hesap oluştur")));
  fill(app, h("div.auth", null,
    h("section.auth-form", null, h("img", { src: "/static/logo.svg", width: 72, height: 72, alt: "" }), form)));
  username.focus();
}

function start() {
  fill(app, h("div.splash", null, h("img.logo", { src: "/static/logo.svg", width: 72, height: 72, alt: "" }), h("span.muted", { role: "status" }, "Bağlanıyor…")));
  connect();
}

on("ready", () => {
  S.route = parse();
  putUser(S.me);
  if (!shell) shell = mountShell(app);
  else if (!["friends", "home"].includes(S.route.name)) emit("route", S.route); // yeniden bağlanınca açık görünüm eksik olanı baştan alır; bu ikisi "ready" ile kendini tazeler, yazılan yazı silinmesin
});
on("unauthorized", () => { disconnect(); S.me = null; authScreen(/^#\/(davet|ekle)\//.test(location.hash) ? "register" : "login"); });
on("error", d => toast(d.message, { kind: "error" }));

export async function logout() {
  await api.post("/auth/logout");
  localStorage.removeItem("scord_look"); localStorage.removeItem("scord_drafts");
  location.hash = ""; location.reload();
}

applyPrefs();
start(); // oturum yoksa sunucu 4001 ile kapatır ve giriş ekranı açılır
