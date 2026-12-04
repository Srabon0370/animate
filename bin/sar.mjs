#!/usr/bin/env node
// SAR — script animation render.
//   SAR -V script.txt      vertical 9:16 (1080x1920)
//   SAR -H script.txt      horizontal 16:9 (1920x1080)
// A script line becomes a shot: cut on the 8th grid, captions written on, a score under it,
// a measured review, then the MP4 is uploaded to a mobile download page.
import fs from 'node:fs';
import path from 'node:path';
import { parseScript } from '../lib/script.mjs';
import { compose, slugify, ROOT, FORMATS } from '../lib/compose.mjs';
import { setupPath, build, textcheck, exportVideo, makeVoice, makePoster, review, probe, cleanFrames } from '../lib/render.mjs';
import { narrate } from '../lib/narrate.mjs';
import { publish } from '../lib/publish.mjs';

const USAGE = `SAR — script animation render

  SAR -V <script file>     vertical video (9:16, 1080x1920)
  SAR -H <script file>     horizontal video (16:9, 1920x1080)
  SAR publish <piece dir>  upload an already-rendered piece

options
  --style cut-paper  style kit (only cut-paper is wired so far)
  --bpm <n>          tempo and cut grid (default 120)
  --name <slug>      piece folder name
  --workers <n>      parallel render pages (default 4)
  --no-publish       render only, no upload
  --no-review        skip the measured review pass
  --keep-frames      keep the rendered PNG frames
  --cap-scale <n>    multiply caption size (auto-shrinks on text overflow)
  --voice <name>     narrator: andrew (default), brian, ryan, william, or an Edge voice ShortName
  --no-voice         render silent (the score alone, no narrator)`;

const VALUED = new Set(['format', 'style', 'bpm', 'name', 'workers', 'cap-scale']);

// -V / -H (or --vertical / --horizontal) are switches, --key value (or --key=value) take a value,
// everything else is a positional (the subcommand and the script path).
function parseArgs(argv) {
  const flags = new Set(), options = new Map(), positionals = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-V' || a === '--vertical') flags.add('vertical');
    else if (a === '-H' || a === '--horizontal') flags.add('horizontal');
    else if (a.startsWith('--')) {
      const [key, inline] = a.slice(2).split('=');
      if (VALUED.has(key)) options.set(key, inline ?? argv[++i]);
      else flags.add(key);
    } else positionals.push(a);
  }
  return { flags, options, positionals };
}

const { flags, options, positionals } = parseArgs(process.argv.slice(2));
const has = (name) => flags.has(name);
const opt = (name, dflt) => (options.get(name) ?? dflt);

setupPath();

const stamp = (t0) => `${((Date.now() - t0) / 1000).toFixed(1)}s`;
const say = (s) => console.log(`sar  ${s}`);

async function doPublish(pieceDir, { format, title, duration, checks }) {
  const video = ['share.mp4', 'final.mp4'].map((f) => path.join(pieceDir, 'renders', f)).find((f) => fs.existsSync(f));
  if (!video) throw new Error(`no render in ${pieceDir}/renders — run SAR on the script first`);
  const poster = path.join(pieceDir, 'renders', 'poster.jpg');
  return publish({ video, poster: fs.existsSync(poster) ? poster : null, title, format, duration, checks });
}

