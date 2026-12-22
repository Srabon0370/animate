// =====================================================================
//  SAR scene — sets: the world a shot stands in, built as six paper layers.
//    sky      gradient and house backdrop               (parallax 0.12–0.16)
//    far      sun/moon, stars, clouds, birds, mesas      (parallax 0.25–0.34)
//    distant  far ridges, mist, tiny tree lines          (parallax 0.40–0.54)
//    mid      main hills, tree lines, trunks, dunes      (parallax 0.62–0.74)
//    ground   ground band, grass, flowers, drifts        (parallax 0.86–0.94)
//    near     torn silhouettes at the frame edge         (parallax 1.40–1.60, in front of the cast)
//  Each layer is drawn once per (set, seed, light) into a plate, then blitted with its own
//  parallax factor. The environment asset supplies the palette and can override any depth.
// =====================================================================

// accepts #rrggbb and the rgb(...) strings mixC itself returns, so colours can be mixed twice
// an environment asset supplies the palette; the literals here are the studio's fallback
const ENVOBJ = (set) => ((SAR.assets && SAR.assets.envs && SAR.assets.envs[set]) || {});
const ENVP = (set) => (ENVOBJ(set).palette || {});

const hexOf = (h) => {
  const s = String(h).trim();
  if (s[0] === '#') return [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16));
  const m = /rgba?\(([^)]+)\)/.exec(s);
  return m ? m[1].split(',').slice(0, 3).map(Number) : [0, 0, 0];
};
const rgbOf = (a) => `rgb(${a.map((v) => Math.round(clamp(v, 0, 255))).join(',')})`;
function mixC(a, b, t) {
  const A = hexOf(a), B = hexOf(b);
  return rgbOf(A.map((v, i) => v + (B[i] - v) * clamp(t)));
}
// amt > 0 lightens toward white, < 0 darkens
function shade(c, amt) {
  const A = hexOf(c);
  return rgbOf(A.map((v) => (amt >= 0 ? v + (255 - v) * amt : v * (1 + amt))));
}
// a torn horizontal band: a wide lens shape with a seeded wobble along its top edge
function band(y, amp, color, key, opt = {}) {
  const R = RNG('band', key), P = [], N = 26;
  for (let i = 0; i <= N; i++) {
    const x = -W * 0.1 + (W * 1.2) * i / N;
    P.push([x, y + Math.sin(i * 1.7 + R.f() * 2) * amp + R.n(amp * 0.5)]);
  }
  P.push([W * 1.1, H * 1.2], [-W * 0.1, H * 1.2]);
  cut(P, color, { key, tear: 2.4, shadow: false, shade: false, grain: opt.grain ?? 0.8, pat: opt.pat });
}
function hill(y, amp, color, key, phase = 0) {
  const u = Math.min(W, H) / 1080, P = [], N = 22;
  for (let i = 0; i <= N; i++) {
    const x = -W * 0.15 + (W * 1.3) * i / N, t = i / N;
    P.push([x, y - Math.sin(t * Math.PI * 1.6 + phase) * amp]);
  }
  P.push([W * 1.15, H * 1.2], [-W * 0.15, H * 1.2]);
  // a lighter paper rim along the crest: the edge a cut layer catches the light on
  cut(P.map(([x, yy]) => [x, yy - 7 * u]), shade(color, 0.16), { key: key + 'rim', tear: 2.2, shadow: false, shade: false, grain: 0.5 });
  cut(P, color, { key, tear: 2.2, shadow: false, shade: false, grain: 0.7 });
}
function treeSil(x, base, s, color, key) {
  const R = RNG('tre', key), u = Math.min(W, H) / 1080;
  const trunk = 16 * s * u;
  cut(rect(x - trunk / 2, base - 210 * s * u, trunk, 210 * s * u, 3), shade(color, -0.25), { key: key + 't', tear: 1, shadow: false, shade: false, grain: 0.4 });
  for (let k = 0; k < 3; k++) {
    const cy = base - (155 + k * 62) * s * u, rx = (135 - k * 30) * s * u * R.r(0.95, 1.15);
    cut(ellipsePts(x + R.n(12 * s * u), cy, rx, rx * 0.8, 0, 20), color, { key: key + 'c' + k, tear: 1.3, shadow: false, shade: false, grain: 0.5 });
  }
}
// a winter tree: a bare trunk with forked limbs and a snow drift at the foot, no canopy
function bareTree(x, base, s, color, key) {
  const u = Math.min(W, H) / 1080, h = 220 * s * u, w = 11 * s * u;
  cut(rect(x - w / 2, base - h, w, h, 3), color, { key: key + 'tr', tear: 0.9, shadow: false, shade: false, grain: 0.4 });
  for (let k = 0; k < 4; k++) {
    const y = base - h * (0.42 + k * 0.16), dir = k % 2 ? 1 : -1, len = (36 - k * 5) * s * u;
    cut(capsulePts(x, y, x + dir * len, y - len * 0.72, 3.4 * s * u), color, { key: key + 'br' + k, shadow: false, tear: 0.4, grain: 0.3, shade: false });
  }
  cut(ellipsePts(x, base + 4 * u, 34 * s * u, 9 * s * u, 0, 14), '#fbfdff', { key: key + 'snow', shadow: false, tear: 1.1, shade: false, grain: 0.4 });
}
function cloudBlob(x, y, s, color, key) {
  cut([[x - 150 * s, y + 26 * s], [x - 120 * s, y - 20 * s], [x - 52 * s, y - 44 * s], [x, y - 62 * s], [x + 58 * s, y - 40 * s], [x + 120 * s, y - 16 * s], [x + 154 * s, y + 26 * s]], color, { key, tear: 2, shadow: false, shade: false, grain: 0.6 });
}
// a low torn ridge line for far hills and paper scraps
function ridge(y, amp, color, key, phase = 0) {
  const u = Math.min(W, H) / 1080, P = [], N = 18, R = RNG('ridge', key);
  for (let i = 0; i <= N; i++) {
    const x = -W * 0.12 + W * 1.24 * i / N, t = i / N;
    P.push([x, y - Math.abs(Math.sin(t * Math.PI * 2.2 + phase)) * amp - R.n(amp * 0.12)]);
  }
  P.push([W * 1.14, H * 1.2], [-W * 0.14, H * 1.2]);
  cut(P, color, { key, tear: 1.8, shadow: false, shade: false, grain: 0.45 });
}
function stone(x, y, r, color, key) {
  const R = RNG('stone', key), P = [];
  for (let i = 0; i < 9; i++) {
    const a = i / 9 * TAU, rr = r * R.r(0.72, 1.08);
    P.push([x + Math.cos(a) * rr, y + Math.sin(a) * rr * 0.58]);
  }
  cut(P, color, { key, tear: 0.7, shadow: false, shade: false, grain: 0.5 });
}
function paperScrap(x, y, w, h, angle, color, key) {
  cut(rot(rect(x, y, w, h, 2), x, y, angle), color, { key, tear: 0.9, shadow: false, shade: false, grain: 0.4 });
}

