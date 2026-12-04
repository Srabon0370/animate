// Fingerprints and the last run's result, so an unchanged script never renders twice and a caller
// can read one small file (renders/run.json) instead of the whole log.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

// bump when lib/compose.mjs, lib/sar-scene.js or lib/narrate.mjs change what a piece is
export const SAR_VERSION = 2;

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
