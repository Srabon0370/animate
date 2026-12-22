# TODO — mission status

The mission is complete. All six phases, the new-place film in both orientations, the cleanup pass
and the delivery links are done.

- Phase 1 (speed, draft, 60 s scripts) — [`PHASE1.md`](PHASE1.md)
- Phase 2 (animation and motion) — [`PHASE2.md`](PHASE2.md)
- Phase 3 (dialogue and voices) — [`PHASE3.md`](PHASE3.md)
- Phase 4 (environment depth) — [`PHASE4.md`](PHASE4.md)
- Phase 5 (compact result, `SAR doctor`, `SAR new`, docs) — [`PHASE5.md`](PHASE5.md)
- Phase 6 (new 64 s dialogue-heavy demo, both orientations, QC/playback) — [`PHASE6.md`](PHASE6.md)
- Seventh film (`samples/last-lighthouse.txt`, new `coast` set, `lighthouse` + `boat` props, both
  orientations) — [`SAR.md`](SAR.md), section "A seventh film".

The completion bar was met with fresh renders, not a claim:

- `samples/lantern-steps.txt`: 15 beats, 8 dialogue lines, 3 new speaking characters (Tobin the
  fox, Mira the girl, Pip the turtle), 6 scenes.
- `pieces/lantern-steps/renders/share-1920x1080.mp4` and `share-1080x1920.mp4`: 64.2917 s, 1543
  frames, H.264 High@4.0 limited-range `yuv420p` BT.709 + AAC-LC 48 kHz stereo, faststart; review
  PASS, QC 30/30 with 0 warnings, both played to `ended` in headless Chromium. The delivered files
  are the repaired outputs of a real scene-4 repair/splice run (`--repair 4`, 372.8 s): 25,584,638
  and 27,111,048 bytes. Chromium 159 with the Pixel 7 phone profile played the repaired files to
  `ended` over HTTP Range with a 32 s seek, 0 stalls, 0 waits, no MediaError and a successful
  resume; earlier full re-renders also passed at 4 Mbps / 80 ms with 0 stalls and 0 waits.
- `samples/last-lighthouse.txt`: 26 lines, 105.5 s, 2 speaking characters, 1 coast scene, both
  orientations (9:16 49.9 MB, 16:9 50.6 MB), each review PASS, QC 30/30, 0 warnings, text PASS,
  full browser playback to `ended`. The 16:9 film was rendered in a second run from cached takes.
- `renders/result.json` and `--json` return the compact result for every delivered film of a piece;
  `--json-full` keeps the old full payload. `SAR doctor` reports real dependency checks with fixes;
  `SAR new` scaffolds a valid project. Selftest plans all 12 sample scripts and runs the real
  Phase 3 checks.
- Delivery: `SAR share pieces/last-lighthouse` uploaded both films to gofile and printed a link for
  each (links expire after about 10 quiet days; the MP4s stay in `pieces/`).

## Cleanup done after the final render

- Removed 39 scratch renders under `pieces/` (phase, speed, draft, look-check and duplicate runs);
  kept the 10 delivered or documented pieces. `pieces/` went from 4.0 GB to 1.8 GB.
- Removed 23 stale environment records (`*-still-*`, `*-proof`, `*-warn-proof*`, `*-poster-check`,
  `*-qc-*`) from `assets/environments/`; 18 records remain for the sample scripts and demos.
- Removed the unused `.env` (keys of the hosted gallery that was removed earlier), the empty
  `plugins/animate/skills/pieces/` folder, the empty root `renders/` folder and two dead
  `.gitignore` entries.
- Removed the unused `playbackProbe` wrapper from `lib/playback.mjs`; the CLI probe is still
  `node scripts/sar-playback.mjs --probe <video>`.

## Optional future work (not required by the mission completion bar)

- **Delivery:** local outputs under `pieces/` and optional `gofile` upload via `SAR share` are the
  delivery paths. A GitHub Release uploader was not added because no release repo/token was
  configured for this mission; attach the MP4s with `gh release create` or another uploader if a
  release destination is wanted.
- **Voice/ASR:** install `faster-whisper` for ASR word boundaries (`SAR doctor` warns when absent);
  add more local Piper voices or a non-Piper TTS provider behind the same replaceable interface.
- **Art:** add new puppet kinds or sets in `lib/scene/` (data-only changes cover palette, props,
  layers, voices and asset records).
- **Playback matrix:** `docs/PLAYBACK.md` covers the encoder fix (full-range `yuvj420p` -> limited
  `yuv420p`), the phone-profile Chromium tests (Pixel 7, HTTP Range, 4 Mbps, and a 32 s seek on the
  repaired scene-4 outputs), the repair ffprobe fields and the limits.
  Physical phones, iOS Safari and Gecko H.264 were not executable in this VM (no phone attached;
  WebKit host libraries missing and root disabled; Playwright Firefox lacks an H.264 decoder here).
  Run the device checklist in `docs/PLAYBACK.md` on real hardware before a broad release. A
  720p/Main fallback and adaptive HLS/DASH are not built.

Known limits carried forward:

- Default review skips contact sheets to save time; run review with `--full-review` to draw them.
- Draft audio is the voice track only; the synthesized score is skipped.
- JPEG q95 + `veryfast` encoding gives SSIM 0.985 against the PNG + `slow` baseline.
- Camera warp moves the whole held frame by one affine transform; set parallax and captions follow
  that warp on the held frame; puppets animate on 2s, camera at 24 fps.
- Piper repeats the native voice model and bends rate instead of applying Edge's Hz pitch offset;
  rate and emotion still bend the local take, and each speaking character gets a different model
  when the installed set allows it.
- Lip sync uses phonemes/visemes inside word times, not waveform forced alignment.
- Edge TTS is free but online and unofficial; Piper is the local fallback and the reliable offline
  mode.
- Every place has six parallax layers (`sky`, `far`, `distant`, `mid`, `ground`, `near`); palette
  and layer depths live in the environment asset, and the prop library includes `bush`, `rock`,
  `mushroom` and `reeds`.
- Renders are CPU-bound; a 105 s film takes 6–8 minutes per orientation with 6 workers on this
  machine. Run long jobs detached and poll the log.