// ------------------------------- sky -------------------------------
function skyArt(d, q) {
  const Wd = W, Hd = H, u = Math.min(Wd, Hd) / 1080, set = d.set, E = ENVP(set);
  if (set === 'coast') {
    const sky = ctx.createLinearGradient(0, 0, 0, Hd * 0.92);
    sky.addColorStop(0, E.skyTop || '#050a17');
    sky.addColorStop(0.56, mixC(E.skyMid || '#12234a', '#1c3058', q * 0.4));
    sky.addColorStop(1, mixC(E.skyLow || '#2e3a63', '#3d4a78', q * 0.5));
    ctx.fillStyle = sky; ctx.fillRect(0, 0, Wd, Hd);
    return;
  }
  if (set === 'night') {
    const top = mixC(E.skyTop || '#060a1c', '#231a40', q * 0.5);
    const low = mixC(E.skyMid || '#1a2550', '#6a4560', q);
    const sky = ctx.createLinearGradient(0, 0, 0, Hd * 0.85);
    sky.addColorStop(0, top); sky.addColorStop(0.62, low); sky.addColorStop(1, mixC(low, E.skyLow || '#d08a5e', q * 0.45));
    ctx.fillStyle = sky; ctx.fillRect(0, 0, Wd, Hd);
    return;
  }
  if (set === 'snow') {
    const sky = ctx.createLinearGradient(0, 0, 0, Hd * 0.86);
    sky.addColorStop(0, mixC(E.skyTop || '#7f94b8', '#e7c7b2', q * 0.55));
    sky.addColorStop(0.5, mixC(E.skyMid || '#c7d5e6', '#f7ddc4', q * 0.7));
    sky.addColorStop(1, mixC(E.skyLow || '#f1e7d9', '#ffd6ad', q * 0.9));
    ctx.fillStyle = sky; ctx.fillRect(0, 0, Wd, Hd);
    return;
  }
  if (set === 'meadow') {
    const sky = ctx.createLinearGradient(0, 0, 0, Hd * 0.8);
    sky.addColorStop(0, mixC(E.skyTop || '#4e7ea8', '#e8a86e', q * 0.6));
    sky.addColorStop(0.45, mixC(E.skyMid || '#9cc2d2', '#ffcf96', q * 0.75));
    sky.addColorStop(0.78, mixC(E.skyLow || '#f0dcc0', '#ffbe80', q * 0.95));
    sky.addColorStop(1, mixC(E.skyLow || '#ffe6c8', '#ffb070', q));
    ctx.fillStyle = sky; ctx.fillRect(0, 0, Wd, Hd);
    return;
  }
  if (set === 'forest') {
    ctx.fillStyle = mixC(E.skyTop || '#7fa39b', E.skyMid || '#f2cf9a', q * 0.85); ctx.fillRect(0, 0, Wd, Hd);
    const glow = ctx.createLinearGradient(0, 0, 0, Hd * 0.6);
    glow.addColorStop(0, mixC('#cfe2dd', '#ffe2b0', q));
    glow.addColorStop(1, 'rgba(200,220,210,0)');
    ctx.fillStyle = glow; ctx.fillRect(0, 0, Wd, Hd * 0.6);
    return;
  }
  if (set === 'sky') {
    const sky = ctx.createLinearGradient(0, 0, 0, Hd);
    sky.addColorStop(0, mixC(E.skyTop || '#6f9cc0', '#ffd39a', q * 0.7));
    sky.addColorStop(0.55, mixC(E.skyMid || '#c2dde7', '#ffe2ae', q * 0.8));
    sky.addColorStop(1, mixC(E.skyLow || '#f4e3c8', '#ffc482', q));
    ctx.fillStyle = sky; ctx.fillRect(0, 0, Wd, Hd);
    return;
  }
  if (set === 'desert') {
    const sky = ctx.createLinearGradient(0, 0, 0, Hd * 0.9);
    sky.addColorStop(0, mixC(E.skyTop || '#8fb0c8', '#ffe0b0', q * 0.35));
    sky.addColorStop(0.52, mixC(E.skyMid || '#f2c48e', '#fff0cf', q * 0.5));
    sky.addColorStop(1, mixC(E.skyLow || '#ffe0b0', '#ffd39a', q * 0.7));
    ctx.fillStyle = sky; ctx.fillRect(0, 0, Wd, Hd);
    return;
  }
  // paper: the house stage — cream, big accent discs
  const bg = ctx.createLinearGradient(0, 0, Wd, Hd);
  bg.addColorStop(0, mixC(E.bg || '#fbf6ea', '#fff3dc', q * 0.5));
  bg.addColorStop(0.55, mixC(E.bgMid || '#f4ecd9', '#ffedda', q * 0.6));
  bg.addColorStop(1, mixC(E.ground || '#efe5cf', '#f6dfc6', q * 0.7));
  ctx.fillStyle = bg; ctx.fillRect(0, 0, Wd, Hd);
  const disc = (x, y, r, c, key) => cut(ellipsePts(x, y, r, r * 0.94, 0, 26), c, { key, tear: 2.2, shadow: false, shade: false, grain: 0.9 });
  disc(Wd * 0.9, Hd * 0.08, Wd * 0.3, mixC(PAL.mint, E.accent || '#ffe1a8', q * 0.6), 'pd1');
  disc(Wd * 0.06, Hd * 0.92, Wd * 0.26, mixC(PAL.pinkL, '#ffd7a8', q * 0.5), 'pd2');
}

