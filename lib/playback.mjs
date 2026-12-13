// Sync wrappers the QC stage uses to prove an encoded film is actually playable, not just probeable.
// The real work is scripts/sar-playback.mjs, run in a child so QC stays synchronous. QC plays the
// whole film (`playbackFull`); `playbackProbe` is the 1.1 s version for a quick manual check.
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'sar-playback.mjs');

export function playbackProbe(video, width, height, timeoutMs = 30000) {
  const t0 = Date.now();
  const r = spawnSync(process.execPath, [SCRIPT, '--probe', video, '--expect', `${width}x${height}`], {
    encoding: 'utf8', timeout: timeoutMs, maxBuffer: 1 << 24, env: process.env,
  });
  const ms = Date.now() - t0;
  const lines = String(r.stdout || '').trim().split('\n').filter((l) => l.startsWith('{'));
  let parsed = null;
  for (let i = lines.length - 1; i >= 0 && !parsed; i--) {
    try { parsed = JSON.parse(lines[i]); } catch { /* keep looking */ }
  }
  const one = parsed?.results?.[0];
  if (!one) {
    return { ok: false, detail: `playback probe did not run (${r.status === null ? 'timed out' : `exit ${r.status}`}): ${String(r.stderr || '').trim().split('\n').slice(-1)[0] || 'no output'}`, ms };
  }
  return { ok: Boolean(parsed.ok) && Boolean(one.ok), detail: `${one.detail} (${ms} ms)`, ms, result: one };
}

// The whole film, from the first frame to `ended`, in the same headless Chromium. A mid-film decode
// break passes the probe (the first second is fine) and fails this. Costs about the film's duration.
export function playbackFull(video, width, height, { duration = 0, shotsDir = null, timeoutMs = null } = {}) {
  const t0 = Date.now();
  const args = [SCRIPT, '--full', video, '--expect', `${width}x${height}`];
  if (shotsDir) args.push('--shots', shotsDir);
  const budget = timeoutMs ?? Math.round(((duration || 0) * 1.6 + 60) * 1000);
  const r = spawnSync(process.execPath, args, { encoding: 'utf8', timeout: budget, maxBuffer: 1 << 24, env: process.env });
  const ms = Date.now() - t0;
  const lines = String(r.stdout || '').trim().split('\n').filter((l) => l.startsWith('{'));
  let one = null;
  for (let i = lines.length - 1; i >= 0 && !one; i--) {
    // --full prints one result object per film; --probe prints one wrapper object with `results`
    try { const p = JSON.parse(lines[i]); one = p.results?.[0] || (p.file ? p : null); } catch { /* keep looking */ }
  }
  if (!one) {
    return { ok: false, detail: `full playback did not run (${r.status === null ? 'timed out' : `exit ${r.status}`}): ${String(r.stderr || '').trim().split('\n').slice(-1)[0] || 'no output'}`, ms, result: null };
  }
  return { ok: Boolean(one.ok), detail: one.detail, ms, result: one, shots: one.shots || [] };
}
