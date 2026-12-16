# TODO — phases after Phase 4

Phase 1 (speed, draft, 60 s scripts) is done; see [`PHASE1.md`](PHASE1.md).
Phase 2 (animation and motion) is done; see [`PHASE2.md`](PHASE2.md).
Phase 3 (dialogue and voices) is done; see [`PHASE3.md`](PHASE3.md).
Phase 4 (environment depth) is done; see [`PHASE4.md`](PHASE4.md).

Remaining work, in order:

1. **Result and tooling** — compact JSON result, `SAR doctor`, `SAR new`, AGENTS.md update.
2. **Delivery and demo** — local/GitHub Release delivery, a new 60 s story with 3+ new characters
   and majority dialogue, final verification.

Known limits from earlier phases:

- Default review skips contact sheets to save time; run review with `--full-review` to draw them.
- Draft audio is the voice track only; the synthesized score is skipped.
- JPEG q95 + `veryfast` encoding gives SSIM 0.985 against the PNG + `slow` baseline.
- Phase 2 camera warp moves the whole held frame by one affine transform; set parallax and
  captions follow that warp on the held frame.
- Piper repeats the native voice model for pitch instead of applying Edge's Hz offset; rate and
  emotion still bend the local take, and each speaking character gets a different model when the
  installed set allows it.
- `SAR selftest` covers the Phase 3 surface: `--tts auto|edge|piper` parsing and validation, a
  real local Piper take, real espeak visemes through `scripts/sar-phonemes.py`, and both
  `dialogue-voices` and `phonemes` QC checks on good and broken input. It also plans all 10 samples,
  including the Phase 4 `paper-garden.txt` sample (about 3.6 s, no video render).
- Every place has six parallax layers (`sky`, `far`, `distant`, `mid`, `ground`, `near`); palette
  and layer depths live in the environment asset, and the prop library includes `bush`, `rock`,
  `mushroom` and `reeds`.