// ------------------------------- far -------------------------------
function farArt(d, q) {
  const Wd = W, Hd = H, u = Math.min(Wd, Hd) / 1080, R = RNG('far', d.seed), set = d.set, E = ENVP(set);

  if (set === 'coast') {
    const n = Math.round(80 - 45 * q);
    for (let i = 0; i < n; i++) {
      const x = R.r(0, Wd), y = R.r(0, Hd * 0.62), r = R.r(1.0, 2.8) * u;
      ctx.fillStyle = `rgba(228,236,255,${R.r(0.25, 0.85) * (1 - q * 0.4)})`;
      ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
    }
    // the moon, half hidden behind heavy paper clouds
    const mx = Wd * (PORTRAIT ? 0.72 : 0.76), my = Hd * 0.15, mr = 86 * u;
    const halo = ctx.createRadialGradient(mx, my, mr * 0.5, mx, my, mr * 3.4);
    halo.addColorStop(0, 'rgba(225,232,255,0.22)'); halo.addColorStop(1, 'rgba(225,232,255,0)');
    ctx.fillStyle = halo; ctx.fillRect(mx - mr * 3.4, my - mr * 3.4, mr * 6.8, mr * 6.8);
    cut(ellipsePts(mx, my, mr, mr * 0.96, 0, 28), E.moon || '#f6e8bf', { key: 'cmoon', tear: 1.2, shadow: false, shade: false, grain: 0.4 });
    for (let i = 0; i < 5; i++) {
      const x = R.r(0.02, 0.98) * Wd, y = Hd * R.r(0.06, 0.3), s2 = R.r(1.0, 1.8) * u;
      cloudBlob(x, y, s2, i % 2 ? 'rgba(20,32,60,0.92)' : 'rgba(30,45,78,0.86)', 'cc' + i);
    }
    cloudBlob(mx - 24 * u, my + 20 * u, 1.15 * u, 'rgba(18,29,55,0.92)', 'ccl');
    for (let i = 0; i < 4; i++) {
      const x = R.r(0.12, 0.88) * Wd, y = R.r(0.26, 0.44) * Hd, s2 = R.r(9, 15) * u;
      ctx.strokeStyle = 'rgba(190,205,230,0.45)'; ctx.lineWidth = 2 * u; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(x - s2, y); ctx.quadraticCurveTo(x - s2 * 0.4, y - s2 * 0.55, x, y); ctx.quadraticCurveTo(x + s2 * 0.4, y - s2 * 0.55, x + s2, y); ctx.stroke();
    }
    return;
  }
  if (set === 'night') {
    const n = Math.round(110 - 65 * q);
    for (let i = 0; i < n; i++) {
      const x = R.r(0, Wd), y = R.r(0, Hd * 0.72), r = R.r(1.1, 3.2) * u;
      ctx.fillStyle = `rgba(255,248,225,${R.r(0.3, 0.95) * (1 - q * 0.4)})`;
      ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
    }
    // a faint high cloud band and a bright star cluster, so the far layer has depth of its own
    for (let i = 0; i < 2; i++) cloudBlob(R.r(0.12, 0.88) * Wd, R.r(0.18, 0.36) * Hd, R.r(0.7, 1.1) * u, 'rgba(150,164,220,0.07)', 'ncloud' + i);
    for (let i = 0; i < 5; i++) star4(R.r(0.08, 0.55) * Wd, R.r(0.06, 0.32) * Hd, R.r(4, 8) * u, 'rgba(255,246,220,0.55)');
    const mx = Wd * 0.76, my = Hd * 0.16, mr = 92 * u;
    const halo = ctx.createRadialGradient(mx, my, mr * 0.5, mx, my, mr * 3.2);
    halo.addColorStop(0, 'rgba(255,240,200,0.20)'); halo.addColorStop(1, 'rgba(255,240,200,0)');
    ctx.fillStyle = halo; ctx.fillRect(mx - mr * 3.2, my - mr * 3.2, mr * 6.4, mr * 6.4);
    ctx.fillStyle = mixC(E.moon || '#f8ecc9', '#fff6dc', q * 0.5);
    ctx.beginPath(); ctx.arc(mx, my, mr, -1.15, 1.25, false); ctx.arc(mx - mr * 0.34, my, mr * 0.92, 1.25, -1.15, true); ctx.closePath(); ctx.fill();
    return;
  }

  if (set === 'snow') {
    const sx = Wd * (PORTRAIT ? 0.7 : 0.66), sy = Hd * (0.3 - 0.05 * q), sr = (46 + 22 * q) * u;
    const halo = ctx.createRadialGradient(sx, sy, sr * 0.4, sx, sy, sr * 4.4);
    halo.addColorStop(0, 'rgba(255,240,214,0.72)'); halo.addColorStop(1, 'rgba(255,240,214,0)');
    ctx.fillStyle = halo; ctx.fillRect(sx - sr * 4.4, sy - sr * 4.4, sr * 8.8, sr * 8.8);
    cut(ellipsePts(sx, sy, sr, sr * 0.96, 0, 26), E.sun || '#fff1d2', { key: 'snowsun', tear: 1.2, shadow: false, shade: false, grain: 0.4 });
    for (let i = 0; i < 3; i++) {
      const x = R.r(0.08, 0.92) * Wd, y = R.r(0.08, 0.3) * Hd;
      cloudBlob(x, y, R.r(0.55, 0.95) * u, 'rgba(255,251,246,0.7)', 'sc' + i);
    }
    return;
  }

  if (set === 'meadow') {
    const sx = Wd * (PORTRAIT ? 0.72 : 0.5), sy = Hd * (0.24 - 0.04 * q), sr = (52 + 30 * q) * u;
    const halo = ctx.createRadialGradient(sx, sy, sr * 0.4, sx, sy, sr * 4);
    halo.addColorStop(0, 'rgba(255,238,180,0.65)'); halo.addColorStop(1, 'rgba(255,238,180,0)');
    ctx.fillStyle = halo; ctx.fillRect(sx - sr * 4, sy - sr * 4, sr * 8, sr * 8);
    cut(ellipsePts(sx, sy, sr, sr, 0, 26), E.sun || '#ffe9a8', { key: 'sun', tear: 1.2, shadow: false, shade: false, grain: 0.4 });
    for (let i = 0; i < 3; i++) {
      const x = R.r(0.1, 0.9) * Wd, y = R.r(0.12, 0.4) * Hd;
      cloudBlob(x, y, R.r(0.5, 0.95) * u, 'rgba(255,250,240,0.62)', 'mc' + i);
    }
    for (let i = 0; i < 3; i++) {
      const x = R.r(0.16, 0.6) * Wd, y = R.r(0.1, 0.28) * Hd, s2 = R.r(7, 12) * u;
      ctx.strokeStyle = 'rgba(70,60,58,0.45)'; ctx.lineWidth = 2 * u; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(x - s2, y); ctx.quadraticCurveTo(x - s2 * 0.4, y - s2 * 0.55, x, y); ctx.quadraticCurveTo(x + s2 * 0.4, y - s2 * 0.55, x + s2, y); ctx.stroke();
    }
    return;
  }

  if (set === 'forest') {
    // light shafts from the upper left, the same direction as every shadow
    for (let i = 0; i < 3; i++) {
      const x = Wd * (0.2 + i * 0.16);
      cut([[x, -20], [x + 120 * u, -20], [x + 420 * u, Hd * 0.9], [x + 250 * u, Hd * 0.9]], `rgba(255,246,214,${0.06 + q * 0.04})`, { key: 'shaft' + i, shadow: false, tear: 3, grain: 0.2, shade: false });
    }
    // distant tree crowns read as a lighter line behind the main wood
    const Rf = RNG('ffar', d.seed);
    for (let i = 0; i < 7; i++) {
      const x = (i + 0.4) / 7 * Wd + Rf.n(34 * u);
      treeSil(x, Hd * Rf.r(0.55, 0.61), Rf.r(0.32, 0.54), mixC(E.tree1 || '#3f6a54', '#9aa878', 0.35 + q * 0.3), 'fft' + i);
    }
    return;
  }

  if (set === 'sky') {
    const cx0 = Wd * 0.24, cy0 = Hd * 0.62, cr = 140 * u;
    const halo = ctx.createRadialGradient(cx0, cy0, cr * 0.3, cx0, cy0, cr * 4.2);
    halo.addColorStop(0, 'rgba(255,247,215,0.7)'); halo.addColorStop(1, 'rgba(255,247,215,0)');
    ctx.fillStyle = halo; ctx.fillRect(0, 0, Wd, Hd);
    cut(ellipsePts(cx0, cy0, cr, cr, 0, 30), E.sun || '#fff0bd', { key: 'sun2', tear: 1.3, shadow: false, shade: false, grain: 0.4 });
    for (let i = 0; i < 5; i++) {
      const x = R.r(0.1, 0.9) * Wd, y = R.r(0.1, 0.62) * Hd, s = R.r(0.55, 1.1) * u;
      cloudBlob(x, y, s, i % 2 ? 'rgba(255,255,255,0.7)' : 'rgba(252,248,238,0.92)', 'cl' + i);
    }
    for (let i = 0; i < 6; i++) {
      const x = R.r(0.5, 0.94) * Wd, y = R.r(0.16, 0.42) * Hd, s = R.r(8, 15) * u;
      ctx.strokeStyle = 'rgba(60,54,60,0.5)'; ctx.lineWidth = 2.2 * u; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(x - s, y); ctx.quadraticCurveTo(x - s * 0.4, y - s * 0.6, x, y); ctx.quadraticCurveTo(x + s * 0.4, y - s * 0.6, x + s, y); ctx.stroke();
    }
    return;
  }

  if (set === 'desert') {
    const sx = Wd * (PORTRAIT ? 0.68 : 0.72), sy = Hd * (0.2 - 0.03 * q), sr = (38 + 20 * q) * u;
    const halo = ctx.createRadialGradient(sx, sy, sr * 0.4, sx, sy, sr * 5);
    halo.addColorStop(0, 'rgba(255,248,214,0.7)'); halo.addColorStop(1, 'rgba(255,248,214,0)');
    ctx.fillStyle = halo; ctx.fillRect(sx - sr * 5, sy - sr * 5, sr * 10, sr * 10);
    cut(ellipsePts(sx, sy, sr, sr, 0, 28), E.sun || '#fff6d6', { key: 'desertsun', tear: 1.2, shadow: false, shade: false, grain: 0.4 });
    for (let i = 0; i < 3; i++) {
      const mx = Wd * (0.14 + i * 0.34) + R.n(0.05 * Wd), mw = Wd * R.r(0.1, 0.2), mh = Hd * R.r(0.08, 0.15);
      const top = Hd * 0.62 - mh, col = mixC(i % 2 ? E.rock || '#b98a63' : '#a97a58', '#e2b183', q * 0.5);
      cut([[mx - mw * 0.62, Hd * 0.64], [mx - mw * 0.5, top + mh * 0.06], [mx - mw * 0.36, top], [mx + mw * 0.3, top + mh * 0.03], [mx + mw * 0.48, top + mh * 0.12], [mx + mw * 0.58, Hd * 0.64]], col, { key: 'mesa' + i, tear: 1.6, shadow: false, shade: false, grain: 0.6 });
    }
    for (let i = 0; i < 2; i++) band(Hd * (0.56 + i * 0.03), 4 * u, `rgba(255,246,220,${0.18 - i * 0.05})`, 'haze' + i, { grain: 0.2 });
    return;
  }

  // paper far: torn collage pieces and pencil construction arcs, all low contrast
  for (let i = 0; i < 3; i++) {
    const x = (i + 0.6) / 3 * Wd, y = Hd * 0.5;
    ctx.strokeStyle = 'rgba(120,90,50,0.12)'; ctx.lineWidth = 2 * u;
    ctx.beginPath(); ctx.arc(x, y, Wd * (0.18 + i * 0.06), -1.2, 1.9); ctx.stroke();
  }
  paperScrap(Wd * 0.16, Hd * 0.2, Wd * 0.24, Hd * 0.16, -0.14, 'rgba(255,255,255,0.28)', 'pfar1');
  paperScrap(Wd * 0.78, Hd * 0.3, Wd * 0.18, Hd * 0.22, 0.13, 'rgba(255,220,160,0.24)', 'pfar2');
  cut(ellipsePts(Wd * 0.32, Hd * 0.24, Wd * 0.11, Wd * 0.1, 0, 24), 'rgba(63,159,154,0.09)', { key: 'pfar3', tear: 2, shadow: false, shade: false, grain: 0.5 });
}

