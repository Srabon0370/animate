# Phone playback — what was tested, what was fixed, what is still open

## Scope: emulated phone profiles, not physical phones

This workspace is a Linux cloud VM with no phone attached (`adb` is absent) and no device-farm
account or credentials. A real iPhone or Android handset was **not** available for this test.
The completion bar for this task cannot be met literally in this VM; this report states exactly
what ran and what did not.

What ran:

- **Chromium 159.0.8154.6** with the Playwright **`Pixel 7`** device profile (412×915 viewport,
  DPR 2.625, touch, Chrome Android user agent) — the same Blink engine as Chrome on Android.
  Both films were served from a local **HTTP server with Range support** and played from the first
  frame to `ended`.
- The same Chromium build with the **`iPhone 13`** device profile (390×844, DPR 3, touch, iPhone
  Safari user agent) — probe only. This checks the phone viewport and user agent, **not** the
  iOS Safari engine or the iOS AVFoundation video decoder.
- `media` codec probing in Chromium (`canPlayType('video/mp4; codecs="avc1.640028, mp4a.40.2"')`
  returned `probably`).

What did not run:

- **Physical iPhone / Android hardware.** Not present.
- **iOS Safari / WebKit.** Playwright WebKit was downloaded, but it cannot launch in this VM:
  missing host libraries (`libgstreamer-1.0.so.0`, `libgtk-4.so.1`, `libgstbase-1.0.so.0`,
  `libgstpbutils-1.0.so.0`, …). Installing them needs root (`sudo npx playwright install-deps
  webkit`), which this VM forbids (`no new privileges`). On a Linux VM WebKitGTK/WPE also uses
  GStreamer, not iOS AVFoundation, so even then it is not a real iPhone test.
- **Firefox / Gecko.** Playwright Firefox 159 launched after local runtime libraries were placed in
  `/tmp/sar-libs`, but this build has no H.264 decoder on this host: `canPlayType` for
  `avc1.640028` and `avc1.640028, mp4a.40.2` returned `""` and loading the MP4 failed with
  `MediaError 4 (NS_ERROR_DOM_MEDIA_METADATA_ERR)`. That is a missing system decoder in this Linux
  Firefox build, not a finding about the MP4. Firefox on Android uses the platform decoder.

So the results below prove the files play in the Chrome/Blink engine under a phone profile and
network conditions. They do not prove playback on a real iPhone or a real Android phone. A
hardware check is still required before claiming universal phone support.

## Files tested and compatibility flags

Current files after the encoder fix and the scene-4 repair pass (see below):

| file | bytes | sha256 | video | audio |
|---|---:|---|---|---|
| `pieces/lantern-steps/renders/share-1920x1080.mp4` (= `repair-1920x1080.mp4`) | 25,584,638 | `52d7c98a2721c76201a3499144b29195e1d0b18bfe3f6c2963165db451cd02cc` | H.264 High@4.0 (`avc1`), 1920×1080, 24 fps, 1543 frames, 8-bit `yuv420p`, limited range (`tv`), BT.709 primaries/transfer/matrix | AAC-LC 48 kHz stereo ~192 kbps |
| `pieces/lantern-steps/renders/share-1080x1920.mp4` (= `repair-1080x1920.mp4`) | 27,111,048 | `a213e3c0f7d8d82abed4228f68352e715403ca2cafd29c35500dca39b4fb7a98` | H.264 High@4.0 (`avc1`), 1080×1920, 24 fps, 1543 frames, 8-bit `yuv420p`, limited range (`tv`), BT.709 primaries/transfer/matrix | AAC-LC 48 kHz stereo ~192 kbps |

Both files: `ftyp` at 0, `moov` at 32, `media data` (`mdat`) after it — faststart is on
(16:9: `free@45960 mdat@45968`; 9:16: `free@45968 mdat@45976`). MP4 brand
`isom` / `iso2` / `avc1` / `mp41`. No rotation metadata; the portrait film is a true 1080×1920
stream. Duration 64.291667 s, 24/1 fps, 1543 video frames. Average video bitrate ~3.2 Mbps.

Phone-relevant facts:

- 8-bit 4:2:0 limited-range H.264 is the format phones decode in hardware.
- H.264 High profile level 4.0 is supported by iPhone 4S and newer and by Android devices from
  about 2012 onward. The portrait 1080×1920 frame needs at least level 4.0 (8,160 macroblocks per
  frame; level 3.1 allows 3,600).
- AAC-LC stereo 48 kHz is the standard iOS/Android audio pair. No HE-AAC, AC-3 or Opus.
- The index is at the front, so a phone can start playing before the full file arrives, and HTTP
  Range requests work.
