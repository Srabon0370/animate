// =====================================================================
//  SAR scene — props: the things that stand in a shot, drawn as torn paper cutouts.
//  Everything takes (x, y, scale) in frame coords and is animated by its transform and its
//  own motion (bob, breath, ear wiggle, wing flap), so nothing on screen is ever perfectly still.
// =====================================================================

const U = () => Math.min(W, H) / 1080;

function propStar(x, y, s, key, fill = PAL.yellow) {
  const u = U(), r = 58 * s * u, P = [];
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + i / 10 * TAU, rr = i % 2 ? r * 0.44 : r;
    P.push([x + Math.cos(a) * rr, y + Math.sin(a) * rr]);
  }
  cut(P, fill, { key, tear: 1.1, ...lit(6) });
  // a small highlight on the lit side and a soft glow, so it reads as a star and not a sticker
  bloom(x, y, r * 1.9, 0.16);
  star4(x - r * 0.34, y - r * 0.42, r * 0.5, 'rgba(255,255,255,0.55)');
}

function propTree(x, base, s, key, color = PAL.green, back = false) {
  const u = U(), h = 330 * s * u, w = 26 * s * u;
  cut(rect(x - w / 2, base - h * 0.62, w, h * 0.62, 3), PAL.woodD, { key: key + 'tr', tear: 1.2, ...lit(back ? 3 : 6) });
  // two limbs, so the silhouette is not a lollipop
  cut(capsulePts(x, base - h * 0.5, x - w * 1.5, base - h * 0.74, w * 0.55), PAL.woodD, { key: key + 'b1', shadow: false, tear: 0.9, grain: 0.5, shade: false });
  cut(capsulePts(x, base - h * 0.58, x + w * 1.4, base - h * 0.8, w * 0.45), PAL.woodD, { key: key + 'b2', shadow: false, tear: 0.9, grain: 0.5, shade: false });
  const R = RNG('tree', key);
  for (let k = 0; k < 3; k++) {
    const cy = base - h * (0.78 + k * 0.1), rx = (108 - k * 24) * s * u;
    cut(ellipsePts(x + R.n(16 * s * u), cy, rx, rx * 0.84, R.n(0.2), 22), k === 1 ? shade(color, -0.08) : color, {
      key: key + 'c' + k, tear: 1.5, ...lit(back ? 2 : 7), grain: 0.7,
    });
  }
}

function propGrass(x, y, s, key) {
  const u = U(), R = RNG('grass', key);
  for (let i = 0; i < 6; i++) {
    const lean = R.r(-0.5, 0.5), h = R.r(34, 76) * s * u, w = R.r(4, 7) * s * u;
    cut([[x + (i - 2.5) * 12 * s * u, y], [x + (i - 2.5) * 12 * s * u + lean * 10 * s * u, y - h]],
      i % 3 ? PAL.greenD : PAL.green, { key: key + i, shadow: false, tear: 0.4, grain: 0.4, shade: false, lw: w });
  }
}

function propFlower(x, y, s, key, color = PAL.pink) {
  const u = U(), R = RNG('flw', key), h = R.r(70, 120) * s * u;
  cut(capsulePts(x, y, x + R.n(8 * u), y - h, 5 * s * u), PAL.greenD, { key: key + 'st', shadow: false, tear: 0.3, grain: 0.3, shade: false });
  cut(rot(ellipsePts(x + 16 * s * u, y - h * 0.42, 22 * s * u, 9 * s * u, 0, 14), x + 16 * s * u, y - h * 0.42, -0.5), PAL.green, { key: key + 'lf', sb: 3, tear: 0.6, grain: 0.5 });
  const cy = y - h - 10 * s * u, r = 15 * s * u;
  for (let k = 0; k < 6; k++) {
    const a = k / 6 * TAU + R.n(0.1);
    cut(ellipsePts(x + Math.cos(a) * r, cy + Math.sin(a) * r * 0.9, r * 0.78, r * 0.78, 0, 12), color, { key: key + 'p' + k, sb: 3, tear: 0.5, grain: 0.5 });
  }
  cut(ellipsePts(x, cy, r * 0.5, r * 0.5, 0, 12), PAL.yellow, { key: key + 'c', shadow: false, tear: 0.4, grain: 0.4 });
}