// ------------------------------ distant ------------------------------
function distantArt(d, q) {
  const Wd = W, Hd = H, u = Math.min(Wd, Hd) / 1080, R = RNG('dist', d.seed), set = d.set, E = ENVP(set);

  if (set === 'coast') {
    ridge(Hd * 0.60, 30 * u, mixC(E.cliff || '#0b1220', '#26314f', 0.35 + q * 0.2), 'cd0', 1.1);
    ridge(Hd * 0.635, 16 * u, mixC(E.cliff || '#0b1220', '#1a2740', 0.3 + q * 0.2), 'cd1', 2.3);
    // a far village on the shore: a row of warm paper window lights
    const Rv = RNG('village', d.seed);
    for (let i = 0; i < 9; i++) dot(Wd * Rv.r(0.06, 0.36), Hd * Rv.r(0.605, 0.64), 1.9 * u, `rgba(255,206,120,${Rv.r(0.55, 0.95)})`);
    band(Hd * 0.655, 5 * u, 'rgba(150,175,220,0.08)', 'chaze', { grain: 0.2 });
    return;
  }
  if (set === 'night') {
    ridge(Hd * 0.61, 26 * u, mixC(E.hill1 || '#141a3a', '#2b2748', q * 0.45), 'nd0', 0.3);
    ridge(Hd * 0.66, 32 * u, mixC(E.hill1 || '#141a3a', '#342d50', q * 0.4), 'nd1', 1.4);
    for (let i = 0; i < 5; i++) treeSil(R.r(0.05, 0.95) * Wd, Hd * R.r(0.64, 0.7), R.r(0.22, 0.36), mixC(E.hill2 || '#0b1029', '#26223f', q * 0.35), 'ndt' + i);
    band(Hd * 0.69, 8 * u, 'rgba(170,180,230,0.07)', 'nmist', { grain: 0.2 });
    return;
  }

  if (set === 'snow') {
    ridge(Hd * 0.54, 28 * u, mixC(E.hill1 || '#dbe5f0', '#f4e2d0', q * 0.3), 'wd0', 0.2);
    ridge(Hd * 0.59, 34 * u, mixC(E.hill1 || '#dbe5f0', '#f8e7d2', q * 0.4), 'wd1', 1.6);
    for (let i = 0; i < 4; i++) bareTree(R.r(0.08, 0.92) * Wd, Hd * R.r(0.6, 0.63), R.r(0.24, 0.38), mixC(E.tree || '#5c6472', '#98a2b0', 0.55 - q * 0.2), 'wdt' + i);
    band(Hd * 0.62, 8 * u, 'rgba(255,247,236,0.35)', 'whaze', { grain: 0.25 });
    return;
  }

  if (set === 'meadow') {
    ridge(Hd * 0.56, 28 * u, mixC(E.hill1 || '#75965f', '#a9c0a0', 0.55 + q * 0.25), 'md0', 0.2);
    hill(Hd * 0.6, 24 * u, mixC(E.hill1 || '#75965f', '#93b182', 0.45 + q * 0.3), 'md1', 0.9);
    for (let i = 0; i < 9; i++) {
      const x = (i + 0.35) / 9 * Wd + R.n(26 * u), h = (18 + (i * 11 % 22)) * u;
      cut([[x - 13 * u, Hd * 0.61], [x - 3 * u, Hd * 0.61 - h], [x + 5 * u, Hd * 0.61 - h * 0.72], [x + 14 * u, Hd * 0.61]], mixC('#4a6b45', '#7e9770', 0.4 + q * 0.3), { key: 'mdtr' + i, tear: 0.8, shadow: false, shade: false, grain: 0.4 });
    }
    band(Hd * 0.62, 6 * u, 'rgba(255,240,205,0.2)', 'mmist', { grain: 0.2 });
    return;
  }

  if (set === 'forest') {
    band(Hd * 0.57, 12 * u, 'rgba(214,230,210,0.2)', 'fmist', { grain: 0.25 });
    for (let i = 0; i < 5; i++) {
      const x = (i + 0.5) / 5 * Wd + R.n(42 * u);
      treeSil(x, Hd * R.r(0.66, 0.74), R.r(0.45, 0.68), mixC(E.tree1 || '#3f6a54', '#6f8260', 0.3 + q * 0.25), 'fdt' + i);
    }
    hill(Hd * 0.78, 22 * u, mixC(E.tree2 || '#22413a', '#4d6342', 0.25 + q * 0.25), 'fhill', 1.7);
    return;
  }

  if (set === 'sky') {
    ridge(Hd * 0.79, 24 * u, mixC('#a7beb4', '#d4d2a8', q * 0.4), 'sd0', 0.4);
    hill(Hd * 0.84, 22 * u, mixC('#98b295', '#c2c595', q * 0.5), 'sd1', 1.5);
    band(Hd * 0.87, 7 * u, 'rgba(255,246,220,0.3)', 'shaze', { grain: 0.2 });
    return;
  }

  if (set === 'desert') {
    for (let i = 0; i < 3; i++) {
      const bx = Wd * (0.1 + i * 0.36) + R.n(0.04 * Wd), bw = Wd * R.r(0.12, 0.22), bh = Hd * R.r(0.05, 0.11);
      const top = Hd * 0.68 - bh, col = mixC(E.dune2 || '#d9a86f', '#f2cf9d', 0.45 + q * 0.2);
      cut([[bx - bw * 0.55, Hd * 0.7], [bx - bw * 0.42, top + bh * 0.06], [bx - bw * 0.26, top], [bx + bw * 0.24, top + bh * 0.04], [bx + bw * 0.42, top + bh * 0.14], [bx + bw * 0.52, Hd * 0.7]], col, { key: 'dbutte' + i, tear: 1.5, shadow: false, shade: false, grain: 0.55 });
    }
    band(Hd * 0.67, 8 * u, 'rgba(255,248,224,0.2)', 'dhaze', { grain: 0.2 });
    return;
  }

  // paper distant: a torn tabletop band, loose sheets and pencil marks
  band(Hd * 0.72, 14 * u, 'rgba(244,232,208,0.7)', 'pdband', { grain: 0.7 });
  paperScrap(Wd * 0.08, Hd * 0.62, Wd * 0.22, Hd * 0.11, 0.07, 'rgba(63,159,154,0.14)', 'pd1');
  paperScrap(Wd * 0.9, Hd * 0.55, Wd * 0.18, Hd * 0.16, -0.09, 'rgba(236,122,79,0.13)', 'pd2');
  paperScrap(Wd * 0.55, Hd * 0.67, Wd * 0.14, Hd * 0.08, 0.03, 'rgba(140,122,216,0.12)', 'pd3');
  ctx.strokeStyle = 'rgba(120,90,50,0.1)'; ctx.lineWidth = 1.8 * u;
  for (let i = 0; i < 2; i++) { ctx.beginPath(); ctx.moveTo(Wd * 0.12, Hd * (0.78 + i * 0.03)); ctx.lineTo(Wd * 0.88, Hd * (0.77 + i * 0.03)); ctx.stroke(); }
}

