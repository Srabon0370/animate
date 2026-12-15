# Phase 2 — animation and motion

Measured on 2026-12-13 on the same 4 vCPU machine as [`BASELINE.md`](BASELINE.md) and
[`PHASE1.md`](PHASE1.md). Command:

```bash
node bin/sar.mjs -H -V --no-publish --fresh --name phase2 samples/lantern-rabbit.txt
```

## Time

| stage | 9:16 | 16:9 |
|---|---:|---:|
| analysis | 0.1 s | 0.1 s |
| narration (shared) | 10.0 s | 10.0 s |
| frame export (293 draws + 293 camera holds) | 29.1 s | 27.1 s |
| score render (audio.wav) | 2.1 s | 2.4 s |
| encode | 7.3 s | 7.4 s |
| QC (28 checks, full playback) | 28.6 s | 28.6 s |
| **format total** | **84.5 s** | **83.8 s** |
| **run total** | **178.5 s** | |

**178.5 s / 568.5 s = 3.18× faster than the baseline.** Phase 1 was 160.3 s; the 18.2 s
increase pays for drawing the camera on every frame (the held frame is a warp, not a full redraw).

## Output

Both films are 24.458 s, 587 frames, 24 fps.

| format | resolution | bytes | sha256 | review | QC | playback |
|---|---|---:|---|---|---|---|
| 9:16 | 1080×1920 | 8,843,474 | `abc7a127…` | PASS | PASS 28/28 | `ended` at 24.46 s, no MediaError, 0 stalls |
| 16:9 | 1920×1080 | 8,857,857 | `0c402af4…` | PASS | PASS 28/28 | `ended` at 24.46 s, no MediaError, 0 stalls |

`SAR selftest`: 9/9 sample scripts pass both orientations. `--draft` in both formats: 19.0 s.

## Animation check

Review now prints and checks an `ANIMATION` block. On the sample, both formats report:

```
ANIMATION: camera moves on 574/586 frames at 24 fps; held pairs move 0.24/255 (16:9) and
0.27/255 (9:16) from camera only; springs: reach, rise; poses sampled 27
animation: PASS (camera 24 fps, puppets on 2s, springs active)
```

`animation:` joins the review summary and the QC `review` check. It fails if the camera is not
moving on at least 80% of frames, if the held frame does not move at all, or if a cast film has no
spring action.

## What changed

- **Camera at 24 fps, puppets on twos.** `CAM_T` is the real frame time; `TT` stays the 12 fps
  pose clock. `drawBeat` uses `CAM_T` for `shotCam`, so zoom and pan ease on every frame. The
  exporter draws frame `2k`, then warps that canvas to the odd camera position
  (`window.cameraWarp`) instead of redrawing puppets. A cut on an odd frame is still drawn whole.
- **Springs.** `springAt(t, freq, damp)` is a deterministic damped spring. Reach, point, wave,
  rise, fall, hug and look use it with overshoot; the values come from
  `assets/animations/<action>.json` (`spring.freq`, `spring.damp`).
- **Acting and listening.** A listener now gets `listen`: nod, lean toward the speaker, look at
  them and react with ears and arms. The action is chosen in `lib/scene/shots.js` when the speaker
  talks, reaches, points, waves, hugs or rises.
- **Idle life.** Idle shifts weight side to side, breathes, drifts its gaze, nods its head
  counter to the body, twitches an ear and sways tail and arms.
- **Weight and follow-through.** Walk/run have an onset ease, foot-contact squash, counter-swing
  arms, head bob, ear/tail lag and a forward lean. Hop has crouch anticipation and landing squash.
  Talk has two-hand gesture beats, head nods on speech and body bounce.
- **Emotion in the pose.** Sad, angry, excited, wonder, happy and soft add lean, head, arm and
  bob offsets on top of the action.
- **Asset data.** All 13 animation files carry spring/follow metadata; `listen.json` is new and is
  found by the existing asset scanner.

## Limits

- The held frame is one affine camera warp of the whole drawn frame. Set-layer parallax and the
  caption strip move with that warp instead of moving on their own layer for that single frame.
  The difference is sub-pixel on the sample; a cut on an odd frame is redrawn exactly.
- The animation check measures camera samples from the scene and held-pair motion from the
  encoded film. It does not judge whether an expression is “good”; the storyboard and stills stay
  the visual review.
- Lip sync is still word-level visemes (Phase 3).
- SSIM against the Phase 1 film is 0.981 (9:16) and 0.983 (16:9) because the poses and camera now
  move differently on purpose, not because of a new encode.
