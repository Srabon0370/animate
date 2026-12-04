#!/usr/bin/env node
// Local gallery for previewing/downloading renders when the hosted gallery is not reachable.
// Serves the same UI as site/public/index.html and the same JSON shape as the Worker's /api/videos.
//   node scripts/sar-preview-server.mjs [port]
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { galleryList } from '../site/shared/gallery.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PIECES = path.join(ROOT, 'pieces');
const PORT = Number(process.argv[2] || process.env.PORT || 3000);
const PAGE = path.join(ROOT, 'site', 'public', 'index.html');

const videos = () => {
  if (!fs.existsSync(PIECES)) return [];
  return fs.readdirSync(PIECES).flatMap((name) => {
    const dir = path.join(PIECES, name);
    const meta = path.join(dir, 'piece.json');
    const video = path.join(dir, 'renders', 'share.mp4');
    if (!fs.existsSync(meta) || !fs.existsSync(video)) return [];
    const pj = JSON.parse(fs.readFileSync(meta, 'utf8'));
    const poster = path.join(dir, 'renders', 'poster.jpg');
    const review = path.join(dir, 'renders', 'review.txt');
    const checks = fs.existsSync(review)
      ? (fs.readFileSync(review, 'utf8').match(/^(text|story arc|dead beats): .*$/gm) || []).join(' · ')
      : '';
    return [{
      id: name,
      title: pj.title || name,
      format: pj.formats?.[0] || `${pj.format.width}x${pj.format.height}`,
      duration: pj.format.duration,
      bytes: fs.statSync(video).size,
      checks,
      created_at: fs.statSync(video).mtime.toISOString(),
    }];
  });
};

// the same rows the Worker stores, rendered through the shared link shape
const list = () => galleryList(videos());

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const send = (status, type, body, extra = {}) => {
    res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store', ...extra });
    if (Buffer.isBuffer(body)) res.end(body); else res.end(String(body));
  };

  if (url.pathname === '/api/videos') return send(200, 'application/json; charset=utf-8', JSON.stringify({ videos: list() }));
  if (url.pathname === '/' || url.pathname === '/index.html') {
    return send(200, 'text/html; charset=utf-8', fs.readFileSync(PAGE));
  }
  const dl = /^\/v\/(.+?)(\.mp4)?$/.exec(url.pathname);
  if (dl) {
    const name = decodeURIComponent(dl[1]);
    const file = path.join(PIECES, name, 'renders', 'share.mp4');
    if (!file.startsWith(PIECES) || !fs.existsSync(file)) return send(404, 'text/plain', 'not found');
    const stat = fs.statSync(file);
    const title = JSON.parse(fs.readFileSync(path.join(PIECES, name, 'piece.json'), 'utf8')).title || name;
    const disposition = url.searchParams.get('inline') ? 'inline' : 'attachment';
    return send(200, 'video/mp4', fs.readFileSync(file), {
      'content-length': String(stat.size),
      'content-disposition': `${disposition}; filename="${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}.mp4"`,
    });
  }
  const th = /^\/t\/(.+)\.jpg$/.exec(url.pathname);
  if (th) {
    const file = path.join(PIECES, decodeURIComponent(th[1]), 'renders', 'poster.jpg');
    if (!file.startsWith(PIECES) || !fs.existsSync(file)) return send(404, 'text/plain', 'not found');
    return send(200, 'image/jpeg', fs.readFileSync(file));
  }
  return send(404, 'text/plain', 'not found');
}).listen(PORT, '0.0.0.0', () => console.log(`sar preview gallery on http://0.0.0.0:${PORT}`));
