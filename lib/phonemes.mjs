// Phoneme data for lip sync. Each spoken word in voice.json gets a short viseme sequence.
// Local espeak-ng (installed with Piper) gives real phonemes when it is present; otherwise a
// small rule-based English phonemizer keeps lip sync working with no extra install. The scene
// runtime reads word.ph and picks the mouth shape at the current time inside the word.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// mouth shapes: open (0 closed .. 1 wide open), width (0.45 rounded .. 1.1 wide)
export const LIP_SHAPES = {
  SIL: { o: 0.0, w: 0.8 },
  M: { o: 0.02, w: 0.74 }, B: { o: 0.04, w: 0.78 }, P: { o: 0.02, w: 0.74 },
  F: { o: 0.12, w: 0.94 }, V: { o: 0.12, w: 0.94 },
  TH: { o: 0.16, w: 0.98 }, S: { o: 0.14, w: 1.04 }, Z: { o: 0.14, w: 1.04 },
  SH: { o: 0.22, w: 0.8 }, CH: { o: 0.22, w: 0.8 }, JH: { o: 0.22, w: 0.84 },
  T: { o: 0.16, w: 0.94 }, D: { o: 0.18, w: 0.94 }, N: { o: 0.18, w: 0.88 },
  NG: { o: 0.2, w: 0.86 }, L: { o: 0.28, w: 0.92 }, R: { o: 0.28, w: 0.72 },
  K: { o: 0.24, w: 0.88 }, G: { o: 0.24, w: 0.88 }, H: { o: 0.32, w: 0.9 },
  W: { o: 0.26, w: 0.5 }, Y: { o: 0.24, w: 1.02 },
  AA: { o: 1.0, w: 0.94 }, AE: { o: 0.86, w: 1.02 }, AH: { o: 0.6, w: 0.9 },
  AO: { o: 0.9, w: 0.68 }, AW: { o: 0.88, w: 0.62 }, AY: { o: 0.72, w: 1.0 },
  EH: { o: 0.58, w: 1.0 }, EY: { o: 0.55, w: 1.0 }, IH: { o: 0.38, w: 1.0 },
  IY: { o: 0.3, w: 1.08 }, OW: { o: 0.78, w: 0.62 }, OY: { o: 0.72, w: 0.66 },
  UH: { o: 0.48, w: 0.58 }, UW: { o: 0.38, w: 0.48 }, ER: { o: 0.42, w: 0.8 },
};

