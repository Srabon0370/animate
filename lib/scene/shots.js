// =====================================================================
//  SAR scene — shots: the compositions the director can call. Each one places the set plate,
//  the cast (rigged paper puppets), the props and the handwritten line differently, so a film of
//  ten lines is ten pictures, not ten prints of one card.
// =====================================================================

const ACCENT = { paper: PAL.yellow, night: PAL.purple, meadow: PAL.orange, forest: PAL.mustard, sky: PAL.teal, snow: PAL.teal, desert: PAL.orange, coast: PAL.yellow };
const GROUND = { night: 0.88, meadow: 0.86, forest: 0.9, sky: 0.93, paper: 0.95, snow: 0.9, desert: 0.89, coast: 0.86 };
const SIDE = { stage: 0.5, wide: 0.5, close: 0.46, path: 0.5, stack: 0.5, payoff: 0.5 };

function subjectSpot(shot) {
  const wide = !PORTRAIT;
  const T = {
    stage: wide ? [0.31, 0.46] : [0.5, 0.36],
    wide: wide ? [0.31, 0.57] : [0.5, 0.55],
    close: wide ? [0.29, 0.47] : [0.5, 0.42],
    path: wide ? [0.5, 0.6] : [0.5, 0.58],
    stack: wide ? [0.31, 0.53] : [0.5, 0.52],
    payoff: wide ? [0.33, 0.47] : [0.5, 0.4],
  };
  const [fx, fy] = T[shot] || T.stage;
  return { x: fx * W, y: fy * H };
}

function drawHero(d, x, y, s, age) {
  const u = U();
  const land = EZ.back(clamp(age / 0.34));
  const breathe = 1 + 0.012 * Math.sin(TT * 0.9 + d.i);
  const hr = 124 * u;
  const sc = (0.6 + 0.4 * land) * breathe * s;
  if (sc <= 0.01) return;
  spark(x, y, hr, { rays: d.rays, mood: d.mood, key: 'hero' + d.i, s: sc, rot: -Math.PI / 2 + 0.1 * Math.sin(TT * 0.7 + d.i) });
  rim(x, y, hr * sc * 0.52, 0.2 + 0.08 * Math.sin(TT * 1.3));
}

// ---- the caption first: its strip is the stage line the puppets stand on, so no face is covered
function captionLayout(d, L) {
  const wide = !PORTRAIT;
  const isTitle = d.kind === 'title';
  const size = (wide ? (isTitle ? 86 : 54) : (isTitle ? 92 : 58)) * (L.capScale ?? 1);
  const maxW = wide ? W * 0.42 : W * 0.82;
  const cap = fitCaption(L.text, size, maxW, wide ? 4 : 3);
  const cx = wide ? LX(0.7) : CX;
  const h = cap.lines.length * cap.size * 1.3 + cap.size * 0.35;
  const cy = wide ? LY(0.5) : H - SAFE.bottom - 64 - h / 2;
  return { cap, cx, cy, h, stage: wide ? LY(0.84) : cy - h / 2 - 12 };
}

function scaleFor(shot) {
  const f = PORTRAIT ? 1 : 0.82;
  return ({ stage: 2.0, wide: 1.4, close: 2.4, path: 1.55, stack: 1.75, payoff: 1.85 }[shot] || 1.7) * f;
}

