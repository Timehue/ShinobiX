import type { WorldBorderBands } from './continuous-world-space';

type BorderSheet = { x: number; y: number; size: number; cover: number[]; image: string };

export function indexBorderSheets(bands?: WorldBorderBands) {
    const grids = (bands ? [bands, ...(bands.layers ?? [])] : []).flatMap(layer => {
        const bySize = new Map<number, Map<string, BorderSheet>>();
        for (const [x, y, ...cover] of layer.sheets) {
            // The coverage mask has one row per world tile in this square painting.
            const size = cover.length;
            if (!size) continue;
            let grid = bySize.get(size);
            if (!grid) {
                grid = new Map();
                bySize.set(size, grid);
            }
            grid.set(`${x},${y}`, { x, y, size, cover, image: `${layer.imagePrefix}${x}-${y}.webp` });
        }
        return [...bySize];
    });
    const topFirst = [...grids].reverse();
    function at(x: number, y: number) {
        for (const [size, grid] of topFirst) {
            const left = Math.floor(x / size) * size, top = Math.floor(y / size) * size;
            const tile = grid.get(`${left},${top}`);
            if (tile && (tile.cover[Math.floor(y) - top] & (1 << (Math.floor(x) - left)))) return tile;
        }
    }
    function* inBounds(left: number, top: number, right: number, bottom: number) {
        if (!(left < right && top < bottom) || ![left, top, right, bottom].every(Number.isFinite)) return;
        for (const [size, grid] of grids) {
            // A zoomed-out camera can span far more empty cells than painted sheets.
            if (Math.ceil((right - left) / size) * Math.ceil((bottom - top) / size) > grid.size * 8 ||
                [left, top, right, bottom].some(n => Math.abs(n) > Number.MAX_SAFE_INTEGER - size)) {
                yield* [...grid.values()].filter(tile =>
                    tile.x < right && tile.x + size > left && tile.y < bottom && tile.y + size > top
                ).sort((a, b) => a.y - b.y || a.x - b.x);
                continue;
            }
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
