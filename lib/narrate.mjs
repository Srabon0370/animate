// Free narration and character voices: Microsoft Edge's neural voices, one take per line,
// no key and no account. The takes land in <piece>/voice/ and tools/voice.mjs (wired in
// lib/render.mjs makeVoice) lays them out on one timeline, so the picture cuts with the voice
// and the puppets can lip-sync to the word times it writes.
//
// Each line is read for its job and its speaker: a character keeps one voice for the whole film,
// an emotion bends rate and pitch, the journey moves (a touch quicker), the payoff lands (slower,
// lower). Every take is cached by (voice, rate, pitch, text) in .sar-cache/voice/, so a re-run,
// a second format, or an edited script only asks the service for the lines that changed.
import crypto from 'node:crypto';
import fs from 'node:fs';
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
 * @returns {Promise<{voice: string, takes: string[], script: object, cached: boolean, synthesized: number, keptBase: number}>}
 */
export async function narrate({ dir, beats, voice = 'andrew', cast = [], rate = '-12%', pitch = '-2Hz', lead = 0.9, tail = 0.9, force = false }) {
  const narrator = VOICES[voice] || voice;
  const byId = new Map((cast || []).map((c) => [c.id, c]));
  const vdir = path.join(dir, 'voice');
  const cdir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../.sar-cache/voice');
  fs.mkdirSync(vdir, { recursive: true });
  fs.mkdirSync(cdir, { recursive: true });

  const hashOf = (text, d, name) => crypto.createHash('sha256').update([name, d.rate, d.pitch, text].join('\u0000')).digest('hex').slice(0, 16);
  const wanted = beats.map((b, i) => {
    const ch = b.speaker ? byId.get(b.speaker) : null;
    const name = ch?.voice?.name || narrator;
    const role = delivery(b.kind, ch?.voice?.rate || rate, ch?.voice?.pitch || pitch, b.emotion);
    const text = speakable(b.speech ?? b.text);
    // a beat of air between lines; the line before the payoff hangs longer, so the last line lands after a silence
    const after = i === beats.length - 2 ? 1.25 : ch ? 0.5 : 0.45;
    const base = delivery(b.kind, ch?.voice?.rate || rate, ch?.voice?.pitch || pitch, 'neutral');
    return { id: `l${i + 1}`, kind: b.kind, text, d: role, d0: base, name, speaker: b.speaker || null, hash: hashOf(text, role, name), after };
  });
  const key = crypto.createHash('sha256').update(wanted.map((t) => t.hash).join('\u0000')).digest('hex').slice(0, 16);

  const scriptFile = path.join(vdir, 'script.json');
  const take = (L) => path.join(vdir, `${L.id}.mp3`);
  let prev = null;
  try { prev = JSON.parse(fs.readFileSync(scriptFile, 'utf8')); } catch { /* first run */ }
  if (!force && prev && prev.key === key && prev.lines?.length === wanted.length && prev.lines.every((L) => fs.existsSync(take(L)))) {
    return { voice: narrator, takes: prev.lines.map(take), script: prev, cached: true, synthesized: 0, keptBase: prev.lines.filter((L) => L.fallback).length };
  }

  let tts = null, ttsVoice = null;
  let synthesized = 0;
  const lines = [];
  try {
    const synth = async (L, d) => {
      const dest = take(L);
      const cachedTake = path.join(cdir, `${hashOf(L.text, d, L.name)}.mp3`);
      if (!force && fs.existsSync(cachedTake)) {
        fs.copyFileSync(cachedTake, dest);
        return dest;
      }
      if (!tts) tts = new MsEdgeTTS();
      if (ttsVoice !== L.name) {
        await tts.setMetadata(L.name, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3);
        ttsVoice = L.name;
      }
      const tmp = path.join(vdir, `.take-${L.id}`);
      fs.mkdirSync(tmp, { recursive: true });
      let err;
      // the free endpoint drops a stream now and then. Reconnect and try again with a longer wait:
      // one flaky line must not turn a whole narrated film into a silent one.
      for (let attempt = 0; attempt < 10; attempt++) {
        try {
          if (!tts) tts = new MsEdgeTTS();
          if (ttsVoice !== L.name) {
            await tts.setMetadata(L.name, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3);
            ttsVoice = L.name;
          }
          await tts.toFile(tmp, L.text, { rate: d.rate, pitch: d.pitch });
          err = null;
          break;
        } catch (e) {
          err = e;
          try { tts?.close(); } catch { /* already closed */ }
          tts = null; ttsVoice = null;
          await new Promise((r) => setTimeout(r, Math.min(8000, 800 * 2 ** attempt)));
        }
      }
      if (err) throw new Error(`take "${L.text}" failed: ${err.message}`);
      fs.renameSync(path.join(tmp, 'audio.mp3'), dest);
      fs.rmSync(tmp, { recursive: true, force: true });
      fs.copyFileSync(dest, cachedTake);
      synthesized++;
      return dest;
    };

    for (const L of wanted) {
      let d = L.d;
      let fallback = false;
      try {
        await synth(L, d);
      } catch (e) {
        // a character take can fail on the service side; the line is still read, by the narrator
        if (L.name !== narrator) { L.name = narrator; d = { ...L.d0 }; await synth(L, d); }
        else throw e;
      }
      // a long journey line is already near the reading limit: if the quicker take reads too fast,
      // say it again at the speaker's base pace (cached, so the check costs nothing on the next run)
      if (d.role === 'journey' && d.rate !== L.d0.rate) {
        const secs = spokenSeconds(take(L));
        if (!secs || WPS(L.text, secs) > DENSITY) {
          d = L.d0;
          fallback = true;
          await synth(L, d);
        }
      }
      // every take is measured, not only the journey lines: a narrator or a character reading faster
      // than the review's cap is said again a little slower, so a short line is never rushed. A very
      // short line has less room for its start and end, so it needs a little more margin.
      const shortLine = L.text.trim().split(/\s+/).filter(Boolean).length <= 5;
      const target = shortLine ? 2.1 : DENSITY - 0.2;
      for (let pass = 0; pass < 6; pass++) {
        const secs = spokenSeconds(take(L));
        if (!secs || WPS(L.text, secs) <= target) break;
        const slower = shift(d.rate, -8);
        if (slower === d.rate) break;
        d = { ...d, rate: slower };
        await synth(L, d);
      }
      lines.push({ id: L.id, text: L.text, file: `${L.id}.mp3`, after: L.after, hash: hashOf(L.text, d, L.name), voice: L.name, speaker: L.speaker, delivery: d.role, rate: d.rate, pitch: d.pitch, ...(fallback ? { fallback: true } : {}) });
    }
  } finally {
    if (tts) tts.close();
  }

  const script = { lead, tail, key, voice: narrator, rate, pitch, lines };
  fs.writeFileSync(scriptFile, JSON.stringify(script, null, 1));
  return { voice: narrator, takes: lines.map((L) => path.join(vdir, L.file)), script, cached: false, synthesized, keptBase: lines.filter((L) => L.fallback).length };
}
