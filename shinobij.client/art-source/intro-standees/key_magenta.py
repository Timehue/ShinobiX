"""Key a flat magenta (#FF00FF) background to alpha, remove magenta spill,
trim to the subject, and write a WebP standee plus magenta/black review sheets.

usage: python key_magenta.py raw.png out.webp review.png
"""
import sys
import numpy as np
from PIL import Image, ImageFilter

raw, out_path, review_path = sys.argv[1], sys.argv[2], sys.argv[3]
img = Image.open(raw).convert("RGB")
a = np.asarray(img).astype(np.float32)
r, g, b = a[..., 0], a[..., 1], a[..., 2]

# "Magenta-ness": red and blue both high relative to green.
mag = np.minimum(r, b) - g
# Hard background where strongly magenta; soft ramp over the edge band.
alpha = np.clip(1.0 - (mag - 40.0) / (150.0 - 40.0), 0.0, 1.0)

# Keep only the largest connected opaque region (drops stray specks).
mask = Image.fromarray((alpha > 0.5).astype(np.uint8) * 255)
mask = mask.filter(ImageFilter.MedianFilter(3))
alpha = np.where(np.asarray(mask) > 0, alpha, np.minimum(alpha, 0.0))

# Despill: pull magenta cast out of semi-transparent and edge pixels by
# clamping red and blue toward green where they exceed it.
spill = np.clip(np.minimum(r, b) - g, 0, None)
k = np.clip(spill / 120.0, 0, 1) * 0.85
r2 = r - spill * k
b2 = b - spill * k
rgb = np.stack([r2, g, b2], axis=-1).clip(0, 255)

# Shrink the matte by one pixel to kill the fringe ring.
alpha_img = Image.fromarray((alpha * 255).astype(np.uint8)).filter(ImageFilter.MinFilter(3))
alpha_u8 = np.asarray(alpha_img)

rgba = np.dstack([rgb.astype(np.uint8), alpha_u8])
out = Image.fromarray(rgba, "RGBA")
bbox = out.getchannel("A").point(lambda v: 255 if v > 8 else 0).getbbox()
pad = 12
x0, y0, x1, y1 = bbox
out = out.crop((max(0, x0 - pad), max(0, y0 - pad), min(out.width, x1 + pad), min(out.height, y1 + pad)))
# Hero standee height: 900 px is plenty for a 330 px CSS box at 2.5x DPR.
scale = 900 / out.height
if scale < 1:
    out = out.resize((round(out.width * scale), 900), Image.LANCZOS)
out.save(out_path, "WEBP", quality=88, method=6)

# Review: on magenta and on black, side by side, plus 3x zoom of the head.
def on(color):
    bg = Image.new("RGBA", out.size, color)
    bg.alpha_composite(out)
    return bg.convert("RGB")
w, h = out.size
sheet = Image.new("RGB", (w * 2 + 600, max(h, 600)), (40, 40, 40))
sheet.paste(on((255, 0, 255, 255)), (0, 0))
sheet.paste(on((0, 0, 0, 255)), (w, 0))
head = on((255, 0, 255, 255)).crop((int(w * 0.2), 0, int(w * 0.8), int(h * 0.22)))
head = head.resize((600, int(600 * head.height / head.width)), Image.NEAREST)
sheet.paste(head, (w * 2, 0))
sheet.save(review_path)
print(out_path, out.size, "alpha-opaque%:", round(float((np.asarray(out.getchannel('A')) > 250).mean()) * 100, 1))
