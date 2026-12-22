#!/usr/bin/env node
// SAR — script animation render.
//   SAR -V script.txt      vertical 9:16 (1080x1920)
//   SAR -H script.txt      horizontal 16:9 (1920x1080)
//   SAR -V -H script.txt   both formats from one narrator
// A script line becomes a shot: cut on the 8th grid, captions written on, a score under it,
// a measured review, then the MP4 is uploaded to a mobile download page.
//
// Built to be driven by a model: the output is a few lines (or one line of JSON with --json) and
// the same result lands in pieces/<name>/renders/run.json. Every run is fingerprinted, so an
// unchanged script + options publish from disk instead of rendering again.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseScript } from '../lib/script.mjs';
import { compose, slugify, ROOT, FORMATS } from '../lib/compose.mjs';
import { setupPath, build, textcheck, exportVideo, makeVoice, makePoster, makeBoard, makeStills, reviewAsync, probe, cleanFrames } from '../lib/render.mjs';
import { analyze } from '../lib/story.mjs';
import { bundle, ensurePropNames, studioBundle, ensureStudioDefaults, listAssets, searchAssets, setDry, mergeCharacters } from '../lib/assets.mjs';
import { narrate } from '../lib/narrate.mjs';
import { deliver } from '../lib/deliver.mjs';
import { direct, applyPlan, planLine, SHOTS, SETS } from '../lib/direct.mjs';
import { writeCaptions } from '../lib/captions.mjs';
import { fingerprint, readRun, writeRun, sha256File, cachedRender } from '../lib/cache.mjs';
import { runQC, writeQC, dialogueChecks } from '../lib/qc.mjs';
import { enrichVoice, LIP_SHAPES } from '../lib/phonemes.mjs';
import { repairScenes, sceneWindows, scenesForTimes } from '../lib/repair.mjs';
import { compactResult, errorResult } from '../lib/result.mjs';
import { doctor } from '../lib/doctor.mjs';

const USAGE = `SAR — script animation render

  SAR <script>             horizontal (16:9, 1920x1080) — the default
  SAR -H <script>          horizontal (16:9, 1920x1080)
  SAR -V <script>          vertical (9:16, 1080x1920)
  SAR -V -H <script>       both formats in one run, one narrator
  SAR assets [query]       search the asset library (characters, places, props, rigs, actions)
  SAR assets --merge       fold duplicate character files into one design per name
  SAR doctor               check every dependency and print a fix for anything missing
  SAR new <name>           scaffold projects/<name>/story.txt and project.json
  SAR selftest             check every sample script, the library and the Phase 3 voice/QC path, no render (~4s)
  SAR share <piece dir>    re-upload an already-rendered piece

options
  --json             compact one-line JSON result on stdout, progress on stderr (for agents)
  --json-full        old full JSON payload on stdout (plan, cast, scenes, timings)
  --title <text>     with new: the title for the scaffolded story
  --force            with new: overwrite an existing project folder
  --plan             print the director's shot plan (what to change before rendering)
  --plan-file <f>    override shots from a JSON plan before rendering
  --check            parse the script and print the shot plan + warnings, no render (~0.1s)
  --stills <t[,t]>   draw those seconds as a contact sheet only (a look check in ~20s, no video)
  --fresh            ignore the last render and build again
  --repair           check the delivered film and fix only it (cached work reused)
  --repair <n[,n]>   re-render those scenes (storyboard scene numbers) and splice them in
  --verbose          print the beats and the full review summary
  --style cut-paper  style kit (only cut-paper is wired so far)
  --bpm <n>          tempo and cut grid (default 120)
  --name <slug>      piece folder name
  --workers <n>      parallel render pages (default 4)
  --kind <k>         with the assets command: characters, environments, props, rigs or animations
  --draft            fast look: 540p, 12 fps, no QC, no review, no storyboard
  --png              keep PNG frames (default: JPEG q95, about 2x faster to capture)
  --full-review      draw the review contact sheets too (checks always run; sheets add time)
  --no-publish       render only, no upload
  --no-review        skip the measured review pass
  --keep-frames      keep the rendered PNG frames
  --master           also encode the CRF 14 master (slower; the default is one CRF 24 encode)
  --cap-scale <n>    multiply caption size (auto-shrinks on text overflow)
  --encode <preset>  libx264 preset: veryfast (default), superfast, fast, medium, slow, ultrafast
  --voice <name>     narrator: andrew (default), brian, ryan, william, or an Edge voice ShortName
  --tts <mode>       auto (Edge with local Piper fallback), edge (online only), or piper (offline)
  --no-voice         render silent (the score alone)`;

const VALUED = new Set(['format', 'style', 'bpm', 'name', 'workers', 'cap-scale', 'voice', 'tts', 'stills', 'kind', 'repair', 'plan-file', 'encode', 'title']);
const TTS_MODES = ['auto', 'edge', 'piper'];
const normalizeTts = (raw) => {
  const mode = String(raw ?? process.env.SAR_TTS ?? 'auto').toLowerCase();
  return TTS_MODES.includes(mode) ? mode : null;
};

// a script may declare its own shape: "format: wide" / "format: 16:9" / "format: vertical"
function normalizeFormat(f) {
  if (!f) return null;
  const s = String(f).toLowerCase();
  if (/16:9|wide|horizontal|landscape/.test(s)) return '16:9';
  if (/9:16|tall|vertical|portrait/.test(s)) return '9:16';
  return null;
}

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
      if (VALUED.has(key)) {
        // `--repair` alone means "check the delivered film and fix only that film"; its value is a
        // scene list (2, or 1,3) and nothing else, so it must not swallow the script path
        const next = argv[i + 1];
        if (key === 'repair' && inline === undefined && !(next && /^\d+(,\d+)*$/.test(next))) options.set(key, '');
        else options.set(key, inline ?? argv[++i]);
      } else flags.add(key);
    } else positionals.push(a);
  }
  return { flags, options, positionals };
}

const { flags, options, positionals } = parseArgs(process.argv.slice(2));
const has = (name) => flags.has(name);
const opt = (name, dflt) => (options.get(name) ?? dflt);

setupPath();

// a closed pipe (`SAR assets | head`) is a normal end of output, not a crash
process.stdout.on('error', (e) => { if (e.code === 'EPIPE') process.exit(0); });

const asJson = has('json') || has('json-full');
const verbose = has('verbose');
// with --json nothing but the result may reach stdout: a caller reads the whole stream
const log = (s) => (asJson ? process.stderr : process.stdout).write(`${asJson ? '' : 'sar  '}${s}\n`);
const elapsed = (t0) => `${((Date.now() - t0) / 1000).toFixed(1)}s`;
const mb = (n) => `${(n / 1e6).toFixed(1)} MB`;

function finish(payload, human, compact = null) {
  if (asJson) {
    process.stdout.write(JSON.stringify(has('json-full') ? payload : (compact || payload)) + '\n');
    return;
  }
  human(payload);
}

async function doPublish(pieceDir, { format, title, duration, checks, video }) {
  const file = video || ['share.mp4', 'final.mp4'].map((f) => path.join(pieceDir, 'renders', f)).find((f) => fs.existsSync(f));
  if (!file || !fs.existsSync(file)) throw new Error(`no render in ${pieceDir}/renders — run SAR on the script first`);
  const out = await deliver({ video: file, title });
  return { download: out.download, bytes: out.bytes, gallery: null };
}