function propRabbit(x, y, s, key) {
  const u = U(), R = RNG('rab', key);
  const sc = s * u, wig = Math.sin(TT * 2.3 + R.f() * 2) * 0.12;
  const body = 62 * sc, breath = 1 + 0.018 * Math.sin(TT * 1.7);
  // tail, body, head, ears — in that order so each cutout shadows the one behind it
  cut(ellipsePts(x - body * 0.92, y - body * 0.18, body * 0.3, body * 0.3, 0, 14), '#fffaf0', { key: key + 'tl', sb: 5, tear: 1.2, grain: 0.6 });
  cut(ellipsePts(x, y - body * 0.55, body * 0.92, body * 0.72 * breath, 0, 24), '#f7efe0', { key: key + 'bd', tear: 1.4, grain: 0.7, ...lit(7) });
  const hx = x + body * 0.22, hy = y - body * 1.22;
  cut(ellipsePts(hx, hy, body * 0.58, body * 0.52, 0, 22), '#fbf5e8', { key: key + 'hd', tear: 1.3, grain: 0.7, ...lit(6) });
  for (const [k, a0, len] of [[0, -0.34, 1.05], [1, 0.16, 0.95]]) {
    const a = a0 + wig * (k ? 1.3 : 0.8), L = body * len;
    const ex = hx + Math.sin(a) * L * 0.5, ey = hy - Math.cos(a) * L * 0.5;
    cut(rot(ellipsePts(ex, ey, body * 0.19, L * 0.5 + body * 0.12, 0, 16), ex, ey, a), '#f7efe0', { key: key + 'e' + k, tear: 1.1, grain: 0.6, ...lit(5) });
    cut(rot(ellipsePts(ex + Math.sin(a) * body * 0.06, ey, body * 0.09, L * 0.34, 0, 12), ex, ey, a), '#f3b7b0', { key: key + 'ei' + k, shadow: false, tear: 0.6, grain: 0.4, shade: false });
  }
  dot(hx + body * 0.19, hy - body * 0.06, 4.2 * sc, PAL.ink);
  dot(hx + body * 0.2, hy - body * 0.09, 1.5 * sc, '#fff');
  dot(hx + body * 0.42, hy + body * 0.13, 5 * sc, PAL.pink);
  // whiskers
  ctx.strokeStyle = 'rgba(42,29,24,0.5)'; ctx.lineWidth = 1.6 * sc; ctx.lineCap = 'round';
  for (let i = 0; i < 3; i++) {
    ctx.beginPath(); ctx.moveTo(hx + body * 0.38, hy + body * 0.2 + i * 4 * sc);
    ctx.lineTo(hx + body * 0.82, hy + body * 0.12 + i * 7 * sc); ctx.stroke();
  }
  return { hx, hy };
}

function propCloud(x, y, s, key) {
  const u = U();
  cut([[x - 92 * s * u, y + 16 * s * u], [x - 74 * s * u, y - 14 * s * u], [x - 30 * s * u, y - 30 * s * u], [x + 6 * s * u, y - 40 * s * u], [x + 44 * s * u, y - 24 * s * u], [x + 78 * s * u, y - 6 * s * u], [x + 96 * s * u, y + 16 * s * u]], 'rgba(252,249,240,0.94)', { key, tear: 1.8, ...lit(4), grain: 0.6 });
}

