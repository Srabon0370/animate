// Script story -> a complete piece directory (head, scenes, score, bridges, piece.json)
// for the repo's build/export tools. No approvals, no agent: everything below is generated.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(HERE, '..');
export const SKILL = path.join(ROOT, 'plugins/animate/skills/animate');
// the scene runtime is written in readable parts and concatenated into the piece in this order
const SCENE_RUNTIME = ['core.js', 'sets.js', 'props.js', 'rig.js', 'shots.js']
  .map((f) => fs.readFileSync(path.join(HERE, 'scene', f), 'utf8')).join('\n');

export const FORMATS = { '9:16': [1080, 1920], '16:9': [1920, 1080] };
const SAFE = {
  '9:16': { top: 240, bottom: 420, right: 140 },
  '16:9': { top: 80, bottom: 110, right: 60 },
};

// a direction is always present so a piece can be composed by hand; the director fills the real ones
function fallbackDir(i, count, kind, text) {
  return {
    i, kind, text,
    shot: i === 0 ? 'stage' : i === count - 1 ? 'payoff' : 'wide',
    set: 'paper', light: 0.5, seed: `fallback::${i}`, rays: 8, mood: kind === 'title' ? 'wow' : 'smile',
    motion: false, action: 'idle', subject: null, props: ['star'],
    focus: [0.5, 0.45], zoom: [1, 1.05], pan: [0, 0],
  };
}

export function slugify(s) {
  return String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 42) || 'piece';
}

// durations onto the 8th grid (used only for a silent script; with a voice the voice is the clock)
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

// with narration the voice is the clock: each picture cut lands just before its line, on the 8th grid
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

