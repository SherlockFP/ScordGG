// Ayarlar penceresi, özel durum penceresi ve görsel kırpma. Tercihler anında, profil metni "Kaydet" ile yazılır.
import { phone, touchy } from "../touch.js";
import { install, installAsked, setInstallAsked } from "./phone.js";
import * as api from "../api.js";
import { DEFAULTS, S, channel, channelName, focusHour, on, pref, setPref } from "../store.js";
import { $, add, ago, avatar, busy, button, confirmBox, copy, field, fileSize, fill, h, icon, iconButton, modal, oops, pickFile, range, segmented, select, serverIcon, spinner, statusName, timeOf, toast, toggle } from "../ui.js";
import { emojiNode, format } from "../format.js";
import { fold, pickEmoji } from "../emoji.js";
import { slide, spot } from "../motion.js";
import { confetti, scene } from "../art.js";
import { messageEl } from "./message.js";
import { play } from "../sfx.js";
import { SHORTCUTS } from "../switcher.js";
import { forgetAuto, liteOn } from "../perf.js";
import { LOOK, allThemes, applyPrefs, focusMode, setFocusMode, tryTheme } from "../look.js";
import { useTheme } from "./theme-studio.js";
import { themePicker } from "./theme-picker.js";
import { uploadImage } from "./server-modals.js";
import { discordLine } from "./discord-hesap.js";
import { levelValue, levels, pickLevel } from "./notify-level.js";
import { threshold } from "../voice/tune.js";
import { FILTERS } from "../voice/effects.js";
import { playTake, treat } from "../voice/take.js";
import { duckOptions } from "../voice/duck.js";
import { micCheck } from "../voice/stage.js";
import { HOTKEYS, comboOf, conflict, hotkey, keysOf, setHotkey } from "../hotkeys.js";
import { captureShape } from "../voice/engine.js";
import { cameraOptions, screenOptions } from "../voice/share.js";
import { deskTip } from "../voice/picker.js";
import { isSiteAdmin, siteAdmin } from "./site-admin.js";
import { sohbet } from "./settings-chat.js";
import { NAV, SECTIONS } from "./settings-nav.js";
import { focusHours, playEffect } from "../lazy.js";

const ACCENTS = ["#6366f1", "#8b5cf6", "#e5679a", "#ef5350", "#ff7a59", "#f5a524", "#7fb83d", "#2fbfa7", "#45c4d6", "#4ea8f5"];
const MONTHS = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];

// Arama dizini: [bölüm, ekrandaki başlık, ek arama sözcükleri]. Başlık, açılan bölümde aynen bulunur (bkz. jump).
const INDEX = [
  ["hesap", "Kullanıcı adı"], ["hesap", "Parola", "şifre değiştir"], ["hesap", "Açık oturumlar", "cihaz çıkış güvenlik"], ["hesap", "Dosya alanı", "kota depolama yer yükleme"], ["hesap", "Hesabı sil", "kapat kaldır"],
  ["profil", "Profil fotoğrafı", "avatar resim"], ["profil", "Kapak görseli", "banner arka plan"], ["profil", "Profil rengi", "vurgu"], ["profil", "Görünen ad", "isim"], ["profil", "Zamirler"], ["profil", "Hakkında", "biyografi bio"], ["profil", "Doğum günü", "yaş tarih"],
  ["gizlilik", "Sana kim yazabilir?", "dm özel mesaj istek"], ["gizlilik", "Sana kim istek gönderebilir?", "arkadaşlık isteği"], ["gizlilik", "Çevrimiçi durumu", "görünmez boşta rahatsız etme"], ["gizlilik", "Okundu bilgisi", "görüldü mavi tik"], ["gizlilik", "Özel durum", "emoji etkinlik oynuyor"], ["gizlilik", "Engellenenler", "blok"],
  ["gorunum", "Tema", "karanlık açık gece gün okyanus orman renk safir zümrüt özel stüdyo palet karakterli boğaz çay kaset terminal defter kapadokya piksel kar çini uzay lunapark gazete favori rastgele"], ["gorunum", "Arayüz", "sokak klasik yeni düzen bina pencere yerleşim"], ["gorunum", "Otomatik tema", "sistem saat gündüz gece"], ["gorunum", "Kodla ekle", "tema paylaş kod içe aktar"], ["gorunum", "Sohbet görünümü", "balon baloncuk klasik düz mesaj tasarımı"], ["gorunum", "Emoji boyutu", "büyük küçük"], ["gorunum", "Yazı tipi", "font"], ["gorunum", "Arka plan görseli", "duvar kağıdı resim bulanık"], ["gorunum", "Kanal arka planlarını göster", "duvar kağıdı"], ["gorunum", "Arayüz ölçeği", "yakınlaştır zoom büyüt"], ["gorunum", "Yüksek kontrast", "erişilebilirlik okunur"], ["gorunum", "Hareket", "animasyon azalt"], ["gorunum", "Performans modu", "hız kasma fps yavaş donma oyun"], ["gorunum", "Kare ve bellek sayacı", "fps ram performans"], ["gorunum", "Odak modu", "gizle sade"], ["gorunum", "Yayıncı modu", "gizle bulanık davet streamer"], ["gorunum", "Vurgu rengi", "accent renk"], ["gorunum", "Yoğunluk", "sıkı rahat kompakt"], ["gorunum", "Yazı boyutu", "font punto büyük"], ["gorunum", "Sohbet zemini", "arka plan desen noktalı aurora yıldız hareketli"], ["gorunum", "Hareket", "animasyon azalt"],
  ["gorunum", "Enter ile gönder", "klavye mesaj"], ["gorunum", "Hareket yoğunluğu", "animasyon sade coşkulu geçiş"], ["gorunum", "Mesaj efektleri", "konfeti havai fişek kar balon şimşek animasyon kapat"], ["gorunum", "Kutlama sözcükleri", "doğum günü yeni yıl"], ["gorunum", "24 saatlik saat", "zaman biçimi"], ["gorunum", "Fotoğrafları küçülterek gönder", "resim kalite boyut internet veri"], ["gorunum", "Bağlantı önizlemeleri", "youtube gömülü embed"], ["gorunum", "Seviye ve XP", "puan"],
  ["ses", "Mikrofon", "giriş aygıt"], ["ses", "Hoparlör", "kulaklık çıkış aygıt"], ["ses", "Mikrofon düzeyi", "ses yüksekliği"], ["ses", "Çıkış düzeyi", "ses yüksekliği"], ["ses", "Kendini dinle", "mikrofon testi deneme"],
  ["ses", "Konuşma biçimi", "bas konuş ptt ses algılama tuş"], ["ses", "Ses eşiği", "hassasiyet"], ["ses", "Gürültü engelleme"], ["ses", "Yankı giderme"], ["ses", "Otomatik kazanç"], ["ses", "Ses kalitesi", "bit hızı müzik"], ["ses", "Gecikme", "ping tampon"], ["ses", "Kamera", "görüntü video"], ["ses", "Ses filtresi", "bas boost radyo efekt ses değiştirici kalın ince robot yankı telefon fısıltı"], ["ses", "Mikrofon kontrolü", "deneme kayıt ses gelmiyor"], ["ses", "Ses dengeleme", "yükselt kıs eşitle bağıran kısık"], ["ses", "Ne dedi?", "tekrar son 15 saniye geri sar"], ["ses", "Biri konuşurken müziği ve videoyu kıs", "müzik botu izleme ducking"], ["ses", "Yayınımdan klip alınabilsin", "klip"], ["ses", "Kamera görüntüsü", "4k 1080p fps kalite çözünürlük"], ["ses", "Ekran paylaşımı", "fps yayın akıcılık 60 120 144 240 300 4k 1440p 1080p kalite çözünürlük bit hızı sistem sesi netlik"], ["ses", "Küçük önizleme", "yayın kamera kendi"],
  ["bildirim", "Masaüstü bildirimleri", "izin"], ["bildirim", "Uygulama sesleri", "bildirim efekt ses panosu"], ["bildirim", "Ses yüksekliği"], ["bildirim", "Özel mesajlar"], ["bildirim", "Bahsetmeler ve yanıtlar", "mention"], ["bildirim", "Arkadaşlık", "istek el salla"], ["bildirim", "Odak saati", "rahatsız etme süre pomodoro sessiz"], ["bildirim", "Kaçırdıkların özeti", "yokken okunmamış"], ["bildirim", "Sohbete özel bildirimler", "sustur sessiz kanal sunucu bahsetme"],
  ["sohbet", "Göndermeyi geri al", "gönder sil iptal"], ["sohbet", "Biçim çubuğu", "kalın italik"], ["sohbet", "Akıllı yapıştırma", "kod tablo excel dosya"], ["sohbet", "Taslakları cihazlarımda eşitle", "yarım mesaj"], ["sohbet", "Metin kısayolları", "snippet hazır yanıt şablon"], ["sohbet", "Çift tıklayınca tepki ver", "kalp favori emoji"], ["sohbet", "Kaydırarak yanıtla", "dokunmatik"], ["sohbet", "Sık kullandıklarım menülerde başta", "sağ tık"], ["sohbet", "İfadeleri emojiye çevir", "gülücük smiley"], ["sohbet", "Görsel bağlantılarını kendiliğinden aç", "resim link"], ["sohbet", "Çeviri", "dil google ingilizce türkçe yazarken çevir"],
  ["gizlilik", "Nerede olduğunu kim görsün?", "konum aktif sunucu ses kanalı arkadaşlarım gizle"],
  ["eklenti", "Hazır seçimler", "eklenti plugin vencord fakenitro hepsi sade"], ["eklenti", "Özel CSS", "stil kod tema güvenli mod"], ["eklenti", "Metin değiştir", "kural otomatik düzelt"], ["eklenti", "Anahtar sözcük", "bildirim kelime"],
  ["kisayol", "Tek tuşla mikrofon ve ses", "m v kısayol"], ["kisayol", "Ses kısayolları", "tuş değiştir bas konuş mikrofon sağırlaştır klip ne dedi"], ["kisayol", "Klavye kısayolları", "tuş"], ["hakkinda", "Hakkında", "lisans sürüm bağlantı ping"], ["hakkinda", "Masaüstü uygulaması", "windows indir tepsi başlangıç"],
];
const names = Object.fromEntries(SECTIONS);