// a paper kite: diamond sail on two spars, with a bow tail that swings behind it
function propKite(x, y, s, key, color = PAL.yellow) {
  const u = U(), r = 46 * s * u, R = RNG('kite', key);
  const rock = Math.sin(TT * 1.7 + R.f() * 6) * 0.10;
  const cx = x, cy = y + Math.sin(TT * 1.25 + R.f() * 3) * 5 * u;
  // tail first (behind the sail), three little paper bows on a slack line
  ctx.strokeStyle = 'rgba(42,29,24,0.55)'; ctx.lineWidth = 1.6 * u; ctx.beginPath();
  ctx.moveTo(cx, cy + r * 1.0);
  ctx.quadraticCurveTo(cx + r * 0.55 + rock * r, cy + r * 1.9, cx + r * 0.18, cy + r * 2.8);
  ctx.stroke();
  for (let k = 0; k < 3; k++) {
    const t = 0.34 + k * 0.24, bx = cx + r * (0.42 * Math.sin(t * 3.1) + rock), by = cy + r * (1.1 + t * 1.7);
    cut(ellipsePts(bx, by, r * 0.13, r * 0.09, rock * 2 + k, 10), k % 2 ? PAL.pink : color, { key: key + 'bw' + k, tear: 0.6, grain: 0.4, sb: 2 });
  }
  // spars behind the sail, so the paper looks laid over them
  cut(capsulePts(cx, cy - r * 1.12, cx, cy + r * 1.02, 2.2 * u), PAL.woodD, { key: key + 'sp', shadow: false, tear: 0.3, grain: 0.3, shade: false });
  cut(rot(rect(cx - r * 0.82, cy - r * 0.07, r * 1.64, r * 0.055, 2), cx, cy, rock * 0.4), PAL.woodD, { key: key + 'sp2', shadow: false, tear: 0.3, grain: 0.3, shade: false });
  // the sail: a diamond with a torn edge and a lit top-left face
  const P = rot([[cx, cy - r * 1.16], [cx + r * 0.84, cy], [cx, cy + r * 1.06], [cx - r * 0.84, cy]], cx, cy, rock);
  cut(P, color, { key: key + 'sail', tear: 1.5, ...lit(8), pat: pat.stripes('rgba(255,255,255,0.20)', 7, 34, -0.6) });
  cut(rot([[cx, cy - r * 1.12], [cx + r * 0.1, cy], [cx, cy + r * 1.0], [cx - r * 0.1, cy]], cx, cy, rock), 'rgba(255,255,255,0.30)', { key: key + 'fold', shadow: false, tear: 1.2, grain: 0.3, shade: false });
}

function propBird(x, y, s, key) {
  const u = U(), f = Math.sin(TT * 7 + RNG('b', key).f() * 6) * 0.5 + 0.5;
  ctx.strokeStyle = PAL.ink; ctx.lineWidth = 3 * s * u; ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x - 18 * s * u, y + (1 - f) * 10 * s * u);
  ctx.quadraticCurveTo(x - 8 * s * u, y - 8 * s * u, x, y);
  ctx.quadraticCurveTo(x + 8 * s * u, y - 8 * s * u, x + 18 * s * u, y + (1 - f) * 10 * s * u);
  ctx.stroke();
}

// a paper lantern: a warm amber box with dark rims, a wire handle, and a light that breathes
// a saguaro-like cactus: a fat ribbed trunk, two arms that turn up, and a crown of small spines
function propCactus(x, y, s, key, color = '#6f8a4a', bloom = PAL.pink) {
  const u = U(), h = 168 * s * u, w = 26 * s * u;
  const col = color, dark = shade(col, -0.22), light = shade(col, 0.14);
  cut(capsulePts(x, y, x, y - h * 0.62, w * 0.52), col, { key: key + 't', tear: 0.9, grain: 0.5 });
  cut(ellipsePts(x, y - h * 0.62, w * 0.52, w * 0.6, 0, 18), col, { key: key + 'top', tear: 1, grain: 0.5 });
  for (const [sx, up] of [[-1, 0.46], [1, 0.34]]) {
    cut(capsulePts(x + sx * w * 0.1, y - h * up, x + sx * w * 0.95, y - h * (up + 0.06), w * 0.26), col, { key: key + 'a' + sx, tear: 0.6, grain: 0.4 });
    cut(capsulePts(x + sx * w * 0.95, y - h * (up + 0.06), x + sx * w * 0.98, y - h * (up + 0.34), w * 0.26), col, { key: key + 'b' + sx, tear: 0.5, grain: 0.4 });
    cut(ellipsePts(x + sx * w * 0.98, y - h * (up + 0.34), w * 0.26, w * 0.3, 0, 14), light, { key: key + 'c' + sx, tear: 0.6, grain: 0.4 });
  }
  ctx.strokeStyle = `rgba(48,64,30,0.35)`; ctx.lineWidth = Math.max(1, 1.8 * u * s);
  for (let i = -1; i <= 1; i++) {
    ctx.beginPath(); ctx.moveTo(x + i * w * 0.26, y - h * 0.1); ctx.lineTo(x + i * w * 0.26, y - h * 0.56); ctx.stroke();
  }
  for (let i = 0; i < 9; i++) {
    const a = i * 2.1, yy = y - h * (0.18 + (i % 5) * 0.12), xx = x + Math.cos(a) * w * 0.55;
    dot(xx, yy, 1.5 * u * s, dark);
  }
  cut(ellipsePts(x, y - h * 0.86, w * 0.3, w * 0.2, 0, 10), bloom, { key: key + 'fl', tear: 0.4, grain: 0.3, shade: false });
}

