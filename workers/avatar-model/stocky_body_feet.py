"""Refuse a stocky (chibi) painting whose head-and-torso cutouts carry their own legs and feet.

The stocky guide's torso is a plain egg: the legs and feet are separate cutouts that walk below it. On 2026-12-04
all three stocky trial paintings (dinosaur, piglet, penguin) ended the torso in two stubby legs with feet. The rig
check passed them, and in game those feet stood still at hip height while the real legs walked below them.

A painted foot pair shows as the torso's lowest rows splitting into two shapes side by side inside the guide's
outline's width. A rounded belly is one shape there. A tail past the outline's sides does not count."""
import json

import numpy as np
from PIL import Image

# The lowest share of each torso's painted height that is inspected.
BAND = 0.12
# Smallest painted run, and smallest gap between runs, in template pixels (antialiasing is narrower).
MIN_RUN = 4
MIN_GAP = 3
# A view is refused when this share of its band rows is split in two or more.
SPLIT_ROWS = 0.4
# The painting is refused when this many views are refused (one odd view is left to the rig's own checks).
VIEWS = 3


def split_views(sheet, template):
    """Return the headings whose torso ends in separate legs or feet, in template order."""
    spec = json.loads(template.read_bytes())
    with Image.open(template.with_suffix(".png")) as guide_page:
        guide = np.asarray(guide_page.convert("RGBA"))[..., 3] > 127
    with Image.open(sheet) as page:
        painted = np.asarray(page.convert("RGBA"))[..., 3] > 127
    found = []
    for view, parts in spec["views"].items():
        x0, y0, x1, y1 = parts["body"]["slot"]
        g, a = guide[y0:y1, x0:x1], painted[y0:y1, x0:x1]
        rows = np.where(a.any(axis=1))[0]
        if not len(rows):
            continue
        top, bottom = rows.min(), rows.max()
        # Feet splay past the egg's narrow tip, so a run counts when its middle is inside the egg's full width.
        columns = np.where(g.any(axis=0))[0]
        left, right = columns.min(), columns.max()
        start = bottom - max(round(BAND * (bottom - top)), 1) + 1
        split = 0
        for y in range(start, bottom + 1):
            line = a[y].astype(int)
            edges = np.diff(np.concatenate([[0], line, [0]]))
            runs = [(s, e) for s, e in zip(np.where(edges == 1)[0], np.where(edges == -1)[0])
                    if e - s >= MIN_RUN and left <= (s + e) / 2 <= right]
            if any(b[0] - a_[1] >= MIN_GAP for a_, b in zip(runs, runs[1:])):
                split += 1
        if split >= SPLIT_ROWS * (bottom - start + 1):
            found.append(view)
    return found


def message(views):
    return ("Incompatible painting: " + ", ".join(f"{view}/body:legs-on-body" for view in views))
