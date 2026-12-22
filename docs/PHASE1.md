# Phase 1 — speed, draft mode, and 60 s scripts

Measured on 2026-12-13, after the Phase 1 changes, on the same 4 vCPU machine as
[`BASELINE.md`](BASELINE.md). The sample and the command are the same, so the numbers compare
directly:

```bash
node bin/sar.mjs -H -V --no-publish --fresh --name phase1 samples/lantern-rabbit.txt
```

`--fresh` forced a new narrator pass again. This run took 9.6 s for narration (Edge latency
varies; an earlier cold pass took 33.5 s).

## Time

| stage | baseline 9:16 | phase 1 9:16 | baseline 16:9 | phase 1 16:9 |
|---|---:|---:|---:|---:|
| analysis | 0.14 s | 0.1 s | 0.14 s | 0.1 s |
| narration (shared) | 22.0 s | 9.6 s | 22.0 s | 9.6 s |
| frame export | 94.2 s | 18.7 s | 88.7 s | 18.5 s |
| score render (audio.wav) | 3.4 s | 2.8 s | 3.5 s | 2.8 s |
| encode | 35.0 s | 7.3 s | 34.7 s | 7.5 s |
| QC (28 checks, full playback) | 29.0 s | 28.8 s | 29.9 s | 28.9 s |
| **format total** | **282.5 s** | **75.1 s** | **263.8 s** | **75.4 s** |
| **run total** | **568.5 s** | | | **160.3 s** |

**160.3 s / 568.5 s = 3.55× faster.** The target was under 189.5 s.

## What changed

- **Held frames on twos.** The paper-cut style already animates on twos. The exporter now draws
  frame `2k` and copies it to `2k+1` (except a cut on an odd frame, which is drawn). The frame
  count is unchanged at 24 fps; 293 frames are held.
- **JPEG q95 frames instead of PNG.** Capture is about 2× faster. The frame folder is cleared at
  the start of a full render, so frames from the other format can never survive into the new
  sequence.
- **Text check samples key frames.** First, middle and last frame of every shot plus every 72nd
  frame (was every 4th): 10 s → about 5 s, still catches a cropped or overlapping caption because
  a caption is complete on the last frame of its shot.
- **Review and QC run side by side.** Review checks all run, but the contact sheets are skipped by
  default (`--full-review` draws them). Its `review` check joins the QC record when it finishes.
- **Encode default is `veryfast`** (was `slow`), CRF 24 unchanged. `--encode` selects another preset.
- **`--draft`**: 540p at 12 fps, voice-only audio, no score render, no QC, no review, no storyboard.
- **24-line cap removed** from `lib/script.mjs`. A 30-line test script parses as 30 beats (91.5 s
  on the silent timeline); the old cap stopped at 24.

## Quality check

Both films are 24.458 s, 587 frames, 24 fps, 1080×1920 and 1920×1080.

| format | bytes | sha256 | review | QC | playback |
|---|---:|---|---|---|---|
| 9:16 | 9,284,200 | `4038ac2a…` | PASS | PASS 28/28 | `ended` at 24.46 s, no MediaError, 0 stalls |
| 16:9 | 9,298,155 | `4c4f4b6f…` | PASS | PASS 28/28 | `ended` at 24.46 s, no MediaError, 0 stalls |

- SSIM against the baseline film: 9:16 **0.9850**, 16:9 **0.9842** (all channels). The difference
  is JPEG q95 + `veryfast` compression; frame 300 of both formats was inspected and matches.
- A held pair (frames 10 and 11 of 16:9) has SSIM 0.9946; the baseline pair has 0.9936. The hold
  matches the old two-frame boil.
- Files grew from about 7.8 MB to 9.3 MB each.
- `SAR selftest`: 9/9 sample scripts pass both orientations.

## Draft mode

```bash
node bin/sar.mjs -H -V --draft --no-publish --name draft-both samples/lantern-rabbit.txt
```

Both orientations finished in **20.6 s** (540p, 12 fps, 24.42 s, voice-only, no QC/review).
One orientation alone took 16.2 s. Draft skips the score and the checks, so it is for timing,
staging and caption placement only.

## Limit

Cold narration is a network stage. Phase 1 measured 3.55× when narration took 9.6 s. A run with
33.5 s of narration and the previous text-check setting took 192.0 s (2.96×); the 72-frame text
check and `superfast` encoding both fix that case. If Edge is slow, `--encode superfast` or a cached
voice pass keeps the pair under the target.
