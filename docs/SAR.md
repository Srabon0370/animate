# SAR — script animation render

SAR turns a plain story script into a finished 2D paper-cut film: rigged characters that act,
layered paper sets, narration in a different voice for every character, lip sync to the voice's own
word times, music, foley, ambience, a measured quality pass, and an MP4 in either orientation.

One command runs the whole thing. There is no storyboard to approve and no agent needed in the loop.

```bash
SAR doctor             # check every dependency and print a fix for anything missing
SAR new my-story       # scaffold projects/my-story/story.txt + project.json
SAR story.txt          # horizontal 16:9, 1920x1080 — the default
SAR -H story.txt       # horizontal, same as above
SAR -V story.txt       # vertical 9:16, 1080x1920
SAR -H -V story.txt    # both orientations from one narrator
SAR --json story.txt   # compact JSON result (also saved as renders/result.json)
```

## Install

```bash
npm ci
npx playwright install chromium          # the tools draw with a headless browser
python3 scripts/sar-browser-deps.py      # no-root VM: fonts, fontconfig, static ffmpeg in ~/.local
python3 scripts/sar-piper.py             # optional offline Piper voices in ~/.local/share/sar
node bin/sar.mjs doctor                  # prove every dependency and print a fix for anything missing
```

On a normal desktop with ffmpeg, fontconfig and a handwriting font installed, the Python step is not
needed. `lib/render.mjs` sets `PATH`, `LD_LIBRARY_PATH` and `FONTCONFIG_FILE` toward `~/.local/sar-bin`
and `~/.local/sar-sysroot` when those exist, so the repo's own tools find their binaries and fonts.

`SAR` is `bin/sar.mjs`. It is also reachable as `npm run sar -- story.txt` or
`node bin/sar.mjs story.txt`.

## Write a script

One line is one shot. A blank line separates beats; front matter at the top is optional.

```text
title: The Fox and the Falling Star
name: fox-and-star

A small fox walks alone through the quiet forest at dusk.
Bird: "Where are you going?" the bird asks from a high branch.
Fox: "I saw a light fall beyond the meadow," the fox says.
The fox runs through the tall grass as the sky turns to night.
The star rises into the waiting sky, and the whole forest shines.
Even a small light can guide you home.
```

| front matter | meaning |
|---|---|
| `title:` | the film's title, used on the first card and in `piece.json` |
| `name:` | the piece folder under `pieces/` (default: a slug of the title) |
| `format:` | `wide`/`16:9` or `vertical`/`9:16`; the flags override it |
| `voice:` | the narrator: `andrew` (default), `brian`, `ryan`, `william`, or an Edge ShortName |
| `bpm:` | tempo and cut grid (default 120) |
| `style:` | `cut-paper` (the only wired style) |

How a line is read:

- `Name: "spoken line"` — that character speaks; the quoted words are the voice and the caption.
- `"spoken line," the rabbit whispers.` — the speaker is inferred from the narration.
- Anything else is narration, read by the narrator and written on the caption strip.

The story is never rewritten. The analysis only decides **who is on screen, where they are, what
their body is doing, and how the camera sees it**.

## Check before you render

```bash
SAR story.txt --check         # plan, cast, scenes, timing, warnings; no render (~0.1 s)
SAR story.txt --plan          # the director's plan and the emotional arc
SAR story.txt --stills 4,12   # draw those seconds as a contact sheet (~20 s, no video)
SAR selftest                  # 12 samples, both orientations, real Phase 3 voice/phoneme/QC checks, no render (~4 s)
SAR assets fox                # search the library
```

`--check` prints the cast, one row per shot, and warnings such as a
line that is too dense (above 3.2 words/s), one-line scripts, a clipped piece name, or a run of
identical shots. There is no line cap: a 30-line, 60 s script is accepted. `--plan` adds the scenes (`Meadow 1`, `Sky 2` — numbered from 1, the same
numbers the scene tag and `--repair` use, with their line ranges). `--stills` is the look check: it
composes, builds, text-checks and draws the
requested seconds side by side, so composition and continuity can be inspected before a render.

## What the pipeline does

1. **Analyze** (`lib/story.mjs`) — reads beats into lines: speaker, quoted speech, emotion, action,
   place. It builds a cast and groups consecutive lines into scenes so the world does not jump every
   line. A place is only named by narration, never by a character's dialogue.
2. **Resolve assets** (`lib/assets.mjs`) — every character name is matched against the library; a new
   name is designed once and saved. Every set gets an environment asset (palette + default props).
   Every prop the director names becomes a library entry.
3. **Direct** (`lib/direct.mjs`) — deterministic shot choice per line: `stage`, `wide`, `close`,
   `path`, `stack` or `payoff`, a set, props, the light and mood of the emotional arc, a stable
   screen side for each character, and a camera focal point, zoom and pan that favour the speaker.
   Overridable with `--plan-file`.
4. **Narrate** (`lib/narrate.mjs`) — one Edge neural take per line in the speaker's own voice, bent by
   the emotion and the line's job. No two speaking characters share a voice. If Edge fails, or when
   `--tts piper` is passed, the line is synthesized by a local Piper voice (Edge voice mapped to a
   local model, rate preserved). Takes are cached by engine/voice/rate/pitch/text.
5. **Time the film** (`tools/voice.mjs`, via `lib/render.mjs makeVoice`) — lays the takes out on one
   timeline with air between lines and writes `voice.json` **with each word's start and end**.
   `lib/phonemes.mjs` then adds a viseme sequence (`ph`) to every word, using local espeak-ng when
   Piper is installed and a built-in rule phonemizer otherwise.
6. **Compose** (`lib/compose.mjs`) — writes the piece: `src/head.html` (timeline), `src/scenes.js`
   (beats + the whole scene runtime), `src/score.js`, `piece.json`, `storyboard.json`.
7. **Build + text-check** — `tools/build.mjs` inlines everything into one `index.html`;
   `tools/textcheck.mjs` traces every string on screen. Caption overflow shrinks the captions and
   rebuilds (up to two retries) before any frame is rendered.