// ── Parçalar ──
const card = (title, hint, ...children) => h("section.set-card", null, title && h("header", null, h("h3", null, title), hint && h("p", null, hint)), children);
const prefToggle = (key, label, hint) => toggle(label, pref(key), v => setPref(key, v), hint);
const line = (title, hint, control) => h("div.set-line", null, h("div.grow", null, h("b", null, title), hint && h("small", null, hint)), control);
/** Açıklamalı seçim kartları: [[değer, başlık, açıklama, görsel?]]. Ok tuşlarıyla gezilir. */
function choices(options, value, onchange, label, cls = "") {
  const paint = v => [...el.children].forEach(b => { const on = b.dataset.value === String(v); b.setAttribute("aria-checked", String(on)); b.tabIndex = on ? 0 : -1; });
  const el = h("div.choices", { class: cls, role: "radiogroup", "aria-label": label, onkeydown: e => {
    const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]; if (!d) return;
    e.preventDefault(); const list = [...el.children], next = list[(list.indexOf(document.activeElement) + d + list.length) % list.length]; next.focus(); next.click();
  } }, options.map(([v, title, text, art]) => h("button.choice", { type: "button", role: "radio", dataset: { value: v }, onclick: e => { paint(v); onchange(v, e); } }, art, h("span", null, h("b", null, title), text && h("small", null, text)), h("i.tick", null, icon("check", 13)))));
  paint(value);
  return el;
}
function swatches(value, onpick, { none } = {}) {
  const paint = v => el.querySelectorAll("[data-color]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.color === (v || "").toLowerCase())));
  const custom = h("input", { type: "color", value: value || "#6366f1", "aria-label": "Özel renk seç", oninput: e => wrap.style.setProperty("--sw", e.target.value), onchange: e => { paint(e.target.value); onpick(e.target.value); } });
  const wrap = h("label.swatch.custom", { "data-tip": "Özel renk", style: { "--sw": value && !ACCENTS.includes(value) ? value : "transparent" } }, custom, icon("palette", 16));
  const el = h("div.swatches", null, none && h("button.swatch.none", { type: "button", "aria-label": none, "data-tip": none, "data-color": "", onclick: () => { paint(""); onpick(""); } }, icon("refresh-cw", 15)),
    ACCENTS.map(c => h("button.swatch", { type: "button", "aria-label": `Renk ${c}`, "data-color": c, style: { "--sw": c }, onclick: () => { paint(c); onpick(c); } }, icon("check", 16))), wrap);
  paint(value);
  return el;
}
/** Temayı tıklanan noktadan yayılarak değiştirir; tarayıcı desteklemiyorsa anında. */
function reveal(e, fn) {
  const root = document.documentElement;
  if (!document.startViewTransition || getComputedStyle(root).getPropertyValue("--speed").trim() === "0") return fn();
  const r = e?.currentTarget?.getBoundingClientRect(), x = e?.clientX || (r ? r.left + r.width / 2 : innerWidth / 2), y = e?.clientY || (r ? r.top + r.height / 2 : innerHeight / 2);
  root.style.setProperty("--vx", `${x}px`); root.style.setProperty("--vy", `${y}px`); root.classList.add("theme-swap");
  const t = document.startViewTransition(fn);
  t.ready.catch(() => {}); t.finished.finally(() => root.classList.remove("theme-swap"));
}
export const setTheme = (id, e) => reveal(e, () => { tryTheme(null, true); useTheme(id); applyPrefs(); });

// ── Hesabım ──
function hesap(el) {
  const first = S.me.needs_password;
  const current = h("input.input", { type: "password", autocomplete: "current-password", required: true }), next = h("input.input", { type: "password", autocomplete: "new-password", minLength: 8, maxLength: 200, required: true }), again = h("input.input", { type: "password", autocomplete: "new-password", required: true });
  const error = h("p.set-error", { role: "alert" });
  const form = h("form.set-form", { hidden: true, onsubmit: async e => {
    e.preventDefault(); error.textContent = "";
    if (next.value !== again.value) { error.textContent = "Yeni parolalar aynı değil."; return again.focus(); }
    save.disabled = true; save.classList.add("loading");
    try { await api.post(first ? "/auth/discord/password" : "/auth/password", { current: current.value, new: next.value }); if (first) return location.reload(); form.reset(); showForm(false); toast("Parolan değişti. Diğer cihazlardaki oturumların kapatıldı.", { kind: "ok" }); loadSessions(); }
    catch (err) { error.textContent = err.message; } finally { save.disabled = false; save.classList.remove("loading"); }
  } }, h("input", { hidden: true, autocomplete: "username", value: S.me.username }), !first && field("Şu anki parola", current), h("div.set-two", null, field("Yeni parola", next, "En az 8 karakter"), field("Yeni parola, tekrar", again)), error);
  const save = button(first ? "Parola oluştur" : "Parolayı değiştir", null, { kind: "primary" }); save.type = "submit";
  const open = button(first ? "Oluştur" : "Değiştir", () => showForm(true));
  const showForm = v => { form.hidden = !v; open.hidden = v; if (v) (first ? next : current).focus(); };
  add(form, h("div.row.end", null, button("Vazgeç", () => { form.reset(); error.textContent = ""; showForm(false); }, { kind: "ghost" }), save));

  const list = h("div.set-list", null, spinner());
  const others = button("Diğer oturumları kapat", busy(async () => {
    if (!await confirmBox({ title: "Diğer oturumları kapat", body: "Bu cihaz dışındaki her yerde çıkış yapılır.", label: "Kapat", danger: true })) return;
    await api.post("/auth/logout-all"); await loadSessions(); toast("Diğer cihazlardaki oturumlar kapatıldı.", { kind: "ok" });
  }), { icon: "log-out", hidden: true });
  const device = agent => {
    const os = /iPhone|iPad/.test(agent) ? "iOS" : /Android/.test(agent) ? "Android" : /Windows/.test(agent) ? "Windows" : /Mac OS/.test(agent) ? "macOS" : /Linux|CrOS/.test(agent) ? "Linux" : "";
    const app = /Edg/.test(agent) ? "Edge" : /OPR/.test(agent) ? "Opera" : /Firefox|FxiOS/.test(agent) ? "Firefox" : /Chrome|CriOS/.test(agent) ? "Chrome" : /Safari/.test(agent) ? "Safari" : "Bilinmeyen tarayıcı";
    return [os ? `${app}, ${os}` : app, /iPhone|Android/.test(agent) ? "smartphone" : "laptop-minimal"];
  };
  const loadSessions = async () => {
    try {
      const rows = await api.get("/auth/sessions");
      others.hidden = rows.length < 2;
      fill(list, rows.sort((a, b) => b.current - a.current).map(s => { const [name, ic] = device(s.agent); return h("div.set-item", null, h("span.set-icon", null, icon(ic, 19)), h("div.grow", null, h("b", null, name), h("small", null, s.current ? "Şu an kullandığın oturum" : `Açılış: ${ago(s.created_at)}${ago(s.created_at) === "az önce" || Date.now() - s.created_at > 6048e5 ? "" : " önce"}`)), s.current && h("span.chip.accent", null, "Bu cihaz")); }));
    } catch (e) { fill(list, h("p.muted", null, e.message), button("Tekrar dene", loadSessions, { kind: "small" })); }
  };
  loadSessions();
  const who = h("div.set-who");
  const drawWho = () => fill(who, avatar(S.me, 64), h("div.grow", null, h("h3.ellipsis", null, S.me.name), h("p.muted.ellipsis.secret", null, "@" + S.me.username)), button("Profili düzenle", () => openSettings("profil"), { icon: "pencil" }));
  drawWho();
  const space = h("div", null, spinner());
  api.get("/me/storage").then(({ used, quota }) => fill(space, h("div.set-line", null, h("b.grow", null, `${fileSize(used)} kullanılıyor`), h("small", null, `Toplam ${fileSize(quota)}`)),
    h("div.quota", { role: "meter", "aria-label": "Dosya alanı", "aria-valuemin": 0, "aria-valuemax": quota, "aria-valuenow": used, class: used > quota * .9 ? "full" : "" }, used > 0 && h("i", { style: { "--p": Math.min(1, used / quota) } })))).catch(e => fill(space, h("p.muted", null, e.message)));
  add(el, h("section.set-card", null, who, h("hr"),
    line("Kullanıcı adı", "Arkadaşların seni bununla ekler. Değiştirilemez.", button(S.me.username, () => copy(S.me.username, "Kullanıcı adın kopyalandı").catch(oops), { icon: "copy", class: "secret" })),
    line("Parola", first ? "Discord girişinden sonraki 5 dakika içinde ayrı bir SCORD parolası oluşturabilirsin." : "Değiştirince diğer cihazlardaki oturumların kapanır.", open), form, discordLine(line)),
    card("Dosya alanı", "Gönderdiğin fotoğraf, video ve dosyalar burada yer kaplar. Mesajı silince dosyası da silinir.", space),
    card("Açık oturumlar", "Tanımadığın bir cihaz görürsen hepsini kapat ve parolanı değiştir.", list, others),
    h("section.set-card", null, line("Çıkış yap", "Bu cihazdaki oturumun kapanır.", button("Çıkış yap", busy(async () => (await import("../main.js")).logout()), { icon: "log-out" })),
      line("Hesabı sil", "Profilin, arkadaşların ve gönderilerin kalıcı olarak silinir.", button("Hesabı sil", deleteAccount, { kind: "danger" }))));
  return on("me_update", drawWho);
}
function deleteAccount() {
  if (S.me.needs_password) return toast("Hesabını silmek için önce Hesabım bölümünde bir SCORD parolası oluştur.");
  const password = h("input.input", { type: "password", autocomplete: "current-password" });
  modal({ title: "Hesabını sil", size: "small", body: [h("p", null, "Bu işlem geri alınamaz. Profilin, arkadaşların, gönderilerin ve hikâyelerin silinir. Yazdığın mesajlar adın olmadan kalır."), h("p", null, "Sahibi olduğun sunucuları önce devretmen ya da silmen gerekir."), field("Onaylamak için parolan", password)],
    actions: [{ label: "Vazgeç" }, { label: "Hesabımı sil", kind: "danger", run: async () => { if (!password.value) { password.focus(); return false; } try { await api.del("/me", { password: password.value }); } catch (e) { oops(e); return false; } localStorage.clear(); location.hash = ""; location.reload(); } }] });
  password.focus();
}

// ── Profil ── (taslak pencere kapansa da durur)
const FIELDS = ["avatar", "banner", "accent", "name", "pronouns", "bio", "birthday"];
let draft = {};
const changed = () => FIELDS.filter(k => k in draft && draft[k] !== S.me[k]);
const shown = k => k in draft ? draft[k] instanceof File ? (draft[k].preview ||= URL.createObjectURL(draft[k])) : draft[k] : S.me[k];

function profil(el, dirtyMark) {
  const cover = h("div.pf-cover"), face = h("div.pf-face"), head = h("div.pf-head"), bio = h("div.pf-body"), bar = h("div.save-bar", { role: "status" });
  const draw = () => {
    const u = { ...S.me, avatar: shown("avatar"), accent: shown("accent"), name: shown("name").trim() || S.me.username }, c = S.me.custom, b = shown("birthday");
    cover.style.background = shown("banner") ? `center/cover url("${shown("banner")}")` : u.accent;
    fill(face, avatar(u, 84, { status: true }), (c.text || c.emoji) && h("div.pf-bubble", null, c.emoji && h("span.pf-emoji", null, emojiNode(c.emoji)), c.text));
    fill(head, h("div.pf-name", null, h("h2", null, u.name)), h("p.pf-user.secret", null, "@", u.username, shown("pronouns") && ` · ${shown("pronouns")}`));
    fill(bio, shown("bio") ? h("div.pf-bio", null, format(shown("bio"))) : h("p.muted", null, "Hakkında yazısı eklediğinde burada görünür."), /^\d\d-\d\d$/.test(b) && h("p.pf-line", null, icon("cake", 15), `Doğum günü ${+b.slice(3)} ${MONTHS[b.slice(0, 2) - 1]}`));
    const n = changed().length;
    bar.classList.toggle("open", n > 0); bar.inert = !n; dirtyMark(n > 0);
    for (const k of ["avatar", "banner"]) remove[k].hidden = !shown(k);
  };
  const set = (k, v) => { draft[k] = v; draw(); };
  const pick = (k, opts) => async () => {
    const file = await pickFile("image/png,image/jpeg,image/webp,image/gif,image/avif"); if (!file) return;
    const out = await cropImage(file, opts); if (out) set(k, out);
  };
  const ready = (k, kind) => button("Hazırlar", async () => { const v = await (await import("./hazir.js")).pickReady(kind, shown(k)); if (v) set(k, v); }, { icon: "sparkles" });
  const remove = Object.fromEntries(["avatar", "banner"].map(k => [k, iconButton("trash-2", "Kaldır", () => set(k, null))]));
  const input = (k, props) => h(props.rows ? "textarea.input" : "input.input", { ...props, value: shown(k), oninput: e => set(k, e.target.value) });
  const count = h("small.count"), bioIn = input("bio", { maxLength: 500, rows: 4, placeholder: "Neler seversin, neler oynarsın?" });
  const counter = () => { count.textContent = `${bioIn.value.length}/500`; }; bioIn.addEventListener("input", counter); counter();
  const [m0, d0] = (shown("birthday") || "").split("-"), days = [["", "Gün"], ...Array.from({ length: 31 }, (_, i) => [String(i + 1).padStart(2, "0"), i + 1])], months = [["", "Ay"], ...MONTHS.map((m, i) => [String(i + 1).padStart(2, "0"), m])];
  const birth = () => set("birthday", month.value || day.value ? `${month.value}-${day.value}` : "");
  const day = select(days, d0 || "", birth), month = select(months, m0 || "", birth); day.ariaLabel = "Doğum günün"; month.ariaLabel = "Doğduğun ay";
  const save = busy(async () => {
    const keys = changed(), body = Object.fromEntries(keys.map(k => [k, draft[k]]));
    const wrong = "name" in body && !body.name.trim() ? "Görünen ad boş olamaz." : /^-|-$/.test(body.birthday) ? "Doğum günü için hem gün hem ay seç." : "";
    if (wrong) return toast(wrong, { kind: "error" });
    for (const k of ["avatar", "banner"]) if (body[k] instanceof File) body[k] = (await api.upload(body[k])).url;
    S.me = { ...S.me, ...await api.patch("/me", body), settings: S.me.settings };
    draft = {}; draw(); toast("Profilin güncellendi.", { kind: "ok", ms: 2200 });
  });
  add(bar, icon("info", 18), h("span.grow", null, "Kaydedilmemiş değişikliklerin var."), button("Geri al", () => { draft = {}; openSettings("profil", true); }, { kind: "ghost small" }), button("Kaydet", save, { kind: "primary small" }));
  add(el, h("div.profile-grid", null,
    h("div.col", null,
      h("section.set-card", null,
        line("Profil fotoğrafı", "Kare kırpılır, en az 256 piksel önerilir.", h("div.row", null, remove.avatar, ready("avatar", "avatar"), button("Yükle", pick("avatar", { w: 512, h: 512, round: true }), { icon: "upload" }))),
        line("Kapak görseli", "Yoksa profil rengin kullanılır.", h("div.row", null, remove.banner, ready("banner", "kapak"), button("Yükle", pick("banner", { w: 1200, h: 420 }), { icon: "upload" }))),
        h("div", null, h("b.set-label", null, "Profil rengi"), swatches(S.me.accent && shown("accent"), v => set("accent", v)))),
      h("section.set-card", null,
        h("div.set-two", null, field("Görünen ad", input("name", { maxLength: 32, autocomplete: "nickname" })), field("Zamirler", input("pronouns", { maxLength: 32, placeholder: "İsteğe bağlı" }))),
        field("Hakkında", bioIn, count),
        h("div.field", { role: "group", "aria-label": "Doğum günü" }, h("span.field-label", null, "Doğum günü"), h("div.set-two", null, day, month), h("small", null, "Yıl sorulmaz. Arkadaşların o gün hatırlatma alır.")))),
    h("aside.profile-side", null, h("b.set-label", null, "Önizleme"), h("div.pf.preview", null, cover, h("div.pf-top", null, face), head, bio))), bar);
  draw();
  return on("me_update", draw);
}

/** Kırpma penceresi: sürükle, tekerlek ya da kaydırıcıyla yakınlaştır, ok tuşlarıyla ince ayar. → File | null */
export async function cropImage(file, { w = 512, h: H = 512, round = false } = {}) {
  const img = new Image(), url = URL.createObjectURL(file);
  img.src = url; img.draggable = false; img.alt = "";
  try { await img.decode(); } catch { URL.revokeObjectURL(url); toast("Bu görsel açılamadı. PNG, JPG ya da WebP dene.", { kind: "error" }); return null; }
  return new Promise(resolve => {
    let zoom = 1, x = 0, y = 0, result = null, box, base;
    const frame = h("div.crop-frame", { class: round ? "round" : "", style: { aspectRatio: `${w}/${H}` } });
    const stage = h("div.crop", { tabIndex: 0, role: "application", "aria-label": "Görsel konumu. Ok tuşlarıyla kaydır, artı ve eksi ile yakınlaştır." }, img, frame);
    const paint = () => {
      const s = base * zoom, mx = Math.max(0, (img.naturalWidth * s - box.width) / 2), my = Math.max(0, (img.naturalHeight * s - box.height) / 2);
      x = Math.max(-mx, Math.min(mx, x)); y = Math.max(-my, Math.min(my, y));
      img.style.transform = `translate(-50%, -50%) translate(${x}px, ${y}px) scale(${s})`;
    };
    const setZoom = z => { const next = Math.max(1, Math.min(4, z)); x *= next / zoom; y *= next / zoom; zoom = next; input.value = Math.round(zoom * 100); input.dispatchEvent(new Event("input")); };
    const slider = range("Yakınlık", 100, { min: 100, max: 400, oninput: v => { if (Math.abs(v / 100 - zoom) > .006) { x *= v / 100 / zoom; y *= v / 100 / zoom; zoom = v / 100; } paint(); } }), input = $("input", slider);
    const touches = new Map(); let spread = 0;
    stage.onpointerdown = e => { stage.setPointerCapture(e.pointerId); touches.set(e.pointerId, e); };
    stage.onpointermove = e => {
      const p = touches.get(e.pointerId); if (!p) return;
      touches.set(e.pointerId, e);
      if (touches.size === 2) { const [a, b] = [...touches.values()], d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY); if (spread) setZoom(zoom * d / spread); spread = d; return; }
      x += e.clientX - p.clientX; y += e.clientY - p.clientY; paint();
    };
    stage.onpointerup = stage.onpointercancel = e => { touches.delete(e.pointerId); spread = 0; };
    stage.addEventListener("wheel", e => { e.preventDefault(); setZoom(zoom * (e.deltaY < 0 ? 1.08 : 1 / 1.08)); }, { passive: false });
    stage.onkeydown = e => {
      const d = { ArrowLeft: [8, 0], ArrowRight: [-8, 0], ArrowUp: [0, 8], ArrowDown: [0, -8] }[e.key];
      if (d) { x += d[0]; y += d[1]; paint(); } else if (e.key === "+" || e.key === "-") setZoom(zoom * (e.key === "+" ? 1.1 : 1 / 1.1)); else return;
      e.preventDefault();
    };
    const render = async () => {
      const c = document.createElement("canvas"); c.width = w; c.height = H;
      const g = c.getContext("2d"), k = w / box.width, s = base * zoom * k;
      g.imageSmoothingQuality = "high";
      g.drawImage(img, w / 2 + x * k - img.naturalWidth * s / 2, H / 2 + y * k - img.naturalHeight * s / 2, img.naturalWidth * s, img.naturalHeight * s);
      const blob = await new Promise(r => c.toBlob(r, "image/webp", .9)); // WebP yazamayan tarayıcı PNG döndürür
      if (!blob) throw new Error("Görsel işlenemedi.");
      result = new File([blob], `gorsel.${blob.type.split("/")[1]}`, { type: blob.type });
    };
    const fit = () => { box = frame.getBoundingClientRect(); base = Math.max(box.width / img.naturalWidth, box.height / img.naturalHeight); paint(); };
    const ro = new ResizeObserver(fit);
    modal({ title: round ? "Fotoğrafı ayarla" : "Kapağı ayarla", body: [stage, slider], onclose: () => { ro.disconnect(); URL.revokeObjectURL(url); resolve(result); },
      actions: [{ label: "Vazgeç" }, file.type === "image/gif" && { label: "Hareketli bırak", run: () => { result = file; } }, { label: "Uygula", kind: "primary", run: render }].filter(Boolean) });
    ro.observe(frame);
    stage.focus({ preventScroll: true });
  });
}