// A repair rewrites the delivered film, so the review must run again over the spliced file: the review
// reads renders/final.mp4, and its result is the `review` check that completes the QC record. Only the
// review is repeated — the untouched scenes keep their frames and their audio.
// the review runs beside QC; its one check joins the record when it finishes
function attachReview(qc, rv) {
  if (!rv) return qc;
  qc.checks.push({ id: 'review', area: 'story', status: rv.ok ? 'pass' : 'fail', detail: rv.ok ? 'measured review PASS' : 'measured review FAIL' });
  const fails = qc.checks.filter((c) => c.status === 'fail');
  qc.ok = fails.length === 0;
  qc.failures = fails.map((c) => `${c.id}: ${c.detail}`);
  qc.warnings = qc.checks.filter((c) => c.status === 'warn').map((c) => `${c.id}: ${c.detail}`);
  return qc;
}

async function reviewSpliced(dir, format, video, warnings) {
  const size = FORMATS[format].join('x');
  fs.copyFileSync(video, path.join(dir, 'renders', 'final.mp4'));
  try {
    const rv = await reviewAsync(dir, format).done;
    fs.copyFileSync(rv.file, path.join(dir, 'renders', `review-${size}.txt`));
    return rv;
  } catch (e) {
    warnings.push(`${format}: review after repair failed (${e.message})`);
    return null;
  }
}

// the narrated timeline saved by an earlier run: repair mode reads it instead of asking the narrator again
function readVoice(dir) {
  try {
    const v = JSON.parse(fs.readFileSync(path.join(dir, 'voice.json'), 'utf8'));
    return v.lines ? { lines: v.lines, duration: v.duration } : null;
  } catch {
    return null;
  }
}

// `--repair` with no scene numbers: check the film that ships, then fix only that film. The cached
// record, the takes, the plan and the composed piece are reused, so nothing is re-authored and the
// other orientation keeps its cached film. A film that passes costs one playback and nothing more.
async function repairFilm({ dir, format, entry, story, title, bpm, style, direction, assets, voice, workers, capScale, warnings, log }) {
  const tRepair = Date.now();
  const size = FORMATS[format].join('x');
  const video = path.join(dir, entry.video);
  const before = probe(video);
  log(`${format}: checking the delivered film (${before.duration.toFixed(2)}s) — cached work reused`);
  const qc0 = runQC({ dir, format, video, duration: before.duration, story, direction, assets, voice, review: null });
  const pb0 = qc0.checks.find((c) => c.id === 'playback');
  if (qc0.ok) {
    log(`${format}: film passes, nothing re-rendered — ${pb0.detail}`);
    return { entry, qc: qc0, fixed: false };
  }
  log(`${format}: QC FAIL — ${qc0.failures.slice(0, 3).join(' | ')}`);

  // the piece directory holds one composed format at a time, and review/export read it: rebuild this
  // one from the same story, plan and takes (no narration, no new direction, no frames yet)
  compose({ story, title, format, bpm, style, dir, capScale, voice, plan: direction, assets });
  build(dir);
  const tc = textcheck(dir, format);
  log(`${format}: ${tc.line}`);

  let fix = null;
  // a black stretch is a broken plate in a scene: re-render only the scenes that cover it
  if (qc0.blackSpans?.length) {
    const targets = scenesForTimes(dir, qc0.blackSpans).slice(0, 2);
    if (targets.length) {
      log(`${format}: re-rendering scene ${targets.map((w) => `${w.id} (${w.set})`).join(', ')} and splicing it in`);
      const rep = repairScenes({ dir, format, scenes: targets, workers, log });
      fs.copyFileSync(rep.video, video);
      entry.qcRepair = rep.scenes.join(', ');
      fix = `scenes re-rendered: ${rep.scenes.join(', ')}`;
    }
  }
  // a film that stops playing has one bad stretch; everything before it is still good. Redraw from the
  // scene that covers the break to the end and splice the intact head back in, so only that part is drawn.
  if (!fix && qc0.playback) {
    const p = qc0.playback;
    const broke = !p.ended || p.mediaError || p.finalTime < (p.duration || before.duration) - 0.25;
    if (broke) {
      const at = Math.max(0, Math.min(p.finalTime || 0, before.duration));
      const all = sceneWindows(dir);
      const tail = all.filter((w) => w.t1 > at + 0.05);
      if (tail.length && tail.length < all.length) {
        const from = tail[0].t0;
        const sets = [...new Set(tail.map((w) => w.set))].join('+');
        const win = { id: tail[0].id, set: sets, t0: from, t1: before.duration };
        const saved = before.duration ? from / before.duration : 0;
        log(`${format}: playback broke at ${at.toFixed(2)}s of ${before.duration.toFixed(2)}s — redrawing scene ${win.id} (${sets}) from ${from.toFixed(2)}s, ${(before.duration - from).toFixed(2)}s of frames, ${(saved * 100).toFixed(0)}% of the film kept`);
        try {
          const rep = repairScenes({ dir, format, scenes: [win], workers, log });
          fs.copyFileSync(rep.video, video);
          entry.qcRepair = `tail from ${from.toFixed(2)}s (scenes ${tail.map((w) => w.id).join(',')})`;
          fix = `redrew the tail from ${from.toFixed(2)}s (${(before.duration - from).toFixed(2)}s of ${before.duration.toFixed(2)}s)`;
        } catch (e) {
          log(`${format}: tail redraw failed (${e.message}) — drawing the whole film instead`);
        }
      } else if (tail.length) {
        log(`${format}: the break is inside the first scene — nothing to keep, drawing the whole film`);
      }
    }
  }
  // anything encode-level (a film the browser cannot play to the end, a wrong size or duration) is a
  // bad file, not bad art: render this one film from its own piece and encode it again
  if (!fix && (qc0.fixable || !qc0.ok)) {
    log(`${format}: re-rendering and re-exporting this film only`);
    const exp = exportVideo(dir, { format, workers, noCaptions: Boolean(voice), shareOnly: !has('master'), jpeg: false });
    fs.copyFileSync(exp.video, video);
    fix = 're-rendered this film only';
  }
  if (!fix) throw new Error(`QC FAIL — ${qc0.failures.slice(0, 2).join(' | ')}`);

  const info = probe(video);
  let poster = null;
  try {
    const board = JSON.parse(fs.readFileSync(path.join(dir, 'storyboard.json'), 'utf8'));
    const pay = (board.shots || []).find((s) => s.shot === 'payoff');
    // after the caption has finished writing: a poster with half a line on it is not a poster
    poster = makePoster(dir, video, Math.min(info.duration - 0.15, (pay ? pay.t0 : info.duration * 0.8) + 1.4), `poster-${size}.jpg`);
  } catch { /* the poster is a nicety; the film is the deliverable */ }
  const rv = await reviewSpliced(dir, format, video, warnings);
  const qc = runQC({ dir, format, video, duration: info.duration, story, direction, assets, voice, review: rv });
  writeQC(dir, format, qc);
  Object.assign(entry, {
    duration: +info.duration.toFixed(3), bytes: info.bytes, sha256: sha256File(video),
    poster: poster ? path.relative(dir, poster).replace(/\\/g, '/') : entry.poster,
    review: rv ? (rv.ok ? 'PASS' : 'FAIL') : 'skipped',
    reviewFile: rv ? `renders/review-${size}.txt` : entry.reviewFile,
    qc: qc.ok ? 'PASS' : 'FAIL', qcFile: `renders/qc-${size}.json`, qcWarnings: qc.warnings, qcFix: fix,
    repairTookMs: Date.now() - tRepair,
  });
  const pb = qc.checks.find((c) => c.id === 'playback');
  log(`${format}: ${fix} — qc ${qc.ok ? 'PASS' : 'FAIL'} (${qc.checks.filter((c) => c.status === 'pass').length}/${qc.checks.length})${pb ? `, ${pb.detail}` : ''}`);
  if (!qc.ok) warnings.push(`${format}: QC FAIL after repair — ${qc.failures.slice(0, 2).join(' | ')}`);
  if (rv && !rv.ok) warnings.push(`${format}: review FAIL — ${rv.summary.filter((l) => /FAIL/.test(l)).join(' | ')}`);
  return { entry, qc, fixed: true };
}

