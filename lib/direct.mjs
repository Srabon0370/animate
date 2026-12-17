// The director: reads the analyzed story and decides, per line, what the shot is and who is in it.
// Deterministic (same script + options -> same film), but every decision is made from the words,
// so two scripts do not produce the same sequence of pictures. An agent reads the plan with
// `SAR --plan` and overrides any shot with `--plan-file`.

export const SHOTS = ['stage', 'wide', 'close', 'path', 'stack', 'payoff'];
export const SETS = ['paper', 'night', 'meadow', 'forest', 'sky', 'snow', 'desert', 'coast'];

// props drawn in the set besides the characters (a flower can be scenery, the rabbit is a character)
const PROPS = [
  ['star', /\bstars?\b|\blight|\bglow|\bbright|\bshin|\btwinkle|\bflicker|\bspark/i],
  ['flower', /\bflowers?\b|\bbloom|\bpetals?\b|\bgarden|\bclover|\brose\b/i],
  ['tree', /\btrees?\b|\bforest|\bbranch|\bleaf\b|\bleaves|\bpine|\bwoods/i],
  ['grass', /\bgrass|\bfield\b|\bmeadow|\bground|\bsoil\b|\blawn/i],
  ['cloud', /\bclouds?\b|\brain\b|\bstorm|\bdrizzle|\bdownpour|\bbreeze|\bwind\b/],
  ['kite', /\bkites?\b|\bstring\b/i],
  // the sun is drawn by the set, not as a prop: \bsun\b|\bdawn\b|\bmorning|\bdaylight|\bwarmth/i],
  ['moon', /\bmoon\b|\bmidnight/i],
  ['lantern', /\blanterns?\b|\blamp\b|\bflame\b|\bburning\b/i],
  ['cactus', /\bcact(?:us|i)\b|succulent|\bthorns?\b|spiny/i],
  ['bush', /\bbush(?:es)?\b|\bshrubs?\b|\bthicket\b|undergrowth|\bferns?\b/i],
  ['rock', /\brocks?\b|\bstones?\b|\bboulders?\b|\bpebbles?\b/i],
  ['mushroom', /\bmushrooms?\b|\btoadstools?\b|\bfungus\b/i],
  ['reeds', /\breeds?\b|\bcattails?\b|\bbulrush(?:es)?\b/i],
  ['lighthouse', /\blighthouse|\btower\b|\bbeacon\b/i],
  ['boat', /\bboats?\b|\bharbou?r\b|\bsailor\b|\bsails?\b|\bvessel\b|\bship\b/i],
];
const SET_PROPS = {
  paper: ['star'], night: ['star', 'moon'], meadow: ['grass', 'flower', 'bush'],
  forest: ['tree', 'grass', 'mushroom'], sky: ['cloud', 'bird'], snow: ['tree', 'rock'],
  desert: ['cactus', 'grass', 'rock'],
  coast: ['lighthouse', 'grass', 'rock'],
};

