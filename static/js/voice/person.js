// Kişiye özel hızlı panel: ses düzeyi, bende sustur, kamerasını gizle, bağlantının sade dille özeti.
import { S, on, pref, setPref, user } from "../store.js";
import { avatar, button, fill, h, icon, oops, popover, range, toggle } from "../ui.js";
import { userMenu } from "../views/profile.js";
import { V, leanTo, volumeOf } from "./engine.js";
import { linkAdvice } from "./tune.js";

/** {kişi: true} tercihini açar ya da kaldırır. */
export function setFor(key, id, on) { const { [id]: _, ...rest } = pref(key); setPref(key, on ? { ...rest, [id]: true } : rest); }
export const isFor = (key, id) => !!pref(key)[id];
const setVolume = (key, v) => setPref("userVolumes", { ...pref("userVolumes"), [key]: v });
const WORD = { iyi: "Bağlantı iyi", orta: "Bağlantı orta", zayif: "Bağlantı zayıf" };

export function personPanel(anchor, id, serverId) {
  const u = user(id), s = (S.voice.get(V.channelId) || []).find(x => x.user.id === id), link = h("section.pp-link", { "aria-live": "polite" }); let shown = "";
  const draw = () => {
    const p = V.stats.peers?.[id], a = linkAdvice(p, u.name, Object.entries(V.stats.peers || {}).filter(([k]) => +k !== id).map(([, v]) => v)), sig = a.text + p?.rtt + p?.loss;
    if (sig === shown) return; shown = sig; link.dataset.grade = p ? a.grade : "";
    fill(link, icon("signal", 18), h("div", null, h("b", null, p ? WORD[a.grade] : "Ölçülüyor"), h("p", null, a.text), p && h("small", null, `Gecikme ${p.rtt} ms, kayıp %${(p.loss * 100).toFixed(p.loss && p.loss < .1 ? 1 : 0)}`)));
  };
  draw();
  const p = popover(anchor, h("div.person-pop", null, h("header", null, avatar(u, 36), h("b.ellipsis", null, u.name)),
    range("Ses düzeyi", volumeOf(id), { max: 200, oninput: v => setVolume(id, v) }), s?.screen && range("Yayın sesi", volumeOf(id, "saud"), { max: 200, oninput: v => setVolume(`${id}:ekran`, v) }),
    toggle("Fısıltıya eğil", V.lean === id, v => leanTo(v ? id : null).catch(oops), "Mikrofonun yalnızca ona gider, ötekilere hiç gönderilmez. O da sana eğilmedikçe onun sesini herkes duyar. Odadakiler fısıldaştığınızı görür."),
    toggle("Bende sustur", isFor("localMuted", id), v => setFor("localMuted", id, v), "Yalnızca sen duymazsın, ona haber gitmez."),
    (s?.video || isFor("hiddenCams", id)) && toggle("Kamerasını gizle", isFor("hiddenCams", id), v => setFor("hiddenCams", id, v), "Yalnızca sende görünmez."), link,
    button("Diğer seçenekler", () => { p.close(); userMenu(anchor, id, serverId); }, { kind: "small wide", icon: "ellipsis" })), { side: "top", onclose: on("voice:stats", draw) });
}
