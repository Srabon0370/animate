# Phase 4 — environment depth

Phase 4 is done. Every place is now a six-layer paper-cut parallax set, the layer depths and palette
are environment data, and the prop library has four richer cutouts that are chosen from the script.

## What changed

- **Six layers per set** (`lib/scene/sets.js`). The old far/mid/near art is split into six cached
  plates, drawn back to front:

  | layer | contents | depth range | drawn |
  |---|---|---|---|
  | `sky` | graded sky, glow, house backdrop, accent discs | 0.12–0.16 | behind the cast |
  | `far` | sun/moon, stars, clouds, birds, mesas, forest light shafts, far crowns | 0.25–0.34 | behind the cast |
  | `distant` | far ridges, mist, tiny tree lines, distant buttes, collage sheets | 0.40–0.54 | behind the cast |
  | `mid` | main hills, tree lines, trunks, dunes, paper strips | 0.62–0.74 | behind the cast |
  | `ground` | ground band, grass, flowers, drifts, stones, wind lines | 0.86–0.94 | behind the cast |
  | `near` | torn silhouettes, grass clumps, canopy, edge trunks/clouds | 1.40–1.60 | in front of the cast |

  All seven sets (`paper`, `night`, `meadow`, `forest`, `sky`, `snow`, `desert`) have their own art
  in all six layers. `drawSetLayers(d, cam, 'back' | 'front')` applies each layer's own zoom and
  translation, so a camera move separates the depths instead of moving one background.

- **Data-driven depths** (`lib/assets.mjs`, `lib/scene/sets.js`). New environment records contain
  `layers` and `parallax`. The scene reads `parallax` from the environment asset and falls back to
  the set defaults, so a piece can make its own meadow deeper or flatter without code changes.
  Existing environment records without `layers`/`parallax` keep working with the defaults.

- **Richer props** (`lib/scene/props.js`, `lib/scene/shots.js`, `lib/direct.mjs`). Added four paper
  cutouts:
  - `bush` — overlapping leaf crowns, cool underside and bright berries.
  - `rock` — angular torn boulder with a lit facet and moss at the foot.
  - `mushroom` — curved stem, wide spotted cap and dark brim.
  - `reeds` — cattail stalks and bent leaves that sway slightly.

  They are selected from script words (`bush`/`shrub`/`fern`, `rock`/`stone`/`boulder`,
  `mushroom`/`toadstool`, `reeds`/`cattail`) and added to some set defaults (`bush`, `rock`,
  `mushroom`). Each set's `ALLOWED` list keeps props in a fitting place, and the four entries were
  created in `assets/props/`. The four props resolve by name like every older prop.

- **Docs** — `docs/SAR.md` describes the six-layer stack, the environment `parallax` field and the
  expanded prop list; `docs/AGENT.md` has the same prop list.

## New sample and full two-orientation render

`samples/paper-garden.txt` is an 8-beat, one-rabbit story: six script lines, with two long lines
split by the pipeline. It visits meadow, forest, snow, desert and sky and mentions a mushroom, rock,
flower, bush, reeds, stone, tree, cactus and light. It ran through the normal entry
point with local Piper voices:

```bash
node bin/sar.mjs -H -V --no-publish --tts piper --fresh --workers 6 \
  --name paper-garden samples/paper-garden.txt
```

| format | duration | frames | bytes | sha256 | text | review | QC |
|---|---|---|---|---|---|---|---|
| 9:16 — 1080×1920 | 36.500 s | 876 | 13,330,112 | `05993c344e9f33e7646e1b739db46c36917dc51c1e93b0dd67f3eb199b996b5a` | PASS | PASS | PASS 30/30, 0 warnings |
| 16:9 — 1920×1080 | 36.500 s | 876 | 13,535,582 | `f95239e6b28ef2e78140c11d3d808b2638356face7372028263ab0e601fa8824` | PASS | PASS | PASS 30/30, 0 warnings |

Both files are H.264 at 24 fps with AAC stereo 48 kHz. The pair took 340.0 s wall with 6 workers
(9:16 146.0 s, 16:9 143.0 s), with 24 new Piper takes, 92/92 words with espeak visemes, and 8 captions.
No film was rendered twice and no repair was needed.

Measured on the delivered files:

- **Playback**: both played to `ended` in headless Chromium at 36.50 s with `play()` resolved, no
  MediaError, 0 stalls, 0 waits and a monotonic clock.
- **Review**: cuts on the 8th grid within 1 frame; camera at 24 fps, puppets on 2s, springs active;
  92 words at 3.5 words/s or less; 0 dead beats; 3/3 story-arc rules; loudness −14.1 LUFS, true peak
  −1.5 dBFS, 0 black/flat stretches.
- **QC**: `cut-lead` 0.18–0.53 s, `audio-fit` every spoken word inside its shot, `set-agreement`
  every shot in its named place, `story-arc` down then up (low line 5, turn line 7), and `phonemes`
  PASS (no dialogue lines in this narration-only sample).
- **Visual check**: the 16:9 and 9:16 stills, storyboard, poster and playback frames show the six
  depths in every place — for example the snow set has a low sun and pale clouds, far ridges and
  tiny bare trees, bare mid trees, drifts and ground stalks, and a snow-bank near layer; the
  desert has far mesas, white distant buttes, dunes, stones and cacti; the forest has far crowns,
  mid trunks, ferns, edge trunks and a torn overhead canopy. The rabbit keeps the same design
  across meadow, forest, snow, desert and sky. The storyboard/stills show the red mushroom, stone,
  reeds, cactus and shrubs from the new prop library.

## Verification of the whole command set

- `node bin/sar.mjs selftest`: 10/10 sample scripts at Phase 4 time (including `paper-garden.txt`; 11/11 after the Phase 6 sample) and 4/4 Phase 3
  checks pass in about 3.6 s, exit 0.
- `node bin/sar.mjs --check --plan samples/paper-garden.txt`: 8 beats, 1 cast, 5 scenes, no errors.
- The sample was rendered fresh in both orientations through `bin/sar.mjs`; both `run.json` entries
  record `review: PASS`, `qc: PASS`, zero QC warnings, and the hashes above.

## Limits, stated honestly

- A set still needs art code for a brand-new visual language; its palette and layer depths are data.
- Layer plates are cached at half resolution (sky at one third) per set, seed and light step; they are
  not redrawn every frame, which keeps the depth cheap.
- The camera still warps the held frame by one affine transform at 24 fps; set layers follow that
  warp at their own depths on the held frame, and the near layer moves in front of the cast.
- New props are discovered from script words or a `--plan-file`; a story that never mentions them
  gets its set's default props.
