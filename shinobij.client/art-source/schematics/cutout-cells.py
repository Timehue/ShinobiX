"""Cuts a grid sheet of painted icons off its flat backdrop, one icon per cell.

    python cutout-cells.py sheet.png out_dir COLSxROWS name1,name2,... [--icon 320]

The woodcutting cut-out splits a sheet into connected objects, which breaks a
pair of gloves into two icons and needs a true #FF00FF backdrop. The Seedream
renders here come back on a deep pink instead, so this one works per cell:

1. the backdrop colour is read from the cell's own corners;
2. everything near that colour AND connected to the cell border is backdrop,
   so pink or red inside an outlined object is never keyed out;
3. the edge is pulled in a pixel, feathered and cleaned of backdrop spill;
4. the cell is cropped to what is left and centred on an N x N canvas.

Names are in reading order. Use a dash for a cell to skip.
"""
import sys
import numpy as np
from PIL import Image, ImageFilter

args = [a for a in sys.argv[1:] if not a.startswith('--')]
flags = sys.argv[1:]
sheet_path, out_dir, grid, names = args[0], args[1], args[2], args[3].split(',')
cols, rows = (int(n) for n in grid.lower().split('x'))
icon = int(flags[flags.index('--icon') + 1]) if '--icon' in flags else 320
TOLERANCE = 70   # RGB distance still counted as backdrop
INSET = 0.02     # of the cell, trimmed to drop the lines drawn between cells

sheet = Image.open(sheet_path).convert('RGB')
W, H = sheet.size
cw, ch = W // cols, H // rows

for index, name in enumerate(names):
    if name == '-':
        continue
    cx, cy = index % cols, index // cols
    dx, dy = int(cw * INSET), int(ch * INSET)
    cell = sheet.crop((cx * cw + dx, cy * ch + dy, (cx + 1) * cw - dx, (cy + 1) * ch - dy))
    rgb = np.asarray(cell).astype(np.int32)
    h, w, _ = rgb.shape
    corners = np.concatenate([rgb[:12, :12].reshape(-1, 3), rgb[:12, -12:].reshape(-1, 3),
                              rgb[-12:, :12].reshape(-1, 3), rgb[-12:, -12:].reshape(-1, 3)])
    backdrop = np.median(corners, axis=0)
    near = np.sqrt(((rgb - backdrop) ** 2).sum(axis=2)) < TOLERANCE
    # Flood the backdrop in from the cell border.
    outside = np.zeros((h, w), dtype=bool)
    stack = [(x, y) for x in range(w) for y in (0, h - 1)] + [(x, y) for y in range(h) for x in (0, w - 1)]
    while stack:
        x, y = stack.pop()
        if x < 0 or y < 0 or x >= w or y >= h or outside[y, x] or not near[y, x]:
            continue
        outside[y, x] = True
        stack.extend(((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)))
    solid = ~outside
    if solid[0].mean() > 0.02 or solid[-1].mean() > 0.02 or solid[:, 0].mean() > 0.02 or solid[:, -1].mean() > 0.02:
        print(f'WARNING {name}: the object touches the cell edge and will look cut off')
    alpha = Image.fromarray((solid * 255).astype(np.uint8))
    # The median drops stray specks so they cannot widen the crop.
    alpha = alpha.filter(ImageFilter.MedianFilter(7)).filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(0.8))
    # Spill: a soft edge pixel that still leans to the backdrop goes to the
    # outline's dark instead of leaving a pink fringe.
    a = np.asarray(alpha).astype(np.float32) / 255
    lean = np.clip(1 - np.sqrt(((rgb - backdrop) ** 2).sum(axis=2)) / (TOLERANCE * 1.6), 0, 1) * (a < 0.98)
    cleaned = (rgb * (1 - lean[..., None]) + np.array([24, 18, 22]) * lean[..., None]).astype(np.uint8)
    piece = Image.fromarray(cleaned).convert('RGBA')
    piece.putalpha(alpha)
    piece = piece.crop(alpha.point(lambda v: 255 if v > 8 else 0).getbbox())
    room = int(icon * 0.88)
    scale = room / max(piece.size)
    piece = piece.resize((max(1, round(piece.width * scale)), max(1, round(piece.height * scale))), Image.LANCZOS)
    canvas = Image.new('RGBA', (icon, icon), (0, 0, 0, 0))
    canvas.paste(piece, ((icon - piece.width) // 2, (icon - piece.height) // 2))
    canvas.save(f'{out_dir}/{name}.webp', quality=88, alpha_quality=100, method=6)
    print(name, canvas.size)
