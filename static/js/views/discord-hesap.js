// Discord bağı: Ayarlar > Hesabım satırı ve Discord'dan dönüş (?discord=...). Yalnızca gerekince iner.
import * as api from "../api.js";
import { S } from "../store.js";
import { avatar, button, field, fill, h, modal, oops, toast } from "../ui.js";
import { openSettings } from "../lazy.js";

/** Parola sorar; run(parola) hata verirse pencere açık kalır. */
function ask(title, text, label, kind, run) {
  const password = h("input.input", { type: "password", autocomplete: "current-password", maxLength: 200 });
  const go = async () => { if (!password.value) { password.focus(); return false; } try { await run(password.value); } catch (e) { oops(e); return false; } };
  const box = modal({ title, size: "small", body: [h("p", null, text), field("SCORD parolan", password)], actions: [{ label: "Vazgeç" }, { label, kind, run: go }] });
  password.addEventListener("keydown", async e => { if (e.key === "Enter") { e.preventDefault(); if (await go() !== false) box.close(); } });
  password.focus();
}
/** Hesabım bölümündeki satır; Discord girişi kurulu değilse ve bağ yoksa boş kalır. */
export function discordLine(line) {
  const el = h("div", { hidden: true });
  const draw = async () => {
    const { enabled, linked } = await api.get("/auth/discord/account"); el.hidden = !enabled && !linked;
    fill(el, line("Discord", linked ? S.me.needs_password ? "Bağlı. Bağı koparmak için önce bir SCORD parolası oluştur." : "Bağlı. “Discord ile giriş yap” bu hesabı açar." : "Bağlarsan giriş ekranındaki Discord düğmesi de bu hesabı açar. Discord'daki mesajların alınmaz.",
      linked ? button("Bağı kopar", () => ask("Discord bağını kopar", "Bu hesaba bundan sonra yalnızca SCORD parolanla girilir. Discord düğmesi ayrı bir profil açar.", "Bağı kopar", "danger", async password => { await api.post("/auth/discord/unlink", { password }); await draw(); toast("Discord bağı koparıldı.", { kind: "ok" }); }), { disabled: !!S.me.needs_password })
        : button("Bağla", () => ask("Discord hesabını bağla", "Hesabına yeni bir giriş yolu ekliyorsun, bu yüzden parolanı soruyoruz. Sonra Discord'un onay sayfası açılır.", "Discord'a git", "primary", async password => { location.assign((await api.post("/auth/discord/link", { password })).url); }), { icon: "link" })));
  };
  draw().catch(() => {});
  return el;
}

const SAY = { linked: ["Discord hesabın bağlandı.", "ok"], taken: ["Bu Discord hesabı başka bir SCORD hesabına bağlı. Önce oradan kaldırılmalı.", "error"], have: ["Hesabına başka bir Discord hesabı bağlı. Önce onu kaldır.", "error"], error: ["Discord işlemi tamamlanamadı. Tekrar deneyebilirsin.", "error"] };
/** Discord'dan dönüşün sonucu (main.js, oturum açılınca bir kez). */
export function arrived(code) {
  if (code !== "new") { if (SAY[code]) { toast(SAY[code][0], { kind: SAY[code][1] }); openSettings("hesap"); } return; }
  modal({ title: "Discord resmin gelsin mi?", size: "small", body: [h("div.dc-first", null, avatar(S.me, 72), h("p", null, `Hoş geldin ${S.me.name}. İstersen Discord'daki profil resmini buraya kopyalayabiliriz. Sonra Ayarlar > Profil bölümünden değiştirirsin.`))],
    actions: [{ label: "Böyle kalsın" }, { label: "Resmimi getir", kind: "primary", run: async () => { try { const { url } = await api.post("/auth/discord/avatar"); await api.patch("/me", { avatar: url }); toast("Profil resmin hazır.", { kind: "ok" }); } catch (e) { oops(e); } } }] });
}
