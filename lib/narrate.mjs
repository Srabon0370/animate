// Free narration and character voices: Microsoft Edge's neural voices, one take per line,
// no key and no account. A local Piper voice is the offline fallback when Edge is unavailable
// (or when --tts piper is passed). The takes land in <piece>/voice/ and tools/voice.mjs (wired
// in lib/render.mjs makeVoice) lays them out on one timeline and adds phoneme visemes, so the
// picture cuts with the voice and the puppets lip-sync to the phonemes.
//
// Each line is read for its job and its speaker: a character keeps one voice for the whole film,
// two speaking characters never share a voice, an emotion bends rate and pitch, the journey moves
// (a touch quicker), the payoff lands (slower, lower). Every take is cached by
// (engine, voice, rate, pitch, text) in .sar-cache/voice/, so a re-run, a second format, or an
// edited script only asks for the lines that changed.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';

// the male voices worth hearing; any Edge ShortName also works (--voice en-US-GuyNeural)
export const VOICES = {
  andrew: 'en-US-AndrewNeural',   // warm, conversational — the default narrator
  brian: 'en-US-BrianNeural',     // younger, brighter
  ryan: 'en-GB-RyanNeural',       // British, measured
  william: 'en-AU-WilliamNeural', // Australian, easy-going
};

// Edge voices used when two speaking characters would otherwise share one voice
const VOICE_POOL = [
  'en-US-AvaNeural', 'en-US-AndrewNeural', 'en-US-EmmaNeural', 'en-US-BrianNeural',
  'en-US-JennyNeural', 'en-US-GuyNeural', 'en-US-AriaNeural', 'en-US-AnaNeural',
  'en-GB-SoniaNeural', 'en-GB-RyanNeural', 'en-GB-LibbyNeural', 'en-GB-ThomasNeural',
  'en-AU-NatashaNeural', 'en-AU-WilliamNeural', 'en-US-MichelleNeural', 'en-US-SteffanNeural',
];

// Piper model per Edge voice (the local fallback). Any missing model falls back to an installed one.
const PIPER_MODEL = {
  Andrew: 'en_US-ryan-high', Brian: 'en_US-joe-medium', Ryan: 'en_GB-alan-medium', William: 'en_GB-alan-medium',
  Aria: 'en_US-amy-medium', Ana: 'en_US-lessac-medium', Ava: 'en_US-lessac-medium', Jenny: 'en_US-amy-medium',
  Emma: 'en_US-amy-medium', Michelle: 'en_US-lessac-medium', Sonia: 'en_GB-alba-medium', Libby: 'en_GB-alba-medium',
  Guy: 'en_US-joe-medium', Christopher: 'en_US-joe-medium', Roger: 'en_US-ryan-high', Eric: 'en_US-joe-medium',
  Steffan: 'en_US-ryan-high', Natasha: 'en_GB-alba-medium', Thomas: 'en_GB-alan-medium',
};

