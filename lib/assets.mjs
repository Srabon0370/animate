// =====================================================================
//  SAR asset library — the part of the studio that remembers.
//
//    assets/characters/<kind>/<id>.json   a puppet's identity: palette, voice, size, features
//    assets/environments/<id>.json       a place: set + palette + default props
//    assets/props/<id>.json              a cutout: type, colour, scale
//    assets/rigs/<kind>.json             proportions for a puppet kind
//    assets/animations/<id>.json         timing for an action (walk, run, hop)
//
//  Characters are matched by name (and aliases) first. A design saved for one piece is scoped to
//  that piece by a `piece` tag, so two unrelated stories never share a rabbit by accident; a design
//  without a `piece` tag is deliberately shared and is reused by every story that names it.
//  Everything is plain JSON: an agent can read, search, hand-edit and commit it.
// =====================================================================
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './compose.mjs';

export const ASSETS = path.join(ROOT, 'assets');
const KINDS = ['characters', 'environments', 'props', 'rigs', 'animations'];
const today = new Date().toISOString().slice(0, 10);

const hash = (s) => { let h = 2166136261 >>> 0; for (let i = 0; i < String(s).length; i++) { h ^= String(s).charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
export const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'x';
const readJSON = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
// --check and --plan report what a render would create; they must not write to the library
let DRY = false;
export function setDry(v) { DRY = !!v; }
const writeJSON = (f, o) => { if (DRY) return; fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(o, null, 2) + '\n'); };

// ---- palettes: the same colours the scene runtime falls back to, so an asset is a real record
export const PALETTES = {
  rabbit: [
    { fur: '#f7efe0', furDark: '#e8dcc9', ear: '#f4b6ae', nose: '#e58f8a' },
    { fur: '#efe6d3', furDark: '#ddcfb6', ear: '#eaa79f', nose: '#d97f78' },
    { fur: '#c99a72', furDark: '#b3855e', ear: '#f0b6a8', nose: '#7a4a3a' },
  ],
  bird: [
    { plume: '#6f8fd0', under: '#f6e7c8', beak: '#f0a24a', crest: '#ec7a4f' },
    { plume: '#3f9f9a', under: '#fff0d2', beak: '#e0983e', crest: '#f6cf55' },
    { plume: '#c98a4a', under: '#f8e9cf', beak: '#d98635', crest: '#8c7ad8' },
  ],
  fox: [
    { fur: '#e0864a', furDark: '#c26b36', cream: '#fff1dc', ear: '#3a2a24' },
    { fur: '#cf7440', furDark: '#ad5a2e', cream: '#fbe8d0', ear: '#2f2320' },
  ],
  mouse: [
    { fur: '#c3bdb6', furDark: '#ada69e', ear: '#f2b8b0', nose: '#e08a84' },
    { fur: '#b3aa9e', furDark: '#9c9285', ear: '#eeb0a8', nose: '#d47f78' },
    { fur: '#e6ded2', furDark: '#d2c7b8', ear: '#f4bdb5', nose: '#e08a84' },
  ],
  turtle: [
    { skin: '#c9b48a', skinDark: '#b09a70', shell: '#7d8a52', shellDark: '#5f6b3c', rim: '#a8a06a' },
    { skin: '#b9a67f', skinDark: '#a08d66', shell: '#8a6b45', shellDark: '#6b4f2e', rim: '#b48f63' },
  ],
  gecko: [
    { body: '#e8793f', bodyDark: '#c65e2f', belly: '#ffe8c2', spot: '#8c4a2a' },
    { body: '#d9a13a', bodyDark: '#b7802a', belly: '#fff3d0', spot: '#7a5420' },
  ],
  star: [
    { gold: '#ffd15e', goldDark: '#e8a83c' },
    { gold: '#ffe08a', goldDark: '#e9b74a' },
  ],
  human: [{ skin: '#f3d3b6', hair: '#3a2a24', top: '#3f9f9a', bottom: '#2f6f6b', accent: '#f6cf55' }],
};

const VOICE = {
  rabbit: { name: 'en-US-AnaNeural', rate: '+2%', pitch: '+22Hz' },
  bird: { name: 'en-US-AriaNeural', rate: '+6%', pitch: '+34Hz' },
  star: { name: 'en-US-AndrewNeural', rate: '-2%', pitch: '+4Hz' },
  fox: { name: 'en-GB-RyanNeural', rate: '+3%', pitch: '+10Hz' },
  mouse: { name: 'en-US-AvaNeural', rate: '+5%', pitch: '+30Hz' },
  turtle: { name: 'en-US-AnaNeural', rate: '-8%', pitch: '-4Hz' },
  gecko: { name: 'en-US-AriaNeural', rate: '+9%', pitch: '+22Hz' },
  human: { name: 'en-US-JennyNeural', rate: '0%', pitch: '-2Hz' },
};
const HUMAN_LOOKS = [
  { skin: '#efc19e', hair: '#3a2a24', top: '#4c6fb5', bottom: '#3b4d7a', accent: '#f6cf55' },
  { skin: '#c68a62', hair: '#211a18', top: '#ec7a4f', bottom: '#8a4a3a', accent: '#3f9f9a' },
  { skin: '#f3d3b6', hair: '#8a5a34', top: '#3f9f9a', bottom: '#2f6f6b', accent: '#f3a3bf' },
  { skin: '#8a5638', hair: '#191312', top: '#8c7ad8', bottom: '#5b4f96', accent: '#f6cf55' },
];

// ---- environment palettes (mirrored by lib/scene/sets.js as the fallback)
export const ENV_PALETTES = {
  meadow: { skyTop: '#4e7ea8', skyMid: '#9cc2d2', skyLow: '#ffbe80', sun: '#ffe9a8', hill1: '#75965f', hill2: '#5c8350', hill3: '#436b3f', ground: '#33552f', near: '#2c4a2c' },
  night: { skyTop: '#060a1c', skyMid: '#1a2550', skyLow: '#d08a5e', moon: '#f8ecc9', hill1: '#141a3a', hill2: '#0b1029', ground: '#050810', near: '#080c1e' },
  forest: { skyTop: '#7fa39b', skyMid: '#f2cf9a', tree1: '#3f6a54', tree2: '#22413a', ground: '#16281f', near: '#16281f' },
  sky: { skyTop: '#6f9cc0', skyMid: '#c2dde7', skyLow: '#ffc482', sun: '#fff0bd', hill: '#8fa98b', ground: '#7d9678', near: '#faf4e6' },
  paper: { bg: '#fbf6ea', bgMid: '#f4ecd9', ground: '#eadfc8', near: '#e3d6bd', accent: '#ffe1a8' },
  snow: { skyTop: '#7f94b8', skyMid: '#c7d5e6', skyLow: '#f1e7d9', sun: '#fff1d2', hill1: '#dbe5f0', hill2: '#c6d4e5', hill3: '#b4c6db', ground: '#f3f7fc', near: '#f9fcff', tree: '#5c6472' },
  desert: { skyTop: '#8fb0c8', skyMid: '#f2c48e', skyLow: '#ffe0b0', sun: '#fff6d6', dune1: '#e7c08a', dune2: '#d9a86f', dune3: '#c98f57', ground: '#b97d47', near: '#a96f3f', rock: '#9c6a4a' },
  coast: { skyTop: '#050a17', skyMid: '#12234a', skyLow: '#2e3a63', moon: '#f6e8bf', sea1: '#0d1d3a', sea2: '#142a4d', sea3: '#1d3a60', cliff: '#0b1220', ground: '#0e1626', near: '#070c17', rock: '#070b14', path: '#2b3245' },
};
const ENV_PROPS = {
  meadow: ['flower'],
  night: [],
  forest: ['grass'],
  sky: ['cloud'],
  paper: [],
  snow: ['tree'],
  desert: ['cactus'],
  coast: ['lighthouse', 'grass', 'rock'],
};
// six parallax layers per set; an environment file may override any depth with `parallax`
export const ENV_PARALLAX = {
  paper: { sky: 0.12, far: 0.25, distant: 0.40, mid: 0.62, ground: 0.90, near: 1.50 },
  night: { sky: 0.16, far: 0.32, distant: 0.50, mid: 0.72, ground: 0.92, near: 1.55 },
  meadow: { sky: 0.16, far: 0.34, distant: 0.52, mid: 0.74, ground: 0.94, near: 1.55 },
  forest: { sky: 0.14, far: 0.30, distant: 0.48, mid: 0.68, ground: 0.90, near: 1.60 },
  sky: { sky: 0.12, far: 0.28, distant: 0.44, mid: 0.64, ground: 0.86, near: 1.40 },
  snow: { sky: 0.16, far: 0.34, distant: 0.54, mid: 0.74, ground: 0.93, near: 1.55 },
  desert: { sky: 0.16, far: 0.34, distant: 0.52, mid: 0.74, ground: 0.93, near: 1.60 },
  coast: { sky: 0.16, far: 0.32, distant: 0.48, mid: 0.70, ground: 0.92, near: 1.55 },
};

const CHARACTER_KINDS = new Set(['rabbit', 'bird', 'fox', 'mouse', 'star', 'human', 'turtle', 'gecko']);

function characterFile(entry) {
  return path.join(ASSETS, 'characters', entry.kind, `${slug(entry.id)}.json`);
}

export function listAssets(kind = null) {
  const out = [];
  for (const k of KINDS) {
    if (kind && k !== kind) continue;
    const base = path.join(ASSETS, k);
    if (!fs.existsSync(base)) continue;
    const walk = (d) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const f = path.join(d, e.name);
        if (e.isDirectory()) walk(f);
        else if (e.name.endsWith('.json')) {
          const o = readJSON(f);
          if (o) out.push({ kind: k, id: o.id || path.basename(f, '.json'), name: o.name || o.id || path.basename(f, '.json'), path: path.relative(ROOT, f).replace(/\\/g, '/'), tags: o.tags || [], entry: o });
        }
      }
    };
    walk(base);
  }
  return out.sort((a, b) => a.kind.localeCompare(b.kind) || a.id.localeCompare(b.id));
}

