// Caption sidecars: the words that the film says, with the times the voice gives them.
// The film draws its captions on paper; these files are for a player, an editor or a phone
// with the sound off. Times come from voice.json, written by tools/voice.mjs, so a caption
// starts exactly when its line is spoken and survives a re-take.
import fs from 'node:fs';
import path from 'node:path';

const pad = (n, w = 2) => String(n).padStart(w, '0');
const clock = (t, sep) => {
  const ms = Math.max(0, Math.round(t * 1000));
  const h = Math.floor(ms / 3600000), m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000), f = ms % 1000;
  return `${pad(h)}:${pad(m)}:${pad(s)}${sep}${pad(f, 3)}`;
};

export function writeCaptions(dir) {
  const voiceFile = path.join(dir, 'voice.json');
  if (!fs.existsSync(voiceFile)) throw new Error('no voice.json: run with a voice first');
  const v = JSON.parse(fs.readFileSync(voiceFile, 'utf8'));
  const lines = (v.lines || []).filter((L) => L.text && Number.isFinite(L.t0) && Number.isFinite(L.t1));
  if (!lines.length) throw new Error('voice.json has no spoken lines');

  const srt = lines.map((L, i) =>
    `${i + 1}\n${clock(L.t0, ',')} --> ${clock(Math.max(L.t1, L.t0 + 0.4), ',')}\n${L.text}\n`).join('\n');
  const vtt = `WEBVTT\n\n${lines.map((L, i) =>
    `${i + 1}\n${clock(L.t0, '.')} --> ${clock(Math.max(L.t1, L.t0 + 0.4), '.')}\n${L.text}\n`).join('\n')}`;

  fs.mkdirSync(path.join(dir, 'renders'), { recursive: true });
  const srtFile = path.join(dir, 'renders', 'captions.srt');
  const vttFile = path.join(dir, 'renders', 'captions.vtt');
  fs.writeFileSync(srtFile, srt);
  fs.writeFileSync(vttFile, vtt);
  return { srt: srtFile, vtt: vttFile, lines: lines.length };
}