function propLantern(x, y, s, key) {
  const u = U(), R = RNG('lantern', key);
  const h = 92 * s * u, w = 54 * s * u;
  const fl = 0.86 + 0.14 * Math.sin(TT * 6.2 + R.f() * 5) + 0.04 * Math.sin(TT * 13.7);
  const cy = y - h * 0.62;
  bloom(x, cy, h * 3.0, 0.32 * fl);
  // handle behind the body
  ctx.strokeStyle = '#4a3b30'; ctx.lineWidth = 3 * s * u; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.arc(x, y - h * 1.06, w * 0.34, Math.PI * 1.06, Math.PI * 1.94); ctx.stroke();
  cut(rect(x - w * 0.34, y - h * 1.2, w * 0.68, h * 0.1, 4), '#6b4a36', { key: key + 'cap', tear: 0.5, grain: 0.4 });
  cut([[x - w * 0.5, cy - h * 0.34], [x + w * 0.5, cy - h * 0.34], [x + w * 0.42, cy + h * 0.34], [x - w * 0.42, cy + h * 0.34]], '#ffd98f', { key: key + 'body', tear: 0.9, ...lit(7), grain: 0.5 });
  cut(rect(x - w * 0.2, cy - h * 0.22, w * 0.4, h * 0.44, 8), `rgba(255,252,236,${0.6 + 0.3 * fl})`, { key: key + 'core', shadow: false, tear: 0.6, grain: 0.3, shade: false });
  cut(rect(x - w * 0.42, y - h * 0.4, w * 0.84, h * 0.1, 3), '#6b4a36', { key: key + 'rim', tear: 0.5, grain: 0.4 });
  // two vertical ribs and a little snow on the cap: the paper object has a made side
  for (const sx of [-1, 0, 1]) cut(capsulePts(x + sx * w * 0.24, cy - h * 0.3, x + sx * w * 0.22, cy + h * 0.3, 1.6 * u), 'rgba(120,78,48,0.45)', { key: key + 'rib' + sx, shadow: false, tear: 0.3, grain: 0.3, shade: false });
  cut(ellipsePts(x, y - h * 1.22, w * 0.3, h * 0.05, 0, 12), '#fbfdff', { key: key + 'snowcap', shadow: false, tear: 0.6, shade: false, grain: 0.3 });
}

// a leafed shrub: overlapping paper crowns, a cool underside and a few bright berries
function propBush(x, y, s, key, color = PAL.greenD) {
  const u = U(), R = RNG('bush', key), w = 76 * s * u, h = 54 * s * u;
  const lobes = [[-1, -0.1, 0.78], [-0.35, -0.5, 0.9], [0.38, -0.42, 0.82], [1, -0.02, 0.7], [0, -0.1, 1.0]];
  for (let i = 0; i < lobes.length; i++) {
    const [dx, dy, sz] = lobes[i];
    cut(ellipsePts(x + dx * w * 0.62, y + dy * h, w * 0.52 * sz, h * 0.66 * sz, R.n(0.25), 18), i % 2 ? color : shade(color, 0.08), { key: key + 'l' + i, tear: 1.2, grain: 0.6, ...lit(6) });
  }
  for (let i = 0; i < 7; i++) {
    const bx = x + R.r(-0.7, 0.7) * w, by = y - R.r(0.15, 0.68) * h;
    dot(bx, by, 2.6 * s * u, i % 2 ? PAL.pink : PAL.yellow);
  }
}

