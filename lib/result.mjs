// Compact machine-readable result for every render. The full record stays in
// pieces/<name>/renders/run.json; this is the small shape a caller needs:
// status, output paths, duration, review/QC verdicts and counts, warnings, timing.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './compose.mjs';

const rel = (piece, p) => (p ? path.posix.join(piece.replace(/\\/g, '/'), String(p).replace(/\\/g, '/')) : null);

function qcCounts(piece, qcFile) {
  if (!qcFile) return { passed: null, total: null, warnings: null };
  try {
    const q = JSON.parse(fs.readFileSync(path.join(ROOT, piece, qcFile), 'utf8'));
    const checks = Array.isArray(q.checks) ? q.checks : [];
    return {
      passed: checks.filter((c) => c.status === 'pass').length,
      total: checks.length,
      warnings: checks.filter((c) => c.status === 'warn').length,
    };
  } catch { return { passed: null, total: null, warnings: null }; }
}

export function compactResult(payload) {
  const piece = String(payload.piece || '').replace(/\\/g, '/');
  const formats = (payload.formats || []).map((r) => {
    const qc = qcCounts(piece, r.qcFile);
    return {
      format: r.format,
      video: rel(piece, r.video),
      poster: rel(piece, r.poster),
      duration: r.duration,
      bytes: r.bytes,
      sha256: r.sha256,
      text: r.checks || null,
      review: r.review || 'skipped',
      qc: r.qc || 'skipped',
      qcPassed: qc.passed,
      qcTotal: qc.total,
      qcWarnings: qc.warnings ?? (r.qcWarnings || []).length,
      qcFile: rel(piece, r.qcFile),
      cached: Boolean(r.cached),
      download: r.download || null,
      ...(r.qcFix ? { qcFix: r.qcFix } : {}),
    };
  });
  return {
    ok: Boolean(payload.ok),
    status: payload.ok ? 'ok' : 'failed',
    kind: 'render',
    piece,
    title: payload.title || null,
    lines: payload.lines ?? null,
    cast: (payload.cast || []).map((c) => c.name || c.id).filter(Boolean),
    duration: formats.length ? formats[0].duration : null,
    formats,
    warnings: payload.warnings || [],
    tookMs: payload.tookMs ?? null,
    resultFile: piece ? `${piece}/renders/result.json` : null,
  };
}

export function errorResult(error) {
  return { ok: false, status: 'error', kind: 'error', error: String(error?.message || error || 'unknown error') };
}