// ── Gizlilik ──
function gizlilik(el) {
  const blocked = h("div.set-list"), custom = h("div");
  const drawBlocked = () => {
    const ids = [...S.relations].filter(([, r]) => r.kind === "blocked").map(([id]) => S.users.get(id)).filter(Boolean);
    fill(blocked, ids.length ? ids.map(u => h("div.set-item", null, avatar(u, 38), h("div.grow", null, h("b.ellipsis", null, u.name), h("small", null, "@" + u.username)), button("Engeli kaldır", busy(() => api.del(`/blocks/${u.id}`)), { kind: "small" }))) : h("p.muted", null, "Kimseyi engellemedin. Birini engellemek için profilindeki menüyü kullan."));
  };
  const drawCustom = () => { const c = S.me.custom; fill(custom, line("Özel durum", c.text || c.emoji ? h("span", null, c.emoji && emojiNode(c.emoji), " ", c.text) : "Adının altında kısa bir not ve etkinlik göster.", button("Düzenle", () => statusModal(), { icon: "smile" }))); };
  const patch = body => api.patch("/me", body).catch(oops);
  const dot = s => h("i.status-dot", { class: s });
  drawBlocked(); drawCustom();
  add(el, card("Sana kim yazabilir?", "Arkadaşların her zaman yazabilir.", choices([["everyone", "Herkes", "Seni bulan herkes özel mesaj başlatabilir."], ["friends", "Yalnızca arkadaşlar", "Arkadaşın olmayanlar yeni sohbet açamaz."]], S.me.dm_policy, v => patch({ dm_policy: v }), "Sana kim yazabilir?")),
    card("Sana kim istek gönderebilir?", "Arkadaşlık istekleri için. Gelen istekleri yine sen onaylarsın.", choices([["everyone", "Herkes", "Kullanıcı adını bilen herkes istek gönderebilir."], ["servers", "Ortak sunucudakiler", "Yalnızca aynı sunucuda olduğun kişiler."], ["none", "Hiç kimse", "İstekler kapalı. Sen yine istek gönderebilirsin."]], pref("friendRequests"), v => setPref("friendRequests", v), "Sana kim istek gönderebilir?", "three")),
    card("Nerede olduğunu kim görsün?", "Bulunduğun ses kanalı ve o an açık olan sunucun. Yalnızca o sunucunun üyeleri görebilir, kilitli kanalın adı yazılmaz. Hangi yazı kanalını okuduğun hiçbir zaman gösterilmez.", choices([["everyone", "Ortak sunucudaki herkes", "Arkadaşın olmasa da aynı sunucuda olanlar görür."], ["friends", "Yalnızca arkadaşlar", "Arkadaşların profilinde, arkadaş listesinde ve ana sayfasında görür."], ["nobody", "Hiç kimse", "Açık sunucun ve ses kanalın kimsenin listesinde yazmaz. Girdiğin ses kanalında oradakiler seni yine görür."]], pref("whereabouts"), v => setPref("whereabouts", v), "Nerede olduğunu kim görsün?"), h("p.muted", null, "Görünmez olduğunda ya da birini engellediğinde bu bilgi gitmez. Elle yazdığın etkinlik (oynuyor, dinliyor) bundan etkilenmez.")),
    card("Okundu bilgisi", null, prefToggle("receipts", "Görüldü bilgisini paylaş", "Kapatırsan özel mesajlarını okuduğun karşı tarafa görünmez.")),
    card("Çevrimiçi durumu", null, choices([["online", statusName("online"), "Buradayım, yazabilirsiniz.", dot("online")], ["idle", statusName("idle"), "Bilgisayar başında değilim.", dot("idle")], ["dnd", statusName("dnd"), "Bildirim ve ses gelmez.", dot("dnd")], ["invisible", statusName("invisible"), "Çevrimdışı görünür, her şeyi kullanırsın.", dot("invisible")]], S.me.status, v => patch({ status: v }), "Çevrimiçi durumu", "two"), custom),
    card("Engellenenler", "Engellediğin kişiler sana yazamaz, seni arayamaz ve gönderilerini göremez.", blocked));
  const offs = [on("relation", drawBlocked), on("me_update", drawCustom)];
  return () => offs.forEach(f => f());
}

