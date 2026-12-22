# Phase 6 — dialogue-heavy demo, measured

Phase 6 is done: a new 15-beat story exercised the full pipeline in both orientations, passed text
check, measured review and 30/30 QC, and both files played to `ended` in headless Chromium.

## The story

`samples/lantern-steps.txt` — **The Lantern of Little Steps** — was written for this phase and does
not reuse `paper-garden`. It has 15 beats, 161 spoken words, 8 dialogue lines (53% of beats), three
new named speaking characters, and six scenes:

| beat | set | shot | action | speaker | what happens |
|---|---|---|---|---|---|
| 1 | meadow | stage | idle | narrator | Mira, Tobin and a red mushroom wake in the sun |
| 2 | meadow | close | talk | Mira | “I will find the hidden lantern today.” |
| 3 | forest | path | walk | narrator | Mira walks past grass, a flower and a tree |
| 4 | forest | close | talk | Tobin | “I saw a golden lantern fall beyond the dark forest.” |
| 5 | forest | wide | talk | Mira | “Then we must follow it before the sun sets!” |
| 6 | forest | close | talk | Tobin | “Come on! I know a path through the trees.” |
| 7 | forest | path | run | narrator | Mira runs with Tobin past a bush and mushroom |
| 8 | snow | wide | look | narrator | Pip the turtle looks up from a cold snowy path |
| 9 | snow | close | talk | Pip | “I am slow, but I know the snowy path.” |
| 10 | snow | wide | talk | Tobin | “Climb on my back, Pip! We will make it together.” |
| 11 | desert | path | walk | narrator | Mira, Tobin and Pip walk past a green cactus |
| 12 | night | wide | idle | narrator | they find the lantern glowing beneath the night sky |
| 13 | night | close | talk | Pip | “Even slow steps can carry a light home.” |
| 14 | night | wide | talk | Mira | “Let us bring it home before morning!” |
| 15 | meadow | payoff | idle | narrator | at dawn they set the lantern in the bright meadow |

The analysis produced the cast from the script with no hand edits:

- **Tobin** — new `fox` character (`fox-tobin`, fur `#e0864a`), voice mapped to Piper
  `en_GB-alan-medium`;
- **Mira** — new `human` character (`mira`, purple tunic, yellow accent and hat), voice mapped to
  Piper `en_US-joe-medium`;
- **Pip** — new `turtle` character (`turtle-pip`, olive domed shell), voice mapped to Piper
  `en_US-lessac-medium`;
- narrator — `en_US-ryan-high`.

Four distinct local Piper models; the three speakers are distinct from each other and from the
narrator (`dialogue-voices` pass). No existing character design was changed. The run created three
new character records and their tags; `SAR assets tobin`, `mira` and `pip` find them for reuse.

The script front matter sets `tts: piper`, so the offline mode came from the script itself. The run
also exercised the new Phase 5 tooling: `samples/lantern-steps.txt` was authored while scaffolding
and front matter were being finished, and the final command was the documented one-liner.

## Command and measured output

```bash
node bin/sar.mjs -H -V --no-publish --fresh --workers 6 \
  --name lantern-steps samples/lantern-steps.txt
```

Fresh render on this machine, one process, one narrator timeline:

| format | duration | frames | bytes | sha256 | review | QC |
|---|---|---|---|---|---|---|
| 16:9 — 1920×1080 | 64.2917 s | 1543 | 25,011,282 | `5b11f7eb03b50f9a3f80a2f7074420d894700c59feb41f98bd9526f4e39ee7cd` | PASS | PASS 30/30 |
| 9:16 — 1080×1920 | 64.2917 s | 1543 | 24,741,146 | `c613eabd4c810c9a41c174f2d391a7baa8145735887b4fd8f3aac8d7639475f5` | PASS | PASS 30/30 |

**These are the current files after the Phase 7 encoder fix** (full-range `yuvj420p` → limited-range
`yuv420p` BT.709; see [`PLAYBACK.md`](PLAYBACK.md)). The first fresh render took 773.5 s with 37 new
takes; after the encoder change the pair was re-rendered in **603.3 s** with the voice takes reused
(voice timeline 64.27 s) and 6 workers:

| stage | 9:16 | 16:9 |
|---|---|---|
| analysis | 0.3 s | 0.3 s |
| narration (takes reused) | 3.2 s | 3.2 s |
| frames | 130.2 s | 121.2 s |
| encode | 23.1 s | 24.7 s |
| QC (including playback) | 71.7 s | 72.5 s |
| format total | 311.4 s | 288.2 s |

The voice timeline is **64.274 s**, 15 lines, 161 words; phoneme lip sync covers **161/161 words**
from espeak. Both encoded files are H.264 at 24 fps with AAC stereo 48 kHz. Text check passed with
**0 cut-off/overlap, 0 in the safe zone** in both orientations. Audio measured **−14.5 LUFS
integrated, 3.8 LU range, −1.5 dBFS true peak** in both; the review's story arc passed 3/3 rules
(down then up, low at line 4, turn at line 5, light 0.18–1.00), narration density passed
(161 words, ≤ 3.5 words/s, no overlaps), word hits passed (≤ 2 frames from a cut), and
`cut-lead`, `audio-fit`, `set-agreement` all passed.