// ------------------------------- mid -------------------------------
function midArt(d, q) {
  const Wd = W, Hd = H, u = Math.min(Wd, Hd) / 1080, R = RNG('mid', d.seed), set = d.set, E = ENVP(set);

  if (set === 'coast') {
    // open sea: torn bands of dark blue with pale foam crests
    const sea = ctx.createLinearGradient(0, Hd * 0.63, 0, Hd * 0.9);
    sea.addColorStop(0, E.sea1 || '#0d1d3a'); sea.addColorStop(0.55, E.sea2 || '#142a4d'); sea.addColorStop(1, E.sea3 || '#1d3a60');
    ctx.fillStyle = sea; ctx.fillRect(0, Hd * 0.63, Wd, Hd * 0.27);
    for (let i = 0; i < 5; i++) {
      const y = Hd * (0.655 + i * 0.046), R2 = RNG('wave', d.seed, i);
      const P = [[-Wd * 0.05, y]];
      for (let k = 0; k <= 16; k++) P.push([Wd * (-0.05 + 1.1 * k / 16), y + Math.sin(k * 1.3 + i) * 7 * u + R2.n(4 * u)]);
      P.push([Wd * 1.05, y + 34 * u], [-Wd * 0.05, y + 34 * u]);
      cut(P, i % 2 ? (E.sea1 || '#0d1d3a') : (E.sea2 || '#142a4d'), { key: 'cwave' + i, tear: 1.6, shadow: false, shade: false, grain: 0.5 });
      for (let f = 0; f < 6; f++) cut(ellipsePts(R2.r(0.05, 0.95) * Wd, y + R2.n(5 * u), R2.r(18, 52) * u, R2.r(2, 4) * u, 0, 10), `rgba(223,233,242,${R2.r(0.32, 0.68)})`, { key: 'cfoam' + i + f, tear: 1, shadow: false, shade: false, grain: 0.2 });
    }
    // enormous black rocks standing in the surf
    for (const [rx, rw, rh] of [[0.15, 0.09, 0.11], [0.62, 0.07, 0.08], [0.86, 0.1, 0.14]]) {
      const x = rx * Wd, base = Hd * 0.815, w = rw * Wd, h = rh * Hd;
      const P = [[x - w, base], [x - w * 0.82, base - h * 0.55], [x - w * 0.48, base - h * 0.86], [x - w * 0.2, base - h * 0.7], [x - w * 0.02, base - h], [x + w * 0.3, base - h * 0.78], [x + w * 0.62, base - h * 0.92], [x + w * 0.86, base - h * 0.42], [x + w, base]];
      cut(P, E.rock || '#070b14', { key: 'crock' + rx, tear: 1.8, shadow: false, shade: false, grain: 0.7 });
      cut([[x - w * 0.48, base - h * 0.86], [x - w * 0.2, base - h * 0.7], [x - w * 0.02, base - h], [x - w * 0.1, base - h * 0.45]], 'rgba(120,145,190,0.12)', { key: 'crocklit' + rx, tear: 1, shadow: false, shade: false, grain: 0.3 });
      for (let f = 0; f < 4; f++) cut(ellipsePts(x + (f - 1.5) * w * 0.42, base + 4 * u, w * 0.34, 6 * u, 0, 12), 'rgba(223,233,242,0.55)', { key: 'crockfoam' + rx + f, tear: 1, shadow: false, shade: false, grain: 0.2 });
    }
    return;
  }
  if (set === 'night') {
    hill(Hd * 0.69, 36 * u, mixC(E.hill1 || '#141a3a', '#3a2f56', q * 0.55), 'nh0', 0.6);
    hill(Hd * 0.77, 46 * u, mixC(E.hill2 || '#0b1029', '#2a2447', q * 0.45), 'nh1', 2.1);
    for (let i = 0; i < 6; i++) {
      const x = (i + 0.4) / 6 * Wd + R.n(40 * u);
      treeSil(x, Hd * 0.79, R.r(0.48, 0.76), mixC('#080d20', '#241d3d', q * 0.35), 'ntr' + i);
    }
    return;
  }

  if (set === 'snow') {
    hill(Hd * 0.62, 28 * u, mixC(E.hill1 || '#dbe5f0', '#f8e3cb', q * 0.35), 'wh0', 0.5);
    hill(Hd * 0.7, 34 * u, mixC(E.hill2 || '#c6d4e5', '#f2d9bf', q * 0.4), 'wh1', 1.4);
    hill(Hd * 0.8, 38 * u, mixC(E.hill3 || '#b4c6db', '#eccfb6', q * 0.35), 'wh2', 2.7);
    for (let i = 0; i < 6; i++) {
      const x = (i + 0.4) / 6 * Wd + R.n(46 * u);
      bareTree(x, Hd * R.r(0.72, 0.8), R.r(0.58, 1.02), mixC(E.tree || '#5c6472', '#7a6b62', q * 0.4), 'wt' + i);
    }
    return;
  }

  if (set === 'meadow') {
    hill(Hd * 0.63, 34 * u, mixC(E.hill1 || '#75965f', '#a8b06a', q * 0.5), 'mh0', 0.5);
    hill(Hd * 0.69, 38 * u, mixC(E.hill2 || '#5c8350', '#8a9f5c', q * 0.5), 'mh1', 1.2);
    hill(Hd * 0.77, 42 * u, mixC(E.hill3 || '#436b3f', '#6d8a49', q * 0.5), 'mh2', 2.6);
    // a mid tree line on the second hill
    for (let i = 0; i < 7; i++) {
      const x = (i + 0.4) / 7 * Wd + R.n(30 * u), h = (30 + (i * 13 % 24)) * u;
      cut([[x - 18 * u, Hd * 0.69], [x - 5 * u, Hd * 0.69 - h], [x + 6 * u, Hd * 0.69 - h * 0.72], [x + 19 * u, Hd * 0.69]], mixC('#4a6b45', '#6f8450', q * 0.4), { key: 'mtr' + i, tear: 0.8, shadow: false, shade: false, grain: 0.4 });
    }
    for (let i = 0; i < 10; i++) {
      const x = R.r(0.02, 0.98) * Wd, y = Hd * R.r(0.72, 0.82), s2 = R.r(0.7, 1.4) * u;
      cut(ellipsePts(x, y, 36 * s2, 21 * s2, 0, 16), mixC('#2f4a2b', '#4a6234', q * 0.4), { key: 'ms' + i, tear: 1.2, shadow: false, shade: false, grain: 0.5 });
    }
    return;
  }

  if (set === 'forest') {
    // trunks stand on the ground line; sizes and spacing vary, so the wood is not a wallpaper pattern
    for (let i = 0; i < 6; i++) {
      const x = (i + 0.1) / 6 * Wd + R.n(70 * u);
      const sc = R.r(0.55, 1.0);
      treeSil(x, Hd * R.r(0.84, 0.89), sc, mixC(E.tree1 || '#22413a', '#4d5c3c', 0.3 + q * 0.38 + (i % 2) * 0.12), 'mt' + i);
    }
    // a few shrubs at the foot of the main trunks
    for (let i = 0; i < 8; i++) {
      const x = R.r(0.02, 0.98) * Wd, y = Hd * R.r(0.84, 0.9), s2 = R.r(0.6, 1.1) * u;
      cut(ellipsePts(x, y, 38 * s2, 18 * s2, 0, 14), mixC('#1f3a2a', '#3a5634', q * 0.3), { key: 'mfern' + i, tear: 1, shadow: false, shade: false, grain: 0.4 });
    }
    return;
  }

  if (set === 'sky') {
    hill(Hd * 0.86, 26 * u, mixC('#a5bb9c', '#ccd09a', q * 0.5), 'sh0', 0.4);
    hill(Hd * 0.91, 24 * u, mixC(E.hill || '#8fa98b', '#b8c08a', q * 0.5), 'sh1', 1.7);
    return;
  }

  if (set === 'desert') {
    hill(Hd * 0.64, 24 * u, mixC(E.dune1 || '#e7c08a', '#ffdca6', q * 0.45), 'dh0', 0.7);
    hill(Hd * 0.73, 32 * u, mixC(E.dune2 || '#d9a86f', '#f6c88e', q * 0.45), 'dh1', 1.9);
    for (let i = 0; i < 4; i++) {
      const x = R.r(0.04, 0.96) * Wd, s2 = R.r(0.5, 0.9) * u, h = 74 * s2, base = Hd * 0.83;
      cut(capsulePts(x, base, x, base - h, 10 * s2), mixC('#5f7a45', '#8a9a5c', q * 0.3), { key: 'fcac' + i, tear: 0.5, shadow: false, shade: false, grain: 0.4 });
      cut(capsulePts(x, base - h * 0.45, x - 20 * s2, base - h * 0.65, 7 * s2), mixC('#5f7a45', '#8a9a5c', q * 0.3), { key: 'fcacb' + i, tear: 0.4, shadow: false, shade: false, grain: 0.4 });
    }
    return;
  }

  // paper mid: two torn paper strips and a scatter of small collage offcuts
  band(Hd * 0.77, 11 * u, mixC('#f7efdf', '#fff3de', q * 0.4), 'pm0', { grain: 0.8 });
  band(Hd * 0.82, 9 * u, 'rgba(255,255,255,0.45)', 'pm1', { grain: 0.6 });
  for (let i = 0; i < 4; i++) {
    const x = (i + 0.4) / 4 * Wd, y = Hd * (0.7 + (i % 2) * 0.05);
    paperScrap(x, y, 46 * u, 18 * u, (i - 1.5) * 0.18, ['rgba(246,207,85,0.22)', 'rgba(236,122,79,0.16)', 'rgba(63,159,154,0.16)', 'rgba(140,122,216,0.14)'][i], 'pmc' + i);
  }
}

