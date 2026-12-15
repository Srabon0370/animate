// =====================================================================
//  SAR scene — rig: paper puppets with joints, not pictures that slide.
//
//  A character is a small skeleton (hips, chest, head, two arms, two legs, ears) drawn with the
//  cut-paper kit. Poses come from actions (idle, walk, run, reach, wave, point, hop, fall, rise,
//  look, hug, talk) and are evaluated for the current frame, so weight, overshoot and secondary
//  motion are continuous. Faces are drawn from an expression + gaze + blink + a mouth that follows
//  the narrator's own word times (VOICE.lines[i].words, written by tools/voice.mjs).
//
//  Proportions are set per kind in fractions of one body height (H), so a puppet keeps its
//  identity at any size: human 5 heads, rabbit 3, bird 2.6.
// =====================================================================

const CHAR_H = 300;                       // body height at scale 1 (1080-wide frame)
const TAU2 = Math.PI * 2;
const rigOf = (kind) => (SAR.assets && SAR.assets.rigs && SAR.assets.rigs[kind]) || {};
const animOf = (action) => (SAR.assets && SAR.assets.anims && SAR.assets.anims[action]) || {};

const charById = (id) => (SAR.cast || []).find((c) => c.id === id) || null;

// damped spring step: 0 -> 1 with a small overshoot, so an arm or a body settles instead of stopping dead.
// freq is the stiffness, damp < 1 gives the overshoot. Deterministic: same age, same pose.
const SPRING_USED = new Set();
const POSE_SAMPLES = { n: 0, actions: {} };
function springAt(t, freq = 7, damp = 0.52) {
  if (t <= 0) return 0;
  const w = Math.max(0.2, freq), z = clamp(damp, 0.05, 0.99), wd = w * Math.sqrt(1 - z * z);
  return 1 - Math.exp(-z * w * t) * (Math.cos(wd * t) + (z * w / wd) * Math.sin(wd * t));
}

// mouth shapes for the phoneme visemes written into voice.json by lib/phonemes.mjs
const LIP_SHAPE = {
  SIL: { o: 0, w: 0.8 },
  M: { o: 0.02, w: 0.74 }, B: { o: 0.04, w: 0.78 }, P: { o: 0.02, w: 0.74 },
  F: { o: 0.12, w: 0.94 }, V: { o: 0.12, w: 0.94 }, TH: { o: 0.16, w: 0.98 },
  S: { o: 0.14, w: 1.04 }, Z: { o: 0.14, w: 1.04 }, SH: { o: 0.22, w: 0.8 }, CH: { o: 0.22, w: 0.8 }, JH: { o: 0.22, w: 0.84 },
  T: { o: 0.16, w: 0.94 }, D: { o: 0.18, w: 0.94 }, N: { o: 0.18, w: 0.88 }, NG: { o: 0.2, w: 0.86 },
  L: { o: 0.28, w: 0.92 }, R: { o: 0.28, w: 0.72 }, K: { o: 0.24, w: 0.88 }, G: { o: 0.24, w: 0.88 },
  H: { o: 0.32, w: 0.9 }, W: { o: 0.26, w: 0.5 }, Y: { o: 0.24, w: 1.02 },
  AA: { o: 1, w: 0.94 }, AE: { o: 0.86, w: 1.02 }, AH: { o: 0.6, w: 0.9 }, AO: { o: 0.9, w: 0.68 },
  AW: { o: 0.88, w: 0.62 }, AY: { o: 0.72, w: 1 }, EH: { o: 0.58, w: 1 }, EY: { o: 0.55, w: 1 },
  IH: { o: 0.38, w: 1 }, IY: { o: 0.3, w: 1.08 }, OW: { o: 0.78, w: 0.62 }, OY: { o: 0.72, w: 0.66 },
  UH: { o: 0.48, w: 0.58 }, UW: { o: 0.38, w: 0.48 }, ER: { o: 0.42, w: 0.8 },
};
function lipTarget(i) {
  // the words of this line, as timed by the voice; no voice -> a closed mouth
  if (typeof VOICE === 'undefined' || !VOICE.lines || !VOICE.lines[i]) return { o: 0, w: 0.8 };
  const L = VOICE.lines[i];
  const w = (L.words || []).find((x) => TT >= x.t0 - 0.02 && TT < x.t1 + 0.04);
  if (!w) return { o: 0, w: 0.8 };
  // phoneme lip sync: each word carries a viseme sequence, spread over its own time span
  if (Array.isArray(w.ph) && w.ph.length) {
    const dur = Math.max(0.04, w.t1 - w.t0);
    const k = Math.min(w.ph.length - 1, Math.floor(clamp((TT - w.t0) / dur) * w.ph.length));
    return { ...(LIP_SHAPE[w.ph[k]] || LIP_SHAPE.AH) };
  }
  // fallback for older voice.json files: a letter guess from the word
  const s = String(w.w).toLowerCase();
  if (/^[mbp]/.test(s)) return { o: 0.06, w: 0.72 };
  const v = (s.match(/[aeiouy]+/g) || ['e']).pop();
  if (/oo|ou/.test(v)) return { o: 0.82, w: 0.5 };
  if (/o/.test(v)) return { o: 0.9, w: 0.66 };
  if (/a/.test(v)) return { o: 1, w: 0.92 };
  if (/e/.test(v)) return { o: 0.5, w: 1 };
  if (/i|y/.test(v)) return { o: 0.32, w: 1.06 };
  if (/u/.test(v)) return { o: 0.62, w: 0.54 };
  return { o: 0.45, w: 0.84 };
}

// blink: a deterministic schedule per character, plus a slow glance so the eyes are never dead
function eyeState(c, t, expr) {
  const h = (c.id + 'b').split('').reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) % 100000, 7);
  const period = 2.4 + (h % 190) / 100;
  const ph = (t + (h % 100) / 37) % period;
  let blink = 0;
  if (ph < 0.16) blink = 1 - Math.abs(ph / 0.08 - 1);
  const gx = Math.sin(t * 0.55 + h * 0.01) * 0.55 + Math.sin(t * 1.7) * 0.12;
  const gy = Math.sin(t * 0.8 + h * 0.02) * 0.25;
  const lid = expr === 'sad' ? 0.32 : expr === 'angry' ? 0.16 : 0;
  return { blink, lid, gx, gy, wide: expr === 'excited' || expr === 'wonder' ? 1.16 : 1 };
}

