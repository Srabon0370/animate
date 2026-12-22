# Working in this repository

This repo is the **animate** skill (a procedural canvas renderer and its style kit) plus **SAR**, the
script-to-film studio built on top of it. Read `docs/SAR.md` for the product and `docs/AGENT.md` for
the machine contract before changing anything.

## The one command that matters

```bash
node bin/sar.mjs doctor              # check Node, ffmpeg, Chromium, fonts, TTS, Piper, ASR, assets, disk
node bin/sar.mjs new my-story        # scaffold projects/my-story/story.txt and project.json
node bin/sar.mjs story.txt            # horizontal 16:9 (default), fresh automatic pipeline
node bin/sar.mjs -H story.txt         # horizontal 1920x1080
node bin/sar.mjs -V story.txt         # vertical 1080x1920
node bin/sar.mjs -H -V story.txt      # both, one narrator and one voice timeline
node bin/sar.mjs --check story.txt    # plan + warnings, no render
node bin/sar.mjs --stills 4,12 story.txt  # look check, no video
node bin/sar.mjs selftest             # every sample plans cleanly; realistic Phase 3 checks
node bin/sar.mjs --json -H -V story.txt   # compact machine-readable result on stdout
```

A run goes: analyze → resolve assets → direct → narrate → compose → build/text-check → render →
review → QC → repair/re-export if needed → deliver. The entry point is `bin/sar.mjs`; the pipeline lives in `lib/`.
Every render writes `pieces/<name>/renders/result.json` (compact) and `run.json` (full). `--json`
prints that compact result; `--json-full` prints the old full payload with plan, cast and timings.

## Layout

| path | what it is |
|---|---|
| `bin/sar.mjs` | CLI, cache, publish, both orientations |
| `lib/story.mjs` | cast, scenes, speaker, emotion, action analysis |
| `lib/direct.mjs` | deterministic shot/set/prop/light plan |
| `lib/assets.mjs` | the asset library: characters, environments, props, rigs, animations |
| `lib/narrate.mjs` | per-character Edge voices, emotion, take cache |
| `lib/compose.mjs` | writes a piece, the score, the storyboard, `piece.json` |
| `lib/scene/` | the scene runtime: `core` (light, plates, camera, captions), `sets`, `props`, `rig`, `shots` |
| `lib/qc.mjs` | measured quality control of the encoded file + story data |
| `lib/result.mjs` | compact JSON result shape written to `renders/result.json` |
| `lib/doctor.mjs` | real dependency checks with remediation for `SAR doctor` |
| `lib/playback.mjs` · `scripts/sar-playback.mjs` | real browser playback: the full play-to-`ended` check QC runs on every film, plus a 1.1 s probe; optional `--browser`, `--device`, `--mobile`, `--http` and `--throttle` for phone/network tests |
| `lib/render.mjs` | wrappers over the skill tools (build, textcheck, export, stills, review) |
| `lib/deliver.mjs` | gofile upload |
| `assets/` | the library (JSON), created and reused by runs |
| `plugins/animate/skills/animate/` | the style kit and the low-level tools SAR calls |

The scene runtime is written in readable parts and concatenated into the piece by
`lib/compose.mjs` — in the order `core.js`, `sets.js`, `props.js`, `rig.js`, `shots.js`. A piece's
`src/` and `index.html` are generated: never edit them by hand.

## Non-negotiables

- **One visual language**: 2D paper-cut. No second style, no 3D, no photographic plates.
- **Characters are rigs**: joints and poses evaluated per frame. Do not replace motion with sliding
  images or a static sprite.
- **Identity is data**: palettes, voices, proportions and animation timing belong in `assets/`, not
  hard-coded per story. A name must resolve to the same design on every run, in every piece.
- **The story is not rewritten.** Direction may choose shots, sets, props and light; it may not change
  what happens or what is said.
- **Free/local tools only.** No mandatory paid API. The narrator is Edge TTS; sound is synthesized.
- **Measure, do not assume.** Text is traced, the render is reviewed, the file is probed. Never report
  a check that did not run.
- **Reuse working code.** The skill's tools (`plugins/animate/skills/animate/tools/`) are the renderer,
  exporter and reviewer; SAR wraps them instead of forking them.

## Environment

On a machine without root:

```bash
npm ci
npx playwright install chromium
python3 scripts/sar-browser-deps.py     # no-root fonts, fontconfig, static ffmpeg, Chromium libs
python3 scripts/sar-piper.py            # local Piper voices + espeak phonemes (offline work)
node bin/sar.mjs doctor                # prove each dependency and show a fix for anything missing
```

`lib/render.mjs` points the toolchain at `~/.local/sar-bin` (static ffmpeg) and
`~/.local/sar-sysroot` (fonts, fontconfig, Chromium libs). Without `FONTCONFIG_FILE`, text measures
0 px and captions wrap wrongly. `SAR doctor` checks the real binaries, launches headless Chromium,
checks local Piper/espeak, optional faster-whisper, asset-library JSON and disk, and prints a fix
line for anything missing. In this VM, restore dependencies with `npm ci` and
`npx playwright install chromium` after a workspace reset.

