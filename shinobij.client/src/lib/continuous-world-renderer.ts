import { type ContinuousWorldSpace, type WorldChunk, type WorldPoint } from '../../../shared/continuous-world-space';
import type { WorldNavigation } from '../../../shared/continuous-world-navigation';
import { isWalkableTile, sectorWalkMask } from '../../../shared/sector-walk-mask';
import { sectorBiomeOf } from '../../../shared/sector-geo';
import { sectorFloorImage, sectorFloorLayout } from './sector-floor-layout';
import { sectorLifePainting,sectorLifePaintingRevision,sectorGroundMarks,sectorGroundRevision } from './sector-life-art';
import { worldRoadCrossings } from '../../../shared/world-road-crossings';
import { sectorBannerRevision,tintSectorBanners } from './sector-banner';
import { drawSectorRestorations,sectorRestorationRevision } from './sector-restoration-art';
import {recordDisplayedSectorFloor,forgetDisplayedSectorFloor,forgetDisplayedFloors} from './sector-displayed-floor';
import { takeWarmImage, worldFloorSource, worldTerrainName, liveLandscapeSource } from './world-floor-warm';
import { approachPaintings } from './world-approach-paintings';
import coastRoadPaintings from '../../../shared/coast-road-paintings.json';
import { paintLiveLandscape } from './sector-ground-repaint';
import { pavedDepth, sharedApproaches } from './world-road-mouths';
import { blendWorldFloor, FLOOR_SKIRT } from './world-floor-blend';
import { paintTrail, surveyTrail, trailEntrance, trailRow, trailPattern, type TrailEntrance } from './world-trail-paint';
import { terrainRim, rimFoot } from './world-terrain-rim';
import { forestGround, visitForestRim } from './world-tree-rim';