const piperDir = () => process.env.SAR_PIPER_DIR || path.join(os.homedir(), '.local/share/sar/piper/voices');
const piperBin = () => {
  if (process.env.SAR_PIPER_BIN) return process.env.SAR_PIPER_BIN;
  const local = path.join(os.homedir(), '.local/share/sar/piper-venv/bin/piper');
  return fs.existsSync(local) ? local : 'piper';
};
const piperModels = () => {
  const dir = piperDir();
  try {
    return fs.readdirSync(dir).filter((f) => f.endsWith('.onnx') && fs.existsSync(path.join(dir, f.replace(/\.onnx$/, '.onnx.json'))))
      .map((f) => f.replace(/\.onnx$/, '')).sort();
  } catch { return []; }
};
const piperReady = () => piperModels().length > 0 && (fs.existsSync(piperBin()) || spawnSync('which', [piperBin()]).status === 0);
const piperModelFor = (edgeName, used = new Set()) => {
  const models = piperModels();
  if (!models.length) return null;
  const short = String(edgeName || '').split('-').pop().replace(/Neural$/, '');
  const pref = PIPER_MODEL[short] || 'en_US-amy-medium';
  if (models.includes(pref) && !used.has(pref)) return pref;
  return models.find((m) => !used.has(m)) || (models.includes(pref) ? pref : models[0]);
};
const lengthScale = (rate) => {
  const m = /^([+-]?\d+(?:\.\d+)?)\s*%$/.exec(String(rate || '').trim());
  if (!m) return 1;
  // Piper can read a short line slowly without sounding stretched; Edge keeps its old range
  return Math.max(0.55, Math.min(2.6, 1 - Number(m[1]) / 100));
};
function piperSay(text, dest, model, rate) {
  const dir = piperDir(), modelPath = path.join(dir, `${model}.onnx`), cfg = path.join(dir, `${model}.onnx.json`);
  if (!fs.existsSync(modelPath)) throw new Error(`piper voice model not found: ${modelPath}`);
  const r = spawnSync(piperBin(), ['-m', modelPath, '-c', cfg, '-f', dest, '--length-scale', lengthScale(rate).toFixed(3),
    '--noise-scale', '0.667', '--sentence-silence', '0.1'], { input: text, encoding: 'utf8', timeout: 60000, maxBuffer: 1 << 24 });
  if (r.error) throw new Error(`piper could not run (${r.error.message}); run python3 scripts/sar-piper.py`);
  if (r.status !== 0 || !fs.existsSync(dest)) throw new Error(`piper failed: ${String(r.stderr || r.stdout || '').trim().slice(-300)}`);
}

// what a reader should say, not what a caption shows: no em dashes read as "pause"
const speakable = (s) => s
  .replace(/[—–]/g, ', ')
  .replace(/[“”]/g, '"')
  .replace(/[‘’]/g, "'")
  .replace(/\.\.\./g, ',')
  .replace(/\s+/g, ' ')
  .trim();

// ---- delivery: each line is read for its job and its emotion, not all at one setting.
// Percent/Hz shifts are relative to the speaker's setting, so a character voice still holds.
const PACE = { journey: 6, payoff: -8 }; // percent on the rate
const DEPTH = -3;                        // Hz lower on the payoff line
const DENSITY = 3.3;                     // review fails a line above 3.5 words/s; keep a margin
const EMO = {
  excited: [6, 4], wonder: [2, 3], sad: [-8, -5], soft: [-4, -2], angry: [5, -6], neutral: [0, 0],
};

const shift = (v, by) => {
  const m = /^([+-]?\d+(?:\.\d+)?)\s*(%|Hz)$/i.exec(String(v).trim());
  if (!m) return v; // a value we cannot read is left exactly as the caller gave it
  const n = Math.round((Number(m[1]) + by) * 10) / 10;
  return `${n > 0 ? '+' : ''}${n}${m[2]}`;
};

function delivery(kind, rate, pitch, emotion) {
  const [er, ep] = EMO[emotion] || [0, 0];
  const role = kind === 'end' ? 'payoff' : kind === 'line' ? 'journey' : 'base';
  const dr = role === 'payoff' ? PACE.payoff : role === 'journey' ? PACE.journey : 0;
  const dp = role === 'payoff' ? DEPTH : 0;
  return { role, rate: shift(shift(rate, dr), er), pitch: shift(shift(pitch, dp), ep) };
}

const WPS = (text, seconds) => text.trim().split(/\s+/).filter(Boolean).length / seconds;

// how long a take actually speaks, trimmed of its silence the way tools/voice.mjs lays it out
const spokenSeconds = (file) => {
  const trim = 'silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.02';
  const r = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-af', `${trim},areverse,${trim},areverse`, '-ac', '1', '-ar', '48000', '-f', 's16le', '-'], { maxBuffer: 1 << 28 });
  return r.status === 0 && r.stdout ? r.stdout.length / 2 / 48000 : 0;
};

