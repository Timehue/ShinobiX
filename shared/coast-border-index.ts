import type { WorldBorderBands } from './continuous-world-space';

type BorderSheet = { x: number; y: number; size: number; cover: number[]; image: string };

export function indexBorderSheets(bands?: WorldBorderBands) {
    const prefix = bands?.imagePrefix ?? '';
    const grids = new Map<number, Map<string, BorderSheet>>();
    for (const [x, y, ...cover] of bands?.sheets ?? []) {
        // The coverage mask has one row per world tile in this square painting.
        const size = cover.length;
        if (!size) continue;
        let grid = grids.get(size);
        if (!grid) {
            grid = new Map();
            grids.set(size, grid);
        }
        grid.set(`${x},${y}`, { x, y, size, cover, image: `${prefix}${x}-${y}.webp` });
    }
    function at(x: number, y: number) {
        for (const [size, grid] of grids) {
            const left = Math.floor(x / size) * size, top = Math.floor(y / size) * size;
            const tile = grid.get(`${left},${top}`);
            if (tile && (tile.cover[Math.floor(y) - top] & (1 << (Math.floor(x) - left)))) return tile;
        }
    }
    function* inBounds(left: number, top: number, right: number, bottom: number) {
        for (const [size, grid] of grids) {
            for (let y = Math.floor(top / size) * size; y < bottom; y += size) {
                for (let x = Math.floor(left / size) * size; x < right; x += size) {
                    const tile = grid.get(`${x},${y}`);
                    if (tile) yield tile;
                }
            }
        }
    }
    return { at, inBounds };
}
