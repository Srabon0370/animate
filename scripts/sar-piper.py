#!/usr/bin/env python3
"""Install the local Piper fallback voice engine and a set of English voices.

    python3 scripts/sar-piper.py                 # venv + 6 voices (~400 MB)
    python3 scripts/sar-piper.py --voice en_US-amy-medium

Installs piper-tts into ~/.local/share/sar/piper-venv (no root) and downloads selected models
from rhasspy/piper-voices on Hugging Face into ~/.local/share/sar/piper/voices. After this,
`SAR --tts auto` uses Edge TTS when it works and falls back to these local voices when it does
not; `SAR --tts piper` stays fully offline. Models are licensed by their voice authors (see the
model card on Hugging Face); they are not committed to this repository.
"""
import argparse
import os
import subprocess
import sys
from pathlib import Path

BASE = Path.home() / ".local" / "share" / "sar"
VENV = BASE / "piper-venv"
VOICES = BASE / "piper" / "voices"
DEFAULT_VOICES = [
    "en_US-amy-medium",
    "en_US-lessac-medium",
    "en_US-ryan-high",
    "en_US-joe-medium",
    "en_GB-alan-medium",
    "en_GB-alba-medium",
]

def run(cmd):
    print("+", " ".join(str(c) for c in cmd), flush=True)
    subprocess.run(cmd, check=True)

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--voice", action="append", default=[], help="Piper voice name to download (repeatable)")
    args = ap.parse_args()
    voices = args.voice or DEFAULT_VOICES

    if not (VENV / "bin" / "python").exists():
        print(f"creating venv {VENV}")
        run([sys.executable, "-m", "venv", str(VENV)])
    py = VENV / "bin" / "python"
    print("installing piper-tts (local, no root)")
    run([str(py), "-m", "pip", "install", "-q", "--upgrade", "piper-tts"])

    VOICES.mkdir(parents=True, exist_ok=True)
    # download only what is missing; piper's downloader skips files that already exist
    have = {p.stem.replace(".onnx", "") for p in VOICES.glob("*.onnx")}
    missing = [v for v in voices if v not in have]
    if missing:
        run([str(py), "-m", "piper_tts.download_voices", *missing, "--download-dir", str(VOICES)])
    else:
        print("all requested voices already present")
    print(f"piper ready: {py.parent / 'piper'}  voices: {VOICES}")
    print("use: node bin/sar.mjs -H --tts piper story.txt   (or leave --tts auto for fallback)")

if __name__ == "__main__":
    main()
