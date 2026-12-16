// =====================================================================
//  SAR scene repair — re-render the shot that broke, not the film.
//
//  QC reports defects with real times (a black stretch, a dead plate). A scene is a contiguous
//  run of shots in one set, and the piece draws deterministically from time, so a scene can be
//  re-rendered on its own: export.mjs takes --from/--to frame numbers. The new frames are encoded
//  to a segment and spliced into the delivered file between the untouched neighbours; the audio
//  stream is copied, so music, voice and lip sync keep their exact timing.
//
//  The splice is frame-exact (trim=start_frame), so durations and cuts do not drift.
// =====================================================================
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { FORMATS, SKILL } from './compose.mjs';

const FPS = 24;
const tool = (name) => path.join(SKILL, 'tools', name);
const run = (cmd, args, opts = {}) => spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 1 << 27, ...opts });

function pieceMeta(dir) {
  return JSON.parse(fs.readFileSync(path.join(dir, 'piece.json'), 'utf8'));
}

// one window per scene: the first shot's start to the last shot's end (storyboard.json is written
// by compose.mjs from the same beats the renderer cuts on)
export function sceneWindows(dir) {
  const sbPath = path.join(dir, 'storyboard.json');
  if (!fs.existsSync(sbPath)) return [];
  const sb = JSON.parse(fs.readFileSync(sbPath, 'utf8'));
  const shots = sb.shots || [];
  // scenes are numbered from 1, the same numbers --repair and the plan use
  return (sb.scenes || []).map((s, i) => {
    const first = shots[s.from], last = shots[s.to];
    if (!first || !last) return null;
    const id = Number.isFinite(s.id) && s.id > 0 ? s.id : i + 1;
    return { id, set: s.set, light: s.light, from: s.from, to: s.to, t0: first.t0, t1: last.t1 };
  }).filter(Boolean);
}

// the scenes covering a set of defect times (a black stretch at 6.3s belongs to one scene)
export function scenesForTimes(dir, times) {
  const wanted = (times || []).filter(Number.isFinite);
  return sceneWindows(dir).filter((w) => wanted.some((t) => t >= w.t0 - 0.05 && t < w.t1 + 0.05));
}

// merge overlapping windows, and refuse anything outside the film
function cleanWindows(windows, frames) {
  const list = [...windows].sort((a, b) => a.t0 - b.t0);
  const out = [];
  for (const w of list) {
    const f0 = Math.max(0, Math.round(w.t0 * FPS));
    const f1 = Math.min(frames, Math.round(w.t1 * FPS));
    if (f1 - f0 < 2) continue;
    const prev = out[out.length - 1];
    if (prev && f0 <= prev.f1) prev.f1 = Math.max(prev.f1, f1);
    else out.push({ ...w, f0, f1 });
  }
  return out;
}

// export.mjs writes into frames/ for the piece's main format and frames-<w>x<h>/ for the others
function framesDirFor(dir, format) {
  const [w, h] = FORMATS[format];
  const meta = pieceMeta(dir);
  return meta.formats?.[0] === format ? path.join(dir, 'frames') : path.join(dir, `frames-${w}x${h}`);
}

function encodeSegment({ dir, format, f0, f1, out, log }) {
  const frames = framesDirFor(dir, format);
  const pattern = path.join(frames, 'f%04d.png');
  if (!fs.existsSync(path.join(frames, `f${String(f0).padStart(4, '0')}.png`))) {
    throw new Error(`no frame ${f0} in ${path.relative(process.cwd(), frames)} — did the range render fail?`);
  }
  // a high-quality intermediate: the splice re-encodes once at delivery quality
  const args = ['-y', '-hide_banner', '-loglevel', 'error',
    '-framerate', String(FPS), '-start_number', String(f0), '-i', pattern,
    '-frames:v', String(f1 - f0), '-vf', 'scale=in_range=full:out_range=tv,format=yuv420p',
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '16', '-profile:v', 'high', '-level:v', '4.0',
    '-pix_fmt', 'yuv420p', '-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
    '-g', String(Math.max(1, Math.round(FPS * 2))), '-r', String(FPS), '-an', out];
  const t = Date.now();
  const r = run('ffmpeg', args);
  if (r.status !== 0) throw new Error(`segment encode failed: ${(r.stderr || '').trim().split('\n').slice(-3).join(' ')}`);
  log(`  segment ${f0}..${f1 - 1} -> ${path.basename(out)} (${((f1 - f0) / FPS).toFixed(2)}s of picture, encoded in ${((Date.now() - t) / 1000).toFixed(1)}s)`);
  return out;
}