function head({ format, bpm, beats, timeline, title, W, H, FPS }) {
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
const FPS = ${FPS}, [W, H] = FORMATS[FORMAT] || FORMATS['${format}'];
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

function score(beats, dirs, story) {
  const payT = beats[beats.length - 1].t0;
  // the arc asks for a minor colour under the low point when the story turns back up after it,
  // and open D major from the turn to the held payoff chord
  const turn = story?.arc?.turn ?? -1;
  const minor = Number.isFinite(turn) && turn > 0 && turn < beats.length - 1;
  const journeyChord = minor ? "['B2', 'Fs3', 'D4']" : "['D3', 'A3', 'Fs4']";
  // sound design, synthesized here (free, no library, no licence): a paper swish as each sheet is
  // placed, a rustle under a line about paper, a footstep under a walk. Lines drive it, not a bed.
  const paperish = (t) => /paper|fold|sheet|page|crease|corner|cut/i.test(t);
  const swishes = beats.slice(1).map((b, i) => `  sweep(${(b.t0 - 0.22).toFixed(3)}, ${(b.t0 - 0.02).toFixed(3)}, 0.010, 2600, 900, ${i % 2 ? -0.2 : 0.2});`);
  const rustles = beats.filter((b) => paperish(b.text))
    .map((b) => `  noiseHit(${(b.t0 + 0.12).toFixed(3)}, 0.22, 'bandpass', 3200, 0.7, 0.03, 0, 0.12, 1400);`);

  // ambience: one bed per scene, chosen by the place. Crickets, birds, wind, room tone.
  const runs = [];
  for (const b of beats) {
    const set = dirs[b.i].set;
    const last = runs[runs.length - 1];
    if (last && last.set === set) last.t1 = b.t1; else runs.push({ set, t0: b.t0, t1: b.t1 });
  }
  let seed = 20251; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const amb = [];
  for (const r of runs) {
    const a = +(r.t0 + 0.04).toFixed(2), b = +(Math.max(a + 0.8, r.t1 - 0.06)).toFixed(2);
    if (r.set === 'night') {
      amb.push(`  sweep(${a}, ${b}, 0.009, 420, 170, -0.3);`);
      for (let t = a + 0.3; t < b - 0.2; t += 0.65 + rnd() * 0.9) {
        const f = 3300 + rnd() * 900;
        amb.push(`  blip(${t.toFixed(2)}, ${f.toFixed(0)}, ${(f + 420).toFixed(0)}, 0.035, 0.011, ${(rnd() * 1.6 - 0.8).toFixed(2)});`);
      }
    } else if (r.set === 'meadow') {
      amb.push(`  sweep(${a}, ${b}, 0.005, 900, 620, 0.2);`);
      for (let t = a + 0.4; t < b - 0.3; t += 1.5 + rnd() * 1.7) {
        const f = 2100 + rnd() * 700;
        amb.push(`  blip(${t.toFixed(2)}, ${f.toFixed(0)}, ${(f * 1.5).toFixed(0)}, 0.07, 0.014, ${(rnd() * 1.4 - 0.7).toFixed(2)});`);
      }
    } else if (r.set === 'forest') {
      amb.push(`  sweep(${a}, ${b}, 0.011, 300, 110, -0.2);`);
      amb.push(`  noiseHit(${a}, ${Math.min(3, b - a).toFixed(2)}, 'bandpass', 900, 0.6, 0.006, 0.3, 0.2);`);
      for (let t = a + 0.7; t < b - 0.4; t += 1.9 + rnd() * 1.6) amb.push(`  blip(${t.toFixed(2)}, ${(700 + rnd() * 200).toFixed(0)}, ${(520 + rnd() * 160).toFixed(0)}, 0.12, 0.010, 0.35);`);
    } else if (r.set === 'desert') {
      // dry wind over sand, and a low tick as grains hit the paper
      amb.push(`  sweep(${a}, ${b}, 0.010, 760, 300, 0.25);`);
      amb.push(`  noiseHit(${a}, ${Math.min(3, b - a).toFixed(2)}, 'bandpass', 2100, 0.45, 0.003, 0.1, 0.16);`);
      for (let t = a + 0.6; t < b - 0.4; t += 1.4 + rnd() * 1.6) amb.push(`  blip(${t.toFixed(2)}, ${(1500 + rnd() * 500).toFixed(0)}, ${(1900 + rnd() * 400).toFixed(0)}, 0.015, 0.005, ${(rnd() * 1.2 - 0.6).toFixed(2)});`);
    } else if (r.set === 'snow') {
      // a low winter wind, a soft band of air, and tiny flakes that tick against the paper
      amb.push(`  sweep(${a}, ${b}, 0.012, 520, 210, -0.15);`);
      amb.push(`  noiseHit(${a}, ${Math.min(3, b - a).toFixed(2)}, 'bandpass', 1500, 0.5, 0.004, 0.2, 0.18);`);
      for (let t = a + 0.5; t < b - 0.4; t += 1.2 + rnd() * 1.4) amb.push(`  blip(${t.toFixed(2)}, ${(2400 + rnd() * 700).toFixed(0)}, ${(3100 + rnd() * 500).toFixed(0)}, 0.02, 0.006, ${(rnd() * 1.2 - 0.6).toFixed(2)});`);
    } else if (r.set === 'coast') {
      // ocean wind, a low surf band, and occasional gull cries across the water
      amb.push(`  sweep(${a}, ${b}, 0.010, 520, 220, -0.2);`);
      amb.push(`  noiseHit(${a}, ${Math.min(3, b - a).toFixed(2)}, 'lowpass', 420, 0.7, 0.006, 0.1, 0.2, 1400);`);
      for (let t = a + 1.0; t < b - 0.6; t += 3.4 + rnd() * 2.6) {
        const f = 1400 + rnd() * 500;
        amb.push(`  blip(${t.toFixed(2)}, ${f.toFixed(0)}, ${(f * 1.7).toFixed(0)}, 0.22, 0.012, ${(rnd() * 1.2 - 0.6).toFixed(2)});`);
      }
    } else if (r.set === 'sky') {
      amb.push(`  sweep(${a}, ${b}, 0.011, 700, 300, 0.1);`);
    } else {
      amb.push(`  noiseHit(${a}, ${Math.min(2.5, b - a).toFixed(2)}, 'lowpass', 500, 0.5, 0.004, 0, 0.08);`);
    }
  }
  // footsteps under a walk or a run, on the step cycle
  const steps = [];
  for (const b of beats) {
    const action = dirs[b.i].action || '';
    if (!/^(walk|run)$/.test(action)) continue;
    const per = action === 'run' ? 0.26 : 0.34, n = Math.max(2, Math.floor((b.t1 - b.t0) / per));
    for (let k = 0; k < n; k++) steps.push(`  noiseHit(${(b.t0 + 0.1 + k * per).toFixed(2)}, 0.055, 'lowpass', 380, 0.8, ${k % 2 ? 0.02 : 0.028}, ${k % 2 ? 0.15 : -0.15}, 0.05);`);
  }
  // rain under the lines that say it rains: a soft high band, not a downpour effect
  const rain = beats.filter((b) => /\brain|storm|drizzle|downpour/i.test(b.text))
    .map((b) => `  noiseHit(${b.t0.toFixed(2)}, ${Math.max(0.8, b.t1 - b.t0).toFixed(2)}, 'highpass', 3200, 0.5, 0.004, 0.1, 0.1);`);
  // low thunder under the lines that name thunder or lightning
  const thunder = beats.filter((b) => /thunder|lightning/i.test(b.text))
    .map((b) => `  noiseHit(${(b.t0 + 0.35).toFixed(2)}, 1.8, 'lowpass', 110, 0.8, 0.016, -0.15, 0.2, 70);`);
  const sfx = [...swishes, ...rustles, ...steps, ...rain, ...thunder].join('\n');
  const notes = ['D5', 'A4', 'Fs5', 'E5', 'B4', 'D5', 'A4', 'Fs4'];
  const plucks = beats.slice(1).filter((b) => b.t0 <= payT - 1.45)
    .map((b, i) => `  pluck(${b.t0.toFixed(3)}, nz('${notes[i % notes.length]}'), 0.13, ${(-0.2 + 0.1 * (i % 4)).toFixed(2)}, 0.5, 2600, 0.28);`);
  return `  // =====================================================================
  //  SCORE — generated by SAR. Pad under the journey, a real silence before the payoff,
  //  the loudest hit on the last line, then a held chord, ambience and foley by shot.
  // =====================================================================
  const T = TIMELINE;
  const PAY = ${payT.toFixed(3)};
  to = 'm';
  pad(0, PAY - 1.15, ${journeyChord}, 0.05, { type: 'triangle', cut: 950, att: 0.5, rel: 0.3, send: 0.25 });
${plucks.join('\n')}
  // ambience: the place under the scene
${amb.join('\n')}
  to = 's';
  sweep(PAY - 1.35, PAY - 1.05, 0.008, 500, 2600, 0);
  // the picture's own foley: paper on every cut, rustle under paper lines, feet under walks
${sfx}
  noiseHit(PAY, 0.06, 'highpass', 5200, 0.9, 0.05, 0.15);
  to = 'm';
  chime(PAY, [nz('D5'), nz('A5'), nz('D6')], 0.2);
  sub(PAY, 0.5);
  pad(PAY, DURATION + 0.02, ['D3', 'A3', 'D4', 'Fs4'], 0.085, { cut: 1500, att: 0.03, rel: 0.6, send: 0.45 });
`;
}

export function compose({ story, title, format = '9:16', bpm = 120, style = 'cut-paper', dir, capScale = 1, voice = null, plan = [], assets = null, draft = false }) {
  if (!FORMATS[format]) throw new Error(`unknown format "${format}" (9:16 or 16:9)`);
  const source = story.lines;
  const beats = voice ? layOutVoice(source, voice.lines, voice.duration, bpm) : layOut(source, bpm);
  const duration = voice ? voice.duration : beats[beats.length - 1].t1;
  const payT = beats[beats.length - 1].t0;
  // draft: half the frame and half the frame rate, for a fast look. The final render is unchanged.
  const scale = draft ? 0.5 : 1;
  const [FW, FH] = FORMATS[format];
  const W = Math.round(FW * scale), H = Math.round(FH * scale);
  const FPS = draft ? 12 : 24;
  const safe = Object.fromEntries(Object.entries(SAFE[format]).map(([k, v]) => [k, Math.round(v * scale)]));
  const frames = Math.round(+duration.toFixed(3) * FPS);
  const direction = (i) => plan[i] || fallbackDir(i, beats.length, source[i].kind, source[i].text);
  // a place brings its own small life (flowers in a meadow, trees in a forest); the director's props join them
  const dirAt = (i) => {
    const d = direction(i);
    const env = assets?.envs?.[d.set];
    const props = [...new Set([...(env?.props || []), ...(d.props || [])])].slice(0, 6);
    return { ...d, props };
  };

  const data = {
    title,
    assets,
    cast: story.cast || [],
    protagonist: story.protagonist || null,
    scenes: story.scenes || [],
    lines: source.map((L) => ({ i: L.i, text: L.text, speech: L.speech, speaker: L.speaker, dialogue: L.dialogue, emotion: L.emotion, action: L.action, set: L.set, on: L.on || [] })),
    beats: beats.map((b, i) => ({
      i, kind: b.kind, text: b.text, t0: b.t0, t1: b.t1,
      dir: dirAt(i),
      capScale,
    })),
  };

  const cuts = beats.slice(1).map((b) => b.t0);
  const timeline = {
    width: W,
    height: H,
    fps: FPS,
    bpm,
    duration: +duration.toFixed(3),
    frames,
    loop: frames / FPS,
    safe,
    aspect: format,
    format: 'paper-cut',
    shots: beats.map((b, i) => ({
      id: i + 1,
      key: b.kind + b.i,
      era: i,
      t0: b.t0,
      t1: b.t1,
      shot: dirAt(i).shot,
      set: dirAt(i).set,
      speaker: source[i].speaker,
      dialogue: source[i].dialogue,
      action: source[i].action,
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
      sound: source[i].dialogue ? `${source[i].speaker || 'dialogue'}: a character voice` : i === beats.length - 1 ? 'the loudest hit after the silence' : i === 0 ? 'a soft pad' : 'a pluck on the cut',
      next: i === beats.length - 1 ? 'ends held' : `cut on the next 8th · ${source[i].action} · ${dirAt(i).shot} in ${dirAt(i).set}`,
    })),
  };

  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'src/head.html'), head({ format, bpm, beats, timeline, title, W, H, FPS }));
  fs.writeFileSync(path.join(dir, 'src/scenes.js'), `const SAR = ${JSON.stringify(data, null, 1)};\n\n${SCENE_RUNTIME}`);
  fs.writeFileSync(path.join(dir, 'src/score.js'), score(beats, beats.map((b, i) => dirAt(i)), story));
  fs.writeFileSync(path.join(dir, 'src/bridges.js'), `// generated by SAR: hard cuts only\nconst BRIDGES = [];\nconst ERA_BG = ${JSON.stringify(data.beats.map(() => '#efe5cf'))};\n`);
  fs.writeFileSync(path.join(dir, 'storyboard.json'), JSON.stringify({
    title,
    format,
    cast: data.cast.map((c) => ({ id: c.id, name: c.name, kind: c.kind, voice: c.voice })),
    scenes: data.scenes,
    shots: timeline.shots.map((s, i) => ({ ...s, direction: { light: dirAt(i).light, props: dirAt(i).props, subject: dirAt(i).subject } })),
  }, null, 2) + '\n');

  const meta = {
    name: path.basename(dir),
    title,
    format: { width: W, height: H, fps: FPS, bpm, duration: +duration.toFixed(3), frames },
    formats: [format],
    storyFormat: 'paper-cut scenes (script lines, hard cuts on the 8th grid)',
    style,
    generated: 'SAR',
    cast: data.cast.map((c) => ({ id: c.id, name: c.name, kind: c.kind })),
    direction: beats.map((b, i) => ({ line: i + 1, shot: dirAt(i).shot, set: dirAt(i).set, light: dirAt(i).light })),
    review: { safe, refs: {} },
  };
  if (voice) meta.voice = { file: 'voice/voice.wav', music: -13, gain: 0 };
  fs.writeFileSync(path.join(dir, 'piece.json'), JSON.stringify(meta, null, 2) + '\n');

  return { dir, meta, beats, cuts, duration, payT, format, bpm, data };
}
