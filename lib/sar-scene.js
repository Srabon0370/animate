// =====================================================================
//  SAR scene runtime — appended to the generated `const SAR = {...}` by lib/compose.mjs.
//  One beat = one shot (held, hard cut on the 8th grid), drawn with the cut-paper kit in
//  fractions of the frame, so the same code lays out 9:16 (PORTRAIT) and 16:9 (WIDE).
// =====================================================================
const PATTERN = [
  (c) => pat.dots(c, 4, 70),
  (c) => pat.stripes(c, 6, 36, 0.28),
  (c) => pat.dots(c, 6, 58),
  (c) => pat.stripes(c, 3, 24, -0.4),
];

// ---- light: one key light for the whole piece, warm from the upper left, so every shadow falls
// down-right and every card reads as a sheet lying on a lit page. Nothing below picks its own light.
const LIGHT = { x: 0.62, y: 0.78, warm: 'rgba(255,246,214,0.34)', cool: 'rgba(46,40,92,0.16)' };
// shadow blur is the expensive part of a cutout (a wide blur on a big card dominates the frame cost),
// so the depth moves the shadow further without a wider blur
const lit = (d = 8, extra = {}) => ({ sx: LIGHT.x * d, sy: LIGHT.y * d, sb: 5 + d * 0.7, shc: 'rgba(34,22,14,0.32)', ...extra });
// the wash and the corner falloff are one still picture: built once at 1/6 size and scaled up, so a
// frame pays one small blit instead of two full-resolution gradient fills (that was ~9s of a render)
let LIGHT_LAYER = null;
function lightLayer() {
  if (LIGHT_LAYER) return LIGHT_LAYER;
  const q = 6, c = document.createElement('canvas');
  c.width = Math.max(3, Math.round(W / q)); c.height = Math.max(3, Math.round(H / q));
  const g = c.getContext('2d'), cw = c.width, ch = c.height;
  const wg = g.createLinearGradient(0, 0, cw, ch);
  wg.addColorStop(0, LIGHT.warm);
  wg.addColorStop(0.42, 'rgba(255,246,214,0.06)');
  wg.addColorStop(1, 'rgba(46,40,92,0.24)');
  g.fillStyle = wg; g.fillRect(0, 0, cw, ch);
  const vg = g.createRadialGradient(cw * 0.44, ch * 0.36, Math.min(cw, ch) * 0.22, cw * 0.5, ch * 0.52, Math.max(cw, ch) * 0.8);
  vg.addColorStop(0, 'rgba(20,12,6,0)');
  vg.addColorStop(0.7, 'rgba(20,12,6,0.05)');
  vg.addColorStop(1, 'rgba(20,12,6,0.17)');
  g.fillStyle = vg; g.fillRect(0, 0, cw, ch);
  LIGHT_LAYER = c;
  return c;
}
function lightWash() {
  ctx.save(); ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'low';
  ctx.drawImage(lightLayer(), 0, 0, W, H); ctx.restore();
}
// a warm highlight on the lit side of the hero and a warm bloom on the payoff
function rim(x, y, r, a = 0.5) {
  ctx.save(); ctx.beginPath(); ctx.arc(x, y, r * 0.95, Math.PI * 1.02, Math.PI * 1.66);
  ctx.strokeStyle = `rgba(255,248,222,${a})`; ctx.lineWidth = Math.max(2, r * 0.07); ctx.lineCap = 'round'; ctx.stroke(); ctx.restore();
}
function bloom(x, y, r, a = 0.4) {
  const g = ctx.createRadialGradient(x, y, r * 0.1, x, y, r);
  g.addColorStop(0, `rgba(255,244,206,${a})`);
  g.addColorStop(0.55, `rgba(255,236,178,${a * 0.4})`);
  g.addColorStop(1, 'rgba(255,236,178,0)');
  ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = g; ctx.fillRect(x - r, y - r, 2 * r, 2 * r); ctx.restore();
}

