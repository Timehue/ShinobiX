import type { WorldBorderBands, WorldChunk } from '../../../shared/continuous-world-space';
import { indexBorderSheets } from '../../../shared/coast-border-index';
import { createSceneryLayer } from './painted-scenery';
import type { DistrictArt, Scenery } from './painted-districts';

/** The mainland painted as one picture (2026-12 world canvas): ground sheets cut on an 8-tile grid,
 *  plus every upright object cut out of the same painting and foot-sorted at its 3D base, so walkers
 *  pass behind walls, houses and trees. A sheet is [x, y] (fully painted 8x8 tiles), or [x, y, 2] when
 *  repainted: it then has a new file name (`v2-`), as browsers keep a sheet for a week. A cut-out is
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
    const layer = (imagePrefix: string, version?: number) => ({ imagePrefix,
        sheets: data!.sheets.filter(row => row[2] === version).map(([x, y]) => [x!, y!, ...full]) });
    return { ...layer(data.imagePrefix), tileSize: data.tileSize, exits: [], layers: [layer(data.imagePrefix + 'v2-', 2)] };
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

function canvasPiece(cut: (number | string)[], index: number, folder: string): Scenery {
    const [l, t, w, h, fx, fy] = cut as number[];
    return { source: `${folder}occ-${String(index).padStart(4, '0')}.webp?v=${cut[6]}`,
        x: fx, y: fy, width: w, height: h, anchorX: (fx - l) / w, anchorY: (fy - t) / h };
}

/** A retired cut-out keeps its row with zero size, so every later index (and its file name, cache
 *  key and ambient tree index) stays put. It has no file and is never drawn. */
function retired(cut: readonly (number | string)[]) {
    return !((cut[2] as number) > 0 && (cut[3] as number) > 0);
}

export function worldCanvasPieces(): Scenery[] {
    if (!data) return [];
    const folder = data.cutoutFolder;
    return data.cutouts.flatMap((cut, index) => retired(cut) ? [] : [canvasPiece(cut, index, folder)]);
}

/** The raw cut-out rows, [left, top, width, height, footX, footY, version] in world tiles, for an
 *  index that needs only bounds. Nothing is built; the pieces come from `worldCanvasPiece` on demand. */
export function worldCanvasCutouts(): readonly (readonly (number | string)[])[] {
    return data?.cutouts ?? [];
}

/** One cut-out as scenery, by its index in canvas.json. */
export function worldCanvasPiece(index: number): Scenery | undefined {
    const cut = data?.cutouts[index];
    return cut && data && !retired(cut) ? canvasPiece(cut, index, data.cutoutFolder) : undefined;
}

/** Rows of cut-outs by foot: each row is its own layer, so a draw looks only at the rows its view
 *  reaches (a layer outside the view returns at once) instead of all twelve thousand pieces. The rows
 *  run north to south and each is foot-sorted, so drawing them in order keeps the one foot order. */
export const WORLD_CANVAS_ROW_TILES = 6;

/** The cut-outs as scenery layers, drawn in the terrain and again over walkers south of their foot.
 *  Mounting builds only each row's bounds from the raw rows; a row's pieces and sorted layer are made
 *  the first time a draw reaches it. Building all twelve thousand up front cost a phone's WebKit a long
 *  frame at every world mount, for rows the player may never walk near. */
export function worldCanvasScenery(getArt: DistrictArt) {
    if (!data?.cutouts.length) return [];
    const { cutouts, cutoutFolder: folder } = data;
    const origin = { sector: 0, x: 0, y: 0 } as WorldChunk;
    type Row = { members: number[]; bounds: [number, number, number, number]; draw?: ReturnType<typeof createSceneryLayer>['draw'] };
    const rows = new Map<number, Row>();
    cutouts.forEach((cut, index) => {
        if (retired(cut)) return;
        const [l, t, w, h, , fy] = cut as number[];
        const key = Math.floor(fy / WORLD_CANVAS_ROW_TILES);
        let row = rows.get(key);
        if (!row) rows.set(key, row = { members: [], bounds: [Infinity, Infinity, -Infinity, -Infinity] });
        row.members.push(index);
        const b = row.bounds;
        if (l < b[0]) b[0] = l; if (t < b[1]) b[1] = t;
        if (l + w > b[2]) b[2] = l + w; if (t + h > b[3]) b[3] = t + h;
    });
    return [...rows.keys()].sort((a, b) => a - b).map(key => {
        const row = rows.get(key)!;
        const objects: ReturnType<typeof createSceneryLayer>['draw'] = (target, left, top, right, bottom, frontOf) => {
            const [x0, y0, x1, y1] = row.bounds;
            if (right <= x0 || bottom <= y0 || left >= x1 || top >= y1) return;
            row.draw ??= createSceneryLayer(origin, row.members.map(index => canvasPiece(cutouts[index]!, index, folder)), getArt).draw;
            row.draw(target, left, top, right, bottom, frontOf);
        };
        return { objects };
    });
}
