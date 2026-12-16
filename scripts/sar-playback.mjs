#!/usr/bin/env node
// Play a rendered film in a browser engine, or probe that it is playable at all.
//
//   node scripts/sar-playback.mjs --full <video...> [--expect WxH] [--shots DIR]
//   node scripts/sar-playback.mjs --probe <video> [--expect WxH]
//
// Options for compatibility tests:
//   --browser chromium|firefox|webkit   engine (default chromium, same as QC)
//   --device "Pixel 7"|"iPhone 13"|... Playwright device profile (viewport, DPR, touch, UA)
//   --mobile                            default phone profile for the chosen engine
//   --http                              serve the film from a local HTTP server with Range support
//   --throttle <kbps>                   Chromium only: throttle the network (e.g. 4000 = 4 Mbps)
//   --latency <ms>                      latency for --throttle (default 80)
//   --seek <seconds>                    after 0.8 s of playback, seek to this mid-film time and
//                                       continue to `ended`; checks landing and resumed playback
//
// `--full` loads the MP4 in an HTML5 <video> (muted, playsinline), lets it play from the first
// frame to `ended`, samples currentTime, records MediaError / stalled / waiting events, captures a
// mid-film and an end-frame screenshot, and reports whether the film reached its own duration.
// `--probe` is the cheap version the QC stage runs: load, play a moment, check metadata, intrinsic
// size and that the clock actually advances. Exit 0 when every film passes, 1 otherwise.
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';

const require = createRequire(import.meta.url);
const pw = (() => {
  try { return require('playwright'); } catch { return require(path.join(execSync('npm root -g').toString().trim(), 'playwright')); }
})();
const { chromium, firefox, webkit, devices } = pw;

const args = process.argv.slice(2);
const has = (f) => args.includes(f);
const val = (f) => { const i = args.indexOf(f); return i >= 0 ? args[i + 1] : null; };
const VALUE_FLAGS = ['--expect', '--shots', '--browser', '--device', '--throttle', '--latency', '--seek'];
const probe = has('--probe');
const expect = (val('--expect') || '').match(/^(\d+)x(\d+)$/);
const shotsDir = val('--shots') || path.join(os.tmpdir(), 'sar-playback');
const browserName = (val('--browser') || 'chromium').toLowerCase();
const browserType = { chromium, firefox, webkit }[browserName];
if (!browserType) { console.error('unknown --browser (use chromium, firefox or webkit)'); process.exit(2); }
const useHttp = has('--http') || Boolean(val('--throttle'));
const throttleKbps = Number(val('--throttle') || 0);
const latencyMs = Number(val('--latency') || 80);
const seekTarget = Number(val('--seek') || 0);
if (val('--seek') && (!Number.isFinite(seekTarget) || seekTarget <= 0)) { console.error('--seek needs a positive number of seconds'); process.exit(2); }
const requestedDevice = val('--device');
const files = args.filter((a, i) => !a.startsWith('--') && !VALUE_FLAGS.includes(args[i - 1]));
if (!files.length) { console.error('usage: sar-playback.mjs <--full|--probe> <video...> [--expect WxH] [--shots DIR] [--browser name] [--device name] [--mobile] [--http] [--throttle kbps] [--seek seconds]'); process.exit(2); }

// Context options for a desktop, a named Playwright device, or a phone-sized profile. Firefox does
// not accept isMobile; keep its phone profile to viewport + DPR + touch + mobile UA.
function contextOptions() {
  if (requestedDevice) {
    const d = devices[requestedDevice];
    if (!d) { console.error(`unknown --device "${requestedDevice}" (try Pixel 7, iPhone 13, Galaxy S9+)`); process.exit(2); }
    const { defaultBrowserType, ...rest } = d;
    if (browserName === 'firefox') delete rest.isMobile;
    return { opts: rest, label: requestedDevice };
  }
  if (has('--mobile')) {
    if (browserName === 'webkit') {
      const { defaultBrowserType, ...rest } = devices['iPhone 13'];
      return { opts: rest, label: 'iPhone 13' };
    }
    if (browserName === 'firefox') {
      return {
        opts: {
          viewport: { width: 412, height: 915 }, deviceScaleFactor: 2.625, hasTouch: true,
          userAgent: 'Mozilla/5.0 (Android 14; Mobile; rv:159.0) Gecko/159.0 Firefox/159.0',
        },
        label: 'mobile-412x915',
      };
    }
    const { defaultBrowserType, ...rest } = devices['Pixel 7'];
    return { opts: rest, label: 'Pixel 7' };
  }
  return { opts: { viewport: { width: 1280, height: 800 } }, label: 'desktop-1280x800' };
}

