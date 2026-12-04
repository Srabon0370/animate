// SAR gallery — token upload, unguessable download links, R2 video storage, D1 metadata.
// Routes:
//   POST /api/upload            (Authorization: Bearer <SAR_UPLOAD_TOKEN>)  multipart: video, poster?, title, format, duration, checks
//   GET  /api/videos?k=<key>    list (needs SAR_VIEW_KEY)
//   GET  /v/<id>                download the MP4 (Content-Disposition: attachment)
//   GET  /v/<id>?inline=1       play it in the browser
//   GET  /t/<id>.jpg            poster frame
//   *                           static gallery page
import { galleryList } from './shared/gallery.mjs';

const json = (body, status = 200, extra = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...extra } });

const id = () => [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, '0')).join('');
const same = (a, b) => typeof a === 'string' && typeof b === 'string' && a.length === b.length && a === b;
const slug = (s) => String(s || 'video').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'video';

let schema = null;
const ensureSchema = (env) => {
  if (!schema) schema = env.DB.prepare(`CREATE TABLE IF NOT EXISTS videos (
    id TEXT PRIMARY KEY, title TEXT, format TEXT, duration REAL, bytes INTEGER, checks TEXT, created_at TEXT
  )`).run().catch((e) => { schema = null; throw e; });
  return schema;
};

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const path = url.pathname;

    if (path === '/api/upload') {
      if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
      const auth = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
      if (!same(auth, env.SAR_UPLOAD_TOKEN)) return json({ error: 'unauthorized' }, 401);
      await ensureSchema(env);

      const form = await req.formData();
      const video = form.get('video');
      if (!(video instanceof File) || !video.size) return json({ error: 'no video file' }, 400);
      if (video.size > 200 * 1024 * 1024) return json({ error: 'video too large (200 MB cap)' }, 413);

      const vid = id();
      await env.FILES.put(`videos/${vid}.mp4`, await video.arrayBuffer(), { httpMetadata: { contentType: 'video/mp4' } });
      const poster = form.get('poster');
      if (poster instanceof File && poster.size) {
        await env.FILES.put(`thumbs/${vid}.jpg`, await poster.arrayBuffer(), { httpMetadata: { contentType: 'image/jpeg' } });
      }
      const title = String(form.get('title') || 'Untitled');
      const format = String(form.get('format') || '');
      const duration = Number(form.get('duration') || 0) || null;
      const checks = String(form.get('checks') || '');
      await env.DB.prepare('INSERT INTO videos (id, title, format, duration, bytes, checks, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .bind(vid, title, format, duration, video.size, checks, new Date().toISOString()).run();

      return json({
        id: vid,
        download: `/v/${vid}`,
        gallery: `/?k=${encodeURIComponent(env.SAR_VIEW_KEY || '')}`,
      });
    }

    if (path === '/api/videos') {
      const k = url.searchParams.get('k') || '';
      if (!same(k, env.SAR_VIEW_KEY)) return json({ error: 'unauthorized' }, 401);
      await ensureSchema(env);
      const { results } = await env.DB.prepare('SELECT id, title, format, duration, bytes, checks, created_at FROM videos ORDER BY created_at DESC LIMIT 200').all();
      return json({ videos: galleryList(results) });
    }

    if (path.startsWith('/v/')) {
      const vid = path.slice(3).replace(/\.mp4$/, '');
      if (!/^[0-9a-f]{24}$/.test(vid)) return new Response('not found', { status: 404 });
      const obj = await env.FILES.get(`videos/${vid}.mp4`);
      if (!obj) return new Response('not found', { status: 404 });
      const row = await env.DB.prepare('SELECT title FROM videos WHERE id = ?').bind(vid).first().catch(() => null);
      const disposition = url.searchParams.get('inline') ? 'inline' : 'attachment';
      return new Response(obj.body, {
        headers: {
          'content-type': 'video/mp4',
          'content-disposition': `${disposition}; filename="${slug(row && row.title)}.mp4"`,
          'content-length': String(obj.size),
          'cache-control': 'private, max-age=31536000',
          'accept-ranges': 'bytes',
        },
      });
    }

    if (path.startsWith('/t/')) {
      const vid = path.slice(3).replace(/\.jpg$/, '');
      if (!/^[0-9a-f]{24}$/.test(vid)) return new Response('not found', { status: 404 });
      const obj = await env.FILES.get(`thumbs/${vid}.jpg`);
      if (!obj) return new Response('not found', { status: 404 });
      return new Response(obj.body, { headers: { 'content-type': 'image/jpeg', 'cache-control': 'public, max-age=31536000' } });
    }

    return env.ASSETS.fetch(req);
  },
};