function wrapText(str, size, maxW) {
  const words = String(str).split(/\s+/).filter(Boolean);
  const lines = [];
  let cur = '';
  for (const w of words) {
    const test = cur ? cur + ' ' + w : w;
    if (!cur || handW(test, size) <= maxW) cur = test;
    else { lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  // balance the lines so a single orphan word never sits alone on the last line
  for (let pass = 0; pass < 2; pass++) {
    if (lines.length < 2) break;
    const last = lines[lines.length - 1], prev = lines[lines.length - 2];
    const lastW = handW(last, size), prevW = handW(prev, size);
    if (lastW >= prevW * 0.62) break;
    const moved = prev.split(' ');
    const w = moved.pop();
    if (!moved.length) break;
    const cand = `${w} ${last}`;
    if (handW(cand, size) > maxW) break;
    lines[lines.length - 2] = moved.join(' ');
    lines[lines.length - 1] = cand;
  }
  return lines;
}
function fitCaption(text, size, maxW, maxLines) {
  let s = size, lines = wrapText(text, s, maxW);
  while ((lines.length > maxLines || lines.some((l) => handW(l, s) > maxW)) && s > 26) {
    s *= 0.93;
    lines = wrapText(text, s, maxW);
  }
  return { size: s, lines };
}
// a torn paper strip with handwritten lines, written on from its start time
function handStrip(lines, size, cx, cy, key, t0, fill) {
  const lh = size * 1.3;
  const w = Math.max(...lines.map((l) => handW(l, size))) + size * 1.15;
  const h = lines.length * lh + size * 0.35;
  const frac = ev(t0 + 0.12, 0.55);
  cut(rect(cx - w / 2, cy - h / 2, w, h, 4), fill ?? PAL.paper, { key: 'strip' + key, tear: 1.8, ...lit(5) });
  if (size > 44) cut(rect(cx - 34, cy - h / 2 - 15, 68, 28, 2), 'rgba(240,230,190,0.78)', { key: 'tape' + key, shadow: false, grain: 0.3, shade: false });
  lines.forEach((l, i) => {
    const y = cy - h / 2 + size * 0.42 + (i + 0.78) * lh;
    handText(l, cx - handW(l, size) / 2, y, size, PAL.ink, { frac, key: 'cap' + key + i });
  });
  return { w, h };
}
// small handwritten labels are decoration, not text the check should police
function drawBeat(b) {
  const u = UNIT, i = b.i, isTitle = b.kind === 'title', isEnd = b.kind === 'end';
  // the sheet, under the piece's one key light
  cut(rect(-30, -30, W + 60, H + 60, 0), b.bg, { key: 'bg' + i, shadow: false, tear: 0, shade: false, pat: PATTERN[b.pat % PATTERN.length](b.patCol) });
  lightWash();
  // a big tilted accent card behind the hero, laid down on the cut and settling a hair up
  const heroX = PORTRAIT ? LX(0.5) : LX(0.27);
  const heroY = PORTRAIT ? LY(isTitle ? 0.31 : 0.32) : LY(0.5);
  const cardW = (PORTRAIT ? 0.6 : 0.3) * W, cardH = cardW * 0.82;
  const age = TT - b.t0;
  const settle = EZ.o3(clamp(age / 0.36));
  const land = EZ.back(clamp(age / 0.34));
  const breathe = 1 + 0.012 * Math.sin(TT * 0.9 + i);
  const drop = (1 - settle) * 14 * u;
  cut(rot(rect(heroX - cardW / 2, heroY - cardH / 2 + drop, cardW, cardH, 10), heroX, heroY + drop, -0.05 - (1 - settle) * 0.03), b.card, {
    key: 'card' + i, tear: 2.2, pat: pat.stripes('rgba(255,255,255,0.16)', 9, 42, -0.3), ...lit(11),
  });
  cut(rot(rect(heroX - cardW / 2 + 16 * u, heroY - cardH / 2 + 16 * u, cardW, cardH, 10), heroX, heroY, 0.035), 'rgba(255,255,255,0.28)', { key: 'cardBack' + i, shadow: false, tear: 3, grain: 0.4, shade: false });
  // the hero performs its line: it lands on the cut with an overshoot, breathes while the caption is
  // written, shifts its weight, and on the payoff it hops once, under the chime
  const hop = isEnd ? Math.max(0, Math.sin(clamp(age / 0.55) * Math.PI)) * 0.07 : 0;
  const heroS = (0.62 + 0.38 * land) * breathe * (1 + hop);
  const hx = heroX + (1 - settle) * -10 * u + (isEnd ? 0 : 4 * u * Math.sin(TT * 0.8 + i));
  const hy = heroY + drop * 0.5 + Math.sin((TT - b.t0) * 1.15) * 7 * u;
  const hr = (isTitle ? 142 : 124) * u;
  // on the payoff the light blooms behind the hero (before it is drawn, so the shape stays crisp)
  if (isEnd) {
    const bl = ev(b.t0 + 0.02, 0.9);
    bloom(hx, hy, cardW * (0.42 + 0.4 * bl), 0.3 * (1 - bl) + 0.04);
  }
  spark(hx, hy, hr, { rays: b.rays, mood: b.mood, key: 'hero' + i, s: heroS, rot: -Math.PI / 2 + 0.1 * Math.sin(TT * 0.7 + i) });
  rim(hx, hy, hr * heroS * 0.52, 0.24 + 0.08 * Math.sin(TT * 1.3));
  // twinkles around the card
  const TW = RNG('tw', i);
  for (let k = 0; k < 5; k++) {
    const a = TW.r(0, TAU), d = TW.r(0.34, 0.6) * cardW;
    sparkle(heroX + Math.cos(a) * d, heroY + Math.sin(a) * d, (4 + 3 * (0.5 + 0.5 * Math.sin(TT * 3 + k))) * u, 'rgba(255,255,255,0.8)');
  }
  // three details of background life, arranged for the shape
  if (PORTRAIT) {
    books(LX(0.13), LY(0.94), 0.85 * u, 'bk' + i);
    plant(LX(0.87), LY(0.84), 0.95 * u, PAL.blue, 'pl' + i);
    mug(LX(0.8), LY(0.13), 0.75 * u, PAL.yellow, 'mg' + i);
  } else {
    books(LX(0.06), LY(0.9), 0.8 * u, 'bkw' + i);
    plant(LX(0.95), LY(0.78), 0.9 * u, PAL.teal, 'plw' + i);
    clock(LX(0.155), LY(0.85), 62 * u, 3 + i, 8 + i * 7, 'ck' + i);
    mug(LX(0.45), LY(0.88), 0.65 * u, PAL.pink, 'mgw' + i);
  }
  // the beat index, top-left inside the safe area (not on the title card)
  if (!isTitle) yearTag(String(i).padStart(2, '0'));
  // the script line, written on
  const capSize = (PORTRAIT ? (isTitle ? 96 : 60) : (isTitle ? 88 : 54)) * (b.capScale ?? 1);
  const maxW = PORTRAIT ? W * 0.82 : W * 0.42;
  const cap = fitCaption(b.text, capSize, maxW, PORTRAIT ? 3 : 4);
  const cx = PORTRAIT ? CX : LX(0.68);
  // anchor the strip above the phone UI; on a wide frame it sits centred on the right
  const provisional = cap.lines.length * cap.size * 1.3 + cap.size * 0.35;
  const cy = PORTRAIT ? H - SAFE.bottom - 64 - provisional / 2 : LY(0.5);
  // the strip is placed on the page too: it drops the last few pixels into place under the caption
  const box = handStrip(cap.lines, cap.size, cx, cy + (1 - settle) * 18 * u, String(i), b.t0, PAL.paper);
  // a dotted hand-drawn path from the hero down to the line, drawn on after the cut
  if (PORTRAIT) {
    const y0 = heroY + cardH / 2 + 26 * u, y1 = cy - box.h / 2 - 18 * u;
    const n = Math.max(2, Math.floor((y1 - y0) / (42 * u)));
    for (let k = 0; k < n; k++) {
      const f = (k + 1) / (n + 1), e = ev(b.t0 + 0.3 + f * 0.45, 0.18);
      if (e <= 0) continue;
      dot(heroX + Math.sin(f * 5 + i) * 16 * u, y0 + (y1 - y0) * f, 6 * u * e, 'rgba(42,29,24,0.35)');
    }
  }
  // on the payoff, a burst of paper confetti
  if (isEnd) {
    const R = RNG('confetti');
    for (let k = 0; k < 14; k++) {
      const a = R.r(0, TAU), d = R.r(0.1, 0.55) * W, t0 = b.t0 + 0.05 + k * 0.02;
      const e = ev(t0, 0.7);
      if (e <= 0) continue;
      const px = LX(0.5) + Math.cos(a) * d * e, py = LY(0.42) + Math.sin(a) * d * e + 160 * u * e * e;
      cut(rot(rect(px, py, 16 * u, 10 * u, 2), px, py, a + e), [PAL.orange, PAL.yellow, PAL.teal, PAL.pink][k % 4], { key: 'cf' + k, shadow: false, sb: 4, tear: 0.6, grain: 0.3, shade: false });
    }
  }
}