// a paper boulder: an angular torn shape with a light upper facet and moss at the foot
function propRock(x, y, s, key, color = '#8a7a68') {
  const u = U(), R = RNG('rock', key), w = 62 * s * u, h = 38 * s * u;
  const P = [[-w, 0], [-w * 0.76, -h * 0.62], [-w * 0.38, -h * 1.12], [-w * 0.04, -h * 0.94], [w * 0.36, -h * 1.18], [w * 0.76, -h * 0.66], [w, 0]];
  const moved = P.map(([px, py]) => [x + px, y + py + R.n(2 * u)]);
  cut(moved, color, { key: key + 'r', tear: 1.1, grain: 0.7, ...lit(7) });
  cut([[x - w * 0.76, y - h * 0.62], [x - w * 0.38, y - h * 1.12], [x - w * 0.04, y - h * 0.94], [x - w * 0.16, y - h * 0.46]], 'rgba(255,248,225,0.26)', { key: key + 'f', shadow: false, tear: 0.8, grain: 0.3, shade: false });
  cut(ellipsePts(x - w * 0.42, y - 2 * u, w * 0.3, h * 0.13, -0.1, 12), 'rgba(76,110,62,0.55)', { key: key + 'm', shadow: false, tear: 0.6, grain: 0.4, shade: false });
}

// a spotted paper mushroom: curved stem, wide cap, a ring of cream spots
function propMushroom(x, y, s, key, color = PAL.pink) {
  const u = U(), w = 28 * s * u, h = 42 * s * u;
  cut(capsulePts(x, y, x, y - h * 0.72, w * 0.32), '#f4ead6', { key: key + 'st', tear: 0.6, grain: 0.5, ...lit(5) });
  cut([[x - w, y - h * 0.62], [x - w * 0.74, y - h * 1.02], [x - w * 0.26, y - h * 1.22], [x + w * 0.28, y - h * 1.2], [x + w * 0.78, y - h * 0.96], [x + w, y - h * 0.62]], color, { key: key + 'cap', tear: 1.1, grain: 0.6, ...lit(6) });
  cut(ellipsePts(x, y - h * 0.64, w * 0.72, h * 0.12, 0, 14), shade(color, -0.16), { key: key + 'brim', tear: 0.6, grain: 0.4, shadow: false });
  for (const [dx, dy, r] of [[-0.44, -0.94, 0.13], [0.08, -1.06, 0.16], [0.48, -0.84, 0.12]]) {
    dot(x + dx * w, y + dy * h * 0.82, r * w, '#fff4dd');
  }
}

// tall reeds with cattail heads and a few bent leaves; they sway very slightly in the shot
function propReeds(x, y, s, key) {
  const u = U(), R = RNG('reeds', key), sway = Math.sin(TT * 1.1 + R.f() * 5) * 5 * u;
  for (let i = 0; i < 5; i++) {
    const bx = x + (i - 2) * 14 * s * u, h = R.r(104, 168) * s * u, lean = (i - 2) * 7 * u + sway;
    cut(capsulePts(bx, y, bx + lean, y - h, 2.8 * s * u), '#4a6b45', { key: key + 'st' + i, tear: 0.4, grain: 0.3, shade: false });
    cut(ellipsePts(bx + lean, y - h - 12 * s * u, 6 * s * u, 20 * s * u, lean * 0.006, 12), '#6b4a36', { key: key + 'hd' + i, tear: 0.5, grain: 0.5, ...lit(4) });
    if (i % 2 === 0) cut(capsulePts(bx + 2 * u, y - h * 0.36, bx + 36 * s * u, y - h * 0.7, 3 * s * u), '#5d7d4d', { key: key + 'lf' + i, tear: 0.4, grain: 0.3, shadow: false });
  }
}

