# Phase 3 — dialogue and voices

Measured on 2026-12-15 on the same 4 vCPU machine as [`BASELINE.md`](BASELINE.md),
[`PHASE1.md`](PHASE1.md) and [`PHASE2.md`](PHASE2.md).

## Setup used for the measured run

Piper is optional for Edge runs and required for `--tts piper` / offline fallback:

```bash
python3 scripts/sar-piper.py
```

This created `~/.local/share/sar/piper-venv`, installed `piper-tts 1.9.1`, and downloaded six
English voices into `~/.local/share/sar/piper/voices`:
`en_US-amy-medium`, `en_US-lessac-medium`, `en_US-ryan-high`, `en_US-joe-medium`,
`en_GB-alan-medium`, `en_GB-alba-medium`. The models are local files, not committed.

`espeak-ng` phonemization comes from the same Piper venv (`scripts/sar-phonemes.py`). Without
Piper, `lib/phonemes.mjs` uses its built-in rule phonemizer; that fallback was tested separately and
covered all 52 words.

## Full sample run, both orientations, offline Piper

```bash
node bin/sar.mjs -H -V --tts piper --no-publish --fresh --name phase3 samples/lantern-rabbit.txt
```

`samples/lantern-rabbit.txt`: 7 lines, 52 words, 2 dialogue lines. Piper spoke all 7 lines; the
narrator used `en_US-ryan-high` and the rabbit used `en_US-lessac-medium` on both of its lines.

| format | duration | frames | bytes | sha256 | review | QC |
|---|---:|---:|---:|---|---|---|
| 9:16 — 1080×1920 | 23.708 s | 569 | 8,527,743 | `9fbd1fa6…` | PASS | PASS 30/30 |
| 16:9 — 1920×1080 | 23.708 s | 569 | 8,606,235 | `d9d59130…` | PASS | PASS 30/30 |

The pair took **201.8 s**. 9:16 format total 83.8 s, 16:9 85.7 s; shared narration 32.1 s,
frames 28.4 / 28.8 s, encode 6.9 / 7.8 s, QC 27.9 / 27.8 s.

Both films:
- review PASS: cuts on grid, animation PASS (camera 24 fps, 556/558 of 568 camera samples move,
  held pairs 0.27/0.24 of 255), narration density PASS (52 words, no overlaps), word hits PASS.
- QC 30/30 PASS, no warnings. Audio: AAC 48 kHz stereo, mean −17.6 dB, peak −1.5 dB, 0.0 s silence.
- playback PASS to `ended` at 23.71 s.
- downloaded audio is non-silent and the two dialogue lines carry word times (2/2).

New Phase 3 checks:
- `dialogue-voices` PASS: `1 speaker(s), 1 distinct voice(s); narrator en-US-AndrewNeural`. The
  actual source voices in `voice/script.json` are `piper:en_US-lessac-medium` for both rabbit
  lines and `piper:en_US-ryan-high` for narration.
- `phonemes` PASS: `2/2 dialogue lines carry phoneme visemes (8/8 words, source espeak)`.
- `lip-sync` PASS: `2/2 dialogue lines carry word times`.

## Distinct voices and auto fallback

Edge and Piper both resolve speaking voices per character:

- `narrate` keeps one voice per character, and if two speaking characters would share a voice (or a
  speaker would sound like the narrator), the later speaker gets a deterministic unused voice from
  the pool. Piper maps each Edge voice to one fixed local model, so a character keeps the same
  model on every line.
- `--tts auto` (default, or `SAR_TTS=auto`) tries Edge first and falls back to a local Piper voice
  when Edge fails. `--tts edge` stays online-only; `--tts piper` stays fully offline.
- The auto fallback path was measured on a fresh 3-line run with an invalid Edge narrator name:

```bash
node bin/sar.mjs -H --tts auto --voice en-US-NoSuchNeural --no-publish --fresh --name ph3fallback samples/paper.txt
```

Log: `narrator: en-US-NoSuchNeural, 3 new takes, 3 lines on local Piper (2 fallback)`; all three
lines were synthesized by Piper (`piper:en_US-amy-medium`), voice 10.55 s, review PASS, QC 29/30
with the expected `cast-continuity` warning because `paper.txt` has no cast. The run took 55.3 s.
A separate auto `--stills` run on `samples/fox-and-star.txt` kept the Edge narrators/characters
(Andrew / Aria / Ryan) and used one Piper fallback take when Edge dropped a line.

## Phoneme lip sync

- `tools/voice.mjs` still lays out takes and word times. `lib/render.mjs makeVoice` then calls
  `lib/phonemes.mjs enrichVoice`, which adds `ph: ["TH","AH"]`-style visemes to every word in
  `voice.json` and records `{ source, words, total, lines }`.
- With Piper installed, `scripts/sar-phonemes.py` runs Piper's bundled espeak-ng (`en-us`) per word
  and maps IPA to viseme classes. Without Piper, `lib/phonemes.mjs` uses a rule phonemizer and a
  small irregular-word dictionary; measured on the same sample: 52/52 words, source `rules`.
- `lib/scene/rig.js` replaces the old per-word vowel guess with per-phoneme mouth shapes: M/B/P
  close, F/V narrow, rounded O/U/W, wide A/E/I, etc. The viseme index is chosen from `TT` inside
  the word's `[t0, t1]` span. The viseme shapes are also used for the bird beak (`p.mouth.o`).