const hash = (s) => { let h = 2166136261 >>> 0; for (let i = 0; i < String(s).length; i++) { h ^= String(s).charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
const WORDS = (t) => String(t).trim().split(/\s+/).filter(Boolean).length;

function propsFor(text, set) {
  const out = [];
  for (const [name, re] of PROPS) if (re.test(text)) out.push(name);
  return out.length ? out : [...(SET_PROPS[set] || ['star'])].slice(0, 2);
}

// The camera and framing a shot type uses. Fractions of the frame, so one direction lays out
// both 9:16 and 16:9 without cropping. zoom never goes below 1.04: the frame can move off centre
// (looking room) only when the plate still covers the frame.
const CAM = {
  stage: { focus: [0.5, 0.37], zoom: [1.06, 1.1], pan: [0, -0.012] },
  wide: { focus: [0.5, 0.54], zoom: [1.1, 1.05], pan: [0.02, 0] },
  close: { focus: [0.5, 0.44], zoom: [1.06, 1.12], pan: [-0.012, 0.006] },
  path: { focus: [0.5, 0.55], zoom: [1.06, 1.1], pan: [0.018, -0.01] },
  stack: { focus: [0.5, 0.52], zoom: [1.05, 1.09], pan: [0, 0.008] },
  payoff: { focus: [0.5, 0.4], zoom: [1.05, 1.075], pan: [0, -0.012] },
};

// Composition: the camera looks a little toward the speaker, so the listener has looking room and
// the pair does not sit dead centre. `side` is -1 when the speaker is on the left of the frame,
// +1 on the right, 0 for one actor or a shot that is not about a speaker. Portrait gets a slightly
// tighter frame because the same body fills less width on a tall page.
function cameraFor(shot, format, side = 0) {
  const cam = CAM[shot] || CAM.wide;
  const tall = format === '9:16';
  const off = 0.055 * side;
  return {
    focus: [0.5 + off, +(cam.focus[1] + (tall ? 0.015 : 0)).toFixed(4)],
    zoom: [cam.zoom[0] + (tall ? 0.03 : 0), cam.zoom[1] + (tall ? 0.03 : 0)],
    pan: cam.pan,
  };
}

function chooseShot(L, i, n, prev, prev2) {
  if (i === 0) return 'stage';
  if (i === n - 1) return 'payoff';
  const s = { stage: 0.3, wide: 0.5, close: 0.6, path: 0.45, stack: 0.25 };
  // the arc reaches the picture: a low point pulls back (isolation), the climb moves again
  if (L.arcPhase === 'low') { s.wide += 1.0; s.close -= 0.25; s.stage += 0.2; }
  if (L.arcPhase === 'rise') { s.path += 0.45; s.wide += 0.3; }
  if (L.dialogue) { s.close += 1.5; s.wide += 0.2; }
  if (L.action === 'walk') { s.path += 1.5; s.wide += 0.7; }
  if (L.action === 'run') { s.path += 1.7; s.wide += 0.8; }
  if (L.action === 'fall' || L.action === 'rise') s.wide += 1.0;
  if (L.action === 'hop') { s.wide += 0.6; s.path += 0.4; }
  if (L.action === 'reach' || L.action === 'hug' || L.action === 'wave' || L.action === 'point') s.close += 1.0;
  if ((L.on || []).length > 1) s.wide += 0.7;
  if (/(between|two|both|across|toward|through|far\b|whole|spread)/i.test(L.text)) { s.wide += 0.8; s.path += 0.5; }
  if (/(small|tiny|little|soft|quiet|gently|gentle|single|touch|faint|slow|close|alone|held|still)/i.test(L.text)) s.close += 0.6;
  if (WORDS(L.text) <= 4) s.close += 0.35;
  if (prev === 'wide') s.wide -= 0.5;
  if (prev === 'close') s.close -= 0.35;
  if (prev === 'stage') s.stage -= 0.8;
  if (prev2 === 'wide') s.wide -= 0.15;
  // no shot three times in a row, whatever it is: a repeated frame shape reads as a still card
  if (prev) s[prev] = (s[prev] ?? 0) - 0.55;
  if (prev2) s[prev2] = (s[prev2] ?? 0) - 0.2;
  const jitter = (hash(L.text) % 1000) / 1000 * 0.4;
  let best = 'wide', top = -1;
  for (const name of SHOTS) {
    const sc = (s[name] ?? 0) + (name === 'close' ? jitter * 0.4 : 0);
    if (sc > top) { top = sc; best = name; }
  }
  return best;
}

// `story` is the analyzed script (cast, scenes, lines); `beats` keeps the old call shape working.
export function direct({ story, beats, title = '', format = '16:9' }) {
  const lines = story?.lines || (beats || []).map((b, i) => ({
    i, kind: b.kind, text: b.text, speech: b.text, speaker: null, dialogue: false,
    emotion: b.kind === 'end' ? 'soft' : 'neutral', action: b.kind === 'end' ? 'idle' : 'idle', set: 'paper',
    light: +(0.2 + 0.7 * i / Math.max(1, beats.length - 1)).toFixed(3), on: [],
  }));
  const n = lines.length;
  const shots = [];
  const castIndex = new Map((story?.cast || []).map((c, k) => [c.id, k]));
  for (let i = 0; i < n; i++) {
    const L = lines[i];
    const isEnd = L.kind === 'end' || i === n - 1;
    const shot = isEnd ? 'payoff' : chooseShot(L, i, n, shots.length ? shots[shots.length - 1].shot : null, shots.length > 1 ? shots[shots.length - 2].shot : null);
    // screen direction holds across cuts: a character keeps its side of the frame, and the camera
    // favours the speaker. A listener on the right is never mirrored to the left by taking a turn.
    const twoShot = (L.on || []).length > 1;
    const side = !twoShot || !L.speaker ? 0 : (castIndex.get(L.speaker) ?? 0) === 0 ? -1 : 1;
    const cam = cameraFor(shot, format, side);
    // a closing beat is held, not travelled: the last line resolves the film, so even a verb like
    // "the wind goes quiet" must not turn the payoff into a walk across the caption
    const act = isEnd ? (L.dialogue ? 'talk' : 'idle') : (L.action || 'idle');
    const props = propsFor(L.text, L.set);
    shots.push({
      i,
      kind: L.kind,
      text: L.text,
      shot,
      set: L.set,
      light: isEnd ? 1 : L.light,
      seed: `${title || 'piece'}::${i}::${L.text}`.slice(0, 90),
      rays: Math.min(14, 6 + i),
      mood: isEnd ? 'happy' : L.arcPhase === 'low' || L.emotion === 'sad' ? 'sad' : L.arcPhase === 'rise' ? 'wow' : L.emotion === 'excited' ? 'wow' : L.dialogue ? 'smile' : 'smile',
      arcPhase: L.arcPhase || 'journey',
      format,
      side,
      motion: /^(walk|run|fall|rise|hop|reach|wave|point)$/.test(L.action || '') || /(drift|fall|rise|fly|rush|travel|run|walk|reach|spread|flicker|twinkle)/i.test(L.text),
      action: act,
      speaker: L.speaker || null,
      dialogue: Boolean(L.dialogue),
      on: L.on || [],
      emotion: L.emotion || 'neutral',
      subject: props[0] || null,
      props,
      focus: cam.focus,
      zoom: cam.zoom,
      pan: cam.pan,
    });
  }
  return shots;
}

// Plan overrides an agent may pass: { shots: [{ i: 2, shot: 'close', set: 'meadow', action: 'wave' }] }
export function applyPlan(shots, overrides) {
  const list = Array.isArray(overrides) ? overrides : overrides?.shots;
  if (!list) return shots;
  for (const o of list) {
    const i = Number(o.i ?? o.index);
    const s = shots[i];
    if (!s) continue;
    if (o.shot && SHOTS.includes(o.shot)) s.shot = o.shot;
    if (o.set && SETS.includes(o.set)) s.set = o.set;
    if (Array.isArray(o.props) && o.props.length) {
      const ok = o.props.filter((p) => PROPS.some(([nm]) => nm === p));
      if (ok.length) s.props = ok;
    }
    if (o.action) s.action = String(o.action);
    if (o.light != null) s.light = Math.max(0, Math.min(1, Number(o.light)));
    if (o.mood) s.mood = String(o.mood);
    if (o.emotion) s.emotion = String(o.emotion);
    const cam = cameraFor(s.shot, s.format || '16:9', s.side || 0);
    s.focus = cam.focus; s.zoom = cam.zoom; s.pan = cam.pan;
  }
  return shots;
}

export function planLine(s) {
  const who = s.speaker ? `  ${s.speaker}` : '';
  return `${s.shot.padEnd(6)}  ${s.set.padEnd(6)}  light ${String(Math.round(s.light * 100)).padStart(3)}%  ${String(s.action).padEnd(6)}${who}`;
}
