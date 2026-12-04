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
  cut(rect(cx - w / 2, cy - h / 2, w, h, 4), fill ?? PAL.paper, { key: 'strip' + key, tear: 1.8 });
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
  // the sheet
  cut(rect(-30, -30, W + 60, H + 60, 0), b.bg, { key: 'bg' + i, shadow: false, tear: 0, shade: false, pat: PATTERN[b.pat % PATTERN.length](b.patCol) });
  // a big tilted accent card behind the hero
  const heroX = PORTRAIT ? LX(0.5) : LX(0.27);
  const heroY = PORTRAIT ? LY(isTitle ? 0.31 : 0.32) : LY(0.5);
  const cardW = (PORTRAIT ? 0.6 : 0.3) * W, cardH = cardW * 0.82;
  cut(rot(rect(heroX - cardW / 2, heroY - cardH / 2, cardW, cardH, 10), heroX, heroY, -0.05), b.card, {
    key: 'card' + i, tear: 2.2, pat: pat.stripes('rgba(255,255,255,0.16)', 9, 42, -0.3),
  });
  cut(rot(rect(heroX - cardW / 2 + 16 * u, heroY - cardH / 2 + 16 * u, cardW, cardH, 10), heroX, heroY, 0.035), 'rgba(255,255,255,0.28)', { key: 'cardBack' + i, shadow: false, tear: 3, grain: 0.4, shade: false });
  // the hero: the spark, growing a ray each beat and bobbing with the bar
  spark(heroX, heroY + Math.sin((TT - b.t0) * 1.15) * 7 * u, (isTitle ? 142 : 124) * u, {
    rays: b.rays, mood: b.mood, key: 'hero' + i, s: popS(b.t0 + 0.03) * (0.94 + 0.06 * Math.sin(TT * 1.7)),
  });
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
  const box = handStrip(cap.lines, cap.size, cx, cy, String(i), b.t0, PAL.paper);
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
  // on the payoff, a small burst of paper confetti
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
