// Thin wrappers over the repo's own tools (build / textcheck / export / review) with the
// static ffmpeg + ffprobe binaries this repo installs, so no system packages are needed.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { ROOT, SKILL } from './compose.mjs';
import { enrichVoice } from './phonemes.mjs';

// scripts/sar-browser-deps.py installs a full ffmpeg (drawtext), fonts and Chromium's GUI libraries
// into ~/.local without root; fall back to the bundled static binaries and to system fonts when present.
const LOCAL_BIN = path.join(os.homedir(), '.local', 'sar-bin');
const FFMPEG_DIR = fs.existsSync(path.join(LOCAL_BIN, 'ffmpeg')) ? LOCAL_BIN : path.join(ROOT, 'node_modules/ffmpeg-static');
const FFPROBE_DIR = fs.existsSync(path.join(LOCAL_BIN, 'ffprobe')) ? LOCAL_BIN : path.join(ROOT, 'node_modules/ffprobe-static/bin',
  process.platform === 'win32' ? 'win32/x64' : process.platform === 'darwin' ? 'darwin/x64' : 'linux/x64');
const SYSROOT = path.join(os.homedir(), '.local', 'sar-sysroot', 'usr/lib/x86_64-linux-gnu');
const FONTS_CONF = path.join(os.homedir(), '.local', 'sar-sysroot', 'etc', 'fonts', 'fonts.conf');

export function setupPath() {
  const dirs = [FFMPEG_DIR, FFPROBE_DIR].filter((d) => fs.existsSync(d));
  process.env.PATH = [...dirs, process.env.PATH || ''].join(path.delimiter);
  if (fs.existsSync(SYSROOT)) process.env.LD_LIBRARY_PATH = [SYSROOT, process.env.LD_LIBRARY_PATH || ''].filter(Boolean).join(':');
  if (fs.existsSync(FONTS_CONF)) {
    process.env.FONTCONFIG_FILE = FONTS_CONF;
    process.env.FONTCONFIG_PATH = path.dirname(FONTS_CONF);
  }
}

function run(cmd, args, { capture = false } = {}) {
  const r = spawnSync(cmd, args, { cwd: ROOT, encoding: 'utf8', stdio: capture ? 'pipe' : 'inherit' });
  return { ok: r.status === 0, out: `${r.stdout || ''}${r.stderr || ''}`, status: r.status };
}

const tool = (name) => path.join(SKILL, 'tools', name);

export function build(dir) {
  const r = run(process.execPath, [tool('build.mjs'), dir], { capture: true });
  if (!r.ok) throw new Error(`build failed:\n${r.out}`);
  return r.out.trim();
}

// fast (no frames rendered): every string traced to screen, cut off / overlapping / under the phone UI
export function textcheck(dir, format) {
  const r = run(process.execPath, [tool('textcheck.mjs'), dir, '--format', format, '--every', '72'], { capture: true });
  const line = r.out.split('\n').filter((l) => l.startsWith('text:')).pop() || 'text: FAIL (no output)';
  return { ok: /text: PASS/.test(line), line, out: r.out, issues: r.out.split('\n').filter((l) => /^\s+(FAIL|WARN)/.test(l)) };
}

export function exportVideo(dir, { format, workers = 4, noCaptions, shareOnly, preset = 'slow', jpeg = true, voiceOnly = false } = {}) {
  const args = [tool('export.mjs'), dir, '--format', format, '--workers', String(workers), '--share', '--preset', preset];
  if (jpeg) args.push('--jpeg');
  if (voiceOnly) args.push('--voice-only');
  if (noCaptions) args.push('--no-captions');
  if (shareOnly) args.push('--share-only');
  const r = run(process.execPath, args, { capture: true });
  if (!r.ok) throw new Error(`export failed:\n${r.out.split('\n').slice(-25).join('\n')}`);
  const video = path.join(dir, 'renders', 'share.mp4');
  if (!fs.existsSync(video)) throw new Error(`export finished without ${video}`);
  return { video, out: r.out };
}

// tools/voice.mjs: place the takes on one timeline and time every word (writes voice.wav + voice.json)
export function makeVoice(dir) {
  const r = run(process.execPath, [tool('voice.mjs'), dir], { capture: true });
  if (!r.ok) throw new Error(`voice timeline failed:\n${r.out.split('\n').slice(-8).join('\n')}`);
  const phonemes = enrichVoice(dir);
  return { ...JSON.parse(fs.readFileSync(path.join(dir, 'voice.json'), 'utf8')), phonemes, log: r.out.trim() };
}

// tools/still.mjs: a few frames side by side, the fast look check before a render
export function makeStills(dir, times, out, format, scale = 0.5) {
  const r = run(process.execPath, [tool('still.mjs'), dir, times.join(','), out, '--scale', String(scale), '--format', format], { capture: true });
  if (!r.ok || !fs.existsSync(out)) {
    const why = r.out.split('\n').filter((l) => /PAGE ERROR|Error:|failed|Unknown/.test(l)).slice(0, 4).join('\n') || r.out.slice(0, 800);
    throw new Error(`stills failed:\n${why}`);
  }
  return out;
}

// tools/storyboard.mjs: one frame per beat drawn into a contact sheet with its notes (no render)
export function makeBoard(dir, format) {
  const out = path.join(dir, 'storyboard.png');
  const r = run(process.execPath, [tool('storyboard.mjs'), dir, out, '--format', format], { capture: true });
  return r.ok && fs.existsSync(out) ? out : null;
}

export function makePoster(dir, video, at, name = 'poster.jpg') {
  const out = path.join(dir, 'renders', name);
  const r = run('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-ss', at.toFixed(2), '-i', video,
    '-frames:v', '1', '-vf', 'scale=720:-2', '-q:v', '3', out], { capture: true });
  return r.ok && fs.existsSync(out) ? out : null;
}

// tools/review.mjs, started in the background so the upload can run while the checks do
function readReview(out, dir) {
  const file = path.join(dir, 'renders', 'review.txt');
  fs.writeFileSync(file, out);
  const summary = out.split('\n').filter((l) => /^(text:|animation:|narration:|story flow|story arc:|dead beats:|all cuts on grid:|MORPHS:|anchor:|  loudest 100ms|  silence before it|  loudness:)/.test(l.trim()));
  return { ok: !summary.some((l) => /FAIL/.test(l)), summary, out, file };
}

export function reviewAsync(dir, format, { fast = false } = {}) {
  const args = [tool('review.mjs'), dir, '--format', format];
  if (fast) args.push('--fast');
  const child = spawn(process.execPath, args, { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  child.stdout.on('data', (d) => { out += d; });
  child.stderr.on('data', (d) => { out += d; });
  const done = new Promise((resolve, reject) => {
    child.on('error', reject);
    child.on('close', () => {
      const rv = readReview(out, dir);
      if (!out.trim()) reject(new Error('review produced no output'));
      else resolve(rv);
    });
  });
  return { done };
}

export function probe(video) {
  const r = run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,r_frame_rate', '-show_entries', 'format=duration,size', '-of', 'default=nw=1', video], { capture: true });
  const num = (k) => { const m = new RegExp(`^${k}=(.+)$`, 'm').exec(r.out); return m ? m[1].trim() : null; };
  return { width: Number(num('width')), height: Number(num('height')), duration: Number(num('duration')), bytes: Number(num('size')) };
}

export function cleanFrames(dir) {
  for (const name of fs.readdirSync(dir)) if (/^frames(-\d+x\d+)?$/.test(name)) fs.rmSync(path.join(dir, name), { recursive: true, force: true });
}