// who stands where. The speaker is nearer the camera (and slightly bigger); the listener turns to them.
function blocking(d, L, stage) {
  const chars = (L.on || []).map(charById).filter(Boolean);
  if (!chars.length) return [];
  const wide = !PORTRAIT;
  const baseX = (wide ? 0.3 : 0.5) * W;
  const speaker = L.speaker ? chars.find((c) => c.id === L.speaker) : null;
  // the 180-degree rule: a character keeps its side of the frame for the whole film. Cast order
  // decides the side, so the speaker is favoured by size and gesture, never by jumping across the
  // frame when the turn to speak changes.
  const order = (c) => (SAR.cast || []).findIndex((x) => x.id === c.id);
  const ordered = [...chars].sort((a, b) => order(a) - order(b));
  const s0 = scaleFor(d.shot) * 0.92;
  const out = [];
  if (ordered.length === 1) {
    const walk = d.action === 'walk' || d.action === 'run';
    const x0 = walk ? (wide ? 0.24 : 0.28) * W : baseX + (PORTRAIT ? 0 : 0.02 * W);
    const x1 = walk ? (wide ? 0.72 : 0.7) * W : x0;
    out.push({ c: ordered[0], x0, x1, s: s0, flip: false, look: 0, near: true });
  } else {
    const [a, b] = ordered;
    const dx = (PORTRAIT ? 0.2 : 0.16) * W;
    const aNear = speaker === a;
    out.push({ c: a, x0: baseX - dx, x1: baseX - dx, s: s0 * (aNear ? 1.04 : 0.9), flip: false, look: 1, near: aNear });
    out.push({ c: b, x0: baseX + dx, x1: baseX + dx, s: s0 * (aNear ? 0.86 : 1.0), flip: true, look: -1, near: !aNear });
    if (ordered[2]) out.push({ c: ordered[2], x0: baseX + dx * 1.7, x1: baseX + dx * 1.7, s: s0 * 0.7, flip: true, look: -1, near: false });
  }
  // the speaker gestures; a walking character keeps walking
  for (const o of out) {
    o.y = stage;
    // a star floats above the stage line and is drawn smaller: it is light, not a person
    if (o.c.kind === 'star') { o.s *= 0.72; o.y = stage - 0.18 * H; }
    const reacting = speaker && o.c.id !== L.speaker && ['talk', 'reach', 'point', 'wave', 'hug', 'rise'].includes(L.action);
    o.line = { ...L, look: o.look, action: o.c.id === L.speaker ? (L.action === 'talk' ? 'talk' : L.action) : reacting ? 'listen' : 'idle' };
    if (d.action === 'walk' || d.action === 'run') o.line.action = d.action;
    o.kind = o.c.kind;
  }
  return out;
}

function skySpot(d, k) {
  const R = RNG('skyspot', d.seed, k);
  let x = R.r(0.08, 0.94) * W;
  // keep a headline or a cloud off the actor's head: the middle-left column belongs to the cast
  const sx = 0.3;
  if (Math.abs(x / W - sx) < 0.1) x = (sx + (x / W < sx ? -0.1 : 0.1)) * W;
  return { x, y: R.r(0.08, 0.42) * H, s: R.r(0.8, 1.3) };
}

function propSpot(d, k) {
  const wide = !PORTRAIT;
  // ground props stand on the ground plane: a tree or a flower never floats in the sky
  // ground props frame the shot at the edges; the middle is where the cast stands
  const zones = wide
    ? [[0.05, 0.86], [0.95, 0.83], [0.1, 0.8], [0.9, 0.78], [0.03, 0.92], [0.97, 0.9], [0.13, 0.88]]
    : [[0.08, 0.9], [0.92, 0.86], [0.12, 0.8], [0.88, 0.78], [0.05, 0.93], [0.95, 0.91], [0.18, 0.86]];
  const R = RNG('spot', d.seed, k);
  const [zx, zy] = zones[R.i(0, zones.length - 1)];
  let x = zx * W + R.n(0.018 * W);
  // never plant a tree on the actor: the subject zone stays clear
  const sx = wide ? 0.3 : 0.5, keep = wide ? 0.14 : 0.2;
  if (Math.abs(x / W - sx) < keep) x = (sx + (x / W < sx ? -keep : keep)) * W;
  return { x, y: zy * H + R.n(0.014 * H), s: R.r(0.75, 1.2) };
}