// English words that do not follow the spelling rules
const DICT = {
  a: ['AH'], the: ['TH', 'AH'], to: ['T', 'UW'], of: ['AH', 'V'], and: ['AE', 'N', 'D'],
  i: ['AY'], you: ['Y', 'UW'], are: ['AA', 'R'], is: ['IH', 'Z'], was: ['W', 'AH', 'Z'],
  were: ['W', 'ER'], be: ['B', 'IY'], been: ['B', 'IH', 'N'], have: ['H', 'AE', 'V'],
  has: ['H', 'AE', 'Z'], had: ['H', 'AE', 'D'], do: ['D', 'UW'], does: ['D', 'AH', 'Z'],
  done: ['D', 'AH', 'N'], one: ['W', 'AH', 'N'], once: ['W', 'AH', 'N', 'S'],
  two: ['T', 'UW'], who: ['H', 'UW'], what: ['W', 'AH', 'T'], where: ['W', 'EH', 'R'],
  when: ['W', 'EH', 'N'], why: ['W', 'AY'], there: ['TH', 'EH', 'R'], their: ['TH', 'EH', 'R'],
  they: ['TH', 'EY'], them: ['TH', 'EH', 'M'], this: ['TH', 'IH', 'S'], that: ['TH', 'AE', 'T'],
  these: ['TH', 'IY', 'Z'], those: ['TH', 'OW', 'Z'], said: ['S', 'EH', 'D'],
  says: ['S', 'EH', 'Z'], again: ['AH', 'G', 'EH', 'N'], gone: ['G', 'AO', 'N'],
  come: ['K', 'AH', 'M'], some: ['S', 'AH', 'M'], love: ['L', 'AH', 'V'],
  give: ['G', 'IH', 'V'], live: ['L', 'IH', 'V'], move: ['M', 'UW', 'V'],
  eye: ['AY'], eyes: ['AY', 'Z'], light: ['L', 'AY', 'T'], night: ['N', 'AY', 'T'],
  right: ['R', 'AY', 'T'], high: ['H', 'AY'], through: ['TH', 'R', 'UW'],
  though: ['TH', 'OW'], thought: ['TH', 'AO', 'T'], earth: ['ER', 'TH'],
  heart: ['H', 'AA', 'R', 'T'], friend: ['F', 'R', 'EH', 'N', 'D'],
  world: ['W', 'ER', 'L', 'D'], forest: ['F', 'AO', 'R', 'AH', 'S', 'T'],
  meadow: ['M', 'EH', 'D', 'OW'], rabbit: ['R', 'AE', 'B', 'IH', 'T'],
  touches: ['T', 'AH', 'CH', 'IH', 'Z'], going: ['G', 'OW', 'IH', 'NG'],
  waiting: ['W', 'EY', 'T', 'IH', 'NG'], glowing: ['G', 'L', 'OW', 'IH', 'NG'],
  shines: ['SH', 'AY', 'N', 'Z'], whispers: ['W', 'IH', 'S', 'P', 'ER', 'Z'],
  every: ['EH', 'V', 'R', 'IY'], very: ['V', 'EH', 'R', 'IY'], ready: ['R', 'EH', 'D', 'IY'],
  little: ['L', 'IH', 'T', 'AH', 'L'], together: ['T', 'AH', 'G', 'EH', 'TH', 'ER'],
  another: ['AH', 'N', 'AH', 'TH', 'ER'], nothing: ['N', 'AH', 'TH', 'IH', 'NG'],
  something: ['S', 'AH', 'M', 'TH', 'IH', 'NG'], beautiful: ['B', 'Y', 'UW', 'T', 'AH', 'F', 'AH', 'L'],
  quiet: ['K', 'W', 'AY', 'AH', 'T'], quite: ['K', 'W', 'AY', 'T'], warm: ['W', 'AO', 'R', 'M'],
  whole: ['H', 'OW', 'L'], tiny: ['T', 'AY', 'N', 'IY'], golden: ['G', 'OW', 'L', 'D', 'AH', 'N'],
  softly: ['S', 'AO', 'F', 'T', 'L', 'IY'], darkness: ['D', 'AA', 'R', 'K', 'N', 'AH', 'S'],
  smallest: ['S', 'M', 'AO', 'L', 'AH', 'S', 'T'], matters: ['M', 'AE', 'T', 'ER', 'Z'],
  anymore: ['EH', 'N', 'IY', 'M', 'AO', 'R'], beyond: ['B', 'IH', 'Y', 'AA', 'N', 'D'],
  falling: ['F', 'AO', 'L', 'IH', 'NG'], waiting: ['W', 'EY', 'T', 'IH', 'NG'],
};

