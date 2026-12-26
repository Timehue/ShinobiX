"""Cut the painted splinter burst into separate chips, one per cell of a strip.

    python split-chips.py skysplit-splinters-v1.webp ../../public/assets/woodcutting/skysplit-chips-v1.webp

Skysplit throws each chip on its own path, so each one needs its own cell.
"""
import sys
from collections import deque

import numpy as np
from PIL import Image

COLUMNS, ROWS, CELL_W, CELL_H = 6, 2, 88, 72

source = Image.open(sys.argv[1]).convert("RGBA")
pixels = np.array(source)
solid = pixels[:, :, 3] > 70
height, width = solid.shape
label = np.zeros((height, width), int)
chips = []
for y0 in range(height):
    for x0 in range(width):
        if not solid[y0, x0] or label[y0, x0]:
            continue
        name = len(chips) + 1
        label[y0, x0] = name
        queue, points = deque([(y0, x0)]), []
        while queue:
            y, x = queue.popleft()
            points.append((y, x))
            for ny, nx in ((y - 1, x), (y + 1, x), (y, x - 1), (y, x + 1), (y - 1, x - 1), (y - 1, x + 1), (y + 1, x - 1), (y + 1, x + 1)):
                if 0 <= ny < height and 0 <= nx < width and solid[ny, nx] and not label[ny, nx]:
                    label[ny, nx] = name
                    queue.append((ny, nx))
        chips.append((len(points), name))

chips.sort(reverse=True)
print("chips by area", [area for area, _ in chips][:24])
strip = Image.new("RGBA", (COLUMNS * CELL_W, ROWS * CELL_H))
for index, (_, name) in enumerate(chips[: COLUMNS * ROWS]):
    own = label == name
    # Keep the chip's soft edge: faint pixels that touch it and no other chip.
    grown = own.copy()
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            grown |= np.roll(own, (dy, dx), (0, 1))
    cut = pixels.copy()
    cut[~(grown & ((label == 0) | own))] = 0
    ys, xs = np.nonzero(cut[:, :, 3])
    chip = Image.fromarray(cut).crop((xs.min(), ys.min(), xs.max() + 1, ys.max() + 1))
    if chip.width > CELL_W - 2 or chip.height > CELL_H - 2:
        chip.thumbnail((CELL_W - 2, CELL_H - 2), Image.LANCZOS)
    column, row = index % COLUMNS, index // COLUMNS
    strip.alpha_composite(chip, (column * CELL_W + (CELL_W - chip.width) // 2, row * CELL_H + (CELL_H - chip.height) // 2))
strip.save(sys.argv[2], "WEBP", quality=90, method=6)
print(strip.size)