function drawProps(d, names, k0 = 0, sky = false, stageY = null) {
  const u = U();
  const bank = (SAR.assets && SAR.assets.props) || {};
  names.forEach((name, k) => {
    // the library decides what a name means and how big it is; the name itself still works
    const spec = bank[name] || bank[name.toLowerCase()] || {};
    const type = spec.type || name;
    const p = sky ? skySpot(d, name + k0 + k) : propSpot(d, names.join('') + k0 + k);
    const sc = p.s * (spec.scale || 1);
    switch (type) {
      // a tree in the snow set is a bare winter tree, not a summer canopy: the shared prop's warm
      // colour and leaves must not carry the season into a winter film
      case 'tree':
        if (d.set === 'snow') bareTree(p.x, p.y + 40 * u, sc * 0.9, ENVP('snow').tree || '#5c6472', 'pt' + d.i + k);
        else propTree(p.x, p.y + 60 * u, sc * 0.95, 'pt' + d.i + k, spec.color || PAL.green);
        break;
      case 'grass': propGrass(p.x, p.y + 30 * u, sc * 2.1, 'pg' + d.i + k); break;
      case 'flower': propFlower(p.x, p.y + 30 * u, sc * 1.25, 'pf' + d.i + k, spec.color || [PAL.pink, PAL.yellow, PAL.purple][k % 3]); break;
      case 'cloud': propCloud(p.x, p.y * 0.75, sc * 1.1, 'pc' + d.i + k); break;
      case 'kite': propKite(p.x, p.y * 0.6, sc * 0.85, 'pk' + d.i + k, spec.color || PAL.yellow); break;
      case 'star': propStar(p.x, p.y * 0.8, sc * 0.5, 'ps' + d.i + k, spec.color || PAL.yellow); break;
      case 'lantern': propLantern(p.x, p.y + 20 * u, sc * 1.05, 'pl' + d.i + k); break;
      case 'cactus': propCactus(p.x, p.y + 26 * u, sc * 1.1, 'pc' + d.i + k, spec.color || '#6f8a4a'); break;
      case 'bush': propBush(p.x, p.y + 26 * u, sc * 1.15, 'pb' + d.i + k, spec.color || (d.set === 'snow' ? '#7f8a86' : PAL.greenD)); break;
      case 'rock': propRock(p.x, p.y + 24 * u, sc * 1.05, 'pr' + d.i + k, spec.color || ENVP(d.set).rock || '#8a7a68'); break;
      case 'mushroom': propMushroom(p.x, p.y + 26 * u, sc * 1.15, 'pm' + d.i + k, spec.color || PAL.pink); break;
      case 'reeds': propReeds(p.x, p.y + 28 * u, sc * 1.2, 'prd' + d.i + k); break;
      // the lighthouse stands on the cliff at the side of the frame, so the path leads the eye to it
      case 'lighthouse': {
        // it stands on the same stage line as the cast, beside them at the edge of the frame
        const lx = (PORTRAIT ? 0.8 : 0.86) * W, ly = stageY != null ? stageY : (PORTRAIT ? 0.86 : 0.85) * H;
        propLighthouse(lx, ly, sc * 1.5, 'plh' + d.i + k, lighthouseOn(d), spec.color || '#e9e2d2');
        break;
      }
      // a boat rides the open water on the left, clear of the caption strip and the lighthouse
      case 'boat': propBoat((PORTRAIT ? 0.2 : 0.13) * W, (PORTRAIT ? 0.79 : 0.76) * H, sc * 1.15, 'pbt' + d.i + k, spec.color || '#7a4a36'); break;
      default: break;
    }
  });
}

// the lighthouse lamp is lit from the shot whose line lights it, and stays lit for the rest of the film
function lighthouseOn(d) {
  const lines = (SAR.lines || []).slice(0, d.i + 1);
  return lines.some((L) => /lit the (lamp|wick)|lights? the (lamp|wick)|lamp is lit|beam cut|shone over/i.test(L.text));
}