export function searchAssets(q, kind = null) {
  const needle = String(q || '').toLowerCase().trim();
  const all = listAssets(kind);
  if (!needle) return all;
  const score = (a) => {
    if (String(a.id).toLowerCase().includes(needle) || String(a.name).toLowerCase().includes(needle)) return 0;
    if ((a.tags || []).some((t) => String(t).toLowerCase() === needle)) return 1;
    return 2;
  };
  return all
    .filter((a) => [a.id, a.name, a.kind, ...(a.tags || []), a.entry.set, a.entry.voice?.name, a.entry.notes].filter(Boolean).join(' ').toLowerCase().includes(needle))
    .sort((a, b) => score(a) - score(b) || a.kind.localeCompare(b.kind) || a.id.localeCompare(b.id));
}

export function getAsset(kind, id) {
  return listAssets(kind).find((a) => a.id === id || a.name.toLowerCase() === String(id).toLowerCase()) || null;
}

// ---- characters -----------------------------------------------------
// the id never carries the piece: a name means one design, in every story. A generic description
// ("the rabbit") is the stock design of its kind, so two stories share the puppet, not a character.
export function characterId(name, kind = 'human') {
  const k = CHARACTER_KINDS.has(kind) ? kind : 'human';
  const generic = new RegExp(`^the\\s+${k}$|^${k}$`, 'i').test(String(name).trim());
  return k === 'human' ? slug(name.replace(/^the\s+/i, '')) : generic ? k : slug(`${k}-${name.replace(/^the\s+/i, '')}`);
}

