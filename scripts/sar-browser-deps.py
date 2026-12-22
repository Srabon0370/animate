#!/usr/bin/env python3
"""Install the shared libraries Playwright's Chromium needs into a local sysroot (no root).

Downloads the .deb packages from the Ubuntu archive and extracts them into ~/.local/sar-sysroot.
lib/*.mjs then adds that directory to LD_LIBRARY_PATH when it renders.

    python3 scripts/sar-browser-deps.py
"""
import gzip
import os
import re
import subprocess
import sys
import urllib.request

MIRROR = "http://archive.ubuntu.com/ubuntu"
DISTS = ["noble", "noble-updates"]
COMPONENTS = ["main", "universe"]
DEST = os.path.expanduser("~/.local/sar-sysroot")
CACHE = os.path.expanduser("~/.cache/sar-debs")

ROOTS = [
    "libx11-6", "libxcomposite1", "libxdamage1", "libxext6", "libxfixes3", "libxrandr2",
    "libasound2t64", "libatk1.0-0t64", "libatk-bridge2.0-0t64", "libatspi2.0-0t64",
    "libdbus-1-3", "libgbm1", "libglib2.0-0t64", "libnspr4", "libnss3", "libxcb1", "libxkbcommon0",
    # text: this image ships without fontconfig or any font, so Chromium draws nothing
    "libfontconfig1", "libfreetype6", "fontconfig-config",
    "fonts-dejavu-core",
]

# a full static ffmpeg: review.mjs draws labels on its contact sheets with the drawtext filter
FFMPEG_URL = "https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-linux64-gpl.tar.xz"
BIN = os.path.expanduser("~/.local/sar-bin")

# handwriting fonts (SIL OFL) for the cut-paper captions: Ubuntu has no font packages for these
FONTS = {
    "Caveat[wght].ttf": "https://raw.githubusercontent.com/google/fonts/main/ofl/caveat/Caveat%5Bwght%5D.ttf",
    "PatrickHand-Regular.ttf": "https://raw.githubusercontent.com/google/fonts/main/ofl/patrickhand/PatrickHand-Regular.ttf",
}
# never replace the C runtime or compilers: only the GUI/media libraries above
SKIP = {"libc6", "libc6-dev", "libgcc-s1", "libstdc++6", "gcc-13-base", "gcc-14-base", "libgcc-13-dev"}