// lightning: two quick paper-white pulses and a jagged bolt, then the dark returns
function lightning(d, age) {
  const u = U(), R = RNG('bolt', d.seed), t = age - 0.12;
  let a = 0;
  if (t > 0 && t < 0.16) a = Math.sin(t / 0.16 * Math.PI);
  else if (t > 0.3 && t < 0.48) a = 0.8 * Math.sin((t - 0.3) / 0.18 * Math.PI);
  if (a <= 0.01) return;
  ctx.save();
  ctx.fillStyle = `rgba(190,210,255,${0.3 * a})`; ctx.fillRect(0, 0, W, H);
  const x0 = (0.28 + R.f() * 0.4) * W, y0 = H * 0.06, y1 = H * 0.56, P = [[x0, y0]];
  for (let k = 1; k <= 7; k++) P.push([x0 + R.n(0.055 * W) + (k - 3.5) * 0.006 * W, lerp(y0, y1, k / 7)]);
  ctx.strokeStyle = `rgba(235,242,255,${0.9 * a})`; ctx.lineWidth = Math.max(2, 4 * u); ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  ctx.beginPath(); P.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py))); ctx.stroke();
  ctx.lineWidth = Math.max(1, 1.6 * u); ctx.beginPath(); ctx.moveTo(P[3][0], P[3][1]); ctx.lineTo(P[3][0] + 0.06 * W, P[3][1] + 0.1 * H); ctx.lineTo(P[3][0] + 0.03 * W, P[3][1] + 0.16 * H); ctx.stroke();
  ctx.restore();
}

function stageSet(d, x, y, age, s = 1) {
  const u = U();
  const cw = (PORTRAIT ? 0.62 : 0.34) * W * s, ch = cw * 0.8;
  const settle = EZ.o3(clamp(age / 0.36));
  const drop = (1 - settle) * 14 * u;
  cut(rot(rect(x - cw / 2, y - ch / 2 + drop, cw, ch, 10), x, y, -0.05 - (1 - settle) * 0.03), ACCENT[d.set] || PAL.yellow, {
    key: 'card' + d.i, tear: 2.2, pat: pat.stripes('rgba(255,255,255,0.16)', 9, 42, -0.3), ...lit(11),
  });
  cut(rot(rect(x - cw / 2 + 16 * u, y - ch / 2 + 16 * u, cw, ch, 10), x, y, 0.035), 'rgba(255,255,255,0.28)', {
    key: 'cardBack' + d.i, shadow: false, tear: 3, grain: 0.4, shade: false,
  });
  return { cw, ch };
}

function sparklesAround(d, x, y, r) {
  const TW = RNG('twk', d.seed);
  for (let k = 0; k < 5; k++) {
    const a = TW.r(0, TAU), dd = TW.r(0.34, 0.6) * r;
    sparkle(x + Math.cos(a) * dd, y + Math.sin(a) * dd, (4 + 3 * (0.5 + 0.5 * Math.sin(TT * 3 + k))) * U(), 'rgba(255,255,255,0.8)');
  }
}

function trailPath(d) {
  const wide = !PORTRAIT;
  const x0 = (wide ? 0.1 : 0.1) * W, x1 = (wide ? 0.9 : 0.9) * W;
  const y0 = (wide ? 0.78 : 0.7) * H, y1 = (wide ? 0.55 : 0.55) * H;
  const P = [];
  for (let i = 0; i <= 24; i++) {
    const t = i / 24;
    P.push([lerp(x0, x1, t), lerp(y0, y1, EZ.io(t)) + Math.sin(t * 4 + d.i) * 14 * U()]);
  }
  return P;
}

