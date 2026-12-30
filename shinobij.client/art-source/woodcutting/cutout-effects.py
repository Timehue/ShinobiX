"""Cuts the painted Skysplit effects off their flat backdrops.

    python cutout-effects.py light sheet.png out.webp WIDTH [--inset 0.08] [--ring] [--flip]
    python cutout-effects.py solid sheet.png out.webp WIDTH [--inset 0.08] [--turn]

light: pale paint on black. Its brightness becomes its alpha and the colour is
       divided back out, so it sits on any backdrop without a black fringe.
solid: an inked effect on a flat pink or magenta backdrop. The backdrop colour
       is read from the corners, because the generator does not return the exact
       #FF00FF it is asked for.

--inset S  trims that share off every side first (the generator paints a paper
           frame round some sheets).
--turn     turns the picture a quarter, so a tall burst lies along the log.
--flip     mirrors left and right, so a blade stroke's bright point leads.
--ring     centres the canvas on the painted circle, keeps only the band and
           prints where its middle runs (RING_BAND in skysplit-renderer.ts).
"""
import sys
import numpy as np
from PIL import Image

mode, sheet, out, width = sys.argv[1], sys.argv[2], sys.argv[3], int(sys.argv[4])
source = Image.open(sheet).convert('RGB')
ring = '--ring' in sys.argv
if '--inset' in sys.argv:
    trim = float(sys.argv[sys.argv.index('--inset') + 1])
    source = source.crop((int(source.width * trim), int(source.height * trim), int(source.width * (1 - trim)), int(source.height * (1 - trim))))
if '--turn' in sys.argv:
    source = source.transpose(Image.ROTATE_90)
if '--flip' in sys.argv:
    source = source.transpose(Image.FLIP_LEFT_RIGHT)
rgb = np.asarray(source).astype(np.float32)
h, w, _ = rgb.shape

if mode == 'light':
    # The black is a dark grey paint with a little texture, so the floor is
    # read from the sheet: well above its median.
    peak = rgb.max(axis=2)
    floor = float(np.median(peak)) + 34
    alpha = np.clip((peak - floor) / (215 - floor), 0, 1)
    colour = np.where(alpha[..., None] > 0, rgb / np.maximum(rgb.max(axis=2, keepdims=True), 1) * 255, 0)
    # Keep the paint's own shading where it is solid.
    colour = colour * (1 - alpha[..., None]) + np.minimum(rgb * 1.04, 255) * alpha[..., None]
else:
    corners = np.concatenate([rgb[:24, :24], rgb[:24, w - 24:], rgb[h - 24:, :24], rgb[h - 24:, w - 24:]]).reshape(-1, 3)
    back = np.median(corners, axis=0)
    # How much of the backdrop's pink is in each pixel: red AND blue over green.
    # Wood, bark and ink have no such lean, however dark they are.
    red, blue = rgb[..., 0] - rgb[..., 1], rgb[..., 2] - rgb[..., 1]
    share = np.clip(np.minimum(red / (back[0] - back[1]), blue / (back[2] - back[1])), 0, 1)
    alpha = np.clip((1 - share - .12) / .7, 0, 1)
    # Take the backdrop's share out of the half-covered edge pixels.
    colour = np.clip((rgb - back * share[..., None]) / np.maximum(1 - share[..., None], .15), 0, 255)

ys, xs = np.mgrid[0:h, 0:w]
if ring:
    # Least-squares circle through the paint, then drop anything off the band.
    keep = alpha > .5
    for _ in range(3):
        x, y = xs[keep].astype(np.float64), ys[keep].astype(np.float64)
        s = np.linalg.lstsq(np.c_[x, y, np.ones_like(x)], x * x + y * y, rcond=None)[0]
        cx, cy = s[0] / 2, s[1] / 2
        r = float(np.sqrt(s[2] + cx * cx + cy * cy))
        dist = np.hypot(xs - cx, ys - cy)
        keep = (alpha > .5) & (np.abs(dist - r) < r * .14)
    alpha = alpha * np.clip((r * .15 - np.abs(dist - r)) / (r * .03), 0, 1)
    print('circle', round(cx), round(cy), 'radius', round(r), 'of', w, h)

image = Image.fromarray(np.dstack([colour, alpha * 255]).astype(np.uint8), 'RGBA')
if ring:
    half = r * 1.14
    canvas = Image.new('RGBA', (round(half * 2), round(half * 2)), (0, 0, 0, 0))
    canvas.paste(image, (round(half - cx), round(half - cy)))
    image = canvas
    print('RING_BAND', round(r / half, 3))
else:
    # Bounds of the real paint: a row or column needs more than a stray fleck.
    solid = alpha > .25
    rows, cols = np.where(solid.sum(axis=1) > 3)[0], np.where(solid.sum(axis=0) > 3)[0]
    image = image.crop((int(cols[0]), int(rows[0]), int(cols[-1]) + 1, int(rows[-1]) + 1))
image = image.resize((width, max(1, round(image.height * width / image.width))), Image.LANCZOS)
image.save(out, quality=84, alpha_quality=90, method=6)
print(out, image.size)
