# SAR — script animation render

Give SAR a script; it renders a finished animated video and publishes it to a phone-friendly
download page. No storyboards to approve, no agent in the loop.

```bash
SAR -V script.txt          # vertical 9:16, 1080x1920
SAR -H script.txt          # horizontal 16:9, 1920x1080
```

Each line of the script becomes one shot:

| line | becomes |
|---|---|
| `Why paper remembers.` | the title card (2s) |
| `Every fold is a decision you cannot take back.` | a held shot, cut on the 8th grid |
| `So fold slowly, and mean it.` | the payoff: silence, then the loudest hit, held |

Optional front matter at the top, one known key per line: `title:`, `format:` (`vertical` / `wide`, so the
script picks the shape), `name:` (the piece folder), `voice:`, `style:`, `bpm:`.

## The narrator

Every line is also spoken, so the finished video is narrated without anyone listening through it first:

- **Voice**: Microsoft Edge's free neural voices (the `msedge-tts` package), no key and no account.
  `--voice andrew` (default), `brian`, `ryan`, `william`, or any Edge voice `ShortName`.
  Each line is a separate take in `pieces/<name>/voice/`, so a re-take stays per line.
- **The voice is the clock**: `tools/voice.mjs` lays the takes out on one timeline with a beat of
  air between lines, and the picture cuts land just before each spoken line, on the 8th grid.
  The last shot opens a beat early and holds through a real silence before the payoff line.
- **Music ducks under the voice** automatically (`music: -13` in `piece.json`), then the mix is
  brought to -14 LUFS.
- **Sound design is synthesized, not licensed** (`lib/compose.mjs` score): a paper swish as each
  sheet is placed, a rustle under a line that is about paper, a riser into the payoff, the held chord.
  Lines drive the choice; there is no fixed sound bed.
- **Captions**: the drawn captions stay, so the video also reads on mute.
- `--no-voice` renders silent (the score alone). If the network blocks the voices, SAR warns and
  renders silent instead of failing.

## Craft: one light, a character that acts

- **One key light for the piece**, warm from the upper left (`LIGHT` in `lib/sar-scene.js`). Every cutout
  casts its shadow down-right from it, the sheet carries a warm-to-cool wash with the corners falling
  off, and a caption strip lands with the same shadow as the cards. Nothing below picks its own light.
- **The hero performs the line.** The spark lands on the cut with a small overshoot (`EZ.back`), breathes
  while the caption is written on, shifts its weight, and wears a thin rim highlight on its lit edge.
  On the payoff the light blooms behind it once, under the chime, and the hero hops.
- **Easing everywhere.** Cards and strips drop their last few pixels into place (`EZ.o3`), captions are
  written on, and the payoff holds on a slow moving hold, so no frame is ever dead.
- The light is rasterised once and blitted per frame, so the whole craft pass costs about 4 s of a
  render (frame capture 18 s -> 22 s on this VM).

## Options

```
--check            print the shot plan + warnings, no render (~0.1s)
--style <name>     style kit (default cut-paper)
--bpm <n>          tempo and cut grid (default 120)
--name <slug>      piece folder name under pieces/
--workers <n>      parallel render pages (default 4)
--no-publish       render only
--no-review        skip the measured review pass
--keep-frames      keep the rendered PNG frames
--cap-scale <n>    multiply caption size
--json             one line of JSON on stdout, progress on stderr
--fresh            ignore the last render and build again
--verbose          print the beats and the full review summary
--master           also encode the CRF 14 master (slower)

SAR -V -H script.txt       both formats in one run, one narrator
SAR publish pieces/<name>  re-upload an existing render
```

The finished MP4 is `pieces/<name>/renders/share-<w>x<h>.mp4` (a smaller encode; `share.mp4` is the
last format rendered). `final.mp4` is the same single encode unless `--master` asks for the CRF 14
master as well: the master used to be encoded first and the phone file re-encoded from it, which cost
about 14 s more per render for a file no one was watching.
The render loop deletes its PNG frames afterwards unless `--keep-frames` is passed.

## For a model in the loop

One command, a few lines out. Nothing needs reading to know what happened:

```bash
node bin/sar.mjs --check script.txt --json   # the shot plan and warnings, ~0.1s, no render
node bin/sar.mjs -V script.txt --json        # one line of JSON, progress on stderr
```