// ---- the pose: angles in radians, 0 = hanging straight down, + turns toward +x
function poseOf(c, L, x0, x1, y, s, flip) {
  const age = Math.max(0, TT - L.t0);
  const dur = Math.max(0.2, L.t1 - L.t0);
  const prog = clamp(age / dur);
  const act = L.action || 'idle';
  const expr = L.emotion || 'neutral';
  const seed = (c.id.length * 37 + L.i * 11) % 97;
  POSE_SAMPLES.n++; POSE_SAMPLES.actions[act] = (POSE_SAMPLES.actions[act] || 0) + 1;
  const AN = animOf(act), SP = AN.spring || {};
  const lookDir = L.look || 0;
  // every spring action records itself, so the animation check can prove springs ran
  const spr = (t, f0 = 7, d0 = 0.52) => { SPRING_USED.add(act); return springAt(t, SP.freq ?? f0, SP.damp ?? d0); };
  const ease = (v) => EZ.io(clamp(v));
  const p = {
    x: x0, y, s, flip, lean: 0, bob: 0, squash: 1,
    aL: { a1: -0.14, a2: 0.22 }, aR: { a1: 0.14, a2: 0.22 },
    lL: { a1: 0.06, a2: 0.04 }, lR: { a1: -0.06, a2: 0.04 },
    headRot: 0, headX: 0, headY: 0, earL: 0, earR: 0, tail: 0,
    expr, mouth: { o: 0, w: 0.8 }, eyes: eyeState(c, TT, expr), look: 0,
  };
  const breathe = Math.sin(TT * 1.25 + seed) * 0.5 + 0.5;
  p.bob = breathe * 2.2;
  p.squash = 1 + 0.008 * Math.sin(TT * 1.25 + seed);

  if (act === 'walk' || act === 'run') {
    const speed = AN.speed ?? (act === 'run' ? 0.36 : 0.66);
    const ph = (age / speed) * TAU2;
    const amp = (AN.amp ?? (act === 'run' ? 0.9 : 0.55)) * (0.35 + 0.65 * ease(age / 0.28));
    const settle = 0.55 + 0.45 * ease((dur - age) / 0.22);
    p.x = lerp(x0, x1, ease(prog));
    // leg swing, knee bend and heel contact; the next step starts before the last one stops
    p.lL.a1 = Math.sin(ph) * amp;
    p.lR.a1 = -Math.sin(ph) * amp;
    p.lL.a2 = Math.max(0, -Math.sin(ph)) * 0.86;
    p.lR.a2 = Math.max(0, Math.sin(ph)) * 0.86;
    p.aL.a1 = -Math.sin(ph) * (act === 'run' ? 0.78 : 0.42) * settle - 0.05;
    p.aR.a1 = Math.sin(ph) * (act === 'run' ? 0.78 : 0.42) * settle + 0.05;
    p.aL.a2 = 0.25 + Math.max(0, Math.sin(ph - 0.45)) * 0.4;
    p.aR.a2 = 0.25 + Math.max(0, -Math.sin(ph - 0.45)) * 0.4;
    p.bob = Math.abs(Math.cos(ph)) * (act === 'run' ? 9 : 4.5) * (0.45 + 0.55 * settle) + breathe * 1.2;
    p.squash = 1 - (AN.contactSquash ?? (act === 'run' ? 0.04 : 0.025)) * Math.abs(Math.sin(ph)) * settle + 0.01 * Math.sin(ph * 2);
    p.lean = (act === 'run' ? 0.24 : 0.09) * ease(age / 0.3) * settle + Math.sin(ph) * 0.015;
    p.headRot = -p.lean * 0.65 + Math.sin(ph * 2 + 0.4) * 0.02;
    p.headY = -Math.abs(Math.cos(ph)) * (act === 'run' ? 3.2 : 1.6) * s;
    p.earL = Math.sin(ph - 0.9) * 0.17 - p.lean * 0.35;
    p.earR = Math.sin(ph - 1.2) * 0.17 - p.lean * 0.35;
    p.tail = Math.sin(ph - 0.5) * 0.26;
  } else if (act === 'talk') {
    const lip = lipTarget(L.i);
    const beat = Math.sin(age * (AN.speed ? 6.2 * AN.speed : 6.2) + seed * 0.3);
    const talking = lip.o > 0.08;
    p.aR.a1 = 0.62 + 0.34 * beat * (talking ? 1 : 0.4) + 0.08 * ease(age / 0.25);
    p.aR.a2 = 0.58 + 0.24 * Math.sin(age * 3.1 + 0.5);
    p.aL.a1 = -0.22 - 0.16 * (0.5 - 0.5 * Math.sin(age * 2.6 + 1.2)) * (talking ? 1 : 0.35);
    p.aL.a2 = 0.34 + 0.10 * Math.sin(age * 2.9);
    p.headRot = lookDir * 0.08 + Math.sin(age * 2.2 + seed * 0.2) * 0.045 + beat * 0.012 * lip.o;
    p.headY = -Math.abs(Math.sin(age * 2.2)) * 2.2 * s + beat * 1.2 * s * lip.o;
    p.lean = lookDir * 0.025 + Math.sin(age * 1.7) * 0.02;
    p.squash = 1 + 0.012 * beat * lip.o;
    p.bob = breathe * 2.2 + Math.abs(beat) * 1.4;
    p.earL = Math.sin(age * 2.2 - 0.7) * 0.055;
    p.earR = Math.sin(age * 2.2 - 1.0) * 0.055;
  } else if (act === 'listen') {
    // the listener nods, leans toward the speaker and reacts; a still listener would kill the scene
    const nod = 0.5 + 0.5 * Math.sin(age * 2.6 + seed * 0.7);
    p.headRot = lookDir * 0.10 + Math.sin(age * 1.9 + seed) * 0.03;
    p.headY = nod * 3.2 * s;
    p.bob = breathe * 2.6 + nod * 1.5;
    p.lean = lookDir * 0.025 + Math.sin(age * 1.1 + seed) * 0.02;
    p.look = lookDir * 0.55 + Math.sin(age * 0.7 + seed) * 0.15;
    p.aL.a1 = -0.16 - 0.05 * nod; p.aR.a1 = 0.16 + 0.05 * nod;
    p.aL.a2 = 0.24; p.aR.a2 = 0.24;
    p.earL = Math.sin(age * 1.5 + seed) * 0.04;
    p.earR = Math.sin(age * 1.5 + 0.6 + seed) * 0.04;
  } else if (act === 'reach') {
    const k = spr(age / 0.55, 9, 0.48), kc = clamp(k);
    p.aR.a1 = lerp(0.14, 1.95, k);
    p.aR.a2 = lerp(0.22, 0.1, kc);
    p.aL.a1 = -0.26 - 0.08 * kc; p.aL.a2 = 0.34 + 0.10 * kc;
    p.lean = 0.07 * kc; p.headRot = -0.06 * kc;
    p.headY = -2.4 * kc * s; p.bob += 1.5 * kc;
    p.earL = -0.05 * kc; p.earR = -0.03 * kc;
  } else if (act === 'wave') {
    const k = clamp(spr(age / 0.4, 8, 0.5));
    p.aR.a1 = lerp(0.14, 2.2, k);
    p.aR.a2 = lerp(0.22, 0.4, k) + Math.sin(TT * (AN.speed ?? 7)) * (AN.amp ?? 0.3) * k;
    p.headRot = lookDir * 0.05 + 0.035 * Math.sin(TT * 3.5) * k;
    p.lean = 0.03 * k;
    p.earL = Math.sin(TT * 4.2) * 0.04 * k;
  } else if (act === 'point') {
    const k = spr(age / 0.45, 10, 0.5), kc = clamp(k);
    p.aR.a1 = lerp(0.14, 1.55, k);
    p.aR.a2 = lerp(0.22, 0.0, kc);
    p.aL.a1 = -0.2; p.aL.a2 = 0.3;
    p.look = 0.55 * kc;
    p.headRot = lookDir * 0.05 + 0.05 * kc;
    p.lean = 0.04 * kc;
  } else if (act === 'hop') {
    const cyc = Math.max(0.35, AN.speed ?? 0.95), ph = (age % cyc) / cyc;
    const antic = ph < 0.18 ? ease(ph / 0.18) : 0;
    const air = ph >= 0.18 && ph < 0.82 ? Math.sin((ph - 0.18) / 0.64 * Math.PI) : 0;
    const land = ph >= 0.82 ? Math.sin((ph - 0.82) / 0.18 * Math.PI) : 0;
    p.y -= air * (AN.amp ?? 52) * s;
    p.squash = 1 - antic * 0.06 + air * 0.05 - land * 0.08;
    p.lL.a2 = 0.4 * air + 0.15 * antic; p.lR.a2 = 0.4 * air + 0.15 * antic;
    p.aL.a1 = -0.45 - air * 0.45 - antic * 0.1; p.aR.a1 = 0.45 + air * 0.45 + antic * 0.1;
    p.earL = -air * 0.16 + land * 0.08; p.earR = -air * 0.16 + land * 0.08;
    p.tail = air * 0.2;
  } else if (act === 'fall') {
    const k = clamp(spr(prog, 6, 0.55));
    p.y -= (1 - k) * 90 * s;
    p.lean = 0.12 * (1 - k);
    p.lL.a2 = 0.55 * (1 - k); p.lR.a2 = 0.4 * (1 - k);
    p.aL.a1 = -1.05 * (1 - k) - 0.15; p.aR.a1 = 1.05 * (1 - k) + 0.15;
    p.earL = -0.2 * (1 - k); p.earR = -0.15 * (1 - k);
  } else if (act === 'rise') {
    const k = clamp(spr(prog, 7, 0.58));
    p.y += (1 - k) * 44 * s;
    p.aR.a1 = lerp(0.1, 2.0, k);
    p.aR.a2 = 0.1;
    p.headRot = -0.14 * k;
    p.earL = 0.08 * k;
  } else if (act === 'hug') {
    const k = spr(age / 0.6, 8, 0.55);
    p.aL.a1 = lerp(-0.14, -1.3, k); p.aR.a1 = lerp(0.14, 1.3, k);
    p.aL.a2 = 0.75 * clamp(k); p.aR.a2 = 0.75 * clamp(k);
    p.lean = 0.06 * clamp(k);
    p.headRot = 0.04 * clamp(k);
  } else if (act === 'look') {
    const k = clamp(spr(age / 0.5, 7, 0.55));
    p.look = 0.6 * k;
    p.headRot = lookDir * 0.08 + 0.11 * k;
    p.headX = 0.06 * k;
    p.aL.a1 = -0.18; p.aR.a1 = 0.18;
    p.earL = Math.sin(TT * 2 + seed) * 0.04 * k;
  } else {
    // idle life: weight shift, breath, gaze drift, ear twitch, small counter-sway arms
    const shift = Math.sin(TT * 0.42 + seed);
    const sway = Math.sin(TT * 0.9 + seed);
    const twitch = Math.max(0, Math.sin(TT * 0.9 + seed * 1.7) - 0.95) / 0.05;
    p.x = x0 + shift * 3.2 * s;
    p.bob = breathe * 2.4 + Math.abs(shift) * 1.2;
    p.squash = 1 + 0.010 * Math.sin(TT * 1.25 + seed) + 0.006 * shift;
    p.lean = sway * 0.045 + shift * 0.012;
    p.headRot = Math.sin(TT * 0.82 - 0.5 + seed) * 0.035 + shift * 0.018;
    p.headX = shift * 1.4 * s; p.headY = -Math.abs(shift) * 1.2 * s;
    p.aL.a1 = -0.15 - Math.abs(sway) * 0.16 + shift * 0.025;
    p.aR.a1 = 0.15 + Math.abs(sway) * 0.16 - shift * 0.025;
    p.aL.a2 = 0.22 + 0.03 * shift; p.aR.a2 = 0.22 - 0.03 * shift;
    p.lL.a1 = 0.05 + shift * 0.015; p.lR.a1 = -0.05 + shift * 0.015;
    p.look = lookDir * 0.3 + Math.sin(TT * 0.38 + seed) * 0.32;
    p.earL = Math.sin(TT * 1.4 + seed) * 0.055 - twitch * 0.18;
    p.earR = Math.sin(TT * 1.4 + 0.7 + seed) * 0.055 + twitch * 0.12;
    p.tail = Math.sin(TT * 1.1 + seed) * 0.16;
  }
  // acting: the same action leans and settles differently by emotion
  const emo = {
    sad: { lean: -0.045, head: 0.05, arm: 0.05, bob: 0.65 },
    angry: { lean: 0.035, head: -0.035, arm: -0.04, bob: 1.1 },
    excited: { lean: 0.02, head: -0.02, arm: -0.06, bob: 1.35 },
    wonder: { lean: 0.01, head: -0.05, arm: -0.05, bob: 1.15 },
    happy: { lean: 0.015, head: -0.015, arm: -0.03, bob: 1.2 },
    soft: { lean: 0.0, head: 0.015, arm: 0.02, bob: 0.85 },
  }[expr] || {};
  p.lean += emo.lean || 0; p.headRot += emo.head || 0;
  p.aL.a1 -= emo.arm || 0; p.aR.a1 += emo.arm || 0;
  p.bob *= emo.bob || 1;
  // only the speaker's mouth follows the voice; a listener reacts with its face and body
  if (act === 'talk') {
    const lip = lipTarget(L.i);
    p.mouth.o = lip.o * clamp(age / 0.16);
    p.mouth.w = lip.w;
    if (p.mouth.o > 0.55) p.headY -= 2.4 * s;
  }
  return p;
}