const IPA = {
  'ɑ': 'AA', 'ɒ': 'AA', 'ɔ': 'AO', 'æ': 'AE', 'ʌ': 'AH', 'ə': 'AH', 'ɐ': 'AH', 'ɚ': 'ER', 'ɝ': 'ER', 'ɜ': 'ER',
  'ɛ': 'EH', 'ɪ': 'IH', 'ᵻ': 'IH', 'i': 'IY', 'ʊ': 'UH', 'u': 'UW', 'e': 'EH', 'o': 'OW', 'a': 'AE', 'y': 'Y',
  'θ': 'TH', 'ð': 'TH', 'ʃ': 'SH', 'ʒ': 'SH', 'ŋ': 'NG', 'ɹ': 'R', 'ɾ': 'T', 'r': 'R', 'ɫ': 'L', 'l': 'L',
  'w': 'W', 'j': 'Y', 'h': 'H', 'x': 'K', 'ç': 'H', 'ʔ': 'T', 'ɡ': 'G', 'g': 'G', 'c': 'K', 'q': 'K',
  'ɲ': 'N', 'ʎ': 'L', 'β': 'V', 'ʋ': 'V', 'ɸ': 'F', 'ɕ': 'SH', 'ʑ': 'SH', 'ɟ': 'D', 'ʈ': 'T', 'ɖ': 'D',
  'm': 'M', 'b': 'B', 'p': 'P', 'f': 'F', 'v': 'V', 's': 'S', 'z': 'Z', 't': 'T', 'd': 'D', 'n': 'N', 'k': 'K',
};

export function ipaToVisemes(ipa) {
  const out = [];
  const s = String(ipa || '');
  const diph = { 'aɪ': 'AY', 'eɪ': 'EY', 'aʊ': 'AW', 'oʊ': 'OW', 'ɔɪ': 'OY', 'ɪə': 'IH', 'eə': 'EH', 'ʊə': 'UH' };
  for (let i = 0; i < s.length; i++) {
    const two = s.slice(i, i + 2);
    if (diph[two]) { if (out[out.length - 1] !== diph[two]) out.push(diph[two]); i++; continue; }
    const v = IPA[s[i]];
    if (v && out[out.length - 1] !== v) out.push(v);
  }
  return out.length ? out : ['AH'];
}

