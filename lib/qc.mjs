// =====================================================================
//  SAR quality control — measured, not assumed.
//
//  Node-side story checks (cast/scene/prop/caption/lip-sync continuity) plus real measurements of
//  the encoded file: dimensions, fps, duration, audio stream, black frames, frozen stretches,
//  silence and loudness. Every finding carries a status:
//    pass  the check ran and the film is fine
//    warn  something to look at, but the film still ships
//    fail  the film is defective; scene repair or a re-export is attempted before the run is called
//
//  Automatic repair is deliberately narrow: caption overflow is retried earlier (textcheck), a black
//  stretch is repaired by re-rendering only the scenes that cover it (lib/repair.mjs), a
//  missing/duplicated encode is re-exported, missing asset records are recreated by the library.
//  Anything that would need new art or a new performance is reported, never silently patched.
// =====================================================================
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ROOT, FORMATS } from './compose.mjs';
import { playbackFull } from './playback.mjs';

const sh = (cmd, args) => spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 1 << 26 });
const num = (s, re) => { const m = re.exec(s); return m ? Number(m[1]) : null; };

function probeAll(file) {
  const r = sh('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file]);
  if (r.status !== 0) return null;
  try { return JSON.parse(r.stdout); } catch { return null; }
}

function measure(file) {
  const p = probeAll(file);
  if (!p) return { error: 'ffprobe could not read the file' };
  const v = (p.streams || []).find((s) => s.codec_type === 'video');
  const a = (p.streams || []).find((s) => s.codec_type === 'audio');
  const [fn, fd] = String(v?.r_frame_rate || '0/1').split('/').map(Number);
  return {
    width: v?.width, height: v?.height, fps: fd ? fn / fd : null, frames: Number(v?.nb_frames || 0),
    duration: Number(p.format?.duration || 0), bytes: Number(p.format?.size || 0),
    videoCodec: v?.codec_name, pixFmt: v?.pix_fmt, hasAudio: Boolean(a), audioCodec: a?.codec_name,
    audioRate: Number(a?.sample_rate || 0), audioChannels: a?.channels,
  };
}

const ff = (file, vf, extra = []) => {
  const r = sh('ffmpeg', ['-hide_banner', '-nostats', '-i', file, ...extra, '-vf', vf, '-an', '-f', 'null', '-']);
  return `${r.stderr || ''}`;
};

// Phase 3 dialogue checks, exported so `SAR selftest` can prove both the good path and a broken
// voice/viseme fixture without rendering a film. `runQC` calls this same function on every film.
export function dialogueChecks({ lines, voiceDoc }) {
  const checks = [];
  const add = (id, status, detail) => checks.push({ id, area: 'audio', status, detail });
  if (voiceDoc?.lines?.length) {
    const talkLines = lines.filter((L) => L.dialogue);
    const bySpeaker = new Map();
    let missingVoice = 0;
    for (const L of talkLines) {
      const vl = voiceDoc.lines[L.i];
      const v = vl?.voice || null;
      const sp = L.speaker || `line-${L.i + 1}`;
      if (!v) missingVoice++;
      if (!bySpeaker.has(sp)) bySpeaker.set(sp, new Set());
      if (v) bySpeaker.get(sp).add(v);
    }
    const speakerVoices = [...bySpeaker.entries()].map(([sp, set]) => ({ sp, voices: [...set] }));
    const inconsistent = speakerVoices.filter((s) => s.voices.length > 1);
    const all = speakerVoices.map((s) => s.voices[0]).filter(Boolean);
    const dup = [...new Set(all.filter((v, i) => all.indexOf(v) !== i))];
    const narrator = voiceDoc.narrator || null;
    const sameAsNarrator = all.filter((v) => v === narrator);
    const detail = talkLines.length
      ? `${speakerVoices.length} speaker(s), ${new Set(all).size} distinct voice(s)${narrator ? `; narrator ${narrator}` : ''}${dup.length ? `; shared: ${dup.join(', ')}` : ''}${inconsistent.length ? `; changing: ${inconsistent.map((s) => s.sp).join(', ')}` : ''}${sameAsNarrator.length ? '; one speaker matches the narrator' : ''}`
      : 'no dialogue lines';
    // A missing, changing or shared voice is a real dialogue defect; a speaker equal to the narrator is a warning.
    const st = missingVoice || inconsistent.length || dup.length ? 'fail' : sameAsNarrator.length ? 'warn' : 'pass';
    add('dialogue-voices', st, detail);

    const totalWords = talkLines.reduce((n, L) => n + ((voiceDoc.lines[L.i]?.words || []).length), 0);
    const phLines = talkLines.filter((L) => {
      const words = voiceDoc.lines[L.i]?.words || [];
      return words.length && words.filter((w) => Array.isArray(w.ph) && w.ph.length).length >= Math.ceil(words.length * 0.9);
    }).length;
    const phWords = talkLines.reduce((n, L) => n + (voiceDoc.lines[L.i]?.words || []).filter((w) => Array.isArray(w.ph) && w.ph.length).length, 0);
    const src = voiceDoc.phonemes?.source || (phWords ? 'unknown' : 'none');
    add('phonemes', !talkLines.length ? 'pass' : phLines === talkLines.length ? 'pass' : phLines >= talkLines.length * 0.6 ? 'warn' : 'fail',
      talkLines.length ? `${phLines}/${talkLines.length} dialogue lines carry phoneme visemes (${phWords}/${totalWords} words, source ${src})` : 'no dialogue lines');
  } else {
    add('dialogue-voices', lines.some((L) => L.dialogue) ? 'warn' : 'pass', 'no voice.json (silent render)');
    add('phonemes', lines.some((L) => L.dialogue) ? 'warn' : 'pass', 'no voice.json (silent render)');
  }
  return checks;
}

export function runQC({ dir, format, video, duration, story, direction, assets, voice, review }) {
  const checks = [];
  const add = (id, area, status, detail) => checks.push({ id, area, status, detail });
  const [EW, EH] = FORMATS[format] || [0, 0];
  // times that a scene repair can act on (see lib/repair.mjs): a black stretch is a broken plate
  let blackSpans = [];
  // the browser's own account of the play: where it stopped is where the picture broke
  let played = null;

  // ---- the encoded file -------------------------------------------------
  const m = measure(video);
  if (m.error) {
    add('file', 'video', 'fail', m.error);
  } else {
    const okSize = m.width === EW && m.height === EH;
    add('resolution', 'video', okSize ? 'pass' : 'fail', `${m.width}x${m.height} (expected ${EW}x${EH})`);
    const fpsOk = m.fps && Math.abs(m.fps - 24) < 0.05;
    add('fps', 'video', fpsOk ? 'pass' : 'warn', `${m.fps ? m.fps.toFixed(3) : '?'} fps (24 expected)`);
    const drift = Math.abs((m.duration || 0) - duration);
    add('duration', 'video', drift <= 0.35 ? 'pass' : 'fail', `${m.duration.toFixed(2)}s encoded vs ${duration.toFixed(2)}s composed (drift ${drift.toFixed(2)}s)`);
    add('audio-stream', 'audio', m.hasAudio ? 'pass' : voice ? 'fail' : 'warn', m.hasAudio ? `${m.audioCodec} ${m.audioRate} Hz ${m.audioChannels} ch` : 'no audio stream');
    add('codec', 'video', /h264/.test(m.videoCodec || '') ? 'pass' : 'warn', `${m.videoCodec || '?'} ${m.pixFmt || ''}`);

    // real playback: the delivered file is played to `ended` in headless Chromium, muted, at the right
    // intrinsic size. ffprobe can read a container the browser rejects, and the first second of a film
    // can be fine while a decode break later in the film kills playback. Costs about the film's duration.
    const play = playbackFull(video, EW, EH, { duration, shotsDir: path.join(dir, 'renders', 'playback') });
    const pr = play.result;
    if (!pr) {
      add('playback', 'video', 'fail', play.detail);
    } else {
      const sizeOk = pr.videoWidth === EW && pr.videoHeight === EH;
      const reached = !pr.duration || pr.finalTime >= pr.duration - 0.25;
      const clean = pr.ended && !pr.mediaError && !pr.playError && pr.playResolved && sizeOk && pr.monotonic && reached;
      add('playback', 'video', !clean ? 'fail' : (pr.stalls ? 'warn' : 'pass'), `${play.detail} (${(play.ms / 1000).toFixed(1)}s)`);
      played = { ended: pr.ended, finalTime: pr.finalTime, duration: pr.duration, mediaError: pr.mediaError, stalls: pr.stalls };
    }

    // black stretches: a real black frame in a paper film means a broken plate or a gap
    const black = ff(video, 'blackdetect=d=0.3:pix_th=0.08');
    const blacks = [...black.matchAll(/black_start:([\d.]+)/g)].map((x) => Number(x[1]));
    blackSpans = blacks;
    add('black-frames', 'video', blacks.length ? 'fail' : 'pass', blacks.length ? `black from ${blacks.slice(0, 3).map((t) => `${t.toFixed(2)}s`).join(', ')}` : 'no black stretch');

    // frozen stretches: the world always has ambience, so a long freeze is a dead shot
    const freeze = ff(video, 'freezedetect=n=-55dB:d=1.4');
    const freezes = [...freeze.matchAll(/freeze_start:\s*([\d.]+)/g)].map((x) => Number(x[1]));
    const allow = Math.max(1, Math.floor(duration / 10));
    add('frozen-frames', 'video', freezes.length <= allow ? 'pass' : 'warn', `${freezes.length} freeze(s) over 1.4s (allow ${allow})${freezes.length ? `: ${freezes.slice(0, 3).map((t) => `${t.toFixed(1)}s`).join(', ')}` : ''}`);

    // audio: a silent film, a clipped peak or an empty tail are all measurable
    if (m.hasAudio) {
      const vol = sh('ffmpeg', ['-hide_banner', '-nostats', '-i', video, '-af', 'volumedetect', '-vn', '-f', 'null', '-']).stderr || '';
      const mean = num(vol, /mean_volume:\s*(-?[\d.]+) dB/), max = num(vol, /max_volume:\s*(-?[\d.]+) dB/);
      add('loudness', 'audio', mean != null && mean > -34 && mean < -9 ? 'pass' : 'warn', `mean ${mean ?? '?'} dB, peak ${max ?? '?'} dB`);
      add('clipping', 'audio', max != null && max <= -0.2 ? 'pass' : 'warn', `peak ${max ?? '?'} dB (wanted <= -0.2)`);
      const sil = sh('ffmpeg', ['-hide_banner', '-nostats', '-i', video, '-af', 'silencedetect=n=-45dB:d=2', '-vn', '-f', 'null', '-']).stderr || '';
      const silences = [...sil.matchAll(/silence_duration:\s*([\d.]+)/g)].map((x) => Number(x[1]));
      const silent = silences.reduce((a, b) => a + b, 0);
      add('silence', 'audio', silent < duration * 0.45 ? 'pass' : 'warn', `${silent.toFixed(1)}s of silence in ${duration.toFixed(1)}s${silences.length ? ` (longest ${Math.max(...silences).toFixed(1)}s)` : ''}`);
    }
  }

  // ---- the story on screen ---------------------------------------------
  const castIds = new Set((story.cast || []).map((c) => c.id));
  const lines = story.lines || [];
  const streams = direction || [];
  const captions = lines.filter((L) => String(L.text || '').trim().length > 0);
  add('captions', 'story', captions.length === lines.length ? 'pass' : 'fail', `${captions.length}/${lines.length} lines have a caption`);
  const badSpeakers = lines.filter((L) => L.dialogue && (!L.speaker || !castIds.has(L.speaker)));
  add('speakers', 'story', badSpeakers.length ? 'fail' : 'pass', badSpeakers.length ? `${badSpeakers.length} line(s) speak as an unknown character` : 'every speaker is in the cast');

  const noOne = lines.filter((L) => !(L.on || []).length);
  add('cast-continuity', 'story', noOne.length <= 1 ? 'pass' : 'warn', `${lines.length - noOne.length}/${lines.length} lines have someone on screen`);
  const unknownOn = lines.flatMap((L) => (L.on || []).filter((id) => !castIds.has(id)));
  add('cast-ids', 'story', unknownOn.length ? 'fail' : 'pass', unknownOn.length ? `unknown on-screen ids: ${[...new Set(unknownOn)].join(', ')}` : 'all on-screen ids resolve');

  const kinds = [...new Set((story.cast || []).map((c) => c.id))];
  add('cast-size', 'story', kinds.length <= 4 ? 'pass' : 'warn', `${kinds.length} character(s)`);

  const shots = streams.map((d) => d.shot);
  const variety = new Set(shots).size;
  add('shot-variety', 'story', shots.length < 5 || variety >= 3 ? 'pass' : 'warn', `${variety} shot type(s) across ${shots.length} lines`);
  let run = 1, worst = 1;
  for (let i = 1; i < shots.length; i++) { run = shots[i] === shots[i - 1] ? run + 1 : 1; worst = Math.max(worst, run); }
  add('shot-rhythm', 'story', worst <= 3 ? 'pass' : 'warn', `longest run of one shot: ${worst}`);

  const scenes = story.scenes || [];
  const badScenes = scenes.filter((s) => !['paper', 'night', 'meadow', 'forest', 'sky', 'snow', 'desert', 'coast'].includes(s.set));
  add('scenes', 'story', badScenes.length ? 'fail' : 'pass', `${scenes.length} scene(s)${badScenes.length ? `, unknown set: ${badScenes.map((s) => s.set).join(', ')}` : ''}`);
  const envMissing = [...new Set(scenes.map((s) => s.set))].filter((s) => !assets?.envs?.[s]);
  add('environments', 'story', envMissing.length ? 'fail' : 'pass', envMissing.length ? `no environment asset for ${envMissing.join(', ')}` : `environment for every set (${[...new Set(scenes.map((s) => s.set))].join(', ')})`);

  const propNames = [...new Set(streams.flatMap((d) => d.props || []))];
  const unknownProps = propNames.filter((p) => !assets?.props?.[p]);
  add('props', 'story', unknownProps.length ? 'warn' : 'pass', unknownProps.length ? `unregistered props: ${unknownProps.join(', ')}` : `${propNames.length} prop type(s) resolved`);

  const missingFiles = [];
  for (const c of story.cast || []) if (!c.asset || !fs.existsSync(path.join(ROOT, c.asset))) missingFiles.push(c.name);
  for (const id of Object.keys(assets?.envs || {})) {
    const a = assets.envs[id];
    const p = path.join(ROOT, 'assets/environments', `${a.id}.json`);
    if (!fs.existsSync(p)) missingFiles.push(`environment ${a.id}`);
  }
  add('asset-files', 'assets', missingFiles.length ? 'fail' : 'pass', missingFiles.length ? `missing: ${missingFiles.join(', ')}` : 'every character and environment file exists');

  // lip sync: the voice's own word times must cover the talking lines
  let lip = null;
  let voiceDoc = null;
  let board = null;
  try { board = JSON.parse(fs.readFileSync(path.join(dir, 'storyboard.json'), 'utf8')); } catch { /* older piece */ }
  try {
    // makeVoice writes voice.json at the piece root; older pieces kept it under voice/
    const vf = [path.join(dir, 'voice.json'), path.join(dir, 'voice/voice.json')].find((f) => fs.existsSync(f));
    const v = JSON.parse(fs.readFileSync(vf, 'utf8'));
    voiceDoc = v;
    const talk = lines.filter((L) => L.dialogue);
    const covered = talk.filter((L) => {
      const vl = (v.lines || [])[L.i];
      if (!vl) return false;
      const words = vl.words || [];
      if (!words.length) return false;
      const span = words[words.length - 1].t1 - words[0].t0;
      return span >= (vl.t1 - vl.t0) * 0.55 || span > 0.4;
    });
    lip = talk.length ? covered.length / talk.length : 1;
    add('lip-sync', 'audio', lip >= 0.9 ? 'pass' : lip >= 0.6 ? 'warn' : 'fail', talk.length ? `${covered.length}/${talk.length} dialogue lines carry word times` : 'no dialogue lines');
  } catch {
    add('lip-sync', 'audio', lines.some((L) => L.dialogue) ? 'warn' : 'pass', 'no voice.json (silent render)');
  }

  // dialogue QC: each speaking character keeps one voice, and no two speakers share a voice.
  // voice.json (written by tools/voice.mjs from voice/script.json) names the actual engine voice.
  for (const c of dialogueChecks({ lines, voiceDoc })) add(c.id, c.area, c.status, c.detail);

  // the cut and the voice must agree: each shot opens just before its line (the picture is ready
  // before the first word), and no spoken word runs past its own shot into the next picture.
  const shotsB = board?.shots || [];
  if (voiceDoc?.lines?.length && shotsB.length === lines.length && lines.length > 1) {
    let leadMin = Infinity, leadMax = -Infinity, overflow = 0, overAt = null;
    for (let i = 0; i < lines.length; i++) {
      const L = voiceDoc.lines[i], S = shotsB[i];
      if (!L || !S) continue;
      const lead = L.t0 - S.t0;
      if (i > 0) { leadMin = Math.min(leadMin, lead); leadMax = Math.max(leadMax, lead); }
      const words = L.words || [];
      if (words.length) {
        const first = words[0].t0, last = words[words.length - 1].t1;
        const out = Math.max(0, S.t0 - first, last - S.t1);
        if (out > overflow) { overflow = out; overAt = i + 1; }
      }
    }
    const leadOk = leadMin >= -0.02 && leadMax <= 0.9;
    add('cut-lead', 'audio', leadOk ? 'pass' : 'warn', `${leadMin === Infinity ? 'one line' : `${leadMin.toFixed(2)}–${leadMax.toFixed(2)}s`} between a cut and its line (wanted 0.05–0.80)`);
    add('audio-fit', 'audio', overflow <= 0.4 ? 'pass' : 'fail', overflow > 0.02 ? `a line runs ${overflow.toFixed(2)}s past its shot${overAt ? ` (line ${overAt})` : ''}` : 'every spoken word stays inside its shot');
  } else if (voiceDoc?.lines?.length) {
    add('audio-fit', 'audio', 'warn', 'storyboard times and voice lines could not be paired');
  }

  // the director may change a place with --plan-file; the picture must still agree with the line
  const moved = lines.filter((L, i) => streams[i] && streams[i].set !== L.set);
  add('set-agreement', 'story', moved.length ? 'warn' : 'pass', moved.length
    ? `${moved.length} line(s) name one place but are directed in another: ${moved.slice(0, 3).map((L) => `line ${L.i + 1} (${L.set} -> ${streams[L.i].set})`).join(', ')}`
    : 'every shot is in the place its line names');

  const arc = story.arc;
  if (arc) add('story-arc', 'story', arc.curve?.length === lines.length ? 'pass' : 'warn',
    `${arc.mood}${arc.low >= 0 ? ` (low at line ${arc.low + 1}${arc.turn >= 0 ? `, turn at line ${arc.turn + 1}` : ''})` : ''}; light ${Math.min(...arc.curve).toFixed(2)}–${Math.max(...arc.curve).toFixed(2)}`);

  if (review) add('review', 'story', review.ok ? 'pass' : 'fail', review.ok ? 'measured review PASS' : 'measured review FAIL');

  // ---- what an automatic fix can do ------------------------------------
  const fails = checks.filter((c) => c.status === 'fail');
  const encodeFails = fails.filter((c) => ['file', 'playback', 'resolution', 'duration', 'audio-stream', 'black-frames', 'asset-files'].includes(c.id));
  const ok = fails.length === 0;
  return {
    ok,
    checks,
    failures: fails.map((c) => `${c.id}: ${c.detail}`),
    warnings: checks.filter((c) => c.status === 'warn').map((c) => `${c.id}: ${c.detail}`),
    blackSpans,
    playback: played,
    fixable: encodeFails.length > 0,
    fixReason: encodeFails.length ? encodeFails.map((c) => c.id).join(', ') : null,
    measured: m,
  };
}

export function writeQC(dir, format, qc) {
  const [w, h] = FORMATS[format] || [0, 0];
  const file = path.join(dir, 'renders', `qc-${w}x${h}.json`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(qc, null, 2) + '\n');
  return file;
}