/**
 * Synthesize every line as its own take and write <piece>/voice/script.json.
 * A character (cast entry) keeps its voice; emotions bend the delivery; takes are cached per line.
 * @returns {Promise<{voice: string, takes: string[], script: object, cached: boolean, synthesized: number, keptBase: number, piper: number, offlineFallback: number}>}
 */
export async function narrate({ dir, beats, voice = 'andrew', cast = [], rate = '-12%', pitch = '-2Hz', lead = 0.9, tail = 0.9, force = false, tts = process.env.SAR_TTS || 'auto' }) {
  const narrator = VOICES[voice] || voice;
  const ttsMode = String(tts || 'auto').toLowerCase();
  if (!['auto', 'edge', 'piper'].includes(ttsMode)) throw new Error(`unknown tts mode "${tts}" (auto, edge or piper)`);
  const byId = new Map((cast || []).map((c) => [c.id, c]));
  const vdir = path.join(dir, 'voice');
  const cdir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../.sar-cache/voice');
  fs.mkdirSync(vdir, { recursive: true });
  fs.mkdirSync(cdir, { recursive: true });

  // Distinct speaking voices: if two speakers would share a voice (or a speaker would sound like
  // the narrator), give the later one a deterministic voice that nobody in the film uses yet.
  const usedVoices = new Set([narrator]);
  const voiceOverride = new Map();
  for (const b of beats) {
    if (!b.speaker || voiceOverride.has(b.speaker)) continue;
    const ch = byId.get(b.speaker);
    let name = ch?.voice?.name || narrator;
    if (usedVoices.has(name)) {
      const castNames = new Set((cast || []).map((c) => c.voice?.name).filter(Boolean));
      const pick = VOICE_POOL.find((v) => !usedVoices.has(v) && !castNames.has(v)) || VOICE_POOL.find((v) => !usedVoices.has(v));
      if (pick) name = pick;
    }
    voiceOverride.set(b.speaker, name);
    usedVoices.add(name);
  }

  const hashOf = (text, d, name, engine = 'edge') => crypto.createHash('sha256').update([engine, name, d.rate, d.pitch, text].join('\u0000')).digest('hex').slice(0, 16);
  const keyOf = (hashes) => crypto.createHash('sha256').update([...hashes, ttsMode].join('\u0000')).digest('hex').slice(0, 16);
  // one Piper model per edge voice name: a character keeps the same model on every line, and two
  // speaking characters get different models whenever the installed models allow it.
  const piperPick = new Map(), piperTaken = new Set();
  const pickPiper = (name) => {
    if (piperPick.has(name)) return piperPick.get(name);
    const m = piperModelFor(name, piperTaken);
    piperPick.set(name, m);
    if (m) piperTaken.add(m);
    return m;
  };
  const wanted = beats.map((b, i) => {
    const ch = b.speaker ? byId.get(b.speaker) : null;
    const name = (b.speaker && voiceOverride.get(b.speaker)) || ch?.voice?.name || narrator;
    const baseRate = ch?.voice?.rate || rate, basePitch = ch?.voice?.pitch || pitch;
    const d = delivery(b.kind, baseRate, basePitch, b.emotion);
    const text = speakable(b.speech ?? b.text);
    // a beat of air between lines; the line before the payoff hangs longer, so the last line lands after a silence
    const after = i === beats.length - 2 ? 1.25 : ch ? 0.5 : 0.45;
    const d0 = delivery(b.kind, baseRate, basePitch, 'neutral');
    const model = pickPiper(name);
    const edgeHash = hashOf(text, d, name, 'edge');
    const piperHash = model ? hashOf(text, d, `piper:${model}`, 'piper') : null;
    // auto: reuse whichever engine already has a cached take; no cache yet -> try Edge first
    const edgeCached = fs.existsSync(path.join(cdir, `${edgeHash}.mp3`));
    const piperCached = piperHash && fs.existsSync(path.join(cdir, `${piperHash}.wav`));
    const engine = ttsMode === 'piper' ? 'piper' : ttsMode === 'edge' ? 'edge' : edgeCached ? 'edge' : piperCached ? 'piper' : 'edge';
    const hash = engine === 'piper' ? piperHash : edgeHash;
    return { id: `l${i + 1}`, kind: b.kind, text, d, d0, name, speaker: b.speaker || null, after, piperModel: model, edgeHash, piperHash, engine, hash };
  });
  const key = keyOf(wanted.map((t) => t.hash));

  const scriptFile = path.join(vdir, 'script.json');
  let prev = null;
  try { prev = JSON.parse(fs.readFileSync(scriptFile, 'utf8')); } catch { /* first run */ }
  const prevTakes = prev ? prev.lines.map((L) => path.join(vdir, L.file || `${L.id}.mp3`)) : [];
  if (!force && prev && prev.key === key && prev.lines?.length === wanted.length && prevTakes.every((f) => fs.existsSync(f))) {
    return { voice: narrator, takes: prevTakes, script: prev, cached: true, synthesized: 0,
      keptBase: prev.lines.filter((L) => L.fallback).length, piper: prev.lines.filter((L) => L.engine === 'piper').length,
      offlineFallback: prev.lines.filter((L) => L.offlineFallback).length };
  }

  const canPiper = piperReady();
  if (ttsMode === 'piper' && !canPiper) throw new Error('offline Piper is not installed — run python3 scripts/sar-piper.py');
  let ttsClient = null, ttsVoice = null;
  let synthesized = 0;
  const lines = [];
  try {
    const synth = async (L, d, name, model, engine) => {
      const ext = engine === 'piper' ? 'wav' : 'mp3';
      const hash = hashOf(L.text, d, engine === 'piper' ? `piper:${model}` : name, engine);
      const dest = path.join(vdir, `${L.id}.${ext}`);
      const cachedTake = path.join(cdir, `${hash}.${ext}`);
      if (!force && fs.existsSync(cachedTake)) {
        fs.copyFileSync(cachedTake, dest);
        return { engine, hash, model, name, dest, file: `${L.id}.${ext}` };
      }
      if (engine === 'piper') {
        piperSay(L.text, dest, model, d.rate);
        fs.copyFileSync(dest, cachedTake);
        synthesized++;
        return { engine, hash, model, name, dest, file: `${L.id}.${ext}` };
      }
      if (!ttsClient) ttsClient = new MsEdgeTTS();
      if (ttsVoice !== name) {
        await ttsClient.setMetadata(name, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3);
        ttsVoice = name;
      }
      const tmp = path.join(vdir, `.take-${L.id}`);
      fs.mkdirSync(tmp, { recursive: true });
      let err;
      // in auto mode a local Piper voice is waiting, so do not spend a minute retrying Edge
      const attempts = ttsMode === 'auto' && canPiper ? 2 : 10;
      for (let attempt = 0; attempt < attempts; attempt++) {
        try {
          if (!ttsClient) ttsClient = new MsEdgeTTS();
          if (ttsVoice !== name) {
            await ttsClient.setMetadata(name, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3);
            ttsVoice = name;
          }
          await ttsClient.toFile(tmp, L.text, { rate: d.rate, pitch: d.pitch });
          err = null;
          break;
        } catch (e) {
          err = e;
          try { ttsClient?.close(); } catch { /* already closed */ }
          ttsClient = null; ttsVoice = null;
          await new Promise((r) => setTimeout(r, Math.min(8000, 800 * 2 ** attempt)));
        }
      }
      if (err) throw new Error(`take "${L.text}" failed: ${err.message}`);
      fs.renameSync(path.join(tmp, 'audio.mp3'), dest);
      fs.rmSync(tmp, { recursive: true, force: true });
      fs.copyFileSync(dest, cachedTake);
      synthesized++;
      return { engine, hash, model, name, dest, file: `${L.id}.${ext}` };
    };

    const attempt = async (L, d, name, model, preferred) => {
      if (ttsMode === 'piper') return synth(L, d, name, model, 'piper');
      if (ttsMode === 'edge') return synth(L, d, name, model, 'edge');
      try { return await synth(L, d, name, model, preferred); }
      catch (e) {
        if (preferred === 'edge' && canPiper) return synth(L, d, name, model, 'piper');
        throw e;
      }
    };

    for (const L of wanted) {
      let d = { ...L.d }, fallback = false, offlineFallback = false;
      let name = L.name, model = L.piperModel, res;
      try {
        res = await attempt(L, d, name, model, L.engine);
        if (res.engine === 'piper' && L.engine === 'edge') offlineFallback = true;
      } catch (e) {
        // a character take can fail on the service side; the line is still read, by the narrator
        if (name !== narrator) {
          name = narrator; d = { ...L.d0 };
          model = pickPiper(narrator);
          res = await attempt(L, d, name, model, ttsMode === 'piper' ? 'piper' : 'edge');
          if (res.engine === 'piper' && L.engine === 'edge') offlineFallback = true;
        } else throw e;
      }
      // a long journey line is already near the reading limit: if the quicker take reads too fast,
      // say it again at the speaker's base pace (cached, so the check costs nothing on the next run)
      if (d.role === 'journey' && d.rate !== L.d0.rate) {
        const secs = spokenSeconds(res.dest);
        if (!secs || WPS(L.text, secs) > DENSITY) {
          d = { ...L.d0 };
          fallback = true;
          res = await synth(L, d, name, model, res.engine);
        }
      }
      // every take is measured, not only the journey lines: a narrator or a character reading faster
      // than the review's cap is said again a little slower, so a short line is never rushed. A very
      // short line has less room for its start and end, so it needs a little more margin.
      const shortLine = L.text.trim().split(/\s+/).filter(Boolean).length <= 5;
      const target = shortLine ? 2.1 : DENSITY - 0.2;
      for (let pass = 0; pass < 10; pass++) {
        const secs = spokenSeconds(res.dest);
        if (!secs) break;
        const wps = WPS(L.text, secs);
        if (wps <= target) break;
        // Piper length-scale is close to linear in duration: jump to the scale that should hit the
        // target instead of taking eight-percent steps (a 3-word line can need a large change).
        let slower;
        if (res.engine === 'piper') {
          const cur = lengthScale(d.rate);
          const next = Math.min(2.6, cur * (wps / target) * 1.02);
          if (next <= cur + 0.01) break;
          const pct = Math.round((1 - next) * 100);
          slower = `${pct > 0 ? '+' : ''}${pct}%`;
        } else slower = shift(d.rate, -8);
        if (slower === d.rate) break;
        d = { ...d, rate: slower };
        res = await synth(L, d, name, model, res.engine);
      }
      const voiceUsed = res.engine === 'piper' ? `piper:${res.model}` : res.name;
      lines.push({ id: L.id, text: L.text, file: res.file, after: L.after, hash: res.hash, voice: voiceUsed,
        edgeVoice: res.name, engine: res.engine, ...(res.engine === 'piper' ? { piperModel: res.model } : {}),
        speaker: L.speaker, delivery: d.role, rate: d.rate, pitch: d.pitch,
        ...(fallback ? { fallback: true } : {}), ...(offlineFallback ? { offlineFallback: true } : {}) });
    }
  } finally {
    if (ttsClient) ttsClient.close();
  }

  const script = { lead, tail, key, voice: narrator, rate, pitch, tts: ttsMode, lines };
  fs.writeFileSync(scriptFile, JSON.stringify(script, null, 1));
  return { voice: narrator, takes: lines.map((L) => path.join(vdir, L.file)), script, cached: false, synthesized,
    keptBase: lines.filter((L) => L.fallback).length, piper: lines.filter((L) => L.engine === 'piper').length,
    offlineFallback: lines.filter((L) => L.offlineFallback).length };
}
