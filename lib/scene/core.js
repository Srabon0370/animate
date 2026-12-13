// =====================================================================
//  SAR scene — core: the piece's one light, cached plates, the camera, and the caption.
//  Concatenated into the generated scenes.js after `const SAR = {...}` by lib/compose.mjs,
//  on top of kit/core.js and the cut-paper kit (cut, spark, pat, EZ, RNG, handText ...).
// =====================================================================

// ---- light: one key light for the whole piece, warm from the upper left. Every cutout's shadow
// falls down-right, every sheet reads as paper lying on a lit page. Nothing below picks its own light.
const LIGHT = { x: 0.62, y: 0.78, warm: 'rgba(255,246,214,0.18)', cool: 'rgba(46,40,92,0.16)' };
const lit = (d = 8, extra = {}) => ({ sx: LIGHT.x * d, sy: LIGHT.y * d, sb: 5 + d * 0.7, shc: 'rgba(34,22,14,0.32)', ...extra });

// the wash is one still picture: built once at 1/6 size and scaled up, so a frame pays one small
// blit instead of two full-resolution gradient fills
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
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'low';
  ctx.drawImage(lightLayer(), 0, 0, W, H); ctx.restore();
}
function rim(x, y, r, a = 0.5) {
  ctx.save(); ctx.beginPath(); ctx.arc(x, y, r * 0.95, Math.PI * 1.02, Math.PI * 1.66);
  ctx.strokeStyle = `rgba(255,248,222,${a})`; ctx.lineWidth = Math.max(2, r * 0.07); ctx.lineCap = 'round'; ctx.stroke(); ctx.restore();
}
function bloom(x, y, r, a = 0.4) {
  if (r <= 1) return;
  const g = ctx.createRadialGradient(x, y, r * 0.1, x, y, r);
  g.addColorStop(0, `rgba(255,244,206,${a})`);
  g.addColorStop(0.55, `rgba(255,236,178,${a * 0.4})`);
  g.addColorStop(1, 'rgba(255,236,178,0)');
  ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = g; ctx.fillRect(x - r, y - r, 2 * r, 2 * r); ctx.restore();
}

// ---- plates: anything that does not move inside a shot (sky, ground, tree line) is drawn once at
// half resolution and blitted, so a 40s film pays for its sets once instead of once per frame.
const PLATES = new Map();
const PLATE_MAX = 30;
function plate(key, draw, w = W, h = H, q = 2) {
  const cw = Math.max(2, Math.round(w / q)), ch = Math.max(2, Math.round(h / q));
  const k = `${key}|${cw}x${ch}`;
  const hit = PLATES.get(k);
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = cw; c.height = ch;
  const g = c.getContext('2d');
  const saved = ctx;
  ctx = g;
  g.save();
  g.setTransform(cw / w, 0, 0, ch / h, 0, 0);
  draw();
  g.restore();
  ctx = saved;
  if (PLATES.size >= PLATE_MAX) PLATES.delete(PLATES.keys().next().value);
  PLATES.set(k, c);
  return c;
}

// ---- camera: a slow move across the shot, never still (a locked frame reads as a slide)
function shotCam(d, age, dur) {
  const e = EZ.io(clamp(age / Math.max(0.05, dur)));
  const z = lerp(d.zoom[0], d.zoom[1], e);
  const fx = d.focus[0] * W, fy = d.focus[1] * H;
  return { z, fx, fy, dx: d.pan[0] * W * (e - 0.5), dy: d.pan[1] * H * (e - 0.5) };
}
function enterCam(cam) {
  ctx.save();
  ctx.translate(cam.fx + cam.dx - cam.z * cam.fx, cam.fy + cam.dy - cam.z * cam.fy);
  ctx.scale(cam.z, cam.z);
}
function exitCam() { ctx.restore(); }

// the set plate sits behind the world with less movement than the props: that is the parallax
function drawSetPlate(d, cam) {
  const q = Math.round(clamp(d.light) * 8) / 8;
  const p = plate(`set|${d.set}|${d.seed}|${q}`, () => setArt(d, q));
  const zc = 1 + (cam.z - 1) * 0.4;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.translate(W / 2 + cam.dx * 0.35, H / 2 + cam.dy * 0.35);
  ctx.scale(zc, zc);
  ctx.translate(-W / 2, -H / 2);
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(p, 0, 0, W, H);
  ctx.restore();
}

// ---- captions: fitted handwriting on a torn strip, written on from the start of its shot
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
    if (handW(last, size) >= handW(prev, size) * 0.62) break;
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
function handStrip(lines, size, cx, cy, key, t0, fill, full = false) {
  const lh = size * 1.3;
  const tw = Math.max(...lines.map((l) => handW(l, size))) + size * 1.15;
  // in portrait the strip spans the frame: it is the paper apron the puppets stand on,
  // not a floating tag under their feet
  const w = full ? W * 1.06 : tw;
  const h = lines.length * lh + size * 0.35;
  const frac = ev(t0 + 0.12, 0.55);
  cut(rect((full ? W / 2 : cx) - w / 2, cy - h / 2, w, h, 4), fill ?? PAL.paper, { key: 'strip' + key, tear: 1.8, ...lit(5) });
  if (size > 44) cut(rect(cx - 34, cy - h / 2 - 15, 68, 28, 2), 'rgba(240,230,190,0.78)', { key: 'tape' + key, shadow: false, grain: 0.3, shade: false });
  lines.forEach((l, i) => {
    const y = cy - h / 2 + size * 0.42 + (i + 0.78) * lh;
    handText(l, cx - handW(l, size) / 2, y, size, PAL.ink, { frac, key: 'cap' + key + i });
  });
  return { w, h };
}
