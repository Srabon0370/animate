// Free narration: Microsoft Edge's neural voices, one take per line, no key and no account.
// The takes land in <piece>/voice/ and tools/voice.mjs (wired in lib/render.mjs makeVoice) lays them
// out on one timeline, so the picture can cut with the voice instead of with a word-count guess.
//
// Every take is cached by (voice, rate, pitch, text) in .sar-cache/voice/, so a re-run, a second
// format or an edited script only asks the service for the lines that changed.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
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

/**
 * Synthesize every script line as its own take and write <piece>/voice/script.json.
 * Takes are cached per line, so unchanged lines are never re-requested.
 * @returns {Promise<{voice: string, takes: string[], script: object, cached: boolean, synthesized: number}>}
 */
export async function narrate({ dir, beats, voice = 'andrew', rate = '-12%', pitch = '-2Hz', lead = 0.9, tail = 0.9, force = false }) {
  const name = VOICES[voice] || voice;
  const vdir = path.join(dir, 'voice');
  const cdir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../.sar-cache/voice');
  fs.mkdirSync(vdir, { recursive: true });
  fs.mkdirSync(cdir, { recursive: true });

  const hashOf = (text) => crypto.createHash('sha256').update([name, rate, pitch, text].join('\u0000')).digest('hex').slice(0, 16);
  const wanted = beats.map((b, i) => {
    const text = speakable(b.text);
    // a beat of air between lines; the line before the payoff hangs longer, so the last line lands after a silence
    const after = i === beats.length - 2 ? 1.25 : 0.45;
    return { id: `l${i + 1}`, text, hash: hashOf(text), after };
  });
  const key = crypto.createHash('sha256').update(wanted.map((t) => t.hash).join('\u0000')).digest('hex').slice(0, 16);

  const scriptFile = path.join(vdir, 'script.json');
  const take = (L) => path.join(vdir, `${L.id}.mp3`);
  let prev = null;
  try { prev = JSON.parse(fs.readFileSync(scriptFile, 'utf8')); } catch { /* first run */ }
  if (!force && prev && prev.key === key && prev.lines?.length === wanted.length && prev.lines.every((L) => fs.existsSync(take(L)))) {
    return { voice: name, takes: prev.lines.map(take), script: prev, cached: true, synthesized: 0 };
  }

  let tts = null;
  let synthesized = 0;
  const lines = [];
  try {
    for (const L of wanted) {
      const dest = take(L);
      const cachedTake = path.join(cdir, `${L.hash}.mp3`);
      if (!force && fs.existsSync(cachedTake)) {
        fs.copyFileSync(cachedTake, dest);
      } else {
        if (!tts) {
          tts = new MsEdgeTTS();
          await tts.setMetadata(name, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3);
        }
        const tmp = path.join(vdir, `.take-${L.id}`);
        fs.mkdirSync(tmp, { recursive: true });
        let err;
        for (let attempt = 0; attempt < 3; attempt++) {
          try { await tts.toFile(tmp, L.text, { rate, pitch }); err = null; break; } catch (e) { err = e; }
          await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
        }
        if (err) throw new Error(`take "${L.text}" failed: ${err.message}`);
        fs.renameSync(path.join(tmp, 'audio.mp3'), dest);
        fs.rmSync(tmp, { recursive: true, force: true });
        fs.copyFileSync(dest, cachedTake);
        synthesized++;
      }
      lines.push({ id: L.id, text: L.text, file: `${L.id}.mp3`, after: L.after, hash: L.hash });
    }
  } finally {
    if (tts) tts.close();
  }

  const script = { lead, tail, key, voice: name, rate, pitch, lines };
  fs.writeFileSync(scriptFile, JSON.stringify(script, null, 1));
  return { voice: name, takes: lines.map((L) => path.join(vdir, L.file)), script, cached: false, synthesized };
}