// ── Görünüm ──
const FONTS = [["onest", "Onest"], ["sistem", "Sistem"], ["yuvarlak", "Yuvarlak"], ["okunakli", "Okunaklı"], ["kitap", "Kitap"], ["daktilo", "Daktilo"]];
const BACKS = [["yok", "Düz"], ["noktali", "Noktalı"], ["isik", "Işık"], ["cizgili", "Çizgili"], ["izgara", "Izgara"], ["aurora", "Aurora", "Hareketli"], ["yildiz", "Yıldızlar", "Hareketli"]];
function gorunum(el) {
  const preview = h("div.msg-preview", { inert: true });
  const drawPreview = () => {
    const at = Date.now() - 6e5, friend = { id: -1, username: "ayse", name: "Ayşe", accent: "#e5679a" }, sample = (id, content, more) => ({ id, channel_id: 0, author: S.me, content, kind: "text", reply_to: null, thread_id: null, thread: null, attachments: [], meta: null, reactions: [], edited_at: null, pinned: false, created_at: at, ...more });
    fill(preview, messageEl(sample(1, "Akşam oyun var mı? 🎮", { author: friend }), {}), messageEl(sample(2, "Ben **varım**, dokuzda buradayım.", { reactions: [{ emoji: "🎉", users: [S.me.id] }] })), messageEl(sample(3, "Kulaklığı da getiriyorum."), { compact: true }));
  };
  drawPreview();

  const themes = themePicker(setTheme, () => { const dlg = el.closest("dialog"); dlg.querySelector('[aria-label="Kapat"]').click(); return dlg; }), auto = h("div.col");
  const themeSelect = (key, label) => field(label, select(allThemes(), pref(key), v => setPref(key, v)));
  const clock = (key, label) => field(label, h("input.input", { type: "time", value: pref(key), required: true, onchange: e => { if (e.target.value) setPref(key, e.target.value); } }));
  const drawAuto = () => { const mode = pref("themeAuto"); fill(auto,
    line("Otomatik tema", mode === "sistem" ? "Cihazının açık ya da koyu ayarını izler." : mode === "saat" ? "Verdiğin saatler arasında gündüz teması kullanılır." : "Gündüz ve gece farklı tema kullan.", segmented([["kapali", "Kapalı"], ["sistem", "Sistem", "laptop-minimal"], ["saat", "Saat", "clock"]], mode, v => setPref("themeAuto", v), "Otomatik tema")),
    mode !== "kapali" && h("div.set-two", null, themeSelect("themeDay", "Gündüz teması"), themeSelect("themeNight", "Gece teması"), mode === "saat" && [clock("dayFrom", "Gündüz başlar"), clock("dayTo", "Gece başlar")])); };

  // Kendi arka plan görselin
  const wall = h("div.col"), setWall = part => setPref("wall", { ...pref("wall"), ...part });
  const pickWall = busy(async () => { const file = await pickFile("image/png,image/jpeg,image/webp,image/gif,image/avif"); if (!file) return; const url = await uploadImage(file, 2560); setPref("wall", { dim: 84, blur: 0, all: false, ...pref("wall"), url }); });
  const pickReadyWall = async () => { const now = pref("wall"), look = await (await import("./hazir.js")).pickBackdrop(now); if (look) setPref("wall", { blur: 0, all: false, ...now, ...look }); };
  const live = (name, unit) => v => document.documentElement.style.setProperty(name, `${v}${unit}`);
  const drawWall = async () => { const w = pref("wall"), ready = w?.url.startsWith("/static/hazir/"), low = ready ? (await import("./hazir.js")).lowest(w.url) : 70; fill(wall, w && h("div.wall-view", { style: { backgroundImage: `url("${w.url}")`, backgroundPosition: ready && "70% 80%" }, role: "img", "aria-label": "Arka plan görselin" }),
    line("Arka plan görseli", w ? "Yalnızca sen görürsün." : "Kendi görselini uygulamanın arkasına koy. Yalnızca sen görürsün.", h("div.row", null, w && button("Kaldır", () => setPref("wall", null), { kind: "ghost" }), button("Görsel yükle", pickWall, { icon: "upload" }), button("Hazır zeminler", pickReadyWall, { icon: "wallpaper" }))),
    w && [range("Perde", Math.max(w.dim, low), { min: low, max: 96, oninput: live("--wall-dim", "%"), onchange: v => setWall({ dim: v }) }), range("Bulanıklık", w.blur, { min: 0, max: 40, unit: " px", oninput: live("--wall-blur", "px"), onchange: v => setWall({ blur: v }) }), toggle("Kenar çubuğunun arkasında da göster", w.all, v => setWall({ all: v }))]); };

  const bubble = h("div"), drawBubble = () => fill(bubble, pref("chatStyle") === "balon" && line("Balon biçimi", null, segmented([["yumusak", "Yumuşak"], ["duz", "Düz"], ["cizgili", "Çizgili"]], pref("bubble"), v => setPref("bubble", v), "Balon biçimi")));
  const AUTO_ON = "Kareler yavaşladığı için şu an açık.", AUTO_OFF = "Kareler uzun süre yavaşlarsa kendiliğinden açılır. Şu an kapalı.";
  const perf = h("div"), PERF = { kapali: "Bütün görsel efektler açık kalır.", acik: "Hareketli zemin, bulanıklık, gölge ve süslemeler durur. Düşük güçlü bilgisayarda ve oyun oynarken rahatlatır." };
  const drawPerf = () => { const mode = pref("perfMode"); fill(perf, line("Performans modu", PERF[mode] || (liteOn() ? AUTO_ON : AUTO_OFF), segmented([["kapali", "Kapalı"], ["oto", "Otomatik"], ["acik", "Açık"]], mode, v => { if (v === "oto") forgetAuto(); setPref("perfMode", v); }, "Performans modu"))); };
  drawAuto(); drawWall(); drawBubble(); drawPerf();
  const layout = card("Arayüz", "Yalnızca bu cihazda değişir, açık sohbetin ve araman sürer."); let picks = null, gone = false; import("./layout-pick.js").then(m => { if (!gone) layout.append((picks = m.layoutPicker()).el); }, () => layout.append(h("p.muted", null, "Önizlemeler yüklenemedi. Sayfayı yenileyip tekrar dene.")));
  const reset = button("Görünümü sıfırla", e => reveal(e, () => { for (const k of LOOK) setPref(k, DEFAULTS[k]); setFocusMode(false); openSettings("gorunum", true); }), { icon: "refresh-cw", kind: "ghost" });
  add(el, card("Tema", null, themes.el),
    layout,
    h("section.set-card", null, auto),
    card("Vurgu rengi", "Düğmelerde, seçimlerde ve bağlantılarda kullanılır.", swatches(pref("accent"), v => setPref("accent", v), { none: "Temanın kendi rengi" })),
    card("Mesajlar", null, preview,
      line("Sohbet görünümü", "Balonda kendi mesajların sağda durur.", segmented([["duz", "Düz", "rows-3"], ["balon", "Balon", "message-circle"]], pref("chatStyle"), v => setPref("chatStyle", v), "Sohbet görünümü")), bubble,
      line("Yoğunluk", "Sıkı görünüm ekrana daha çok mesaj sığdırır.", segmented([["genis", "Geniş"], ["rahat", "Rahat"], ["siki", "Sıkı"]], pref("density"), v => setPref("density", v), "Yoğunluk")),
      range("Yazı boyutu", pref("fontSize"), { min: 13, max: 20, unit: " px", oninput: v => document.documentElement.style.setProperty("--msg-size", `${v}px`), onchange: v => setPref("fontSize", v) }),
      line("Emoji boyutu", null, segmented([["kucuk", "Küçük"], ["orta", "Normal"], ["buyuk", "Büyük"], ["dev", "Dev"]], pref("emojiSize"), v => setPref("emojiSize", v), "Emoji boyutu")),
      h("div", null, h("b.set-label", null, "Yazı tipi"), choices(FONTS.map(([v, n]) => [v, n, null, h("div.font-view", { "data-font": v, "aria-hidden": "true" }, "Ağ Şiir 24")]), pref("font"), v => setPref("font", v), "Yazı tipi", "three pics"))),
    card("Arka plan", null, h("div", null, h("b.set-label", null, "Sohbet zemini"), choices(BACKS.map(([v, n, d]) => [v, n, d, h("div.mini-bg", { "data-back": v, "aria-hidden": "true" })]), pref("background"), v => setPref("background", v), "Sohbet zemini", "four")), wall,
      prefToggle("wallMove", "Hareketli zeminler", "Yağmur, sis, kabarcık gibi hafif hareketler. Pencere arkadayken ve Performans modunda durur."),
      prefToggle("channelWalls", "Kanal arka planlarını göster", "Yöneticilerin kanallara koyduğu görseller.")),
    card("Erişilebilirlik ve odak", null,
      line("Arayüz ölçeği", "Yazılarla birlikte düğme ve boşluklar da büyür.", segmented([80, 90, 100, 110, 125].map(v => [v, `%${v}`]), pref("zoom"), v => setPref("zoom", v), "Arayüz ölçeği")),
      prefToggle("contrast", "Yüksek kontrast", "Kenarlıklar belirginleşir, soluk yazılar güçlenir."),
      line("Hareket", "Azaltılmış seçenekte geçişler, hareketli zemin ve çizim animasyonları durur.", segmented([["tam", "Tam"], ["az", "Azaltılmış"]], pref("motion"), v => setPref("motion", v), "Hareket")),
      line("Hareket yoğunluğu", "Simgelerin, geçişlerin ve mesaj efektlerinin coşkusu. Azaltılmış hareket ve performans modu açıkken onlar geçerlidir.", segmented([["sade", "Sade"], ["normal", "Normal"], ["coskulu", "Coşkulu"]], pref("moveLevel"), v => { setPref("moveLevel", v); playEffect("kutlu", document.activeElement); }, "Hareket yoğunluğu")),
      prefToggle("msgFx", "Mesaj efektleri", "Konfeti, kar, şimşek gibi efektler mesaj ekrana gelince bir kez oynar. Kapalıyken yalnızca sen istersen oynar."),
      prefToggle("wordFx", "Kutlama sözcükleri", "\"Doğum günün kutlu olsun\" ve \"mutlu yıllar\" yazılınca balonun üstünde küçük bir kutlama."),
      perf, prefToggle("perfMeter", "Kare ve bellek sayacı", "Köşede saniyedeki kareyi ve kullanılan belleği gösterir."),
      toggle("Odak modu", focusMode(), setFocusMode, "Üye listesini gizler, sohbet genişler. Ctrl+Shift+F ile de açılır."),
      prefToggle("decor", "Başkalarının süslerini göster", "Koleksiyondan takılan çerçeve, ad efekti, kart ve baloncuklar. Kapalıyken yalnızca kendininkini görürsün."),
      prefToggle("focusSide", "Odak modunda kanal listesini de gizle"),
      line("Yayıncı modu", `Kullanıcı adını, davet kodlarını ve davet bağlantılarını bulanıklaştırır. ${touchy() ? "Dokununca" : "Üzerine gelince"} görünür.`, segmented([["kapali", "Kapalı"], ["yayin", "Yayındayken"], ["acik", "Açık"]], pref("streamer"), v => setPref("streamer", v), "Yayıncı modu"))),
    card("Davranış", null,
      prefToggle("enterSends", "Enter ile gönder", "Kapalıyken Enter alt satıra geçer, Ctrl+Enter gönderir."),
      prefToggle("clock24", "24 saatlik saat", "Kapalıyken saatler ÖÖ ve ÖS ile yazılır."),
      prefToggle("shrink", "Fotoğrafları küçülterek gönder", "Daha hızlı yüklenir, konum bilgisi silinir. Özgün boyutta göndermek için kapat."),
      prefToggle("embeds", "Bağlantı önizlemeleri", "Video ve görsel bağlantıları sohbetin içinde açılır."),
      prefToggle("showXp", "Seviye ve XP", "Profil kartlarında sunucudaki seviyeyi gösterir."), h("div.row.end", null, reset)));
  const off = on("prefs me_update perf", key => {
    const k = typeof key === "string" ? key : "";
    if (!k || k === "perfMode") perf.querySelector("small").textContent = PERF[pref("perfMode")] || (liteOn() ? AUTO_ON : AUTO_OFF);
    if (!k || k === "clock24") drawPreview();
    if (/^theme(s|Auto|Day|Night)$/.test(k)) drawAuto();
    if (k === "wall" || /^theme/.test(k)) drawWall(); if (k === "chatStyle") drawBubble();
  });
  return () => { off(); themes.destroy(); gone = true; picks?.destroy(); };
}

