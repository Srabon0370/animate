// Story analysis: turn script lines into a cast, scenes, and directed lines.
//
//   cast    who is in the film (kind, look, voice), consistent for the whole piece
//   scenes  where each run of lines happens (set + light), so the world does not jump per line
//   lines   per beat: who speaks, what is said, what the body is doing, the emotion, the caption
//
// This is deterministic and keyword-based on purpose: it is the part an AI agent can read,
// predict and override, and it never calls a paid service. The story itself is not changed.
//
// Cast identity lives in the asset library (lib/assets.mjs): the same name resolves to the same
// puppet, with the same palette and voice, on every run and in every scene of the piece.
import { ensureCharacter } from './assets.mjs';

const PLACES = [
  ['coast', /\bcoast|coastline|\bshore\b|\bsea\b|ocean|\bwaves?\b|cliff|harbou?r|\bbeach\b|\btide\b|lighthouse/i],
  ['night', /(?<!every )\bnight\b|midnight|nightfall|cosmos|galaxy|starfield|starry|\bstars\b/i],
  ['snow', /\bsnow|winter|frost|\bice\b|icy|blizzard|snowfall|snowflakes?\b/i],
  ['desert', /\bdesert|\bsand\b|sandy|dune|cactus|arid|canyon|mesa|scorched|dry\s+(?:wind|air|land)/i],
  ['forest', /forest|woods?\b|\btrees?\b|branch|leaves|leaf\b|pine|canopy|trunk/i],
  // only a distinctive word moves the film to a new place: "hill", "field" and "cloud" are
  // terrain that any place can have, so a desert line about a hill stays in the desert
  ['meadow', /meadow|flower|garden|bloom|petal|clover|lawn/i],
  ['sky', /\bsky\b|sunrise|\bdawn\b|horizon|heavens|above the/i],
  ['paper', /paper|fold|page\b|ink\b|letter|written|words?\b|draw|sketch|book/i],
];

const KINDS = [
  ['rabbit', /\brabbits?\b|\bhare\b|\bbunny/i, 'the rabbit'],
  ['bird', /\bbirds?\b|\bsparrow|\brobin|\bcrow\b|\bowl\b|\bwren\b|\bfinch\b|\bswallow\b/i, 'the bird'],
  ['fox', /\bfoxes?\b|\bfox\b/i, 'the fox'],
  ['mouse', /\bmice\b|\bmouse\b|\bvole\b|\bshrew\b/i, 'the mouse'],
  ['turtle', /\bturtles?\b|\btortoises?\b|\bterrapin\b/i, 'the turtle'],
  ['gecko', /\bgeckos?\b|\blizards?\b|\bskinks?\b/i, 'the gecko'],
  ['star', /\bstars?\b/i, 'the star'],
  ['human', /\bgirl\b|\bboy\b|\bwoman\b|\bman\b|\bchild\b|\bkid\b|\bperson\b|\bfriend\b|\bmother\b|\bfather\b|\bgrandma\b|\bgrandpa\b/i, 'the child'],
];

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const narrationOf = (text) => String(text).replace(/[“"'][^”"']*[”"']/g, ' ');

function placeOf(text, prev) {
  for (const [name, re] of PLACES) if (re.test(text)) return name;
  return prev || 'paper';
}

