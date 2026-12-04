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
import path from 'node:path';
import { parseScript } from '../lib/script.mjs';
import { compose, slugify, ROOT, FORMATS } from '../lib/compose.mjs';
import { setupPath, build, textcheck, exportVideo, makeVoice, makePoster, reviewAsync, probe, cleanFrames } from '../lib/render.mjs';
import { narrate } from '../lib/narrate.mjs';
import { publish } from '../lib/publish.mjs';
import { fingerprint, readRun, writeRun, sha256File, cachedRender } from '../lib/cache.mjs';

const USAGE = `SAR — script animation render

  SAR -V <script>          vertical (9:16, 1080x1920)
  SAR -H <script>          horizontal (16:9, 1920x1080)
  SAR -V -H <script>       both formats in one run, one narrator
  SAR publish <piece dir>  upload an already-rendered piece

options
  --json             one line of JSON on stdout, progress on stderr (for agents)
  --fresh            ignore the last render and build again
  --verbose          print the beats and the full review summary
  --style cut-paper  style kit (only cut-paper is wired so far)
  --bpm <n>          tempo and cut grid (default 120)
  --name <slug>      piece folder name
  --workers <n>      parallel render pages (default 4)
  --no-publish       render only, no upload
  --no-review        skip the measured review pass
  --keep-frames      keep the rendered PNG frames
  --cap-scale <n>    multiply caption size (auto-shrinks on text overflow)
  --voice <name>     narrator: andrew (default), brian, ryan, william, or an Edge voice ShortName
  --no-voice         render silent (the score alone)`;

const VALUED = new Set(['format', 'style', 'bpm', 'name', 'workers', 'cap-scale', 'voice']);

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

const asJson = has('json');
const verbose = has('verbose');
// with --json nothing but the result may reach stdout: a caller reads the whole stream
const log = (s) => (asJson ? process.stderr : process.stdout).write(`${asJson ? '' : 'sar  '}${s}\n`);
const elapsed = (t0) => `${((Date.now() - t0) / 1000).toFixed(1)}s`;
const mb = (n) => `${(n / 1e6).toFixed(1)} MB`;

function finish(payload, human) {
  if (asJson) {
    process.stdout.write(JSON.stringify(payload) + '\n');
    return;
  }
  human(payload);
}

async function doPublish(pieceDir, { format, title, duration, checks, video }) {
  const file = video || ['share.mp4', 'final.mp4'].map((f) => path.join(pieceDir, 'renders', f)).find((f) => fs.existsSync(f));
  if (!file || !fs.existsSync(file)) throw new Error(`no render in ${pieceDir}/renders — run SAR on the script first`);
  const poster = path.join(pieceDir, 'renders', `poster-${FORMATS[format].join('x')}.jpg`);
  const fallback = path.join(pieceDir, 'renders', 'poster.jpg');
  return publish({ video: file, poster: fs.existsSync(poster) ? poster : fs.existsSync(fallback) ? fallback : null, title, format, duration, checks });
}

