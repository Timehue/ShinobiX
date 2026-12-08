"""Scenes -> WebP; overlays -> magenta un-mixed to straight alpha WebP + review sheets.

Un-mix: observed C = a*F + (1-a)*M with M = magenta. Green carries no magenta,
so a >= G/255 at minimum; we take a from how far each pixel sits from magenta
(max over channels of the move needed), then recover F = (C - (1-a)M) / a.
"""
import sys, pathlib
import numpy as np
from PIL import Image

root = pathlib.Path(sys.argv[1]); out = pathlib.Path(sys.argv[2]); out.mkdir(parents=True, exist_ok=True)
M = np.array([255.0, 0.0, 255.0])

SCENES = ['a-pull', 'b-waking', 'c-gate', 'd-blank', 'hold',
          'taken-stormveil', 'taken-ashen-leaf', 'taken-frostfang', 'taken-moonshadow']
for name in SCENES:
    if not (root / f'{name}.png').exists():
        continue  # a later batch can process just its own shots
    im = Image.open(root / f'{name}.png').convert('RGB')
    im.save(out / f'{name}.webp', 'WEBP', quality=82, method=6)
    print(name, im.size, (out / f'{name}.webp').stat().st_size)

for name in ['e-foxfire', 'f-mist']:
    if not (root / f'{name}.png').exists():
        continue
    c = np.asarray(Image.open(root / f'{name}.png').convert('RGB')).astype(np.float32)
    # Alpha needed so that some foreground in [0,255] explains the pixel.
    # Red/blue: foreground can only pull them DOWN from 255 -> a >= (255-C)/255.
    # Green: magenta has 0 -> a >= C/255.
    a = np.maximum.reduce([(255 - c[..., 0]) / 255, c[..., 1] / 255, (255 - c[..., 2]) / 255])
    a = np.clip((a - 0.06) / 0.94, 0, 1)  # drop the compression noise floor
    safe = np.maximum(a, 1e-3)[..., None]
    f = np.clip((c - (1 - a[..., None]) * M) / safe, 0, 255)
    # Un-mixing bluish paint off magenta over-lifts green -> teal. Foxfire and
    # mist are meant to be white with a faint blue edge: keep the brightness,
    # set the hue.
    lum = f.max(axis=-1, keepdims=True)
    f = lum * np.array([0.88, 0.94, 1.0])
    rgba = np.dstack([f, a * 255]).astype(np.uint8)
    img = Image.fromarray(rgba, 'RGBA')
    img.save(out / f'{name}.webp', 'WEBP', quality=85, method=6)
    print(name, img.size, (out / f'{name}.webp').stat().st_size, 'mean alpha', round(float(a.mean()), 3))
    w, h = img.size
    sheet = Image.new('RGB', (w, h * 2))
    for i, bg in enumerate([(255, 0, 255), (12, 18, 32)]):
        base = Image.new('RGBA', (w, h), bg + (255,)); base.alpha_composite(img)
        sheet.paste(base.convert('RGB'), (0, h * i))
    sheet.resize((w // 2, h)).save(out / f'{name}-review.png')