async function main() {
  const t0 = Date.now();

  if (positionals[0] === 'publish') {
    const pieceDir = path.resolve(positionals[1] || '');
    const meta = JSON.parse(fs.readFileSync(path.join(pieceDir, 'piece.json'), 'utf8'));
    const res = await doPublish(pieceDir, { format: meta.formats?.[0] || (meta.format.width > meta.format.height ? '16:9' : '9:16'), title: meta.title, duration: meta.format.duration, checks: 'manual' });
    say(`download: ${res.download}`);
    say(`gallery:  ${res.gallery}`);
    return;
  }

  const scriptPath = positionals[0];
  if (!scriptPath) { console.error(USAGE); process.exit(2); }
  const raw = fs.readFileSync(path.resolve(scriptPath), 'utf8');
  const parsed = parseScript(raw);

  const format = opt('format', has('horizontal') ? '16:9' : '9:16');
  if (!FORMATS[format]) throw new Error(`unknown format "${format}"`);
  const bpm = Number(opt('bpm', parsed.meta.bpm || 120));
  const style = opt('style', parsed.meta.style || 'cut-paper');
  if (style !== 'cut-paper') throw new Error(`only the cut-paper style is wired for script rendering so far (got "${style}")`);
  const workers = Number(opt('workers', 4));
  const title = parsed.meta.title || parsed.title;
  const slug = opt('name', slugify(title));
  const dir = path.join(ROOT, 'pieces', slug);

  say(`${parsed.beats.length} lines -> ${format} (${FORMATS[format].join('x')}) at ${bpm} BPM, style ${style}`);
  say('beats:\n' + parsed.beats.map((b) => `       ${b.dur.toFixed(1)}s  ${b.text}`).join('\n'));

  // the narrator first: her takes become the clock the picture cuts against
  let voice = null;
  if (!has('no-voice')) {
    try {
      fs.mkdirSync(dir, { recursive: true });
      const n = await narrate({ dir, beats: parsed.beats, voice: opt('voice', 'andrew') });
      say(`narrator: ${n.voice} (free Edge neural voice, no key), ${n.takes.length} takes`);
      const v = makeVoice(dir);
      say(`voice: ${v.lines.length} lines, ${v.duration.toFixed(2)}s; the picture cuts with the voice`);
      voice = { lines: v.lines, duration: v.duration };
    } catch (e) {
      say(`narrator skipped: ${e.message} — rendering silent`);
    }
  }

  let capScale = Number(opt('cap-scale', 1));
  let result = compose({ beats: parsed.beats, title, format, bpm, style, dir, capScale, voice });
  say(`piece: ${path.relative(ROOT, dir)}  ${result.duration.toFixed(2)}s, payoff at ${result.payT.toFixed(2)}s`);

  let checks = 'text: n/a';
  for (let attempt = 0; attempt < 3; attempt++) {
    say(`build (attempt ${attempt + 1})`);
    build(dir);
    const tc = textcheck(dir, format);
    say(tc.line);
    if (tc.ok) { checks = tc.line; break; }
    for (const issue of tc.issues.slice(0, 6)) say(`       ${issue.trim()}`);
    if (attempt === 2) { checks = tc.line; break; }
    capScale *= 0.86;
    say(`caption text overflow -> shrinking captions to ${(capScale * 100).toFixed(0)}% and rebuilding`);
    result = compose({ beats: parsed.beats, title, format, bpm, style, dir, capScale, voice });
  }

  say(`render (${workers} workers)`);
  const exp = exportVideo(dir, { format, workers, noCaptions: Boolean(voice) });
  const info = probe(exp.video);
  say(`video: ${path.relative(ROOT, exp.video)}  ${info.width}x${info.height}  ${info.duration.toFixed(2)}s  ${(info.bytes / 1e6).toFixed(1)} MB`);
  const poster = makePoster(dir, exp.video, Math.min(info.duration - 0.15, result.payT + 0.45));
  if (poster) say(`poster: ${path.relative(ROOT, poster)}`);

  if (!has('no-review')) {
    say('review (measured checks)');
    const rv = review(dir, format);
    for (const line of rv.summary) say(`  ${line.trim()}`);
    say(`  full report: ${path.relative(ROOT, rv.file)}`);
  }

  if (!has('keep-frames')) cleanFrames(dir);

  if (has('no-publish')) {
    say(`done in ${stamp(t0)} — ${path.resolve(exp.video)}`);
    return;
  }
  try {
    say('uploading');
    const res = await doPublish(dir, { format, title, duration: info.duration, checks });
    say(`download: ${res.download}`);
    say(`gallery:  ${res.gallery}`);
    say(`done in ${stamp(t0)}`);
  } catch (e) {
    say(`upload skipped: ${e.message}`);
    say(`rendered file: ${path.resolve(exp.video)}`);
  }
}

main().catch((e) => { console.error(`sar: ${e.message}`); process.exit(1); });