// night fireflies, meadow petals, forest leaves, a few paper flecks everywhere: something always moves
function ambient(d, age) {
  const u = U(), R = RNG('amb', d.seed);
  const n = d.set === 'night' ? 9 : d.set === 'snow' ? 12 : d.set === 'desert' ? 11 : d.set === 'coast' ? 12 : d.set === 'meadow' ? 7 : d.set === 'forest' ? 6 : 4;
  for (let k = 0; k < n; k++) {
    const x0 = R.r(0, 1), y0 = R.r(0.25, 0.95), sp = R.r(0.5, 1.4), ph = R.r(0, TAU);
    const x = ((x0 + 0.012 * age * sp) % 1) * W + Math.sin(TT * 0.8 + ph) * 16 * u;
    const y = ((y0 - 0.008 * age * sp + 1) % 1) * H + Math.cos(TT * 0.6 + ph) * 10 * u;
    if (d.set === 'night') {
      const a = 0.35 + 0.6 * (0.5 + 0.5 * Math.sin(TT * 2.4 + k));
      bloom(x, y, 16 * u, 0.10 * a);
      dot(x, y, 2.6 * u, `rgba(255,236,150,${a})`);
    } else if (d.set === 'meadow') {
      cut(rot(ellipsePts(x, y, 6 * u, 3 * u, 0, 8), x, y, TT + k), k % 2 ? PAL.pink : PAL.yellow, { key: 'pet' + d.i + k, shadow: false, tear: 0.3, grain: 0.3, shade: false });
    } else if (d.set === 'desert') {
      // dust: a grain of sand lifted by the wind, crossing the frame faster and lower than snow
      const r2 = 1.6 + (k % 3) * 1.1;
      cut(ellipsePts(x + (TT * 12 + k * 40) % W, y, r2 * u, r2 * u * 0.7, 0.4, 8), `rgba(255,240,208,${0.22 + 0.2 * Math.sin(TT * 1.3 + k)})`, { key: 'dust' + d.i + k, shadow: false, tear: 0.3, grain: 0.2, shade: false });
    } else if (d.set === 'snow') {
      // snow falls: a paper flake that drifts sideways as it drops, never in a straight line
      const r2 = 3 + (k % 3) * 1.4;
      cut(ellipsePts(x, y, r2 * u, r2 * u * 1.15, Math.sin(TT + k), 10), `rgba(255,255,255,${0.55 + 0.3 * Math.sin(TT * 1.7 + k)})`, { key: 'sn' + d.i + k, shadow: false, tear: 0.3, grain: 0.2, shade: false });
    } else if (d.set === 'forest') {
      cut(rot(ellipsePts(x, y, 7 * u, 4 * u, 0, 8), x, y, TT * 1.4 + k), PAL.greenD, { key: 'lf' + d.i + k, shadow: false, tear: 0.4, grain: 0.3, shade: false });
    } else if (d.set === 'coast') {
      // sea spray: pale flecks carried sideways on the wind
      const r2 = 2 + (k % 3) * 1.3;
      const sx = ((x0 + 0.03 * age * sp) % 1) * W;
      cut(ellipsePts(sx, y, r2 * u * 1.7, r2 * u * 0.6, 0.25, 8), `rgba(214,228,246,${0.16 + 0.16 * Math.sin(TT * 1.6 + k)})`, { key: 'spray' + d.i + k, shadow: false, tear: 0.3, grain: 0.2, shade: false });
    } else {
      sparkle(x, y, (2.5 + 2 * (0.5 + 0.5 * Math.sin(TT * 2 + k))) * u, 'rgba(255,255,255,0.5)');
    }
  }
}

// rain is weather, not a prop: when the line says it rains, paper strokes fall through the shot
function rainfall(d, age) {
  const u = U(), R = RNG('rain', d.seed);
  ctx.save(); ctx.strokeStyle = 'rgba(214,228,238,0.55)'; ctx.lineWidth = Math.max(1.4, 2.2 * u); ctx.lineCap = 'round';
  for (let k = 0; k < 46; k++) {
    const x0 = R.r(0, 1) * W, y0 = R.r(0, 1) * H, sp = R.r(0.7, 1.3);
    const y = ((y0 + age * H * 0.55 * sp) % (H * 1.1)) - H * 0.05;
    const x = x0 + y * 0.12;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - 6 * u, y + 26 * u); ctx.stroke();
  }
  ctx.restore();
}

