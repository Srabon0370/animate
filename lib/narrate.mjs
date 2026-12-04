// Free narration: Microsoft Edge's neural voices, one take per line, no key and no account.
// The takes land in <piece>/voice/ and tools/voice.mjs (wired in lib/render.mjs makeVoice) lays them
// out on one timeline, so the picture can cut with the voice instead of with a word-count guess.
import fs from 'node:fs';
import path from 'node:path';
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
 * @returns {Promise<{voice: string, takes: string[], script: object}>}
 */
export async function narrate({ dir, beats, voice = 'andrew', rate = '-12%', pitch = '-2Hz', lead = 0.9, tail = 0.9 }) {
  const name = VOICES[voice] || voice;
  const vdir = path.join(dir, 'voice');
  fs.mkdirSync(vdir, { recursive: true });

  const tts = new MsEdgeTTS();
  await tts.setMetadata(name, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3);
  const lines = [];
  try {
    for (const [i, b] of beats.entries()) {
      const id = `l${i + 1}`;
      const text = speakable(b.text);
      const tmp = path.join(vdir, `.take-${id}`);
      fs.mkdirSync(tmp, { recursive: true });
      let err;
      for (let attempt = 0; attempt < 3; attempt++) {
        try { await tts.toFile(tmp, text, { rate, pitch }); err = null; break; } catch (e) { err = e; }
        await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
      }
      if (err) throw new Error(`take "${text}" failed: ${err.message}`);
      fs.renameSync(path.join(tmp, 'audio.mp3'), path.join(vdir, `${id}.mp3`));
      fs.rmSync(tmp, { recursive: true, force: true });
      // a beat of air between lines; the line before the payoff hangs longer, so the last line lands after a silence
      const after = i === beats.length - 2 ? 1.25 : 0.45;
      lines.push({ id, text, file: `${id}.mp3`, after });
    }
  } finally {
    tts.close();
  }

  const script = { lead, tail, lines };
  fs.writeFileSync(path.join(vdir, 'script.json'), JSON.stringify(script, null, 1));
  return { voice: name, takes: lines.map((l) => path.join(vdir, l.file)), script };
}
