// Script -> beats. One script line is one shot; duration follows the reading pace.
// Optional front matter (known keys only): title, style, bpm, subject, format, voice.

const KNOWN = new Set(['title', 'style', 'bpm', 'subject', 'format', 'voice', 'music', 'name']);
const WPS = 2.4;          // words per second on screen (review.mjs narration density cap is 3.5)
const MIN_BEAT = 1.5;     // seconds
const MAX_BEAT = 6.0;
const END_MIN = 2.75;     // the payoff is held

const clean = (s) => s
  .replace(/^\s*(?:#{1,6}|[-*\u2022]|>)\s*/, '')
  .replace(/^\s*\d+[.)]\s+/, '')
  .replace(/\*\*(.*?)\*\*/g, '$1')
  .replace(/__(.*?)__/g, '$1')
  .replace(/[*_`]/g, '')
  .replace(/\s+/g, ' ')
  .trim();

const words = (s) => s.trim().split(/\s+/).filter(Boolean).length;

// a long line is split at sentence boundaries so no single shot is unreadable
function splitLong(line) {
  if (words(line) <= 16) return [line];
  const parts = line.split(/(?<=[.!?])\s+/).map(clean).filter(Boolean);
  if (parts.length > 1) return parts.flatMap((p) => (words(p) > 16 ? splitLong(p) : [p]));
  // no punctuation: split in the middle at the nearest word
  const w = line.split(/\s+/), half = Math.ceil(w.length / 2);
  return [w.slice(0, half).join(' '), w.slice(half).join(' ')];
}

export function parseScript(raw) {
  if (!raw || !raw.trim()) throw new Error('empty script');
  const text = String(raw).replace(/\r\n?/g, '\n');
  const lines = text.split('\n');

  const meta = {};
  let i = 0;
  while (i < lines.length) {
    const l = lines[i].trim();
    if (!l) { i++; continue; }
    const m = /^([a-zA-Z][\w -]{0,20}):\s*(.+)$/.exec(l);
    if (!m || !KNOWN.has(m[1].toLowerCase())) break;
    meta[m[1].toLowerCase()] = m[2].trim();
    i++;
  }
  // a blank line after the front matter is not a beat
  while (i < lines.length && !lines[i].trim()) i++;

  const rawLines = lines.slice(i).join('\n').split('\n')
    .map(clean)
    .filter((l) => l && !/^\.{2,}$/.test(l) && !/^[-—_]{2,}$/.test(l));

  const texts = rawLines.flatMap(splitLong).slice(0, 24);
  if (!texts.length) throw new Error('no script lines found');

  const beats = texts.map((t, n) => {
    const isFirst = n === 0, isLast = n === texts.length - 1;
    const base = words(t) / WPS + 0.55;
    let dur = Math.min(MAX_BEAT, Math.max(MIN_BEAT, base));
    if (isFirst) dur = Math.max(dur, 2.0);
    if (isLast) dur = Math.max(dur, END_MIN);
    return {
      i: n,
      text: t,
      kind: isFirst ? 'title' : isLast ? 'end' : 'line',
      dur,
    };
  });

  const total = beats.reduce((a, b) => a + b.dur, 0);
  return {
    title: meta.title || (beats[0] && beats[0].text) || 'Untitled',
    meta,
    beats,
    total,
  };
}