// ---- geometry in absolute units (H is already scaled), so proportions are explicit
const jp = (o, a, len) => [o[0] + Math.sin(a) * len, o[1] + Math.cos(a) * len];
function limb(o, a1, l1, a2, l2, w, color, key) {
  const a = jp(o, a1, l1), b = jp(a, a1 + a2, l2);
  cut(capsulePts(o[0], o[1], a[0], a[1], w), color, { key: key + 'u', shadow: false, tear: 0.55, grain: 0.45, shade: false });
  cut(capsulePts(a[0], a[1], b[0], b[1], w * 0.92), color, { key: key + 'f', shadow: false, tear: 0.55, grain: 0.45, shade: false });
  return { a, b };
}

// ------------------------------- face -------------------------------
// big paper eyes that blink, a brow angle for the emotion, a mouth whose height is the viseme
function drawFace(c, p, R, key, opt = {}) {
  const u = U(), s = p.s, e = p.eyes;
  const wide = opt.wide || 1;
  const ex = R * (opt.eyeGap || 0.4), ey = R * (opt.eyeY ?? -0.06);
  const er = R * (opt.eyeR || 0.29) * e.wide * wide;
  const bx = p.look * R * 0.16 + e.gx * R * 0.07;
  const by = e.gy * R * 0.06;
  for (const sx of [-1, 1]) {
    const px = sx * ex;
    if (e.blink + e.lid > 0.78) {
      // closed: a soft lash line, slightly curved
      ctx.strokeStyle = PAL.ink; ctx.lineWidth = Math.max(2, 3.4 * u * s); ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(px, ey, er * 0.9, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
    } else {
      ctx.fillStyle = '#fffdf6';
      ctx.beginPath(); ctx.ellipse(px, ey, er, er * (1 - (e.blink + e.lid) * 0.55), 0, 0, TAU); ctx.fill();
      const pr = er * 0.52;
      ctx.fillStyle = p.expr === 'soft' || p.expr === 'sad' ? '#3b2a24' : PAL.ink;
      ctx.beginPath(); ctx.arc(px + bx, ey + by, pr, 0, TAU); ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(px + bx + pr * 0.32, ey + by - pr * 0.38, pr * 0.36, 0, TAU); ctx.fill();
      // lid shadow along the top, so the eye reads as paper on paper
      ctx.fillStyle = 'rgba(60,40,30,0.10)';
      ctx.beginPath(); ctx.ellipse(px, ey - er * 0.55, er * 0.98, er * 0.34, 0, 0, TAU); ctx.fill();
    }
    // brow: a short stroke whose tilt is the emotion
    const tilt = p.expr === 'angry' ? -0.34 : p.expr === 'sad' ? 0.3 : p.expr === 'excited' || p.expr === 'wonder' ? -0.2 : 0.06;
    if (opt.brows !== false) {
      ctx.save(); ctx.translate(sx * ex, ey - er * 1.28); ctx.rotate(sx * tilt);
      const bw = opt.browW ?? 1;
      ctx.strokeStyle = shade((c.look && c.look.hair) || '#3a2a24', 0.28); ctx.lineWidth = Math.max(1.2, 2.2 * u * s * bw); ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-er * 0.66 * bw, 0); ctx.lineTo(er * 0.66 * bw, 0); ctx.stroke();
      ctx.restore();
    }
  }
  // muzzle (rabbit, fox) or a small nose line (human)
  const my = R * (opt.mouthY ?? 0.5);
  if (opt.muzzle) {
    const ms = opt.muzzleScale || 1;
    cut(ellipsePts(0, my - R * 0.12, R * 0.42 * ms, R * 0.26 * ms, 0, 14), '#fffaf0', { key: key + 'mz', shadow: false, tear: 0.6, grain: 0.4, shade: false });
    cut([[0, my - R * 0.24], [-R * 0.1, my - R * 0.36], [R * 0.1, my - R * 0.36]], opt.nose || PAL.pink, { key: key + 'nose', shadow: false, tear: 0.3, grain: 0.3, shade: false });
  }
  const o = clamp(p.mouth.o), mw = R * (opt.mouthW ?? 0.24) * p.mouth.w;
  if (o < 0.08) {
    ctx.strokeStyle = PAL.ink; ctx.lineWidth = Math.max(1.8, 3 * u * s); ctx.lineCap = 'round';
    const smile = p.expr === 'sad' ? -0.55 : p.expr === 'angry' ? -0.1 : p.expr === 'neutral' ? 0.2 : 0.55;
    ctx.beginPath(); ctx.arc(0, my - R * 0.12, mw, 0.12 * Math.PI, (0.12 + 0.76 * smile) * Math.PI); ctx.stroke();
  } else {
    ctx.fillStyle = '#8b4038';
    ctx.beginPath(); ctx.ellipse(0, my + R * 0.18, mw * (0.6 + 0.25 * o), R * 0.03 + o * R * 0.1, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#d98d86';
    ctx.beginPath(); ctx.ellipse(0, my + R * 0.18 + o * R * 0.06, mw * 0.48, o * R * 0.055, 0, 0, TAU); ctx.fill();
  }
  if (['soft', 'wonder', 'excited', 'happy'].includes(p.expr)) {
    ctx.fillStyle = 'rgba(240,110,120,0.30)';
    for (const sx of [-1, 1]) { ctx.beginPath(); ctx.ellipse(sx * R * 0.62, R * 0.24, R * 0.17, R * 0.1, 0, 0, TAU); ctx.fill(); }
  }
}

// ------------------------------ human ------------------------------
//  A five-head paper figure: a tunic with a collar, hem and belt; arms hung from separate shoulder
//  joints so they read outside the silhouette; booted legs on separate hip joints so a stance has two
//  legs; and a head set into the collar instead of floating above it.
function drawHuman(c, p, key) {
  const s = p.s * p.squash, L = c.look, u = U();
  const H = CHAR_H * s * u;
  const lean = p.lean + p.headRot * 0.25;
  const hip = [p.x, p.y - H * 0.40];
  const shoulder = jp(hip, Math.PI - lean, H * 0.34);
  const headR = H * 0.098;
  const head = [shoulder[0] + Math.sin(lean) * H * 0.05 + p.headX, shoulder[1] - Math.cos(lean) * H * 0.05 - headR * 1.0 + p.headY];
  const dark = shade(L.top, -0.14), boot = shade(L.bottom, -0.34);
  ctx.fillStyle = 'rgba(30,20,12,0.20)';
  ctx.beginPath(); ctx.ellipse(p.x, p.y + 5 * u, H * 0.17, H * 0.033, 0, 0, TAU); ctx.fill();
  // shoulder and hip joints, one per limb, so the two sides never collapse onto each other
  const shL = [shoulder[0] - H * 0.098, shoulder[1] + H * 0.012];
  const shR = [shoulder[0] + H * 0.098, shoulder[1] + H * 0.012];
  const hipL = [hip[0] - H * 0.048, hip[1]], hipR = [hip[0] + H * 0.048, hip[1]];
  // far arm and far leg first, so the body casts over them
  const farArm = limb(shL, -(0.42 + p.aL.a1) - lean * 0.35, H * 0.155, p.aL.a2, H * 0.145, H * 0.05, dark, key + 'aR');
  cut(ellipsePts(farArm.b[0], farArm.b[1] + H * 0.012, H * 0.031, H * 0.029, 0, 12), shade(L.skin, -0.07), { key: key + 'hR', sb: 3, tear: 0.6, grain: 0.4 });
  const farLeg = limb(hipL, -(0.08 + p.lR.a1) - lean * 0.35, H * 0.21, -p.lR.a2, H * 0.19, H * 0.062, shade(L.bottom, -0.1), key + 'lR');
  cut(rect(farLeg.b[0] - H * 0.03, farLeg.b[1] - H * 0.008, H * 0.095, H * 0.044, 4), boot, { key: key + 'shR', tear: 0.5, grain: 0.4 });
  // torso: a tunic, wider at the shoulders, with a collar, a belt and a hem band
  const sw = H * 0.118, hw = H * 0.105;
  cut([
    [shoulder[0] - sw, shoulder[1] + H * 0.004], [shoulder[0] - sw * 0.5, shoulder[1] - H * 0.012],
    [shoulder[0] + sw * 0.5, shoulder[1] - H * 0.012], [shoulder[0] + sw, shoulder[1] + H * 0.004],
    [hip[0] + hw, hip[1] + H * 0.035], [hip[0] - hw, hip[1] + H * 0.035],
  ], L.top, { key: key + 'torso', tear: 1.6, ...lit(7), pat: pat.stripes('rgba(255,255,255,0.10)', 5, 26, -0.5) });
  cut(rect(hip[0] - hw, hip[1] + H * 0.004, hw * 2, H * 0.032, 3), dark, { key: key + 'hem', shadow: false, tear: 0.6, grain: 0.4, shade: false });
  cut([[shoulder[0] - H * 0.042, shoulder[1] + H * 0.002], [shoulder[0] + H * 0.042, shoulder[1] + H * 0.002], [shoulder[0], shoulder[1] + H * 0.075]], L.accent, { key: key + 'collar', shadow: false, tear: 0.5, grain: 0.35, shade: false });
  for (const sx of [-1, 1]) cut(ellipsePts(shoulder[0] + sx * sw * 0.86, shoulder[1] + H * 0.026, H * 0.044, H * 0.04, 0, 12), dark, { key: key + 'slv' + sx, shadow: false, tear: 0.5, grain: 0.4, shade: false });
  cut(rect(hip[0] - hw * 0.98, hip[1] - H * 0.032, hw * 1.96, H * 0.03, 2), L.accent, { key: key + 'belt', shadow: false, tear: 0.5, grain: 0.4, shade: false });
  // near leg over the tunic
  const nearLeg = limb(hipR, 0.08 + p.lL.a1 - lean * 0.35, H * 0.21, -p.lL.a2, H * 0.19, H * 0.066, L.bottom, key + 'lL');
  cut(rect(nearLeg.b[0] - H * 0.03, nearLeg.b[1] - H * 0.008, H * 0.098, H * 0.046, 4), shade(boot, 0.07), { key: key + 'shL', tear: 0.5, grain: 0.4 });
  // neck, set into the collar
  cut(rect(head[0] - H * 0.028, head[1] + headR * 0.5, H * 0.056, H * 0.12, 4), shade(L.skin, -0.06), { key: key + 'neck', shadow: false, tear: 0.5, grain: 0.4, shade: false });
  // head
  ctx.save(); ctx.translate(head[0], head[1]); ctx.rotate(lean + p.headRot * 0.6);
  cut(ellipsePts(0, 0, headR, headR * 1.05, 0, 24), L.skin, { key: key + 'head', tear: 0.9, ...lit(7) });
  for (const sx of [-1, 1]) cut(ellipsePts(sx * headR * 0.99, headR * 0.06, headR * 0.17, headR * 0.22, 0, 10), shade(L.skin, -0.05), { key: key + 'ear' + sx, shadow: false, tear: 0.5, grain: 0.4, shade: false });
  // hair: a cap and a fringe, different per character
  const hh = (c.id.length * 7) % 3;
  cut([[-headR * 1.04, -headR * 0.12], [-headR * 0.98, -headR * 0.95], [-headR * 0.3, -headR * 1.15], [headR * 0.32, -headR * 1.13], [headR * 1.03, -headR * 0.86], [headR * 1.02, -headR * 0.18], [headR * 0.62, -headR * 0.42], [headR * 0.05, -headR * 0.6], [-headR * 0.45, -headR * 0.52]], L.hair, { key: key + 'hair', tear: 1.0, sb: 4 });
  if (hh === 0) cut(ellipsePts(-headR * 0.9, headR * 0.24, headR * 0.26, headR * 0.42, 0.14, 12), L.hair, { key: key + 'h1', sb: 3, tear: 0.7 });
  if (hh === 1) cut(ellipsePts(headR * 0.92, -headR * 0.02, headR * 0.28, headR * 0.46, -0.12, 12), L.hair, { key: key + 'h2', sb: 3, tear: 0.7 });
  cut(ellipsePts(headR * 0.06, headR * 0.19, headR * 0.1, headR * 0.085, 0, 10), shade(L.skin, -0.13), { key: key + 'nose', shadow: false, tear: 0.3, grain: 0.3, shade: false });
  drawFace(c, p, headR, key, { eyeY: 0.05, eyeR: 0.25, eyeGap: 0.36, mouthY: 0.48, mouthW: 0.2, browW: 0.72 });
  if (c.hat === 'hat') {
    cut(rect(-headR * 1.14, -headR * 1.18, headR * 2.28, headR * 0.2, 3), L.accent, { key: key + 'brim', tear: 0.7, sb: 4 });
    cut(rect(-headR * 0.6, -headR * 1.62, headR * 1.2, headR * 0.48, 4), L.accent, { key: key + 'crown', tear: 0.7, sb: 4 });
  }
  if (c.hat === 'scarf') {
    cut(rect(-headR * 0.86, headR * 0.66, headR * 1.72, headR * 0.3, 4), L.accent, { key: key + 'scarf', tear: 0.7, sb: 3 });
    cut(rect(headR * 0.3, headR * 0.8, headR * 0.28, headR * 0.55, 3), L.accent, { key: key + 'scarf2', tear: 0.6, sb: 3 });
  }
  ctx.restore();
  // near arm last, over the tunic, with a mitten hand: the gesturing arm in every pose
  const nearArm = limb(shR, 0.30 + p.aR.a1 - lean * 0.35, H * 0.155, p.aR.a2, H * 0.145, H * 0.052, L.top, key + 'aL');
  cut(ellipsePts(nearArm.b[0], nearArm.b[1] + H * 0.012, H * 0.033, H * 0.031, 0, 12), L.skin, { key: key + 'hL', sb: 3, tear: 0.6, grain: 0.4 });
}

// ------------------------------ rabbit ------------------------------
function drawRabbit(c, p, key) {
  const s = p.s * p.squash, L = c.look, u = U(), P = c.palette || {}, RG = rigOf('rabbit');
  const H = CHAR_H * s * u;
  const lean = p.lean + p.headRot * 0.2;
  const legs = H * 0.22 * (RG.legs || 1);
  const bodyRY = H * 0.27 * (RG.body || 1), bodyRX = H * 0.21 * (RG.body || 1);
  const hip = [p.x, p.y - legs];
  const bc = [hip[0], hip[1] - bodyRY * 0.55];
  const headR = H * 0.2 * (RG.head || 1);
  const fur = P.fur || '#f7efe0', furD = P.furDark || '#efe3d1', earIn = P.ear || '#f3b7b0';
  const head = [bc[0] + Math.sin(lean) * H * 0.05 + p.headX, bc[1] - bodyRY * 0.74 - headR * 0.52 + p.headY];
  ctx.fillStyle = 'rgba(30,20,12,0.20)';
  ctx.beginPath(); ctx.ellipse(p.x, p.y + 5 * u, H * 0.2, H * 0.035, 0, 0, TAU); ctx.fill();
  // the far leg and foot, behind the body
  const farLeg = p.lR, fa = farLeg.a1 - lean * 0.3, fk = jp(hip, fa, legs * 0.55), ff = jp(fk, fa + farLeg.a2, legs * 0.45);
  cut(capsulePts(hip[0] - bodyRX * 0.35, hip[1], fk[0], fk[1], H * 0.085), '#e8ddc9', { key: key + 'legR', shadow: false, tear: 0.6, grain: 0.5, shade: false });
  cut(rot(ellipsePts(ff[0] + H * 0.03, ff[1] - H * 0.01, H * 0.1, H * 0.045, 0, 16), ff[0] + H * 0.03, ff[1], 0.05), '#efe5d4', { key: key + 'footR', sb: 4, tear: 0.8, grain: 0.5 });
  // body: a pear, belly patch, tail
  cut(ellipsePts(bc[0], bc[1], bodyRX, bodyRY, lean * 0.4, 26), fur, { key: key + 'body', tear: 1.4, ...lit(8), grain: 0.6 });
  cut(ellipsePts(bc[0] + bodyRX * 0.08, bc[1] + bodyRY * 0.12, bodyRX * 0.6, bodyRY * 0.6, 0, 20), furD, { key: key + 'belly', shadow: false, tear: 1, grain: 0.5 });
  // near foot in front of the belly, planted on the stage line: the rabbit stands
  const nl = p.lL, na = nl.a1 - lean * 0.3, nk = jp(hip, na, legs * 0.55), nf = jp(nk, na + nl.a2, legs * 0.45);
  cut(rot(ellipsePts(nf[0] + H * 0.055, nf[1] - H * 0.005, H * 0.115, H * 0.05, 0, 16), nf[0] + H * 0.055, nf[1], -0.04), '#fffaf0', { key: key + 'footL', sb: 5, tear: 0.8, grain: 0.5 });
  cut(ellipsePts(bc[0] - bodyRX * 0.98, bc[1] + bodyRY * 0.18, H * 0.05, H * 0.05, 0, 12), '#fffaf0', { key: key + 'tail', sb: 4, tear: 0.9 });
  // short arms at the sides of the upper body, so the paws are visible
  for (const [k, arm, col] of [['R', p.aR, '#f2e8d7'], ['L', p.aL, '#fbf5e8']]) {
    const side = k === 'L' ? 1 : -1;
    const sh = [bc[0] + side * bodyRX * 0.82, bc[1] - bodyRY * 0.18];
    const a = (arm.a1 + side * 0.2) - lean * 0.3, elbow = jp(sh, a, H * 0.115), hand = jp(elbow, a + arm.a2, H * 0.1);
    cut(capsulePts(sh[0], sh[1], elbow[0], elbow[1], H * 0.055), col, { key: key + 'arm' + k, shadow: false, tear: 0.5, grain: 0.45, shade: false });
    cut(capsulePts(elbow[0], elbow[1], hand[0], hand[1], H * 0.05), col, { key: key + 'armf' + k, sb: 3, tear: 0.5, grain: 0.45 });
    cut(ellipsePts(hand[0], hand[1], H * 0.036, H * 0.036, 0, 10), '#fffaf0', { key: key + 'paw' + k, sb: 3, tear: 0.5, grain: 0.4 });
  }
  // head
  ctx.save(); ctx.translate(head[0], head[1]); ctx.rotate(lean + p.headRot * 0.7);
  // ears behind the head
  for (const [k, base, wag] of [[0, -0.3, p.earL], [1, 0.22, p.earR]]) {
    const a = base + wag, len = H * (0.42 + (k ? -0.03 : 0));
    const ex = Math.sin(a) * len * 0.52, ey = -Math.cos(a) * len * 0.52;
    cut(rot(ellipsePts(ex, ey, headR * 0.26, len * 0.5, 0, 18), ex, ey, a), '#f7efe0', { key: key + 'ear' + k, tear: 1, sb: 5, grain: 0.5 });
    cut(rot(ellipsePts(ex, ey, headR * 0.13, len * 0.36, 0, 14), ex, ey, a), earIn, { key: key + 'ein' + k, shadow: false, tear: 0.6, grain: 0.35, shade: false });
  }
  cut(ellipsePts(0, 0, headR * 1.02, headR, 0, 26), fur, { key: key + 'head', tear: 1.1, ...lit(7) });
  drawFace(c, p, headR, key, { muzzle: true, eyeGap: 0.42, eyeY: -0.08, eyeR: 0.27, mouthY: 0.42, mouthW: 0.2, nose: P.nose });
  ctx.restore();
}

// ------------------------------- bird -------------------------------
function drawBird(c, p, key) {
  const s = p.s * p.squash, L = c.look || {}, u = U(), P = c.palette || {};
  const S = {
    top: P.plume || L.top || '#6f8fd0', under: P.under || '#f6e7c8',
    beak: P.beak || '#f0a24a', crest: P.crest || L.accent || '#ec7a4f',
  };
  const H = CHAR_H * s * u;
  const bodyRY = H * 0.2, bodyRX = H * 0.16;
  const hip = [p.x, p.y - H * 0.12 - bodyRY * 0.8];
  const headR = H * 0.12;
  const head = [hip[0] + Math.sin(p.lean) * H * 0.04 + p.headX, hip[1] - bodyRY * 0.9 - headR * 0.6 + p.headY];
  ctx.fillStyle = 'rgba(30,20,12,0.18)';
  ctx.beginPath(); ctx.ellipse(p.x, p.y + 4 * u, H * 0.14, H * 0.028, 0, 0, TAU); ctx.fill();
  // legs
  for (const leg of [p.lR, p.lL]) {
    const knee = jp(hip, leg.a1, H * 0.09), foot = jp(knee, leg.a1 + leg.a2, H * 0.07);
    ctx.strokeStyle = '#9a6f3a'; ctx.lineWidth = Math.max(2, H * 0.018); ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(hip[0], hip[1] + bodyRY * 0.5); ctx.lineTo(knee[0], knee[1]); ctx.lineTo(foot[0], foot[1] + H * 0.01); ctx.stroke();
  }
  // tail
  cut(rot([[hip[0] - bodyRX * 0.4, hip[1] + bodyRY * 0.2], [hip[0] - bodyRX * 1.9, hip[1] - bodyRY * 0.3], [hip[0] - bodyRX * 1.95, hip[1] + bodyRY * 0.05], [hip[0] - bodyRX * 0.9, hip[1] + bodyRY * 0.55]], hip[0], hip[1], 0.15), S.top, { key: key + 'tail', sb: 4, tear: 0.9 });
  // body
  cut(ellipsePts(hip[0], hip[1], bodyRX, bodyRY, 0, 24), S.top, { key: key + 'body', tear: 1.2, ...lit(7), pat: pat.stripes('rgba(255,255,255,0.12)', 4, 18, -0.7) });
  cut(ellipsePts(hip[0] + bodyRX * 0.1, hip[1] + bodyRY * 0.2, bodyRX * 0.55, bodyRY * 0.55, 0, 18), S.under, { key: key + 'belly', shadow: false, tear: 0.9, grain: 0.4 });
  // wings follow the arms
  for (const [k, arm, col] of [['R', p.aR, shade(S.top, -0.12)], ['L', p.aL, S.top]]) {
    const a = (arm.a1 + (k === 'L' ? 0.5 : -0.5)) - p.lean * 0.3, tip = jp([hip[0], hip[1] - bodyRY * 0.2], a, H * 0.155);
    cut(rot(ellipsePts(tip[0], tip[1], H * 0.095, H * 0.042, 0, 16), tip[0], tip[1], arm.a1 * 0.6), col, { key: key + 'w' + k, sb: 4, tear: 0.9, grain: 0.45 });
  }
  // head
  ctx.save(); ctx.translate(head[0], head[1]); ctx.rotate(p.lean + p.headRot * 0.5);
  cut(ellipsePts(0, 0, headR, headR * 0.97, 0, 24), S.top, { key: key + 'head', tear: 1, ...lit(6) });
  // crest feathers
  cut([[-headR * 0.3, -headR * 0.9], [-headR * 0.1, -headR * 1.55], [headR * 0.1, -headR * 0.95]], S.crest, { key: key + 'crest', sb: 3, tear: 0.7 });
  const mo = p.mouth.o;
  cut([[headR * 0.72, -headR * 0.02], [headR * 1.7, headR * 0.22], [headR * 0.72, headR * 0.42]], S.beak, { key: key + 'beak', sb: 3, tear: 0.6, grain: 0.45 });
  if (mo > 0.12) cut([[headR * 0.7, headR * 0.3], [headR * 1.32, headR * 0.34 + mo * headR * 0.45], [headR * 0.72, headR * 0.62 + mo * headR * 0.35]], '#d97f3a', { key: key + 'beak2', sb: 2, tear: 0.5, grain: 0.4 });
  drawFace(c, p, headR * 0.86, key, { eyeGap: 0.46, eyeY: -0.02, eyeR: 0.3, mouthY: 0.5, mouthW: 0.1, wide: 0.9 });
  ctx.restore();
}

// the star is a character, not the house spark: a golden paper star that floats, glows and has a face
function drawStarChar(c, p, key) {
  const s = p.s * p.squash, u = U();
  const R = CHAR_H * s * u * 0.52;
  const x = p.x + Math.sin(TT * 0.9 + p.x * 0.01) * R * 0.04;
  const y = p.y - R * 1.25 + Math.sin(TT * 1.4 + p.x * 0.013) * R * 0.06;
  const gold = (c.palette && c.palette.gold) || '#ffd15e';
  bloom(x, y, R * 1.5, 0.16);
  const P = [];
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + i / 10 * TAU + Math.sin(TT * 1.1 + p.x) * 0.02, rr = i % 2 ? R * 0.46 : R;
    P.push([x + Math.cos(a) * rr, y + Math.sin(a) * rr]);
  }
  cut(P, gold, { key: key + 'star', tear: 1.1, ...lit(6), grain: 0.5 });
  cut(ellipsePts(x, y, R * 0.5, R * 0.5, 0, 20), shade(gold, 0.28), { key: key + 'core', shadow: false, tear: 0.8, grain: 0.4, shade: false });
  drawFace(c, p, R * 0.42, key + 'f', { eyeGap: 0.42, eyeY: -0.02, eyeR: 0.3, mouthY: 0.46, mouthW: 0.22 });
  // four paper sparkles around it, so it reads as light even on a still frame
  for (let i = 0; i < 4; i++) {
    const a = TT * 0.6 + i / 4 * TAU, rr = R * (1.3 + 0.08 * Math.sin(TT * 2 + i));
    sparkle(x + Math.cos(a) * rr, y + Math.sin(a) * rr, R * 0.08 * (0.7 + 0.3 * Math.sin(TT * 2.4 + i)), 'rgba(255,246,200,0.75)');
  }
}

