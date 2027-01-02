"""Reproduce the two local UI faces from the bundled, unmodified font.

Use Python 3.12 with fonttools 4.69.1 and brotli 1.2.1. The game and
production build use the checked-in WOFF2 files directly. Run this file
without arguments to check them, or pass --write to regenerate both.
"""

import argparse
from hashlib import sha256
from io import BytesIO
from pathlib import Path

from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

FONTS = Path(__file__).resolve().parents[1] / "public" / "fonts"
ORIGINAL = FONTS / "source-sans-3-v20-latin-wght-400-900.woff2"
ORIGINAL_SHA256 = "19143dca075972bc84e3fd9eab7416dd40cc565dccb2435a044bdfabe060c7d5"


def derive(source, minimum, maximum, style):
    font = TTFont(BytesIO(source), recalcTimestamp=False)
    characters = font.getBestCmap()
    notice = font["name"].getDebugName(0)
    # Windows WebKit can use the unvaried glyphs alongside variable advances.
    # Give the copy and emphasis ranges their own readable default outlines.
    instantiateVariableFont(font, {"wght": (minimum, minimum, maximum)}, inplace=True)
    family = "SJ Sans"
    full = family if style == "Regular" else f"{family} {style}"
    postscript = f"SJSans-{style}"
    # Preserve the original copyright and OFL metadata. Both derived files
    # have a new family, including the legacy and typographic name records.
    fields = {
        1: full, 2: "Regular", 3: f"3.052;SJ;{postscript}", 4: full,
        5: "Version 3.052; SJ 1", 6: postscript, 16: family, 17: style,
        25: "SJSans",
    }
    names = font["name"]
    for field, value in fields.items():
        names.removeNames(nameID=field)
        names.setName(value, field, 3, 1, 1033)
    font["head"].macStyle = 0
    font["OS/2"].fsSelection = 192  # Regular in each legacy family, use typo metrics.
    output = BytesIO()
    font.flavor = "woff2"
    font.save(output)
    data = output.getvalue()
    check = TTFont(BytesIO(data))
    axis, = check["fvar"].axes
    if (axis.axisTag, axis.minValue, axis.defaultValue, axis.maxValue) != ("wght", minimum, minimum, maximum):
        raise ValueError(f"Wrong weights for {full}")
    if check["OS/2"].usWeightClass != minimum or check.getBestCmap() != characters:
        raise ValueError(f"Changed default or character mapping for {full}")
    if check["name"].getBestFamilyName() != family or check["name"].getDebugName(0) != notice:
        raise ValueError(f"Wrong name or copyright for {full}")
    return data


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--write", action="store_true", help="replace the two generated WOFF2 files")
    source = ORIGINAL.read_bytes()
    if sha256(source).hexdigest() != ORIGINAL_SHA256:
        raise ValueError("Review the source font, its weight axis and its licence before regenerating.")
    write = parser.parse_args().write
    outputs = {
        "sj-sans-text.woff2": derive(source, 400, 600, "Regular"),
        "sj-sans-strong.woff2": derive(source, 600, 900, "SemiBold"),
    }
    for name, data in outputs.items():
        path = FONTS / name
        if write:
            path.write_bytes(data)
        if path.read_bytes() != data:
            raise ValueError(f"{name} differs from the generated file")
        print(name, len(data), sha256(data).hexdigest())


if __name__ == "__main__":
    main()
