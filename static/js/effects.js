// Mesaj efektlerinin çizim motoru (lazy.js üzerinden yüklenir). Tek tuval ve tek parçacık havuzu vardır; son parça da sönünce döngü durur, tuval sayfadan çıkar.
// Parçalar önceden çizilmiş küçük resimlerdir, her karede yol çizilmez. Kareler yavaşlarsa parçaların yarısı bırakılır.
import { SPRING, animate, lite, still } from "./motion.js";

const COLORS = ["#7350ee", "#ff7a59", "#2fbfa7", "#4ea8f5", "#ffc145", "#f2557f"], MAX = 700;
const rnd = (a, b) => a + Math.random() * (b - a), pick = list => list[Math.floor(Math.random() * list.length)];
const level = () => document.documentElement.dataset.move || "normal", light = () => getComputedStyle(document.documentElement).colorScheme === "light";

// ── Parça resimleri ──
const sprites = new Map();
/** Bir kez çizilir, sonra kopyalanır. draw(g): merkezi (0,0) olan w×w alan. */
function sprite(key, w, draw) {
  if (sprites.has(key)) return sprites.get(key);
  const c = document.createElement("canvas"), g = c.getContext("2d"); c.width = c.height = w * 2; g.scale(2, 2); g.translate(w / 2, w / 2); draw(g);
  c.w = w; sprites.set(key, c); return c;
}
const paper = (c, kind) => sprite(`p${kind}${c}`, 20, g => {
  g.fillStyle = g.strokeStyle = c;
  if (kind === 1) { g.beginPath(); g.arc(0, 0, 4.5, 0, 7); g.fill(); }
  else if (kind === 2) { g.lineWidth = 3; g.lineCap = "round"; g.beginPath(); g.moveTo(-6, -5); g.bezierCurveTo(7, -6, -7, 5, 6, 5); g.stroke(); }
  else { g.fillRect(-4, -6, 8, 12); g.fillStyle = "#ffffff40"; g.fillRect(-4, -6, 8, 5); }
});
const heart = c => sprite(`h${c}`, 44, g => {
  g.scale(1.5, 1.5); g.fillStyle = c; g.beginPath(); g.moveTo(0, 10); g.bezierCurveTo(-16, 0, -12, -12, -5, -12); g.bezierCurveTo(-1.5, -12, 0, -9, 0, -7.5); g.bezierCurveTo(0, -9, 1.5, -12, 5, -12); g.bezierCurveTo(12, -12, 16, 0, 0, 10); g.fill();
  g.fillStyle = "#ffffff66"; g.beginPath(); g.ellipse(-5.5, -7, 2.6, 1.7, -.7, 0, 7); g.fill();
});
const glow = c => sprite(`g${c}`, 24, g => { const r = g.createRadialGradient(0, 0, 0, 0, 0, 11); r.addColorStop(0, "#fff"); r.addColorStop(.25, c); r.addColorStop(1, `${c}00`); g.fillStyle = r; g.fillRect(-12, -12, 24, 24); });
const puff = c => sprite(`u${c}`, 30, g => { const r = g.createRadialGradient(0, 0, 0, 0, 0, 14); r.addColorStop(0, `${c}b0`); r.addColorStop(1, `${c}00`); g.fillStyle = r; g.fillRect(-15, -15, 30, 30); });
const flake = (c, big) => sprite(`f${c}${big}`, 26, g => {
  g.strokeStyle = g.fillStyle = c; g.lineWidth = 1.5; g.lineCap = "round";
  if (!big) { g.beginPath(); g.arc(0, 0, 3.4, 0, 7); g.fill(); return; }
  for (let i = 0; i < 6; i++) { g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -10); g.moveTo(-3, -8.5); g.lineTo(0, -5.5); g.lineTo(3, -8.5); g.stroke(); g.rotate(Math.PI / 3); }
});
const balloon = c => sprite(`b${c}`, 76, g => {
  g.fillStyle = c; g.beginPath(); g.ellipse(0, -4, 23, 28, 0, 0, 7); g.fill(); g.beginPath(); g.moveTo(-5, 30); g.lineTo(5, 30); g.lineTo(0, 22); g.fill();
  g.fillStyle = "#00000018"; g.beginPath(); g.ellipse(4, 2, 18, 21, 0, 0, 7); g.fill(); g.fillStyle = c; g.beginPath(); g.ellipse(-2, -6, 19, 22, 0, 0, 7); g.fill();
  g.fillStyle = "#ffffff80"; g.beginPath(); g.ellipse(-10, -16, 4, 8, .5, 0, 7); g.fill();
});
const star = c => sprite(`s${c}`, 24, g => { g.fillStyle = c; g.beginPath(); for (let i = 0; i < 4; i++) { g.rotate(Math.PI / 2); g.moveTo(0, -10); g.quadraticCurveTo(1.4, -1.4, 10, 0); g.lineTo(0, 0); } g.fill(); });