// a paper lighthouse on its rock: tapered cream tower with red bands, a gallery and a lantern room.
// `on` lights the lamp and sweeps two warm beams across the sea; off, the glass is cold and dark.
function propLighthouse(x, y, s, key, on = false, color = '#e9e2d2') {
  const u = U(), h = 300 * s * u, w = 66 * s * u, dark = '#26314a';
  if (on) {
    const cy = y - h * 0.86, fl = 0.86 + 0.14 * Math.sin(TT * 1.8);
    const reach = Math.max(W, H) * 0.85;
    for (const dir of [-1, 1]) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      const g = ctx.createLinearGradient(x, cy, x + dir * reach, cy - reach * 0.12);
      g.addColorStop(0, `rgba(255,230,160,${0.4 * fl})`); g.addColorStop(1, 'rgba(255,230,160,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(x, cy - 5 * u); ctx.lineTo(x + dir * reach, cy - reach * 0.2); ctx.lineTo(x + dir * reach, cy + reach * 0.07); ctx.closePath(); ctx.fill(); ctx.restore();
    }
    bloom(x, cy, h * 0.9, 0.35 * fl);
  }
  cut(ellipsePts(x, y + 4 * u, w * 1.5, 20 * u, 0, 18), '#0a0f1b', { key: key + 'base', tear: 1.2, grain: 0.6, shadow: false, shade: false });
  cut([[x - w * 0.78, y + 2 * u], [x - w * 0.5, y - h * 0.64], [x + w * 0.5, y - h * 0.64], [x + w * 0.78, y + 2 * u]], on ? color : '#b9b3a6', { key: key + 'tw', tear: 1.2, grain: 0.7, ...lit(8) });
  for (const f of [0.2, 0.46]) cut(rect(x - lerp(w * 0.78, w * 0.5, f), y - h * 0.64 * f - 10 * u, lerp(w * 1.56, w * 1.0, f), 14 * u, 2), '#7e3b38', { key: key + 'band' + f, tear: 0.8, grain: 0.5, ...lit(5) });
  cut(rect(x - w * 0.12, y - h * 0.14, w * 0.24, h * 0.14, 4), '#2a2230', { key: key + 'door', tear: 0.6, grain: 0.5 });
  cut(rect(x - w * 0.66, y - h * 0.68, w * 1.32, h * 0.045, 2), dark, { key: key + 'gal', tear: 0.7, grain: 0.5, ...lit(6) });
  for (let i = -2; i <= 2; i++) cut(rect(x + i * w * 0.24 - 1.4 * u, y - h * 0.735, 2.8 * u, h * 0.055, 1), dark, { key: key + 'rail' + i, shadow: false, tear: 0.3, grain: 0.3, shade: false });
  cut(rect(x - w * 0.62, y - h * 0.74, w * 1.24, 4 * u, 2), dark, { key: key + 'railx', shadow: false, tear: 0.3, grain: 0.3, shade: false });
  cut(rect(x - w * 0.34, y - h * 0.86, w * 0.68, h * 0.13, 3), on ? '#ffe2a0' : '#1b2740', { key: key + 'lamp', tear: 0.7, grain: 0.4, ...(on ? lit(6) : { shadow: false, shade: false }) });
  if (on) {
    bloom(x, y - h * 0.795, h * 0.5, 0.42);
    cut(ellipsePts(x, y - h * 0.795, w * 0.2, h * 0.05, 0, 14), 'rgba(255,250,226,0.95)', { key: key + 'core', shadow: false, tear: 0.5, grain: 0.2, shade: false });
  }
  for (let i = -1; i <= 1; i++) cut(rect(x + i * w * 0.22 - 1.4 * u, y - h * 0.86, 2.8 * u, h * 0.13, 1), dark, { key: key + 'mull' + i, shadow: false, tear: 0.3, grain: 0.3, shade: false });
  cut([[x - w * 0.48, y - h * 0.86], [x, y - h * 1.0], [x + w * 0.48, y - h * 0.86]], '#8a3a36', { key: key + 'roof', tear: 0.9, grain: 0.6, ...lit(7) });
  cut(capsulePts(x, y - h * 0.99, x, y - h * 1.06, 2.4 * u), dark, { key: key + 'fin', shadow: false, tear: 0.3, grain: 0.3, shade: false });
}

