import type { WorldBorderBands, WorldChunk } from '../../../shared/continuous-world-space';
import { indexBorderSheets } from '../../../shared/coast-border-index';
import { createSceneryLayer } from './painted-scenery';
import type { DistrictArt, Scenery } from './painted-districts';

/** The mainland painted as one picture (2026-12 world canvas): ground sheets cut on an 8-tile grid,
 *  plus every upright object cut out of the same painting and foot-sorted at its 3D base, so walkers
 *  pass behind walls, houses and trees. A sheet is [x, y] (fully painted 8x8 tiles); a cut-out is
 *  [left, top, width, height, footX, footY, version] in world tiles, its file `${cutoutFolder}occ-NNNN.webp`
 *  in list order. Loaded at runtime beside the world layout, so it costs the bundle nothing; until it
 *  arrives, or if it fails, the sector paintings show as before. */
type CanvasData = { tileSize: number; imagePrefix: string; sheets: number[][]; cutoutFolder: string; cutouts: (number | string)[][] };
let data: CanvasData | undefined;
let loading: Promise<void> | undefined;

export function loadWorldCanvas() {
    return loading ??= fetch('/world-canvas/canvas.json', { cache: 'no-cache' })
        .then(reply => reply.ok ? reply.json() as Promise<CanvasData> : undefined)
        .then(next => { if (next?.sheets?.length) data = next; })
        .catch(() => {});
}

export function worldCanvasBands(): WorldBorderBands | undefined {
    if (!data) return undefined;
    const full = Array(data.tileSize).fill((1 << data.tileSize) - 1);
    return { tileSize: data.tileSize, exits: [], imagePrefix: data.imagePrefix, sheets: data.sheets.map(([x, y]) => [x, y, ...full]) };
}

/** Sectors the canvas paints: `full` = their whole 12x12 floor (the old floor is not drawn at all);
 *  `touched` = any of it (their old district scenery steps aside so it never stands on the canvas). */
export function worldCanvasSectors(chunks: readonly WorldChunk[], bands = worldCanvasBands()) {
    const index = indexBorderSheets(bands);
    const full = new Set<number>(), touched = new Set<number>();
    if (bands) for (const chunk of chunks) {
        let n = 0;
        for (let y = 0; y < 12; y++) for (let x = 0; x < 12; x++) if (index.at(chunk.x + x + .5, chunk.y + y + .5)) n++;
        if (n) touched.add(chunk.sector);
        if (n === 144) full.add(chunk.sector);
    }
    return { full, touched };
}

export function worldCanvasPieces(): Scenery[] {
    if (!data) return [];
    const folder = data.cutoutFolder;
    return data.cutouts.map(([left, top, width, height, footX, footY, version], index) => {
        const [l, t, w, h, fx, fy] = [left, top, width, height, footX, footY] as number[];
        return { source: `${folder}occ-${String(index).padStart(4, '0')}.webp?v=${version}`,
            x: fx, y: fy, width: w, height: h, anchorX: (fx - l) / w, anchorY: (fy - t) / h };
    });
}

/** Rows of cut-outs by foot: each row is its own layer, so a draw looks only at the rows its view
 *  reaches (a layer outside the view returns at once) instead of all twelve thousand pieces. The rows
 *  run north to south and each is foot-sorted, so drawing them in order keeps the one foot order. */
export const WORLD_CANVAS_ROW_TILES = 6;

/** The cut-outs as scenery layers, drawn in the terrain and again over walkers south of their foot. */
export function worldCanvasScenery(getArt: DistrictArt) {
    const pieces = worldCanvasPieces();
    if (!pieces.length) return [];
    const origin = { sector: 0, x: 0, y: 0 } as WorldChunk;
    const rows = new Map<number, Scenery[]>();
    for (const piece of pieces) {
        const row = Math.floor(piece.y / WORLD_CANVAS_ROW_TILES);
        const list = rows.get(row);
        if (list) list.push(piece); else rows.set(row, [piece]);
    }
    return [...rows.keys()].sort((a, b) => a - b)
        .map(row => ({ objects: createSceneryLayer(origin, rows.get(row)!, getArt).draw }));
}
