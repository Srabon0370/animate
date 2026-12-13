#!/usr/bin/env node
// Play a rendered film in a real browser, or probe that it is playable at all.
//
//   node scripts/sar-playback.mjs --full <video...> [--expect WxH] [--shots DIR]
//   node scripts/sar-playback.mjs --probe <video> [--expect WxH]
//
// `--full` loads the MP4 in an HTML5 <video> inside headless Chromium, lets it play from the first
// frame to `ended`, samples currentTime, records MediaError / stalled / waiting events, captures a
// mid-film and an end-frame screenshot, and reports whether the film reached its own duration.
// `--probe` is the cheap version the QC stage runs: load, play a moment, check metadata, intrinsic
// size and that the clock actually advances. Exit 0 when every film passes, 1 otherwise.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';

const require = createRequire(import.meta.url);
const { chromium } = (() => {
  try { return require('playwright'); } catch { return require(path.join(execSync('npm root -g').toString().trim(), 'playwright')); }
})();

const args = process.argv.slice(2);
const has = (f) => args.includes(f);
const val = (f) => { const i = args.indexOf(f); return i >= 0 ? args[i + 1] : null; };
const probe = has('--probe');
const expect = (val('--expect') || '').match(/^(\d+)x(\d+)$/);
const shotsDir = val('--shots') || path.join(os.tmpdir(), 'sar-playback');
const files = args.filter((a, i) => !a.startsWith('--') && !['--expect', '--shots'].includes(args[i - 1]));
if (!files.length) { console.error('usage: sar-playback.mjs <--full|--probe> <video...> [--expect WxH] [--shots DIR]'); process.exit(2); }

const PAGE = (src) => `<!doctype html><meta charset="utf-8">
<style>html,body{margin:0;height:100%;background:#111;display:grid;place-items:center}
video{max-width:96vw;max-height:92vh;width:auto;height:auto;background:#000}</style>
<body><video id="v" muted playsinline preload="auto" src="${src}"></video>
<script>
window.__s = { events: [], times: [], playResolved: false, playError: null, mediaError: null };
const v = document.getElementById('v');
const push = (n) => { window.__s.events.push([n, +v.currentTime.toFixed(3)]);
  if (n === 'error') window.__s.mediaError = v.error ? { code: v.error.code, message: v.error.message } : { code: 0, message: 'error event' }; };
['loadedmetadata', 'canplay', 'playing', 'waiting', 'stalled', 'error', 'ended', 'abort', 'suspend'].forEach((n) => v.addEventListener(n, () => push(n)));
v.play().then(() => { window.__s.playResolved = true; }).catch((e) => { window.__s.playError = e.name + ': ' + e.message; });
setInterval(() => { window.__s.times.push(+v.currentTime.toFixed(3)); if (v.error) window.__s.mediaError = { code: v.error.code, message: v.error.message }; }, 100);
</script></body>`;

const browser = await chromium.launch({
  args: ['--autoplay-policy=no-user-gesture-required', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'],
});
const out = [];
let failed = 0;

for (const file of files) {
  const abs = path.resolve(file);
  const label = path.basename(path.dirname(path.dirname(abs))) + '-' + path.basename(abs).replace(/^share-|\.mp4$/g, '');
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const htmlFile = path.join(os.tmpdir(), `sar-play-${process.pid}-${out.length}.html`);
  fs.writeFileSync(htmlFile, PAGE(pathToFileURL(abs).href));
  await page.goto(pathToFileURL(htmlFile).href);
  const el = await page.$('#v');
  const meta = await page.waitForFunction(() => {
    const v = document.getElementById('v');
    return v.readyState >= 1 || v.error ? { duration: v.duration, w: v.videoWidth, h: v.videoHeight, err: v.error ? v.error.code : null } : false;
  }, null, { timeout: 20000 }).then((h) => h.jsonValue()).catch(() => null);

  const result = { file: abs, label, ok: false, duration: meta?.duration ?? null, videoWidth: meta?.w ?? null, videoHeight: meta?.h ?? null, playResolved: false, playError: null, mediaError: null, ended: false, finalTime: 0, monotonic: true, stalls: 0, waits: 0, shots: [], pageErrors: errors };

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
    while (Date.now() < deadline) {
      const s = await page.evaluate(() => ({
        t: v.currentTime, ended: v.ended, rs: v.readyState,
        playResolved: window.__s.playResolved, playError: window.__s.playError, mediaError: window.__s.mediaError,
        dur: v.duration, w: v.videoWidth, h: v.videoHeight, events: window.__s.events.slice(), times: window.__s.times.slice(),
      }));
      if (!mid && duration > 0 && s.t >= duration * 0.5) {
        mid = true;
        fs.mkdirSync(shotsDir, { recursive: true });
        const p = path.join(shotsDir, `${label}-mid.png`);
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
        break;
      }
      await page.waitForTimeout(150);
    }
    if (!result.ended) {
      const s = await page.evaluate(() => ({ t: v.currentTime, mediaError: window.__s.mediaError, playResolved: window.__s.playResolved, playError: window.__s.playError, dur: v.duration, w: v.videoWidth, h: v.videoHeight }));
      Object.assign(result, { finalTime: s.t, mediaError: s.mediaError, playResolved: s.playResolved, playError: s.playError, duration: s.dur, videoWidth: s.w, videoHeight: s.h });
    }
    fs.mkdirSync(shotsDir, { recursive: true });
    const endShot = path.join(shotsDir, `${label}-end.png`);
    await el.screenshot({ path: endShot }).catch(() => {});
    result.shots.push(endShot);
    const sizeOk = !expect || (result.videoWidth === Number(expect[1]) && result.videoHeight === Number(expect[2]));
    result.ok = Boolean(result.ended && !result.mediaError && !result.playError && result.playResolved && sizeOk && result.monotonic && result.stalls === 0 && (!result.duration || result.finalTime >= result.duration - 0.25));
    result.detail = `${result.ended ? 'played to ended' : `stopped at ${result.finalTime.toFixed(2)}s of ${(result.duration || 0).toFixed(2)}s`}, ` +
      `${result.videoWidth}x${result.videoHeight}${sizeOk ? '' : ` (expected ${expect?.[1]}x${expect?.[2]})`}, ` +
      `${result.playResolved ? 'play() resolved' : `play() ${result.playError || 'did not resolve'}`}, ` +
      `${result.mediaError ? `MediaError ${result.mediaError.code}: ${result.mediaError.message}` : 'no MediaError'}, ` +
      `${result.stalls} stall(s), ${result.waits} wait(s), clock ${result.monotonic ? 'monotonic' : 'went BACKWARDS'}, final ${result.finalTime.toFixed(2)}s`;
  }

  if (!result.ok) failed++;
  out.push(result);
  console.log(JSON.stringify(result));
  await page.close();
  fs.unlinkSync(htmlFile);
}

await browser.close();
if (probe) {
  // one line, machine readable, for the QC stage
  console.log(JSON.stringify({ ok: failed === 0, results: out }));
} else {
  console.log(`\n${failed === 0 ? 'ALL FILMS PLAYED TO COMPLETION' : failed + ' FILM(S) FAILED TO PLAY'}`);
}
process.exit(failed ? 1 : 0);