const PAGE = (src) => `<!doctype html><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<style>html,body{margin:0;height:100%;background:#111;display:grid;place-items:center}
video{max-width:96vw;max-height:92vh;width:auto;height:auto;background:#000}</style>
<body><video id="v" muted playsinline webkit-playsinline preload="auto" src="${src}"></video>
<script>
window.__s = { events: [], times: [], playResolved: false, playError: null, mediaError: null };
const v = document.getElementById('v');
const push = (n) => { window.__s.events.push([n, +v.currentTime.toFixed(3)]);
  if (n === 'error') window.__s.mediaError = v.error ? { code: v.error.code, message: v.error.message } : { code: 0, message: 'error event' }; };
['loadedmetadata', 'canplay', 'playing', 'seeking', 'seeked', 'waiting', 'stalled', 'error', 'ended', 'abort', 'suspend'].forEach((n) => v.addEventListener(n, () => push(n)));
v.play().then(() => { window.__s.playResolved = true; }).catch((e) => { window.__s.playError = e.name + ': ' + e.message; });
v.addEventListener('click', () => { window.__s.playError = null; v.play().then(() => { window.__s.playResolved = true; }).catch((e) => { window.__s.playError = e.name + ': ' + e.message; }); });
setInterval(() => { window.__s.times.push(+v.currentTime.toFixed(3)); if (v.error) window.__s.mediaError = { code: v.error.code, message: v.error.message }; }, 100);
</script></body>`;

// Local HTTP server with Range support: proves streaming start and seeking work like a phone
// downloading over the network instead of reading the file directly from disk.
let activeFile = null;
let activeStats = { requests: 0, ranges: 0, heads: 0 };
const server = useHttp ? http.createServer((req, res) => {
  activeStats.requests++;
  if (req.method === 'HEAD') activeStats.heads++;
  if (req.url === '/' || req.url.startsWith('/?')) {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(PAGE('/film.mp4'));
    return;
  }
  if (req.url.split('?')[0] !== '/film.mp4' || !activeFile) { res.writeHead(404); res.end(); return; }
  let stat;
  try { stat = fs.statSync(activeFile); } catch { res.writeHead(404); res.end(); return; }
  const total = stat.size;
  const base = { 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' };
  const range = req.headers.range;
  if (range) activeStats.ranges++;
  const m = range ? /^bytes=(\d*)-(\d*)$/.exec(range.trim()) : null;
  let start = 0, end = total - 1, status = 200;
  if (m) {
    start = m[1] === '' ? Math.max(0, total - Number(m[2])) : Number(m[1]);
    end = m[1] !== '' && m[2] !== '' ? Math.min(total - 1, Number(m[2])) : total - 1;
    if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= total) {
      res.writeHead(416, { ...base, 'Content-Range': `bytes */${total}` }); res.end(); return;
    }
    status = 206;
  }
  const headers = { ...base, 'Content-Length': end - start + 1 };
  if (status === 206) headers['Content-Range'] = `bytes ${start}-${end}/${total}`;
  res.writeHead(status, headers);
  if (req.method === 'HEAD') { res.end(); return; }
  fs.createReadStream(activeFile, { start, end }).pipe(res);
}) : null;
if (server) await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server?.address?.().port;