// ------------------------------- fox --------------------------------
// a fox is a rabbit's stance with a pointed muzzle, tall triangular ears and a heavy brush of a tail
function drawFox(c, p, key) {
  const s = p.s * p.squash, u = U(), P = c.palette || {}, RG = rigOf('fox');
  const H = CHAR_H * s * u;
  const lean = p.lean + p.headRot * 0.2;
  const legs = H * 0.2 * (RG.legs || 1);
  const bodyRY = H * 0.3, bodyRX = H * 0.2;
  const hip = [p.x, p.y - legs];
  const bc = [hip[0], hip[1] - bodyRY * 0.55];
  const headR = H * 0.135 * (RG.head || 1);
  const fur = P.fur || '#e0864a', furD = P.furDark || '#c26b36', cream = P.cream || '#fff1dc';
  const furArm = shade(fur, -0.13);
  ctx.fillStyle = 'rgba(30,20,12,0.20)';
  ctx.beginPath(); ctx.ellipse(p.x, p.y + 5 * u, H * 0.2, H * 0.036, 0, 0, TAU); ctx.fill();
  // a far foot behind, then the brush: two heavy cutouts sweeping up and back, cream dipped
  cut(rot(ellipsePts(p.x - H * 0.05, p.y - H * 0.012, H * 0.085, H * 0.04, 0, 14), p.x - H * 0.05, p.y, -0.04), furD, { key: key + 'footR', sb: 4, tear: 0.6, grain: 0.4 });
  const tw = Math.sin(TT * 1.2 + p.x * 0.01) * 0.06;
  // the brush starts behind the hip and curls up beside the body, so it reads as a tail
  // rather than a third leg at hip height; the pale tip is a patch on the brush
  // away from the partner: flip mirrors the puppet, so the local -x side is always the outboard side
  const ta = -2.25 + tw;
  const base = [bc[0] - bodyRX * 0.5, bc[1] + bodyRY * 0.6];
  const t1 = [base[0] - H * 0.045, base[1] - H * 0.03];
  const t2 = [base[0] - H * 0.11, base[1] - H * 0.145];
  const t3 = [t2[0] - H * 0.055, t2[1] - H * 0.1];
  cut(rot(ellipsePts(t1[0], t1[1], H * 0.1, H * 0.088, 0, 18), t1[0], t1[1], ta), fur, { key: key + 'tail', sb: 5, tear: 1, grain: 0.5 });
  cut(rot(ellipsePts(t2[0], t2[1], H * 0.1, H * 0.085, 0, 16), t2[0], t2[1], ta), fur, { key: key + 'tail2', sb: 4, tear: 0.9, grain: 0.5 });
  cut(rot(ellipsePts(t3[0], t3[1], H * 0.078, H * 0.068, 0, 14), t3[0], t3[1], ta), furD, { key: key + 'tailtip', sb: 3, tear: 0.7, grain: 0.5 });
  // far arm behind the body, so the near arm can read against it
  for (const [k, arm, col] of [['R', p.aR, furArm]]) {
    const side = -1;
    const sh = [bc[0] + side * bodyRX * 1.02, bc[1] - bodyRY * 0.08];
    const a = (arm.a1 + side * 0.42) - lean * 0.4, elbow = jp(sh, a, H * 0.095), hand = jp(elbow, a + arm.a2, H * 0.085);
    cut(capsulePts(sh[0], sh[1], elbow[0], elbow[1], H * 0.05), col, { key: key + 'armR', shadow: false, tear: 0.5, grain: 0.4, shade: false });
    cut(capsulePts(elbow[0], elbow[1], hand[0], hand[1], H * 0.05), col, { key: key + 'armfR', sb: 3, tear: 0.5, grain: 0.4 });
    cut(ellipsePts(hand[0], hand[1], H * 0.036, H * 0.034, 0, 10), cream, { key: key + 'pawR', sb: 3, tear: 0.5, grain: 0.4 });
  }
  // far leg behind the body
  const fa = p.lR.a1 - lean * 0.3, fk = jp(hip, fa, legs * 0.55), ff = jp(fk, fa + p.lR.a2, legs * 0.45);
  cut(capsulePts(hip[0] - H * 0.02, hip[1], fk[0], fk[1], H * 0.075), furD, { key: key + 'legR', shadow: false, tear: 0.5, grain: 0.4, shade: false });
  cut(rot(ellipsePts(ff[0] + H * 0.03, ff[1], H * 0.08, H * 0.038, 0, 14), ff[0] + H * 0.03, ff[1], 0.03), furD, { key: key + 'footR2', sb: 3, tear: 0.5, grain: 0.4 });
  // body and chest
  cut(ellipsePts(bc[0], bc[1], bodyRX, bodyRY, lean * 0.4, 24), fur, { key: key + 'body', tear: 1.3, ...lit(8), grain: 0.6 });
  cut(ellipsePts(bc[0] + bodyRX * 0.03, bc[1] + bodyRY * 0.2, bodyRX * 0.5, bodyRY * 0.52, 0, 18), cream, { key: key + 'chest', shadow: false, tear: 1, grain: 0.5 });
  // the near leg comes down in front of the belly, so a run has visible legs, then the foot
  const nl = p.lL, na = nl.a1 - lean * 0.3, nk = jp(hip, na, legs * 0.55), nf = jp(nk, na + nl.a2, legs * 0.45);
  cut(capsulePts(hip[0] + H * 0.02, hip[1], nk[0], nk[1], H * 0.075), furD, { key: key + 'legL', sb: 3, tear: 0.6, grain: 0.45 });
  cut(rot(ellipsePts(nf[0] + H * 0.04, nf[1] - H * 0.01, H * 0.095, H * 0.045, 0, 16), nf[0] + H * 0.04, nf[1], 0.03), cream, { key: key + 'footL', sb: 5, tear: 0.8, grain: 0.5 });
  // near arm in front, darker than the body so a resting arm still reads, with a cream mitten
  for (const [k, arm] of [['L', p.aL]]) {
    const side = 1;
    const sh = [bc[0] + side * bodyRX * 1.02, bc[1] - bodyRY * 0.08];
    const a = (arm.a1 + side * 0.42) - lean * 0.4, elbow = jp(sh, a, H * 0.095), hand = jp(elbow, a + arm.a2, H * 0.085);
    cut(capsulePts(sh[0], sh[1], elbow[0], elbow[1], H * 0.05), furArm, { key: key + 'armL', shadow: false, tear: 0.5, grain: 0.4, shade: false });
    cut(capsulePts(elbow[0], elbow[1], hand[0], hand[1], H * 0.05), furArm, { key: key + 'armfL', sb: 3, tear: 0.5, grain: 0.4 });
    cut(ellipsePts(hand[0], hand[1], H * 0.036, H * 0.034, 0, 10), cream, { key: key + 'pawL', sb: 3, tear: 0.5, grain: 0.4 });
  }
  // head: wide pointed ears, cream cheeks, a centered muzzle with a dark nose
  ctx.save(); ctx.translate(bc[0] + Math.sin(lean) * H * 0.04 + p.headX, bc[1] - bodyRY * 0.82 - headR * 0.55 + p.headY); ctx.rotate(lean + p.headRot * 0.7);
  for (const [k, base, wag] of [[0, -0.32, p.earL], [1, 0.3, p.earR]]) {
    const a = base + wag, len = H * 0.26;
    const ex = Math.sin(a) * len * 0.42, ey = -Math.cos(a) * len * 0.42;
    cut(rot([[ex - headR * 0.46, ey + headR * 0.22], [ex + headR * 0.02, ey - len * 0.72], [ex + headR * 0.46, ey + headR * 0.22]], ex, ey, a), fur, { key: key + 'ear' + k, tear: 0.9, sb: 6, grain: 0.5 });
    cut(rot([[ex - headR * 0.24, ey + headR * 0.12], [ex + headR * 0.01, ey - len * 0.4], [ex + headR * 0.25, ey + headR * 0.12]], ex, ey, a), cream, { key: key + 'ein' + k, shadow: false, tear: 0.5, grain: 0.4, shade: false });
  }
  cut(ellipsePts(0, 0, headR * 1.06, headR, 0, 24), fur, { key: key + 'head', tear: 1.1, ...lit(7) });
  drawFace(c, p, headR, key, { muzzle: true, muzzleScale: 0.86, eyeGap: 0.42, eyeY: 0.04, eyeR: 0.29, mouthY: 0.5, mouthW: 0.17, nose: '#2b201c' });
  ctx.restore();
}