export function designCharacter({ name, kind = 'human', piece = null }) {
  const k = CHARACTER_KINDS.has(kind) ? kind : 'human';
  const h = hash(`${k}:${name}`);
  const id = characterId(name, k);
  const look = k === 'human' ? HUMAN_LOOKS[h % HUMAN_LOOKS.length] : null;
  const palette = k === 'human' ? null : PALETTES[k][h % PALETTES[k].length];
  const voice = { ...VOICE[k] };
  if (k === 'human') {
    voice.name = ['en-US-JennyNeural', 'en-US-AvaNeural', 'en-GB-SoniaNeural', 'en-US-GuyNeural'][h % 4];
    voice.pitch = /girl|woman|mother|grandma|she|her/i.test(name) ? '+10Hz' : '-2Hz';
  }
  return {
    id: id.length > 40 ? `${k}-${h % 9973}` : id,
    name: name.replace(/^the\s+/i, '').replace(/\b\w/g, (c) => c.toUpperCase()),
    aliases: [...new Set([name.toLowerCase(), k, `the ${k}`, name.replace(/^the\s+/i, '').toLowerCase()])],
    kind: k,
    ...(piece ? { piece } : {}),
    palette, look, voice,
    scale: k === 'rabbit' ? 0.82 : k === 'mouse' ? 0.64 : k === 'bird' ? 0.72 : k === 'star' ? 0.9 : k === 'turtle' ? 1.05 : k === 'gecko' ? 0.66 : 1,
    hat: k === 'human' ? (h % 3 === 0 ? 'scarf' : h % 3 === 1 ? 'hat' : 'none') : 'none',
    tags: [k, ...(piece ? [piece] : ['shared'])],
    created: today,
    notes: `${k} puppet; ${voice.name.replace(/^en-[A-Z]{2}-/, '')} voice`,
  };
}