const browser = await browserType.launch(browserName === 'chromium' ? {
  args: ['--autoplay-policy=no-user-gesture-required', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'],
} : { headless: true });
const browserVersion = await browser.version();
const out = [];
let failed = 0;

for (const file of files) {
  const abs = path.resolve(file);
  const label = path.basename(path.dirname(path.dirname(abs))) + '-' + path.basename(abs).replace(/^share-|\.mp4$/g, '');
  const { opts: ctxOpts, label: deviceLabel } = contextOptions();
  const context = await browser.newContext(ctxOpts);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  let htmlFile = null;
  if (server) {
    activeFile = abs;
    activeStats = { requests: 0, ranges: 0, heads: 0 };
    await page.goto(`http://127.0.0.1:${port}/`);
  } else {
    htmlFile = path.join(os.tmpdir(), `sar-play-${process.pid}-${out.length}.html`);
    fs.writeFileSync(htmlFile, PAGE(pathToFileURL(abs).href));
    await page.goto(pathToFileURL(htmlFile).href);
  }
  if (throttleKbps && browserName === 'chromium') {
    const cdp = await context.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false, latency: latencyMs,
      downloadThroughput: Math.round(throttleKbps * 1000 / 8),
      uploadThroughput: Math.round(throttleKbps * 1000 / 32),
    });
  }
  const el = await page.$('#v');
  const meta = await page.waitForFunction(() => {
    const v = document.getElementById('v');
    return v.readyState >= 1 || v.error ? { duration: v.duration, w: v.videoWidth, h: v.videoHeight, err: v.error ? v.error.code : null } : false;
  }, null, { timeout: 20000 }).then((h) => h.jsonValue()).catch(() => null);

  const result = {
    file: abs, label, ok: false, browser: browserName, browserVersion, device: deviceLabel,
    http: Boolean(server), httpStats: null, throttleKbps: throttleKbps || null,
    duration: meta?.duration ?? null, videoWidth: meta?.w ?? null, videoHeight: meta?.h ?? null,
    playResolved: false, playError: null, mediaError: null, neededClick: false,
    ended: false, finalTime: 0, monotonic: true, stalls: 0, waits: 0, shots: [], pageErrors: errors,
    seek: seekTarget ? { requested: seekTarget, before: null, issuedAt: null, landedAt: null, resumedAt: null, done: false, seekingEvents: 0, seekedEvents: 0, waitingAfterSeek: null, stallsAfterSeek: null } : null,
    canPlay: await page.evaluate(() => {
      const v = document.createElement('video');
      return {
        mp4: v.canPlayType('video/mp4'),
        h264: v.canPlayType('video/mp4; codecs="avc1.640028"'),
        h264aac: v.canPlayType('video/mp4; codecs="avc1.640028, mp4a.40.2"'),
      };
    }).catch(() => null),
  };

  // Autoplay can be blocked on a real phone until the user taps. In that case tap the video once,
  // like a person would, then continue measuring playback.
  await page.waitForTimeout(350);
  const early = await page.evaluate(() => ({ playResolved: window.__s.playResolved, playError: window.__s.playError, mediaError: window.__s.mediaError }));
  if (early.playError && !early.mediaError) {
    result.neededClick = true;
    await page.click('#v', { timeout: 2000 }).catch(() => {});
    await page.evaluate(() => { const v = document.getElementById('v'); window.__s.playError = null; v.play().then(() => { window.__s.playResolved = true; }).catch((e) => { window.__s.playError = e.name + ': ' + e.message; }); }).catch(() => {});
    await page.waitForTimeout(300);
  }

  if (probe) {
    await page.waitForTimeout(1100);
    const s = await page.evaluate(() => ({
      t: v.currentTime, rs: v.readyState, ended: v.ended,
      playResolved: window.__s.playResolved, playError: window.__s.playError, mediaError: window.__s.mediaError,
      dur: v.duration, w: v.videoWidth, h: v.videoHeight,
    }));
    Object.assign(result, { playResolved: s.playResolved, playError: s.playError, mediaError: s.mediaError, ended: s.ended, finalTime: s.t, readyState: s.rs, duration: s.dur, videoWidth: s.w, videoHeight: s.h });
    const sizeOk = !expect || (s.w === Number(expect[1]) && s.h === Number(expect[2]));
    result.ok = Boolean(s.playResolved && !s.mediaError && sizeOk && s.rs >= 2 && s.t > 0.15);
    result.detail = `${s.playResolved ? 'play() resolved' : 'play() failed'}${s.mediaError ? `, MediaError ${s.mediaError.code} (${s.mediaError.message})` : ''}, ${s.w}x${s.h}${sizeOk ? '' : ` (expected ${expect[1]}x${expect[2]})`}, clock ${s.t.toFixed(2)}s after 1.1s, readyState ${s.rs}`;
  } else {
    const duration = Number(meta?.duration || 0);
    const deadline = Date.now() + (duration + 25) * 1000;
    let mid = false;
    let seekIssued = false, seekLanded = null, seekDone = false;
    while (Date.now() < deadline) {
      const s = await page.evaluate(() => ({
        t: v.currentTime, ended: v.ended, rs: v.readyState,
        playResolved: window.__s.playResolved, playError: window.__s.playError, mediaError: window.__s.mediaError,
        dur: v.duration, w: v.videoWidth, h: v.videoHeight, events: window.__s.events.slice(), times: window.__s.times.slice(),
      }));
      if (seekTarget && !seekIssued && !s.ended && !s.mediaError && s.t >= 0.8 && s.t < seekTarget - 1) {
        result.seek.before = +s.t.toFixed(3);
        result.seek.issuedAt = Date.now();
        // Seek like a viewer dragging the bar: pause, move the clock, then resume on `seeked`.
        await page.evaluate((target) => new Promise((resolve) => {
          const v = document.getElementById('v');
          let finished = false;
          const resume = () => {
            if (finished) return; finished = true;
            v.play().then(() => { window.__s.playResolved = true; }).catch((e) => { window.__s.playError = e.name + ': ' + e.message; });
            resolve();
          };
          v.addEventListener('seeked', resume, { once: true });
          v.pause();
          v.currentTime = target;
          setTimeout(resume, 3000);
        }), seekTarget);
        seekIssued = true;
        continue;
      }
      if (seekTarget && seekIssued && seekLanded === null && s.t >= seekTarget - 1.5) {
        seekLanded = s.t;
        result.seek.landedAt = +s.t.toFixed(3);
        result.seek.seekMs = Date.now() - result.seek.issuedAt;
      }
      if (seekTarget && seekLanded !== null && !seekDone && s.t >= seekLanded + 0.75) {
        seekDone = true;
        result.seek.resumedAt = +s.t.toFixed(3);
        result.seek.resumeMs = Date.now() - result.seek.issuedAt;
        result.seek.done = true;
      }
      if (!mid && duration > 0 && s.t >= duration * 0.5) {
        mid = true;
        fs.mkdirSync(shotsDir, { recursive: true });
        const p = path.join(shotsDir, `${label}-${browserName}-${deviceLabel.replace(/[^a-z0-9]+/gi, '-')}-mid.png`);
        await el.screenshot({ path: p });
        result.shots.push(p);
      }
      if (s.ended || s.mediaError) {
        const s2 = await page.evaluate(() => ({ t: v.currentTime, ended: v.ended, playResolved: window.__s.playResolved, playError: window.__s.playError, mediaError: window.__s.mediaError, dur: v.duration, w: v.videoWidth, h: v.videoHeight, events: window.__s.events.slice(), times: window.__s.times.slice() }));
        Object.assign(result, { playResolved: s2.playResolved, playError: s2.playError, mediaError: s2.mediaError, ended: s2.ended, finalTime: s2.t, duration: s2.dur, videoWidth: s2.w, videoHeight: s2.h });
        const ev = s2.events;
        result.stalls = ev.filter(([n]) => n === 'stalled').length;
        result.waits = ev.filter(([n], i) => n === 'waiting' && ev.slice(0, i).some(([m]) => m === 'playing')).length;
        let down = 0;
        for (let i = 1; i < s2.times.length; i++) if (s2.times[i] < s2.times[i - 1] - 0.05) down++;
        result.monotonic = down === 0;
        if (result.seek) {
          result.seek.seekingEvents = ev.filter(([n]) => n === 'seeking').length;
          result.seek.seekedEvents = ev.filter(([n]) => n === 'seeked').length;
          const si = ev.findIndex(([n]) => n === 'seeking');
          if (si >= 0) {
            result.seek.waitingAfterSeek = ev.slice(si).filter(([n]) => n === 'waiting').length;
            result.seek.stallsAfterSeek = ev.slice(si).filter(([n]) => n === 'stalled').length;
          }
        }
        break;
      }
      await page.waitForTimeout(150);
    }
    if (!result.ended) {
      const s = await page.evaluate(() => ({ t: v.currentTime, mediaError: window.__s.mediaError, playResolved: window.__s.playResolved, playError: window.__s.playError, dur: v.duration, w: v.videoWidth, h: v.videoHeight }));
      Object.assign(result, { finalTime: s.t, mediaError: s.mediaError, playResolved: s.playResolved, playError: s.playError, duration: s.dur, videoWidth: s.w, videoHeight: s.h });
    }
    fs.mkdirSync(shotsDir, { recursive: true });
    const endShot = path.join(shotsDir, `${label}-${browserName}-${deviceLabel.replace(/[^a-z0-9]+/gi, '-')}-end.png`);
    await el.screenshot({ path: endShot }).catch(() => {});
    result.shots.push(endShot);
    const sizeOk = !expect || (result.videoWidth === Number(expect[1]) && result.videoHeight === Number(expect[2]));
    const seekOk = !seekTarget || Boolean(result.seek && result.seek.done && result.seek.landedAt !== null && result.seek.resumedAt !== null && Math.abs(result.seek.landedAt - seekTarget) <= 2 && result.seek.resumedAt > result.seek.landedAt && result.seek.seekingEvents >= 1 && result.seek.seekedEvents >= 1);
    result.ok = Boolean(result.ended && !result.mediaError && !result.playError && result.playResolved && sizeOk && result.monotonic && result.stalls === 0 && result.waits === 0 && (!result.duration || result.finalTime >= result.duration - 0.25) && seekOk);
    result.detail = `${result.ended ? 'played to ended' : `stopped at ${result.finalTime.toFixed(2)}s of ${(result.duration || 0).toFixed(2)}s`}, ` +
      `${result.videoWidth}x${result.videoHeight}${sizeOk ? '' : ` (expected ${expect?.[1]}x${expect?.[2]})`}, ` +
      `${result.playResolved ? 'play() resolved' : `play() ${result.playError || 'did not resolve'}`}, ` +
      `${result.mediaError ? `MediaError ${result.mediaError.code}: ${result.mediaError.message}` : 'no MediaError'}, ` +
      `${result.stalls} stall(s), ${result.waits} wait(s), clock ${result.monotonic ? 'monotonic' : 'went BACKWARDS'}, final ${result.finalTime.toFixed(2)}s` +
      `${result.seek ? (seekOk ? `, seek ${seekTarget}s landed ${result.seek.landedAt?.toFixed(2)}s resumed ${result.seek.resumedAt?.toFixed(2)}s` : `, seek ${seekTarget}s FAILED`) : ''}` +
      `${result.neededClick ? ', needed one tap' : ''}`;
  }

  if (server) result.httpStats = { ...activeStats };
  if (!result.ok) failed++;
  out.push(result);
  console.log(JSON.stringify(result));
  await context.close();
  if (htmlFile) fs.unlinkSync(htmlFile);
}

await browser.close();
if (server) server.close();
if (probe) {
  // one line, machine readable, for the QC stage
  console.log(JSON.stringify({ ok: failed === 0, results: out }));
} else {
  console.log(`\n${failed === 0 ? 'ALL FILMS PLAYED TO COMPLETION' : failed + ' FILM(S) FAILED TO PLAY'}`);
}
process.exit(failed ? 1 : 0);
