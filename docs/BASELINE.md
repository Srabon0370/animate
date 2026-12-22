# Baseline — a 24.5 s film in both formats

Measured on 2026-12-13, before any Phase 1 speed change. The working tree is based on commit
`5e35165` plus the local SAR work; this run is the reference for the speed work.

- Machine: 4 vCPU, 8 GB RAM, Linux, no GPU.
- Node v24.22.1, ffmpeg `N-129501-g48f73e9288`, headless Chromium from Playwright.
- Sample: `samples/lantern-rabbit.txt` — 7 lines, one rabbit, two sets.
- Command:

```bash
node bin/sar.mjs -H -V --no-publish --fresh --name baseline-25 samples/lantern-rabbit.txt
```

`--fresh` forced a new narrator pass. Edge returned 25 takes for 7 lines (retries included). The
voice timeline is 24.45 s. Both films are 24.458 s.

## Time by stage

Analysis and narration run once for the pair. Frames, audio render, encode and QC run once per
format.

| stage | 9:16 | 16:9 | notes |
|---|---:|---:|---|
| analysis (parse, cast, direction, assets) | 0.14 s | 0.14 s | shared |
| narration (Edge takes + word timeline) | 22.00 s | 22.00 s | shared |
| frame export (PNG draws, 4 workers) | 94.2 s | 88.7 s | 587 frames |
| score render (audio.wav) | 3.4 s | 3.5 s | in the export step |
| encode (libx264 CRF 24, AAC) | 35.0 s | 34.7 s | one encode |
| QC (28 checks, full playback to `ended`) | 29.0 s | 29.9 s | |
| **format total** | **282.5 s** | **263.8 s** | |
| **run total** | **568.5 s** | | 9.5 min |

The measured stages sum to 183.8 s (9:16) and 179.0 s (16:9). The rest of each format total
(98.7 s and 84.8 s) is compose, build, text check, storyboard, poster and waiting for the review.

## Output

| format | bytes | sha256 | review | QC | playback |
|---|---:|---|---|---|---|
| 9:16 — 1080×1920 | 7,779,564 | `a61ea53d…` | PASS | PASS 28/28 | `ended` at 24.46 s, no MediaError, 0 stalls |
| 16:9 — 1920×1080 | 7,847,218 | `31e26831…` | PASS | PASS 28/28 | `ended` at 24.46 s, no MediaError, 0 stalls |

Audio: mean −17.4 dB, peak −1.5 dB, 0.0 s of silence. Captions: 7 cues in `captions.srt` and
`captions.vtt`.

## What the Phase 1 targets mean

- A full render of these two films 3× faster than 568.5 s = **under 189.5 s total**.
- `--draft` (540p, 12 fps, no QC) **under 30 s**.
- The frame export is the biggest measured stage (88.7–94.2 s per format). The encoder is second
  (34.7–35.0 s). Both formats draw the same 587 frames at the same 24 fps; only the viewport differs.

The 24-line cap is still in `lib/script.mjs`; it must go for 60 s scripts.