const vergeRow = (terrain: string) => terrain === 'snow' ? 2 : ['cinder', 'schist'].includes(terrain) ? 3 : forestGround(terrain) ? 0 : 1;
const colors: Record<string, string> = { forest: '#495338', central: '#747052', snow: '#b5bdba', shadow: '#55505c', volcano: '#4a3d36' };
const hash = (x: number, y: number) => Math.abs(Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1;
/** Side of a cached terrain tile, in device pixels. */
const TILE = 256;
/** How far past the screen edge, in tiles, a sector's floor is requested and decoded:
 *  about 2.8 s ahead at a run (5 tiles/s), time for a phone to fetch a ~240 KB floor. */
export const WORLD_FLOOR_LOOKAHEAD_TILES = 14;
/** Tiles across the map: a whole sector from 528 px (44 px tiles). A narrower (phone) map aims
 *  for 52 px tiles, down to 7 across, so a figure about 0.8 tile tall stays readable. */
export const worldTilesAcross = (width: number) => width >= 528 ? 12 : Math.max(7, width / 52);
/** The closest zoom: a little nearer than the default view. */
export const WORLD_ZOOM_IN = 1.25;
/** Tiles that fit the view at the farthest zoom: a little more than a 12-tile sector. The camera stays on the player. */
export const WORLD_ZOOM_OUT_TILES = 15;
// A wider desktop viewport reveals more ground beside the player at the same scale.
const defaultTilePx = (width: number, height: number) => {
    const side = width >= 528 && height > 0 ? Math.min(width, height) : width;
    return side / worldTilesAcross(side);
};
/** [farthest, closest] zoom for a view; 1 is the default scale. Never farther than the default where it already fits. */
export function worldZoomRange(width: number, height: number): [number, number] {
    if (!(width > 0 && height > 0)) return [1, WORLD_ZOOM_IN];
    const base = defaultTilePx(width, height);
    return [Math.min(1, Math.min(width, height) / WORLD_ZOOM_OUT_TILES / base), WORLD_ZOOM_IN];
}
/** Pixels per world tile at a zoom, held inside the view's range. */
export function worldTilePx(width: number, height: number, zoom = 1) {
    if (!(width > 0)) return 0;
    const [far, near] = worldZoomRange(width, height);
    return defaultTilePx(width, height) * Math.min(near, Math.max(far, zoom));
}
/** A box [left, top, right, bottom] in tiles, measured from the player's feet. */
export type LeanBox = number[];
/** Where a zoomed-in camera centres, relative to the player's feet: on the player plus as many of
 *  `boxes` (most important first) as fit in the `across` × `down` tile view, with a margin. */
export function cameraLean(boxes: LeanBox[], across: number, down: number) {
    let frame = [-.5, -1.2, .5, .1], lean = [0, 0];
    for (const box of boxes) {
        const next = [Math.min(frame[0], box[0]), Math.min(frame[1], box[1]), Math.max(frame[2], box[2]), Math.max(frame[3], box[3])];
        if (next[2] - next[0] > across - .4 || next[3] - next[1] > down - .4) continue;
        frame = next; lean = [(next[0] + next[2]) / 2, (next[1] + next[3]) / 2];
    }
    return lean;
}

/** Nearby-only painted terrain. No simulation, authority, timers or DOM HUD live here. */
export function createContinuousWorldRenderer(canvas: HTMLCanvasElement, space: ContinuousWorldSpace,
    navigation: Pick<WorldNavigation, 'terrain' | 'walls'> = { terrain: { kind: () => 0 }, walls: [] }) {
    const { terrain, walls } = navigation;
    const output = canvas.getContext('2d')!;
    type FloorImage=HTMLImageElement&{floorSource:string;failedRevision?:number};
    const images = new Map<number, FloorImage>(), pending=new Map<number,FloorImage>(), ground = new Map<string, HTMLCanvasElement>();
    const chunks = new Map(space.chunks.map(c => [c.sector, c]));
    const coast = space.chunks[0]?.floor?.startsWith('/coast-map/');
    const terrainKey = (chunk: WorldChunk) => worldTerrainName(chunk.sector, chunk.biome ?? sectorBiomeOf(chunk.sector));
    const trailFor = (sector: number) => trailRow(sector >= 46 && sector <= 50 ? 'masonry' : terrainKey(chunks.get(sector)!));
    const trailSource = '/sector-map/world-terrain/road-surfaces.webp';
    let trailPatterns: CanvasPattern[] | undefined;
    const materials = new Map<string, HTMLImageElement>();
    let groundGrain: CanvasPattern | null | undefined;
    type FloorPaint = { scene: HTMLCanvasElement; skirt?: HTMLCanvasElement; roads: Map<string, TrailEntrance> };
    const paintings = new Map<number, FloorPaint>();
    const villages = coast ? [] : space.chunks.filter(chunk => sectorFloorLayout(chunk.sector)?.village);
    const villageIds = new Set(villages.map(v => v.sector));
    const roadRow = (sector: number) => villageIds.has(sector) ? 4 + sector : trailFor(sector);
    const approaches = sharedApproaches(space, terrain, coast);
    const bands = space.borderBands, bandSize = bands?.tileSize ?? 16;
    const bandTiles = new Map(bands?.sheets.map(([x,y,...cover]) => [`${x},${y}`, {
        x, y, cover, image: `${bands.imagePrefix}${x}-${y}.webp`,
    }]));
    const loadedBands = new Set<NonNullable<ReturnType<typeof bandTiles.get>>>();
    // One row per world tile, with the westmost cell in the low bit.
    // Only opaque painted ground replaces stock scenery.
    function groundSheetAt(x: number, y: number) {
        if (!coast) return;
        const left = Math.floor(x / bandSize) * bandSize, top = Math.floor(y / bandSize) * bandSize;
        const sheet = bandTiles.get(`${left},${top}`);
        if (sheet && (sheet.cover[Math.floor(y) - top] & (1 << (Math.floor(x) - left)))) return sheet;
    }
    function paintedGroundAt(x: number, y: number) {
        const sheet = groundSheetAt(x, y);
        return !!sheet && usable(materials.get('/coast-map/' + sheet.image));
    }
    // The actor layer uses this same list to fade a walker beneath a visible bridge.
    const crossings = worldRoadCrossings(space.roads).filter(c => !groundSheetAt(c.x, c.y));
    const villageCrossings = new Set(crossings.filter(crossing => !coast && space.chunks.some(chunk =>
        sectorFloorLayout(chunk.sector)?.village && crossing.x >= chunk.x - 2 && crossing.x <= chunk.x + 14
        && crossing.y >= chunk.y - 2 && crossing.y <= chunk.y + 14)));
    const paintedRoads = coast ? coastRoadPaintings.flatMap(plate => {
        const road = space.roads.find(r => r.a.id === plate.exit || r.b.id === plate.exit);
        if (!road) return [];
        const mouth = road.a.id === plate.exit ? road.points[0] : road.points.at(-1);
        return mouth ? [{ ...plate, x: mouth.x + plate.offsetX, y: mouth.y + plate.offsetY }] : [];
    }) : [];
    const finishedFloors = new Set<number>();
    // The painted world never moves, only the camera does. It is rastered once into
    // fixed world tiles, so a walking frame copies a few tiles instead of repainting
    // every layer: that repaint was most of a phone's frame while walking.
    type Tile = { surface: HTMLCanvasElement; revision: number; i: number; j: number };
    const tiles = new Map<number, Tile>(), tileKey = (i: number, j: number) => (i + 4096) * 8192 + j + 4096;
    // Canvases leaving the ring are reused. A dropped canvas keeps its GPU memory until a
    // garbage collection, and a long walk churned through hundreds of them. Cached plus
    // spare canvases stay within the largest ring this screen can need, so walking makes
    // no new ones; a canvas over that is shrunk to nothing, which frees its memory at once.
    const spare: HTMLCanvasElement[] = [];
    let canvasBudget = 0;
    const shrink = (surface: HTMLCanvasElement) => { surface.width = surface.height = 0; };
    const dropPainting = (sector: number) => {
        const floor = paintings.get(sector);
        if (floor) {
            shrink(floor.scene);
            if (floor.skirt) shrink(floor.skirt);
            for (const road of floor.roads.values()) shrink(road.surface);
            paintings.delete(sector);
        }
    };
    const clearPaintings = () => { for (const sector of paintings.keys()) dropPainting(sector); };
    const release = (surface: HTMLCanvasElement) => { if (tiles.size + spare.length < canvasBudget) spare.push(surface); else shrink(surface); };
    let tileScale = 0, tileRange = NaN;
    // Read on resize, not per frame: a per-frame clientWidth forced a layout every frame.
    let width = canvas.clientWidth, height = canvas.clientHeight;
    const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => { width = canvas.clientWidth; height = canvas.clientHeight; });
    resize?.observe(canvas);
    let revision = 0, lastDraw = '', groundVersion=sectorGroundRevision(),bannerVersion=sectorBannerRevision(),restorationVersion=sectorRestorationRevision();
    let lastView: { tilePx: number; chunk: WorldChunk; crossings: typeof crossings; x: number; y: number } | undefined;
    // An image counts as arrived once it is DECODED, not merely loaded: drawing a
    // loaded-but-undecoded 1024px webp decodes it synchronously inside a frame,
    // and that first frame over new ground was a visible hitch while walking.
    // Waiting for decode() keeps that work out of the walking frames. It is not
    // always off the main thread: a software canvas (headless Chromium, traced)
    // still decodes when the painting below first draws the map, in the decode's
    // own task.
    const decoded = new WeakSet<HTMLImageElement>();
    const whenDecoded = (image: HTMLImageElement, arrived: () => void) => {
        const settle = () => { decoded.add(image); arrived(); };
        image.onload = () => { if (typeof image.decode === 'function') image.decode().then(settle, settle); else settle(); };
    };
    // Without decode() (an older engine) a loaded image is used as before.
    const usable = (image: HTMLImageElement | undefined): image is HTMLImageElement => !!image && image.complete && image.naturalWidth > 0
        && (decoded.has(image) || typeof image.decode !== 'function');
    const material = (source: string) => {
        let image = materials.get(source);
        if (!image) {
            const ready = takeWarmImage(source);
            // Decoded during the travel wait: usable on this very frame.
            if (ready) { image = ready; decoded.add(image); revision++; }
            else { image = new Image(); whenDecoded(image, () => { revision++; }); image.src = source; }
            materials.set(source, image);
        }
        return image;
    };
    function roadSurfaces() {
        if (trailPatterns) return trailPatterns;
        const atlas = material(trailSource);
        if (usable(atlas) && atlas.naturalHeight > 0) {
            trailPatterns = [0, 1, 2, 3].map(row => trailPattern(output, atlas, row));
            for (const v of villages) trailPatterns[4 + v.sector] = trailPatterns[trailFor(v.sector)];
        }
        return trailPatterns;
    }
    const roads = space.roads.map(r => ({ ...r, brushes: surveyTrail(r, roadRow(r.a.sector), roadRow(r.b.sector), r.a.sector + r.b.sector,
        roadRow(r.a.sector) >= 4, roadRow(r.b.sector) >= 4), left: Math.min(...r.points.map(p => p.x)), right: Math.max(...r.points.map(p => p.x)),
        top: Math.min(...r.points.map(p => p.y)), bottom: Math.max(...r.points.map(p => p.y)) }));
    const bandExits = new Set(bands?.exits);
    const bandRoads = roads.filter(road => bandExits.has(road.a.id) || bandExits.has(road.b.id));
    const ordinaryRoads = roads.filter(road => !bandExits.has(road.a.id) && !bandExits.has(road.b.id));
    const approachArt = approachPaintings(ordinaryRoads);
    const nearestChunk = (x: number, y: number) => space.chunks.reduce((best, chunk) =>
        Math.hypot(chunk.x + 6 - x, chunk.y + 6 - y) < Math.hypot(best.x + 6 - x, best.y + 6 - y) ? chunk : best, space.chunks[0]!);
    const blockBiome = new Map<number, string>();
    const biomeNear = (x: number, y: number) => {
        const key = Math.floor(x / 4) * 4096 + Math.floor(y / 4);
        let biome = blockBiome.get(key);
        if (!biome) { biome = terrainKey(nearestChunk(Math.floor(x / 4) * 4 + 2, Math.floor(y / 4) * 4 + 2)); blockBiome.set(key, biome); }
        return biome;
    };
    const floorSource = (sector: number) => chunks.get(sector)?.floor ?? worldFloorSource(sector);
    const imageFor = (sector: number) => {
        let image = images.get(sector);
        const source=floorSource(sector);
        const loading=pending.get(sector);
        if ((image?.floorSource!==source||image.failedRevision!==undefined&&image.failedRevision!==sectorLifePaintingRevision())&&(loading?.floorSource!==source||loading.failedRevision!==undefined&&loading.failedRevision!==sectorLifePaintingRevision())) {
            // A floor decoded during the travel wait is drawn at once, on the arrival frame.
            const ready=!image&&!loading?takeWarmImage(source) as FloorImage|undefined:undefined;
            if(ready){ready.floorSource=source;decoded.add(ready);images.set(sector,ready);painting(sector,ready);revision++;return ready;}
            const created=new Image() as FloorImage;created.floorSource=source;pending.set(sector,created);
            // Keep the decoded previous floor until the new phase is ready. A
            // failed or superseded image must never blank the terrain or win late.
            whenDecoded(created,()=>{
                if(pending.get(sector)!==created) {
                    if(images.get(sector)===created) {painting(sector,created);revision++;}
                    return;
                }
                pending.delete(sector);
                if(floorSource(sector)!==source)return;
                dropPainting(sector);finishedFloors.delete(sector);images.set(sector,created);
                painting(sector,created);revision++;
            });
            if(sectorLifePainting(sector))created.onerror=()=>{
                if(pending.get(sector)!==created)return;
                const base=sectorLifePainting(sector,true);
                created.failedRevision=sectorLifePaintingRevision();
                created.onerror=null;created.src=base&&base!==source?base:sectorFloorImage(sector);
            };
            created.src=source;
            if(!image) { image=created;images.set(sector,created); }
        }
        return image!;
    };
    function fringeFor(sector: number) {
        if (coast || !sectorFloorLayout(sector)?.village) return;
        const art = material(`/sector-map/world-terrain/village-fringe-${sector}-v2.webp`);
        if (usable(art) && trailPatterns && trailPatterns[4 + sector] === trailPatterns[trailFor(sector)]) {
            trailPatterns[4 + sector] = trailPattern(output, art, trailFor(sector), true);
        }
        return art;
    }
    function painting(sector: number, image: FloorImage) {
        let result = paintings.get(sector);
        const source = liveLandscapeSource(sector);
        const authored = source ? material(source) : undefined;
        const base = source ? material(sectorFloorImage(sector)) : undefined;
        const fringe = fringeFor(sector);
        const ready = (!fringe || usable(fringe)) && (!source || usable(authored) && usable(base));
        if (!result || (ready && !finishedFloors.has(sector))) {
            dropPainting(sector);
            const scene = document.createElement('canvas'); scene.width = scene.height = Math.min(image.naturalWidth, 1200);
            const context = scene.getContext('2d')!, size = scene.width;
            context.drawImage(image, 0, 0, size, size);
            if (usable(authored) && usable(base)) paintLiveLandscape(context, size, image, base, authored);
            tintSectorBanners(context,sector,size); drawSectorRestorations(context,sector,size);
            const chunk = chunks.get(sector)!;
            const layout = chunk.mask ?? sectorWalkMask(sector, !coast);
            result = { scene, roads: new Map() };
            for (const mouth of approaches.byChunk.get(sector) ?? []) for (const exit of mouth.exits) {
                if (layout?.[Math.floor(exit.tile / 12)]?.[exit.tile % 12] !== '=') continue;
                const road = space.roads.find(r => r.a.id === exit.id || r.b.id === exit.id)!;
                const points = road.a.id === exit.id ? road.points : [...road.points].reverse();
                const straight = Math.hypot(points[1].x - points[0].x, points[1].y - points[0].y);
                const pavedSpan = points.length === 2 && straight <= 16 && trailFor(road.a.sector) === 1 && trailFor(road.b.sector) === 1;
                result.roads.set(exit.id, trailEntrance(scene, chunk, exit, straight, pavedDepth(layout!, exit), pavedSpan));
            }
            if (usable(fringe)) {
                const maskSize = fringe.naturalHeight - fringe.naturalWidth;
                context.globalCompositeOperation = 'destination-in';
                context.drawImage(fringe, 0, fringe.naturalWidth, maskSize, maskSize, 0, 0, size, size);
            } else if (!villageIds.has(sector)) {
                result.skirt = blendWorldFloor(scene, layout, sector, chunk.groundSamples);
            }
            if (ready) finishedFloors.add(sector); else finishedFloors.delete(sector);
            paintings.set(sector, result);
        }
        return result;
    }
    function fieldPainting(image: HTMLImageElement, shadow: boolean, fine: boolean, regional: boolean) {
        const field = document.createElement('canvas');
        const size = field.width = field.height = 1024;
        const context = field.getContext('2d')!;
        const divisions = fine ? 4 : 3, step = size / divisions;
        for (let y = 0; y < divisions; y++) for (let x = 0; x < divisions; x++) {
            context.save(); context.translate((x + .5) * step, (y + .5) * step);
            context.scale(x % 2 ? -1 : 1, y % 2 ? -1 : 1);
            if (regional) {
                const swatch = image.naturalHeight - image.naturalWidth;
                context.drawImage(image, swatch, image.naturalWidth, swatch, swatch, -step / 2, -step / 2, step, step);
            } else context.drawImage(image, -step / 2, -step / 2, step, step);
            context.restore();
        }
        if (shadow) {
            context.globalCompositeOperation = 'saturation';
            context.fillStyle = 'rgba(128,128,128,.55)'; context.fillRect(0, 0, size, size);
            context.globalCompositeOperation = 'multiply';
            context.fillStyle = '#d8def1'; context.fillRect(0, 0, size, size);
        }
        const radius = size / 2, fade = context.createRadialGradient(radius, radius, radius * .46, radius, radius, radius);
        fade.addColorStop(0, '#fff'); fade.addColorStop(1, '#fff0');
        context.globalCompositeOperation = 'destination-in'; context.fillStyle = fade; context.fillRect(0, 0, size, size);
        return field;
    }
    function interimGrain() {
        if (groundGrain !== undefined) return groundGrain;
        const surface = document.createElement('canvas');
        const size = surface.width = surface.height = 64;
        const ctx = surface.getContext('2d')!, pixels = ctx.createImageData(size, size);
        for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
            const grain = hash(x, y) * .37 + hash(Math.floor(x / 4), Math.floor(y / 4)) * .63;
            const i = (y * size + x) * 4;
            pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = grain > .5 ? 210 : 17;
            pixels.data[i + 3] = Math.abs(grain - .5) * 106;
        }
        ctx.putImageData(pixels, 0, 0);
        groundGrain = output.createPattern(surface, 'repeat') ?? null;
        groundGrain?.setTransform(new DOMMatrix().scale(2 / size));
        return groundGrain;
    }
    function drawRim(ctx: CanvasRenderingContext2D, biome: string, x: number, y: number, size: number, variant: number, mirrored = false) {
        ctx.save(); ctx.translate(x, y);
        if (mirrored) ctx.scale(-1, 1);
        const atlas = material('/sector-map/world-terrain/verge-v1.webp');
        if (usable(atlas)) {
            const cell = atlas.naturalWidth / 4;
            ctx.drawImage(atlas, variant * cell, vergeRow(biome) * cell, cell, cell, -size / 2, -size * .86, size, size);
        }
        ctx.restore();
    }
    /** Paints the world rectangle [left, right) x [top, bottom) through `ctx`, already in world units. */
    function paint(ctx: CanvasRenderingContext2D, left: number, top: number, right: number, bottom: number) {
        const visible = space.chunks.filter(c => c.x < right + 3 && c.x + 12 > left - 3 && c.y < bottom + 3 && c.y + 12 > top - 3);
        // Overlapping feathered fields have fixed world coordinates and blend biome boundaries.
        ctx.fillStyle = '#3b4238'; ctx.fillRect(left, top, right - left, bottom - top);
        let interim = false;
        for (let y = Math.floor((top - 10) / 5) * 5; y < bottom + 10; y += 5) for (let x = Math.floor((left - 10) / 5) * 5; x < right + 10; x += 5) {
            const chunk = nearestChunk(x, y), key = terrainKey(chunk), shadow = !coast && sectorBiomeOf(chunk.sector) === 'shadow';
            const fine = villages.some(v => Math.hypot(v.x + 6 - x, v.y + 6 - y) < 22);
            const soil = fine ? fringeFor(chunk.sector) : undefined;
            const fieldKey = usable(soil) ? soil.src : key + (shadow ? '-shade' : '') + (fine ? '-fine' : '');
            let field = ground.get(fieldKey);
            if (!field) {
                const source = usable(soil) ? soil : material(`/sector-map/world-terrain/${key}.webp`);
                if (usable(source)) { field = fieldPainting(source, shadow && !usable(soil), fine, source === soil); ground.set(fieldKey, field); }
            }
            const radius = 5.1 + hash(x + 11, y) * .8;
            const px = x + (hash(x + 9, y) - .5) * 2, py = y + (hash(y - 8, x) - .5) * 2;
            if (field) {
                ctx.save(); ctx.translate(px, py); ctx.rotate(hash(x + 3, y + 5) * Math.PI * 2);
                ctx.drawImage(field, -radius, -radius, radius * 2, radius * 2); ctx.restore();
            } else {
                interim = true;
                const color = colors[chunk.biome ?? sectorBiomeOf(chunk.sector)] ?? colors.central;
                const fade = ctx.createRadialGradient(px, py, 3.4, px, py, radius);
                fade.addColorStop(0, color); fade.addColorStop(1, color + '00');
                ctx.fillStyle = fade; ctx.fillRect(px - radius, py - radius, radius * 2, radius * 2);
            }
        }
        // Keep the first frame textured even if the full ground art is still decoding.
        const grain = interim && interimGrain();
        if (grain) { ctx.fillStyle = grain; ctx.fillRect(left, top, right - left, bottom - top); }
        // One landscape per village. Its feathered slopes extend across the sector
        // boundary; world roads and neighboring floor paintings sit above it.
        for (const chunk of villages) {
            if (chunk.x + 22 <= left || chunk.x - 10 >= right || chunk.y + 22 <= top || chunk.y - 10 >= bottom) continue;
            const fringe = fringeFor(chunk.sector);
            if (usable(fringe)) ctx.drawImage(fringe, 0, 0, fringe.naturalWidth, fringe.naturalWidth, chunk.x - 10, chunk.y - 10, 32, 32);
        }
        const floors = visible.flatMap(chunk => {
            const image = images.get(chunk.sector);
            return usable(image) ? [{ chunk, art: painting(chunk.sector, image) }] : [];
        });
        for (const { chunk, art } of floors) if (art.skirt) {
            ctx.drawImage(art.skirt, chunk.x - FLOOR_SKIRT, chunk.y - FLOOR_SKIRT, 12 + 2 * FLOOR_SKIRT, 12 + 2 * FLOOR_SKIRT);
        }
        const patterns = roadSurfaces();
        if (patterns) {
            ctx.save();
            for (const strip of approaches.strips) {
                if (strip.x > right || strip.x + strip.width < left || strip.y > bottom || strip.y + strip.height < top) continue;
                ctx.fillStyle = patterns[roadRow(strip.sector)]; ctx.globalAlpha = strip.alpha;
                ctx.fillRect(strip.x, strip.y, strip.width, strip.height);
            }
            ctx.restore();
        }
        function drawRoads(group: typeof roads) {
            for (const road of group) {
                if (road.left > right + 2 || road.right < left - 2 || road.top > bottom + 2 || road.bottom < top - 2) continue;
                if (patterns) {
                    const grasses = road.brushes.grass.length ? material('/assets/harvesting/meadow-patch-fiber-v1.webp') : undefined;
                    paintTrail(ctx, patterns, road.brushes, [paintings.get(road.a.sector)?.roads.get(road.a.id),
                        paintings.get(road.b.sector)?.roads.get(road.b.id)], usable(grasses) ? grasses : undefined);
                } else {
                    ctx.beginPath(); road.points.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
                    ctx.lineWidth = .75; ctx.lineJoin = ctx.lineCap = 'round'; ctx.strokeStyle = '#897b6870'; ctx.stroke();
                }
            }
        }
        // The ordinary trail remains visible while the painting decodes. Neighbouring
        // routes retain their own surface wherever they cross the edge of a band.
        drawRoads(bandRoads);
        if (coast) {
            for (let y = Math.floor(top / bandSize) * bandSize; y < bottom; y += bandSize) {
                for (let x = Math.floor(left / bandSize) * bandSize; x < right; x += bandSize) {
                    const tile = bandTiles.get(`${x},${y}`);
                    if (!tile) continue;
                    loadedBands.add(tile);
                    const image = material('/coast-map/' + tile.image);
                    if (usable(image)) {
                        // Both sheets share exactly the same device-pixel boundary at fractional zoom.
                        const x0 = Math.round(x * tileScale), y0 = Math.round(y * tileScale);
                        ctx.drawImage(image, x0 / tileScale, y0 / tileScale,
                            (Math.round((x + bandSize) * tileScale) - x0) / tileScale,
                            (Math.round((y + bandSize) * tileScale) - y0) / tileScale);
                    }
                }
            }
        }
        drawRoads(ordinaryRoads);
        for (const scene of approachArt) {
            if (scene.x + 6 <= left || scene.x - 6 >= right || scene.y + 6 <= top || scene.y - 6 >= bottom) continue;
            const approach = material(`/sector-map/world-terrain/${scene.name}.webp`);
            if (usable(approach)) ctx.drawImage(approach, scene.x - 6, scene.y - 6, 12, 12);
        }
        // Only maps already requested: the camera's own neighbourhood decides what loads (see draw).
        for (const { chunk, art } of floors) ctx.drawImage(art.scene, chunk.x, chunk.y, 12, 12);
        // Feathered ends meet the floor paintings inside their road mouths.
        for (const plate of paintedRoads) {
            if (plate.x >= right || plate.x + plate.width <= left || plate.y >= bottom || plate.y + plate.height <= top) continue;
            const image = material('/coast-map/' + plate.image);
            if (usable(image)) ctx.drawImage(image, plate.x, plate.y, plate.width, plate.height);
        }
        const rimAt = terrainRim(terrain, visible, !!coast);
        const borderCell = (x: number, y: number) => visible.some(c => x >= c.x && x < c.x + 12 && y >= c.y && y < c.y + 12
            && (x === c.x || x === c.x + 11 || y === c.y || y === c.y + 11));
        for (let y = Math.floor(top) - 2; y < bottom + 2; y++) for (let x = Math.floor(left) - 2; x < right + 2; x++) {
            const rim = rimAt(x, y);
            if (!rim || paintedGroundAt(x + .5, y + .5)) continue;
            // The bridge and its rails already explain the missing side steps at the deck.
            if (crossings.some(c => Math.abs(c.x - x - .5) < 2 && Math.abs(c.y - y - .5) < 2)) continue;
            const biome = biomeNear(x + .5, y + .5), noise = hash(x, y);
            const outside = rim.material === 'frontier';
            const foot = rimFoot(x, y, rim, hash(y, x), noise);
            const variant = Math.floor(hash(x + 17, y - 9) * 4);
            const height = hash(x - 2, y + 7);
            const size = (outside ? 1.14 : .89) + height * .57;
            // Authored tree groves carry their own canopy. Only add low cover at their feet.
            const understory = rim.material === 'trees' || outside && forestGround(biome);
            if (forestGround(biome) && (outside || borderCell(x, y)) && noise < .42) continue;
            drawRim(ctx, biome, foot.x, foot.y, understory ? size * .75 : size,
                understory && biome === 'snow' ? 3 : variant, noise < .5);
        }
        const trees = material('/sector-map/world-terrain/conifer-rim-v1.webp');
        if (usable(trees)) visitForestRim(terrain, biomeNear, left, top, right, bottom, (x, y, size, variant) => {
            if (paintedGroundAt(x, y)) return;
            const cell = trees.naturalWidth / 3;
            ctx.drawImage(trees, variant % 3 * cell, Math.floor(variant / 3) * cell, cell, cell,
                x - size / 2, y - size, size, size);
        });
        // An outside span can straddle the edge of the painting. Both ends of
        // its deck must sit above the ground, including the village-side bank.
        for (const crossing of crossings) {
            if (crossing.x < left - 2 || crossing.x > right + 2 || crossing.y < top - 2 || crossing.y > bottom + 2) continue;
            const timber = coast || villageCrossings.has(crossing);
            const bridge = material(timber ? '/coast-map/trail-bridge.webp' : '/sector-map/world-terrain/fieldstone-overpass-v1.webp');
            if (!usable(bridge)) continue;
            ctx.save(); ctx.translate(crossing.x, crossing.y);
            if (!crossing.horizontal) ctx.rotate(Math.PI / 2);
            const width = timber ? 2.42 : 3.4;
            ctx.drawImage(bridge, -width / 2, -.65, width, 1.4); ctx.restore();
        }
        // Scraped earth is painted into the same cached ground as the sector.
        // It has no upright sprite, shadow, interaction marker or collision.
        for(const chunk of visible)for(const mark of sectorGroundMarks(chunk.sector)) {
            if(!isWalkableTile(chunk.sector,mark.tile))continue;
            ctx.save();ctx.translate(chunk.x+mark.tile%12+.5,chunk.y+Math.floor(mark.tile/12)+.5);ctx.rotate(mark.direction??hash(mark.tile,mark.seed)*Math.PI);
            ctx.globalCompositeOperation='multiply';ctx.globalAlpha=mark.fade*(mark.worked?.6:.3);ctx.strokeStyle='#514635';ctx.lineWidth=.055;ctx.lineCap='round';
            if(mark.worked){ctx.globalCompositeOperation='source-over';ctx.scale(1,.7);const soil=ctx.createRadialGradient(0,0,.08,0,0,.45);soil.addColorStop(0,'#81704e');soil.addColorStop(1,'#81704e00');ctx.fillStyle=soil;ctx.fillRect(-.5,-.5,1,1);}
            else if(mark.direction===undefined)for(const offset of [-.18,0,.16]){ctx.beginPath();ctx.moveTo(-.3,offset);ctx.quadraticCurveTo(-.06,offset-.11,.29,offset+.05);ctx.stroke();}
            else {ctx.fillStyle=ctx.strokeStyle;for(const side of [-1,1]){ctx.beginPath();ctx.ellipse(side*.11,side*.12,.055,.13,0,0,Math.PI*2);ctx.fill();}}
            ctx.restore();
        }
        // A low rock line where two walkable-looking strips touch without a step between them.
        for (const wall of walls) {
            if (wall.x < left - 1 || wall.x > right + 1 || wall.y < top - 1 || wall.y > bottom + 1) continue;
            if (paintedGroundAt(wall.x, wall.y)) continue;
            const biome = biomeNear(wall.x, wall.y);
            const atlas = material('/sector-map/world-terrain/verge-v1.webp');
            if (!usable(atlas)) continue;
            const cell = atlas.naturalWidth / 4;
            ctx.save(); ctx.translate(wall.x, wall.y);
            if (!wall.horizontal) ctx.rotate(Math.PI / 2);
            ctx.drawImage(atlas, 2 * cell, (vergeRow(biome) + .40) * cell, cell, .30 * cell, -.53, -.11, 1.06, .22);
            ctx.restore();
        }
    }
    /** Rasters one fixed world tile at the current scale. Tiles meet exactly: each is the whole picture, shifted by whole pixels. */
    function renderTile(i: number, j: number) {
        let tile = tiles.get(tileKey(i, j));
        if (!tile) {
            const surface = spare.pop() ?? document.createElement('canvas'); surface.width = surface.height = TILE;
            tile = { surface, revision, i, j }; tiles.set(tileKey(i, j), tile);
        }
        const context = tile.surface.getContext('2d')!;
        context.setTransform(1, 0, 0, 1, 0, 0); context.clearRect(0, 0, TILE, TILE);
        context.setTransform(tileScale, 0, 0, tileScale, -i * TILE, -j * TILE);
        paint(context, i * TILE / tileScale, j * TILE / tileScale, (i + 1) * TILE / tileScale, (j + 1) * TILE / tileScale);
        tile.revision = revision;
        return tile;
    }
    function draw(position: WorldPoint, sector: number, zoom = 1) {
        if(bannerVersion!==sectorBannerRevision()){bannerVersion=sectorBannerRevision();clearPaintings();revision++;}
        if(restorationVersion!==sectorRestorationRevision()){restorationVersion=sectorRestorationRevision();clearPaintings();revision++;}
        if(groundVersion!==sectorGroundRevision()){groundVersion=sectorGroundRevision();revision++;}
        if (!resize) { width = canvas.clientWidth; height = canvas.clientHeight; }
        const tilePx = worldTilePx(width, height, zoom), dpr = Math.min(devicePixelRatio, 2), scale = tilePx * dpr;
        // The painting is static: actors/weather animate in separate DOM layers.
        // Keep the raster while idle; image arrivals, camera, zoom, zone or size invalidate it.
        const signature = `${position.x}:${position.y}:${sector}:${width}:${height}:${tilePx}:${dpr}:${revision}:${sectorLifePaintingRevision()}`;
        if (signature === lastDraw && lastView) return lastView;
        if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) { canvas.width = Math.round(width * dpr); canvas.height = Math.round(height * dpr); }
        if (scale !== tileScale) { for (const tile of tiles.values()) release(tile.surface); tiles.clear(); tileScale = scale; tileRange = NaN; }
        const left = position.x - width / tilePx / 2, right = position.x + width / tilePx / 2;
        const top = position.y - height / tilePx / 2, bottom = position.y + height / tilePx / 2;
        const within = (margin: number) => space.chunks.filter(c => c.x < right + margin && c.x + 12 > left - margin && c.y < bottom + margin && c.y + 12 > top - margin);
        // The next floor is asked for well before it scrolls in. Two tiles of margin was a
        // fraction of a second at a run, and a phone could not download a ~240 KB floor in
        // that time, so the sector came in as bare ground. Most roads between sectors are
        // about 16 tiles, so up to 3 neighbours can be in reach on arrival in either world.
        // That stays within the 4 floors the eviction below already keeps.
        const ahead = within(WORLD_FLOOR_LOOKAHEAD_TILES);
        const current = chunks.get(sector)!; imageFor(sector);
        for (const chunk of ahead) imageFor(chunk.sector);
        // The terrain snaps to whole device pixels (at most half a pixel off), so cached
        // tiles land crisply and meet exactly. The DOM overlay keeps the exact camera.
        const originX = Math.round(position.x * scale - canvas.width / 2), originY = Math.round(position.y * scale - canvas.height / 2);
        const i0 = Math.floor(originX / TILE), i1 = Math.floor((originX + canvas.width - 1) / TILE);
        const j0 = Math.floor(originY / TILE), j1 = Math.floor((originY + canvas.height - 1) / TILE);
        // Only the screen and the ring around it stay cached, checked when the screen
        // crosses into a new tile rather than every frame. This runs before any tile is
        // painted, so the tiles it lets go are the canvases the new ground reuses.
        if (tileKey(i0, j0) !== tileRange) {
            if (coast) {
                const lookahead = 6;
                for (let y = Math.floor((top - lookahead) / bandSize) * bandSize; y < bottom + lookahead; y += bandSize) {
                    for (let x = Math.floor((left - lookahead) / bandSize) * bandSize; x < right + lookahead; x += bandSize) {
                        const sheet = bandTiles.get(`${x},${y}`);
                        if (!sheet) continue;
                        loadedBands.add(sheet);
                        material('/coast-map/' + sheet.image);
                    }
                }
            }
            // Keep nearby sheets for the next steps and release the decoded bitmaps behind us.
            for (const tile of loadedBands) {
                if (tile.x < right + bandSize && tile.x + bandSize > left - bandSize &&
                    tile.y < bottom + bandSize && tile.y + bandSize > top - bandSize) continue;
                materials.delete('/coast-map/' + tile.image);
                loadedBands.delete(tile);
            }
            tileRange = tileKey(i0, j0); canvasBudget = (Math.ceil(canvas.width / TILE) + 3) * (Math.ceil(canvas.height / TILE) + 3);
            for (const [key, tile] of tiles) if (tile.i < i0 - 1 || tile.i > i1 + 1 || tile.j < j0 - 1 || tile.j > j1 + 1) { tiles.delete(key); release(tile.surface); }
            while (spare.length && tiles.size + spare.length > canvasBudget) shrink(spare.pop()!);
        }
        output.setTransform(1, 0, 0, 1, 0, 0); output.clearRect(0, 0, canvas.width, canvas.height);
        // A tile on screen is always drawn; a stale one (a map or texture arrived since)
        // is repainted within a few milliseconds a frame, then the ring just off screen,
        // so walking onto new ground rarely waits for a tile.
        const started = performance.now(), budget = () => performance.now() - started < 4;
        let behind = false, repaintedVisible = false;
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
            let tile = tiles.get(tileKey(i, j));
            if (!tile || (tile.revision !== revision && (!repaintedVisible || budget()))) {
                tile = renderTile(i, j); repaintedVisible = true;
            }
            else if (tile.revision !== revision) behind = true;
            output.drawImage(tile.surface, i * TILE - originX, j * TILE - originY);
        }
        if (bands) {
            const ready = !behind && usable(images.get(sector)) && [...loadedBands].every(sheet =>
                sheet.x >= right || sheet.x + bandSize <= left || sheet.y >= bottom || sheet.y + bandSize <= top ||
                usable(materials.get('/coast-map/' + sheet.image)));
            const state = ready ? 'ready' : 'loading';
            if (canvas.dataset.groundPaint !== state) canvas.dataset.groundPaint = state;
        }
        for (let j = j0 - 1; j <= j1 + 1; j++) for (let i = i0 - 1; i <= i1 + 1; i++) {
            if (tiles.get(tileKey(i, j))?.revision === revision) continue;
            if (budget()) renderTile(i, j); else behind = true;
        }
        const keep = new Set(ahead.map(c => c.sector)); keep.add(sector);
        for (const id of images.keys()) if (!keep.has(id) && images.size > 4) {
            // A floor painting is the size of its map (several MB); free it now, not at the next GC.
            dropPainting(id);
            images.delete(id);pending.delete(id);finishedFloors.delete(id);
            const source = liveLandscapeSource(id);
            if (source) {
                materials.delete(source);
                materials.delete(sectorFloorImage(id));
            }
            forgetDisplayedSectorFloor(images,id);
        }
        // With tiles still stale, the next frame repaints even if nothing moved.
        lastDraw = behind ? '' : signature;
        const shown=images.get(sector);if(!behind&&usable(shown))recordDisplayedSectorFloor(images,sector,shown.currentSrc||shown.src);
        return lastView = { tilePx, chunk: current, crossings, x: width / 2 + (current.x - position.x) * tilePx, y: height / 2 + (current.y - position.y) * tilePx };
    }
    return { draw, chunks, get imageCount() { return images.size; }, dispose() {
        forgetDisplayedFloors(images);
        resize?.disconnect();
        // Shrink every offscreen canvas this renderer made, so leaving the world returns its GPU memory at once.
        for (const surface of [...[...tiles.values()].map(tile => tile.surface), ...spare, ...ground.values()]) shrink(surface);
        clearPaintings(); tiles.clear(); spare.length = 0; images.clear();pending.clear(); materials.clear(); ground.clear(); finishedFloors.clear(); trailPatterns = undefined; blockBiome.clear();
    } };
}