async function main() {
  const t0 = Date.now();

  if (positionals[0] === 'publish') {
    const pieceDir = path.resolve(positionals[1] || '');
    const meta = JSON.parse(fs.readFileSync(path.join(pieceDir, 'piece.json'), 'utf8'));
    const format = meta.formats?.[0] || (meta.format.width > meta.format.height ? '16:9' : '9:16');
    const run = readRun(pieceDir);
    const entry = run.formats?.[format];
    const res = await doPublish(pieceDir, {
      format, title: meta.title, duration: entry?.duration ?? meta.format.duration,
      checks: entry?.checks || 'manual', video: entry && path.join(pieceDir, entry.video),
    });
    return finish({ ok: true, piece: path.relative(ROOT, pieceDir), download: res.download, gallery: res.gallery },
      (p) => { log(`download: ${p.download}`); log(`gallery:  ${p.gallery}`); });
  }

  const scriptPath = positionals[0];
  if (!scriptPath) { console.error(USAGE); process.exit(2); }
  const raw = fs.readFileSync(path.resolve(scriptPath), 'utf8');
  const parsed = parseScript(raw);

  const bpm = Number(opt('bpm', parsed.meta.bpm || 120));
  const style = opt('style', parsed.meta.style || 'cut-paper');
  if (style !== 'cut-paper') throw new Error(`only the cut-paper style is wired for script rendering so far (got "${style}")`);
  const workers = Number(opt('workers', 4));
  const title = parsed.meta.title || parsed.title;
  const slug = opt('name', slugify(title));
  const dir = path.join(ROOT, 'pieces', slug);
  const voiceName = opt('voice', parsed.meta.voice || 'andrew');
  const voiceOn = !has('no-voice');
  const voiceWord = voiceOn ? `voice:${voiceName}` : 'silent';

  const requested = [...(has('vertical') ? ['9:16'] : []), ...(has('horizontal') ? ['16:9'] : []), ...(options.has('format') ? [opt('format')] : [])];
  const formats = [...new Set(requested.length ? requested : ['9:16'])];
  for (const f of formats) if (!FORMATS[f]) throw new Error(`unknown format "${f}" (9:16 or 16:9)`);

  // everything that decides the picture, so an unchanged request reuses the render on disk
  const keyFor = (f, vw) => fingerprint([raw, f, bpm, style, vw, opt('cap-scale', 'auto'), title]);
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
    try {
      fs.mkdirSync(dir, { recursive: true });
      const n = await narrate({ dir, beats: parsed.beats, voice: voiceName, force: has('fresh') });
      log(n.cached ? `narrator: ${n.voice}, takes reused` : `narrator: ${n.voice}, ${n.synthesized} new take${n.synthesized === 1 ? '' : 's'}`);
      const v = makeVoice(dir);
      voice = { lines: v.lines, duration: v.duration };
      log(`voice: ${v.lines.length} lines, ${v.duration.toFixed(2)}s`);
    } catch (e) {
      narrationFailed = true;
      log(`narrator skipped: ${e.message} — rendering silent`);
    }
  }
  // a silent render must not satisfy a later request for narration, so the key records what happened
  if (narrationFailed) {
    for (const f of formats) {
      keys[f] = keyFor(f, 'silent');
      usable[f] = has('fresh') ? null : cachedRender(dir, run.formats?.[f], keys[f]);
    }
  }

  const results = [];
  const warnings = [];
  try {
    for (const format of formats) {
      const key = keys[format];
      const hit = usable[format];
      if (hit) {
        log(`${format}: cached render, ${mb(hit.bytes)}, ${hit.checks}`);
        const entry = { ...hit, format, cached: true };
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
      let capScale = Number(opt('cap-scale', 1));
      let composed, checks = 'text: n/a';
      for (let attempt = 0; attempt < 3; attempt++) {
        composed = compose({ beats: parsed.beats, title, format, bpm, style, dir, capScale, voice });
        build(dir);
        const tc = textcheck(dir, format);
        checks = tc.line;
        if (tc.ok) { log(`${format}: ${tc.line}`); break; }
        if (attempt === 2) { warnings.push(`${format}: ${tc.line}`); log(`${format}: ${tc.line}`); break; }
        for (const issue of tc.issues.slice(0, 4)) log(`       ${issue.trim()}`);
        capScale *= 0.86;
        log(`${format}: caption overflow -> captions ${(capScale * 100).toFixed(0)}%`);
      }
      log(`${format}: ${composed.duration.toFixed(2)}s, payoff ${composed.payT.toFixed(2)}s — rendering (${workers} workers)`);

      const exp = exportVideo(dir, { format, workers, noCaptions: Boolean(voice) });
      // both formats of one piece export to renders/share.mp4, so keep a format-named copy:
      // the tools reuse the piece directory, and a cache entry must never point at another format
      const size = FORMATS[format].join('x');
      const video = path.join(dir, 'renders', `share-${size}.mp4`);
      fs.copyFileSync(exp.video, video);
      const info = probe(video);
      const posterAt = Math.min(info.duration - 0.15, composed.payT + 0.45);
      const poster = makePoster(dir, video, posterAt, `poster-${size}.jpg`);

      // the review reads the render; it runs while the upload does
      const rvP = has('no-review') ? null : reviewAsync(dir, format).done;
      let published = null, publishError = null;
      if (!has('no-publish')) {
                  try { published = await doPublish(dir, { format, title, duration: info.duration, checks, video }); }
        catch (e) { publishError = e.message; }
      }
      let rv = null;
      if (rvP) {
        try { rv = await rvP; } catch (e) { warnings.push(`${format}: review failed (${e.message})`); }
      }

      let reviewFile = null;
      if (rv) {
        reviewFile = path.join(dir, 'renders', `review-${size}.txt`);
        fs.copyFileSync(rv.file, reviewFile);
      }
      const entry = {
        key,
        format,
        video: path.relative(dir, video).replace(/\\/g, '/'),
        poster: poster ? path.relative(dir, poster).replace(/\\/g, '/') : null,
        duration: +info.duration.toFixed(3),
        bytes: info.bytes,
        sha256: sha256File(video),
        checks,
        review: rv ? (rv.ok ? 'PASS' : 'FAIL') : 'skipped',
        reviewFile: reviewFile ? path.relative(dir, reviewFile).replace(/\\/g, '/') : null,
        capScale: +capScale.toFixed(3),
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

  const payload = {
    ok: !warnings.some((w) => /review FAIL|text: FAIL/.test(w)),
    piece: path.relative(ROOT, dir),
    title,
    lines: parsed.beats.length,
    formats: results,
    warnings,
    tookMs: Date.now() - t0,
  };
  writeRun(dir, { ...run, tookMs: payload.tookMs });


  finish(payload, (p) => {
    for (const r of p.formats) {
      log(`${r.format}  ${r.duration.toFixed(2)}s  ${mb(r.bytes)}  ${r.checks}  review ${r.review}${r.cached ? '  (cached)' : ''}`);
      log(`  video  ${path.join(p.piece, r.video)}`);
      log(`  sha256 ${r.sha256}`);
      if (r.download) log(`  download ${r.download}`);
    }
    log(`result ${path.join(p.piece, 'renders/run.json')}  ${elapsed(t0)}`);
    for (const w of p.warnings) log(`warning: ${w}`);
  });
}

main().catch((e) => {
  if (asJson) {
    process.stdout.write(JSON.stringify({ ok: false, error: e.message }) + '\n');
    console.error(`sar: ${e.message}`);
  } else {
    console.error(`sar: ${e.message}`);
  }
  process.exit(1);
});