// ── Motor ──
const cv = document.createElement("canvas"), g = cv.getContext("2d"), pool = [], live = [], layers = [];
cv.className = "fx-canvas"; cv.setAttribute("aria-hidden", "true");
let W = 0, H = 0, dpr = 1, raf = 0, last = 0, slow = 0, dense = 1;
/** Parça ekler. x y yer, vx vy hız, g yerçekimi, d sürtünme, z boy, l ömür (sn), a eksi ise gecikme, sw/sf salınım, flip kâğıt dönüşü, tail ışık izi, grow büyüyerek belirme, end bitince. */
function put(s, o) {
  if (live.length >= MAX) return null;
  const p = Object.assign(pool.pop() || {}, { s, x: 0, y: 0, vx: 0, vy: 0, g: 0, d: 0, r: 0, vr: 0, z: 1, a: 0, l: 2, sw: 0, sf: 2, ph: Math.random() * 6.3, flip: false, tail: null, grow: 0, out: .5, end: null, step: null, string: false }, o);
  live.push(p); return p;
}
const count = n => Math.round(n * dense);
function frame(now) {
  raf = 0;
  if (!cv.isConnected) return stop();
  const ms = now - last, dt = Math.min(.034, ms / 1000); last = now;
  if ((slow = ms > 30 && ms < 300 ? slow + 1 : Math.max(0, slow - 1)) > 12) { slow = 0; dense *= .6; for (let i = live.length - 1; i > 0; i -= 2) drop(i); }
  g.setTransform(dpr, 0, 0, dpr, 0, 0); g.globalAlpha = 1; g.clearRect(0, 0, W, H);
  for (let i = layers.length - 1; i >= 0; i--) if (!layers[i](dt)) layers.splice(i, 1);
  for (let i = live.length - 1; i >= 0; i--) {
    const p = live[i]; p.a += dt; if (p.a < 0) continue;
    if (p.d) { const k = Math.max(0, 1 - p.d * dt); p.vx *= k; p.vy *= k; }
    p.vy += p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.r += p.vr * dt;
    if (p.a > p.l || p.y > H + 60 && p.vy >= 0 || p.y < -140 && p.vy < 0 || p.step?.(p, dt)) { const end = p.end; drop(i); end?.(p); continue; }
    const alpha = Math.min(1, (p.l - p.a) / p.out), x = p.x + (p.sw ? Math.sin(p.ph + p.a * p.sf) * p.sw : 0), t = p.grow ? Math.min(1, p.a / p.grow) : 1, z = p.z * (t < 1 ? 1 - (1 - t) ** 3 * Math.cos(t * 7) : 1);
    g.globalAlpha = alpha;
    if (p.tail) { g.setTransform(dpr, 0, 0, dpr, 0, 0); g.strokeStyle = p.tail; g.lineWidth = 2 * p.z; g.beginPath(); g.moveTo(x - p.vx * .1, p.y - p.vy * .1); g.lineTo(x, p.y); g.stroke(); }
    if (p.string) { g.setTransform(dpr, 0, 0, dpr, 0, 0); g.strokeStyle = "#8886"; g.lineWidth = 1.3; g.beginPath(); g.moveTo(x, p.y + 30 * z); g.bezierCurveTo(x + Math.sin(p.a * 3 + p.ph) * 9, p.y + 52 * z, x - Math.sin(p.a * 3 + p.ph) * 9, p.y + 72 * z, x + 2, p.y + 92 * z); g.stroke(); }
    const cos = Math.cos(p.r) * z * dpr, sin = Math.sin(p.r) * z * dpr, f = p.flip ? Math.cos(p.a * 9 + p.ph) : 1;
    g.setTransform(cos, sin, -sin * f, cos * f, x * dpr, p.y * dpr); g.drawImage(p.s, -p.s.w / 2, -p.s.w / 2, p.s.w, p.s.w);
  }
  if (live.length || layers.length) raf = requestAnimationFrame(frame); else stop();
}
function drop(i) { const p = live[i], e = live.pop(); if (i < live.length) live[i] = e; p.end = p.step = null; if (pool.length < MAX) pool.push(p); }
/** Her şeyi durdurur ve tuvalin belleğini bırakır. */
export function stop() { cancelAnimationFrame(raf); raf = 0; while (live.length) drop(live.length - 1); layers.length = 0; removeEventListener("pointermove", poke); removeEventListener("pointerdown", poke); cv.remove(); cv.width = cv.height = 0; }
export const running = () => !!raf;
document.addEventListener("visibilitychange", () => document.hidden && raf && stop()); // gizli sekmede kare gelmez, dönünce yarım efekt sürmesin