// ── Ses ve görüntü ──
const KEYS = { Backquote: "Esc altındaki tuş", Space: "Boşluk", ControlLeft: "Sol Ctrl", ControlRight: "Sağ Ctrl", ShiftLeft: "Sol Shift", ShiftRight: "Sağ Shift", AltLeft: "Sol Alt", AltRight: "AltGr", CapsLock: "Caps Lock", Tab: "Tab", Enter: "Enter", ArrowUp: "Yukarı ok", ArrowDown: "Aşağı ok", ArrowLeft: "Sol ok", ArrowRight: "Sağ ok" };
export const keyName = code => KEYS[code] || code.replace(/^(Key|Digit)/, "").replace(/^Numpad/, "Sayısal ");
const mediaError = e => new Error({ NotAllowedError: "Tarayıcı izin vermedi. Adres çubuğundaki kilit simgesinden izni açabilirsin.", NotFoundError: "Uygun bir aygıt bulunamadı. Bağlı olduğundan emin ol.", NotReadableError: "Aygıt başka bir uygulama tarafından kullanılıyor olabilir.", OverconstrainedError: "Seçili aygıt artık bağlı değil. Başka bir aygıt seç." }[e.name] || e.message);

function ses(el) {
  if (!navigator.mediaDevices?.getUserMedia) { add(el, card("Mikrofon ve kameraya ulaşılamıyor", "Tarayıcılar ses ve görüntüye yalnızca güvenli (https) bağlantıda izin verir. SCORD'u https adresinden aç.")); return; }
  const offs = [];
  // Aygıt listeleri
  const picks = h("div.set-two"), camPick = h("div"), ask = h("div.notice", { hidden: true }, icon("info", 18), h("span.grow", null, "Aygıt adlarını görebilmek için mikrofon izni gerekli."), button("İzin ver", busy(async () => { try { (await navigator.mediaDevices.getUserMedia({ audio: true })).getTracks().forEach(t => t.stop()); } catch (e) { throw mediaError(e); } await devices(); }), { kind: "small primary" }));
  const devices = async () => {
    const all = await navigator.mediaDevices.enumerateDevices();
    const list = (kind, key, label, none) => {
      const found = all.filter(d => d.kind === kind && d.deviceId && d.deviceId !== "default" && d.deviceId !== "communications"), saved = pref(key);
      const opts = [["", none], ...found.map((d, i) => [d.deviceId, d.label || `${label} ${i + 1}`])];
      if (saved && !found.some(d => d.deviceId === saved)) opts.push([saved, "Seçtiğin aygıt şu an bağlı değil"]);
      return field(label, select(opts, saved, v => setPref(key, v)));
    };
    ask.hidden = !all.some(d => d.kind === "audioinput") || all.some(d => d.label);
    fill(picks, list("audioinput", "micId", "Mikrofon", "Sistem varsayılanı"), "setSinkId" in HTMLMediaElement.prototype ? list("audiooutput", "speakerId", "Hoparlör", "Sistem varsayılanı") : h("div.field", null, h("span.field-label", null, "Hoparlör"), h("small", null, "Bu tarayıcı çıkış aygıtını sistem ayarından seçer.")));
    fill(camPick, list("videoinput", "cameraId", "Kamera", "Sistem varsayılanı"));
  };
  devices().catch(oops);
  navigator.mediaDevices.addEventListener("devicechange", devices); offs.push(() => navigator.mediaDevices.removeEventListener("devicechange", devices));

  // Mikrofon denemesi: ölçek, konuşma kapısıyla (voice/tune.js threshold) aynıdır, yani eşik çizgisi gerçekten geçerli olan yerdir
  let mic = null, raf = 0, recorder = null, dead = false, volume = pref("inputVolume");
  const music = () => pref("quality") === "muzik"; // voice/mic.js bu kipte işlemeyi ve eşiği kapatır
  const bar = h("i.fill"), mark = h("i.mark"), meter = h("div.meter", { role: "meter", "aria-label": "Mikrofon düzeyi", "aria-valuemin": 0, "aria-valuemax": 100, "aria-valuenow": 0 }, bar, mark);
  const state = h("small", { "aria-live": "polite" }, "Konuşurken çubuk hareket eder. Çizgi, sesinin iletilmeye başladığı eşiktir.");
  const paintMark = v => { mark.style.left = `${v}%`; mark.hidden = pref("voiceMode") === "ptt" || music() || !v; };
  paintMark(pref("sensitivity"));
  const stopMic = () => { cancelAnimationFrame(raf); recorder?.state === "recording" && recorder.stop(); mic?.stream.getTracks().forEach(t => t.stop()); mic?.ctx.close(); mic = null; meter.classList.remove("on", "talk"); bar.style.scale = "0 1"; if (!dead) paintTest(); };
  const startMic = async () => {
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: pref("micId") || undefined, noiseSuppression: !music() && pref("noise"), echoCancellation: !music() && pref("echo"), autoGainControl: !music() && pref("gain") } }); } catch (e) { throw mediaError(e); }
    if (dead) return stream.getTracks().forEach(t => t.stop());
    const ctx = new AudioContext(), src = ctx.createMediaStreamSource(stream), gain = ctx.createGain(), an = ctx.createAnalyser(), out = ctx.createMediaStreamDestination(), data = new Float32Array(an.fftSize = 2048);
    src.connect(gain); gain.connect(an); src.connect(out); // kayıt ham alınır, filtre ve düzey çalınırken gerçek ses yolundan geçirilir
    mic = { stream, ctx, out: out.stream };
    let level = 0, tick = 0;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      gain.gain.value = volume / 100;
      an.getFloatTimeDomainData(data);
      let peak = 0;
      for (let i = 0; i < data.length; i += 128) { let s = 0; for (let j = i; j < i + 128; j++) s += data[j] * data[j]; peak = Math.max(peak, Math.sqrt(s / 128)); }
      const now = Math.max(0, Math.min(100, (20 * Math.log10(peak || 1e-6) + 72) / .52));
      level = now > level ? now : Math.max(now, level - 2.2);
      bar.style.scale = `${level / 100} 1`; meter.classList.toggle("talk", peak >= threshold(pref("sensitivity")) && peak > 0);
      if (++tick % 30 === 0) meter.setAttribute("aria-valuenow", Math.round(level));
    };
    loop(); meter.classList.add("on"); paintTest(); devices();
  };
  /** Son kaydı seçili filtreyle çalar: filtre değişince yeniden konuşmak gerekmez. */
  let take = null, playing = null;
  const hearTake = () => { playing?.stop(); playing = playTake(treat(take)); return playing.done; };
  offs.push(() => playing?.stop());
  const testBtn = button("Mikrofonu dene", busy(async () => mic ? stopMic() : startMic()), { icon: "mic" });
  const hear = button("Kendini dinle", null, { icon: "ear" });
  const paintTest = () => { $("span", testBtn).textContent = mic ? "Denemeyi bitir" : "Mikrofonu dene"; testBtn.setAttribute("aria-pressed", String(!!mic)); };
  hear.onclick = busy(async () => {
    const mine = !mic; if (mine) await startMic(); if (!mic) return;
    const chunks = []; recorder = new MediaRecorder(mic.out); recorder.ondataavailable = e => chunks.push(e.data);
    const done = new Promise(r => { recorder.onstop = r; }); recorder.start();
    hear.classList.remove("loading"); meter.classList.add("rec");
    const label = $("span", hear);
    try {
      for (let s = 5; s > 0 && recorder.state === "recording"; s--) { label.textContent = `Konuş, kaydediliyor: ${s}`; await new Promise(r => setTimeout(r, 1000)); }
      if (recorder.state === "recording") recorder.stop();
      await done; meter.classList.remove("rec"); if (mine) stopMic(); if (dead) return;
      const raw = await new Blob(chunks, { type: recorder.mimeType }).arrayBuffer(), ctx = new AudioContext(), buffer = await ctx.decodeAudioData(raw); ctx.close();
      take = { pcm: buffer.getChannelData(0), rate: buffer.sampleRate };
      label.textContent = "Kaydın çalıyor"; await hearTake();
    } finally { label.textContent = "Kendini dinle"; meter.classList.remove("rec"); }
  });
  offs.push(() => { dead = true; stopMic(); }, on("prefs", key => { if (key === "quality") paintMark(pref("sensitivity")); if (mic && ["micId", "noise", "echo", "gain", "quality"].includes(key)) { stopMic(); startMic().catch(oops); } }));

  // Bas konuş tuşu
  const mode = h("div.set-sub");
  const keyBtn = () => {
    const b = button(keyName(pref("pttKey")), () => {
      const label = $("span", b), end = code => { const no = code && conflict(code.replace(/^(Key|Digit)/, ""), "ptt"); if (no) { toast(no, { kind: "error" }); code = null; } removeEventListener("keydown", grab, true); b.removeEventListener("blur", cancel); b.classList.remove("listening"); if (code) setPref("pttKey", code); label.textContent = keyName(pref("pttKey")); };
      const grab = e => { e.preventDefault(); e.stopPropagation(); end(e.code === "Escape" ? null : e.code); }, cancel = () => end();
      label.textContent = "Bir tuşa bas"; b.classList.add("listening"); addEventListener("keydown", grab, true); b.addEventListener("blur", cancel); offs.push(cancel);
    }, { icon: "keyboard" });
    return b;
  };
  const drawMode = () => {
    fill(mode, pref("voiceMode") === "ptt" ? line("Bas konuş tuşu", "Basılı tuttuğun sürece sesin gider. SCORD penceresi önde olmalı.", keyBtn())
      : range("Ses eşiği", pref("sensitivity"), { oninput: paintMark, onchange: v => setPref("sensitivity", v), unit: "" }));
    if (pref("voiceMode") !== "ptt") add(mode, h("small", null, "Arka plan sesi gidiyorsa artır, kelimelerin kesiliyorsa azalt. Sıfırda mikrofon hep açıktır."));
    paintMark(pref("sensitivity"));
  };
  drawMode();

  // Kamera
  let cam = null;
  const video = h("video", { muted: true, playsInline: true, autoplay: true }), view = h("div.cam", null, video, h("div.cam-off", null, icon("video-off", 26), h("span", null, "Önizleme kapalı")));
  const stopCam = () => { cam?.getTracks().forEach(t => t.stop()); cam = null; video.srcObject = null; view.classList.remove("on"); $("span", camBtn).textContent = "Kamerayı dene"; };
  const startCam = async () => {
    let s; try { s = await navigator.mediaDevices.getUserMedia({ video: captureShape("cam", pref("cameraId")) }); } catch (e) { throw mediaError(e); }
    if (dead) return s.getTracks().forEach(t => t.stop());
    cam = s; video.srcObject = s; view.classList.add("on"); $("span", camBtn).textContent = "Kamerayı kapat"; devices();
  };
  const camBtn = button("Kamerayı dene", busy(async () => cam ? stopCam() : startCam()), { icon: "video" });
  offs.push(stopCam, on("prefs", key => { if (cam && ["cameraId", "camSize", "camFps"].includes(key)) { stopCam(); startCam().catch(oops); } }));

  add(el, card("Aygıtlar", null, ask, picks,
      h("div.set-two", null, range("Mikrofon düzeyi", pref("inputVolume"), { max: 300, onchange: v => setPref("inputVolume", v), oninput: v => { volume = v; } }), range("Çıkış düzeyi", pref("outputVolume"), { max: 200, onchange: v => setPref("outputVolume", v) })),
      h("div.meter-box", null, meter, state, h("div.row", null, testBtn, hear, button("Mikrofon kontrolü", () => micCheck().catch(oops), { icon: "circle-check" })))),
    card("Karşıdan gelen sesler", "Yalnızca senin duyduğunu değiştirir.", prefToggle("leveling", "Ses dengeleme", "Bağıranı kısar, kısık konuşanı yükseltir. Kişiye özel ses düzeyin üstüne uygulanır. Yükseltilen kişinin sesi yaklaşık 20 ms geç gelir."),
      prefToggle("replay", "Ne dedi?", `Başkalarının son 15 saniyesi yalnızca belleğinde durur, ${hotkey("replay") ? keysOf(hotkey("replay")).join(" ") + " ile" : "sahnedeki düğmeyle"} yeniden dinlersin. Odadakiler sende açık olduğunu görür.`), duckOptions()),
    card("Konuşma biçimi", null, choices([["ses", "Ses algılama", "Konuşmaya başlayınca kendiliğinden iletir."], ["ptt", "Bas konuş", "Yalnızca tuşa basılıyken iletir."]], pref("voiceMode"), v => { setPref("voiceMode", v); drawMode(); }, "Konuşma biçimi", "two"), mode),
    card("Ses işleme", "Stüdyo mikrofonu ya da müzik için hepsini kapatmayı dene.", prefToggle("noise", "Gürültü engelleme", "Klavye, fan ve sokak sesini azaltır."), prefToggle("echo", "Yankı giderme", "Hoparlör kullanıyorsan açık kalsın."), prefToggle("gain", "Otomatik kazanç", "Uzaklaşınca sesini kendiliğinden yükseltir.")),
    card("Ses kalitesi", "Her konuşmacı için, senden çıkan sese uygulanır.", choices([["dusuk", "Veri tasarrufu", "32 kbps. Mobil veri ve zayıf bağlantı için."], ["yuksek", "Yüksek", "Kanalın kalitesinde, net konuşma. Çoğu kişi için doğru seçim."], ["muzik", "Müzik", "256 kbps'ye kadar, ses işleme ve eşik kapalı. Enstrüman ve yayın için."]], pref("quality"), v => setPref("quality", v), "Ses kalitesi", "three")),
    card("Gecikme", "Düşük gecikme daha canlı bir sohbet, büyük tampon daha az kesinti demektir.", choices([["dusuk", "En düşük", "Ses gelir gelmez çalınır. Bağlantı bozulursa tampon kendiliğinden büyür."], ["dengeli", "Dengeli", "Yaklaşık 60 ms tampon. Kablosuz ağlarda küçük takılmaları gizler."], ["kararli", "Kararlı", "Yaklaşık 150 ms tampon. Sesin sık kesiliyorsa bunu seç."]], pref("latency"), v => setPref("latency", v), "Gecikme", "three")),
    card("Ses filtresi", "Karşıdakilerin duyduğu sese uygulanır. \"Kendini dinle\" ile deneyebilirsin.", choices(FILTERS, pref("voiceFilter"), v => { setPref("voiceFilter", v); if (take) hearTake(); }, "Ses filtresi", "three"), h("small", null, "Bir kez \"Kendini dinle\" dersen, seçtiğin her filtre o kayıtla hemen çalar. Kalın ve ince ses yaklaşık 13 ms gecikme ekler.")),
    card("Kamera görüntüsü", "Kameran seçtiğini desteklemiyorsa en yakın değere iner. Açık kameraya hemen uygulanır.", h("div.cam-row", null, view, h("div.col.grow", null, camPick, camBtn)), cameraOptions(), prefToggle("camQuick", "Kamerayı sormadan aç", "Kamera düğmesi önizleme penceresini atlar.")),
    card("Ekran paylaşımı", "Süren yayına da hemen uygulanır.", screenOptions(), prefToggle("screenQuick", "Yayını sormadan başlat", "Paylaş düğmesi seçenek penceresini atlar, doğrudan kaynak seçimine geçer."), prefToggle("selfPreview", "Küçük önizleme", "Yayındayken ya da kameran açıkken başka sayfaya geçince kendi görüntün köşede durur."), deskTip()));
  return () => offs.forEach(f => f());
}