// ------------------------------ ground ------------------------------
function groundArt(d, q) {
  const Wd = W, Hd = H, u = Math.min(Wd, Hd) / 1080, R = RNG('ground', d.seed), set = d.set, E = ENVP(set);

  if (set === 'coast') {
    band(Hd * 0.86, 12 * u, E.ground || '#0e1626', 'cg', { grain: 1 });
    // a dirt path winding toward the lighthouse
    const P = [];
    for (let i = 0; i <= 14; i++) {
      const t = i / 14;
      P.push([lerp(Wd * 0.26, Wd * 0.84, t) + Math.sin(t * 5.2) * Wd * 0.07 * (1 - t), lerp(Hd * 0.99, Hd * 0.862, EZ.io(t))]);
    }
    for (let i = 0; i < P.length - 1; i++) {
      cut(capsulePts(P[i][0], P[i][1], P[i + 1][0], P[i + 1][1], lerp(48, 10, i / 14) * u), E.path || '#2b3245', { key: 'cpath' + i, tear: 1, shadow: false, shade: false, grain: 0.5 });
    }
    // puddles reflecting the night sky
    for (let i = 0; i < 5; i++) {
      const x = R.r(0.08, 0.92) * Wd, y = R.r(0.9, 0.97) * Hd, rx = R.r(26, 64) * u;
      cut(ellipsePts(x, y, rx, 9 * u, 0, 16), `rgba(120,150,205,${R.r(0.22, 0.4)})`, { key: 'cpud' + i, tear: 1.2, shadow: false, shade: false, grain: 0.2 });
    }
    // tall grass bending in the ocean wind
    for (let i = 0; i < 70; i++) {
      const x = R.r(0, Wd), y = R.r(Hd * 0.875, Hd), h = R.r(10, 30) * u;
      ctx.strokeStyle = `rgba(10,16,26,${R.r(0.3, 0.6)})`; ctx.lineWidth = 2 * u;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x + 6 * u, y - h * 0.6, x + R.r(10, 20) * u, y - h); ctx.stroke();
    }
    for (let i = 0; i < 7; i++) stone(R.r(0.04, 0.96) * Wd, R.r(Hd * 0.91, Hd * 0.98), R.r(10, 26) * u, 'rgba(5,8,16,0.7)', 'cgs' + i);
    return;
  }
  if (set === 'night') {
    band(Hd * 0.9, 15 * u, mixC(E.ground || '#050810', '#1d1832', q * 0.4), 'ng', { grain: 0.9 });
    for (let i = 0; i < 40; i++) {
      const x = R.r(0, Wd), y = R.r(Hd * 0.9, Hd), h = R.r(6, 16) * u;
      ctx.strokeStyle = `rgba(8,12,30,${R.r(0.2, 0.45)})`; ctx.lineWidth = 1.6 * u;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + R.n(4 * u), y - h); ctx.stroke();
    }
    for (let i = 0; i < 5; i++) stone(R.r(0.05, 0.95) * Wd, R.r(Hd * 0.93, Hd * 0.97), R.r(10, 24) * u, 'rgba(8,12,28,0.55)', 'ngs' + i);
    return;
  }

  if (set === 'snow') {
    band(Hd * 0.9, 12 * u, mixC(E.ground || '#f3f7fc', '#ffe6c8', q * 0.35), 'wg', { grain: 1 });
    // drifts: torn snow mounds on the middle ground, lit on top
    for (let i = 0; i < 7; i++) {
      const x = R.r(0.02, 0.98) * Wd, y = R.r(0.9, 0.97) * Hd, s2 = R.r(0.7, 1.3) * u;
      cut(ellipsePts(x, y, 92 * s2, 20 * s2, 0, 20), mixC('#ffffff', '#e8eef8', q * 0.3), { key: 'drift' + i, tear: 1.4, shadow: false, shade: false, grain: 0.5 });
      cut(ellipsePts(x + 12 * s2, y + 8 * s2, 52 * s2, 8 * s2, 0, 14), 'rgba(150,178,210,0.22)', { key: 'driftS' + i, tear: 1, shadow: false, shade: false, grain: 0.3 });
    }
    for (let i = 0; i < 34; i++) {
      const x = R.r(0, Wd), y = R.r(Hd * 0.91, Hd * 0.98), h = R.r(8, 22) * u;
      ctx.strokeStyle = `rgba(100,106,112,${R.r(0.18, 0.4)})`; ctx.lineWidth = 1.6 * u;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + R.n(5 * u), y - h); ctx.stroke();
    }
    return;
  }

  if (set === 'meadow') {
    band(Hd * 0.86, 14 * u, mixC(E.ground || '#33552f', '#54703a', q * 0.45), 'mg', { grain: 1 });
    // grass strokes on the middle ground
    for (let i = 0; i < 90; i++) {
      const x = R.r(0, Wd), y = R.r(Hd * 0.83, Hd * 0.92), h = R.r(4, 11) * u;
      ctx.strokeStyle = `rgba(24,50,26,${R.r(0.12, 0.26)})`; ctx.lineWidth = 1.6 * u;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + R.n(3 * u), y - h); ctx.stroke();
    }
    // scattered flowers on the ground plane
    for (let i = 0; i < 26; i++) {
      const x = R.r(0, Wd), y = R.r(Hd * 0.87, Hd * 0.98), s2 = R.r(0.5, 1.05) * u;
      const col = [PAL.yellow, '#fff3d0', PAL.pink, PAL.orange][i % 4];
      cut(ellipsePts(x, y, 6.5 * s2, 6.5 * s2, 0, 10), col, { key: 'mf' + i, shadow: false, tear: 0.4, grain: 0.3, shade: false });
      dot(x, y, 2.2 * s2, PAL.orangeD || '#c4542e');
    }
    for (let i = 0; i < 110; i++) {
      const x = R.r(0, Wd), y = R.r(Hd * 0.9, Hd), h = R.r(7, 20) * u;
      ctx.strokeStyle = `rgba(30,62,32,${R.r(0.12, 0.3)})`; ctx.lineWidth = 2 * u;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + R.n(4 * u), y - h); ctx.stroke();
    }
    for (let i = 0; i < 5; i++) stone(R.r(0.05, 0.95) * Wd, R.r(Hd * 0.93, Hd * 0.98), R.r(8, 18) * u, `rgba(52,64,40,${R.r(0.3, 0.5)})`, 'mgs' + i);
    return;
  }

  if (set === 'forest') {
    hill(Hd * 0.87, 24 * u, mixC(E.tree2 || '#1e3a2c', '#455c38', q * 0.35), 'fh', 1.1);
    band(Hd * 0.94, 12 * u, mixC(E.ground || '#16281f', '#33452a', q * 0.35), 'fg', { grain: 1 });
    // ferns and undergrowth on the near ground, breaking the flat band
    for (let i = 0; i < 12; i++) {
      const x = R.r(0, Wd), y = Hd * R.r(0.9, 0.96), s2 = R.r(0.6, 1.2) * u;
      cut(ellipsePts(x, y, 40 * s2, 16 * s2, 0, 14), mixC('#22402c', '#3d5a35', q * 0.3), { key: 'fern' + i, tear: 1, shadow: false, shade: false, grain: 0.4 });
    }
    for (let i = 0; i < 28; i++) {
      const x = R.r(0, Wd), y = R.r(Hd * 0.9, Hd * 0.98), h = R.r(7, 19) * u;
      ctx.strokeStyle = `rgba(16,34,22,${R.r(0.2, 0.42)})`; ctx.lineWidth = 1.8 * u;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + R.n(6 * u), y - h); ctx.stroke();
    }
    for (let i = 0; i < 6; i++) stone(R.r(0.04, 0.96) * Wd, R.r(Hd * 0.94, Hd * 0.98), R.r(8, 18) * u, 'rgba(42,54,38,0.5)', 'fgs' + i);
    return;
  }

  if (set === 'sky') {
    band(Hd * 0.95, 12 * u, mixC(E.ground || '#7d9678', '#a9b37e', q * 0.5), 'sg', { grain: 0.8 });
    for (let i = 0; i < 36; i++) {
      const x = R.r(0, Wd), y = R.r(Hd * 0.955, Hd), h = R.r(6, 15) * u;
      ctx.strokeStyle = `rgba(78,104,76,${R.r(0.16, 0.34)})`; ctx.lineWidth = 1.6 * u;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + R.n(4 * u), y - h); ctx.stroke();
    }
    for (let i = 0; i < 12; i++) {
      const x = R.r(0.04, 0.96) * Wd, y = R.r(Hd * 0.95, Hd * 0.99), s2 = R.r(0.5, 0.9) * u;
      cut(ellipsePts(x, y, 7 * s2, 7 * s2, 0, 10), [PAL.yellow, '#fff3d0', PAL.pink][i % 3], { key: 'sgf' + i, shadow: false, tear: 0.4, shade: false, grain: 0.3 });
      dot(x, y, 2 * s2, PAL.orangeD || '#c4542e');
    }
    return;
  }

  if (set === 'desert') {
    hill(Hd * 0.84, 38 * u, mixC(E.dune3 || '#c98f57', '#e9b172', q * 0.45), 'dh2', 2.8);
    band(Hd * 0.93, 12 * u, mixC(E.ground || '#b97d47', '#d9a065', q * 0.4), 'dg', { grain: 1 });
    // wind-cut lines along the dune crests: the direction the sand moves
    for (let i = 0; i < 7; i++) {
      const x = R.r(0.04, 0.96) * Wd, y = Hd * R.r(0.86, 0.95), w = R.r(60, 190) * u;
      cut(ellipsePts(x, y, w, R.r(3, 6) * u, R.r(-0.12, 0.12), 14), `rgba(120,74,40,${R.r(0.1, 0.22)})`, { key: 'wind' + i, tear: 1, shadow: false, shade: false, grain: 0.3 });
    }
    for (let i = 0; i < 40; i++) {
      const x = R.r(0, Wd), y = R.r(Hd * 0.93, Hd * 0.99), h = R.r(8, 22) * u;
      ctx.strokeStyle = `rgba(108,78,44,${R.r(0.2, 0.4)})`; ctx.lineWidth = 1.8 * u;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + R.n(6 * u), y - h); ctx.stroke();
    }
    for (let i = 0; i < 9; i++) stone(R.r(0.03, 0.97) * Wd, R.r(Hd * 0.94, Hd * 0.98), R.r(10, 24) * u, `rgba(108,74,46,${R.r(0.32, 0.55)})`, 'dgs' + i);
    return;
  }

  // paper ground: a torn cream band, collage scraps and a length of tape
  band(Hd * 0.9, 12 * u, mixC(E.ground || '#eadfc8', '#fff0d8', q * 0.5), 'pg', { grain: 1 });
  for (let i = 0; i < 6; i++) {
    const x = R.r(0, Wd), y = R.r(Hd * 0.78, Hd * 0.96), s2 = R.r(10, 24) * u;
    cut(rot(rect(x, y, s2 * 2.2, s2 * 0.7, 2), x, y, R.r(-1, 1)), ['rgba(63,159,154,0.20)', 'rgba(236,122,79,0.18)', 'rgba(140,122,216,0.18)'][i % 3], { key: 'scrap' + i, tear: 0.8, shadow: false, shade: false, grain: 0.4 });
  }
  for (let i = 0; i < 3; i++) paperScrap(Wd * (0.25 + i * 0.25), Hd * 0.93, Wd * 0.07, Hd * 0.018, (i - 1) * 0.04, 'rgba(240,230,190,0.8)', 'ptape' + i);
}