/** Tuvali mesajın listesine (yoksa bütün pencereye) oturtur; başka yerdeyse oradaki efekt biter. */
function seat(el) {
  const host = el?.closest?.(".chat-list") || document.body;
  if (cv.parentElement !== host) {
    stop(); const whole = host === document.body; cv.popover = whole ? "manual" : null; cv.classList.toggle("whole", whole); host.append(cv); if (whole) cv.showPopover(); // açık pencerenin de üstünde
    W = cv.clientWidth; H = cv.clientHeight; dpr = Math.min(1.5, devicePixelRatio || 1); cv.width = W * dpr; cv.height = H * dpr;
  }
  dense = { sade: .35, coskulu: 1.6 }[level()] || 1; if (W < 520) dense *= .6; if (lite()) dense *= .5; slow = 0;
  const a = el?.getBoundingClientRect?.(), b = cv.getBoundingClientRect(), k = b.width / W || 1;
  return a ? { x: (a.left - b.left) / k, y: (a.top - b.top) / k, w: a.width / k, h: a.height / k } : { x: W / 2, y: H / 2, w: 0, h: 0 };
}
const go = () => { if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); } };

// ── Efektler ── at: mesaj balonunun tuvaldeki yeri
function pop(x, y, n, c, power = 190) { for (let i = 0; i < n; i++) { const a = rnd(0, 6.3), v = rnd(.3, 1) * power; put(paper(c || pick(COLORS), i % 3), { x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 60, g: 620, d: 1.8, vr: rnd(-8, 8), z: rnd(.5, .9), l: rnd(.7, 1.2), flip: true }); } }
function konfeti() {
  for (const side of [0, 1]) for (let i = 0, n = count(80); i < n; i++) {
    const a = (side ? -Math.PI + .95 : -.95) + rnd(-.42, .42), v = rnd(.45, 1) * Math.min(1750, 760 + H * 1.15);
    put(paper(COLORS[i % 6], i % 5 === 0 ? 1 : i % 7 === 0 ? 2 : 0), { x: side ? W + 8 : -8, y: H * .96, vx: Math.cos(a) * v * Math.min(1, W / 900 + .3), vy: Math.sin(a) * v, g: 760, d: 1.7, r: rnd(0, 6), vr: rnd(-9, 9), z: rnd(.7, 1.25), a: -rnd(0, .12) - side * .09, l: rnd(2.6, 3.8), sw: rnd(4, 14), sf: rnd(3, 6), flip: i % 5 !== 0 });
  }
}
/** Patlama biçimleri: küre, halka, kalp, salkım söğüt. */
function explode(x, y, c, shape) {
  const n = count(shape === "halka" ? 34 : 52), two = pick(COLORS);
  for (let i = 0; i < n; i++) {
    const a = i / n * Math.PI * 2; let vx = Math.cos(a), vy = Math.sin(a), v = shape === "halka" ? 250 : rnd(.25, 1) * 300;
    if (shape === "kalp") { vx = 16 * Math.sin(a) ** 3 / 16; vy = -(13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a)) / 16; v = 250; }
    const col = shape === "sogut" ? "#ffc145" : i % 3 ? c : two;
    put(glow(col), { x, y, vx: vx * v, vy: vy * v, g: shape === "sogut" ? 130 : 95, d: shape === "sogut" ? 1.1 : 1.7, z: rnd(.35, .7), l: shape === "sogut" ? rnd(1.5, 2.1) : rnd(.9, 1.5), out: .7, tail: col });
  }
  put(glow("#ffffff"), { x, y, z: 5, l: .18, out: .18 });
}
function havai() {
  const shapes = ["kure", "halka", "kalp", "kure", "sogut"], n = Math.max(2, Math.round(5 * Math.min(1, dense) + (dense > 1 ? 2 : 0)));
  for (let i = 0; i < n; i++) {
    const c = COLORS[i % 6], top = rnd(.16, .42) * H, vy = -Math.sqrt(2 * 520 * (H - top)), x = W * (.16 + .68 * ((i * 2 + 1) % n + .5) / n);
    put(glow(c), { x, y: H + 6, vx: rnd(-30, 30), vy, g: 520, z: .8, a: -i * .42 - rnd(0, .1), l: -vy / 520, out: .01, tail: "#ffe3a6", end: p => p.y < H && explode(p.x, p.y, c, shapes[i % 5]) });
  }
}
function kalp(at) {
  const reds = ["#f2557f", "#ff7a9c", "#e63d6b", "#ff9db5", "#b06cf0"];
  for (let i = 0, n = count(38); i < n; i++) { const near = i % 3 !== 0; put(heart(pick(reds)), { x: near ? at.x + rnd(0, Math.max(60, Math.min(at.w, 320))) : rnd(0, W), y: near ? at.y + rnd(0, at.h) : H + 30, vx: rnd(-16, 16), vy: -rnd(110, 240), d: .12, r: rnd(-.35, .35), vr: rnd(-.3, .3), z: rnd(.35, 1.05), a: -rnd(0, 1.5), l: rnd(2.4, 3.8), sw: rnd(8, 26), sf: rnd(1.6, 3), grow: .5, out: .9 }); }
  put(heart("#f2557f"), { x: Math.min(W - 70, at.x + Math.min(at.w, 320) / 2), y: at.y + at.h / 2, vy: -70, z: 2.5, l: 2, grow: .6, out: .7, r: -.08, vr: .05 });
}
/** Kar: düşen taneler yazma kutusunun üstünde birikir, sonunda erir. */
function kar() {
  const c = light() ? "#7fa9d6" : "#eef4ff", step = 12, pile = new Float32Array(Math.ceil(W / step) + 2), n = count(150); let t = 0;
  for (let i = 0; i < n; i++) { const near = Math.random(); put(flake(c, near > .72), { x: rnd(-20, W + 20), y: -16, vx: rnd(-12, 26), vy: 95 + near * 150, z: .45 + near * .75, r: rnd(0, 6), vr: rnd(-1.4, 1.4), a: -rnd(0, 3.2), l: 14, sw: rnd(6, 24), sf: rnd(.8, 2),
    step(p) { const k = Math.max(0, Math.min(pile.length - 1, Math.round(p.x / step))); if (p.y < H - pile[k] - 2) return false; if (pile[k] < 20) { pile[k] += 2.6 * p.z; pile[Math.max(0, k - 1)] += 1.3 * p.z; pile[Math.min(pile.length - 1, k + 1)] += 1.3 * p.z; } return true; } }); }
  layers.push(dt => {
    t += dt; if (t > 4 && !live.some(p => p.step)) { let top = 0; for (let i = 0; i < pile.length; i++) { pile[i] *= Math.max(0, 1 - 1.9 * dt); top = Math.max(top, pile[i]); } if (top < .6) return false; }
    if (t > 20) return false;
    g.fillStyle = c; g.globalAlpha = .92; g.beginPath(); g.moveTo(0, H); g.lineTo(0, H - pile[0]);
    for (let i = 1; i < pile.length; i++) { const a = (i - .5) * step; g.quadraticCurveTo((i - 1) * step, H - pile[i - 1], a, H - (pile[i - 1] + pile[i]) / 2); }
    g.lineTo(W, H); g.fill(); g.globalAlpha = 1; return true;
  });
}
const burstAt = p => { const c = p.color; pop(p.x, p.y, 12, c); put(star("#ffffff"), { x: p.x, y: p.y, z: 2.2, l: .22, out: .22 }); };
/** Fare balona değince (dokunmatikte basınca) balon patlar; tıklama alttaki düğmeye gitmeye devam eder. */
function poke(e) {
  if (e.pointerType === "touch" && e.type === "pointermove") return;
  const b = cv.getBoundingClientRect(), k = b.width / W || 1, x = (e.clientX - b.left) / k, y = (e.clientY - b.top) / k;
  for (let i = live.length - 1; i >= 0; i--) { const p = live[i]; if (p?.string && p.a > 0 && Math.hypot(p.x + Math.sin(p.ph + p.a * p.sf) * p.sw - x, p.y - 6 - y) < 30 * p.z) { const at = { x, y: p.y, color: p.color }; drop(i); burstAt(at); } }
}
function balon() {
  for (let i = 0, n = Math.max(5, count(15)); i < n; i++) { const c = COLORS[i % 6], z = rnd(.7, 1.25), p = put(balloon(c), { x: W * (i + .5) / n + rnd(-20, 20), y: H + 60, vy: -rnd(105, 175) * (.7 + H / 1600), z, a: -rnd(0, 1.5), l: 12, sw: rnd(8, 20), sf: rnd(.9, 1.7), r: rnd(-.08, .08), string: true }); if (p) p.color = c; }
  addEventListener("pointermove", poke, { passive: true }); addEventListener("pointerdown", poke, { passive: true });
}
function bolt(x0, y0, x1, y1) {
  let pts = [[x0, y0], [x1, y1]], far = Math.hypot(x1 - x0, y1 - y0) * .13; const forks = [];
  while (far > 5) { const next = [pts[0]]; for (let i = 1; i < pts.length; i++) { const [ax, ay] = pts[i - 1], [bx, by] = pts[i]; next.push([(ax + bx) / 2 + rnd(-far, far), (ay + by) / 2 + rnd(-far, far) * .35], [bx, by]); } pts = next; far *= .52; }
  for (let i = 4; i < pts.length - 3; i += 6) if (Math.random() < .6) { let [x, y] = pts[i]; const f = [[x, y]], dir = Math.random() < .5 ? -1 : 1; for (let k = 0; k < 6; k++) f.push([x += dir * rnd(4, 24), y += rnd(8, 24)]); forks.push(f); }
  return [[pts, 1], ...forks.map(f => [f, .5])];
}
function simsek(at, el) {
  const x = at.x + Math.min(at.w, 260) / 2, y = at.y + 4, calm = level() === "sade", dark = !light();
  const strike = (delay, from) => { let t = -delay, lines = null; layers.push(dt => {
    t += dt; if (t < 0) return true;
    if (!lines) { lines = bolt(from, -10, x, y); if (!delay && !calm) animate(el.closest(".msgs"), [{ transform: "none" }, { transform: "translate(-5px, 3px)" }, { transform: "translate(4px, -2px)" }, { transform: "translate(-2px, 1px)" }, { transform: "none" }], { duration: 260, easing: "linear" });
      for (let i = 0; i < count(16); i++) { const a = rnd(-Math.PI, 0), v = rnd(80, 300); put(glow("#ffd65c"), { x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: 700, z: rnd(.3, .6), l: rnd(.4, .8), tail: "#ffd65c" }); } }
    const life = .42; if (t > life) return false;
    const k = (1 - t / life) * (t > .07 && t < .11 ? .35 : 1); // tek yumuşak parlama: art arda yanıp sönme ışığa duyarlı kişiyi zorlar
    if (!delay && !calm) { g.globalAlpha = .2 * (1 - t / life) ** 2; g.fillStyle = dark ? "#cdd8ff" : "#8fa6ff"; g.fillRect(0, 0, W, H); }
    g.lineJoin = g.lineCap = "round";
    for (const [w, c, al] of [[16, "#7c8cff", .22], [6, "#9db0ff", .6], [2.2, dark ? "#ffffff" : "#3f4bd8", 1]]) { g.strokeStyle = c; for (const [line, part] of lines) { g.globalAlpha = al * k * part; g.lineWidth = w * (part === 1 ? 1 : .55); g.beginPath(); line.forEach(([px, py], i) => i ? g.lineTo(px, py) : g.moveTo(px, py)); g.stroke(); } }
    g.globalAlpha = 1; return true;
  }); };
  strike(0, Math.min(W - 20, x + rnd(-120, 160))); if (!calm) strike(.5, rnd(.2, .9) * W);
}
function carpma(at, el) {
  const box = el.querySelector(".msg-main"), calm = level() === "sade";
  animate(box, [{ transformOrigin: "0 50%", transform: "scale(2.5) rotate(-5deg)", opacity: 0 }, { transformOrigin: "0 50%", transform: "scale(.93, .88)", opacity: 1, offset: .5 }, { transformOrigin: "0 50%", transform: "scale(1.03, 1.02)", offset: .72 }, { transformOrigin: "0 50%", transform: "none" }], { duration: 460, easing: "cubic-bezier(.5, 0, .6, 1)" });
  setTimeout(() => {
    if (!cv.isConnected || !el.isConnected) return;
    const dust = light() ? "#9a93ad" : "#b9b4d6", w = Math.min(at.w, 360);
    for (let i = 0; i < count(30); i++) { const side = i % 2 ? 1 : -1; put(puff(dust), { x: side > 0 ? at.x + w * rnd(.5, 1) : at.x + w * rnd(0, .5), y: at.y + at.h - 3, vx: side * rnd(60, 330), vy: -rnd(5, 90), g: 60, d: 2.6, z: rnd(.5, 1.7), l: rnd(.5, 1), out: .5 }); }
    go();
    let n = 0; for (let p = el.previousElementSibling; p && n < 7 && !calm; p = p.previousElementSibling) if (p.m) animate(p, [{ transform: "none" }, { transform: `translateY(${-9 + n}px)`, offset: .35 }, { transform: "none" }], { duration: 260, delay: n++ * 22, easing: "ease-out" });
  }, 225);
  layers.push((t => dt => (t += dt) < .5)(0)); // tuval, toz kalkana kadar yerinde kalsın
}
function dev(at, el) {
  animate(el.querySelector(".msg-text") || el.querySelector(".msg-main"), [{ transformOrigin: "0 100%", transform: "scale(.15) rotate(-8deg)", opacity: 0 }, { transformOrigin: "0 100%", transform: "none", opacity: 1 }], { duration: 640, easing: level() === "sade" ? "ease-out" : SPRING });
  for (let i = 0; i < count(14); i++) put(star(pick(COLORS)), { x: at.x + rnd(0, Math.min(at.w, 420)), y: at.y + rnd(0, at.h), vy: -rnd(20, 70), z: rnd(.4, 1.1), a: -rnd(.15, .6), l: rnd(.6, 1), grow: .25, vr: rnd(-1, 1) });
}
// Sözcükle tetiklenen küçük kutlamalar: yalnızca balonun üstünde, birkaç parça
function kutlu(at) { for (let i = 0; i < count(18); i++) put(i % 4 ? paper(COLORS[i % 6], i % 3) : star("#ffc145"), { x: at.x + rnd(0, Math.min(at.w, 280)), y: at.y + 6, vx: rnd(-70, 70), vy: -rnd(120, 290), g: 420, d: 1.1, vr: rnd(-7, 7), z: rnd(.45, .8), a: -rnd(0, .25), l: rnd(1, 1.7), flip: i % 4 > 0 }); }
function yeniyil(at) { for (let i = 0; i < count(22); i++) put(i % 2 ? star(pick(["#ffc145", "#ffe08a", "#4ea8f5"])) : flake(light() ? "#7fa9d6" : "#eef4ff", i % 4 === 0), { x: at.x + rnd(-10, Math.min(at.w, 300)), y: at.y - rnd(10, 60), vx: rnd(-12, 12), vy: rnd(18, 60), z: rnd(.35, .85), a: -rnd(0, .8), l: rnd(1.1, 2), grow: .3, vr: rnd(-1.5, 1.5), sw: 7 }); }

const RUN = { konfeti, havai, kalp, kar, balon, simsek, carpma, dev, kutlu, yeniyil };
/** Efekti oynatır. el: mesaj satırı; yoksa bütün pencerede. Azaltılmış harekette hiçbir şey yapmaz. */
export function play(name, el) {
  if (still() || document.hidden || !RUN[name]) return;
  const box = el?.querySelector?.(".msg-text") || el?.querySelector?.(".msg-content"), text = box?.firstChild && document.createRange(); text?.selectNodeContents(box); // satırın tamamı değil, yazının kapladığı yer
  const at = seat(text ? { getBoundingClientRect: () => text.getBoundingClientRect(), closest: s => el.closest(s) } : el); RUN[name](at, el); go();
}
