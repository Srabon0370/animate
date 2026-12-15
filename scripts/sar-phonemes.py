#!/usr/bin/env python3
"""Print IPA phonemes for a JSON list of words using Piper's bundled espeak-ng.

Reads a JSON array of words on stdin, writes a JSON array of IPA strings on stdout.
Exit 2 when piper-tts (and its espeak data) is not installed; lib/phonemes.mjs then uses its
built-in rule phonemizer, so lip sync never depends on Piper being present.
"""
import json
import sys

try:
    from piper_tts.phonemize_espeak import EspeakPhonemizer
except Exception:
    sys.exit(2)

def main():
    try:
        words = json.load(sys.stdin)
    except Exception:
        sys.exit(2)
    p = EspeakPhonemizer()
    out = []
    for w in words:
        try:
            res = p.phonemize("en-us", str(w))
            out.append("".join("".join(s) for s in res))
        except Exception:
            out.append("")
    print(json.dumps(out))

if __name__ == "__main__":
    main()