// ------------------------------- near -------------------------------
function nearArt(d) {
  const Wd = W, Hd = H, u = Math.min(Wd, Hd) / 1080, base = Hd * 0.99, key = 'near' + d.set, R = RNG('near', d.seed, d.set), set = d.set;

  if (set === 'coast') {
    band(Hd * 0.95, 12 * u, ENVP('coast').near || '#070c17', key + 'g', { grain: 0.8 });
    for (let i = 0; i < 46; i++) {
      const x = R.r(0, Wd), y = R.r(Hd * 0.955, Hd), h = R.r(12, 34) * u;
      ctx.strokeStyle = `rgba(4,8,16,${R.r(0.35, 0.6)})`; ctx.lineWidth = 2.2 * u; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x + 8 * u, y - h * 0.6, x + R.r(14, 28) * u, y - h); ctx.stroke();
    }
    // tall grass clumps bending with the ocean wind at the frame edges
    for (const [x, s2] of [[0.03, 1.2], [0.97, 1.1]]) {
      for (let k = 0; k < 6; k++) {
        const bx = x * Wd + (k - 2.5) * 13 * u, bh = R.r(70, 150) * s2 * u * (Hd / 900);
        cut(capsulePts(bx, Hd, bx + (x < 0.5 ? 1 : -1) * R.r(18, 36) * u, Hd - bh, 3.4 * u), '#060b15', { key: key + 'gr' + x + k, shadow: false, tear: 0.4, grain: 0.3, shade: false });
      }
    }
    cut([[0.92 * Wd, Hd], [0.955 * Wd, Hd * 0.86], [Wd, Hd * 0.82], [Wd * 1.04, Hd]], '#050912', { key: key + 'rk', shadow: false, tear: 1.4, grain: 0.6, shade: false });
    return;
  }
  if (set === 'night') {
    band(Hd * 0.93, 10 * u, '#080c1e', key + 'g', { grain: 0.6 });
    for (let i = 0; i < 14; i++) {
      const x = (i + 0.5) / 14 * Wd, h = (26 + (i % 4) * 12) * u;
      cut([[x - 5 * u, base], [x - 1 * u, base - h], [x + 4 * u, base - h * 0.6], [x + 6 * u, base]], '#080c1e', { key: key + i, shadow: false, tear: 0.4, grain: 0.3, shade: false });
    }
    for (const [x, h] of [[0.02, 0.13], [0.97, 0.12]]) {
      cut([[x * Wd, base], [x * Wd + 22 * u, base - Hd * h], [x * Wd + 56 * u, base - Hd * h * 0.5], [x * Wd + 74 * u, base]], '#080c1e', { key: key + 'b' + x, shadow: false, tear: 0.8, grain: 0.4, shade: false });
    }
    return;
  }

  if (set === 'snow') {
    band(Hd * 0.95, 12 * u, ENVP('snow').near || '#f9fcff', key + 'g', { grain: 0.8 });
    for (let i = 0; i < 46; i++) {
      const x = R.r(0, Wd), y = R.r(Hd * 0.955, Hd), h = R.r(9, 26) * u;
      ctx.strokeStyle = `rgba(96,104,112,${R.r(0.16, 0.4)})`; ctx.lineWidth = 1.8 * u;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + R.n(6 * u), y - h); ctx.stroke();
    }
    for (let i = 0; i < 9; i++) {
      const x = R.r(0.03, 0.97) * Wd, y = R.r(Hd * 0.965, Hd), rx = R.r(30, 90) * u;
      cut(ellipsePts(x, y, rx, 10 * u, 0, 16), 'rgba(150,178,210,0.28)', { key: key + 'sh' + i, shadow: false, tear: 1, shade: false, grain: 0.3 });
    }
    for (const [x, s2] of [[0.04, 1.2], [0.95, 1.1]]) cut(ellipsePts(x * Wd, Hd * 0.985, 140 * s2 * u, 34 * s2 * u, 0, 20), 'rgba(255,255,255,0.85)', { key: key + 'm' + x, tear: 1.2, shadow: false, shade: false, grain: 0.5 });
    return;
  }

  if (set === 'desert') {
    band(Hd * 0.945, 12 * u, ENVP('desert').near || '#a96f3f', key + 'g', { grain: 0.9 });
    for (let i = 0; i < 34; i++) {
      const x = R.r(0, Wd), y = R.r(Hd * 0.95, Hd), h = R.r(12, 34) * u;
      ctx.strokeStyle = `rgba(104,72,38,${R.r(0.2, 0.46)})`; ctx.lineWidth = 2 * u; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + R.n(10 * u), y - h); ctx.stroke();
    }
    for (let i = 0; i < 9; i++) {
      const x = R.r(0.03, 0.97) * Wd, y = R.r(Hd * 0.96, Hd), rx = R.r(16, 46) * u;
      cut(ellipsePts(x, y, rx, 10 * u, 0, 14), `rgba(88,58,34,${R.r(0.25, 0.45)})`, { key: key + 'st' + i, tear: 1.1, shadow: false, shade: false, grain: 0.5 });
    }
    for (const [x, s2] of [[0.03, 1.1], [0.96, 1.0]]) {
      cut(capsulePts(x * Wd, base, x * Wd + (x < 0.5 ? 1 : -1) * 70 * u, base - 86 * s2 * u, 4 * u), '#7a5738', { key: key + 'tw' + x, shadow: false, tear: 0.5, grain: 0.3, shade: false });
      cut(capsulePts(x * Wd + (x < 0.5 ? 1 : -1) * 48 * u, base - 58 * s2 * u, x * Wd + (x < 0.5 ? 1 : -1) * 96 * u, base - 106 * s2 * u, 3 * u), '#7a5738', { key: key + 'twb' + x, shadow: false, tear: 0.5, grain: 0.3, shade: false });
    }
    return;
  }

  if (set === 'meadow') {
    band(Hd * 0.95, 12 * u, ENVP('meadow').near || '#2c4a2c', key + 'g', { grain: 0.9 });
    for (let i = 0; i < 70; i++) {
      const x = R.r(0, Wd), y = R.r(Hd * 0.955, Hd), h = R.r(8, 26) * u;
      ctx.strokeStyle = `rgba(14,30,16,${R.r(0.18, 0.4)})`; ctx.lineWidth = 2.2 * u;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + R.n(5 * u), y - h); ctx.stroke();
    }
    for (let i = 0; i < 26; i++) {
      const x = (i + 0.3) / 26 * Wd, h = (30 + (i * 7 % 46)) * u, lean = ((i % 3) - 1) * 14 * u;
      cut([[x - 8 * u, base], [x + lean, base - h], [x + 10 * u, base - h * 0.4], [x + 12 * u, base]], i % 3 ? '#3c6640' : '#4c7a48', { key: key + i, shadow: false, tear: 0.5, grain: 0.4, shade: false });
    }
    // two tall clumps at the frame edges, the near layer's job: they sell the depth
    for (const [x, h] of [[0.03, 0.2], [0.96, 0.17]]) {
      for (let k = 0; k < 5; k++) {
        const bx = x * Wd + (k - 2) * 14 * u, bh = Hd * h * (0.6 + (k % 3) * 0.2);
        cut([[bx - 9 * u, Hd], [bx + (k - 2) * 12 * u, Hd - bh], [bx + 9 * u, Hd - bh * 0.35]], '#24401f', { key: key + 'cl' + x + k, shadow: false, tear: 0.6, grain: 0.4, shade: false });
      }
    }
    for (const [x, y, col] of [[0.07, 0.93, PAL.pink], [0.93, 0.94, PAL.yellow], [0.12, 0.965, PAL.purple]]) {
      propFlower(x * Wd, y * Hd, 1.2, key + 'fl' + x, col);
    }
    return;
  }

  if (set === 'forest') {
    band(Hd * 0.96, 14 * u, '#16281f', key + 'g', { grain: 0.7 });
    // a torn canopy overhead and hanging leaves: the forest closes around the shot
    const C = [], R2 = RNG('canopy', d.seed);
    for (let i = 0; i <= 18; i++) C.push([-Wd * 0.1 + Wd * 1.2 * i / 18, Hd * 0.045 + Math.sin(i * 1.3) * 18 * u + R2.n(12 * u)]);
    C.push([Wd * 1.1, -Hd * 0.1], [-Wd * 0.1, -Hd * 0.1]);
    cut(C, '#15291f', { key: key + 'canopy', tear: 2.6, grain: 1, shadow: false, shade: false });
    for (let i = 0; i < 9; i++) {
      const x = (i + 0.5) / 9 * Wd + R2.n(28 * u), y = Hd * 0.05, r = R2.r(34, 62) * u;
      cut(ellipsePts(x, y + r * 0.5, r, r * 0.72, 0, 16), '#1b3226', { key: key + 'hang' + i, tear: 1.4, shadow: false, shade: false, grain: 0.6 });
    }
    for (const [x, w] of [[0.0, 0.1], [0.94, 0.12]]) {
      cut([[x * Wd, Hd], [x * Wd + 3 * u, Hd * 0.06], [x * Wd + w * Wd, Hd * 0.02], [x * Wd + w * Wd + 8 * u, Hd]], '#1d3528', { key: key + 't' + x, shadow: false, tear: 1.2, grain: 0.5, shade: false });
      for (let i = 0; i < 4; i++) {
        const yy = Hd * (0.48 + i * 0.13), xx = x * Wd + (i % 2 ? w * Wd : 0);
        cut(rot(ellipsePts(xx, yy, 46 * u, 12 * u, 0, 12), xx, yy, i % 2 ? 0.5 : -0.5), '#26432f', { key: key + 'f' + x + i, shadow: false, tear: 0.6, grain: 0.4, shade: false });
      }
    }
    return;
  }

  if (set === 'paper') {
    band(Hd * 0.97, 9 * u, '#e3d6bd', key + 'g', { grain: 1 });
    for (let i = 0; i < 5; i++) {
      const x = (i + 0.5) / 5 * Wd;
      cut(rot(rect(x - 30 * u, Hd * 0.98, 60 * u, 26 * u, 2), x, Hd * 0.99, (i - 2) * 0.08), i % 2 ? 'rgba(236,122,79,0.5)' : 'rgba(63,159,154,0.45)', { key: key + i, shadow: false, tear: 0.8, grain: 0.5, shade: false });
    }
    for (const [x, r] of [[0.02, -0.1], [0.98, 0.12]]) {
      cut(rot([[x * Wd, Hd], [x * Wd, Hd * 0.82], [x * Wd + (x < 0.5 ? 1 : -1) * Wd * 0.2, Hd]], x * Wd, Hd, r), 'rgba(239,229,207,0.85)', { key: key + 'cor' + x, tear: 1.5, shadow: false, shade: false, grain: 0.7 });
    }
    return;
  }

  // sky near: a torn cloud shelf at the bottom corners
  band(Hd * 0.985, 8 * u, 'rgba(250,244,230,0.55)', key + 'g', { grain: 0.5 });
  for (const [x, y, s2] of [[0.02, 0.96, 0.9], [0.98, 0.95, 0.8]]) cloudBlob(x * Wd, y * Hd, s2 * u, 'rgba(255,252,244,0.72)', key + 'cl' + x);
}

