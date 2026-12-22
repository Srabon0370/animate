// SAR doctor — a real, read-only dependency check with one fix line per problem.
// It runs the actual binaries and browser launch instead of guessing from package.json.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { ROOT } from './compose.mjs';
import { setupPath } from './render.mjs';
import { listAssets } from './assets.mjs';

const require = createRequire(import.meta.url);
const exists = (p) => { try { return fs.existsSync(p); } catch { return false; } };
const quiet = (cmd, args, opts = {}) => spawnSync(cmd, args, { encoding: 'utf8', timeout: 15000, maxBuffer: 1 << 24, ...opts });

export async function doctor() {
  setupPath();
  const checks = [];
  const add = (id, status, detail, fix = null) => checks.push({ id, status, detail, ...(fix ? { fix } : {}) });

  // Node runtime
  const major = Number(process.versions.node.split('.')[0]);
  add('node', major >= 18 ? 'pass' : 'fail', `Node ${process.version} (18+ required)`,
    major >= 18 ? null : 'install Node.js 20 LTS from https://nodejs.org');

  // ffmpeg / ffprobe — ask the real binaries in the same PATH the renderer uses
  for (const tool of ['ffmpeg', 'ffprobe']) {
    const r = quiet(tool, ['-version']);
    const first = String(r.stdout || r.stderr || '').split('\n')[0].trim();
    add(tool, r.status === 0 ? 'pass' : 'fail', r.status === 0 ? first : 'not runnable on PATH',
      r.status === 0 ? null : 'run python3 scripts/sar-browser-deps.py (or install ffmpeg)');
  }

  // Node packages used by the pipeline
  const npm = [
    ['msedge-tts', 'Edge TTS (online narration)', 'npm ci'],
    ['playwright', 'Playwright renderer', 'npm ci && npx playwright install chromium'],
  ];
  for (const [pkg, label, fix] of npm) {
    let ok = false;
    try { require.resolve(pkg); ok = true; } catch { /* missing */ }
    add(`npm:${pkg}`, ok ? 'pass' : 'fail', ok ? `${label} package resolved` : `${label} package is not installed`, ok ? null : fix);
  }

  // Real Chromium launch, with the same environment as a render
  let chromiumVersion = null;
  try {
    const pw = await import('playwright');
    const browser = await pw.chromium.launch({ headless: true });
    chromiumVersion = browser.version();
    await browser.close();
    add('chromium', 'pass', `headless Chromium launched (${chromiumVersion})`);
  } catch (e) {
    const missingBrowser = /Executable doesn't exist|browserType\.launch/i.test(String(e.message || e));
    add('chromium', 'fail', `cannot launch headless Chromium: ${String(e.message || e).split('\n')[0].slice(0, 180)}`,
      missingBrowser ? 'npx playwright install chromium && python3 scripts/sar-browser-deps.py' : 'run python3 scripts/sar-browser-deps.py');
  }

  // Fonts for captions / text measurement
  const fontConf = process.env.FONTCONFIG_FILE || path.join(os.homedir(), '.local/sar-sysroot/etc/fonts/fonts.conf');
  const fontOk = exists(fontConf);
  const fc = quiet('fc-list', [':lang=en', 'family']);
  const fcOk = fc.status === 0 && String(fc.stdout || '').trim().length > 0;
  add('fonts', fontOk || fcOk ? 'pass' : 'warn', fontOk ? `fontconfig file present: ${fontConf}` : fcOk ? 'system fonts available through fc-list' : 'no fontconfig file or system font list found',
    fontOk || fcOk ? null : 'run python3 scripts/sar-browser-deps.py');

  // Local Piper fallback and espeak phonemes
  const piperDir = process.env.SAR_PIPER_DIR || path.join(os.homedir(), '.local/share/sar/piper/voices');
  const localPiper = path.join(os.homedir(), '.local/share/sar/piper-venv/bin/piper');
  const piperBin = process.env.SAR_PIPER_BIN || (exists(localPiper) ? localPiper : 'piper');
  const piperExec = exists(piperBin) || quiet('which', [piperBin]).status === 0;
  let models = [];
  try {
    models = fs.readdirSync(piperDir).filter((f) => f.endsWith('.onnx') && exists(path.join(piperDir, f.replace(/\.onnx$/, '.onnx.json')))).map((f) => f.replace(/\.onnx$/, '')).sort();
  } catch { /* no directory */ }
  const edgeOk = (() => { try { require.resolve('msedge-tts'); return true; } catch { return false; } })();
  if (piperExec && models.length) add('piper', 'pass', `${models.length} local voice(s): ${models.join(', ')}`);
  else add('piper', edgeOk ? 'warn' : 'fail', `${piperExec ? 'binary found' : 'piper binary missing'}; ${models.length} voice model(s) in ${piperDir}`,
    'python3 scripts/sar-piper.py  (installs venv + 6 local voices)');

  const py = process.env.SAR_PIPER_PY || path.join(os.homedir(), '.local/share/sar/piper-venv/bin/python');
  const phon = exists(py) ? quiet(py, [path.join(ROOT, 'scripts/sar-phonemes.py')], { input: JSON.stringify(['night']) }) : null;
  let espeakOk = false;
  try { espeakOk = phon && phon.status === 0 && Array.isArray(JSON.parse(phon.stdout)); } catch { /* fallback below */ }
  add('phonemes', espeakOk ? 'pass' : 'warn', espeakOk ? 'espeak-ng phonemizer works through scripts/sar-phonemes.py' : 'espeak-ng helper unavailable; lip sync will use the built-in rule phonemizer',
    espeakOk ? null : 'python3 scripts/sar-piper.py  (installs piper-tts and espeak data; rules still work offline)');

  // Optional ASR: faster-whisper improves word timings when present; pipeline uses letter estimates otherwise
  const asr = quiet('python3', ['-c', 'import faster_whisper; print(getattr(faster_whisper, "__version__", "installed"))']);
  const asrOk = asr.status === 0;
  add('asr', asrOk ? 'pass' : 'warn', asrOk ? `faster-whisper ${String(asr.stdout || '').trim()}` : 'faster-whisper not installed; word times use the built-in estimate (phoneme lip sync still works)',
    asrOk ? null : 'python3 -m pip install faster-whisper  (optional, improves word boundaries)');

  // Asset library: readable, valid JSON and writable
  const kinds = ['characters', 'environments', 'props', 'rigs', 'animations'];
  const counts = {};
  let badJson = 0, missingDirs = [];
  for (const k of kinds) {
    const dir = path.join(ROOT, 'assets', k);
    if (!exists(dir)) { missingDirs.push(k); counts[k] = 0; continue; }
    let n = 0;
    const walk = (d) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const f = path.join(d, e.name);
        if (e.isDirectory()) walk(f);
        else if (e.name.endsWith('.json')) {
          n++;
          try { JSON.parse(fs.readFileSync(f, 'utf8')); } catch { badJson++; }
        }
      }
    };
    try { walk(dir); } catch { /* unreadable */ }
    counts[k] = n;
  }
  const lib = listAssets().length;
  const writable = (() => { try { fs.accessSync(path.join(ROOT, 'assets'), fs.constants.W_OK | fs.constants.R_OK); return true; } catch { return false; } })();
  const libOk = writable && !badJson && missingDirs.length === 0 && counts.rigs > 0 && counts.animations > 0;
  add('assets', libOk ? 'pass' : 'warn', `${lib} record(s): ${kinds.map((k) => `${k} ${counts[k]}`).join(', ')}${badJson ? `; ${badJson} invalid JSON` : ''}${missingDirs.length ? `; missing ${missingDirs.join(', ')}` : ''}${writable ? '' : '; assets/ is not writable'}`,
    libOk ? null : 'check assets/ permissions, or run node bin/sar.mjs selftest to create missing studio defaults');

  // Free disk
  let free = null;
  try { const st = fs.statfsSync(ROOT); free = Number(st.bavail) * Number(st.bsize); } catch { /* ignore */ }
  if (free != null) {
    const gb = free / (1024 ** 3);
    add('disk', gb >= 1 ? 'pass' : gb >= 0.25 ? 'warn' : 'fail', `${gb.toFixed(1)} GB free in the workspace`, gb >= 1 ? null : 'free disk space in the workspace (renders are written under pieces/)');
  } else add('disk', 'warn', 'could not read free disk space');

  // Python runtime (scripts and optional ASR)
  const python = quiet('python3', ['--version']);
  const pyLine = String(python.stdout || python.stderr || '').trim();
  add('python3', python.status === 0 ? 'pass' : 'warn', python.status === 0 ? pyLine : 'python3 not found (only needed for optional setup scripts)', python.status === 0 ? null : 'install python3 for scripts/sar-browser-deps.py and scripts/sar-piper.py');

  const problems = checks.filter((c) => c.status === 'fail');
  const warnings = checks.filter((c) => c.status === 'warn');
  return { ok: problems.length === 0, checks, problems: problems.map((c) => `${c.id}: ${c.detail}`), warnings: warnings.map((c) => `${c.id}: ${c.detail}`) };
}
