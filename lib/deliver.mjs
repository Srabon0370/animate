// Delivery: put a finished render somewhere a phone can download it, with nothing to sign in to.
// gofile takes an anonymous upload and hands back an unguessable download page (it keeps a file
// while it is being downloaded, and drops it after 10 quiet days, so it is a hand-off, not storage).
//
// A hosted gallery was tried first and removed: it needed a deploy, a token and a store for a job
// that is over as soon as the link is opened. This is the whole delivery layer now.
import fs from 'node:fs';
import path from 'node:path';

const ENDPOINT = 'https://upload.gofile.io/uploadfile';

export async function deliver({ video, title = 'video' }) {
  if (!fs.existsSync(video)) throw new Error(`no render at ${video}`);
  const name = `${String(title).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'video'}.mp4`;
  const fd = new FormData();
  fd.append('file', new Blob([fs.readFileSync(video)], { type: 'video/mp4' }), name);
  const res = await fetch(ENDPOINT, { method: 'POST', body: fd, signal: AbortSignal.timeout(120000) });
  const body = await res.text();
  if (!res.ok) throw new Error(`mirror upload failed (${res.status}): ${body.slice(0, 200)}`);
  let json;
  try { json = JSON.parse(body); } catch { throw new Error(`mirror returned no JSON: ${body.slice(0, 160)}`); }
  if (json.status !== 'ok' || !json.data?.downloadPage) throw new Error(`mirror refused the file: ${json.status || 'unknown'}`);
  return { download: json.data.downloadPage, bytes: fs.statSync(video).size, file: path.basename(video) };
}
