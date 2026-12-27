"""Cuts painted objects off a flat magenta (#FF00FF) render.

    python cutout.py sheet.png out_dir name1,name2,... [--rows] [--icon 320] [--height 160]

The generator cannot return real transparency, so every cut-out here is asked
for on flat magenta and keyed with this script:

1. key the magenta and take its spill out of the edge pixels;
2. split the sheet into its objects (connected runs, ordered top to bottom with
   --rows, left to right otherwise) and keep the largest ones;
3. pull each edge in by a pixel, feather it, crop to the object and write WebP.

--grid      order a grid of objects in reading order.
--icon N    centre each object on an N x N canvas with a 6% margin (item icons).
--height N  scale each object to N pixels tall.
--width N   scale each object to N pixels wide (the log pieces lie along x).
"""
import sys
from collections import deque
from PIL import Image, ImageFilter

args = [a for a in sys.argv[1:] if not a.startswith('--')]
flags = sys.argv[1:]
sheet_path, out_dir, names = args[0], args[1], args[2].split(',')
rows = '--rows' in flags
icon = int(flags[flags.index('--icon') + 1]) if '--icon' in flags else 0
height = int(flags[flags.index('--height') + 1]) if '--height' in flags else 0
width = int(flags[flags.index('--width') + 1]) if '--width' in flags else 0

source = Image.open(sheet_path)
# Some renders come back with real transparency instead of the magenta asked
# for. Those keep their own alpha; only the object split and the crop apply.
real_alpha = source.mode == 'RGBA' and source.getchannel('A').getextrema()[0] == 0
sheet = source.convert('RGB')
W, H = sheet.size
px = sheet.load()


def magenta(r, g, b):
    """How magenta a pixel is, 0..1: strong red and blue over a weak green."""
    return max(0.0, min(1.0, (min(r, b) - g - 40) / 90))


alpha = source.getchannel('A') if real_alpha else Image.new('L', (W, H))
ap = alpha.load()
if not real_alpha:
    for y in range(H):
        for x in range(W):
            ap[x, y] = int(255 * (1 - magenta(*px[x, y])))

# Objects are the connected opaque runs. A coarse grid keeps the flood fill fast.
STEP = 4
gw, gh = W // STEP, H // STEP
solid = [[ap[x * STEP, y * STEP] > 128 for x in range(gw)] for y in range(gh)]
seen = [[False] * gw for _ in range(gh)]
boxes = []
for gy in range(gh):
    for gx in range(gw):
        if not solid[gy][gx] or seen[gy][gx]:
            continue
        queue, box, count = deque([(gx, gy)]), [gx, gy, gx, gy], 0
        seen[gy][gx] = True
        while queue:
            x, y = queue.popleft()
            count += 1
            box = [min(box[0], x), min(box[1], y), max(box[2], x), max(box[3], y)]
            for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
                if 0 <= nx < gw and 0 <= ny < gh and solid[ny][nx] and not seen[ny][nx]:
                    seen[ny][nx] = True
                    queue.append((nx, ny))
        boxes.append((count, box))
boxes = [box for _, box in sorted(boxes, reverse=True)[:len(names)]]
if '--grid' in flags:
    # Reading order: top row left to right, then the next row.
    boxes.sort(key=lambda b: ((b[1] + b[3]) * STEP // H, b[0]))
else:
    boxes.sort(key=(lambda b: b[1]) if rows else (lambda b: b[0]))
if len(boxes) != len(names):
    sys.exit(f'found {len(boxes)} objects, wanted {len(names)}')

rgba = sheet.convert('RGBA')
rgba.putalpha(alpha if real_alpha else alpha.filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(0.8)))
# Spill: an edge pixel that still leans magenta takes its green back up.
rp = rgba.load()
for y in range(H if not real_alpha else 0):
    for x in range(W):
        r, g, b, a = rp[x, y]
        if 0 < a and min(r, b) > g + 12:
            level = (g + min(r, b)) // 2
            rp[x, y] = (min(r, level + 10), g, min(b, level), a)

for name, (x0, y0, x1, y1) in zip(names, boxes):
    pad = STEP * 2
    piece = rgba.crop((max(0, x0 * STEP - pad), max(0, y0 * STEP - pad), min(W, (x1 + 1) * STEP + pad), min(H, (y1 + 1) * STEP + pad)))
    piece = piece.crop(piece.getchannel('A').point(lambda v: 255 if v > 8 else 0).getbbox())
    if icon:
        room = int(icon * 0.88)
        scale = room / max(piece.size)
        piece = piece.resize((max(1, round(piece.width * scale)), max(1, round(piece.height * scale))), Image.LANCZOS)
        canvas = Image.new('RGBA', (icon, icon), (0, 0, 0, 0))
        canvas.paste(piece, ((icon - piece.width) // 2, (icon - piece.height) // 2))
        piece = canvas
    elif height:
        piece = piece.resize((max(1, round(piece.width * height / piece.height)), height), Image.LANCZOS)
    elif width:
        piece = piece.resize((width, max(1, round(piece.height * width / piece.width))), Image.LANCZOS)
    piece.save(f'{out_dir}/{name}.webp', quality=88, alpha_quality=100, method=6)
    print(name, piece.size)
