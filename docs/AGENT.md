# SAR for agents

One command in; a few lines (or one JSON object) out; an MP4 in the piece folder.

```bash
node bin/sar.mjs --json --check story.txt     # plan + warnings, ~0.1s, no render
node bin/sar.mjs --json --stills 4,12 story.txt  # a look check, ~20s
node bin/sar.mjs selftest                     # every sample, both formats, ~2s, no render
node bin/sar.mjs --json story.txt             # horizontal 16:9, the default
node bin/sar.mjs --json -V story.txt          # vertical 9:16
node bin/sar.mjs --json -H -V story.txt       # both, one narrator
node bin/sar.mjs assets rabbit --json         # search the library
```

Check first. Warnings worth fixing before a render:

| warning | fix |
|---|---|
| `faster than 3.2 words/s` | split the line |
| `24-line cap reached` | shorten the script |
| `most shots are the same type` | add a place, an object or a motion to the lines, or override shots |
| `name is clipped` | pass `--name` |
| `new library assets: …` | informational: the library created those entries this run |
| `nobody is on screen` / `1 line has no one` | name a character or an action in that line |

## What comes back

`--json` writes exactly one object on stdout (progress goes to stderr) and exits 0 when the render
exists. `ok` is false when text, review or QC failed. `warnings` lists degraded runs (narrator
unreachable, upload failed) where the MP4 still exists.

```json
{"ok":true,"piece":"pieces/fox-and-star","title":"The Fox and the Falling Star","lines":11,
 "cast":[{"id":"fox","name":"Fox","kind":"fox"}, …],
 "scenes":[{"id":1,"set":"paper","from":0,"to":0,"name":"Paper 1"}, …],
 "plan":[{"shot":"stage","set":"paper","light":0.55,"action":"idle"}, …],
 "formats":[{"format":"16:9","video":"renders/share-1920x1080.mp4","duration":30.04,
   "bytes":8123456,"sha256":"…","checks":"text: PASS (0 cut-off/overlap, 0 in the safe zone)",
   "review":"PASS","qc":"PASS","qcFile":"renders/qc-1920x1080.json","qcWarnings":[],
   "cached":false,"download":"https://gofile.io/d/…"}],
 "warnings":[],"tookMs":312000}
```

- `qc` is the measured pass over the encoded file and the story data. The detail is in `qcFile`,
  or in the log with `--verbose`: one line per check (`qc PASS video resolution …`).
- `review` is the repo's measured review: cuts on the 8th grid, story arc, dead beats, captions,
  narration density, loudness.
- QC also measures `cut-lead` (a cut opens before its line), `audio-fit` (no word runs past its shot),
  `set-agreement` (a plan override does not move a line to another place) and `story-arc`.
- `renders/captions.srt` and `.vtt` carry the same words and times as the film.
- `download` is an unguessable public link; it opens and downloads on a phone.
- `sha256` identifies the delivered file.
- `cached: true` means the script, options, plan, created assets and the picture code (a hash of
  `lib/compose.mjs`, `lib/story.mjs`, `lib/scene/*` and the style kit) were unchanged and the file on
  disk was re-used. `--fresh` forces a render.
- The same object is written to `pieces/<name>/renders/run.json`.

## Directing: the plan

The director reads each line and chooses a shot (`stage`, `wide`, `close`, `path`, `stack`,
`payoff`), a set (`paper`, `night`, `meadow`, `forest`, `sky`, `snow`, `desert`), props, and a light level from
the story's arc: it dips at the low point and rises to the payoff. It also fixes each character's
screen side and looks toward the speaker. It is deterministic: the same script makes the same film.

Overrule any line with a plan file:

```json
{"shots":[
  {"i":2,"shot":"close","set":"night"},
  {"i":5,"shot":"path","set":"meadow","props":["star","grass"],"subject":"star"},
  {"i":9,"shot":"payoff","set":"sky","light":1}
]}
```

```bash
node bin/sar.mjs --json story.txt --plan-file plan.json
```

| field | values |
|---|---|
| `i` | 0-based line index (`--plan` prints 1-based) |
| `shot` | `stage` centered on the cast · `wide` small figures in a big place · `close` a crop · `path` a trail the subject travels · `stack` sheets landing · `payoff` light opening |
| `set` | `paper` cream stage · `night` starfield · `meadow` dusk field · `forest` tree line · `sky` dawn · `snow` winter field · `desert` hot dunes |
| `props` | `star moon cloud flower grass tree cactus` |
| `subject` | the character or prop the shot is about |
| `light` | 0 dark … 1 full daylight |
| `mood` | `smile happy wow focus sad` |

Only the fields you send change. Overrides are part of the render fingerprint, so changing a plan
re-renders; changing nothing reuses the file.

## The library

`assets/` holds characters, environments, props, rigs and animations as plain JSON.

- A character's **name** resolves to the same palette, voice, scale and features on every run, in
  every piece: the id has no piece name, and the piece that first created it never blocks reuse.
- A generic description (`the rabbit`) is the stock design of its kind; a named character is that one
  character everywhere. `SAR assets --merge` folds duplicates from the old rule into one file.
- A new name is **created, saved and reported** in the warnings (`new library assets`). Check it with
  `SAR assets <name>`.
- Edit `palette`, `voice`, `scale`, `hat` in the JSON to change a character everywhere it appears in
  that piece. Delete the file to get a fresh deterministic design.

## Practical notes

- Renders are CPU-only. A 30 s 1080p film takes several minutes; a shell may time out before it
  finishes. Run it detached (`setsid nohup node bin/sar.mjs … > /tmp/sar.log 2>&1 &`), then poll the
  log and `renders/run.json`. Do not kill by pattern (`pkill -f sar`) — kill the recorded PID.
- Do **not** edit `pieces/<name>/src/*` or `index.html`; they are generated and overwritten.
- `--no-publish` renders and measures with no network upload. `--no-voice` renders silent if the free
  voice endpoint is unreachable.
- QC repairs a black stretch by re-rendering only the scenes that cover it (`lib/repair.mjs`) and
  splicing them into the delivered file; `--repair 1,3` does the same on a cached film. After a splice
  the review runs again over the repaired film, so its QC record has the same 28 checks as a fresh
  render. Other encode-level defects get one re-export. A failed check that needs new art or a
  different shot is reported and must be fixed with a script/plan change.
- `--repair` with no scene numbers is the recovery path for a film that broke after its run. It reads
  the cached record, plays the file to `ended`, and if it stops, redraws only from the scene covering
  the stop time to the end and splices the intact head back in (measured: 145 of 336 frames, 6.04 s of
  a 14.04 s film; 100.9–153.6 s against 198.4 s for the whole film). A break inside the first scene, a
  one-scene film, or a splice that will not decode falls back to drawing the whole film. A film that
  passes is not drawn again.
  Takes, plan, library and the other orientation are reused. The cache key does not carry `--repair`,
  and it hashes the resolved asset files instead of which assets the run created, so the first run and
  a later repair hit the same key.