// ── Bildirimler ──
function bildirim(el) {
  const desk = h("div"), muted = h("div.set-list");
  const drawDesk = () => {
    const perm = "Notification" in window ? Notification.permission : "yok";
    fill(desk, perm === "granted" ? prefToggle("desktop", "Masaüstü bildirimleri", "SCORD arka plandayken yeni mesajları ekranında gösterir.")
      : line("Masaüstü bildirimleri", perm === "yok" ? "Bu tarayıcı masaüstü bildirimini desteklemiyor." : perm === "denied" ? "Tarayıcı engelliyor. Adres çubuğundaki kilit simgesinden bildirim iznini aç, sonra sayfayı yenile." : "SCORD arka plandayken haberin olsun.",
        perm === "default" && button("İzin iste", busy(async () => { const r = await Notification.requestPermission(); if (r === "granted") setPref("desktop", true); drawDesk(); }), { kind: "primary", icon: "bell" })));
  };
  const drawMuted = () => {
    const ids = [...new Set([...Object.keys(pref("notify")), ...Object.keys(pref("muted"))])].map(Number);
    const rows = ids.map(id => { const s = S.servers.get(id), c = !s && channel(id); return s ? [id, s.name, "Sunucu", serverIcon(s, 38)] : c && [id, c.server_id ? c.name : channelName(c), c.server_id ? S.servers.get(c.server_id).name : "Özel mesaj", h("span.set-icon", null, icon(c.kind === "voice" ? "volume-2" : c.server_id ? "hash" : "message-circle", 19))]; }).filter(Boolean);
    fill(muted, rows.length ? rows.map(([id, name, sub, art]) => { const pick = select(levels(id), levelValue(id), v => pickLevel(id, v)); pick.setAttribute("aria-label", `${name} bildirimleri`); return h("div.set-item", null, art, h("div.grow", null, h("b.ellipsis", null, name), h("small.ellipsis", null, sub)), h("div.set-level", null, pick)); }) : h("p.muted", null, "Bir sohbetin, kanalın ya da sunucunun menüsünden Bildirimler'i seçersen burada listelenir."));
  };
  const hours = h("div"), drawHours = () => { const f = focusHour(); fill(hours, line("Odak saati", f ? `${timeOf(f.until)} saatine kadar açık.` : "Bir süre sessizlik; seçtiğin kişi ve sunucular yine haber verir, süre dolunca kendiliğinden biter.", button(f ? "Değiştir" : "Başlat", () => focusHours(), { icon: "moon-star" }))); };
  drawDesk(); drawMuted(); drawHours();
  const vol = range("Ses yüksekliği", pref("soundVolume"), { onchange: v => { setPref("soundVolume", v); play("message"); } });
  const pack = field("Ses paketi", select([["pulse", "Pulse · QuietStack"], ["classic", "Klasik · Tema sesleri"]], pref("effectPack"), value => {
    setPref("effectPack", value); play("mention");
  }));
  const previews = [["message", "Mesaj"], ["dm", "Özel mesaj"], ["mention", "Bahsetme"], ["join", "Katılma"],
    ["leave", "Ayrılma"], ["mute", "Mikrofon"], ["stream", "Yayın"], ["call", "Arama"]];
  const sound = h("div.set-sub", { inert: !pref("sounds") }, pack, vol,
    h("div.row", { style: { flexWrap: "wrap" } }, previews.map(([id, label]) => button(label, () => play(id), { icon: "play", kind: "small" }))));
  add(el, card(null, null, desk, toggle("Uygulama sesleri", pref("sounds"), v => { setPref("sounds", v); sound.inert = !v; }, "Bildirim, arama, mikrofon ve ses panosu efektleri."), sound),
    card("Neler için haber verilsin?", "Tek bir sohbet, kanal ya da sunucu için ayrı seçim de yapabilirsin.", prefToggle("notifyDm", "Özel mesajlar", "Birebir ve grup sohbetleri."), prefToggle("notifyMention", "Bahsetmeler ve yanıtlar", "Biri adını yazdığında ya da mesajını yanıtladığında."), prefToggle("notifyFriends", "Arkadaşlık", "İstekler, kabuller, sona eren arkadaşlıklar ve el sallamalar.")),
    card("Yokken ve odaklanırken", null, hours,
      line("Kaçırdıkların özeti", "Bu kadar uzak kalınca döndüğünde ne olduğunu kısaca söyler. Ctrl+K ile her zaman açabilirsin.", h("div.set-level", null, (() => { const s = select([[0, "Önerme"], [1, "1 saat"], [3, "3 saat"], [8, "8 saat"], [24, "1 gün"]], pref("catchupAfter"), v => setPref("catchupAfter", +v)); s.ariaLabel = "Özet önerme süresi"; return s; })()))),
    card("Sohbete özel bildirimler", null, muted));
  const offs = [on("me_update", drawHours), on("prefs", k => k === "notify" && drawMuted()), on("server_remove channel_delete", drawMuted)];
  return () => offs.forEach(f => f());
}