// ------------------------------ mouse ------------------------------
// A mouse is the rabbit's stance made small: a round body, wide dish ears that read at any size,
// a pale pointed snout with whiskers, and a long paper ribbon of a tail that trails and lifts.
function drawMouse(c, p, key) {
  const s = p.s * p.squash, u = U(), P = c.palette || {}, RG = rigOf('mouse');
  const H = CHAR_H * s * u;
  const lean = p.lean + p.headRot * 0.2;
  const legs = H * 0.13 * (RG.legs || 1);
  const bodyRX = H * 0.185 * (RG.body || 1), bodyRY = H * 0.245 * (RG.body || 1);
  const hip = [p.x, p.y - legs];
  const bc = [hip[0], hip[1] - bodyRY * 0.52];
  const headR = H * 0.175 * (RG.head || 1);
  const fur = P.fur || '#c3bdb6', furD = P.furDark || '#ada69e', earIn = P.ear || '#f2b8b0', tailC = P.tail || '#e8b7ad';
  const head = [bc[0] + Math.sin(lean) * H * 0.045 + p.headX, bc[1] - bodyRY * 0.78 - headR * 0.46 + p.headY];
  ctx.fillStyle = 'rgba(30,20,12,0.18)';
  ctx.beginPath(); ctx.ellipse(p.x, p.y + 4 * u, H * 0.15, H * 0.03, 0, 0, TAU); ctx.fill();
  // the tail: four short paper links, each thinner, so it bends like a ribbon instead of a stick
  const sway = p.tail + Math.sin(TT * 1.8 + p.x * 0.02) * 0.08;
  // out from the hip, low over the snow, then curling up at the tip: it must read past the body edge
  let tp = [bc[0] - bodyRX * 0.95, bc[1] + bodyRY * 0.55];
  for (let k = 0; k < 4; k++) {
    const a = 0.18 + k * 0.55 + sway * (1 + k * 0.4);
    const L = H * (0.082 - k * 0.008);
    const np = [tp[0] - Math.cos(a) * L, tp[1] - Math.sin(a) * L];
    cut(capsulePts(tp[0], tp[1], np[0], np[1], H * (0.03 - k * 0.004)), tailC, { key: key + 'tl' + k, sb: k ? 0 : 3, tear: 0.4, grain: 0.35, shade: false });
    tp = np;
  }
  // far leg and foot, behind the body
  const fa = p.lR.a1 - lean * 0.3, fk = jp(hip, fa, legs * 0.55), ff = jp(fk, fa + p.lR.a2, legs * 0.45);
  cut(capsulePts(hip[0] - bodyRX * 0.3, hip[1], fk[0], fk[1], H * 0.045), furD, { key: key + 'legR', shadow: false, tear: 0.5, grain: 0.4, shade: false });
  cut(rot(ellipsePts(ff[0] + H * 0.02, ff[1], H * 0.06, H * 0.026, 0, 14), ff[0] + H * 0.02, ff[1], 0.03), furD, { key: key + 'footR', sb: 3, tear: 0.6, grain: 0.4 });
  // body: a pear with a pale belly, cut like every other puppet
  cut(ellipsePts(bc[0], bc[1], bodyRX, bodyRY, lean * 0.4, 24), fur, { key: key + 'body', tear: 1.2, ...lit(8), grain: 0.6 });
  cut(ellipsePts(bc[0] + bodyRX * 0.06, bc[1] + bodyRY * 0.16, bodyRX * 0.62, bodyRY * 0.62, 0, 20), '#f3eee5', { key: key + 'belly', shadow: false, tear: 0.9, grain: 0.5 });
  // near leg in front of the belly
  const nl = p.lL, na = nl.a1 - lean * 0.3, nk = jp(hip, na, legs * 0.55), nf = jp(nk, na + nl.a2, legs * 0.45);
  cut(capsulePts(hip[0] + bodyRX * 0.3, hip[1], nk[0], nk[1], H * 0.05), furD, { key: key + 'legL', sb: 3, tear: 0.55, grain: 0.4 });
  cut(rot(ellipsePts(nf[0] + H * 0.03, nf[1], H * 0.07, H * 0.03, 0, 14), nf[0] + H * 0.03, nf[1], 0.02), '#f6f0e6', { key: key + 'footL', sb: 4, tear: 0.6, grain: 0.4 });
  // arms: small at the chest, so a reach or a dig still has a paw to read
  for (const [k, arm, col] of [['R', p.aR, furD], ['L', p.aL, fur]]) {
    const side = k === 'L' ? 1 : -1;
    const sh = [bc[0] + side * bodyRX * 0.8, bc[1] - bodyRY * 0.16];
    const a = (arm.a1 + side * 0.18) - lean * 0.3, elbow = jp(sh, a, H * 0.075), hand = jp(elbow, a + arm.a2, H * 0.065);
    cut(capsulePts(sh[0], sh[1], elbow[0], elbow[1], H * 0.042), col, { key: key + 'arm' + k, shadow: false, tear: 0.45, grain: 0.4, shade: false });
    cut(capsulePts(elbow[0], elbow[1], hand[0], hand[1], H * 0.04), col, { key: key + 'armf' + k, sb: 3, tear: 0.45, grain: 0.4 });
    cut(ellipsePts(hand[0], hand[1], H * 0.028, H * 0.026, 0, 10), '#f6f0e6', { key: key + 'paw' + k, sb: 3, tear: 0.4, grain: 0.4 });
  }
  // head: ears go in first, so the skull overlaps their roots
  ctx.save(); ctx.translate(head[0], head[1]); ctx.rotate(lean + p.headRot * 0.7);
  for (const [k, sx, wag] of [[0, -1, p.earL], [1, 1, p.earR]]) {
    const ex = sx * headR * 0.82, ey = -headR * 0.52 + wag * headR * 0.55;
    cut(ellipsePts(ex, ey, headR * 0.62, headR * 0.58, sx * 0.18, 20), fur, { key: key + 'ear' + k, tear: 1, sb: 5, grain: 0.5 });
    cut(ellipsePts(ex, ey, headR * 0.38, headR * 0.34, sx * 0.18, 16), earIn, { key: key + 'ein' + k, shadow: false, tear: 0.6, grain: 0.35, shade: false });
  }
  cut(ellipsePts(0, 0, headR, headR * 0.98, 0, 24), fur, { key: key + 'head', tear: 1, ...lit(7) });
  // snout: a pale paper wedge, the small nose at its tip, whiskers past it
  cut(ellipsePts(headR * 0.16, headR * 0.26, headR * 0.56, headR * 0.4, 0.08, 18), '#f6f0e6', { key: key + 'snout', shadow: false, tear: 0.7, grain: 0.4, shade: false });
  drawFace(c, p, headR, key, { eyeGap: 0.44, eyeY: -0.02, eyeR: 0.3, mouthY: 0.52, mouthW: 0.15 });
  dot(headR * 0.62, headR * 0.2, headR * 0.1, P.nose || '#e08a84');
  ctx.strokeStyle = 'rgba(58,42,36,0.5)'; ctx.lineWidth = Math.max(1.2, 1.8 * u * s); ctx.lineCap = 'round';
  for (const sx of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.moveTo(headR * 0.3 * sx, headR * 0.42 + i * headR * 0.08);
      ctx.quadraticCurveTo(headR * (0.7 + 0.1 * i) * sx, headR * (0.34 + i * 0.12), headR * (0.98 + 0.12 * i) * sx, headR * (0.26 + i * 0.18));
      ctx.stroke();
    }
  }
  ctx.restore();
}

