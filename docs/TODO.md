# TODO — phases after Phase 1

Phase 1 (speed, draft, 60 s scripts) is done; see [`PHASE1.md`](PHASE1.md).

Remaining work, in order:

1. **Animation and motion** — easing, springs, idle life, acting, paper feel; camera at 24 fps
   while puppets stay on twos.
2. **Dialogue and voices** — distinct per-character voices, offline Piper fallback, phoneme
   lip sync, dialogue QC.
3. **Environment depth** — 5–7 parallax layers per set, data-driven sets, richer props.
4. **Result and tooling** — compact JSON result, `SAR doctor`, `SAR new`, AGENTS.md update.
5. **Delivery and demo** — local/GitHub Release delivery, a new 60 s story with 3+ new characters
   and majority dialogue, final verification.

Known limits from Phase 1:

- Default review skips contact sheets to save time; run review with `--full-review` to draw them.
- Draft audio is the voice track only; the synthesized score is skipped.
- JPEG q95 + `veryfast` encoding gives SSIM 0.985 against the PNG + `slow` baseline.