- Captions are drawn into the picture on paper strips; sidecar `captions.srt` and `captions.vtt`
  exist, but no separate soft subtitle track is muxed into the MP4.

## Results — Chromium phone profile

Command shape:

```bash
node scripts/sar-playback.mjs --full --browser chromium --device "Pixel 7" \
  --http --shots pieces/lantern-steps/renders/playback-phone \
  pieces/lantern-steps/renders/share-1920x1080.mp4 \
  pieces/lantern-steps/renders/share-1080x1920.mp4
```

| test | film | result | final time | stalls / waits | HTTP requests / Range | needed tap |
|---|---|---|---:|---|---|---|
| Pixel 7, HTTP, no throttle | 16:9 | played to `ended`, no MediaError, monotonic | 64.29 s | 0 / 0 | 2 / 1 | no |
| Pixel 7, HTTP, no throttle | 9:16 | played to `ended`, no MediaError, monotonic | 64.29 s | 0 / 0 | 2 / 1 | no |
| Pixel 7, HTTP, 4 Mbps down, 80 ms latency | 16:9 | played to `ended`, no MediaError, monotonic | 64.29 s | 0 / 0 | 2 / 1 | no |
| Pixel 7, HTTP, 4 Mbps down, 80 ms latency | 9:16 | played to `ended`, no MediaError, monotonic | 64.29 s | 0 / 0 | 2 / 1 | no |

The 4 Mbps test used Chromium CDP network emulation. At the measured ~3.1 Mbps video bitrate it
streamed with zero stalls and zero rebuffer waits in both orientations. `canPlayType` returned
`probably` for `avc1.640028` and `avc1.640028, mp4a.40.2`; the older bare `video/mp4` string
returned `maybe` as usual.

iPhone 13 profile probes in Chromium (not Safari engine) also resolved `play()`, reached
`readyState 4` and matched the intrinsic 1920×1080 and 1080×1920 sizes. Those no-seek runs used
the encoder-fixed full re-render files before the scene-repair pass (hashes `5b11f7eb…e7cd` and
`c613eabd…75f5`); the current repaired pair was tested with the seek command below.

The playback run saved mid-frame screenshots in
`pieces/lantern-steps/renders/playback-phone/`; the inspected frames show complete captions and
correct fill in the phone viewport for both landscape and portrait films.

## Defect found and fixed

The Phase 6 files were probe-clean (`ffprobe` showed H.264 High@4.0 + AAC-LC + faststart) but had
one real mobile-compatibility risk: the video pixel format was **`yuvj420p`**, full-range
(`color_range=pc`, matrix `bt470bg`, no transfer/primaries tags). That came from feeding full-range
JPEG frames to x264 with only `-pix_fmt yuv420p`; ffmpeg kept full range. Full-range H.264 has a
history of failing in some Android/QuickTime decoders, and unlabelled color matrices can shift
colors on phones.

Fix in `plugins/animate/skills/animate/tools/export.mjs` (and the repair encoders in
`lib/repair.mjs`):

- convert frames to limited range with `scale=in_range=full:out_range=tv,format=yuv420p`;
- encode explicit `-profile:v high -level:v 4.0`, `-pix_fmt yuv420p`, `-color_range tv`, BT.709
  `-colorspace`, `-color_primaries`, `-color_trc`;
- use a 2 s GOP (`-g fps*2`) for faster seeking and recovery;
- keep AAC-LC 48 kHz stereo 192 kbps and `+faststart`;
- add `tools/export.mjs` to the cache fingerprint so an encoder change re-renders instead of
  returning a cached old file.

The encoder change triggered a re-render of `lantern-steps` in both orientations (voices reused;
voice timeline 64.27 s). The rerender took **603.3 s** wall with 6 workers:

| format | frames | encode | QC | total | bytes | sha256 |
|---|---:|---:|---:|---:|---:|---|
| 9:16 | 130.2 s | 23.1 s | 71.7 s | 311.4 s | 24,741,146 | `c613eabd…75f5` |
| 16:9 | 121.2 s | 24.7 s | 72.5 s | 288.2 s | 25,011,282 | `5b11f7eb…e7cd` |

Both passed text check (0 cut-off/overlap), review PASS, QC **30/30** with 0 warnings and played to
`ended` in QC headless Chromium. New files are ~6–8% smaller. The poster and storyboard were viewed
again; colors and captions remain correct.

## Repair-path verification (scene 4, both orientations)

The encoder fix was also exercised through the real scene-repair/splice path, not only the full
renderer. Scene 4 (`desert`, frames 1008..1121, 4.75 s) of `lantern-steps` was forced to re-render
in both orientations from the cached piece:

```bash
node bin/sar.mjs -H -V --repair 4 --no-publish --workers 6 \
  --name lantern-steps samples/lantern-steps.txt
```

The repair run took **372.8 s**. Each orientation drew 114 frames, encoded the 4.75 s segment with
the phone flags in `lib/repair.mjs`, and spliced it into the delivered film:

| format | scene frames | frame draw | segment encode | splice | QC | review | output |
|---|---:|---:|---:|---:|---|---|---|
| 9:16 | 1008..1121 | 20.6 s | 6.9 s | 53.5 s | PASS 30/30, 0 warnings | PASS | `repair-1080x1920.mp4` = `share-1080x1920.mp4` |
| 16:9 | 1008..1121 | 15.2 s | 5.9 s | 53.0 s | PASS 30/30, 0 warnings | PASS | `repair-1920x1080.mp4` = `share-1920x1080.mp4` |

Both QC files record `repaired: "scene 4 (desert) frames 1008..1121"`; `result.json` records
`cached: false`, `qcFix: "scenes re-rendered: 4"` and `review: "PASS"` for both formats.
`repair-*.mp4` and `share-*.mp4` are byte-identical (same sha256 in the table above), so the
delivered files are the repaired outputs. The full re-render files they replaced had sha256
`5b11f7eb…e7cd` (16:9) and `c613eabd…75f5` (9:16).

A bug was found and fixed while exercising this path: `index.html` bakes in only the format it was
last composed for (`const FORMATS = { '<format>': [W, H] }`), so a cached `--repair 4` on 9:16
rendered 16:9 frames into the wrong folder and failed with "no frame 1008 ... did the range render
fail?". `bin/sar.mjs` now calls `compose` + `build` for the requested orientation before drawing
the repair frames, so `--repair <n>` works on either orientation from cache. The repair branch
also clears `entry.cached` after a splice so `result.json` does not report a repaired film as
cached.

Observed `ffprobe` on the repaired files:

```text
repair-1920x1080.mp4
  video: h264, High, level 40, avc1, 1920x1080, yuv420p, color_range=tv,
         color_space=bt709, color_transfer=bt709, color_primaries=bt709, 24/1, 1543 frames
  audio: aac, LC, 48000 Hz, 2 channels, stereo, ~192 kbps
  atoms: ftyp@0 moov@32 free@45960 mdat@45968   (faststart)
  format: duration=64.291667, size=25584638

repair-1080x1920.mp4
  video: h264, High, level 40, avc1, 1080x1920, yuv420p, color_range=tv,
         color_space=bt709, color_transfer=bt709, color_primaries=bt709, 24/1, 1543 frames
  audio: aac, LC, 48000 Hz, 2 channels, stereo, ~192 kbps
  atoms: ftyp@0 moov@32 free@45968 mdat@45976   (faststart)
  format: duration=64.291667, size=27111048
```

Pixel 7 mobile-profile playback over local HTTP with Range support and a mid-file seek:

```bash
node scripts/sar-playback.mjs --full --browser chromium --device "Pixel 7" \
  --http --seek 32 --shots pieces/lantern-steps/renders/playback-repaired \
  pieces/lantern-steps/renders/repair-1920x1080.mp4 \
  pieces/lantern-steps/renders/repair-1080x1920.mp4
```

| repaired file | ended | final time | MediaError | stalls / waits | HTTP requests / Range / HEAD | seek 32 s: landed / resumed | seek events / waiting after seek | result |
|---|---|---:|---|---:|---|---|---|
| `repair-1920x1080.mp4` | yes | 64.291667 s | none | 0 / 0 | 3 / 2 / 0 | 32.002 s / 32.892 s | 1 seeking, 1 seeked / 0 | `ok: true`, exit 0 |
| `repair-1080x1920.mp4` | yes | 64.291667 s | none | 0 / 0 | 3 / 2 / 0 | 32.005 s / 32.962 s | 1 seeking, 1 seeked / 0 | `ok: true`, exit 0 |

Both rows also reported `playResolved: true`, `monotonic: true`, `pageErrors: []`,
`neededClick: false`, `seek.done: true`, `seek.stallsAfterSeek: 0`, `seek.seekMs` 154 ms (16:9)
and 222 ms (9:16), and `seek.resumeMs` 1085 ms and 1219 ms. The harness pauses, moves
`currentTime` to 32 s, resumes on `seeked`, and records `waiting`/`stalled` events; no waiting or
stalled event occurred. The process printed `ALL FILMS PLAYED TO COMPLETION` and exited 0.
Screenshots are in `pieces/lantern-steps/renders/playback-repaired/`.

