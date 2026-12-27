"""Pack the painted wagon, wheel and horse parts into the cart's one runtime sheet.

    python pack.py SOURCE_DIR OUT_DIR

SOURCE_DIR holds the painted originals (roll-wagon, roll-wheel, roll-hbody and
roll-hlegs .png) and the guard riding the wagon, cut out with alpha
(roll-guard-s, -se, -e and -ne .png; from behind his legs hang the wrong way, so
that view has no guard). Every part keeps its place in the painting, so the numbers in
src/lib/merchant-cart-art.ts are pixels of those originals.
"""
import hashlib, json, sys
from pathlib import Path
import numpy as np
from PIL import Image

src, out = Path(sys.argv[1]), Path(sys.argv[2])
load = lambda n: Image.open(src / f"roll-{n}.png").convert("RGBA")
wagon, wheel, body, legs = (load(n) for n in ("wagon", "wheel", "hbody", "hlegs"))
PARTS = []  # name, source crop, image, scale into the sheet

def part(name, im, box, scale):
    crop = im.crop(box); a = crop.getchannel("A").point(lambda v: 255 if v > 8 else 0).getbbox()
    box = (box[0] + a[0], box[1] + a[1], box[0] + a[2], box[1] + a[3])
    PARTS.append((name, box, im.crop(box), scale))

for i, box in enumerate([(60, 60, 440, 500), (500, 60, 950, 500), (960, 100, 1536, 500), (40, 560, 560, 960), (580, 530, 950, 960)]):
    part(f"w{i}", wagon, box, .66)
for i, box in enumerate([(100, 20, 420, 460), (520, 20, 940, 460), (960, 20, 1536, 460), (80, 500, 540, 960), (620, 500, 920, 980)]):
    part(f"b{i}", body, box, .44)
arr = np.array(legs)
for row, (y0, y1) in enumerate([(30, 490), (500, 1000)]):
    for col in range(5):
        x0 = (90, 390, 690, 980, 1250)[col]; box = (x0, y0, x0 + 200, y1); im = legs.crop(box)
        px = np.array(im).astype(float); top = np.argmax((px[..., 3] > 40).any(axis=1)); ramp = np.clip((np.arange(px.shape[0]) - top - 40) / 90, 0, 1)
        px[..., 3] *= ramp[:, None]  # the thigh melts into the painted body
        whole = Image.new("RGBA", legs.size); whole.paste(Image.fromarray(px.astype("uint8")), box[:2]); part(f"{'fh'[row]}{col}", whole, box, .26)
part("wheel", wheel, (0, 0, *wheel.size), .16)
for i, (way, at) in enumerate([("s", (91, 184)), ("se", (607, 174)), ("e", (1180, 179)), ("ne", (317, 612))]):
    whole = Image.new("RGBA", wagon.size); im = load(f"guard-{way}"); whole.paste(im, at)
    part(f"g{i}", whole, (at[0], at[1], at[0] + im.width, at[1] + im.height), .66)

W, x, y, line, rects = 1024, 0, 0, 0, {}
placed = []
for name, box, im, k in sorted(PARTS, key=lambda p: -p[2].height * p[3]):
    im = im.convert("RGBa").resize((round(im.width * k), round(im.height * k)), Image.LANCZOS).convert("RGBA")
    if x + im.width > W: x, y, line = 0, y + line + 2, 0
    placed.append((im, x, y)); rects[name] = [x, y, im.width, im.height, *box]; x += im.width + 2; line = max(line, im.height)
sheet = Image.new("RGBA", (W, y + line))
for im, px_, py_ in placed: sheet.paste(im, (px_, py_))
sheet.save(out / "tmp.webp", quality=88, method=6, alpha_quality=95); data = (out / "tmp.webp").read_bytes(); (out / "tmp.webp").unlink()
name = f"cart-{hashlib.sha256(data).hexdigest()[:10]}.webp"; (out / name).write_bytes(data)
print(name, sheet.size, len(data)); print(json.dumps(rects, separators=(",", ":")))