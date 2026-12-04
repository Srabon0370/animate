// Upload a finished render to the SAR gallery Worker (token upload, unguessable download links).
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './compose.mjs';

export function loadEnv() {
  const file = path.join(ROOT, '.env');
  if (!fs.existsSync(file)) return {};
  const out = {};
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
  return out;
}

export async function publish({ video, poster, title, format, duration, checks }) {
  const env = loadEnv();
  const base = (env.SAR_SITE_URL || '').replace(/\/$/, '');
  const token = env.SAR_UPLOAD_TOKEN || '';
  if (!base || !token) throw new Error('SAR_SITE_URL / SAR_UPLOAD_TOKEN missing — see docs/SAR.md ("Delivery") to point SAR at your gallery');

  const fd = new FormData();
  fd.append('video', new Blob([fs.readFileSync(video)], { type: 'video/mp4' }), path.basename(video));
  if (poster && fs.existsSync(poster)) fd.append('poster', new Blob([fs.readFileSync(poster)], { type: 'image/jpeg' }), 'poster.jpg');
  fd.append('title', title);
  fd.append('format', format);
  fd.append('duration', String(duration || ''));
  fd.append('checks', checks || '');

  const res = await fetch(`${base}/api/upload`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: fd });
  const body = await res.text();
  if (!res.ok) throw new Error(`upload failed (${res.status}): ${body.slice(0, 300)}`);
  let json;
  try { json = JSON.parse(body); } catch { throw new Error(`upload returned no JSON: ${body.slice(0, 200)}`); }
  return { ...json, download: `${base}${json.download}`, gallery: `${base}${json.gallery}` };
}