Check the script before rendering it: `--check` reports the beats, their seconds and words-per-second
(the narrator's pace), the 24-line cap, a single-line script, and a clipped piece name — everything
worth fixing while a render is still 0.1 s away instead of 50 s.

```json
{"ok":true,"piece":"pieces/why-paper-remembers","title":"Why paper remembers.","lines":3,
 "formats":[{"format":"9:16","video":"renders/share.mp4","bytes":3239170,"duration":9.453,
 "sha256":"4e68d5cd…","checks":"text: PASS (…)","review":"PASS","cached":false,"download":"…"}],
 "warnings":[],"tookMs":118300}
```

- The same result is also written to `pieces/<name>/renders/run.json`, so a later step reads
  ~1 KB instead of the log.
- **A run is fingerprinted.** Script text, format, BPM, style, voice, `--cap-scale` and the generator
  version go into a key stored with the render; unchanged, SAR publishes the MP4 on disk in about a
  second instead of rendering again. Change one line and only the changed voice takes are re-synthesized
  (`--fresh` forces everything).
- **`-V -H` together** renders both formats from one narrator, one voice timeline and one result.
- The review runs in the background while the upload happens, so the checks do not add a wait.
- `ok:false` plus `error` is the failure shape (exit code 1); `warnings` carries a degraded run
  (narrator unreachable, review or upload failed) while the MP4 still exists.

## How it works

1. **Parse** (`lib/script.mjs`) — one line per beat; length follows ~2.4 words/s, rounded to the
   8th grid; the last line is held.
2. **Narrate** (`lib/narrate.mjs`) — one free Edge neural take per line, then `tools/voice.mjs`
   (`lib/render.mjs makeVoice`) writes `voice/voice.wav` + `voice.json`; with `--no-voice`, skipped.
3. **Compose** (`lib/compose.mjs`) — writes a real piece into `pieces/<name>/`: `src/head.html`
   (TIMELINE: shots, cuts, acts, cues), `src/scenes.js` (the generated beats + `lib/sar-scene.js`),
   `src/score.js` (pad, plucks on the cuts, a real silence, a payoff hit), `src/bridges.js`
   (hard cuts only), `piece.json`. Everything is drawn in fractions of the frame, so the same
   generator lays out vertical and horizontal without cropping.
4. **Build** with the repo's own `tools/build.mjs`, then **text-check** (`tools/textcheck.mjs`) —
   the fast measured check for text cut off, overlapping, or under the phone UI. On failure the
   captions shrink and the piece is rebuilt (up to 2 times).
5. **Render** with `tools/export.mjs --share --share-only` (Playwright frames -> WAV -> MP4, the
   voice mixed over the score, loudness -14 LUFS). One libx264 pass at CRF 24 `slow` from the frames;
   measured SSIM against the source frames is at least what the old master-then-share pair produced.
6. **Review** with `tools/review.mjs`: cuts vs the beat grid, story arc, dead beats, text, sound,
   narration density and word hits.
   The summary prints; the full report is `renders/review.txt`.
7. **Publish** (`lib/publish.mjs`) — uploads the MP4 + poster to the gallery Worker, which stores
   the video in R2 and its metadata in D1 under an unguessable 24-hex id, and prints a download
   link plus the gallery link.

## Delivery: the gallery Worker (`site/`)

- `POST /api/upload` — bearer `SAR_UPLOAD_TOKEN`; stores the MP4 in R2 (`FILES`) and a row in D1 (`DB`).
- `GET /v/<id>` — the MP4 with `Content-Disposition: attachment`, so a phone tap saves the file;
  `?inline=1` plays it instead.
- `GET /t/<id>.jpg` — the poster frame.
- `GET /api/videos?k=<SAR_VIEW_KEY>` and `GET /?k=…` — the gallery list.
- No sign-in in v1: uploads need the token, downloads are unguessable ids, the list needs the view key.

`SAR` reads `.env` in the repo root:

```
SAR_SITE_URL=https://<your-site>
SAR_UPLOAD_TOKEN=…        # Worker secret, same name
SAR_VIEW_KEY=…            # Worker secret, same name
```

### When the gallery cannot deploy

Sites can refuse a deployment (`Hosting usage is being checked`) and leave the Worker offline.
Two fallbacks keep the finished MP4 reachable from a phone:

- **The local gallery page** — `node scripts/sar-preview-server.mjs` serves `site/public/index.html`
  with the same rows and a Download button per piece; show it in the Freebuff Browser panel
  (`cloud_show_dev_server`, port 3000) and tap Download. It reuses the render on disk, so it needs
  no upload at all.
- **A mirror link** — `node scripts/sar-share.mjs [pieces/<name> ...]` uploads each
  `renders/share.mp4` to gofile and prints a public link that downloads in a phone browser.
  Free gofile links last 10 days from the last download, so treat them as a hand-off, not storage.

## Setup on a machine without root (like this VM)

```bash
npm install
npx playwright install chromium
python3 scripts/sar-browser-deps.py   # local sysroot: Chromium's GUI libs, fontconfig + fonts, a static ffmpeg
```

`lib/render.mjs` points `PATH`, `LD_LIBRARY_PATH`, `FONTCONFIG_FILE` at `~/.local/sar-bin` and
`~/.local/sar-sysroot`, so the repos's tools find ffmpeg and the handwriting fonts without system
packages. On a machine with ffmpeg, fontconfig and a handwriting font installed, those env vars are
not needed.

## Limits

- The look is one deterministic layout system (cut-paper): paper cards, the spark hero, handwritten
  captions. It is consistent, not bespoke illustration.
- The narrator is a free, unofficial Edge voice endpoint: natural and free, but it can change or
  block; SAR then warns and renders silent. --no-voice skips it when it is not wanted.
- Music and sound design are synthesized in code; no licensed track or sample library.
- `tools/build.mjs` forbids `data:` URIs and http(s) URLs in the page, so fonts must be installed
  locally, not linked.
- The review is measured (timing, text, loudness); it is not a taste check.