def fetch(url, timeout=120):
    req = urllib.request.Request(url, headers={"User-Agent": "sar-deps"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()


def load_index():
    index = {}
    for d in DISTS:
        for c in COMPONENTS:
            url = f"{MIRROR}/dists/{d}/{c}/binary-amd64/Packages.gz"
            try:
                data = gzip.decompress(fetch(url)).decode("utf8", "replace")
            except Exception as e:  # component/dist not present
                print(f"  skip {url}: {e}", file=sys.stderr)
                continue
            for stanza in data.split("\n\n"):
                fields = {}
                for line in stanza.split("\n"):
                    if line and not line.startswith(" "):
                        k, _, v = line.partition(": ")
                        fields[k] = v
                if "Package" in fields and "Filename" in fields:
                    index[fields["Package"]] = fields  # later dists win
    return index


def direct_deps(fields):
    out = []
    for part in fields.get("Depends", "").split(","):
        part = part.strip()
        if not part:
            continue
        first = part.split("|")[0].strip()
        name = re.split(r"[ (]", first)[0].split(":")[0]
        out.append(name)
    return out


def main():
    os.makedirs(DEST, exist_ok=True)
    os.makedirs(CACHE, exist_ok=True)
    print("reading the Ubuntu package index…")
    index = load_index()
    print(f"  {len(index)} packages indexed")

    queue, seen = list(ROOTS), set()
    installed = []
    while queue:
        name = queue.pop(0)
        if name in seen or name in SKIP:
            continue
        seen.add(name)
        fields = index.get(name)
        if not fields:
            print(f"  missing package: {name}", file=sys.stderr)
            continue
        queue.extend(direct_deps(fields))
        deb = os.path.join(CACHE, os.path.basename(fields["Filename"]))
        if not os.path.exists(deb):
            try:
                data = fetch(f"{MIRROR}/{fields['Filename']}")
            except Exception as e:
                print(f"  download failed {name}: {e}", file=sys.stderr)
                continue
            with open(deb, "wb") as f:
                f.write(data)
        r = subprocess.run(["dpkg-deb", "-x", deb, DEST], capture_output=True, text=True)
        if r.returncode != 0:
            print(f"  extract failed {name}: {r.stderr.strip()[:200]}", file=sys.stderr)
        else:
            installed.append(name)

    libdir = os.path.join(DEST, "usr/lib/x86_64-linux-gnu")
    if os.path.isdir(libdir) and not os.path.exists(os.path.join(DEST, "lib64")):
        os.symlink("usr/lib/x86_64-linux-gnu", os.path.join(DEST, "lib64"))

    # a fontconfig that only looks at the fonts we extracted (this image has none of its own)
    confdir = os.path.join(DEST, "etc/fonts")
    os.makedirs(confdir, exist_ok=True)
    with open(os.path.join(confdir, "fonts.conf"), "w") as f:
        f.write("""<?xml version="1.0"?>
<!DOCTYPE fontconfig SYSTEM "fonts.dtd">
<fontconfig>
  <dir>%s/usr/share/fonts</dir>
  <dir>~/.local/share/fonts</dir>
  <cachedir>~/.cache/sar-fontconfig</cachedir>
  <match target="pattern"><edit name="dpi" mode="assign"><double>96</double></edit></match>
  <alias><family>sans-serif</family><prefer><family>DejaVu Sans</family></prefer></alias>
  <alias><family>sans</family><prefer><family>DejaVu Sans</family></prefer></alias>
  <alias><family>serif</family><prefer><family>DejaVu Serif</family></prefer></alias>
  <alias><family>monospace</family><prefer><family>DejaVu Sans Mono</family></prefer></alias>
  <alias><family>cursive</family><prefer><family>Caveat</family></prefer></alias>
  <alias><family>fantasy</family><prefer><family>Patrick Hand</family></prefer></alias>
</fontconfig>
""" % DEST)

    install_fonts(confdir)
    install_ffmpeg()
    print(f"installed {len(installed)} packages into {DEST}")
    print(f"  LD_LIBRARY_PATH={libdir}")
    print(f"  FONTCONFIG_FILE={confdir}/fonts.conf")
    print(f"  ffmpeg: {BIN}/ffmpeg")


def install_fonts(confdir):
    fontdir = os.path.join(DEST, "usr/share/fonts/truetype/sar")
    os.makedirs(fontdir, exist_ok=True)
    for name, url in FONTS.items():
        out = os.path.join(fontdir, name)
        if os.path.exists(out):
            continue
        try:
            with open(out, "wb") as f:
                f.write(fetch(url))
            print(f"  font: {name}")
        except Exception as e:
            print(f"  font failed {name}: {e}", file=sys.stderr)


def install_ffmpeg():
    os.makedirs(BIN, exist_ok=True)
    if os.path.exists(os.path.join(BIN, "ffmpeg")) and os.path.exists(os.path.join(BIN, "ffprobe")):
        return
    tarball = os.path.join(CACHE, "ffmpeg-static.tar.xz")
    if not os.path.exists(tarball):
        print("downloading a static ffmpeg…")
        with open(tarball, "wb") as f:
            f.write(fetch(FFMPEG_URL, timeout=300))
    import tarfile
    with tarfile.open(tarball) as tf:
        for member in tf.getmembers():
            name = os.path.basename(member.name)
            if name in ("ffmpeg", "ffprobe") and member.isfile():
                src = tf.extractfile(member)
                out = os.path.join(BIN, name)
                with open(out, "wb") as f:
                    f.write(src.read())
                os.chmod(out, 0o755)


if __name__ == "__main__":
    main()