function drawBeat(b) {
  const d = b.dir;
  const L = Object.assign({}, (SAR.lines && SAR.lines[b.i]) || { text: b.text, on: [], action: d.action, emotion: d.emotion }, { t0: b.t0, t1: b.t1, i: b.i, capScale: b.capScale });
  const u = U();
  const wide = !PORTRAIT;
  const age = Math.max(0, TT - b.t0);
  const dur = Math.max(0.2, b.t1 - b.t0);
  // the camera moves on every frame (24 fps); puppets, props and captions stay on twos
  const camAge = Math.max(0, CAM_T - b.t0);
  const cam = shotCam(d, camAge, dur);
  const cap = captionLayout(d, L);
  drawSetLayers(d, cam, 'back');

  enterCam(cam);
  const cast = blocking(d, L, cap.stage);
  const props = (d.props || []).filter((p) => p !== 'bird');
  // in the closing shot a kite is held, not flown: it leans against the actor instead of the sky
  const heldKite = d.shot === 'payoff' && cast.length > 0 && props.includes('kite');
  const farProps = props.filter((p) => ['cloud', 'sun', 'moon', 'star', 'kite'].includes(p)).filter((p) => !(heldKite && p === 'kite'));
  const ALLOWED = { paper: ['star', 'rock'], night: ['star', 'moon', 'grass', 'flower', 'tree', 'bush', 'rock'], meadow: ['flower', 'grass', 'tree', 'bush', 'rock', 'mushroom', 'reeds'], forest: ['tree', 'grass', 'bush', 'rock', 'mushroom', 'reeds'], sky: ['cloud', 'star'], snow: ['tree', 'lantern', 'rock', 'bush'], desert: ['cactus', 'grass', 'rock', 'bush', 'reeds'], coast: ['star', 'moon', 'grass', 'rock', 'lighthouse', 'boat', 'cloud'] };
  // the lantern stands in the shot with the actor, not at the edge: it is the point of the story
  const heldLantern = props.includes('lantern') && cast.length > 0;
  const groundProps = props.filter((p) => ['tree', 'grass', 'flower', 'cactus', 'bush', 'rock', 'mushroom', 'reeds', 'lighthouse', 'boat'].includes(p) && (ALLOWED[d.set] || []).includes(p));
  drawProps(d, farProps, 100, true);

  // a drifting cloud or two, so the sky is alive even in a close shot
  if (['sky', 'meadow', 'night'].includes(d.set) && farProps.includes('cloud')) {
    for (let k = 0; k < 2; k++) {
      const x = ((0.15 + k * 0.5 + age * 0.012) % 1.2 - 0.1) * W;
      propCloud(x, (0.14 + k * 0.1) * H, 0.9 + k * 0.2, 'dcl' + d.i + k);
    }
  }
  drawProps(d, groundProps, 200, false, cap.stage);

  if (cast.length) {
    // back to front: the further listener first, the speaker last
    const order = [...cast].sort((a, bb) => (a.near ? 1 : 0) - (bb.near ? 1 : 0));
    for (const o of order) {
      const p = poseOf(o.c, o.line, o.x0, o.x1, o.y, o.s, o.flip);
      p.look = (o.look || 0) * 0.35 + (p.look || 0) * 0.4;
      if (!wide) p.x = clamp(p.x, W * 0.14, W * 0.86);
      drawCharacter(o.c, p, 'ch' + o.c.id.length + d.i);
    }
    if (heldKite) {
      const o = cast[0], Hc = CHAR_H * o.s * u;
      propKite(o.x1 + 0.045 * W, o.y - Hc * 0.62, 0.95, 'hk' + d.i, PAL.yellow);
    }
    if (heldLantern) {
      const o = cast[0], Hc = CHAR_H * o.s * u;
      const up = d.shot === 'payoff' ? 1 : 0;
      // on the ground while it is found, held at head height in the payoff: same object, one story
      const base = o.y - (up ? Hc * 0.4 : 0);
      propLantern(o.x1 + (o.flip ? -1 : 1) * (PORTRAIT ? 0.1 : 0.075) * W, base, 1.3, 'hlan' + d.i);
    }
  } else {
    // no cast (an abstract script): the house spark performs the line
    const spot = subjectSpot(d.shot);
    if (d.shot === 'stage') {
      const { cw } = stageSet(d, spot.x, spot.y, age);
      drawHero(d, spot.x, spot.y + 6 * u, 1.0, age);
      sparklesAround(d, spot.x, spot.y, cw * 0.5);
    } else if (d.shot === 'wide') {
      const f = d.motion ? EZ.io(seg(age / dur, 0.05, 0.9)) : 0.5;
      const x = spot.x + (PORTRAIT ? 0 : (f - 0.5) * W * 0.18);
      drawHero(d, x, spot.y - Math.sin(f * Math.PI) * H * 0.05, 0.62, age);
    } else if (d.shot === 'close') {
      drawHero(d, spot.x + 10 * u, spot.y + 20 * u, 1.55, age);
      bloom(spot.x, spot.y, 210 * u, 0.07);
    } else if (d.shot === 'path') {
      const P = trailPath(d);
      const prog = clamp(age / Math.max(0.6, dur * 0.92));
      const end = pointAt(P, EZ.io(prog));
      for (let k = 1; k < P.length; k++) {
        const f = k / P.length;
        if (f > EZ.io(prog) + 0.28) break;
        dot(P[k][0], P[k][1], (4 + 2 * Math.sin(f * 12 + TT)) * u, 'rgba(42,29,24,0.26)');
      }
      drawHero(d, end[0], end[1] - 30 * u, 0.55, age);
    } else if (d.shot === 'stack') {
      const baseY = (GROUND[d.set] || 0.86) * H - 40 * u;
      const cw = (wide ? 0.3 : 0.56) * W;
      for (let k = 0; k < 3; k++) {
        const t0 = b.t0 + 0.04 + k * 0.09;
        const land = EZ.back(clamp((TT - t0) / 0.3));
        if (TT < t0) continue;
        const cy = baseY - k * 26 * u + (1 - land) * 40 * u;
        cut(rect(spot.x - cw / 2 + (k - 1) * 14 * u, cy - 60 * u, cw, 120 * u, 8), k % 2 ? ACCENT[d.set] : PAL.paper, { key: 'stk' + d.i + k, tear: 2, ...lit(9) });
      }
      drawHero(d, spot.x, baseY - 190 * u, 0.8, age);
    } else {
      const bl = ev(b.t0 + 0.02, 0.9);
      bloom(spot.x, spot.y, (wide ? 0.35 : 0.5) * W * (0.6 + 0.6 * bl), 0.34 * (1 - bl) + 0.05);
      stageSet(d, spot.x, spot.y, age, 0.86);
      drawHero(d, spot.x, spot.y, 1.12, age);
      sparklesAround(d, spot.x, spot.y, (wide ? 0.28 : 0.42) * W);
    }
  }
  exitCam();
  drawSetLayers(d, cam, 'front');
  if (/\brain|storm|drizzle|downpour/i.test(L.text)) rainfall(d, age);
  if (/lightning|thunder/i.test(L.text)) lightning(d, age);

  lightWash();
  if (d.set === 'night') twinkles(d);
  if (d.shot === 'payoff') {
    const bl = ev(b.t0 + 0.02, 0.9);
    const x = wide ? LX(0.3) : LX(0.5);
    bloom(x, cap.stage - 120 * u, (wide ? 0.26 : 0.4) * W * (0.7 + 0.4 * bl), 0.12 * (1 - bl) + 0.02);
  }

  // the script line, written on its strip (which is also the stage line)
  handStrip(cap.cap.lines, cap.cap.size, cap.cx, cap.cy, String(d.i), b.t0, PAL.paper, PORTRAIT);
  // the scene tag counts from 1, like the storyboard and the plan; d.i is zero-based
  if (d.kind !== 'title') yearTag(String(d.i + 1).padStart(2, '0'));

  if (d.shot === 'payoff') {
    const R = RNG('confetti', d.seed), cx = wide ? LX(0.3) : LX(0.5), cy = cap.stage - 160 * u;
    for (let k = 0; k < 16; k++) {
      const a = R.r(0, TAU), dd = R.r(0.1, 0.5) * W, t0 = b.t0 + 0.05 + k * 0.02;
      const e = ev(t0, 0.7);
      if (e <= 0) continue;
      const px = cx + Math.cos(a) * dd * e, py = cy + Math.sin(a) * dd * e + 160 * u * e * e;
      cut(rot(rect(px, py, 16 * u, 10 * u, 2), px, py, a + e), [PAL.orange, PAL.yellow, PAL.teal, PAL.pink][k % 4], { key: 'cf' + k, shadow: false, sb: 4, tear: 0.6, grain: 0.3, shade: false });
    }
  }
  ambient(d, age);
}