export function saveCharacter(entry) {
  writeJSON(characterFile(entry), entry);
  return entry;
}

// One named character has one design, in every story. The match is by name (then aliases) inside its
// kind, and the piece that first created it never blocks reuse: that is the whole point of a library.
// `piece` on an entry is provenance only.
export function findCharacter(name, kind) {
  const want = String(name).toLowerCase().trim();
  return listAssets('characters').map((a) => a.entry).filter((c) => c.kind === kind)
    .find((c) => c.name.toLowerCase() === want || (c.aliases || []).includes(want)) || null;
}

export function ensureCharacter({ name, kind, piece }) {
  const found = findCharacter(name, kind);
  if (found) return { entry: found, created: false };
  const entry = designCharacter({ name, kind, piece });
  saveCharacter(entry);
  return { entry, created: true };
}

// Housekeeping for a library that grew duplicates under the old rule: one entry per kind + name.
// The newest design wins (it is the one the current code and recent films use), it is written under
// its piece-free id, and the other files are removed. Returns the ids merged and removed.
export function mergeCharacters() {
  const groups = new Map();
  for (const a of listAssets('characters')) {
    const key = `${a.entry.kind}:${a.name.toLowerCase()}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(a);
  }
  const merged = [], removed = [];
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const canonical = [...list].sort((x, y) =>
      String(y.entry.created || '').localeCompare(String(x.entry.created || '')) || String(x.entry.id).localeCompare(String(y.entry.id)))[0];
    const id = characterId(canonical.entry.name, canonical.entry.kind);
    const entry = {
      ...canonical.entry, id,
      aliases: [...new Set(list.flatMap((a) => a.entry.aliases || []))],
      piece: 'shared',
      tags: [canonical.entry.kind, 'shared'],
    };
    const file = path.resolve(characterFile(entry));
    writeJSON(file, entry);
    for (const a of list) {
      const f = path.resolve(ROOT, a.path);
      if (f === file) continue;
      fs.rmSync(f, { force: true });
      removed.push(a.id);
    }
    merged.push(`${id} (${list.length} files)`);
  }
  return { merged, removed };
}

// ---- environments, props, rigs, animations --------------------------
export function ensureEnvironment(set, piece) {
  const id = `${set}-${slug(piece || 'shared')}`;
  const existing = getAsset('environments', id) || listAssets('environments').find((a) => a.entry.set === set && (!a.entry.piece || a.entry.piece === piece || a.entry.piece === 'shared'));
  if (existing) return { entry: existing.entry, created: false };
  // an environment that still carries the set's default palette and props is the set itself, not a
  // custom look: a later project reuses that record instead of writing a duplicate. A piece that
  // edits its palette keeps its own file, so two stories can still light one place differently.
  const def = ENV_PALETTES[set] || ENV_PALETTES.paper;
  const defProps = ENV_PROPS[set] || [];
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const plain = listAssets('environments').find((a) => a.entry.set === set
    && same(a.entry.palette || {}, def) && same(a.entry.props || [], defProps));
  if (plain) return { entry: plain.entry, created: false };
  const entry = {
    id,
    name: `${set[0].toUpperCase()}${set.slice(1)} ${piece ? `(${piece})` : ''}`.trim(),
    set,
    piece: piece || 'shared',
    palette: { ...(ENV_PALETTES[set] || ENV_PALETTES.paper) },
    props: [...(ENV_PROPS[set] || [])],
    layers: ['sky', 'far', 'distant', 'mid', 'ground', 'near'],
    parallax: { ...(ENV_PARALLAX[set] || ENV_PARALLAX.paper) },
    tags: [set, 'environment', piece || 'shared'],
    created: today,
    notes: `paper-cut ${set} parallax set; palette and parallax drive lib/scene/sets.js`,
  };
  writeJSON(path.join(ASSETS, 'environments', `${id}.json`), entry);
  return { entry, created: true };
}

export function ensureProp(name, piece) {
  const id = slug(name);
  const existing = getAsset('props', id) || listAssets('props').find((a) => a.entry.type === name);
  if (existing) return { entry: existing.entry, created: false };
  const entry = { id, name, type: name, piece: piece || 'shared', scale: 1, tags: [name, 'prop'], created: today, notes: `paper cutout: ${name}` };
  writeJSON(path.join(ASSETS, 'props', `${id}.json`), entry);
  return { entry, created: true };
}

const RIG_DEFAULTS = {
  human: { kind: 'human', head: 1, body: 1, legs: 1, arm: 1, neck: 1 },
  rabbit: { kind: 'rabbit', head: 1, body: 1, legs: 1, arm: 1, ear: 1 },
  bird: { kind: 'bird', head: 1, body: 1, legs: 1, wing: 1, beak: 1 },
  star: { kind: 'star', head: 1, body: 1, glow: 1 },
  fox: { kind: 'fox', head: 1, body: 1, legs: 1, tail: 1, ear: 1 },
  mouse: { kind: 'mouse', head: 1, body: 1, legs: 1, arm: 1, ear: 1, tail: 1 },
  turtle: { kind: 'turtle', head: 1, body: 1, legs: 1, shell: 1, neck: 1 },
  gecko: { kind: 'gecko', head: 1, body: 1, legs: 1, tail: 1 },
};
const ANIM_DEFAULTS = {
  idle: { id: 'idle', loop: true, speed: 1, amp: 1, notes: 'breath, weight shift, blinks, small gaze drift' },
  walk: { id: 'walk', loop: true, speed: 0.66, amp: 0.55, notes: 'step cycle, bob on the down beat, counter-swing arms' },
  run: { id: 'run', loop: true, speed: 0.36, amp: 0.9, notes: 'faster cycle, forward lean, bigger bob' },
  talk: { id: 'talk', loop: true, speed: 1, amp: 1, notes: 'gesture beats; mouth follows the voice word times' },
  reach: { id: 'reach', once: true, speed: 0.55, amp: 1, notes: 'ease out; hold at full reach' },
  wave: { id: 'wave', loop: true, speed: 7, amp: 0.3, notes: 'wrist swing' },
  point: { id: 'point', once: true, speed: 0.45, amp: 1, notes: 'arm out, gaze follows' },
  hop: { id: 'hop', loop: true, speed: 0.95, amp: 52, notes: 'crouch, up, land; squash at the bottom' },
  fall: { id: 'fall', once: true, speed: 1, amp: 90, notes: 'limbs lift, ears trail' },
  rise: { id: 'rise', once: true, speed: 1, amp: 44, notes: 'float up, arm opens' },
  hug: { id: 'hug', once: true, speed: 0.6, amp: 1, notes: 'both arms close' },
  look: { id: 'look', once: true, speed: 1.2, amp: 0.55, notes: 'head turns, eyes lead' },
};

export function ensureStudioDefaults() {
  let created = 0;
  for (const [kind, rig] of Object.entries(RIG_DEFAULTS)) {
    const f = path.join(ASSETS, 'rigs', `${kind}.json`);
    if (!fs.existsSync(f)) { writeJSON(f, { ...rig, created: today, tags: [kind, 'rig'] }); created++; }
  }
  for (const [id, anim] of Object.entries(ANIM_DEFAULTS)) {
    const f = path.join(ASSETS, 'animations', `${id}.json`);
    if (!fs.existsSync(f)) { writeJSON(f, { ...anim, created: today, tags: ['action', id] }); created++; }
  }
  return created;
}

/**
 * Resolve a whole story against the library: cast designs, one environment per set, prop entries.
 * Returns the bundle to inject into the scene (envs by set, props by name, rigs by kind, anims by id),
 * plus what was created on this run, so the CLI can say it honestly.
 */
export function bundle({ story, piece }) {
  const created = [];
  const oldIds = new Map(story.cast.map((c) => [c.id, c]));
  for (const c of story.cast) {
    const { entry, created: isNew } = ensureCharacter({ name: c.name, kind: c.kind, piece });
    Object.assign(c, {
      id: entry.id, name: entry.name, kind: entry.kind,
      look: entry.look || c.look, palette: entry.palette || c.palette,
      voice: entry.voice || c.voice, scale: entry.scale ?? c.scale, hat: entry.hat ?? c.hat,
      asset: path.relative(ROOT, characterFile(entry)).replace(/\\/g, '/'),
    });
    if (isNew) created.push(`character ${entry.id}`);
  }
  // the lines were built with the pre-library ids; point them at the resolved cast
  for (const L of story.lines) {
    if (L.speaker && oldIds.has(L.speaker)) L.speaker = oldIds.get(L.speaker).id;
    L.on = (L.on || []).map((id) => (oldIds.get(id) ? oldIds.get(id).id : id));
  }
  story.protagonist = story.cast[0]?.id || null;

  const envs = {};
  for (const s of story.scenes) {
    const { entry, created: isNew } = ensureEnvironment(s.set, piece);
    envs[s.set] = entry;
    if (isNew) created.push(`environment ${entry.id}`);
  }
  return { envs, created };
}

export function ensurePropNames(names, piece) {
  const out = {};
  const created = [];
  for (const name of names) {
    const { entry, created: isNew } = ensureProp(name, piece);
    out[name] = entry;
    if (isNew) created.push(`prop ${entry.id}`);
  }
  return { props: out, created };
}

export function studioBundle() {
  return {
    rigs: Object.fromEntries(listAssets('rigs').map((a) => [a.entry.kind || a.id, a.entry])),
    anims: Object.fromEntries(listAssets('animations').map((a) => [a.entry.id || a.id, a.entry])),
    props: Object.fromEntries(listAssets('props').map((a) => [a.entry.name || a.id, a.entry])),
  };
}