// one ffmpeg pass: untouched ranges decoded from the delivered file, repaired ranges from their
// segments, audio copied so nothing downstream shifts
function splice({ video, segments, frames, out, log }) {
  const inputs = ['-i', video];
  const parts = [];
  let cursor = 0;
  segments.forEach((s, i) => {
    inputs.push('-i', s.file);
    if (s.f0 > cursor) parts.push(`[0:v]trim=start_frame=${cursor}:end_frame=${s.f0},setpts=PTS-STARTPTS[p${i}h]`);
    parts.push(`[${i + 1}:v]setpts=PTS-STARTPTS[p${i}s]`);
    cursor = s.f1;
  });
  if (cursor < frames) parts.push(`[0:v]trim=start_frame=${cursor}:end_frame=${frames},setpts=PTS-STARTPTS[pt]`);
  const labels = [];
  let n = 0;
  segments.forEach((s, i) => {
    if (s.f0 > 0 || i > 0) labels.push(`[p${i}h]`);
    labels.push(`[p${i}s]`);
    n += (s.f0 > 0 || i > 0) ? 2 : 1;
  });
  if (cursor < frames) { labels.push('[pt]'); n += 1; }
  const graph = `${parts.join(';')};${labels.join('')}concat=n=${n}:v=1:a=0[v]`;
  const args = ['-y', '-hide_banner', '-loglevel', 'error', ...inputs,
    '-filter_complex', graph, '-map', '[v]', '-map', '0:a?',
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '22', '-profile:v', 'high', '-level:v', '4.0',
    '-pix_fmt', 'yuv420p', '-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
    '-g', String(Math.max(1, Math.round(FPS * 2))), '-r', String(FPS),
    '-frames:v', String(frames), '-c:a', 'copy', '-movflags', '+faststart', out];
  const t = Date.now();
  const r = run('ffmpeg', args);
  if (r.status !== 0) throw new Error(`splice failed: ${(r.stderr || '').trim().split('\n').slice(-4).join(' ')}`);
  log(`  spliced ${segments.length} repaired scene(s) into ${path.basename(out)} in ${((Date.now() - t) / 1000).toFixed(1)}s`);
  return out;
}

// re-render each window (frames only, no audio) and return a repaired copy in renders/
export function repairScenes({ dir: pieceDir, format, scenes, workers = 4, log = () => {} }) {
  if (!FORMATS[format]) throw new Error(`unknown format "${format}"`);
  const dir = path.resolve(pieceDir);
  const meta = pieceMeta(dir);
  const frames = Number(meta.format?.frames || 0);
  if (!frames) throw new Error('piece.json has no frame count');
  const windows = cleanWindows(scenes || [], frames);
  if (!windows.length) throw new Error('no scene window to repair (scene ids or times did not resolve)');

  const frameDir = framesDirFor(dir, format);
  const segDir = path.join(dir, 'renders', 'repair');
  fs.mkdirSync(segDir, { recursive: true });
  const [w, h] = FORMATS[format];
  const lines = [];

  // leftovers from an interrupted run would be joined into the new sequence
  for (const d of [path.join(dir, 'frames'), path.join(dir, `frames-${w}x${h}`)]) fs.rmSync(d, { recursive: true, force: true });

  const segments = [];
  try {
    for (const win of windows) {
      lines.push(`scene ${win.id} (${win.set}) frames ${win.f0}..${win.f1 - 1}`);
      log(`  rendering scene ${win.id} (${win.set}) ${((win.f1 - win.f0) / FPS).toFixed(2)}s, frames ${win.f0}..${win.f1 - 1}`);
      const tFrames = Date.now();
      const r = run(process.execPath, [tool('export.mjs'), dir, '--format', format,
        '--from', String(win.f0), '--to', String(win.f1 - 1), '--workers', String(workers),
        '--no-audio', '--no-mux']);
      if (r.status !== 0) throw new Error(`frame render failed for scene ${win.id}: ${(r.stderr || r.stdout || '').trim().split('\n').slice(-8).join(' ')}`);
      log(`  drew ${win.f1 - win.f0} frame(s) in ${((Date.now() - tFrames) / 1000).toFixed(1)}s`);
      const file = path.join(segDir, `scene-${String(win.id).padStart(2, '0')}.mp4`);
      encodeSegment({ dir, format, f0: win.f0, f1: win.f1, out: file, log });
      segments.push({ ...win, file });
    }
    const video = path.join(dir, 'renders', `share-${w}x${h}.mp4`);
    if (!fs.existsSync(video)) throw new Error(`no delivered film at ${video}`);
    const out = path.join(dir, 'renders', `repair-${w}x${h}.mp4`);
    splice({ video, segments, frames, out, log });
    return { video: out, scenes: windows.map((s) => s.id), log: lines.join('\n') };
  } finally {
    // the repaired frames have served their purpose; a full render would clear them anyway
    for (const d of [path.join(dir, 'frames'), path.join(dir, `frames-${w}x${h}`)]) fs.rmSync(d, { recursive: true, force: true });
    if (fs.existsSync(frameDir) && !fs.readdirSync(frameDir).length) fs.rmdirSync(frameDir);
    fs.rmSync(segDir, { recursive: true, force: true });
  }
}