// ── Kısayollar ve hakkında ──
function kisayol(el) {
  add(el, card(null, null, prefToggle("voiceKeys", "Tek tuşla mikrofon ve ses", "Yazı kutusunda değilken M mikrofonu açıp kapatır, V sese katılır ya da ayrılır. Açıkken bu iki harfle yazmaya başlamak için önce kutuya tıkla.")));
  const rows = h("div.hk-rows"), list = h("div.hk-list"), note = h("p.set-error", { role: "alert" });
  const drawRows = () => { drawList(); fill(rows, Object.entries(HOTKEYS).map(([id, [label, first]]) => {
    const now = hotkey(id), b = h("button.btn.hk", { type: "button", "aria-label": `${label}: ${now ? keysOf(now).join(" ") : "kapalı"}, değiştir` }, now ? keysOf(now).map(k => h("kbd", null, k)) : h("span", null, "Kapalı"));
    b.onclick = () => {
      note.textContent = ""; fill(b, h("span", null, "Tuşlara bas")); b.classList.add("listening");
      const end = () => { removeEventListener("keydown", grab, true); b.onblur = null; if (b.isConnected) { drawRows(); rows.querySelectorAll(".hk")[Object.keys(HOTKEYS).indexOf(id)].focus(); } };
      const grab = e => { e.preventDefault(); e.stopPropagation(); if (e.key === "Escape") return end(); const combo = comboOf(e); if (!combo) return; const no = conflict(combo, id); if (no) note.textContent = `${keysOf(combo).join(" ")}: ${no}`; else setHotkey(id, combo === first ? null : combo); end(); };
      addEventListener("keydown", grab, true); b.onblur = () => { removeEventListener("keydown", grab, true); drawRows(); };
    };
    return h("div.set-line", null, h("div.grow", null, h("b", null, label)), b, now !== first && iconButton("undo-2", `${label}: varsayılana dön (${keysOf(first).join(" ")})`, () => { const no = conflict(first, id); note.textContent = no || ""; if (!no) { setHotkey(id, null); drawRows(); } }, { class: "small" }), now && iconButton("x", `${label} kısayolunu kapat`, () => { note.textContent = ""; setHotkey(id, ""); drawRows(); }, { class: "small" }));
  })); };
  const drawList = () => fill(list, SHORTCUTS.map(([title, keys]) => card(title, null, h("dl.keys", null, keys.map(([keys, text]) => h("div", null, h("dt", null, text), h("dd", null, keys.flatMap(k => k.startsWith("HK:") ? hotkey(k.slice(3)) ? keysOf(hotkey(k.slice(3))) : "Kapalı" : k).map(k => h("kbd", null, k === "PTT" ? keyName(pref("pttKey")) : k)))))))));
  drawRows();
  add(el, card("Ses kısayolları", "Değiştirmek için üstüne bas, sonra yeni tuşlara bas. SCORD ya da mini pencere öndeyken çalışır.", rows, note,
    window.scordDesktop && prefToggle("globalKeys", "Mikrofon ve sağırlaştırma her yerde çalışsın", "Ses kanalındayken, oyun ya da başka bir program öndeyken de geçerli olur."), h("small", null, "Bas konuş tuşu Ses ve görüntü bölümünde, konuşma biçiminin altındadır.")));
  add(el, list);
}
/** Masaüstü uygulamasının kendi ayarları; tarayıcıda yoktur. */
function desktopCard() {
  const desk = window.scordDesktop, body = h("div.col");
  if (!desk) return deskTip();
  const set = key => v => desk.settings({ [key]: v }).catch(oops);
  desk.settings().then(now => fill(body, toggle("Kapatınca çalışmaya devam etsin", now.tray, set("tray"), "Çarpıya basınca saatin yanındaki simgeye küçülür, bildirimler gelir."), toggle("Bilgisayar açılınca başlat", now.autostart, set("autostart"), "Pencere açmadan, simge olarak başlar.")), oops);
  return card("Masaüstü uygulaması", `Sürüm ${desk.version}`, body);
}
function phoneCard() {
  return card("Telefonda SCORD", "Ana ekrandan açılınca adres çubuğu kalkar, uygulama tam ekran olur.", line("Ana ekrana ekle", "", button("Ekle", busy(install), { icon: "smartphone" })),
    toggle("Kurulum önerisi", !installAsked(), v => setInstallAsked(!v), "Bir kez, kısa bir bildirimle hatırlatılır."));
}
function hakkinda(el) {
  const ping = h("b"), draw = () => { ping.textContent = S.ping === null ? "Bağlı değil" : `${S.ping} ms`; };
  const art = h("button.about-art", { type: "button", "aria-label": "Kutla", onclick: e => confetti(e.currentTarget) }, scene("giris", 260));
  draw();
  add(el, h("section.set-card.about", null, art, h("h3", null, "SCORD"), h("p", null, "Arkadaşlarınla yazıştığın, konuştuğun, oynadığın ve paylaştığın yer.")),
    card("Bağlantı", null, line("Sunucu gecikmesi", "Mesajların sunucuya gidip gelme süresi, beş saniyede bir ölçülür.", ping), line("Ses aktarma sunucusu", "Doğrudan bağlantı kurulamayan ağlarda (bazı iş yeri ve mobil ağlar) ses buradan geçer.", h("b", null, S.config.turn ? "Hazır" : "Kurulu değil"))),
    phone() ? phoneCard() : desktopCard(),
    card("Açık kaynak", "SCORD bu çalışmaları kullanır, emeği geçenlere teşekkürler.", h("div.set-list", null, [["Onest", "Arayüz yazı tipi, SIL Open Font License"], ["Bricolage Grotesque", "Başlık yazı tipi, SIL Open Font License"], ["Lucide", "Simgeler, ISC lisansı"], ["Open Peeps, Notionists, Lorelei ve DiceBear", "Demo botlarının yüzleri: Pablo Stanley, Zoish, Lisa Wischofsky ve DiceBear, CC0 1.0"], ["Fluent Emoji", "Demo botlarının nesne çizimleri ve demo emojileri: Microsoft, MIT lisansı"]].map(([a, b]) => h("div.set-item", null, h("div.grow", null, h("b", null, a), h("small", null, b)))))));
  return on("pong offline ready", draw);
}