// ------------------------------ turtle ------------------------------
// A low, wide puppet: a domed shell with a rim, four stubby feet, a neck that reaches out of the
// shell and a small head. Written as a side view, so the flip turns it like every other cutout.
function drawTurtle(c, p, key) {
  const s = p.s * p.squash, u = U(), P = c.palette || {}, RG = rigOf('turtle');
  const H = CHAR_H * s * u;
  const lean = p.lean + p.headRot * 0.18;
  const skin = P.skin || '#c9b48a', skinD = P.skinDark || '#b09a70';
  const shell = P.shell || '#7d8a52', shellD = P.shellDark || '#5f6b3c', rim = P.rim || '#a8a06a';
  const shellRX = H * 0.34 * (RG.shell || 1), shellRY = H * 0.23 * (RG.shell || 1);
  const bc = [p.x - H * 0.02, p.y - H * 0.17];
  ctx.fillStyle = 'rgba(30,20,12,0.20)';
  ctx.beginPath(); ctx.ellipse(p.x, p.y + 4 * u, H * 0.3, H * 0.04, 0, 0, TAU); ctx.fill();
  // far feet: two flat paper pads behind the shell, stepping with the near side in antiphase
  for (const [k, x, a] of [['f1', -0.24, p.lR.a1], ['f2', 0.16, p.lL.a1]]) {
    const fx = bc[0] + x * H + Math.sin(a) * H * 0.04;
    cut(capsulePts(bc[0] + x * H, bc[1] + shellRY * 0.4, fx, p.y - H * 0.035, H * 0.045), skinD, { key: key + k, tear: 0.6, grain: 0.4, shade: false });
    cut(ellipsePts(fx + H * 0.03, p.y - H * 0.03, H * 0.065, H * 0.03, 0, 12), skinD, { key: key + k + 'p', sb: 3, tear: 0.5, grain: 0.4 });
  }
  // tail: a small paper wedge off the back of the shell
  cut([[bc[0] - shellRX * 0.9, bc[1] + shellRY * 0.35], [bc[0] - shellRX * 1.18, bc[1] + shellRY * 0.62], [bc[0] - shellRX * 0.86, bc[1] + shellRY * 0.72]], skinD, { key: key + 'tail', tear: 0.5, grain: 0.4, shade: false });
  // shell: a darker rim under a domed plate, with plate seams drawn as thin paper creases
  cut(ellipsePts(bc[0], bc[1] + shellRY * 0.26, shellRX * 1.03, shellRY * 0.86, lean * 0.2, 26), shellD, { key: key + 'rim', tear: 1, grain: 0.5 });
  cut(ellipsePts(bc[0], bc[1], shellRX, shellRY, lean * 0.2, 26), shell, { key: key + 'shell', tear: 1.2, ...lit(8), grain: 0.6 });
  ctx.save();
  ctx.strokeStyle = 'rgba(48,44,26,0.30)'; ctx.lineWidth = Math.max(1.4, 2.4 * u * s); ctx.lineCap = 'round';
  for (const [dx, dy, rx, ry, a0, a1] of [[-0.42, -0.1, 0.5, 0.55, -2.4, -0.4], [0.06, -0.3, 0.42, 0.6, -2.7, -0.2], [0.44, 0.05, 0.4, 0.5, -2.1, 0.2]]) {
    ctx.beginPath(); ctx.ellipse(bc[0] + dx * shellRX, bc[1] + dy * shellRY, rx * shellRX, ry * shellRY, lean * 0.2, a0, a1); ctx.stroke();
  }
  ctx.restore();
  // rim band: a lighter strip at the shell opening
  cut(ellipsePts(bc[0], bc[1] + shellRY * 0.74, shellRX * 0.99, shellRY * 0.2, lean * 0.2, 20), rim, { key: key + 'band', shadow: false, tear: 0.9, grain: 0.5, shade: false });
  // near feet and the front leg that can gesture
  for (const [k, x, a] of [['n1', 0.16, p.lL.a1], ['n2', -0.2, p.lR.a1]]) {
    const fx = bc[0] + x * H + Math.sin(a) * H * 0.06;
    cut(capsulePts(bc[0] + x * H, bc[1] + shellRY * 0.5, fx, p.y - H * 0.05, H * 0.05), skin, { key: key + k, sb: 3, tear: 0.6, grain: 0.4 });
    cut(ellipsePts(fx + H * 0.035, p.y - H * 0.04, H * 0.075, H * 0.035, 0, 12), skin, { key: key + k + 'p', sb: 4, tear: 0.5, grain: 0.4 });
  }
  // head on a short neck; the face is the rig's own, so blink, gaze and visemes hold
  const headR = H * 0.11 * (RG.head || 1);
  const neck = [bc[0] + shellRX * 0.72, bc[1] + shellRY * 0.02];
  const head = [neck[0] + headR * 1.05, neck[1] - headR * 0.55 + p.headY - Math.sin(lean) * H * 0.03];
  cut(capsulePts(neck[0], neck[1], head[0] - headR * 0.2, head[1] + headR * 0.4, H * 0.045), skinD, { key: key + 'neck', tear: 0.7, grain: 0.4, shade: false });
  ctx.save(); ctx.translate(head[0], head[1]); ctx.rotate(lean + p.headRot * 0.5);
  cut(ellipsePts(0, 0, headR, headR * 0.92, 0, 22), skin, { key: key + 'head', tear: 1, ...lit(7) });
  cut(ellipsePts(headR * 0.5, headR * 0.22, headR * 0.52, headR * 0.3, 0.1, 16), skin, { key: key + 'snout', shadow: false, tear: 0.6, grain: 0.4, shade: false });
  drawFace(c, p, headR, key, { eyeGap: 0.4, eyeY: -0.02, eyeR: 0.32, mouthY: 0.56, mouthW: 0.16 });
  dot(headR * 0.94, headR * 0.2, headR * 0.06, 'rgba(58,42,36,0.55)');
  ctx.restore();
  // the front leg reaches when the story asks it to
  const sh = [bc[0] + shellRX * 0.74, bc[1] + shellRY * 0.5];
  const a = p.aR.a1 - lean * 0.3, elbow = jp(sh, a, H * 0.1), hand = jp(elbow, a + p.aR.a2, H * 0.075);
  cut(capsulePts(sh[0], sh[1], elbow[0], elbow[1], H * 0.05), skinD, { key: key + 'armU', shadow: false, tear: 0.5, grain: 0.4, shade: false });
  cut(capsulePts(elbow[0], elbow[1], hand[0], hand[1], H * 0.045), skin, { key: key + 'armF', sb: 3, tear: 0.5, grain: 0.4 });
  cut(ellipsePts(hand[0], hand[1], H * 0.04, H * 0.032, 0, 10), skin, { key: key + 'hand', sb: 3, tear: 0.4, grain: 0.4 });
}

