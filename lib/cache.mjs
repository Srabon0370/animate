// Fingerprints and the last run's result, so an unchanged script never renders twice and a caller
// can read one small file (renders/run.json) instead of the whole log.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const SKILL = path.join(ROOT, 'plugins/animate/skills/animate');

// Every module that decides what a piece looks and sounds like. The cache key carries a hash of
// them, so a code change can never hand back a film drawn by the old code: no manual version bump.
const PICTURE = [
  'lib/compose.mjs', 'lib/story.mjs', 'lib/direct.mjs', 'lib/assets.mjs', 'lib/narrate.mjs', 'lib/script.mjs',
  'lib/scene/core.js', 'lib/scene/sets.js', 'lib/scene/props.js', 'lib/scene/rig.js', 'lib/scene/shots.js',
  'plugins/animate/skills/animate/styles/cut-paper/kit.js',
  'plugins/animate/skills/animate/kit/core.js', 'plugins/animate/skills/animate/kit/morph.js',
  'plugins/animate/skills/animate/kit/board.js', 'plugins/animate/skills/animate/kit/score-head.js',
  'plugins/animate/skills/animate/kit/score-tail.js',
  'plugins/animate/skills/animate/tools/export.mjs',
].map((f) => path.join(ROOT, f));

function codeHash() {
  const h = crypto.createHash('sha256');
  for (const f of PICTURE) {
    let body = 'missing';
    try { body = fs.readFileSync(f); } catch { /* a missing part is a change too */ }
    h.update(path.relative(ROOT, f)).update('\u0000').update(body);
  }
  return h.digest('hex').slice(0, 12);
}

// the picture code's fingerprint; it replaces the hand-kept version number
export const SAR_VERSION = codeHash();

export function fingerprint(parts) {
  const h = crypto.createHash('sha256').update(`sar-${SAR_VERSION}`);
  for (const p of parts) h.update('\u0000').update(String(p));
  return h.digest('hex').slice(0, 16);
}

export function sha256File(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

const runFile = (dir) => path.join(dir, 'renders', 'run.json');

export function readRun(dir) {
  try {
    const run = JSON.parse(fs.readFileSync(runFile(dir), 'utf8'));
    return run && typeof run === 'object' && run.formats ? run : { version: SAR_VERSION, formats: {} };
  } catch {
    return { version: SAR_VERSION, formats: {} };
  }
}

export function writeRun(dir, run) {
  fs.mkdirSync(path.dirname(runFile(dir)), { recursive: true });
  fs.writeFileSync(runFile(dir), JSON.stringify(run, null, 1) + '\n');
}

// a cached format entry is only trusted when the file is still there at the recorded size
export function cachedRender(dir, entry, key) {
  if (!entry || entry.key !== key) return null;
  const file = path.join(dir, entry.video);
  try {
    if (fs.statSync(file).size !== entry.bytes) return null;
  } catch {
    return null;
  }
  return entry;
}
