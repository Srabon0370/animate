// Script beats -> a complete piece directory (head, scenes, score, bridges, piece.json)
// for the repo's build/export tools. No approvals, no agent: everything below is generated.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(HERE, '..');
export const SKILL = path.join(ROOT, 'plugins/animate/skills/animate');
const SCENE_RUNTIME = fs.readFileSync(path.join(HERE, 'sar-scene.js'), 'utf8');

export const FORMATS = { '9:16': [1080, 1920], '16:9': [1920, 1080] };
const SAFE = {
  '9:16': { top: 240, bottom: 420, right: 140 },
  '16:9': { top: 80, bottom: 110, right: 60 },
};

// one palette per shot, cycling
const LOOKS = [
  { bg: '#a9d9c6', card: '#f6cf55', patCol: 'rgba(255,255,255,0.20)' },
  { bg: '#cfe2ee', card: '#ec7a4f', patCol: 'rgba(255,255,255,0.28)' },
  { bg: '#f3ead6', card: '#3f9f9a', patCol: 'rgba(120,90,50,0.10)' },
  { bg: '#f8c3d4', card: '#8c7ad8', patCol: 'rgba(255,255,255,0.24)' },
  { bg: '#e9e2f5', card: '#d9a441', patCol: 'rgba(120,90,180,0.10)' },
  { bg: '#fbf6ea', card: '#4c6fb5', patCol: 'rgba(120,90,50,0.10)' },
];

// the look of one shot: paper colour, accent card, background pattern, the hero's rays and face.
// the end is the start, changed: the last shot returns to the first sheet with a different card.
function paletteFor(i, count, kind) {
  const look = LOOKS[i % LOOKS.length];
  const last = i === count - 1;
  return {
    bg: last ? LOOKS[0].bg : look.bg,
    card: last ? LOOKS[2].card : look.card,
    pat: i % 4,
    patCol: look.patCol,
    rays: Math.min(13, 7 + i),
    mood: kind === 'title' ? 'wow' : last ? 'happy' : 'smile',
  };
}

export function slugify(s) {
  return String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 42) || 'piece';
}

// durations onto the 8th grid: cuts land within half a frame of the beat check
function layOut(beats, bpm) {
  const E8 = 30 / bpm;
  const q = (x) => Math.max(E8, Math.round(x / E8) * E8);
  let t = 0;
  return beats.map((b, i) => {
    const dur = Math.max(E8, q(b.dur));
    const out = { ...b, i, t0: +t.toFixed(4), t1: +(t + dur).toFixed(4), dur: +dur.toFixed(4) };
    t += dur;
    return out;
  });
}

// with a narrator the voice is the clock: each picture cut lands just before its line, still on the 8th grid
function layOutVoice(beats, lines, total, bpm) {
  const E8 = 30 / bpm;
  const snap = (t) => Math.max(0, Math.floor((t + 1e-6) / E8) * E8);
  const last = beats.length - 1;
  let prev = -1;
  const out = beats.map((b, i) => {
    const L = lines[i];
    // the payoff shot opens well before its line, so the silence before it is on screen
    let t0 = i === 0 ? 0 : snap(L.t0 - (i === last ? 0.5 : 0.15));
    if (i > 0) t0 = Math.max(t0, +(prev + 0.5).toFixed(4));
    prev = t0;
    return { ...b, i, t0: +t0.toFixed(4) };
  });
  return out.map((b, i) => {
    const t1 = +(i === out.length - 1 ? total : out[i + 1].t0).toFixed(4);
    return { ...b, t1, dur: +(t1 - b.t0).toFixed(4) };
  });
}