8. **Render** — Playwright draws puppets on twos (the style's own step), captures JPEG q95, warps
   the held second frame to the 24 fps camera position, lays the voice under the generated score,
   mixes to -14 LUFS and encodes one libx264 CRF 24 `veryfast` file. `--draft` renders 540p at
   12 fps with voice only, no checks.
9. **Review** (`tools/review.mjs`) — cuts on the 8th grid, story arc, dead beats, caption coverage,
   narration density, loudness, and the animation check (camera at 24 fps, puppets on 2s, springs
   active). All checks run; contact sheets are skipped unless `--full-review`.
10. **QC** (`lib/qc.mjs`) — measures the encoded file and checks the story data (see below). It runs
    beside the review. A defect that a clean re-encode can fix is fixed once, automatically, then
    re-measured.
11. **Deliver** (`lib/deliver.mjs`) — uploads the MP4 to gofile and prints a link that downloads in a
    phone browser. `--no-publish` skips it. Every render also writes
    `renders/result.json` (compact status, paths, duration, review/QC and counts) and
    `renders/run.json` (full record).

## Story arc and camera

The analysis reads every line for its emotion and its body, gives it a mood score, finds the low
point and the first line that lifts after it. That arc shapes the film:

- **light** is a curve, not a ramp. A line at the low point is lit at about 27%, the climb lifts it,
  and the payoff is full light. A story with no low point has no dip.
- **shot choice** pulls back at the low point (a wider frame for a small, alone character) and moves
  again on the climb.
- **score** plays a minor colour (B minor) under the journey when the story turns back up after a
  low, and resolves to D major from the turn to the held payoff chord.
- **screen direction** is fixed for the whole film: cast order decides who stands left and who stands
  right, so a turn to speak never mirrors a listener across the frame. The speaker is nearer, a little
  larger, and gestures; the listener stays on its side.
- **camera** looks about 5% toward the speaker, so the listener has looking room, and portrait frames
  are slightly tighter than the same shot in 16:9. A two-shot never sits dead centre, and every zoom
  keeps the plate covering the frame.

`SAR --plan` prints the arc and the light curve, for example:

```text
arc: down then up, low at line 3, turn at line 5 — light 50, 36, 27, 52, 71, 79, 81, 100
```

## Characters

There is one drawing language: torn paper, cut edges, a warm key light from the upper left, and a
soft drop shadow under every cutout. Eight puppets share it:

| kind | identity |
|---|---|
| `human` | five-head figure, tunic, belt, hair or hat/scarf, big paper eyes |
| `rabbit` | pear body, tall ears with pink inners, big feet, fluffy tail |
| `fox` | pointed ears, cream muzzle, black nose, heavy cream-tipped brush |
| `mouse` | round grey body, wide dish ears with pink inners, pale snout and whiskers, trailing ribbon tail |
| `turtle` | low domed shell with a rim and plate seams, four stubby feet, a neck and a small head |
| `gecko` | slim upright body with a dorsal stripe, four splayed feet, a long segmented tail, the biggest eyes |
| `bird` | plump body, crest, wing arms, beak that opens on the viseme |
| `star` | a golden paper star that floats, glows and has a face |

Every puppet is a **rig**, not a picture: hips, chest, head, two arms, two legs, ears/tail, each drawn
from the pose for that frame. Proportions come from `assets/rigs/<kind>.json`.

What the rig can do (`lib/scene/rig.js`):

- **idle** — breathing, weight shift, a slow gaze drift, a deterministic blink on its own cycle.
- **walk / run** — a real step cycle: hip swing, knee bend, counter-swinging arms, bob on the beat,
  forward lean on a run, ears and tail trailing a beat behind. The character translates across the
  frame; it never slides.
- **talk** — gesture beats while the mouth follows the narrator's word times (vowels open the mouth,
  m/b/p close it, `o`/`oo` round it).
- **reach, wave, point, hop, fall, rise, hug, look** — each with its own easing, overshoot and
  secondary motion (ears, tail, squash on landing).
- **expressions** — neutral, soft, wonder, excited, sad, angry; brows, lids, blush and mouth shape
  change, the gaze follows the look target, and eyes blink on a per-character schedule.
- **turning** — a listener is mirrored to face the speaker; the speaker is drawn nearer and larger.

A character keeps its identity because its palette, voice, scale and features live in the library and
are injected into every scene, in every piece.

## Sets

Eight places, one collage language, each drawn as **six parallax layers**. Every layer is its own
cached paper plate, so camera moves separate the depths instead of sliding one painted background:

| layer | contents | parallax (meadow) |
|---|---|---|
| `sky` | graded sky, glow, house backdrop and accent discs | 0.16 |
| `far` | sun/moon, stars, clouds, distant birds, mesas, forest light shafts | 0.34 |
| `distant` | far ridges, mist, tiny tree lines, distant buttes, collage sheets | 0.52 |
| `mid` | main hill crests, tree lines, trunks, dunes, paper strips | 0.74 |
| `ground` | ground band, grass, flowers, drifts, stones, wind lines | 0.94 |
| `near` | torn silhouettes, grass clumps, canopy, edge trunks; drawn in front of the cast | 1.55 |

`paper` is the cream studio stage; `night` a starfield with a moon and two tree lines; `meadow` a
dusk field with layered hills, shrubs, flowers and birds; `forest` distant crowns, mid trunks, a
ground of ferns, edge trunks and a torn overhead canopy; `sky` dawn clouds, two far ridges and
flowered ground; `snow` a low sun, far bare trees, bare mid trees, drifts, a snow bank and falling
snowflakes; `desert` a hot sky, far mesas, white distant buttes, layered dunes, cacti, stones, dry
grass and drifting dust; `coast` a night coast with a moon behind heavy clouds, far headlands and
village lights, a torn-band sea with foam crests and black rocks, a dirt cliff path with puddles,
tall wind-bent grass and sea spray. Each depth is listed in the table above for the meadow; the other sets use
their own defaults in `lib/scene/sets.js`, and an environment asset can override any layer with
`parallax: { sky, far, distant, mid, ground, near }`.

Each set has its own palette and depth stack in the environment asset, so a piece's meadow can be
warmer or deeper than another's without touching code. Ambience runs inside every shot: fireflies
at night, petals in the meadow, leaves in the forest, paper dust on the stage, dust in the desert.
A line that says it rains or names a storm draws paper rain over the shot and adds a soft rain band
under the voice; a line that names lightning or thunder adds a jagged bolt, two quick light pulses
and a low thunder rumble. New richer props — `bush`, `rock`, `mushroom`, `reeds`, `lighthouse`,
`boat` — are chosen from the script words like the older props; a set's default props add shrubs,
rocks or mushrooms where the place fits. The `lighthouse` prop stands on the stage line at the side
of the frame, dark until a line lights the lamp and lit with sweeping beams for the rest of the
film; the `boat` rides the sea band. The Phase 4 sample and measured results are in
[`PHASE4.md`](PHASE4.md).

## Sound

- **Narration and dialogue** — free Microsoft Edge neural voices, no key and no account. Each character
  has one voice for the whole film; emotion bends rate and pitch; the journey lines read a touch
  quicker and the payoff slower and lower. A line whose quicker take would exceed 3.3 words/s keeps
  the base pace. Every take is then measured, and a line still reading above the review's 3.5 words/s
  cap is synthesized again at a slower rate (short lines get more margin), so no line is rushed.
  Takes are cached per line.
- **Lip sync** — `voice.json` carries word times from faster-whisper when it is installed, otherwise
  from a letter-based estimate, and a phoneme/viseme sequence per word. The speaker's mouth follows
  those visemes inside the word (M/B/P close, F/V teeth, rounded O/U/W, wide A/E/I); listeners keep
  their mouth closed and react with face and body. Other characters do not move their lips to the
  narrator. Lip sync survives a re-take because the picture reads the same `voice.json`.
- **Offline fallback** — `--tts auto` tries Edge first and falls back to a local Piper voice per line
  when Edge fails; `--tts piper` stays fully offline. `scripts/sar-piper.py` installs `piper-tts` in
  a user venv and downloads six English voices (`en_US-amy-medium`, `en_US-lessac-medium`,
  `en_US-ryan-high`, `en_US-joe-medium`, `en_GB-alan-medium`, `en_GB-alba-medium`). Edge voices map
  to local models; a missing model falls back to another installed one.
- **Music** — synthesized in `lib/compose.mjs`: a pad under the journey, a pluck on the cuts, a real
  silence before the payoff, the loudest hit on the last line, a held chord after it.
- **Foley and ambience** — a paper swish on every cut, a rustle under paper lines, footsteps under
  walks and runs, and one ambience bed per scene (crickets, birds, wind, room tone).
- **Mix** — the score ducks under the voice (`music: -13` in `piece.json`), then the mix is brought to
  -14 LUFS.

## Direction and `--plan-file`

The plan is one object per line. Override only what you want:

```json
{"shots":[
  {"i":4,"shot":"close","set":"night"},
  {"i":7,"shot":"path","set":"meadow","props":["star","grass"],"subject":"star"},
  {"i":10,"shot":"payoff","set":"sky","light":1}
]}
```