// ------------------------------ gecko ------------------------------
// A small, quick lizard: a slim body with a dorsal stripe, four splayed feet, a long segmented tail
// that trails the turn, and the biggest eyes of any puppet.
function drawGecko(c, p, key) {
  const s = p.s * p.squash, u = U(), P = c.palette || {}, RG = rigOf('gecko');
  const H = CHAR_H * s * u;
  const lean = p.lean + p.headRot * 0.2;
  const body = P.body || '#e8793f', bodyD = P.bodyDark || '#c65e2f', belly = P.belly || '#ffe8c2', spot = P.spot || '#8c4a2a';
  const legs = H * 0.12 * (RG.legs || 1);
  const bodyRX = H * 0.095 * (RG.body || 1), bodyRY = H * 0.19 * (RG.body || 1);
  const hip = [p.x, p.y - legs];
  const bc = [hip[0], hip[1] - bodyRY * 0.42];
  const headR = H * 0.165 * (RG.head || 1);
  const head = [bc[0] + Math.sin(lean) * H * 0.04 + p.headX, bc[1] - bodyRY * 0.88 - headR * 0.5 + p.headY];
  ctx.fillStyle = 'rgba(30,20,12,0.18)';
  ctx.beginPath(); ctx.ellipse(p.x, p.y + 4 * u, H * 0.13, H * 0.026, 0, 0, TAU); ctx.fill();
  // tail: five tapering paper links, each one lagging the last, so a turn reads as weight
  const sway = p.tail + Math.sin(TT * 2.2 + p.x * 0.02) * 0.1;
  let tp = [bc[0] - bodyRX * 0.6, bc[1] + bodyRY * 0.55];
  for (let k = 0; k < 5; k++) {
    const a = 1.35 + k * 0.2 + sway * (0.6 + k * 0.35);
    const L = H * (0.09 - k * 0.011);
    const np = [tp[0] - Math.cos(a) * L, tp[1] + Math.sin(a) * L * 0.55];
    cut(capsulePts(tp[0], tp[1], np[0], np[1], H * (0.032 - k * 0.005)), k % 2 ? bodyD : body, { key: key + 'tl' + k, sb: k ? 0 : 3, tear: 0.4, grain: 0.35, shade: false });
    tp = np;
  }
  // far legs, bent out from the body
  for (const [k, x, a] of [['f1', -0.55, p.lR.a1], ['f2', 0.5, p.lL.a1]]) {
    const hx = bc[0] + x * bodyRX * 1.8, hy = bc[1] + bodyRY * 0.55;
    const f = [hx + Math.sin(a) * H * 0.09, p.y - H * 0.02];
    cut(capsulePts(hx, hy, f[0], f[1], H * 0.035), bodyD, { key: key + k, tear: 0.5, grain: 0.4, shade: false });
    cut(ellipsePts(f[0], f[1], H * 0.045, H * 0.022, 0, 10), bodyD, { key: key + k + 'p', tear: 0.4, grain: 0.3, shade: false });
  }
  // body: a slim paper leaf with a pale belly and a dorsal stripe
  cut(ellipsePts(bc[0], bc[1], bodyRX, bodyRY, lean * 0.4, 22), body, { key: key + 'body', tear: 1.1, ...lit(8), grain: 0.5 });
  cut(ellipsePts(bc[0] + bodyRX * 0.1, bc[1] + bodyRY * 0.1, bodyRX * 0.52, bodyRY * 0.62, 0, 18), belly, { key: key + 'belly', shadow: false, tear: 0.8, grain: 0.4, shade: false });
  cut(capsulePts(bc[0] - bodyRX * 0.2, bc[1] - bodyRY * 0.7, bc[0] - bodyRX * 0.1, bc[1] + bodyRY * 0.5, H * 0.018), spot, { key: key + 'stripe', shadow: false, tear: 0.4, grain: 0.3, shade: false });
  for (let k = 0; k < 3; k++) cut(ellipsePts(bc[0] + (k % 2 ? 1 : -1) * bodyRX * 0.55, bc[1] - bodyRY * (0.35 - k * 0.28), H * 0.012, H * 0.012, 0, 8), spot, { key: key + 'spot' + k, shadow: false, tear: 0.3, grain: 0.2, shade: false });
  // near legs, in front of the belly
  for (const [k, x, a] of [['n1', 0.55, p.lL.a1], ['n2', -0.5, p.lR.a1]]) {
    const hx = bc[0] + x * bodyRX * 1.6, hy = bc[1] + bodyRY * 0.35;
    const f = [hx + Math.sin(a) * H * 0.1, p.y - H * 0.025];
    cut(capsulePts(hx, hy, f[0], f[1], H * 0.038), body, { key: key + k, sb: 3, tear: 0.5, grain: 0.4 });
    for (const t of [-1, 0, 1]) cut(capsulePts(f[0], f[1], f[0] + t * H * 0.03 + H * 0.02, f[1] + H * 0.012, H * 0.009), body, { key: key + k + 't' + t, shadow: false, tear: 0.3, grain: 0.2, shade: false });
  }
  // head: a broad wedge with two big eyes; the crest is a small paper fin
  ctx.save(); ctx.translate(head[0], head[1]); ctx.rotate(lean + p.headRot * 0.6);
  cut([[headR * 0.1, headR * 0.6], [headR * 0.5, headR * 0.95], [headR * 0.92, headR * 0.45]], bodyD, { key: key + 'chin', shadow: false, tear: 0.5, grain: 0.3, shade: false });
  cut(ellipsePts(headR * 0.34, headR * 0.12, headR * 0.86, headR * 0.7, -0.1, 22), body, { key: key + 'head', tear: 1, ...lit(7) });
  cut([[headR * 0.05, -headR * 0.5], [headR * 0.3, -headR * 0.86], [headR * 0.5, -headR * 0.42]], bodyD, { key: key + 'crest', shadow: false, tear: 0.5, grain: 0.3, shade: false });
  drawFace(c, p, headR, key, { eyeGap: 0.34, eyeY: -0.08, eyeR: 0.34, mouthY: 0.5, mouthW: 0.2, brows: false });
  ctx.restore();
}

function drawCharacter(c, p, key) {
  // mirroring is a paper-puppet turn: flip around the character's own x, so a listener faces the speaker
  ctx.save();
  if (p.flip) { ctx.translate(p.x * 2, 0); ctx.scale(-1, 1); }
  if (c.kind === 'rabbit') drawRabbit(c, p, key);
  else if (c.kind === 'mouse') drawMouse(c, p, key);
  else if (c.kind === 'turtle') drawTurtle(c, p, key);
  else if (c.kind === 'gecko') drawGecko(c, p, key);
  else if (c.kind === 'bird') drawBird(c, p, key);
  else if (c.kind === 'star') drawStarChar(c, p, key);
  else if (c.kind === 'fox') drawFox(c, p, key);
  else drawHuman(c, p, key);
  ctx.restore();
}