const trim = (w) => String(w || '').toLowerCase().replace(/[^a-z']/g, '');

// Small deterministic fallback. Good enough for mouth shapes when espeak-ng is not installed.
export function ruleVisemes(word) {
  let s = trim(word);
  if (!s) return ['AH'];
  if (DICT[s]) return [...DICT[s]];
  // simple plural / past endings after a dictionary hit on the stem
  const stem = s.replace(/'(s|re|ve|ll|d)$/, '');
  if (stem !== s) s = stem;
  if (DICT[s] && /s$/.test(word.toLowerCase())) return [...DICT[s], 'Z'];
  const out = [];
  let i = 0;
  while (i < s.length) {
    const three = s.slice(i, i + 3), two = s.slice(i, i + 2), c = s[i], next = s[i + 1] || '';
    // common vowel digraphs
    const digraph = {
      ough: null, eigh: 'EY', igh: 'AY', air: 'EH R', ear: 'IH R', eer: 'IH R',
      oo: 'UW', ee: 'IY', ea: 'IY', ie: 'IY', ei: 'EY', ai: 'EY', ay: 'EY', oa: 'OW',
      ow: 'OW', ou: 'AW', oi: 'OY', oy: 'OY', au: 'AO', aw: 'AO', ew: 'UW', ui: 'UW',
      ue: 'UW', oe: 'OW', igh: 'AY',
    };
    if (three === 'igh' || three === 'eigh' || three === 'ough') {
      if (three === 'ough') { out.push('AO'); i += 3; continue; }
      out.push(three === 'eigh' ? 'EY' : 'AY'); i += 3; continue;
    }
    const dg = { sh: 'SH', ch: 'CH', th: 'TH', ph: 'F', wh: 'W', ck: 'K', ng: 'NG', qu: 'K W', gh: null };
    if (dg[two] !== undefined) {
      if (dg[two]) for (const t of dg[two].split(' ')) out.push(t);
      i += 2; continue;
    }
    if (digraph[two]) {
      // "ow" at the end or before n/l is usually OW; "ou" before gh is handled above
      if (two === 'ow') out.push('OW');
      else for (const t of digraph[two].split(' ')) out.push(t);
      i += 2; continue;
    }
    // silent final e after a consonant
    if (c === 'e' && i === s.length - 1 && i > 1 && !/[aeiouy]/.test(s[i - 1])) { i++; continue; }
    if ('aeiou'.includes(c)) {
      const map = { a: 'AE', e: 'EH', i: 'IH', o: 'AA', u: 'AH' };
      // a vowel before r takes the r-coloured shape; before final e it is long
      if (c === 'r' || (i + 1 < s.length && s[i + 1] === 'r' && !/[aeiou]/.test(s[i + 2] || ''))) { out.push('ER'); i++; if (s[i] === 'r') i++; continue; }
      out.push(map[c]); i++; continue;
    }
    if (c === 'y') { out.push(i === 0 ? 'Y' : 'IH'); i++; continue; }
    if (c === 'r') { out.push('R'); i++; continue; }
    if (c === 'c') { out.push(/[eiy]/.test(next) ? 'S' : 'K'); i++; continue; }
    if (c === 'g') { out.push(/[eiy]/.test(next) ? 'JH' : 'G'); i++; continue; }
    if (c === 'x') { out.push('K', 'S'); i++; continue; }
    if (c === 'q') { out.push('K'); i++; continue; }
    if (c === 'j') { out.push('JH'); i++; continue; }
    const single = { b: 'B', d: 'D', f: 'F', h: 'H', k: 'K', l: 'L', m: 'M', n: 'N', p: 'P', s: 'S', t: 'T', v: 'V', w: 'W', z: 'Z' };
    if (single[c]) out.push(single[c]);
    if (/'/.test(c)) { /* apostrophe: skip */ }
    i++;
  }
  // collapse repeated consonants and empty results
  const clean = out.filter((v, k) => v !== out[k - 1] || /[AEIOU]/.test(v));
  return clean.length ? clean : ['AH'];
}

function usePiperPhonemes(words) {
  const py = process.env.SAR_PIPER_PY || path.join(os.homedir(), '.local/share/sar/piper-venv/bin/python');
  const helper = path.join(ROOT, 'scripts', 'sar-phonemes.py');
  if (!fs.existsSync(py) || !fs.existsSync(helper)) return null;
  const r = spawnSync(py, [helper], { input: JSON.stringify(words), encoding: 'utf8', timeout: 30000, maxBuffer: 1 << 24 });
  if (r.status !== 0 || !r.stdout) return null;
  try {
    const ipa = JSON.parse(r.stdout.trim());
    if (!Array.isArray(ipa) || ipa.length !== words.length) return null;
    return ipa.map((p, i) => (p ? ipaToVisemes(p) : ruleVisemes(words[i])));
  } catch { return null; }
}

/**
 * Add a viseme sequence to every word in <piece>/voice.json. Returns a small coverage summary.
 * @returns {{source: string, words: number, total: number, lines: number}}
 */
export function enrichVoice(dir) {
  const file = path.join(dir, 'voice.json');
  if (!fs.existsSync(file)) return null;
  const voice = JSON.parse(fs.readFileSync(file, 'utf8'));
  const lines = voice.lines || [];
  const unique = [...new Set(lines.flatMap((L) => (L.words || []).map((x) => trim(x.w))).filter(Boolean))];
  const byPy = usePiperPhonemes(unique);
  const map = new Map(unique.map((w, i) => [w, byPy ? byPy[i] : ruleVisemes(w)]));
  let words = 0, total = 0;
  for (const L of lines) {
    for (const w of L.words || []) {
      total++;
      const key = trim(w.w);
      const ph = map.get(key) || ruleVisemes(w.w);
      w.ph = ph.length ? ph : ['AH'];
      if (w.ph.length) words++;
    }
  }
  const ph = { source: byPy ? 'espeak' : 'rules', words, total, lines: lines.length };
  voice.phonemes = ph;
  fs.writeFileSync(file, JSON.stringify(voice, null, 1));
  return ph;
}