function head({ format, bpm, beats, timeline, title }) {
  const [W, H] = FORMATS[format];
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title.replace(/[<>&]/g, '')}</title>
<style>
  html, body { margin: 0; height: 100%; background: #1b1714; overflow: hidden; }
  body { display: flex; align-items: center; justify-content: center; }
  canvas { max-width: 100vw; max-height: 100vh; width: auto; height: auto; display: block; cursor: pointer; }
</style>
</head>
<body>
<canvas id="c" width="${W}" height="${H}"></canvas>
<script>
"use strict";
// =====================================================================
//  SAR piece — generated from a script by lib/compose.mjs. Do not hand-edit;
//  change the script and re-run SAR. One beat per shot, hard cuts on the 8th grid.
// =====================================================================
const FORMATS = { '${format}': [${W}, ${H}] };
const FORMAT = new URLSearchParams(location.search).get('format') || '${format}';
const FPS = 24, [W, H] = FORMATS[FORMAT] || FORMATS['${format}'];
{ const cv = document.getElementById('c'); cv.width = W; cv.height = H; }
const BPM = ${bpm};
const DURATION = ${timeline.duration.toFixed(3)};
const NFRAMES = Math.round(DURATION * FPS), LOOP_T = NFRAMES / FPS;
const HAND = '"Caveat", "Comic Neue", "Ink Free", "Segoe Print", "Bradley Hand", "Chalkboard SE", "Comic Sans MS", "DejaVu Sans", cursive';
const ERA_LIST = [${beats.map((b) => `[${b.t0}, ${b.t1}, () => drawBeat(SAR.beats[${b.i}])]`).join(', ')}];
const TIMELINE = ${JSON.stringify(timeline, null, 1)};
const SAFE = TIMELINE.safe;
const CX = (W - SAFE.right) / 2;
window.TIMELINE = TIMELINE;
`;
}

function score(beats) {
  const payT = beats[beats.length - 1].t0;
  // sound design, synthesized here (free, no library, no licence): a paper swish as each sheet is placed,
  // a rustle under a line that is about paper, at every cut. Lines drive the choice, not a fixed bed.
  const paperish = (t) => /paper|fold|sheet|page|crease|corner|cut/i.test(t);
  const swishes = beats.slice(1).map((b, i) => `  sweep(${(b.t0 - 0.22).toFixed(3)}, ${(b.t0 - 0.02).toFixed(3)}, 0.010, 2600, 900, ${i % 2 ? -0.2 : 0.2});`);
  const rustles = beats.filter((b) => paperish(b.text))
    .map((b) => `  noiseHit(${(b.t0 + 0.12).toFixed(3)}, 0.22, 'bandpass', 3200, 0.7, 0.03, 0, 0.12, 1400);`);
  const sfx = [...swishes, ...rustles].join('\n');
  const notes = ['D5', 'A4', 'Fs5', 'E5', 'B4', 'D5', 'A4', 'Fs4'];
  const plucks = beats.slice(1).filter((b) => b.t0 <= payT - 1.45)
    .map((b, i) => `  pluck(${b.t0.toFixed(3)}, nz('${notes[i % notes.length]}'), 0.13, ${(-0.2 + 0.1 * (i % 4)).toFixed(2)}, 0.5, 2600, 0.28);`);
  return `  // =====================================================================
  //  SCORE — generated by SAR. Pad under the journey, a real silence before the payoff,
  //  the loudest hit on the last line, then a held chord.
  // =====================================================================
  const T = TIMELINE;
  const PAY = ${payT.toFixed(3)};
  to = 'm';
  pad(0, PAY - 1.15, ['D3', 'A3', 'Fs4'], 0.05, { type: 'triangle', cut: 950, att: 0.5, rel: 0.3, send: 0.25 });
${plucks.join('\n')}
  to = 's';
  sweep(PAY - 1.35, PAY - 1.05, 0.008, 500, 2600, 0);
  // the picture's own foley: paper on every cut, rustle under paper lines
${sfx}
  noiseHit(PAY, 0.06, 'highpass', 5200, 0.9, 0.05, 0.15);
  to = 'm';
  chime(PAY, [nz('D5'), nz('A5'), nz('D6')], 0.2);
  sub(PAY, 0.5);
  pad(PAY, DURATION + 0.02, ['D3', 'A3', 'D4', 'Fs4'], 0.085, { cut: 1500, att: 0.03, rel: 0.6, send: 0.45 });
`;
}

export function compose({ beats: parsed, title, format = '9:16', bpm = 120, style = 'cut-paper', dir, capScale = 1, voice = null }) {
  if (!FORMATS[format]) throw new Error(`unknown format "${format}" (9:16 or 16:9)`);
  const beats = voice ? layOutVoice(parsed, voice.lines, voice.duration, bpm) : layOut(parsed, bpm);
  const duration = voice ? voice.duration : beats[beats.length - 1].t1;
  const payT = beats[beats.length - 1].t0;
  const frames = Math.round(+duration.toFixed(3) * 24);

  const data = {
    title,
    beats: beats.map((b, i) => ({
      i, kind: b.kind, text: b.text, t0: b.t0, t1: b.t1,
      ...paletteFor(i, beats.length, b.kind),
      capScale,
    })),
  };

  const cuts = beats.slice(1).map((b) => b.t0);
  const timeline = {
    width: FORMATS[format][0],
    height: FORMATS[format][1],
    fps: 24,
    bpm,
    duration: +duration.toFixed(3),
    frames,
    loop: frames / 24,
    safe: SAFE[format],
    aspect: format,
    format: 'beat-cut',
    shots: beats.map((b, i) => ({
      id: i + 1,
      key: b.kind + b.i,
      era: i,
      t0: b.t0,
      t1: b.t1,
      title: b.text.length > 58 ? b.text.slice(0, 55) + '...' : b.text,
    })),
    cuts,
    morphs: [],
    cues: { payoff: payT },
    narration: voice ? voice.lines.map((L) => ({ t0: L.t0, t1: L.t1, text: L.text })) : [],
    acts: [
      { name: '1 Journey', role: 'journey', t0: 0, t1: +Math.max(0.5, payT - 1.1).toFixed(3) },
      { name: '2 Silence', role: 'silence', t0: +Math.max(0.5, payT - 1.1).toFixed(3), t1: payT },
      { name: '3 Payoff', role: 'gift', t0: payT, t1: duration },
    ],
    board: beats.map((b, i) => ({
      t: +(b.t0 + Math.min(0.5, b.dur / 2)).toFixed(2),
      title: b.text.length > 46 ? b.text.slice(0, 43) + '...' : b.text,
      sound: i === beats.length - 1 ? 'the loudest hit after the silence' : i === 0 ? 'a soft pad' : 'a pluck on the cut',
      next: i === beats.length - 1 ? 'ends held' : 'cut on the next 8th',
    })),
  };

  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'src/head.html'), head({ format, bpm, beats, timeline, title }));
  fs.writeFileSync(path.join(dir, 'src/scenes.js'), `const SAR = ${JSON.stringify(data, null, 1)};\n\n${SCENE_RUNTIME}`);
  fs.writeFileSync(path.join(dir, 'src/score.js'), score(beats));
  fs.writeFileSync(path.join(dir, 'src/bridges.js'), `// generated by SAR: hard cuts only\nconst BRIDGES = [];\nconst ERA_BG = ${JSON.stringify(data.beats.map((b) => b.bg))};\n`);

  const meta = {
    name: path.basename(dir),
    title,
    format: { width: FORMATS[format][0], height: FORMATS[format][1], fps: 24, bpm, duration: +duration.toFixed(3), frames },
    formats: [format],
    storyFormat: 'beat-cut (script lines, hard cuts on the 8th grid)',
    style,
    generated: 'SAR',
    review: { safe: SAFE[format], refs: {} },
  };
  if (voice) meta.voice = { file: 'voice/voice.wav', music: -13, gain: 0 };
  fs.writeFileSync(path.join(dir, 'piece.json'), JSON.stringify(meta, null, 2) + '\n');

  return { dir, meta, beats, cuts, duration, payT, format, bpm };
}
