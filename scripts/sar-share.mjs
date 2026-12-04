#!/usr/bin/env node
// Share renders without the hosted gallery: upload each share.mp4 to a public mirror
// and print a link that opens (and downloads) in a phone browser.
//   node scripts/sar-share.mjs                            every rendered piece
//   node scripts/sar-share.mjs pieces/paper-wide [...]    named pieces
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PIECES = path.join(ROOT, 'pieces');
const ENDPOINT = 'https://upload.gofile.io/uploadfile';

const named = process.argv.slice(2).filter((a) => !a.startsWith('-'));
const names = named.length
  ? named.map((a) => path.basename(a.replace(/\/+$/, '')))
  : fs.existsSync(PIECES) ? fs.readdirSync(PIECES) : [];

const share = async (name) => {
  const dir = path.join(PIECES, name);
  const video = path.join(dir, 'renders', 'share.mp4');
  if (!fs.existsSync(video)) return null;
  const meta = JSON.parse(fs.readFileSync(path.join(dir, 'piece.json'), 'utf8'));
  const body = new FormData();
  body.append('file', new Blob([fs.readFileSync(video)], { type: 'video/mp4' }), `${name}.mp4`);
  const res = await fetch(ENDPOINT, { method: 'POST', body });
  if (!res.ok) throw new Error(`${name}: upload failed, HTTP ${res.status}`);
  const { status, data } = await res.json();
  if (status !== 'ok' || !data?.downloadPage) throw new Error(`${name}: upload failed, ${status}`);
  return { name, title: meta.title || name, link: data.downloadPage, bytes: data.size };
};

const done = [];
for (const name of names) {
  const hit = await share(name);
  if (!hit) continue;
  done.push(hit);
  console.log(`${hit.title}  (${hit.name})\n  ${hit.link}\n  ${(hit.bytes / 1048576).toFixed(1)} MB`);
}

if (!done.length) {
  console.error('nothing to share: no pieces/<name>/renders/share.mp4 found');
  process.exit(1);
}
console.log('\nThe mirror deletes a file after 10 days with no download; every download resets that.');
