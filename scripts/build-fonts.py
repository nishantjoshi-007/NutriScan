#!/usr/bin/env python3
"""Build the static TTFs in assets/fonts/ (decision D-048). Expo SDK 57 cannot load variable fonts.

One-time setup (any directory outside the repo is fine):
    python3 -m venv .fontsvenv && .fontsvenv/bin/pip install fonttools brotli

Download the upstream sources by hand (this script never touches the network):
    mkdir fonts-src && cd fonts-src
    B=https://raw.githubusercontent.com/google/fonts/main/ofl
    curl -fLO "$B/bricolagegrotesque/BricolageGrotesque%5Bopsz,wdth,wght%5D.ttf"
    curl -fLO "$B/figtree/Figtree%5Bwght%5D.ttf"
    curl -fLO "$B/notosansgujarati/NotoSansGujarati%5Bwdth,wght%5D.ttf"
    curl -fL "$B/bricolagegrotesque/OFL.txt" -o OFL-Bricolage.txt
    curl -fL "$B/figtree/OFL.txt" -o OFL-Figtree.txt
    curl -fL "$B/notosansgujarati/OFL.txt" -o OFL-NotoSansGujarati.txt
(curl keeps %5B / %5D literally in the saved file name; rename to the [..] names below.)

Run (from the repo root):
    .fontsvenv/bin/python -I scripts/build-fonts.py --src fonts-src --out assets/fonts
"""

import argparse
import shutil
import sys
from pathlib import Path

from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

WEIGHT_NAMES = {400: "Regular", 600: "SemiBold", 700: "Bold", 800: "ExtraBold"}

# (source file, licence file, output family, pinned non-weight axes, weights)
JOBS = [
    ("BricolageGrotesque[opsz,wdth,wght].ttf", "OFL-Bricolage.txt", "BricolageDisplay",
     {"opsz": 96, "wdth": 100}, [700, 800]),
    ("BricolageGrotesque[opsz,wdth,wght].ttf", "OFL-Bricolage.txt", "BricolageText",
     {"opsz": 16, "wdth": 100}, [600, 700, 800]),
    ("Figtree[wght].ttf", "OFL-Figtree.txt", "Figtree", {}, [400, 600, 700]),
    ("NotoSansGujarati[wdth,wght].ttf", "OFL-NotoSansGujarati.txt", "NotoSansGujarati",
     {"wdth": 100}, [400, 600, 700]),
]


def set_names(font: TTFont, family: str, weight: int) -> None:
    sub = WEIGHT_NAMES[weight]
    ribbi = sub in ("Regular", "Bold")
    full = f"{family} {sub}"
    values = {
        1: family if ribbi else full,  # legacy family: RIBBI keeps the plain family
        2: sub if ribbi else "Regular",
        3: f"{family}-{sub};build-fonts",
        4: full,
        6: f"{family}-{sub}",
        16: family,
        17: sub,
    }
    name = font["name"]
    for nid in (21, 22, 25):  # WWS / variations PostScript prefix: stale after instancing
        name.removeNames(nameID=nid)
    for nid, text in values.items():
        name.removeNames(nameID=nid)
        name.setName(text, nid, 3, 1, 0x409)
        name.setName(text, nid, 1, 0, 0)
    os2, head = font["OS/2"], font["head"]
    os2.usWeightClass = weight
    bold = sub == "Bold"
    sel = os2.fsSelection & ~(0x01 | 0x20 | 0x40)  # clear italic, bold, regular
    os2.fsSelection = sel | (0x20 if bold else 0) | (0x40 if sub == "Regular" else 0)
    head.macStyle = (head.macStyle & ~0x03) | (0x01 if bold else 0)
    if "STAT" in font:  # axis tables describe a variable font that no longer exists
        del font["STAT"]


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--src", required=True, type=Path, help="dir with the downloaded fonts and OFL files")
    ap.add_argument("--out", required=True, type=Path, help="output dir, e.g. assets/fonts")
    args = ap.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)

    written = []
    for src_name, _licence, family, pins, weights in JOBS:
        src = args.src / src_name
        if not src.is_file():
            sys.exit(f"missing source font: {src}")
        for weight in weights:
            font = TTFont(src)
            font = instancer.instantiateVariableFont(font, {**pins, "wght": weight})
            set_names(font, family, weight)
            path = args.out / f"{family}-{WEIGHT_NAMES[weight]}.ttf"
            font.save(path)
            written.append(path)

    for licence in sorted({j[1] for j in JOBS}):
        shutil.copyfile(args.src / licence, args.out / licence)

    print(f"{'file':34} {'family':18} {'subfamily':10} {'weight':>6} {'bytes':>8}")
    for path in written:
        f = TTFont(path)
        n = f["name"]
        print(f"{path.name:34} {n.getDebugName(16):18} {n.getDebugName(17):10} "
              f"{f['OS/2'].usWeightClass:>6} {path.stat().st_size:>8}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