## Verifying a change

There is no unit-test suite. Verify with the smallest thing that proves the behaviour:

1. `node bin/sar.mjs doctor` and `node bin/sar.mjs selftest` — every dependency, every sample
   script through analysis and direction in both orientations, plus real Piper/espeak/QC checks.
2. `node bin/sar.mjs --stills 4,12 samples/fox-and-star.txt` — composition, rig and captions in ~20 s.
3. A full render in one orientation, then read `renders/qc-*.json` and `renders/review-*.txt`.
4. For a change that touches both layouts, render `-H` and `-V` of the same short script.
5. `node scripts/sar-playback.mjs --full renders/share-*.mp4 --expect 1920x1080` — plays the file to
   `ended` in headless Chromium and writes mid/end screenshots. QC runs this same full form
   (`playback` check) on every render and on every repaired film.
6. To prove the recovery path, cut a delivered film short in place
   (`head -c $((size*60/100)) film > cut && cat cut > film`) and run `SAR -H -V --repair <script>
   --name <piece> --no-publish`. The log must show `QC FAIL — playback: stopped at …`, then
   `re-rendering and re-exporting this film only`, then `qc PASS … played to ended`; the other
   orientation must report `film passes, nothing re-rendered` and keep its hash.

Renders are CPU-bound and can outlive a shell timeout: run them detached with the log in a file,
poll the log, and kill only the PID you started. Never kill by pattern.

## Story and picture contract

- `lib/story.mjs` returns an `arc` (mood score per line, low point, turn, light curve). The director
  reads it; the light, mood and score follow it. Do not re-introduce a flat light ramp.
- Screen direction is cast order: the first character in the cast stands left for the whole film.
  `lib/scene/shots.js` blocking sorts by `SAR.cast`, so a speaker never changes side.
- QC checks `cut-lead`, `audio-fit`, `set-agreement` and `story-arc` on every film. A `--plan-file`
  that moves a shot to another place is a warning, not a silent pass.
- `renders/captions.srt` and `.vtt` are written from `voice.json`; the same times the film uses.

## Known limitations (state them rather than hiding them)

- Automatic repair covers caption overflow, scene repair for black stretches (only the scenes that
  cover the defect are re-rendered and spliced in, `lib/repair.mjs`; `--repair 1,3` does it on a cached
  film), one re-export for encode-level QC defects (including a file the browser will not play), and
  `--repair` alone, which re-checks a delivered film and re-renders only that film. A weak shot or
  performance is reported by QC/review, not re-authored.
- `--repair` draws the tail only: from the scene that covers the stop time to the end, spliced onto
  the head read from the delivered file (measured: 145 of 336 frames, 100.9–153.6 s against 198.4 s for
  the whole film). A break inside the first scene, a one-scene film, or a splice that will not decode
  falls back to drawing the whole film.
- Lip sync is phoneme-level visemes: voice.json words carry visemes from local espeak-ng
  (`scripts/sar-phonemes.py`, installed with Piper) or a built-in rule phonemizer when espeak is
  absent. It drives mouth shapes from those phonemes; it is not audio waveform lip sync, and the
  viseme timing inside a word is spread evenly because espeak gives no per-phoneme timestamps.
- On the held frame the camera moves by one affine warp of the drawn frame; set parallax and
  captions follow that warp on that single frame, not on their own layers.
- Eight puppet kinds (human, rabbit, fox, bird, mouse, star, turtle, gecko) and eight six-layer sets (paper, night, meadow, forest, sky, snow, desert, coast). A new kind or set needs art code in `lib/scene/`, not only an asset file; a set's palette and layer depths are data.
- Word times come from local faster-whisper when installed, otherwise from a letter-based estimate;
  `SAR doctor` reports which is active. Lip sync uses espeak-ng visemes (or the rule fallback), not
  waveform alignment. QC playback runs in desktop headless Chromium. Chromium with a Pixel 7 phone
  profile over HTTP Range was tested at normal speed and 4 Mbps / 80 ms (0 stalls); physical phones,
  iOS Safari (WebKit host libraries unavailable in this VM) and Gecko H.264 (Playwright Firefox
  lacks the decoder here) remain untested. See `docs/PLAYBACK.md`. Encoder output is limited-range
  `yuv420p` BT.709, H.264 High@4.0, AAC-LC 48 kHz stereo, faststart; `tools/export.mjs` is part of
  the picture cache fingerprint so encoder changes invalidate cached films.
- Full renders are CPU-bound and can take several minutes; run long jobs detached and poll the log.
  A fresh 63.8 s demo takes about 6–8 minutes per pair with 6 workers on this machine. Media is not
  delivered to any paid service; default delivery is the public gofile link or local files under
  `pieces/`.