// `Mira: Hello.` / `“Hello,” said the rabbit.` / narration
function readLine(text) {
  const named = /^\s*([A-Z][\w'’-]{1,18})\s*:\s*(.+)$/.exec(text);
  if (named) {
    const q = /[“"']([^”"']{2,})[”"']/.exec(named[2]);
    return { name: named[1], speech: (q ? q[1] : named[2]).trim(), quoted: true };
  }
  const q = /[“"']([^”"']{2,})[”"']/.exec(text);
  if (q) {
    const outside = text.replace(q[0], ' ');
    const kind = KINDS.find(([, re]) => re.test(outside)) || (KINDS.find(([, re]) => re.test(text)));
    const nameM = /\b(?:said|says|asked|asks|whispered|whispers|shouted|shouts|cried|cries|replied|replies)\s+([A-Z][\w'’-]{1,18})/.exec(outside);
    return { name: nameM ? nameM[1] : kind ? kind[2] : null, speech: q[1].trim(), quoted: true };
  }
  return { speech: text.trim(), quoted: false };
}

const EMOTION = [
  [/!$|!["”']?$|\b(joy|hooray|amazing|wonderful|yes!)\b/i, 'excited'],
  [/\?["”']?$|\b(wonder|curious|why|what if)\b/i, 'wonder'],
  [/\b(sad|cold|alone|lonely|lost|afraid|scared|dark|tears?|hid|hidden)\b/i, 'sad'],
  [/\brain\b|\bdrank\b|\bdrink\b/i, 'soft'],
  [/\b(angry|shout|furious|no!)\b/i, 'angry'],
  [/\b(gently|soft|quiet|slow|tender|warm|hush)\b/i, 'soft'],
];

const ACTIONS = [
  [/\b(walks?|walked|walking|wanders?|strolls?|goes|went|travels?|follows?|carries?|carried|brings?|brought)\b/i, 'walk'],
  [/\b(runs?|ran|running|rushes?|rushed|dashes?|sprints?)\b/i, 'run'],
  [/\b(reaches?|reached|reaching|touches?|touched|holds?|held|grabs?|picks?|lifts?|digs?|dug|digging|scrapes?)\b/i, 'reach'],
  [/\b(waves?|waved|waving|greets?|hello)\b/i, 'wave'],
  [/\b(points?|pointed|shows?|showed)\b/i, 'point'],
  [/\b(hops?|hopped|jumps?|jumped|leaps?|leapt|bounces?)\b/i, 'hop'],
  [/\b(falls?|fell|falling|drops?|dropped|lands?|landed|sinks?)\b/i, 'fall'],
  [/\b(rises?|rose|rising|climbs?|climbed|soars?|soared|flies?|flew|flying)\b/i, 'rise'],
  [/\b(sits?|sat|kneels?|rests?|sleeps?|slept|waits?|stood|stands?)\b/i, 'idle'],
  [/\b(looks?|looked|watches?|watched|sees?|saw|stares?|turns?|turned)\b/i, 'look'],
  [/\b(hugs?|hugged|embraces?|comforts?|helps?)\b/i, 'hug'],
];

function emotionOf(t) {
  for (const [re, name] of EMOTION) if (re.test(t)) return name;
  return 'neutral';
}
function actionOf(t) {
  // weather falls; a character does not. "The first rain fell" must not become a fall action.
  if (/\b(rain|snow|leaves|petals|light|night|dusk|darkness|shadow|silence)\b[^.]*\b(fell|falls|falling)\b/i.test(t)) return 'idle';
  for (const [re, name] of ACTIONS) if (re.test(t)) return name;
  return 'idle';
}

// A proper name can carry its kind in the narration: "Tula the turtle walked". A speaker line
// ("Tula: ...") then resolves to the turtle rig instead of falling back to a human. One name per
// kind also lets a generic mention ("the turtle") join the named character in the same story.
function kindHints(beats) {
  const byName = new Map();
  const byKind = new Map();
  const kindOfWord = (word) => (KINDS.find(([, re]) => re.test(word)) || [])[0] || null;
  for (const b of beats) {
    for (const m of String(b.text).matchAll(/\b([A-Z][\w'’-]{1,18})\s+the\s+([a-z]{3,})/g)) {
      const kind = kindOfWord(m[2]);
      if (!kind) continue;
      byName.set(m[1], kind);
      if (!byKind.has(kind)) byKind.set(kind, new Set());
      byKind.get(kind).add(m[1]);
    }
    for (const m of String(b.text).matchAll(/\bthe\s+([a-z]{3,})\s+(?:named|called)\s+([A-Z][\w'’-]{1,18})/g)) {
      const kind = kindOfWord(m[1]);
      if (!kind) continue;
      byName.set(m[2], kind);
      if (!byKind.has(kind)) byKind.set(kind, new Set());
      byKind.get(kind).add(m[2]);
    }
  }
  return { byName, byKind };
}

export function analyze({ beats, title, piece = null }) {
  const lines = [];
  const cast = [];
  const byName = new Map();
  const hints = kindHints(beats);
  let protagonist = null;
  let set = null;

  const addCharacter = (name, kind) => {
    // a named animal is its own design; the generic "the turtle" joins the only turtle of the story,
    // so one story never ends up with a named turtle and a stock turtle in the same scene
    let generic = /^the\s/i.test(name) || name.toLowerCase() === kind;
    const sole = hints.byKind.get(kind);
    // a generic mention of the only named character of its kind is that character, not a second
    // stock puppet: the design, the palette and the voice stay one identity
    if (generic && sole && sole.size === 1) { name = [...sole][0]; generic = false; }
    const key = `${kind}:${generic ? '*' : name.toLowerCase()}`;
    if (byName.has(key)) return byName.get(key);
    if (generic) {
      const named = [...byName.entries()].find(([k]) => k.startsWith(`${kind}:`) && !k.endsWith(':*'));
      if (named) { byName.set(key, named[1]); return named[1]; }
    }
    // the design is created once and saved; the next run (or the next scene) reuses it
    const { entry } = ensureCharacter({ name, kind, piece });
    const c = {
      id: entry.id, name: entry.name, kind: entry.kind,
      look: entry.look, palette: entry.palette, voice: entry.voice,
      scale: entry.scale, hat: entry.hat, asset: entry.asset,
    };
    byName.set(key, c);
    cast.push(c);
    return c;
  };

  for (const [i, b] of beats.entries()) {
    const read = readLine(b.text);
    // a place or an action is named by the narration, never by the words a character says
    const outside = narrationOf(b.text);
    let speaker = null;
    if (read.name) {
      const kindHit = KINDS.find(([, re]) => re.test(read.name));
      const kind = kindHit ? kindHit[0] : (hints.byName.get(read.name) || 'human');
      speaker = addCharacter(read.name, kind);
    }
    // a proper name with its kind in the narration ("Elin the girl climbs") joins the cast before
    // the generic kind mention, so "the girl" resolves to Elin instead of creating a stock child
    for (const [nm, kind] of hints.byName) {
      if (new RegExp(`\\b${nm.replace(/[^a-z0-9]/gi, '')}\\b`, 'i').test(outside)) addCharacter(nm, kind);
    }
    // any character named or acting in the narration joins the cast (even without a line)
    for (const [kind, re, name] of KINDS) {
      if (re.test(outside) || (kind === 'human' && read.name && new RegExp(name, 'i').test(read.name))) addCharacter(name, kind);
    }
    const place = placeOf(outside, set);
    set = place;
    lines.push({
      i,
      kind: b.kind,
      text: read.quoted ? read.speech : b.text,      // the caption reads what is said
      speech: read.speech,                             // the voice says this
      dialogue: Boolean(speaker),
      speaker: speaker ? speaker.id : null,
      emotion: emotionOf(read.speech),
      action: speaker ? 'talk' : actionOf(outside),
      set: place,
      dur: b.dur,
    });
  }
  // the protagonist is the first named or kinded character; narration follows them
  if (cast.length) protagonist = cast[0].id;
  for (const L of lines) {
    const on = [];
    if (L.speaker) on.push(L.speaker);
    if (protagonist && !on.includes(protagonist)) on.push(protagonist);
    for (const c of cast) if (!on.includes(c.id) && new RegExp(`\\b${c.name.replace(/^the /i, '').replace(/[^a-z0-9]/gi, '')}`, 'i').test(L.text)) on.push(c.id);
    // "both of them drank" is about the whole cast, even when no name is repeated
    if (/\b(both|them|together|each other|the two|pair)\b/i.test(L.text)) for (const c of cast) if (!on.includes(c.id)) on.push(c.id);
    L.on = on.slice(0, 3);
  }

  // scenes: consecutive lines in one place. A run of three or more lines that never names a place
  // joins the scene before it, so a story does not change world on every line.
  for (let i = 0; i < lines.length - 2; i++) {
    if (lines[i].set !== lines[i + 1].set || lines[i + 1].set !== lines[i + 2].set) continue;
    const unnamed = [lines[i], lines[i + 1], lines[i + 2]].every((L) => !placeOf(narrationOf(beats[L.i].text), null));
    if (!unnamed) continue;
    const keep = i > 0 ? lines[i - 1].set : lines[i].set;
    for (let k = i; k < lines.length && !placeOf(narrationOf(beats[lines[k].i].text), null); k++) lines[k].set = keep;
  }
  const scenes = [];
  for (const L of lines) {
    const last = scenes[scenes.length - 1];
    if (last && last.set === L.set) last.to = L.i;
    else scenes.push({ id: scenes.length + 1, set: L.set, from: L.i, to: L.i });
  }
  // ---- the emotional arc: read the mood and the action of every line, find the low point and the
  // turn after it, and let that shape the light. Two scripts of one length no longer get the same
  // straight ramp: a story that goes down and comes back is lit that way, and the score changes key.
  const arc = readArc(lines);
  lines.forEach((L) => { L.light = arc.curve[L.i]; L.arcPhase = arc.phases[L.i]; });
  if (lines.length) { lines[lines.length - 1].light = 1; lines[0].light = Math.max(lines[0].light, 0.5); }
  arc.curve[0] = lines[0].light; arc.curve[arc.curve.length - 1] = lines[lines.length - 1].light;
  // the closing beat is held, not travelled: an idiomatic verb ("the wind goes quiet") must not
  // turn the last line into a walk out of frame
  if (lines.length) lines[lines.length - 1].action = lines[lines.length - 1].dialogue ? 'talk' : 'idle';
  for (const s of scenes) {
    s.name = `${cap(s.set)} ${s.id}`;
    s.light = lines[s.from].light;
  }

  return { title, cast, lines, scenes, protagonist, set, arc };
}

// One score per line, from the emotion the reader found and the body the line asks for. The low
// point is the saddest or heaviest line; the turn is the first line after it that lifts. A film
// with no low has no dip, so a happy story is not lit like a sad one.
const VALENCE = { excited: 1, wonder: 0.55, soft: 0.25, neutral: 0, angry: -0.5, sad: -0.85 };
const ACT_VALENCE = { fall: -0.6, rise: 0.6, hop: 0.45, hug: 0.5, wave: 0.35, run: 0.25, reach: 0.2, walk: 0.1, point: 0.2, look: 0.05, idle: 0, talk: 0 };
const clamp01 = (x) => Math.max(0, Math.min(1, x));

function readArc(lines) {
  const score = lines.map((L) =>
    (VALENCE[L.emotion] ?? 0) + (ACT_VALENCE[L.action] ?? 0)
    + (/!\s*["”']?$/.test(L.text) ? 0.15 : 0)
    - (/\b(alone|lost|dark|cold|empty|no one|nowhere|tired|far away)\b/i.test(L.text) ? 0.15 : 0));
  let low = -1;
  for (let i = 0; i < score.length; i++) if (low < 0 || score[i] < score[low]) low = i;
  if (low < 0 || score[low] > -0.25 || lines.length < 3) low = -1;
  let turn = -1;
  if (low >= 0) for (let i = low + 1; i < score.length; i++) if (score[i] > 0.1) { turn = i; break; }
  const curve = lines.map((L, i) => {
    const p = lines.length > 1 ? i / (lines.length - 1) : 1;
    const ease = 1 - (1 - p) * (1 - p);
    let light = 0.24 + 0.5 * ease + 0.16 * clamp01((score[i] + 1) / 2);
    if (low >= 0) {
      const d = Math.abs(i - low) / Math.max(1, lines.length - 1);
      light -= 0.22 * Math.exp(-(d * d) / 0.045);
    }
    return +Math.min(1, Math.max(0.16, light)).toFixed(3);
  });
  const phases = lines.map((_, i) => {
    if (i === lines.length - 1) return 'payoff';
    if (low >= 0 && i === low) return 'low';
    if (low >= 0 && turn >= 0 && i >= turn) return 'rise';
    if (low >= 0 && i < low) return 'setup';
    return 'journey';
  });
  return { score, low, turn, curve, phases, mood: low >= 0 ? (turn >= 0 ? 'down then up' : 'down') : 'up' };
}