Audio/splice note: the audio stream is remuxed with `-c:a copy`. In the repaired files the audio
stream has 3014 AAC packets / 64.277333 s versus 3015 packets / 64.283333 s before the repair. For
16:9 the first 3014 AAC packets are bit-identical to the pre-repair file (decoded PCM 0–5 s
matches exactly, MD5 `2c25e892dcfabfaea4ee99b154e6c790`); the missing tail packet makes the full
decoded PCM 1,152 bytes (288 stereo samples, about 6 ms) shorter at the very end only. Video stays
1543 frames / 64.291667 s; QC `audio-fit` passes and playback reaches `ended`, so start and
mid-film lip sync are preserved, but the last ~6 ms of audio tail is trimmed by the splice.

## Compatibility limits that remain

- **No real-phone proof yet.** iOS Safari/iOS AVFoundation, Safari on macOS, Android Chrome on a
  handset, Samsung Internet and Firefox on Android are unverified by execution. Format analysis
  says the files use the standard compatible pair, but format analysis is not a device test.
- **Old or low-end devices.** High@4.0 is normal for modern phones, but very old devices that cap
  at Baseline/Main level 3.1, or devices with weak 1080p portrait decoders, may refuse the 1080p
  file. A 720p / Main-profile fallback encode is not built into SAR yet.
- **Slow networks.** 4 Mbps / 80 ms passed. A 2 Mbps link is below the ~3.1 Mbps average bitrate and
  would likely stall; no adaptive HLS/DASH ladder exists. Files are progressive MP4 only.
- **Audio path.** Tests play muted, as phone autoplay rules require for unattended playback. Sound
  needs a user tap on a real phone; this was not listened to on hardware. The mix measures
  −14.5 LUFS integrated, −1.5 dBFS true peak.
- **Safari's polite playback rules.** `playsinline` and `muted` are present in the test page. On a
  real iPhone, fullscreen takeover depends on page markup/app; that is outside the MP4 itself.
- **Sharing apps.** Sending the MP4 through chat apps that re-compress or transcode can change
  compatibility; share `share-*.mp4` directly or host it with HTTP Range support.
- **No soft subtitle track, no HLS/DASH, no DRM.**

## How to finish the real-phone check

1. Put both MP4s on a phone:
   - copy `pieces/lantern-steps/renders/share-1920x1080.mp4` and `share-1080x1920.mp4` to the
     device, or serve them over HTTPS with Range support (any static file server);
   - send the original files unchanged.
2. On **iPhone Safari** and **Android Chrome**, open each file and check:
   - playback starts within a second or two and runs to 64.3 s;
   - tap the video to start with sound; sound is audible and lip sync looks right;
   - scrub to the middle and near the end; both orientations fill the screen correctly (portrait
     1080×1920 is upright, not rotated);
   - captions stay readable and inside the safe area;
   - after seeking, playback continues without a stuck frame.
3. Optional engine checks on a machine with root and browsers installed:

```bash
npx playwright install firefox webkit
sudo npx playwright install-deps firefox webkit
node scripts/sar-playback.mjs --full --browser webkit --device "iPhone 13" --http \
  pieces/lantern-steps/renders/share-1080x1920.mp4 --expect 1080x1920
node scripts/sar-playback.mjs --full --browser firefox --mobile --http \
  pieces/lantern-steps/renders/share-1920x1080.mp4 --expect 1920x1080
```

On macOS, Playwright WebKit is closer to Safari than Linux WebKitGTK/WPE, but still not iOS
hardware. Record the device model, OS version, browser version and result before calling the
playback matrix complete.

## New playback tool options

`scripts/sar-playback.mjs` keeps the old QC behavior when called with no new flags. It now also
accepts:

```text
--browser chromium|firefox|webkit     engine (default chromium; QC unchanged)
--device "Pixel 7"|"iPhone 13"        Playwright device profile
--mobile                              default phone profile for the engine
--http                                serve from a local Range-enabled HTTP server
--throttle <kbps>                     Chromium network throttle (e.g. 4000)
--latency <ms>                        throttle latency (default 80)
--seek <seconds>                      pause, seek to this time, resume on `seeked`, then finish
```

With `--seek`, the harness records `seek` fields (`requested`, `before`, `landedAt`, `resumedAt`,
`done`, `seekingEvents`, `seekedEvents`, `waitingAfterSeek`, `stallsAfterSeek`, `seekMs`,
`resumeMs`). Result JSON gains `browser`, `browserVersion`, `device`, `http`, `httpStats`,
`throttleKbps`, `neededClick`, `canPlay` and (when requested) `seek` fields. `ok` now also
requires `waits === 0` and, when `--seek` is given, a completed seek that lands within 2 s of the
target and resumes; exit codes are unchanged.