```bash
SAR story.txt --plan-file plan.json
```

| field | values |
|---|---|
| `i` | 0-based line index (`--plan` prints 1-based numbers) |
| `shot` | `stage` · `wide` · `close` · `path` · `stack` · `payoff` |
| `set` | `paper` · `night` · `meadow` · `forest` · `sky` · `snow` · `desert` · `coast` |
| `props` | `star moon cloud flower grass tree cactus lantern kite bush rock mushroom reeds lighthouse boat` |
| `subject` | which prop or character the shot is about |
| `light` | 0 dark … 1 full daylight |
| `mood` | `smile happy wow focus sad` |

## The asset library

```text
assets/
  characters/<kind>/<id>.json    palette, voice, scale, features, aliases, provenance
  environments/<id>.json         set, palette, default props, layers, parallax depths
  props/<id>.json                type, colour, scale
  rigs/<kind>.json               proportions for a puppet kind
  animations/<id>.json           timing for an action (walk, run, hop, …)
```

Created automatically on the first run that needs them, then reused. An entry is plain JSON: edit a
palette or a voice by hand and the next render uses it. An environment that still carries its set's
default palette and props is reused by the next project, so a new story does not write a duplicate
desert. A piece that edits its palette keeps its own environment file.

Matching rule: one name, one design, in every story.

- a character is found by exact name, then its aliases, inside its kind;
- the id never contains a piece name, so the first run that meets a name creates the design and every
  later run — in any piece, at any time — reuses it;
- a generic description (`the rabbit`, `the bird`) is the stock design of its kind, so two stories
  share the puppet, not a character. A story that wants its own look gives the character a name;
- `piece` on an entry records where it was first created; it never blocks reuse.

`SAR assets --merge` folds duplicates left by the old rule into one file per name (the newest design
wins) and removes the rest.

```bash
SAR assets                 # everything
SAR assets rabbit          # search names, ids, tags, voices
SAR assets --kind environments
```

Characters remember their identity because the scene is injected with the resolved palette, voice and
scale — not with a guess based on the character's name.

## Quality control

`lib/qc.mjs` runs on every render and writes `renders/qc-<w>x<h>.json`:

| area | check |
|---|---|
| video | resolution matches the format, 24 fps, duration vs the composed timeline, h264, **real playback** (the whole film plays in headless Chromium's `<video>` to `ended`: `play()` resolves, no MediaError, the clock never goes backwards, it reaches its own duration at the right intrinsic size), black stretches (`blackdetect`), frozen stretches (`freezedetect`) |
| audio | an audio stream when narration was requested, mean loudness, peak/clipping, total silence |
| story | every line has a caption, every speaker is in the cast, on-screen ids resolve, someone is on screen, shot variety and longest run of one shot, every set has an environment |
| assets | every character and environment file exists, every prop resolves |
| lip sync | every dialogue line has word times covering its spoken span |
| dialogue voices | every speaking character keeps one voice; no two speakers share a voice; warns if a speaker matches the narrator |
| phonemes | every dialogue line's words carry viseme data, with the source (espeak or rules) reported |

`SAR selftest` exercises the Phase 3 surface against the real code with no film render: `--tts
auto|edge|piper` parsing and validation, a real local Piper take, real espeak visemes via
`scripts/sar-phonemes.py`, and `dialogue-voices`/`phonemes` on good and broken input. It fails
explicitly if Piper or espeak is unavailable.
| cut lead | each cut opens before its line (0.05–0.80 s) |
| audio fit | no spoken word runs past its own shot into the next picture |
| set agreement | every shot is in the place its line names (catches a `--plan-file` mismatch) |
| story arc | the arc curve covers every line, with its low and its turn |
| review | the measured review's verdict |

Statuses are `pass`, `warn`, `fail`. Two repairs run before a film is called failed:

- A **black stretch** is localised to the scenes that cover those times, and only those scenes are
  re-rendered (`lib/repair.mjs`). The new frames are spliced back between the untouched neighbours and
  the audio stream is copied, so cuts, music and lip sync keep their exact timing. The review then runs
  again over the spliced film, so a repaired film gets the same complete check set as a fresh render
  (30 checks, `review` among them; older stored records may show 28) and a defect the splice
  introduced cannot ship unchecked.
- Anything else a clean encode can fix (wrong dimensions, missing audio, duration drift, a file
  the browser refuses to play) triggers **one** re-export and a re-measure.

A delivered film that breaks after the run — a bad copy, a truncated upload, a file that stopped
playing at 5 s — is fixed by **`SAR --repair`** on the same script. It reads the cached record for each
requested format, plays that film to `ended`, and acts on the result:

| film | what `--repair` does |
|---|---|
| plays to the end | nothing. It reports the playback line and moves on; no frame is drawn |
| black stretch | re-renders only the scenes that cover it and splices them in (as above) |
| a decode break, wrong size or duration | redraws from the scene that covers the break to the end and splices the intact head back in; only a break inside the first scene redraws the whole film |

The takes, the director's plan, the library records and the other orientation are reused untouched.
Then the review and the full QC run again on the new film, and the record is rewritten. An
orientation that still passes is not redrawn and keeps its hash.

Caption overflow is repaired earlier by shrinking and rebuilding. Missing library records are
recreated by the asset step.

What is **not** automatic: a scene that needs new art, a new performance or a different shot. Those
are reported, with the line and the reason, and the fix is a script or plan change — the film is not
silently patched.

## Outputs

```text
pieces/<name>/
  renders/share-<w>x<h>.mp4     the film in each requested orientation
  renders/poster-<w>x<h>.jpg    a payoff frame
  renders/review-<w>x<h>.txt    the measured review
  renders/qc-<w>x<h>.json       every check, with detail
  renders/result.json           compact machine-readable result (status, paths, duration, QC)
  renders/run.json              the full machine-readable result of the last run
  storyboard.png                one frame per beat with its note
  renders/captions.srt          sidecar captions for a player (same words, same times)
  renders/captions.vtt          the same captions as WebVTT
  voice/                        one take per line (mp3 from Edge, wav from Piper)
  voice.json                    the timeline, with every word's start/end and phoneme visemes
  index.html                    the built piece (regenerated; do not hand-edit)
```

`--json` prints the compact result (the same object as `renders/result.json`) on stdout and sends
progress to stderr; `--json-full` prints the older full payload with plan, cast, scenes and timings.
`ok` is false when text, review or QC failed. `cached: true` means nothing that decides the picture
changed and the file on disk was re-used; `--fresh` forces a render. `SAR doctor` runs real
dependency checks (Node, ffmpeg/ffprobe, Playwright and headless Chromium launch, fonts, Edge package,
local Piper models, espeak phonemes, optional faster-whisper, asset-library JSON/writability, disk)
and prints a fix line for anything missing; `--json doctor` returns the same checks as data. `SAR
new <name>` creates `projects/<name>/story.txt` with valid front matter and `project.json` with the
run commands; `--force` overwrites, and `--title`, `--format`, `--voice`, `--tts`, `--bpm` set the
config.

```bash
SAR share pieces/<name>        # upload every rendered orientation of a piece (--format 16:9 picks one)
```

## Options

```
--check              plan + warnings, no render
--plan               print the director's plan
--plan-file <f>      override shots before rendering
--stills <t[,t]>     draw those seconds as a contact sheet, no video
--json               compact one-line JSON result on stdout (renders/result.json)
--json-full          full JSON payload on stdout (plan, cast, scenes, timings)
--title <text>       with `new`: title for the scaffolded story
--force              with `new`: overwrite an existing project folder
--fresh              ignore the cached render
--repair             check each delivered film and fix only the film that broke
--repair <n[,n]>     re-render those scenes of the cached film (numbered from 1, as on the
                     scene tag and the storyboard) and splice them in
--verbose            print beats, the review and every QC check
--style cut-paper    style kit
--bpm <n>            tempo and cut grid (default 120)
--name <slug>        piece folder
--workers <n>        parallel render pages (default 4)
--cap-scale <n>      multiply caption size
--voice <name>       narrator: andrew (default), brian, ryan, william, or an Edge ShortName
--tts <mode>         auto (Edge, local Piper fallback; default), edge (online only), or piper (offline)
--draft              fast look: 540p, 12 fps, voice only, no QC/review/storyboard
--encode <preset>    libx264 preset (default veryfast; slow, medium, fast, superfast, ultrafast)
--png                keep PNG frames (default: JPEG q95, about 2x faster to capture)
--full-review        draw the review contact sheets too (checks always run)
--no-publish         render only, no upload
--no-review          skip the measured review
--no-voice           render silent
--keep-frames        keep the rendered frames
--master             also encode the CRF 14 master (slower)
--kind <k>           with `assets`: characters, environments, props, rigs, animations
--merge              with `assets`: fold duplicate character files into one design per name
```

## The demo film, measured

`samples/fox-and-star.txt` (11 lines, 4 dialogue lines, three characters, three places) was rendered
end to end on this machine with `SAR -H -V` and `--workers 6`, one process, one narrator:

| format | duration | bytes | review | QC | download |
|---|---|---|---|---|---|
| 16:9 — 1920×1080 | 30.04 s | 11,577,315 | PASS | PASS 23/23 | https://gofile.io/d/dGAQeVcC |
| 9:16 — 1080×1920 | 30.04 s | 11,247,773 | PASS | PASS 23/23 | https://gofile.io/d/8SGSGFZ1 |

The pair took 495.8 s wall (both orientations, 24 fps, 6 workers). The 16:9 file's sha256 is
`4b2c3813…e12ccae`. The same script rendered again is a cache hit. The key carries a hash of the
picture code, so a change to the generator re-renders by itself; `--fresh` forces it.

The QC record is `renders/qc-1920x1080.json` and `renders/qc-1080x1920.json`; every check is listed
there with its measured value. A second story only adds what it needs: each piece gets its own
environments, while characters are shared by name, props (`tree`, `grass`, `moon`, `star`, `lantern`) and rigs
are shared.

## A second film, on a script the system had never seen

`samples/kite-and-wind.txt` is a story written for the check, not a variant of the demo: two new
characters (a girl, Nell, and a wren), a kite that exists only as a new library prop, and five places
(paper, meadow, sky, forest, night). It was run through the real entry point in one process, with no
manual steps between the stages:

```bash
node bin/sar.mjs -H -V --no-publish samples/kite-and-wind.txt
```

| format | duration | frames | bytes | review | QC |
|---|---|---|---|---|---|
| 16:9 — 1920×1080 | 33.50 s | 804 | 11,710,298 | PASS | PASS 23/23 |
| 9:16 — 1080×1920 | 33.50 s | 804 | 11,678,615 | PASS | PASS 23/23 |

The pair took 597.2 s wall at 24 fps with 4 workers (the voice takes were reused from the earlier
look-check compose; the score and effects were synthesized in this run). The analysis found both characters and all five sets by itself, directed a `stage → close →
wide → close → wide → close → wide → path → close → payoff` shot list, and created exactly what the
story needed: `character nell`, `character bird-wren`, `prop kite`, and five piece-scoped
environments. It reused the shared rigs and the 12 library animations, and the demo's fox, bird and
star designs were untouched. The library went from 27 to 41 entries.

Verification was of the encoded films, not of the plan:

- `ffmpeg -v error -i <film> -f null -` decoded every frame of both files with exit 0 and no error
  output; ffprobe reports 804 frames, 33.500 s, H.264 video + AAC stereo 48 kHz.
- Audio is non-silent in both: mean −17.2 dB, peak −1.5 dB; decoded audio is 33.500 s, co-extensive
  with the picture. Every one of the 10 spoken lines is audible in the mixed film (−15 to −16 dB in
  the sampled windows) and none of them crosses a cut: the largest line-to-shot overflow is 0.000 s,
  and no 1 s stretch of the film is silent (ambience and music run under everything).
- Story-to-picture alignment was checked per line: the paper line lands on the paper set, the meadow
  lines in meadow shots, the `bright sky` line in the sky, the pine/tree lines in the forest and the
  `nightfall` line in the night payoff. A spoken word does not change the world: Wren calls about the
  clouds while the pair are still over the meadow, and the cut to the sky comes with the narration
  that says so.
- Frames sampled across both orientations show the same Nell (orange tunic, teal scarf, dark hair,
  brown boots) and the same wren and kite in every shot; the paper-cut plate, light and caption
  treatment are the same in 16:9 and 9:16.

The delivered demo films were re-measured after the code changed: `share-1920x1080.mp4` and
`share-1080x1920.mp4` still hash to `4b2c3813…` and `7fae8b62…`, and QC passes 22/22 on both with the
current code (the stored `qc-*.json` from delivery records 23/23; the extra check is the measured
review, which the re-measurement did not re-run).

This run did **not** exercise the scene-repair branch: QC found no black frames in either film, so no
scene was re-rendered. The repair path itself was proved separately by injecting a 1 s black break and
watching QC target the covering scene, re-render only that scene and splice it in.

What this run exposed and what was fixed for it:

- `Wren` was read as a human name because the bird kind list had no wren; the kind list now includes
  wren, finch and swallow, and the story resolves to a bird rig.
- The human puppet was the weakest rig (hands buried in the tunic, a floating head, stilts for legs).
  It now has separate shoulder and hip joints, sleeves, a collar, hem, belt, a neck set into the
  collar and booted legs, and the gesturing arm reads on the near side.
- A closing narration line ending in an idiomatic verb (`the wind goes quiet`) was directed as a walk
  that carried the actor behind the caption. The last line of a film is now held: idle, or `talk` if
  it is spoken.
- In the closing shot a kite is now drawn against the actor's shoulder instead of floating in the
  sky, so the picture agrees with the line; sky spots also keep clouds and stars off the actor's
  head.

## A third film: a new puppet and a new place

`samples/mouse-snow-lantern.txt` is a new short story: one mouse, one winter field, eight lines about
being lost, giving up, finding a light and carrying it home. It was written to force two things the
library did not have yet: the `mouse` puppet kind and the `snow` set. The whole film came from the
documented command, with no manual steps:

```bash
node bin/sar.mjs -H -V --no-publish samples/mouse-snow-lantern.txt --name snow-lantern
```

| format | duration | frames | bytes | review | QC |
|---|---|---|---|---|---|
| 16:9 — 1920×1080 | 24.42 s | 586 | 7,693,088 | PASS | PASS 24/24 |
| 9:16 — 1080×1920 | 24.42 s | 586 | 7,690,343 | PASS | PASS 24/24 |

The pair took 553.6 s wall at 24 fps with 4 workers. `run.json` records the files, sizes, hashes and
per-format QC, the poster and the storyboard; the review report, the shot sheets and the phone sheet
are in `pieces/snow-lantern/review/`. Both films played to `ended` in headless Chromium at their own
intrinsic size, with no MediaError, no stall and a monotonic clock (final 24.42 s). The encoded files
are H.264 (586 frames) + AAC stereo 48 kHz; QC measured −17.6 dB mean, −1.5 dB peak, no silent
stretch, and 8/8 lines with a caption and someone on screen.

The picture was checked on the artifacts, not only the exit code: the storyboard, the poster, the
shot sheets and the phone sheet show the same paper-cut mouse in every shot (grey body, wide dish
ears, whiskers, pink tail), a small lantern that sits on the snow where it is dug up and is held at
head height in the payoff, and three parallax snow layers — pale sun and paper clouds, hill crests
with bare forked trees and drifts, a near snow bank with dry stalks and blue shadow hollows — with
snowflakes drifting through every shot. Expression changes with the line (brows, lids, gaze, mouth),
and the rig walks, reaches and idles across the cuts.

What this run exposed and what was fixed for it:

- `--check` crashed on a character that did not exist yet (`ENOENT assets/characters/mouse/mouse.json`):
  the cache key hashed the design file, but a dry run never writes it. It now hashes the in-memory
  design when the file is absent.
- The review failed narration density on the first two renders (lines at 3.7–5.4 words/s). The
  narrator now measures every take, not only the journey lines, and says a fast line again at a
  slower rate (short lines get a little more margin). Both review reports now read
  `density PASS (<= 3.5 words/s)`.
- A `tree` prop in the snow set was drawn summer-green. Snow shots now use a cold spruce colour,
  so the season holds across props and set.
- The lantern floated at the frame edge, then at the mouse's face. It is now anchored to the actor:
  on the ground while the line says it is found, held beside the head in the payoff.
- The mouse's tail curled under the body and was invisible. It now leaves the hip, trails low over
  the snow and lifts its tip, so the puppet reads as a mouse at any size.
- The generated poster was a frame from the middle of the handwriting (a half-written caption).
  Posters are now taken 1.4 s after the payoff line starts, so the line is complete.

## A fourth film: the arc, the camera and the captions, measured

`samples/mouse-snow-lantern.txt` was rendered again after the director learned the emotional arc,
stable screen direction, format-aware camera and caption sidecars. The point of this run is the
current code, not a new story:

```bash
node bin/sar.mjs -H -V --no-publish --fresh samples/mouse-snow-lantern.txt --name arc-proof
```

| format | duration | frames | bytes | review | QC |
|---|---|---|---|---|---|
| 16:9 — 1920×1080 | 24.417 s | 586 | 7,570,606 | PASS | PASS 28/28 |
| 9:16 — 1080×1920 | 24.417 s | 586 | 7,516,893 | PASS | PASS 28/28 |

The pair took 431.4 s wall at 24 fps with 4 workers (214 s for 9:16, 202 s for 16:9; `--fresh` also
re-read 38 takes). The 16:9 file hashes to `ac4ed1d2…` and the 9:16 file to `3b0a336e…`. Both are
H.264 at 24 fps with AAC stereo
48 kHz, and both played to `ended` in headless Chromium at 24.42 s with no MediaError, no stall and a
monotonic clock.

The four new checks were measured on the delivered files:

- `cut-lead` — 0.22–0.64 s between a cut and the first word of its line.
- `audio-fit` — every spoken word stays inside its shot; no line runs into the next picture.
- `story-arc` — down then up, low at line 3, turn at line 5; the light curve is 0.27–1.00.
- `set-agreement` — every shot is in the place its line names.

The review stayed PASS: cuts on the grid within 1 frame, 53 words at 3.5 words/s or less, 0 dead
beats, 3/3 arc rules. Audio measured −17.7 dB mean, −1.5 dB peak and 0.0 s of silence. The storyboard
shows the light dip at the low line and the gold payoff, and the trees in the snow are bare winter
trees, not summer canopies. The poster is the held payoff with the complete caption. `captions.srt`
and `captions.vtt` each carry 8 cues, starting `00:00:00,900 --> 00:00:03,602`.

`SAR selftest` reported all 8 sample scripts clean in both orientations. `SAR -H -V --repair` on the
same piece took 61.8 s, reported `film passes, nothing re-rendered` for both formats, and kept both
hashes.

One defect surfaced while proving the new check: `--plan-file <path>` was not in the valued-option
list, so the path fell through as a script argument and the plan was ignored. It is parsed now. Proof
of the check: `samples/paper.txt` with one line forced to `night` rendered in 111.9 s and QC wrote
`set-agreement  warn  1 line(s) name one place but are directed in another: line 2 (paper -> night)`
(26 of 28 checks passed; the film still ships).

What is not automatic: the arc is a deterministic reading of keywords, emotion and verbs, and the
review still reports a weak performance instead of re-authoring it. A `--plan-file` that moves a line
to another place raises `set-agreement`; it does not refuse the plan.

## A fifth film: a new cast and a new place, measured

`samples/first-rain.txt` is a story written for this check, with a cast and a place the library did
not have: Tula the turtle, Gecko, and a desert. It is 9 lines and 62 words, and the voice runs 28.82 s.
The whole film came from the documented command, with no hand edit of an asset:

```bash
node bin/sar.mjs -H -V --no-publish samples/first-rain.txt --name first-rain
```

| format | duration | frames | bytes | review | QC |
|---|---|---|---|---|---|
| 16:9 — 1920×1080 | 28.833 s | 692 | 9,164,152 | PASS | PASS 28/28 |
| 9:16 — 1080×1920 | 28.833 s | 692 | 9,073,378 | PASS | PASS 28/28 |

The pair took 623.7 s wall at 24 fps with 4 workers. The 16:9 file hashes to `a91a9ccb…` and the
9:16 file to `4fb6734d…`. Both played to `ended` at 28.83 s with no MediaError, no stall and a
monotonic clock. Audio measured −17.1 dB mean, −1.5 dB peak and 0.0 s of silence. The review passed
all cuts on the grid, 62 words at 3.5 words/s or less, 0 dead beats and 3/3 arc rules. Captions are
9 cues in `captions.srt` and `captions.vtt`.

The library created exactly what the story needed: `character turtle-tula`, `character gecko`,
`environment desert-first-rain`, and `prop cactus`. `SAR assets tula` finds the turtle and
`SAR assets desert` finds the place. The storyboard shows the same turtle (brown domed shell, pale
skin, small head) and the same orange gecko in every shot, a desert of mesas, dunes and cacti, rain
falling on the line that says it rains, and the light dipping at the dry wind and rising to the
payoff.

A second project ran the same script with no hand edit:

```bash
node bin/sar.mjs -H -V --no-publish samples/first-rain.txt --name first-rain-reuse
```

| format | duration | bytes | review | QC |
|---|---|---|---|---|
| 16:9 — 1920×1080 | 28.833 s | 9,118,904 | PASS | PASS 28/28 |
| 9:16 — 1080×1920 | 28.833 s | 9,087,795 | PASS | PASS 28/28 |

The second run took 624.4 s, synthesized 0 new takes, and created no new character or environment
record. Its cast is byte-for-byte the same identity as the first: `turtle-tula` with palette
`#b9a67f/#a08d66/#8a6b45/#6b4f2e/#b48f63` and scale 0.92, `gecko` with
`#d9a13a/#b7802a/#ffe8c2/#7a5420` and scale 0.66. Both pieces point at the same environment record,
`desert-first-rain`, and the character files were not rewritten (their modification time is the
first run). The second storyboard is the same film: same characters, same place, same light curve.

What this run exposed and what was fixed for it:

- A proper name with its kind in the narration (`Tula the turtle`) now resolves to that rig. Before,
  `Tula:` fell back to a human. A generic mention (`the turtle`) joins the only named character of
  its kind, so one story never shows a named turtle and a stock turtle.
- Terrain words (`hill`, `field`, `cloud`) no longer move the film to another place. A desert line
  about a hill stays in the desert; only a distinctive place word cuts the scene.
- `The first rain fell` was read as a fall action, which put the low point on the payoff. Weather
  verbs no longer count as a character's fall, and rain reads as a soft line.
- A line that says it rains now draws paper rain and adds a rain band under the voice. `both of them`
  puts the whole cast on screen, so the second character is not missing from the shot.
- The free voice endpoint dropped a stream on one line and the whole film went silent. A take now
  reconnects and retries with a longer wait (10 attempts, up to 8 s apart); the same line then read
  cleanly.
- An environment that still has the set's default palette is reused by a later project instead of
  writing a duplicate. A custom palette still gets its own file.
- `sun` was listed as a prop but drawn by the set, so a story that said "sun" created a prop that
  never appeared. It is no longer a prop.

## A sixth film: 64 s dialogue demo, measured

`samples/lantern-steps.txt` — **The Lantern of Little Steps** — is the Phase 6 demo: 15 beats, 8
dialogue lines (53%), 161 words, three new speaking characters (Tobin the fox, Mira the girl, Pip
the turtle) and six scenes across meadow, forest, snow, desert, night and meadow. It was rendered
with the documented command, both orientations in one fresh process:

```bash
node bin/sar.mjs -H -V --no-publish --fresh --workers 6 \
  --name lantern-steps samples/lantern-steps.txt
```

| format | duration | frames | bytes | sha256 | review | QC |
|---|---|---|---|---|---|---|
| 16:9 — 1920×1080 | 64.2917 s | 1543 | 25,584,638 | `52d7c98a…02cc` | PASS | PASS 30/30 |
| 9:16 — 1080×1920 | 64.2917 s | 1543 | 27,111,048 | `a213e3c0…7a98` | PASS | PASS 30/30 |

These are the current files after the encoder-compatibility fix and the scene-4 repair/splice
verification (limited-range `yuv420p`, BT.709, High@4.0, AAC-LC 48 kHz stereo, faststart; see
[`PLAYBACK.md`](PLAYBACK.md) for the repaired ffprobe fields and Pixel 7 seek results). The first
fresh pair took 773.5 s; after the encoder
change the pair took 603.3 s with voice takes reused (9:16 311.4 s, 16:9 288.2 s) and 6 workers.
Voice 64.27 s, 161/161
words with espeak visemes; 3 speakers + narrator on four distinct local Piper models
(`en_GB-alan-medium`, `en_US-joe-medium`, `en_US-lessac-medium`, `en_US-ryan-high`). Review PASS:
all cuts on the grid, 161 words ≤ 3.5 words/s, 0 dead beats, story arc 3/3 (low line 4, turn line
5, light 0.18–1.00). Audio −14.5 LUFS, 3.8 LU range, −1.5 dBFS peak. Text check PASS with 0
cut-off/overlap. Both films played to `ended` in headless Chromium with no MediaError, 0 stalls,
0 waits, monotonic clock. QC had 0 warnings in both orientations.

No visual or audio defect was found, so no scene was re-rendered. One phone-compatibility defect
was found and fixed later: the files were full-range `yuvj420p`; the encoder now writes
limited-range `yuv420p` BT.709 and the pair above was re-rendered. Phone-profile playback in
Chromium (Pixel 7 profile, HTTP Range, normal and 4 Mbps / 80 ms) passed both files with 0 stalls;
physical phones and iOS Safari remain untested. Details and limits are in
[`PLAYBACK.md`](PLAYBACK.md). The full story, cast, measured stages, fixed tooling bug
(`--json-full` JSON mode) and honest limits are in [`PHASE6.md`](PHASE6.md). Phase 5 tooling is in
[`PHASE5.md`](PHASE5.md).

## A seventh film: a new place (coast), a new prop pair and a vertical mystery

`samples/last-lighthouse.txt` — **The Last Lighthouse** — is a 26-line, 105.5 s mystery. The
brief supplied Scene 1 (three narration sentences, kept word for word and split one sentence per
line) and the rest of the story was written in the same voice for this demo; the film ends at
1:45.50 against the ~2 min target. It forced a new night-coast place and two props the library did
not have. The vertical film was rendered first, then the horizontal one from cached takes:

```bash
node bin/sar.mjs -V --no-publish --workers 6 --name last-lighthouse samples/last-lighthouse.txt
node bin/sar.mjs -H --no-publish --workers 6 --name last-lighthouse samples/last-lighthouse.txt
```

| format | duration | frames | bytes | sha256 | review | QC |
|---|---|---|---|---|---|---|
| 9:16 — 1080×1920 | 105.500 s | 2532 | 49,920,907 | `af20bae6…e3af` | PASS | PASS 30/30 |
| 16:9 — 1920×1080 | 105.500 s | 2532 | 50,595,965 | `841165cc…1f69` | PASS | PASS 30/30 |

The vertical run took 364.8 s (frames 110.2 s, encode 45.2 s, QC 127.7 s). Voice 105.48 s, 264/264 words with
espeak visemes, 2 speakers + narrator on 3 distinct local Piper models; 26/26 lines have a caption and
someone on screen; cuts all on grid within 1 frame; review 0 dead beats, story arc 3/3 (low line 21,
turn line 24, light 0.36–1.00), −14.2 LUFS, range 3.0 LU, −1.5 dBFS peak, −17.3 dB mean, 0.0 s
silence; text check PASS with 0 cut-off/overlap. The encoded file is H.264 High@4.0 24 fps
`yuv420p` BT.709 limited range + AAC-LC 48 kHz stereo, faststart (`moov` before `mdat`).

The horizontal run took 489.0 s (frames 216.1 s, encode 43.0 s, QC 119.1 s): the voice takes and
timeline were reused (`takes reused`), text check PASS with 0 cut-off/overlap, review PASS, QC
PASS 30/30 with 0 warnings, and QC playback reported `played to ended, 1920x1080, play() resolved,
no MediaError, 0 stall(s), 0 wait(s)`.

- **One piece, two runs**: a second single-orientation run used to overwrite `result.json` so it
  listed only that orientation, and `SAR share` uploaded only the last composed format. Fixed:
  the record now lists every delivered film whose file is on disk, and `SAR share` uploads each
  rendered orientation (`--format` picks one). Verified on this piece: a cached `-H` re-run took
  0.4 s and wrote both formats to `result.json`; `SAR share pieces/last-lighthouse` uploaded both
  films and printed one link for each.

What the run added and fixed:

- **`coast` set** (`lib/scene/sets.js`, environment asset `coast-last-lighthouse`): six paper layers —
  a night-blue graded sky; a moon behind heavy paper clouds, stars and gulls; far headlands with
  warm village window lights and haze; a torn-band sea with pale foam crests and black sea rocks; a
  cliff-top ground with a winding dirt path, sky-reflecting puddles, wind-bent grass and stones; and
  a near layer of dark grass clumps and a rock corner. Sea spray drifts through every coast shot.
  The palette and layer depths live in the environment asset like the other seven sets.
- **`lighthouse` and `boat` props**: the lighthouse is a tapered cream tower with red bands, door,
  gallery, lantern room and roof, standing on the stage line beside the cast. It is dark until the
  line that lights the wick, then its lamp glows and two warm beams sweep the sky for the rest of
  the film. The boat is a brown paper hull with a cream sail and bow lantern that bobs and tilts on
  the swell. Both are library props (`assets/props/lighthouse.json`, `boat.json`).
- **Weather and ambience**: lines naming lightning or thunder draw a jagged bolt, two quick light
  pulses and add a low thunder rumble under the voice; storm lines reuse the paper rain; the coast
  ambience is low wind, a surf band and occasional gull cries.
- **Cast resolution**: a proper name with its kind in the narration (`Elin the girl climbs`, `Tomas
  the man waits`) now joins the cast before the generic kind mention, so `the girl` resolves to Elin
  instead of creating a stock `Child` who would take over the protagonist role. The cast is Elin and
  Tomas only, with two distinct voices.
- **`every night` is not a place**: the night rule no longer matches the frequency phrase `every
  night`, so the opening narration stays on the coast instead of cutting to the night set for one
  line.

Playback of the final file (`share-1080x1920.mp4`, sha `af20bae6…`) under headless Chromium with a
Pixel 7 profile over local HTTP Range with `--seek 55`: `ok:true`, `ended` at 105.50 s, MediaError
null, 3 requests / 2 Range, 0 stalls, 0 waits, monotonic clock; the seek left 0.864 s, landed at
55.003 s and resumed at 55.834 s with 1 `seeking` / 1 `seeked` event and 0 waits or stalls after
it (seek 171 ms, resume 1043 ms). QC's own full playback also reached `ended` at 105.50 s.

Limits of this run: the brief's story beyond Scene 1 is this demo's own text; Chromium Pixel 7
phone-profile playback was tested on the vertical film, physical phones and iOS Safari remain
untested (see [`PLAYBACK.md`](PLAYBACK.md)).

## Playback, measured

Decoding with ffmpeg proves the bytes are a valid H.264/AAC stream; it does not prove a browser will
play the file. Both demo films and both kite-and-wind films were therefore played for real: loaded in
an HTML5 `<video>` inside the repository's headless Chromium (`scripts/sar-playback.mjs`), muted, from
the first frame until the element fired `ended`.

| film | duration | ended at | intrinsic | play() | MediaError | stalls / waits | clock |
|---|---|---|---|---|---|---|---|
| kite-and-wind 16:9 | 33.50 s | 33.50 s | 1920×1080 | resolved | none | 0 / 0 | monotonic |
| kite-and-wind 9:16 | 33.50 s | 33.50 s | 1080×1920 | resolved | none | 0 / 0 | monotonic |
| fox-and-star 16:9 | 30.04 s | 30.04 s | 1920×1080 | resolved | none | 0 / 0 | monotonic |
| fox-and-star 9:16 | 30.04 s | 30.04 s | 1080×1920 | resolved | none | 0 / 0 | monotonic |

A mid-film and an end-frame screenshot was taken from each element and inspected
(`renders/playback/` under each piece). The demo's mid frames catch the caption mid-typewriter
(`Together they find a little star glowing in the de…`), which is the reveal animation, not a clipped
caption: the frame one second later shows the whole line. The kite mid frames show the caption
complete, and both end frames show the held payoff (the fox in the paper window; Nell with the kite
against her shoulder) with the complete caption. No film needed repair and nothing was re-rendered.

QC runs that whole test on every film (`lib/playback.mjs` calls `scripts/sar-playback.mjs --full`):
the delivered file is loaded, muted, played from the first frame to `ended`, and must resolve
`play()`, raise no MediaError, keep a monotonic clock, reach its own duration at the expected
intrinsic size, and show no stall. A stall that still ends cleanly is a `warn`; a film that stops
early, errors or goes backwards is a `fail`. The mid and end screenshots land in
`renders/playback/` next to the film.

The cost is the film's own length plus about a second to start Chromium: 10.6–10.9 s for a 9.46 s
film and 22.4 s for a 21.08 s film. Measured on the current code:

| run | film | total | of which playback | share |
|---|---|---|---|---|
| 3-line fresh `-H -V` | 9:16 9.46 s | 98.9 s | 10.8 s | 10.9% |
| 3-line fresh `-H -V` | 16:9 9.46 s | 95.2 s | 10.7 s | 11.2% |
| 2-line fresh `-H` | 16:9 8.00 s | 86.4 s | 9.3 s | 10.8% |

Before this change the same check cost about 2.5 s per film (the 1.1 s probe plus the browser),
so a fresh run is about 8 s slower per film, roughly 9% of the render work. It runs on every film, on
both orientations, on a repaired film, and on a re-export.

The check is not vacuous. A copy of the 9.46 s film cut to 60% of its bytes still reports 9.46 s in
`ffprobe`, still passes the 1.1 s probe (`play() resolved, clock 1.16s, readyState 4`), and now
**fails** QC: playback stops at 5.30 s with `MediaError 3 (PIPELINE_ERROR_DECODE)`. The same cut of
the 21 s 16:9 lantern film stops at 11.40 s of 21.08 s. A clean film of each length and orientation
reports `played to ended … final 9.46s` / `21.08s` with 0 stalls and 0 waits.

The stored `qc-*.json` records for the older pieces predate this change; a fresh run rewrites them
with the full play. A full run writes 30 checks, `playback` among them (older stored records from
previous phases may show 23–28).

### A delivered film that broke, and the repair

`pieces/qc-repair-proof` (3 lines, `samples/paper.txt`, both orientations) is the end-to-end case.

The fresh run wrote both films at 24 checks each, `playback` PASS and `ended` at 9.46 s. Then the 16:9
file was truncated in place to 60% of its bytes: 3,072,112 → 1,843,267 bytes. `ffprobe` still read it
as a 9.458 s film.

`SAR -H -V --repair samples/paper.txt --name qc-repair-proof --no-publish` then ran the real pipeline
on the cached piece, in 129.3 s:

| format | what the log said | result |
|---|---|---|
| 9:16 | `checking the delivered film (9.46s) — cached work reused` / `film passes, nothing re-rendered` | not redrawn; sha `4d5bb989…` unchanged |
| 16:9 | `QC FAIL — playback: stopped at 5.34s of 9.46s … MediaError 3 (PIPELINE_ERROR_DECODE)` then `re-rendering and re-exporting this film only` | new film, `qc PASS`, `played to ended … final 9.46s`, 24 checks, review PASS |

The takes were reused (`narrator: takes reused`), the 9:16 film was never encoded again, and the
run took 129.3 s against 195.8 s for the fresh two-orientation render of the same script. A separate
`node scripts/sar-playback.mjs --full` on the repaired file reported `played to ended … final 9.46s`.

Two bugs surfaced on the way there and are fixed:

- The cache key carried `assets.created`, so a run that created a character, prop or environment
  never matched its own next run: `--repair` fell through to a full render. The key now hashes the
  resolved character files, the environments and the props, so a create-run and a reuse-run key the
  same and an edited design keys a new film. Proved with `pieces/milo-cache-proof`: the first run
  created a new environment and took 86.4 s; the identical second run reported `(unchanged)`, reused
  the film in 0.0 s and kept sha `c84b7baf…`.
- `--repair` with no value parsed as scene `0` (`Number('')` is 0), so verify mode never ran and the
  old numbered branch asked for a scene that does not exist. Scene numbers are now read as positive
  integers, and a bare `--repair` no longer swallows the script path.

### Redrawing only the part that broke

A finished run deletes its frames, so the repair cannot simply re-encode. It does not have to: the
film plays fine up to the break, so that part is still good. `--repair` takes the stop time from the
browser, finds the scene that covers it, draws only the frames from that scene to the end, and splices
them onto the head read from the delivered file (audio copied, so the mix does not move).

Measured on `samples/night-hop.txt` / `pieces/night-hop-proof` (5 lines, 4 scenes at 0–3.5, 3.5–5.5,
5.5–8.0 and 8.0–14.02 s; fresh 16:9 render 198.4 s, QC 24/24):

1. Cut the film to 75% of its bytes: 5,164,827 → 3,873,620. `ffprobe` still read 14.04 s.
2. `SAR -H --repair samples/night-hop.txt --name night-hop-proof --no-publish` reported
   `QC FAIL — playback: stopped at 10.15s of 14.04s … MediaError 3 (PIPELINE_ERROR_DECODE)`, then
   `playback broke at 10.15s of 14.04s — redrawing scene 4 (night) from 8.00s, 6.04s of frames, 57% of the film kept`.
3. It drew frames 192..336 of 336 (145 frames in 38.0 s), encoded the segment (12.2 s), spliced it in
   (25.5 s), and QC passed 24/24: `played to ended … final 14.04s`, duration drift 0.00 s,
   `aac 48000 Hz 2 ch` kept, review PASS.
4. Three repair runs of that same 6.04 s tail took 100.9 s, 180.9 s and 153.6 s, against 198.4 s for a
   full render of that film; this machine's speed varies between runs. The drawing is what is saved: 145 of 336 frames, 43% of the picture. The
   rest is fixed cost — two full plays (16 s each), the segment encode, the splice that re-encodes the
   whole film, and the review. `renders/run.json` records `repairTookMs` next to the film.
5. A later `--repair` on the repaired film took 20.3 s and reported `film passes, nothing re-rendered`,
   with the same sha. A separate `--full` run of the spliced file also reached `ended` at 14.04 s.

If the break is inside the first scene there is nothing to keep and the whole film is drawn; a film
with one scene therefore gets no saving from this. If the splice itself fails (the head will not
decode, a frame count drifts), the repair falls back to the full render, so a broken file is never
left broken.

## Troubleshooting

| symptom | cause and fix |
|---|---|
| text measures 0 px, captions overlap | fontconfig is not pointing at the fonts. Run `python3 scripts/sar-browser-deps.py`, or set `FONTCONFIG_FILE` to a fonts.conf that includes a handwriting font. |
| `ffmpeg: command not found` | install ffmpeg, or run the Python setup which puts a static build in `~/.local/sar-bin`; `lib/render.mjs` adds it to `PATH`. |
| `Cannot find module 'playwright'` | dependencies were removed (a fresh clone or a recycled VM). Run `node bin/sar.mjs doctor`; then `npm ci` and `npx playwright install chromium`. |
| need to know what is missing before a render | run `node bin/sar.mjs doctor` (or `node bin/sar.mjs --json doctor`); it launches Chromium, checks ffmpeg/ffprobe, fonts, TTS/Piper, espeak, optional faster-whisper, assets and disk, and prints a fix line per finding. |
| all captions measure 0 px after a VM restart | the font sysroot is gone with the old home. Run `python3 scripts/sar-browser-deps.py` once; it is repeatable and skips what exists. |
| narrator skipped / one take failed | the free Edge endpoint is flaky; retries are built in. With Piper installed (`python3 scripts/sar-piper.py`) a failed line falls back to a local Piper voice; without it, a character take falls back to the narrator and the film still renders (silent only if every take fails). Re-run; takes are cached. |
| offline render needed | install the local voices once with `python3 scripts/sar-piper.py`, then run with `--tts piper`. `--tts auto` already falls back to them per line. |
| a render takes longer than the shell allows | it is CPU-only. A 64 s pair took 603.3 s (~10 min) after the encoder fix, 773.5 s on the first fresh run, with 6 workers here. Render one orientation at a time, lower `--workers` on a small machine, and run it detached with the log in a file, then poll the log. |
| a film does not play on a phone, or colors look shifted | current files use limited-range `yuv420p`, BT.709 tags, H.264 High@4.0, AAC-LC 48 kHz stereo and faststart, and pass Chromium phone-profile playback; physical phones and iOS Safari are still not tested here. See [`PLAYBACK.md`](PLAYBACK.md) for limits and the device checklist. Old pre-fix files were `yuvj420p` and should be re-rendered. |
| captions overflow | `--check` shows density; split the line. The build also shrinks captions and retries automatically. |
| a line sounds rushed | the narrator measures every take and re-reads a fast line slower by itself. If it still feels fast, shorten the line: the review flags any line above 3.5 words/s. |
| a character looks wrong | inspect `assets/characters/<kind>/<id>.json`, adjust `palette`/`scale`, delete the entry to get a fresh design, or override the shot with `--plan-file`. |
| the same place looks wrong | edit `assets/environments/<id>.json` (`palette`, `props`, `parallax`) — the scene reads palette and layer depths per set. |
| gofile upload fails | the free service is rate-limited. The MP4 is still on disk; `SAR share pieces/<name>` retries later. |
| QC fails `playback` | the browser did not play the film to `ended`; the detail says where it stopped and carries any MediaError code. QC tries one clean re-export. If it persists, check the encoder produced h264 + aac (`ffprobe`) and run `node scripts/sar-playback.mjs --full <mp4>` for the same trace on stdout. |
| a delivered film stops playing part-way | run `SAR --repair <script> --name <piece>`: it re-checks the filmed file and re-renders only the film that broke. |
| a run says `cached` but I changed code | the key covers the script, options, plan and a hash of the picture code (`lib/compose.mjs`, `lib/story.mjs`, `lib/scene/*`, the style kit). A change to `bin/sar.mjs` alone is not in the key: pass `--fresh`. |

## Limits, stated honestly

- The art is a deterministic paper-cut system: rigged puppets, eight six-layer parallax sets,
  procedural props. It is consistent and animated, not bespoke illustration. A new puppet kind needs
  code, not just an asset; a new set needs layer art code, while its palette and layer depths are data.
- Automatic repair covers encode-level defects and caption overflow. A weak shot or a flat
  performance is reported by QC/review but not re-authored automatically; the fix is a script or plan
  change and a re-render.
- Scene repair acts on **measurable** defects. A black stretch is mapped to the scenes covering it and
  only those frames are drawn again, then spliced in (measured: a 54-frame scene plus the 30 s splice
  took 43 s, against ~150 s for the whole film). A scene that needs new art, a different shot or a
  better performance is reported by QC/review, not re-authored.
- A bare `--repair` composes that format again only when a fix is needed, so it works on any cached
  piece. `--repair <n[,n]>` (scene splice) now rebuilds the page for the requested orientation
  before drawing frames, so either orientation can be repaired from cache (verified on
  `lantern-steps` scene 4 in both orientations; see [`PLAYBACK.md`](PLAYBACK.md)).
- The narrator is a free, unofficial Edge endpoint. It can change or block; SAR then warns and can
  render silent (`--no-voice`).
- Music and sound design are synthesized in code; there is no licensed track or sample library.
- `tools/build.mjs` forbids `data:` URIs and http(s) URLs inside the piece, so fonts must be installed
  locally, never linked.
- Lip sync is phoneme-level visemes from espeak-ng (or the rule fallback): mouth shapes follow
  phonemes, not the audio waveform. Per-phoneme duration is spread evenly inside each word because
  espeak gives no timestamps. Piper uses its model's native pitch and cannot apply Edge's Hz offset.
- The emotional arc is a deterministic reading of keywords, emotion and verbs. It is predictable and
  overrideable (`--plan-file`), but it is not a language model: irony, subtext and a deliberately
  flat line are not understood.
- Captions are baked into the picture. `captions.srt` and `captions.vtt` are sidecars written from the
  voice's times; they are not a selectable subtitle track inside the MP4.
- The QC `playback` check plays the whole film at normal speed in one headless Chromium on this
  machine. It catches a container the browser rejects and a mid-film decode break; it is not a phone
  or a matrix of browsers, and it does not seek or test fast-forward. It costs about the film's
  length per orientation, so a very long film makes QC proportionally slower.