// a small paper fishing boat that rides the swell: brown hull, cream sail, a lantern at the bow
function propBoat(x, y, s, key, color = '#7a4a36') {
  const u = U(), w = 78 * s * u, h = 26 * s * u, R = RNG('boat', key);
  const rock = Math.sin(TT * 1.4 + R.f() * 5) * 0.08, bob = Math.sin(TT * 1.1 + R.f() * 2) * 5 * u * s;
  const cx = x, cy = y + bob, mh = h * 3.4;
  cut(rot([[cx - w, cy - h * 0.2], [cx + w, cy - h * 0.2], [cx + w * 0.72, cy + h], [cx - w * 0.72, cy + h]], cx, cy, rock), color, { key: key + 'hull', tear: 1.2, grain: 0.6, ...lit(7) });
  cut(rot(rect(cx - w * 0.86, cy - h * 0.2, w * 1.72, h * 0.22, 2), cx, cy, rock), '#3a2a24', { key: key + 'rim', tear: 0.6, grain: 0.4, shadow: false });
  cut(rot(capsulePts(cx, cy - h * 0.2, cx, cy - h * 0.2 - mh, 2.6 * u), cx, cy, rock), '#3a2a24', { key: key + 'mast', tear: 0.4, grain: 0.3, shadow: false, shade: false });
  cut(rot([[cx + 3 * u, cy - h * 0.35], [cx + w * 0.95, cy - h * 0.6], [cx + 3 * u, cy - h * 0.2 - mh * 0.9]], cx, cy, rock), '#e6dcc6', { key: key + 'sail', tear: 1.3, grain: 0.6, ...lit(6) });
  bloom(cx - w * 0.72, cy - h * 0.05, 44 * u * s, 0.28);
  cut(ellipsePts(cx - w * 0.72, cy - h * 0.05, 4.5 * u * s, 6 * u * s, 0, 10), '#ffd98f', { key: key + 'lamp', shadow: false, tear: 0.4, grain: 0.3, shade: false });
  for (let i = 0; i < 3; i++) cut(ellipsePts(cx - w * (0.86 + i * 0.16), cy + h * (0.5 + i * 0.08), w * 0.3, 5 * u, 0, 12), `rgba(223,233,242,${0.5 - i * 0.12})`, { key: key + 'foam' + i, shadow: false, tear: 1, grain: 0.2, shade: false });
}

function propCards(x, y, w, h, rot, color, key) {
  cut(rot(rect(x - w / 2, y - h / 2, w, h, 10), x, y, rot), color, { key, tear: 2.2, pat: pat.stripes('rgba(255,255,255,0.16)', 9, 42, -0.3), ...lit(11) });
  cut(rot(rect(x - w / 2 + 16 * U(), y - h / 2 + 16 * U(), w, h, 10), x, y, rot + 0.035), 'rgba(255,255,255,0.28)', { key: key + 'b', shadow: false, tear: 3, grain: 0.4, shade: false });
}

// a low, seeded haze of paper dust that keeps a held shot alive without pulling focus
function dust(d, age) {
  const R = RNG('dust', d.seed), u = U();
  for (let k = 0; k < 9; k++) {
    const x0 = R.r(0, 1), y0 = R.r(0, 1), sp = R.r(0.4, 1.1), ph = R.r(0, TAU);
    const x = ((x0 + 0.02 * age * sp) % 1) * W + Math.sin(TT * 0.7 + ph) * 12 * u;
    const y = ((y0 + 0.012 * age * sp) % 1) * H;
    const s = R.r(3, 7) * u;
    ctx.fillStyle = `rgba(255,252,240,${R.r(0.18, 0.45)})`;
    ctx.beginPath(); ctx.arc(x, y, s, 0, TAU); ctx.fill();
  }
}

// the night sky's twinkle, drawn over the plate so the stars move without redrawing the world
function twinkles(d) {
  const R = RNG('tw', d.seed);
  for (let k = 0; k < 12; k++) {
    const x = R.r(0.04, 0.96) * W, y = R.r(0.03, 0.55) * H;
    const a = 0.25 + 0.75 * (0.5 + 0.5 * Math.sin(TT * R.r(1.2, 3.4) + k));
    star4(x, y, (4 + 3 * a) * U(), `rgba(255,248,225,${0.35 + a * 0.55})`);
  }
}