// ------------------------- data-driven layer stack -------------------------
const SET_LAYERS = ['sky', 'far', 'distant', 'mid', 'ground', 'near'];
const SET_DEPTH = {
  paper: { sky: 0.12, far: 0.25, distant: 0.40, mid: 0.62, ground: 0.90, near: 1.50 },
  night: { sky: 0.16, far: 0.32, distant: 0.50, mid: 0.72, ground: 0.92, near: 1.55 },
  meadow: { sky: 0.16, far: 0.34, distant: 0.52, mid: 0.74, ground: 0.94, near: 1.55 },
  forest: { sky: 0.14, far: 0.30, distant: 0.48, mid: 0.68, ground: 0.90, near: 1.60 },
  sky: { sky: 0.12, far: 0.28, distant: 0.44, mid: 0.64, ground: 0.86, near: 1.40 },
  snow: { sky: 0.16, far: 0.34, distant: 0.54, mid: 0.74, ground: 0.93, near: 1.55 },
  desert: { sky: 0.16, far: 0.34, distant: 0.52, mid: 0.74, ground: 0.93, near: 1.60 },
  coast: { sky: 0.16, far: 0.32, distant: 0.48, mid: 0.70, ground: 0.92, near: 1.55 },
};
// an environment asset may override any layer's depth with `parallax: { near: 1.7, ... }`
function layerDepth(set, name) {
  const def = (SET_DEPTH[set] || SET_DEPTH.paper)[name] ?? 0.5;
  const raw = ENVOBJ(set).parallax && ENVOBJ(set).parallax[name];
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 && n <= 2.4 ? n : def;
}
function layerArt(d, q, name) {
  if (name === 'sky') return skyArt(d, q);
  if (name === 'far') return farArt(d, q);
  if (name === 'distant') return distantArt(d, q);
  if (name === 'mid') return midArt(d, q);
  if (name === 'ground') return groundArt(d, q);
  return nearArt(d);
}
function drawLayer(d, cam, name) {
  const q = Math.round(clamp(d.light) * 8) / 8;
  const p = plate(`${name}|${d.set}|${d.seed}|${q}`, () => layerArt(d, q, name), W, H, name === 'sky' ? 3 : 2);
  const k = layerDepth(d.set, name);
  const z = 1 + (cam.z - 1) * k;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.translate(W / 2 + cam.dx * k, H / 2 + cam.dy * k + (z - 1) * H * (name === 'near' ? 0.06 : 0));
  ctx.scale(z, z);
  ctx.translate(-W / 2, -H / 2);
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(p, 0, 0, W, H);
  ctx.restore();
}
// all depth layers behind the cast, or the near layer in front of it
function drawSetLayers(d, cam, phase = 'back') {
  for (const name of SET_LAYERS) {
    if ((name === 'near') === (phase === 'front')) drawLayer(d, cam, name);
  }
}