// Sayfası yalnızca açılınca iner
function eklenti(el) {
  let clean, gone = false; const wait = spinner(); el.append(wait);
  import("./eklentiler.js").then(m => { if (gone) return; wait.remove(); clean = m.pluginPage(el, { card, show: id => open.show(id[0], { find: id[1] }) }); }).catch(oops);
  return () => { gone = true; clean?.(); };
}

const RENDER = { hesap, profil, gizlilik, gorunum, ses, bildirim, kisayol, hakkinda, sohbet: el => sohbet(el, { card, line, prefToggle }), eklenti, site: el => siteAdmin(el, { card, close: () => open.close() }) };

// ── Pencere ──
let open = null, nag = null;
/** Ayarları açar; açıksa yalnızca bölüme geçer. Bölümler: hesap, profil, gizlilik, gorunum, ses, bildirim, kisayol, hakkinda. */
export function openSettings(section, again = false) {
  if (open) return open.show(section || "hesap", { again });
  nag?.(); nag = null;
  let cleanup = null, current = null;
  const body = h("div.set-body"), title = h("h2", { tabIndex: -1 }), scroll = h("div.set-scroll", null, body), results = h("div.set-results", { hidden: true }), links = {};
  const mark = v => links.profil.classList.toggle("dirty", v);
  const show = (id, { again = false, find } = {}) => {
    id = RENDER[id] && (id !== "site" || isSiteAdmin()) ? id : "hesap";
    root.dataset.view = "detail";
    if (id !== current || again) {
      cleanup?.(); current = id; title.textContent = names[id];
      const page = h("div.set-page", { class: again ? "" : "enter" }); fill(body, page); scroll.scrollTop = 0;
      cleanup = RENDER[id](page, mark) || null;
      const from = spot(nav.querySelector("[aria-current]"), "::after");
      for (const [k, b] of Object.entries(links)) k === id ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current");
      slide(from, links[id], "::after");
    }
    if (find) jump(find);
  };
  const jump = (label, tries = 12) => {
    const t = [...body.querySelectorAll("h3, b, .field-label, .btn span")].find(e => e.textContent === label);
    if (!t) { if (tries) setTimeout(jump, 50, label, tries - 1); return; } // aygıt listeleri sonradan gelir
    const row = t.closest(".set-line, .toggle-row, .range-row, .field, .set-item") || t.closest(".set-card") || t;
    row.scrollIntoView({ block: "center" }); row.classList.add("set-flash"); setTimeout(() => row.classList.remove("set-flash"), 1600);
    row.querySelector("input:not([hidden]), select, button, textarea")?.focus({ preventScroll: true });
  };
  const search = h("input.input", { type: "search", placeholder: "Ayarlarda ara", "aria-label": "Ayarlarda ara", oninput: () => {
    const words = fold(search.value).split(/\s+/).filter(Boolean); results.hidden = !words.length; nav.hidden = !!words.length;
    if (!words.length) return;
    const hits = INDEX.filter(([s, label, more = ""]) => { const hay = fold(`${label} ${more} ${names[s]}`); return words.every(w => hay.includes(w)); });
    fill(results, hits.length ? hits.map(([s, label]) => h("button.set-hit", { type: "button", onclick: () => show(s, { find: label }) }, h("b", null, label), h("small", null, names[s]))) : h("p.muted", null, "Eşleşen ayar yok. Başka bir sözcük dene."));
  }, onkeydown: e => {
    if (e.key === "Enter") $("button", results)?.click();
    else if (e.key === "ArrowDown" && !results.hidden) { e.preventDefault(); $("button", results)?.focus(); }
    else if (e.key === "Escape" && search.value) { e.preventDefault(); e.stopPropagation(); search.value = ""; search.dispatchEvent(new Event("input")); }
  } });
  results.onkeydown = e => { const d = { ArrowDown: "nextElementSibling", ArrowUp: "previousElementSibling" }[e.key]; if (d) { e.preventDefault(); (document.activeElement[d] || search).focus(); } };
  const nav = h("nav", { "aria-label": "Ayar bölümleri" }, NAV.map(([group, items]) => h("div.set-group", null, h("small", null, group), items.filter(([id]) => id !== "site" || isSiteAdmin()).map(([id, label, ic]) => links[id] = h("button.side-link", { type: "button", onclick: () => show(id) }, icon(ic, 18), h("span.name", null, label), icon("chevron-right", 16))))));
  const m = modal({ title: "Ayarlar", bare: true, size: "full settings", onclose: () => {
    cleanup?.(); open = null;
    if (changed().length) nag = toast("Profil değişikliklerini kaydetmedin.", { ms: 8000, action: { label: "Geri dön", run: () => openSettings("profil") } });
  } });
  const back = () => { root.dataset.view = "list"; links[current]?.focus(); };
  const root = add(m.body, h("aside.set-nav", null, h("div.set-top", null, h("h2", null, "Ayarlar"), iconButton("x", "Kapat", m.close, { class: "only-narrow" })), h("div.set-search", null, icon("search", 17), search), results, nav),
    h("div.set-main", null, h("header.set-head", null, iconButton("arrow-left", "Bölümlere dön", back, { class: "only-narrow" }), title, h("span.grow"), iconButton("x", "Kapat", m.close)), scroll));
  open = { show, close: m.close };
  show(section || "hesap");
  mark(changed().length > 0);
  if (!section) root.dataset.view = "list";
  (section ? title : matchMedia("(max-width: 860px)").matches ? links.hesap : search).focus({ preventScroll: true });
}

// ── Özel durum ──
const PRESETS = [["🎮", "Oyundayım"], ["📚", "Ders çalışıyorum"], ["☕", "Kahve molası"], ["🎧", "Müzik dinliyorum"], ["🌙", "Uyuyorum"], ["🚌", "Yoldayım"]];
export function statusModal() {
  let emoji = S.me.custom.emoji, act = S.me.activity?.type !== "voice" && S.me.activity || null, type = act?.type || "";
  const text = h("input.input", { value: S.me.custom.text, maxLength: 128, placeholder: "Neler oluyor?", "aria-label": "Durum mesajı" });
  const face = h("button.status-emoji", { type: "button", "aria-label": "Emoji seç", onclick: async () => { const v = await pickEmoji(face); if (v) { emoji = v; draw(); } } });
  const clear = iconButton("x", "Durumu temizle", () => { emoji = ""; text.value = ""; draw(); text.focus(); });
  const draw = () => { fill(face, emoji ? emojiNode(emoji) : icon("smile-plus", 21)); clear.hidden = !emoji && !text.value; };
  text.addEventListener("input", draw);
  const what = h("input.input", { value: act?.name || "", maxLength: 64, "aria-label": "Etkinlik adı" });
  const more = h("input.input", { value: act?.details || "", maxLength: 64, "aria-label": "Etkinlik ayrıntısı", placeholder: "Ayrıntı, isteğe bağlı: dereceli maç, 3. bölüm" });
  const hints = { game: "Hangi oyun?", listen: "Hangi şarkı ya da sanatçı?", watch: "Hangi film, dizi ya da yayın?" };
  const setType = v => { type = v; what.hidden = more.hidden = !v; what.placeholder = hints[v] || ""; if (v) what.focus(); };
  const kinds = segmented([["", "Yok"], ["game", "Oynuyor", "gamepad-2"], ["listen", "Dinliyor", "music"], ["watch", "İzliyor", "tv"]], type, setType, "Etkinlik");
  what.hidden = more.hidden = !type; what.placeholder = hints[type] || ""; draw();
  const save = async () => {
    const name = what.value.trim(), next = type && name ? { type, name, details: more.value.trim() } : null, body = { custom: { emoji, text: text.value.trim() } };
    if (type && !name) { what.focus(); toast("Etkinliğin adını yaz ya da Yok'u seç.", { kind: "error" }); return false; }
    if (next?.type !== act?.type || next?.name !== act?.name || next?.details !== act?.details) body.activity = next;
    try { await api.patch("/me", body); } catch (e) { oops(e); return false; }
  };
  const m = modal({ title: "Durumun", subtitle: "Adının altında, arkadaş listelerinde ve profilinde görünür.", size: "status", body: [
    h("div.status-row", null, face, text, clear),
    h("div.presets", null, PRESETS.map(([e, t]) => h("button.chip", { type: "button", onclick: () => { emoji = e; text.value = t; draw(); } }, h("span", null, e), t))),
    h("div.field", null, h("span.field-label", null, "Etkinlik"), kinds, what, more, h("small", null, "Ses kanalındayken yerine kanalın adı görünür. Çevrimdışı olunca silinir."))],
    actions: [{ label: "Vazgeç" }, { label: "Kaydet", kind: "primary", run: save }] });
  for (const i of [text, what, more]) i.addEventListener("keydown", e => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); $("footer .primary", m.el).click(); } });
  text.focus();
}
