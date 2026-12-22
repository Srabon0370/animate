# Phase 5 — result contract and tooling

Phase 5 is done: every render writes a compact machine-readable result, `SAR doctor` checks the real
dependencies and prints fixes, and `SAR new` scaffolds a ready-to-run project.

## Compact JSON result

`lib/result.mjs` builds a small result from every render and writes it to
`pieces/<name>/renders/result.json`. `renders/run.json` keeps the full record and also carries the
compact object under `result`.

Only the first format entry is shown; the real pair carries one 9:16 and one 16:9 entry.

```json
{
  "ok": true,
  "status": "ok",
  "kind": "render",
  "piece": "pieces/lantern-steps",
  "title": "The Lantern of Little Steps",
  "lines": 15,
  "cast": ["Tobin", "Mira", "Pip"],
  "duration": 64.292,
  "formats": [
    {
      "format": "16:9",
      "video": "pieces/lantern-steps/renders/share-1920x1080.mp4",
      "poster": "pieces/lantern-steps/renders/poster-1920x1080.jpg",
      "duration": 64.292,
      "bytes": 25011282,
      "sha256": "5b11f7eb03b50f9a3f80a2f7074420d894700c59feb41f98bd9526f4e39ee7cd",
      "text": "text: PASS (0 cut-off/overlap, 0 in the safe zone)",
      "review": "PASS",
      "qc": "PASS",
      "qcPassed": 30,
      "qcTotal": 30,
      "qcWarnings": 0,
      "qcFile": "pieces/lantern-steps/renders/qc-1920x1080.json",
      "cached": false,
      "download": null
    }
  ],
  "warnings": [],
  "tookMs": 603302,
  "resultFile": "pieces/lantern-steps/renders/result.json"
}
```

- `--json` prints this compact object on stdout and sends progress to stderr.
- `--json-full` prints the older full payload (plan, cast, scenes, timings) for callers that used it.
- On error, `--json` prints `{ "ok": false, "status": "error", "kind": "error", "error": "…" }`.
- `--json` for `--check`, `--plan`, `--stills`, `assets`, `doctor` and `new` prints that command's
  own object; those do not render a film and have no QC.
- `qcPassed`/`qcTotal` are read from the written QC file, so callers do not have to open it for the
  score. Paths in the compact result are repo-relative, ready to open from the repo root.
- Draft runs (`--draft`) write `qc: "skipped"`; cached runs keep `cached: true` and refresh
  `result.json` as the record of the last invocation. The original fresh pair took 773,489 ms; a
  cached `--json` check took 195 ms and a cached `--json-full` check 248 ms. The later encoder-fix
  rerender (`docs/PLAYBACK.md`) took 603,302 ms and is the current fresh record in `result.json`;
  the example shows its values.
- Verified on the real piece: `--json -H -V --no-publish` printed the compact object with both
  formats, 30/30 QC and zero warnings; `--json-full` printed the full payload (`ok, piece, title,
  lines, cast, scenes, plan, formats, warnings, timings, tookMs, resultFile`). `--json-full` did
  not initially set JSON mode (progress lines leaked into stdout); fixed before the final checks.

## `SAR doctor`

`lib/doctor.mjs` runs real checks, not just `package.json` reads. It sets the same toolchain
environment a render uses and tests:

| check | what it proves | fix printed when missing |
|---|---|---|
| `node` | Node 18 or newer is running | install Node.js 20 LTS |
| `ffmpeg`, `ffprobe` | both real binaries run | `python3 scripts/sar-browser-deps.py` or install ffmpeg |
| `npm:msedge-tts`, `npm:playwright` | both packages resolve | `npm ci` / `npm ci && npx playwright install chromium` |
| `chromium` | headless Chromium actually launches; reports its version | `npx playwright install chromium` + `python3 scripts/sar-browser-deps.py` |
| `fonts` | fontconfig file exists or system fonts list non-empty | `python3 scripts/sar-browser-deps.py` |
| `piper` | local Piper binary and voice models exist | `python3 scripts/sar-piper.py` |
| `phonemes` | espeak-ng helper returns real phonemes through `scripts/sar-phonemes.py` | `python3 scripts/sar-piper.py` (rules still work) |
| `asr` | optional faster-whisper import; otherwise word timing uses the estimate | `python3 -m pip install faster-whisper` (optional) |
| `assets` | library directories, JSON validity, counts and write access | fix permissions or run selftest to create studio defaults |
| `disk` | free workspace space | free space under `pieces/` |
| `python3` | Python runtime for setup scripts | install Python 3 if missing |

Exit code is 0 unless a required check fails. `SAR --json doctor` returns
`{ok, checks:[{id,status,detail,fix?}], problems, warnings}`. An optional warning (such as missing
faster-whisper or the baseline Edge package when Piper is installed) does not fail the check.

Measured in this workspace: Node v24.22.1, ffmpeg/ffprobe N-129501, headless Chromium 159.0.8154.6,
fontconfig present, 6 local Piper voices, espeak phonemes working, faster-whisper not installed
(optional warning; word timing uses the estimate), asset library valid, 14 GB free disk.

## `SAR new <name>`

`SAR new my-story` creates:

```text
projects/<name>/
  story.txt      valid front matter + a 7-line starter story
  project.json   name, title, script, style, bpm, format, voice, tts, commands
```

Options: `--title "My Title"`, `--format 16:9|9:16`, `--voice andrew|ryan|...`,
`--tts auto|edge|piper`, `--bpm <n>`, `--force` to overwrite an existing project folder. Existing
folders are never overwritten without `--force`. The generated story uses the same `tts` front
matter the parser now accepts (`lib/script.mjs`), so the saved config runs without extra flags.
`--json new` returns `{ok, name, title, project, story, config, format, voice, tts, next}`.

Scaffolding does not render and does not create assets; the first run creates the cast, props and
environments in `assets/` and reuses them later.

## Docs and checks

- Updated `docs/AGENT.md`, `AGENTS.md`, `README.md` and `docs/SAR.md` with the new commands, result
  shape, environment setup, troubleshooting and honest limits.
- Selftest now plans all 11 samples (including the Phase 6 demo) and runs the real Phase 3
  Piper/espeak/QC checks; `SAR doctor` verifies the toolchain before a render.
- Paths and assets remain plain JSON under `assets/`; `projects/` holds only user scaffolds.