async function main() {
  const t0 = Date.now();
  // measured once per run, printed and saved with the result; a speed change must show here
  const stage = { analysisMs: 0, narrationMs: 0 };

  // a fast, read-only health check for the analysis and the director on every sample script.
  // No render and no library write: it catches a broken set, shot, camera or arc before a run
  // spends minutes drawing frames.
  if (positionals[0] === 'selftest') {
    setDry(true);
    ensureStudioDefaults();
    const sampleDir = path.join(ROOT, 'samples');
    const files = fs.existsSync(sampleDir) ? fs.readdirSync(sampleDir).filter((f) => f.endsWith('.txt')).sort() : [];
    const rows = [], problems = [];
    for (const f of files) {
      const bad = [];
      try {
        const parsed = parseScript(fs.readFileSync(path.join(sampleDir, f), 'utf8'));
        const title = parsed.meta.title || parsed.title;
        const story = analyze({ beats: parsed.beats, title, piece: 'selftest' });
        const formats = ['16:9', '9:16'];
        const plans = formats.map((format) => direct({ story, title, format }));
        for (const [k, plan] of plans.entries()) {
          const tag = formats[k];
          if (plan.length !== story.lines.length) bad.push(`${tag}: ${plan.length} shots for ${story.lines.length} lines`);
          if (plan.some((d) => !SHOTS.includes(d.shot))) bad.push(`${tag}: an unknown shot type`);
          if (plan.some((d) => !SETS.includes(d.set))) bad.push(`${tag}: an unknown set`);
          if (plan.some((d) => !d.zoom || d.zoom[0] < 1.04 || d.zoom[1] < 1.04)) bad.push(`${tag}: a camera that cannot cover the frame`);
          if (!story.arc || story.arc.curve.length !== plan.length) bad.push(`${tag}: no emotional arc`);
          if (story.lines.some((L) => !String(L.text || '').trim())) bad.push(`${tag}: a line without a caption`);
        }
        const variety = new Set(plans[0].map((d) => d.shot)).size;
        if (plans[0].length >= 4 && variety < 2) bad.push('one shot type for the whole film');
        rows.push({
          file: f, lines: plans[0].length, cast: story.cast.length, variety,
          sets: [...new Set(plans[0].map((d) => d.set))].join('+'),
          arc: story.arc?.mood || '-', ok: bad.length === 0, problems: bad,
        });
      } catch (e) {
        rows.push({ file: f, ok: false, problems: [e.message] });
        bad.push(e.message);
      }
      problems.push(...bad.map((b) => `${f}: ${b}`));
    }
    // ---- Phase 3 surface: real CLI parsing, local Piper synthesis, espeak visemes, and both QC
    // checks on good and broken input. No film is rendered and the temp takes are removed.
    const phase3 = [];
    const p3 = (name, ok, detail) => {
      phase3.push({ name, ok, detail });
      if (!ok) problems.push(`phase3 ${name}: ${detail}`);
    };
    try {
      const cliModes = TTS_MODES.filter((mode) => {
        const p = parseArgs(['--tts', mode, 'story.txt']);
        return p.options.get('tts') === mode && p.positionals[0] === 'story.txt' && normalizeTts(p.options.get('tts')) === mode;
      });
      const badArgv = parseArgs(['--tts', 'bogus', 'story.txt']);
      const badRejected = badArgv.options.get('tts') === 'bogus' && normalizeTts(badArgv.options.get('tts')) === null;
      p3('cli --tts', cliModes.length === TTS_MODES.length && badRejected,
        `parsed+validated ${cliModes.join('/') || 'none'}; invalid mode ${badRejected ? 'rejected' : 'NOT rejected'}`);
    } catch (e) { p3('cli --tts', false, e.message); }

    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sar-selftest-'));
    try {
      let piperOk = false, piperDetail = '', piperMs = 0;
      try {
        const d = path.join(tmpRoot, 'piper'); fs.mkdirSync(d, { recursive: true });
        const t = Date.now();
        const take = await narrate({ dir: d, beats: [{ kind: 'title', text: 'A small light shines in the quiet dark.', speech: 'A small light shines in the quiet dark.', speaker: null, emotion: 'neutral' }], cast: [], voice: 'andrew', tts: 'piper', rate: '-40%', force: true });
        piperMs = Date.now() - t;
        const line = take.script.lines[0];
        const wav = path.join(d, 'voice', line.file);
        const buf = fs.existsSync(wav) ? fs.readFileSync(wav) : Buffer.alloc(0);
        const riff = buf.length > 44 && buf.subarray(0, 4).toString() === 'RIFF' && buf.subarray(8, 12).toString() === 'WAVE';
        piperOk = line.engine === 'piper' && String(line.voice).startsWith('piper:') && riff && buf.length > 4000;
        piperDetail = piperOk
          ? `real ${line.voice} WAV ${buf.length} B in ${(piperMs / 1000).toFixed(1)}s`
          : `engine ${line.engine}, file ${line.file}, bytes ${buf.length}, RIFF ${riff}`;
      } catch (e) {
        piperDetail = `unavailable/failed: ${e.message}`;
      }
      p3('piper fallback', piperOk, piperDetail);

      let phOk = false, phDetail = '';
      try {
        const d = path.join(tmpRoot, 'phonemes'); fs.mkdirSync(d, { recursive: true });
        fs.writeFileSync(path.join(d, 'voice.json'), JSON.stringify({ lines: [{ id: 'l1', text: 'The night shines.', t0: 0, t1: 1.2,
          words: [{ w: 'The', t0: 0, t1: 0.3 }, { w: 'night', t0: 0.3, t1: 0.8 }, { w: 'shines', t0: 0.8, t1: 1.2 }] }] }));
        const ph = enrichVoice(d);
        const v = JSON.parse(fs.readFileSync(path.join(d, 'voice.json'), 'utf8'));
        const words = v.lines[0].words;
        const valid = words.every((w) => Array.isArray(w.ph) && w.ph.length > 0 && w.ph.every((x) => Object.hasOwn(LIP_SHAPES, x)));
        const helper = fs.existsSync(path.join(ROOT, 'scripts', 'sar-phonemes.py'));
        const espeak = ph?.source === 'espeak';
        phOk = valid && helper && espeak;
        phDetail = `${words.filter((w) => w.ph?.length).length}/${words.length} words, source ${ph?.source || 'none'}, helper ${helper ? 'present' : 'missing'}, night ${words[1].ph?.join('-') || 'missing'}`;
      } catch (e) { phDetail = e.message; }
      p3('phonemes', phOk, phDetail);

      let qcOk = false, qcDetail = '';
      try {
        const lines = [{ i: 0, dialogue: true, speaker: 'rabbit' }, { i: 1, dialogue: true, speaker: 'fox' }];
        const goodVoice = {
          narrator: 'en-US-AndrewNeural', phonemes: { source: 'espeak' },
          lines: [
            { voice: 'en-US-AnaNeural', words: [{ w: 'Hi', t0: 0, t1: 0.4, ph: ['H', 'AY'] }] },
            { voice: 'en-GB-RyanNeural', words: [{ w: 'Go', t0: 0.4, t1: 0.8, ph: ['G', 'OW'] }] },
          ],
        };
        const badVoice = {
          narrator: 'en-US-AndrewNeural', phonemes: { source: 'none' },
          lines: [
            { voice: 'en-US-AnaNeural', words: [{ w: 'Hi', t0: 0, t1: 0.4 }] },
            { voice: 'en-US-AnaNeural', words: [{ w: 'Go', t0: 0.4, t1: 0.8 }] },
          ],
        };
        const status = (checks, id) => checks.find((c) => c.id === id)?.status || 'missing';
        const good = dialogueChecks({ lines, voiceDoc: goodVoice });
        const bad = dialogueChecks({ lines, voiceDoc: badVoice });
        const goodPass = status(good, 'dialogue-voices') === 'pass' && status(good, 'phonemes') === 'pass';
        const badFail = status(bad, 'dialogue-voices') === 'fail' && status(bad, 'phonemes') === 'fail';
        qcOk = goodPass && badFail;
        qcDetail = `good dialogue-voices=${status(good, 'dialogue-voices')} phonemes=${status(good, 'phonemes')}; broken dialogue-voices=${status(bad, 'dialogue-voices')} phonemes=${status(bad, 'phonemes')}`;
      } catch (e) { qcDetail = e.message; }
      p3('qc dialogue', qcOk, qcDetail);
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }

    if (problems.length) process.exitCode = 1;
    return finish({ ok: problems.length === 0, samples: rows.length, phase3, problems }, (p) => {
      for (const r of rows) log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.file.padEnd(30)} ${String(r.lines ?? '?').padStart(2)} lines  ${String(r.cast ?? '?').padStart(1)} cast  ${String(r.variety ?? '?')} shots  arc ${r.arc}  ${r.sets || ''}`);
      for (const c of p.phase3) log(`${c.ok ? 'PASS' : 'FAIL'}  phase3 ${c.name.padEnd(15)} ${c.detail}`);
      log(problems.length ? `${problems.length} problem(s)` : `all ${p.samples} sample scripts and ${p.phase3.length} Phase 3 checks pass`);
    });
  }

  if (positionals[0] === 'doctor') {
    const res = await doctor();
    if (!res.ok) process.exitCode = 1;
    return finish(res, (p) => {
      log('SAR doctor — dependency check');
      for (const c of p.checks) log(`${c.status.toUpperCase().padEnd(4)}  ${c.id.padEnd(12)} ${c.detail}`);
      if (p.problems.length) log(`${p.problems.length} problem(s): ${p.problems.join(' | ')}`);
      else if (p.warnings.length) log(`ready; ${p.warnings.length} optional warning(s)`);
      else log('ready — every dependency passed');
      for (const c of p.checks) if (c.fix && c.status !== 'pass') log(`  fix ${c.id}: ${c.fix}`);
    });
  }

  if (positionals[0] === 'new') {
    const rawName = positionals[1];
    if (!rawName) throw new Error('usage: SAR new <name> [--title "..."] [--format 16:9|9:16] [--voice andrew] [--tts auto|edge|piper] [--force]');
    const name = slugify(rawName);
    if (!name || name === 'x') throw new Error('project name needs at least one letter or digit');
    const title = String(opt('title', rawName.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()))).replace(/\s+/g, ' ').trim();
    const rawFormat = String(opt('format', '16:9'));
    const format = normalizeFormat(rawFormat);
    if (!format) throw new Error(`unknown format "${rawFormat}" (use 16:9 or 9:16)`);
    const voice = String(opt('voice', 'andrew'));
    const ttsRaw = opt('tts', process.env.SAR_TTS || 'auto');
    const tts = normalizeTts(ttsRaw);
    if (!tts) throw new Error(`unknown --tts mode "${ttsRaw}" (use auto, edge or piper)`);
    const bpm = Number(opt('bpm', 120));
    if (!Number.isFinite(bpm) || bpm < 40 || bpm > 300) throw new Error(`bpm must be between 40 and 300 (got "${opt('bpm', 120)}")`);
    const dir = path.join(ROOT, 'projects', name);
    if (fs.existsSync(dir) && !has('force')) throw new Error(`projects/${name} already exists (pass --force to overwrite)`);
    fs.mkdirSync(dir, { recursive: true });
    const storyRel = `projects/${name}/story.txt`;
    const configRel = `projects/${name}/project.json`;
    const story = [
      `title: ${title}`, `name: ${name}`, 'style: cut-paper', `bpm: ${bpm}`, `format: ${format}`,
      `voice: ${voice}`, `tts: ${tts}`, '',
      'A small rabbit wakes in a quiet meadow at dawn.',
      'Rabbit: "Today I will find the tallest flower in the field."',
      'The rabbit hops through the grass, past a grey rock and a red mushroom.',
      'A bright bird lands on a tree and sings a soft song.',
      'Bird: "Follow the warm light," the bird says.',
      'The rabbit runs toward the forest as the sky turns gold.',
      'Even a small step can begin a bright story.', '',
    ].join('\n');
    const config = {
      name, title, script: 'story.txt', style: 'cut-paper', bpm, format, voice, tts,
      created: new Date().toISOString().slice(0, 10),
      commands: {
        wide: `node bin/sar.mjs -H ${storyRel}`, vertical: `node bin/sar.mjs -V ${storyRel}`,
        both: `node bin/sar.mjs -H -V ${storyRel}`, check: `node bin/sar.mjs --check ${storyRel}`,
      },
    };
    fs.writeFileSync(path.join(dir, 'story.txt'), story);
    fs.writeFileSync(path.join(dir, 'project.json'), JSON.stringify(config, null, 2) + '\n');
    const next = config.commands.check;
    return finish({ ok: true, name, title, project: `projects/${name}`, story: storyRel, config: configRel, format, voice, tts, next },
      (p) => { log(`created ${p.story}`); log(`created ${p.config}`); log(`next: ${p.next}`); log(`render: node bin/sar.mjs -H -V ${p.story} --no-publish`); });
  }

  if (positionals[0] === 'assets') {
    ensureStudioDefaults();
    // one design per name: fold the duplicates an older rule left behind
    if (has('merge')) {
      const { merged, removed } = mergeCharacters();
      return finish({ ok: true, merged, removed }, () => {
        if (!merged.length) log('no duplicate characters: one design per name already');
        else for (const m of merged) log(`merged ${m}`);
        if (removed.length) log(`removed ${removed.length} duplicate file(s): ${removed.join(', ')}`);
      });
    }
    const q = positionals.slice(1).join(' ');
    const kind = opt('kind', null);
    const items = q ? searchAssets(q, kind) : listAssets(kind);
    return finish({ ok: true, count: items.length, assets: items.map((a) => ({ kind: a.kind, id: a.id, name: a.name, path: a.path, tags: a.tags })) }, (p) => {
      if (!p.count) log('no assets yet — run SAR once and the cast, places and props are saved here');
      else log(`${p.count} asset${p.count === 1 ? '' : 's'}:`);
      for (const a of p.assets) log(`  ${a.kind.padEnd(12)} ${a.id.padEnd(28)} ${a.name}`);
    });
  }

  if (positionals[0] === 'share' || positionals[0] === 'publish') {
    const pieceDir = path.resolve(positionals[1] || '');
    const meta = JSON.parse(fs.readFileSync(path.join(pieceDir, 'piece.json'), 'utf8'));
    const run = readRun(pieceDir);
    const want = opt('format', null);
    // every rendered orientation is uploaded: a piece can hold a 16:9 and a 9:16 film from two runs,
    // and one `SAR share` must not drop the film that was rendered first. `--format` picks one.
    let fmts = ['16:9', '9:16'].filter((f) => {
      const e = run.formats?.[f];
      return e && e.video && fs.existsSync(path.join(pieceDir, e.video)) && (!want || want === f);
    });
    if (want && !fmts.length) throw new Error(`no rendered ${want} film in ${path.relative(ROOT, pieceDir)}`);
    if (!fmts.length) {
      const format = meta.formats?.[0] || (meta.format.width > meta.format.height ? '16:9' : '9:16');
      if (want && want !== format) throw new Error(`no rendered ${want} film in ${path.relative(ROOT, pieceDir)}`);
      fmts = [format];
    }
    const uploads = [];
    for (const format of fmts) {
      const entry = run.formats?.[format];
      const res = await doPublish(pieceDir, {
        format, title: meta.title, duration: entry?.duration ?? meta.format.duration,
        checks: entry?.checks || 'manual', video: entry?.video ? path.join(pieceDir, entry.video) : undefined,
      });
      uploads.push({ format, video: entry?.video || null, download: res.download, bytes: res.bytes });
    }
    return finish({ ok: true, piece: path.relative(ROOT, pieceDir), download: uploads[0].download, downloads: uploads },
      (p) => {
        if (p.downloads.length === 1) log(`download: ${p.download}`);
        else for (const u of p.downloads) log(`${u.format}: download ${u.download}`);
      });
  }

  const scriptPath = positionals[0];
  if (!scriptPath) { console.error(USAGE); process.exit(2); }
  const tAnalysis = Date.now();
  const raw = fs.readFileSync(path.resolve(scriptPath), 'utf8');
  const parsed = parseScript(raw);

  const bpm = Number(opt('bpm', parsed.meta.bpm || 120));
  const style = opt('style', parsed.meta.style || 'cut-paper');
  if (style !== 'cut-paper') throw new Error(`only the cut-paper style is wired for script rendering so far (got "${style}")`);
  const workers = Number(opt('workers', 4));
  const draft = has('draft');
  const title = parsed.meta.title || parsed.title;
  const slug = opt('name', parsed.meta.name || slugify(title));
  // check/plan are read-only previews: resolve and report new assets, never save them
  setDry(has('check') || has('plan'));
  ensureStudioDefaults();
  const story = analyze({ beats: parsed.beats, title, piece: slug });
  const charBundle = bundle({ story, piece: slug });
  const dir = path.join(ROOT, 'pieces', slug);
  const voiceName = opt('voice', parsed.meta.voice || 'andrew');
  const ttsRaw = opt('tts', process.env.SAR_TTS || parsed.meta.tts || 'auto');
  const ttsMode = normalizeTts(ttsRaw);
  if (!ttsMode) throw new Error(`unknown --tts mode "${ttsRaw}" (use auto, edge or piper)`);
  const voiceOn = !has('no-voice');
  const voiceWord = voiceOn ? `voice:${voiceName}:${ttsMode}` : 'silent';

  const requested = [...(has('vertical') ? ['9:16'] : []), ...(has('horizontal') ? ['16:9'] : []), ...(options.has('format') ? [opt('format')] : [])];
  const declared = normalizeFormat(parsed.meta.format);
  const formats = [...new Set(requested.length ? requested : [declared || '16:9'])];
  for (const f of formats) if (!FORMATS[f]) throw new Error(`unknown format "${f}" (9:16 or 16:9)`);

  // the director reads the words before anything is rendered; an agent can review or override it
  const overrides = options.has('plan-file') ? JSON.parse(fs.readFileSync(path.resolve(opt('plan-file')), 'utf8')) : null;
  // one direction per format: the camera is composed for its own frame, so 9:16 and 16:9 do not
  // share a crop. The first format also drives the printed plan and the cache record.
  const directions = Object.fromEntries(formats.map((f) => [f, applyPlan(direct({ story, title, format: f }), overrides)]));
  const direction = directions[formats[0]];
  // every prop the director named becomes a library entry (created once, reused afterwards)
  const propNames = [...new Set(Object.values(directions).flatMap((plan) => plan.flatMap((d) => d.props || [])))];
  const propBundle = ensurePropNames(propNames, slug);
  const studio = studioBundle();
  const assets = {
    envs: charBundle.envs, props: propBundle.props, rigs: studio.rigs, anims: studio.anims,
    created: [...charBundle.created, ...propBundle.created],
  };
  stage.analysisMs = Date.now() - tAnalysis;
  // the picture depends on the resolved designs, not on which of them this run happened to create:
  // hashing the cast files means a run that creates a character and a later run that reuses it key
  // the same, while an edited design keys a different film (no hand bump, no stale picture)
  // a dry run (--check/--plan) has not saved a new design yet, so hash the design in memory instead
  const castKey = (c) => {
    const file = c.asset ? path.join(ROOT, c.asset) : null;
    return file && fs.existsSync(file) ? sha256File(file) : JSON.stringify({ id: c.id, palette: c.palette, look: c.look, voice: c.voice });
  };
  const assetKey = fingerprint([
    ...story.cast.map(castKey),
    JSON.stringify(assets.envs), JSON.stringify(assets.props),
  ]);
  // composition is part of the picture, not only the shot name: a change to focus, zoom, action
  // or mood must key a new render instead of reusing a film cut from the old camera
  const planKey = JSON.stringify([Object.fromEntries(Object.entries(directions).map(([f, plan]) =>
    [f, plan.map((d) => [d.shot, d.set, d.light, d.props, d.action, d.mood, d.focus, d.zoom])])), assetKey]);

  // --check / --plan: the shot list and the things worth knowing before spending a render on it
  if (has('check') || has('plan')) {
    const rows = parsed.beats.map((b, i) => {
      const w = b.text.trim().split(/\s+/).length;
      return { t: +b.dur.toFixed(2), kind: b.kind, words: w, wps: +(w / b.dur).toFixed(2), shot: direction[i].shot, set: direction[i].set, props: direction[i].props, text: b.text };
    });
    const words = rows.reduce((n, b) => n + b.words, 0);
    const warnings = [];
    const dense = rows.slice(0, -1).filter((b) => b.wps > 3.2);
    if (assets.created.length) warnings.push(`new library assets: ${assets.created.join(', ')}`);
    if (dense.length) warnings.push(`${dense.length} line(s) faster than 3.2 words/s: ${dense.slice(0, 2).map((b) => `"${b.text}"`).join(', ')}`);
    if (parsed.beats.length === 1) warnings.push('one line only: there is no journey before the payoff');
    if (slug.length >= 42) warnings.push(`name is clipped to ${slug.length} chars: pass --name`);
    const repeated = direction.filter((d, i) => i > 0 && d.shot === direction[i - 1].shot && d.shot !== 'payoff');
    if (direction.length > 3 && repeated.length > Math.floor(direction.length * 0.6)) warnings.push('most shots are the same type: vary the lines or override with --plan-file');
    const reasons = story.lines.map((L) => (L.dialogue ? 'dialogue' : L.action !== 'idle' && L.action !== 'look' ? 'action' : ''));
    const ready = reasons.filter(Boolean).length;
    if (story.lines.length >= 4 && ready < 2) warnings.push(`${ready}/${story.lines.length} lines say who speaks or what a character does: more "Name: \"line\"" and verbs (walks, reaches, turns) give the puppets more to perform`);
    const castOut = story.cast.map((c) => ({ id: c.id, name: c.name, kind: c.kind, voice: c.voice }));
    if (has('plan')) return finish({ ok: true, title, piece: `pieces/${slug}`, lines: rows.length, cast: castOut, scenes: story.scenes, arc: story.arc, plan: direction, warnings }, (p) => {
      log(`${p.lines} lines — the director's plan (change any shot with --plan-file):`);
      if (p.cast.length) log(`cast: ${p.cast.map((c) => `${c.name} (${c.kind}, ${c.voice.name.replace(/^en-[A-Z]{2}-/, '')})`).join(', ')}`);
      log(`arc: ${p.arc.mood}${p.arc.low >= 0 ? `, low at line ${p.arc.low + 1}${p.arc.turn >= 0 ? `, turn at line ${p.arc.turn + 1}` : ''}` : ''} — light ${p.arc.curve.map((v) => Math.round(v * 100)).join(', ')}`);
      log(`scenes: ${p.scenes.map((s) => `${s.name} (lines ${s.from + 1}-${s.to + 1})`).join(' · ')}`);
      for (const s of p.plan) log(`  ${String(s.i + 1).padStart(2)}.  ${planLine(s)}`);
      for (const w of p.warnings) log(`warning: ${w}`);
    });
    return finish({ ok: true, title, piece: `pieces/${slug}`, lines: rows.length, format: formats[0], duration: +parsed.total.toFixed(2), words, cast: castOut, scenes: story.scenes, plan: rows, warnings }, (p) => {
      log(`${p.lines} lines -> ${p.format}  ${p.duration}s  ${p.words} words  (word-count timing; the narrator would be the clock)`);
      if (p.cast.length) log(`cast: ${p.cast.map((c) => `${c.name} (${c.kind})`).join(', ')}`);
      for (const b of p.plan) log(`  ${b.t.toFixed(1)}s  ${b.wps.toFixed(1)} w/s  ${b.shot.padEnd(6)} ${b.set.padEnd(6)} ${b.text}`);
      for (const w of p.warnings) log(`warning: ${w}`);
    });
  }

  // everything that decides the picture, so an unchanged request reuses the render on disk
  const keyFor = (f, vw) => fingerprint([raw, f, bpm, style, vw, opt('cap-scale', 'auto'), title, has('master') ? 'master' : 'share', draft ? 'draft' : 'full', planKey]);
  const keys = Object.fromEntries(formats.map((f) => [f, keyFor(f, voiceWord)]));
  const run = readRun(dir);
  const usable = Object.fromEntries(formats.map((f) => [f, has('fresh') ? null : cachedRender(dir, run.formats?.[f], keys[f])]));
  const allCached = formats.every((f) => usable[f]);

  log(`${parsed.beats.length} lines -> ${formats.join(' + ')} at ${bpm} BPM${allCached ? ' (unchanged)' : ''}`);
  if (verbose) log('beats:\n' + parsed.beats.map((b) => `       ${b.dur.toFixed(1)}s  ${b.text}`).join('\n'));

  // the narrator comes first: the takes become the clock the picture cuts against
  let voice = null;
  let narrationFailed = false;
  if (voiceOn && !allCached) {
    const tNarrate = Date.now();
    try {
      fs.mkdirSync(dir, { recursive: true });
      const n = await narrate({ dir, beats: story.lines, cast: story.cast, voice: voiceName, tts: ttsMode, force: has('fresh') });
      const kept = n.keptBase ? `, ${n.keptBase} line${n.keptBase === 1 ? '' : 's'} kept at base pace (too dense to quicken)` : '';
      const piperInfo = n.piper ? `, ${n.piper} line${n.piper === 1 ? '' : 's'} on local Piper${n.offlineFallback ? ` (${n.offlineFallback} fallback)` : ''}` : '';
      log(n.cached ? `narrator: ${n.voice}, takes reused${kept}${piperInfo}` : `narrator: ${n.voice}, ${n.synthesized} new take${n.synthesized === 1 ? '' : 's'}${kept}${piperInfo}`);
      const v = makeVoice(dir);
      voice = { lines: v.lines, duration: v.duration };
      const phInfo = v.phonemes ? `, phoneme lip-sync ${v.phonemes.words}/${v.phonemes.total} words (${v.phonemes.source})` : '';
      log(`voice: ${v.lines.length} lines, ${v.duration.toFixed(2)}s${phInfo}`);
    } catch (e) {
      narrationFailed = true;
      log(`narrator skipped: ${e.message} — rendering silent`);
    }
    stage.narrationMs = Date.now() - tNarrate;
  }
  // a silent render must not satisfy a later request for narration, so the key records what happened
  if (narrationFailed) {
    for (const f of formats) {
      keys[f] = keyFor(f, 'silent');
      usable[f] = has('fresh') ? null : cachedRender(dir, run.formats?.[f], keys[f]);
    }
  }

  // caption sidecars for a player or a phone with the sound off: the same words and word times
  // the film uses, so a re-take moves both together
  if (voice?.lines?.length) {
    try {
      const c = writeCaptions(dir);
      log(`captions: ${path.relative(ROOT, c.srt)} and .vtt (${c.lines} lines)`);
    } catch (e) {
      log(`captions skipped: ${e.message}`);
    }
  }

  // a look check before spending minutes on frames: compose, build and draw a few seconds
  if (options.has('stills')) {
    const times = String(opt('stills', '1')).split(',').map(Number).filter((n) => Number.isFinite(n) && n >= 0);
    const shots = [];
    for (const format of formats) {
      compose({ story, title, format, bpm, style, dir, voice, plan: directions[format], assets });
      build(dir);
      const tc = textcheck(dir, format);
      const out = path.join(dir, 'renders', `stills-${FORMATS[format].join('x')}.png`);
      makeStills(dir, times.length ? times : [1], out, format, 0.5);
      shots.push({ format, file: path.relative(ROOT, out), text: tc.line });
    }
    return finish({ ok: true, piece: path.relative(ROOT, dir), title, stills: shots }, (p) => {
      for (const s of p.stills) log(`${s.format}: ${s.file}  ${s.text}`);
    });
  }

  const results = [];
  const warnings = [];
  // scene numbers are 1-based; an empty value (`--repair` alone) must not parse as scene 0
  const repairNums = String(opt('repair', '')).split(',').map((s) => s.trim()).filter(Boolean).map(Number).filter((n) => Number.isFinite(n) && n > 0);
  const repairVerify = options.has('repair') && repairNums.length === 0;
  try {
    for (const format of formats) {
      const key = keys[format];
      const hit = usable[format];
      // --repair without scene numbers: the cached record decides whether this film is ours, then QC
      // decides whether it still plays. A damaged film is fixed on its own; a good one is not redrawn.
      const prev = run.formats?.[format];
      const prevFile = prev?.video ? path.join(dir, prev.video) : null;
      const prevKey = !has('fresh') && prev && prev.key === key && prevFile && fs.existsSync(prevFile);
      if (repairVerify && prevKey) {
        try {
          const r = await repairFilm({
            dir, format, entry: prev, story, title, bpm, style, direction: directions[format] || direction, assets,
            voice: voice || readVoice(dir), workers, capScale: prev.capScale || 1, warnings, log,
          });
          const entry = { ...r.entry, format, cached: !r.fixed };
          run.formats = { ...(run.formats || {}), [format]: r.entry };
          writeRun(dir, run);
          if (r.fixed && !has('no-publish')) {
            try {
              const published = await doPublish(dir, { format, title, duration: r.entry.duration, checks: r.entry.checks, video: path.join(dir, r.entry.video) });
              Object.assign(entry, { download: published.download, gallery: published.gallery });
              log(`download: ${published.download}`);
            } catch (e) {
              entry.publishError = e.message;
              warnings.push(`${format}: upload skipped (${e.message})`);
            }
          }
          results.push(entry);
          continue;
        } catch (e) {
          warnings.push(`${format}: repair failed (${e.message})`);
          log(`${format}: repair failed (${e.message}) — rendering this film again`);
        }
      }
      if (hit) {
        log(`${format}: cached render, ${mb(hit.bytes)}, ${hit.checks}`);
        const entry = { ...hit, format, cached: true };
        // a repair re-renders only the named scenes; the rest of the delivered file is reused
        if (options.has('repair') && !repairVerify) {
          const wanted = repairNums;
          // index.html is composed for one format at a time (its FORMATS table only names that
          // format), so rebuild the page for the orientation being repaired before drawing frames.
          try {
              compose({ story, title, format, bpm, style, dir, capScale: entry.capScale || 1, voice: voice || readVoice(dir), plan: directions[format] || direction, assets });
              build(dir);
              log(`${format}: rebuilt page for ${format} scene repair`);
              const all = sceneWindows(dir);
              const targets = all.filter((w) => wanted.includes(w.id));
              if (!targets.length) throw new Error(`no scene ${wanted.join(', ') || '(none)'} — scenes are ${all.map((w) => w.id).join(', ')}`);
              log(`${format}: re-rendering scene ${targets.map((w) => `${w.id} (${w.set})`).join(', ')}`);
              const rep = repairScenes({ dir, format, scenes: targets, workers, log });
              const video = path.join(dir, entry.video);
              fs.copyFileSync(rep.video, video);
              const info2 = probe(video);
              Object.assign(entry, { cached: false, duration: +info2.duration.toFixed(3), bytes: info2.bytes, sha256: sha256File(video), qcFix: `scenes re-rendered: ${targets.map((w) => w.id).join(', ')}` });
              // the poster is a frame of the film: draw it again, from the film that now ships
              const board = JSON.parse(fs.readFileSync(path.join(dir, 'storyboard.json'), 'utf8'));
              const pay = (board.shots || []).find((s) => s.shot === 'payoff');
              const posterAt = Math.min(info2.duration - 0.15, (pay ? pay.t0 : info2.duration * 0.8) + 1.4);
              const poster2 = makePoster(dir, video, posterAt, `poster-${FORMATS[format].join('x')}.jpg`);
              if (poster2) entry.poster = path.relative(dir, poster2).replace(/\\/g, '/');
              const rv2 = await reviewSpliced(dir, format, video, warnings);
              const qc2 = runQC({ dir, format, video, duration: info2.duration, story, direction, assets, voice, review: rv2 });
              qc2.repaired = rep.log;
              writeQC(dir, format, qc2);
              if (rv2) { entry.review = rv2.ok ? 'PASS' : 'FAIL'; entry.reviewFile = `renders/review-${FORMATS[format].join('x')}.txt`; }
              entry.qc = qc2.ok ? 'PASS' : 'FAIL';
              entry.qcWarnings = qc2.warnings;
              entry.qcFile = path.relative(dir, path.join(dir, 'renders', `qc-${FORMATS[format].join('x')}.json`)).replace(/\\/g, '/');
              log(`${format}: repaired ${targets.length} scene(s), qc ${qc2.ok ? 'PASS' : 'FAIL'}`);
              if (rv2 && !rv2.ok) warnings.push(`${format}: review FAIL — ${rv2.summary.filter((l) => /FAIL/.test(l)).join(' | ')}`);
              run.formats = { ...(run.formats || {}), [format]: entry };
              writeRun(dir, run);
          } catch (e) {
            warnings.push(`${format}: scene re-render failed (${e.message})`);
          }
        }
        if (!has('no-publish')) {
          try {
            const published = await doPublish(dir, { format, title, duration: hit.duration, checks: hit.checks, video: path.join(dir, hit.video) });
            Object.assign(entry, { download: published.download, gallery: published.gallery });
            log(`download: ${published.download}`);
          } catch (e) {
            entry.publishError = e.message;
            warnings.push(`${format}: upload skipped (${e.message})`);
          }
        }
        results.push(entry);
        continue;
      }

      const tFormat = Date.now();
      const ft = { framesMs: 0, audioMs: 0, encodeMs: 0, qcMs: 0 };
      let capScale = Number(opt('cap-scale', draft ? 0.5 : 1));
      let composed, checks = 'text: n/a', qcRepair = null;
      if (draft) {
        composed = compose({ story, title, format, bpm, style, dir, capScale, voice, plan: directions[format], assets, draft });
        build(dir);
        checks = 'text: skipped (draft)';
      } else {
        for (let attempt = 0; attempt < 3; attempt++) {
          composed = compose({ story, title, format, bpm, style, dir, capScale, voice, plan: directions[format], assets });
          build(dir);
          const tc = textcheck(dir, format);
          checks = tc.line;
          if (tc.ok) { log(`${format}: ${tc.line}`); break; }
          if (attempt === 2) { warnings.push(`${format}: ${tc.line}`); log(`${format}: ${tc.line}`); break; }
          for (const issue of tc.issues.slice(0, 4)) log(`       ${issue.trim()}`);
          capScale *= 0.86;
          log(`${format}: caption overflow -> captions ${(capScale * 100).toFixed(0)}%`);
        }
      }
      const board = draft ? null : makeBoard(dir, format);
      if (board) log(`${format}: storyboard -> ${path.relative(ROOT, board)}`);
      log(`${format}: ${composed.duration.toFixed(2)}s, payoff ${composed.payT.toFixed(2)}s — rendering (${workers} workers)`);

      // one CRF 24 encode straight from the frames: the delivered file is the same quality as before
      // (measured SSIM at least equal to the old master-then-share pair) and ~14s faster to make
      const tExport = Date.now();
      const exp = exportVideo(dir, { format, workers, noCaptions: Boolean(voice), shareOnly: !has('master'), preset: draft ? 'ultrafast' : opt('encode', 'veryfast'), jpeg: !has('png'), voiceOnly: draft });
      const grab = (re) => { const m = re.exec(exp.out || ''); return m ? Math.round(Number(m[1]) * 1000) : 0; };
      ft.framesMs = grab(/frames \d+\.\.\d+ written in ([\d.]+)s/);
      ft.audioMs = grab(/audio\.wav written .*? in ([\d.]+)s/);
      ft.encodeMs = grab(/encode .* in ([\d.]+)s/);
      // both formats of one piece export to renders/share.mp4, so keep a format-named copy:
      // the tools reuse the piece directory, and a cache entry must never point at another format
      const size = draft ? `${composed.meta.format.width}x${composed.meta.format.height}` : FORMATS[format].join('x');
      const video = path.join(dir, 'renders', `share-${size}.mp4`);
      fs.copyFileSync(exp.video, video);
      let info = probe(video);
      const posterAt = Math.min(info.duration - 0.15, composed.payT + 1.4);
      let poster = draft ? null : makePoster(dir, video, posterAt, `poster-${size}.jpg`);

      // the review reads the render; it runs while the upload does
      const rvP = draft || has('no-review') ? null : reviewAsync(dir, format, { fast: !has('full-review') }).done;
      let published = null, publishError = null;
      if (!has('no-publish') && !draft) {
                  try { published = await doPublish(dir, { format, title, duration: info.duration, checks, video }); }
        catch (e) { publishError = e.message; }
      }
      // measured QC: format, playback, black/frozen frames, loudness, continuity, assets, lip sync.
      // It runs while the review reads the same file; the review check joins when that finishes.
      const tQc = Date.now();
      let qc = draft
        ? { ok: true, checks: [], warnings: [], failures: [], fixable: false, blackSpans: [] }
        : runQC({ dir, format, video, duration: composed.duration, story, direction, assets, voice, review: null });
      ft.qcMs += Date.now() - tQc;
      let rv = null;
      if (rvP) {
        try { rv = await rvP; } catch (e) { warnings.push(`${format}: review failed (${e.message})`); }
      }
      if (rv) attachReview(qc, rv);

      let reviewFile = null;
      if (rv) {
        reviewFile = path.join(dir, 'renders', `review-${size}.txt`);
        fs.copyFileSync(rv.file, reviewFile);
      }
      let qcFix = null;
      // a black stretch is a broken plate in one scene, not a bad encode: re-render only that scene
      if (!qc.ok && qc.blackSpans?.length) {
        const targets = scenesForTimes(dir, qc.blackSpans).slice(0, 2);
        if (targets.length) {
          log(`${format}: QC black frames at ${qc.blackSpans.slice(0, 3).map((t) => `${t.toFixed(2)}s`).join(', ')} — re-rendering scene ${targets.map((w) => `${w.id} (${w.set})`).join(', ')}`);
          try {
            const rep = repairScenes({ dir, format, scenes: targets, workers, log });
            fs.copyFileSync(rep.video, video);
            info = probe(video);
            poster = makePoster(dir, video, Math.min(info.duration - 0.15, composed.payT + 1.4), `poster-${size}.jpg`);
            rv = await reviewSpliced(dir, format, video, warnings);
            if (rv) reviewFile = path.join(dir, 'renders', `review-${size}.txt`);
            const tQcRepair = Date.now();
            qc = runQC({ dir, format, video, duration: composed.duration, story, direction, assets, voice, review: rv });
            ft.qcMs += Date.now() - tQcRepair;
            qc.repaired = rep.log;
            qcRepair = targets.map((w) => w.id).join(', ');
            qcFix = `scenes re-rendered: ${qcRepair}`;
          } catch (e) {
            warnings.push(`${format}: scene re-render failed (${e.message})`);
          }
        }
      }
      // anything else encode-level: one clean re-export from the frames on disk
      if (!qc.ok && qc.fixable && !qcRepair) {
        log(`${format}: QC found ${qc.fixReason} — re-exporting once`);
        try {
          const again = exportVideo(dir, { format, workers, noCaptions: Boolean(voice), shareOnly: !has('master'), preset: opt('encode', 'veryfast'), jpeg: !has('png') });
          fs.copyFileSync(again.video, video);
          info = probe(video);
          const tQcReexport = Date.now();
          qc = runQC({ dir, format, video, duration: composed.duration, story, direction, assets, voice, review: rv });
          ft.qcMs += Date.now() - tQcReexport;
          qcFix = 're-exported';
        } catch (e) {
          warnings.push(`${format}: QC re-export failed (${e.message})`);
        }
      }
      const qcFile = draft ? null : writeQC(dir, format, qc);
      if (!qc.ok) warnings.push(`${format}: QC FAIL — ${qc.failures.slice(0, 3).join(' | ')}`);
      if (verbose) for (const c of qc.checks) log(`  qc ${c.status.toUpperCase().padEnd(4)} ${c.area.padEnd(6)} ${c.id.padEnd(14)} ${c.detail}`);
      log(draft ? `${format}: qc skipped (draft)` : `${format}: qc ${qc.ok ? 'PASS' : 'FAIL'} (${qc.checks.filter((c) => c.status === 'pass').length}/${qc.checks.length} checks)${qcFix ? `, ${qcFix}` : ''}`);
      const secs = (ms) => `${(ms / 1000).toFixed(1)}s`;
      log(`${format}: timings analysis ${secs(stage.analysisMs)}, narration ${secs(stage.narrationMs)}, frames ${secs(ft.framesMs)}, encode ${secs(ft.encodeMs)}, qc ${secs(ft.qcMs)}, total ${secs(Date.now() - tFormat)}`);
      const entry = {
        key,
        format,
        video: path.relative(dir, video).replace(/\\/g, '/'),
        poster: poster ? path.relative(dir, poster).replace(/\\/g, '/') : null,
        duration: +info.duration.toFixed(3),
        bytes: info.bytes,
        sha256: sha256File(video),
        checks,
        storyboard: fs.existsSync(path.join(dir, 'storyboard.png')) ? 'storyboard.png' : null,
        review: rv ? (rv.ok ? 'PASS' : 'FAIL') : 'skipped',
        reviewFile: reviewFile ? path.relative(dir, reviewFile).replace(/\\/g, '/') : null,
        qc: draft ? 'skipped' : qc.ok ? 'PASS' : 'FAIL',
        qcFile: qcFile ? path.relative(dir, qcFile).replace(/\\/g, '/') : null,
        qcWarnings: qc.warnings,
        qcFix,
        qcRepair,
        capScale: +capScale.toFixed(3),
        timings: { ...ft, analysisMs: stage.analysisMs, narrationMs: stage.narrationMs, totalMs: Date.now() - tFormat },
        tookMs: Date.now() - tFormat,
      };
      run.formats = { ...(run.formats || {}), [format]: entry };
      writeRun(dir, run);

      if (rv && !rv.ok) warnings.push(`${format}: review FAIL — ${rv.summary.filter((l) => /FAIL/.test(l)).join(' | ')}`);
      if (verbose && rv) for (const line of rv.summary) log(`  ${line.trim()}`);
      if (publishError) warnings.push(`${format}: upload skipped (${publishError})`);

      results.push({ ...entry, format, cached: false, download: published?.download, gallery: published?.gallery, publishError: publishError || undefined });
      if (published) { log(`download: ${published.download}`); log(`gallery:  ${published.gallery}`); }
    }
  } finally {
    if (!has('keep-frames')) cleanFrames(dir);
  }

  // the record lists every film this piece delivers: a run of one orientation keeps the other
  // orientation from an earlier run while its file is still on disk
  const freshBy = new Map(results.map((r) => [r.format, r]));
  const delivered = ['16:9', '9:16']
    .filter((f) => freshBy.has(f) || (run.formats?.[f]?.video && fs.existsSync(path.join(dir, run.formats[f].video))))
    .map((f) => freshBy.get(f) || { ...run.formats[f], format: f, cached: true, download: run.formats[f].download || null });
  const payload = {
    ok: !warnings.some((w) => /review FAIL|text: FAIL|QC FAIL/.test(w)),
    piece: path.relative(ROOT, dir),
    title,
    lines: parsed.beats.length,
    cast: story.cast.map((c) => ({ id: c.id, name: c.name, kind: c.kind })),
    scenes: story.scenes,
    plan: direction.map((d) => ({ shot: d.shot, set: d.set, light: d.light, action: d.action })),
    formats: [...delivered, ...results.filter((r) => !delivered.some((d) => d.format === r.format))],
    warnings,
    timings: { analysisMs: stage.analysisMs, narrationMs: stage.narrationMs },
    tookMs: Date.now() - t0,
  };
  payload.resultFile = `${payload.piece}/renders/result.json`;
  const compact = compactResult(payload);
  try {
    fs.mkdirSync(path.join(dir, 'renders'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'renders', 'result.json'), JSON.stringify(compact, null, 1) + '\n');
  } catch { /* the run.json below still carries the full record */ }
  writeRun(dir, { ...run, tookMs: payload.tookMs, resultFile: payload.resultFile, result: compact });

  finish(payload, (p) => {
    for (const r of p.formats) {
      log(`${r.format}  ${r.duration.toFixed(2)}s  ${mb(r.bytes)}  ${r.checks}  review ${r.review}${r.qc ? `  qc ${r.qc}` : ''}${r.cached ? '  (cached)' : ''}`);
      log(`  video  ${path.join(p.piece, r.video)}`);
      log(`  sha256 ${r.sha256}`);
      if (r.download) log(`  download ${r.download}`);
    }
    log(`result ${p.resultFile || path.join(p.piece, 'renders/run.json')}  ${elapsed(t0)}`);
    for (const w of p.warnings) log(`warning: ${w}`);
  }, compact);
}

main().catch((e) => {
  if (asJson) {
    process.stdout.write(JSON.stringify(errorResult(e)) + '\n');
    console.error(`sar: ${e.message}`);
  } else {
    console.error(`sar: ${e.message}`);
  }
  process.exit(1);
});