- Only the speaker moves its mouth. Listeners and non-speaking characters keep their mouth closed
  and react with face and body instead of lip-syncing to the narrator.

## Dialogue QC

`lib/qc.mjs` now has two new checks (28 → 30 total):

| check | pass condition | sample detail |
|---|---|---|
| `dialogue-voices` | every speaking character has a voice, keeps one voice across its lines, and no two speakers share a voice; a missing, changing or shared voice **fails**; a speaker equal to the narrator warns | `1 speaker(s), 1 distinct voice(s); narrator en-US-AndrewNeural` |
| `phonemes` | at least 90% of words in every dialogue line carry `ph` visemes; a dialogue film with missing visemes fails | `2/2 dialogue lines carry phoneme visemes (8/8 words, source espeak)` |

The review summary parser now also carries the `narration:` line, so a narration density failure
is visible to review/QC instead of being dropped from the summary. During this phase, the first
Piper run failed narration density on two short dialogue lines; the local narrator now computes
the length-scale needed for the target words/s in one step, and the final run passes density.

## Automatic repair and limits

- Piper fallback is per line: a transient Edge failure can leave one line with the local
  voice while the rest are Edge. When the whole endpoint is down, all lines fall back consistently.
- Piper has no Edge-style Hz pitch offset; emotion and character pacing still change rate, and
  voice identity comes from the model mapping. With fewer installed models than speakers, some
  Piper speakers can share a model and `dialogue-voices` fails; install more models with
  `scripts/sar-piper.py --voice <model>`.
- Phoneme timing inside a word is spread evenly because espeak gives no per-phoneme timestamps.
  Lip sync follows phonemes, not the audio waveform. This is still not waveform-accurate.
- Word times still come from faster-whisper when installed, otherwise the letter-based estimate;
  phoneme visemes are added regardless.
- `voice/` contains `.wav` files for Piper lines and `.mp3` files for Edge lines. The cache is
  keyed by engine, voice, rate, pitch and text, so switching `--tts` does not reuse the wrong take.

## Files changed

- `lib/narrate.mjs` — distinct speaking voices, Piper engine, auto fallback, per-engine cache,
  adaptive Piper length-scale for narration density.
- `lib/phonemes.mjs` (new) — IPA/rule visemes, `enrichVoice`.
- `lib/render.mjs` — makeVoice enrichment; review summary includes `narration:`.
- `lib/scene/rig.js` — phoneme viseme mouth shapes; speaker-only mouth animation.
- `lib/qc.mjs` — `dialogue-voices`, `phonemes`; exported `dialogueChecks` for selftest.
- `plugins/animate/skills/animate/tools/voice.mjs` — carries voice/speaker/engine into `voice.json`.
- `bin/sar.mjs` — `--tts`, voice/default logs, cache key includes TTS mode; selftest covers the
  Phase 3 CLI, real Piper take, real espeak visemes and good/broken QC fixtures.
- `scripts/sar-piper.py`, `scripts/sar-phonemes.py` (new), `package.json` script.
- `docs/SAR.md`, `docs/TODO.md`, `AGENTS.md`, this file.

## Selftest coverage

`node bin/sar.mjs selftest` now runs the 10 sample plans and 4 real Phase 3 checks in about 3.6 s
(no video is rendered; temp takes are removed):

| selftest row | real path exercised | pass condition |
|---|---|---|
| `phase3 cli --tts` | `parseArgs` and `normalizeTts` from this `bin/sar.mjs` | `--tts auto`, `edge` and `piper` parse and validate; `--tts bogus` is rejected |
| `phase3 piper fallback` | `lib/narrate.mjs narrate({ tts: 'piper', force: true })` with the installed local Piper binary and models | a real `piper:<model>` take is written as a RIFF/WAVE file > 4 KB; if Piper is missing the row explicitly fails with the `scripts/sar-piper.py` message and selftest exits 1 |
| `phase3 phonemes` | `lib/phonemes.mjs enrichVoice` and `scripts/sar-phonemes.py` (espeak-ng) | `The night shines.` gets 3/3 words with valid `LIP_SHAPES`, source `espeak` (e.g. night `N-AY-T`); fails if the helper or espeak source is missing |
| `phase3 qc dialogue` | exported `dialogueChecks` from `lib/qc.mjs`, also called by `runQC` | good fixture: `dialogue-voices=pass`, `phonemes=pass`; broken fixture (shared voice, missing `ph`): both `fail` |

## Verification summary

- `node bin/sar.mjs selftest`: 10/10 sample scripts at Phase 3 time, 11/11 after the Phase 6 sample was added, and 4/4 Phase 3 checks pass (~4 s), exit 0;
  with `SAR_PIPER_BIN=/nonexistent` the Piper row explicitly fails and selftest exits 1; `--tts bogus`
  exits 1 with `unknown --tts mode` from the real CLI path.
- Fresh `-H -V --tts piper` sample: both formats 30/30 QC, review PASS, runtime 201.8 s; both QC
  reports re-run after the selftest changes and still PASS 30/30.
- Auto fallback forced-path run: all-Piper 3-line film, review PASS, QC 29/30 (expected no-cast
  warning), 55.3 s.
- Rule phonemizer without Piper: 52/52 words, source `rules`.
- `python3 scripts/sar-piper.py`: venv, six voices present, `piper ready`.
- Visual check: stills of `samples/fox-and-star.txt` drawn with the new phoneme mouth code; images
  inspected, no layout or caption regression.