Playback QC for both films:

```text
1080x1920: played to ended, 1080x1920, play() resolved, no MediaError, 0 stall(s), 0 wait(s), clock monotonic, final 64.29s (66.0s)
1920x1080: played to ended, 1920x1080, play() resolved, no MediaError, 0 stall(s), 0 wait(s), clock monotonic, final 64.29s (66.0s)
```

Phone-profile playback was tested later and is reported in [`PLAYBACK.md`](PLAYBACK.md): both
current files played to `ended` in Chromium 159 with the Pixel 7 profile over HTTP Range at normal
speed and at 4 Mbps / 80 ms, with 0 stalls and 0 waits. Physical phones and iOS Safari remain
untested.

The QC files are `pieces/lantern-steps/renders/qc-1080x1920.json` and
`qc-1920x1080.json`; the review files are `review-1080x1920.txt` and `review-1920x1080.txt`. The
storyboard and poster were viewed: the same Tobin, Mira and Pip appear across meadow, forest, snow,
desert, night and meadow; all 15 captions are complete on the poster and storyboard panels; the
desert, night lantern, snow and forest scenes each keep their six-layer paper sets; no broken,
empty or mismatched scene was found.

## Defects and repair

No visual or audio defect was found in the fresh film: QC 30/30 with 0 warnings, review PASS, text
check PASS. Therefore no scene was re-rendered automatically during the fresh render. The
scene-repair path was later exercised deliberately on scene 4 (`--repair 4`) in both orientations;
see [`PLAYBACK.md`](PLAYBACK.md).

One Phase 5 tooling defect was found and fixed during verification, before the final selftest:
`--json-full` was not treated as JSON mode, so progress lines mixed into stdout. `bin/sar.mjs` now
sets JSON mode for either `--json` or `--json-full`; a cached `--json-full` run returned a clean
single JSON object with the full keys (`plan`, `cast`, `scenes`, `formats`, `timings`). This was a
CLI-only fix and did not change the rendered picture or invalidate the cache.

After the first fresh pair, cached `--json` and `--json-full` checks returned the compact and full
objects (195 ms and 248 ms). The encoder fix then re-rendered both films in 603.3 s with voice
takes reused (9:16 311.4 s, 16:9 288.2 s; bytes/hashes in the table above). A later real
repair/splice test (`--repair 4`, 372.8 s) re-rendered scene 4 in both orientations and replaced
the delivered files with repaired outputs: 25,584,638 bytes (16:9,
`52d7c98a2721c76201a3499144b29195e1d0b18bfe3f6c2963165db451cd02cc`) and 27,111,048 bytes (9:16,
`a213e3c0f7d8d82abed4228f68352e715403ca2cafd29c35500dca39b4fb7a98`), both QC 30/30 and review
PASS. `renders/result.json` and `renders/run.json` now hold that repair run (`cached: false`,
`tookMs: 372827`); the table above records the earlier fresh re-render. See
[`PLAYBACK.md`](PLAYBACK.md) for the repaired ffprobe fields and Pixel 7 HTTP Range seek results.

## Honest limitations

These remain as documented, not hidden:

- Lip sync is viseme-based (espeak-ng or rule phonemes) inside estimated or optional faster-whisper
  word times; it is not waveform/audio forced alignment. faster-whisper is optional and was absent
  here (`SAR doctor` warns), so word boundaries use the built-in estimate while phoneme lip sync
  still works.
- Piper repeats one native model and bends rate for emotion rather than applying Edge's Hz pitch
  offset; each speaker gets a distinct available model. Edge TTS is free but online and unofficial;
  `--tts piper` is the offline reliable path.
- The story analysis is deterministic keyword/emotion/verb reading, not a language model; a script
  that needs a different shot is overridden with `--plan-file`.
- Camera move is one affine warp of the held frame, so set parallax and captions follow that warp;
  puppets animate on 2s, camera at 24 fps.
- New puppet kinds or sets require art code in `lib/scene/`; palettes, layers, voices, props and
  assets are data files.
- Delivery in this repo remains local files under `pieces/` plus optional `gofile` upload via
  `SAR share`; a GitHub Release uploader was not added (no release target/token was configured for
  this mission). The rendered MP4s, posters, storyboards, review and QC records are all local.
- QC playback runs in desktop headless Chromium. The follow-up phone-profile work in
  [`PLAYBACK.md`](PLAYBACK.md) tested Chromium with a Pixel 7 profile over HTTP Range (both files,
  normal and 4 Mbps / 80 ms, 0 stalls); physical phones, iOS Safari and other engines remain
  untested in this VM.
