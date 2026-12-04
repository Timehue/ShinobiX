import type { ContinuousWorldSpace, WorldChunk, WorldPoint } from '../../../shared/continuous-world-space';
import type { WorldNavigation } from '../../../shared/continuous-world-navigation';
import { sectorWalkMask,isWalkableTile } from '../../../shared/sector-walk-mask';
import { sectorBiomeOf } from '../../../shared/sector-geo';
import { coastRegionOf } from '../../../shared/world-maps';
import { sectorFloorImage } from './sector-floor-layout';
import { sectorLifePainting,sectorLifePaintingRevision,sectorGroundMarks,sectorGroundRevision } from './sector-life-art';
import { worldRoadCrossings } from '../../../shared/world-road-crossings';
import { sectorBannerRevision,tintSectorBanners } from './sector-banner';
import { drawSectorRestorations,sectorRestorationRevision } from './sector-restoration-art';
import {recordDisplayedSectorFloor,forgetDisplayedSectorFloor,forgetDisplayedFloors} from './sector-displayed-floor';
import { MOLTEN_ROCK_LIMIT, moltenShare, rockWindows } from './continuous-world-rock';
import { takeWarmImage, worldFloorSource, worldTerrainName } from './world-floor-warm';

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
/** [farthest, closest] zoom for a view; 1 is the default scale. Never farther than the default where it already fits. */
export function worldZoomRange(width: number, height: number): [number, number] {
    if (!(width > 0 && height > 0)) return [1, WORLD_ZOOM_IN];
    const base = width / worldTilesAcross(width);
    return [Math.min(1, Math.min(width, height) / WORLD_ZOOM_OUT_TILES / base), WORLD_ZOOM_IN];
}
/** Pixels per world tile at a zoom, held inside the view's range. */
export function worldTilePx(width: number, height: number, zoom = 1) {
    if (!(width > 0)) return 0;
    const [far, near] = worldZoomRange(width, height);
    return width / worldTilesAcross(width) * Math.min(near, Math.max(far, zoom));
}
/** A box [left, top, right, bottom] in tiles, measured from the player's feet. */
export type LeanBox = number[];
// Ground samples measured on 300 px proofs of the existing square Coast paintings.
const coastBrushes = [
    [[101,125,76], [101,171,108], [103,155,129], [103,27,148]],
    [[111,52,64], [111,119,151], [112,143,131], [112,187,166]],
    [[121,104,153], [121,125,180], [122,89,177], [122,130,183]],
    [[131,58,148], [131,114,170], [132,138,166], [132,175,187]],
    [[142,79,149], [142,113,155], [142,150,170], [142,182,155]],
] as const;
/** Assemble the field once from the original paint. Release the small brush canvases afterwards. */
function paintCoastGround(ctx: CanvasRenderingContext2D, region: number, floors: HTMLImageElement[]) {
    const size = ctx.canvas.width, cell = 213, radius = cell / 2;
    const brushes = coastBrushes[region - 1]!.map(([, x, y], i) => {
        const brush = document.createElement('canvas'); brush.width = brush.height = cell;
        const context = brush.getContext('2d')!, floor = floors[i], unit = floor.naturalWidth / 300;
        context.drawImage(floor, Math.round(x * unit), Math.round(y * unit), Math.round(65 * unit), Math.round(65 * unit), 0, 0, cell, cell);
        const fade = context.createRadialGradient(radius, radius, radius - 25, radius, radius, radius);
        fade.addColorStop(0, '#fff'); fade.addColorStop(1, '#fff0'); context.globalCompositeOperation = 'destination-in';
        context.fillStyle = fade; context.fillRect(0, 0, cell, cell);
        return brush;
    });
    let seed = [731, 1668815131, 3914624859, 3553953179, 2772032475][region - 1]!;
    const random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 2 ** 32;
    for (let row = 0; row < 12; row++) for (let col = 0; col < 12; col++) {
        const brush = Math.floor(random() * 4), flip = random() < .5;
        const x = col * size / 12 + Math.floor(random() * 38), y = row * size / 12 + Math.floor(random() * 38);
        // A sample crossing the rim also paints the opposite rim, making the field tileable.
        for (let left = x; left + cell > 0; left -= size) for (let top = y; top + cell > 0; top -= size) {
            ctx.save(); ctx.translate(flip ? left + cell : left, top);
            if (flip) ctx.scale(-1, 1);
            ctx.drawImage(brushes[brush], 0, 0);
            ctx.restore();
        }
    }
    for (const brush of brushes) brush.width = brush.height = 0;
}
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
    navigation: Pick<WorldNavigation, 'terrain' | 'boundaries' | 'walls'> = { terrain: { kind: () => 0 }, boundaries: [], walls: [] }) {
    const { terrain, boundaries, walls } = navigation;
    /** True when no walkable or painted ground lies within `r` cells: safe to draw closed terrain. */
    const closedAround = (x: number, y: number, r: number) => {
        for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (terrain.kind(x + dx, y + dy)) return false;
        return true;
    };
    const output = canvas.getContext('2d')!;
    type FloorImage=HTMLImageElement&{floorSource:string;failedRevision?:number};
    const images = new Map<number, FloorImage>(), pending=new Map<number,FloorImage>(), ground = new Map<string, HTMLCanvasElement>(), rock = new Map<string, HTMLCanvasElement>();
    const roadTextures = new Map<number, CanvasPattern>(), chunks = new Map(space.chunks.map(c => [c.sector, c]));
    const coast = space.chunks[0]?.floor?.startsWith('/coast-map/');
    const terrainKey = (chunk: WorldChunk) => coast ? String(coastRegionOf(chunk.sector)) : chunk.biome ?? sectorBiomeOf(chunk.sector);
    const materials = new Map<string, HTMLImageElement>(), fieldSources = new Map<string, string>();
    const paintings = new Map<number, HTMLCanvasElement>();
    const crossings = worldRoadCrossings(space.roads);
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
    const roads = space.roads.map(r => ({ ...r, left: Math.min(...r.points.map(p => p.x)), right: Math.max(...r.points.map(p => p.x)),
        top: Math.min(...r.points.map(p => p.y)), bottom: Math.max(...r.points.map(p => p.y)) }));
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
            if(ready){ready.floorSource=source;decoded.add(ready);images.set(sector,ready);revision++;return ready;}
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
                const old=paintings.get(sector);if(old)shrink(old);
                paintings.delete(sector);roadTextures.delete(sector);images.set(sector,created);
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
    function painting(sector: number, image: HTMLImageElement) {
        let result = paintings.get(sector);
        if (!result) {
            result = document.createElement('canvas'); result.width = result.height = image.naturalWidth;
            const context = result.getContext('2d')!, size = result.width, feather = size / 12 * .65;
            context.drawImage(image, 0, 0); tintSectorBanners(context,sector,size); drawSectorRestorations(context,sector,size); context.globalCompositeOperation = 'destination-in';
            for (const horizontal of [true, false]) {
                const fade = context.createLinearGradient(0, 0, horizontal ? size : 0, horizontal ? 0 : size);
                fade.addColorStop(0, '#fff0'); fade.addColorStop(feather / size, '#fff'); fade.addColorStop(1 - feather / size, '#fff'); fade.addColorStop(1, '#fff0');
                context.fillStyle = fade; context.fillRect(0, 0, size, size);
            }
            paintings.set(sector, result);
        }
        return result;
    }
    function patch(image: HTMLImageElement, tile: number, feather = false, span = 1) {
        const result = document.createElement('canvas'); result.width = result.height = 128 * span;
        const context = result.getContext('2d')!, size = image.naturalWidth / 12;
        context.drawImage(image, tile % 12 * size, Math.floor(tile / 12) * size, size * span, size * span, 0, 0, result.width, result.height);
        if (feather) {
            context.globalCompositeOperation = 'destination-in';
            const radius = result.width / 2;
            const gradient = context.createRadialGradient(radius, radius, radius * .75, radius, radius, radius); gradient.addColorStop(0, '#fff'); gradient.addColorStop(1, '#fff0');
            context.fillStyle = gradient; context.fillRect(0, 0, result.width, result.height);
        }
        return result;
    }
    function fieldPainting(image: HTMLImageElement | ((ctx: CanvasRenderingContext2D) => void), tile?: number) {
        const field = document.createElement('canvas');
        const size = field.width = field.height = coast ? 1152 : 768;
        const context = field.getContext('2d')!;
        if (typeof image === 'function') image(context);
        else if (tile === undefined) context.drawImage(image, 0, 0, size, size);
        else { context.fillStyle = context.createPattern(patch(image, tile), 'repeat')!; context.fillRect(0, 0, size, size); }
        const radius = size / 2, fade = context.createRadialGradient(radius, radius, radius * 310 / 384, radius, radius, radius);
        fade.addColorStop(0, '#fff'); fade.addColorStop(1, '#fff0');
        context.globalCompositeOperation = 'destination-in'; context.fillStyle = fade; context.fillRect(0, 0, size, size);
        return field;
    }
    function texture(chunk: WorldChunk, image: HTMLImageElement) {
        const biome = terrainKey(chunk), mask = chunk.mask ?? sectorWalkMask(chunk.sector);
        if (!mask || !usable(image)) return;
        const terrain = coast ? image : material(`/sector-map/world-terrain/${worldTerrainName(chunk.sector, biome)}.webp`);
        const ready = usable(terrain), sourceKey = coast ? biome : ready ? terrain.src : image.src;
        // Until the material arrives, the first map's stand-in holds. Each map of the biome
        // used to rebuild it from its own art in turn, every frame, so the screen never went
        // idle (and never would, had the material's request failed).
        if (fieldSources.get(biome) !== sourceKey && (ready || !fieldSources.has(biome))) {
            if (!coast) {
                const candidates = ready ? [] : mask.flatMap((row, y) => [...row].flatMap((c, x) => c === '.' ? [{ tile: y * 12 + x,
                    score: [-1, 0, 1].flatMap(dy => [-1, 0, 1].map(dx => mask[y + dy]?.[x + dx] === '.' ? 1 : 0)).reduce<number>((a, b) => a + b, 0) }] : []));
                candidates.sort((a, b) => b.score - a.score);
                const replaced = ground.get(biome); if (replaced) shrink(replaced);
                ground.set(biome, ready ? fieldPainting(terrain) : fieldPainting(image, candidates[0]?.tile ?? 78));
            }
            fieldSources.set(biome, sourceKey);
            // The densest blocked window, unless it is a lava pool (see continuous-world-rock.ts).
            for (const cliff of rockWindows(mask).slice(0, 12)) {
                const sprite = patch(image, cliff, true, 3);
                let molten = 0;
                try { molten = moltenShare(sprite.getContext('2d')!.getImageData(0, 0, sprite.width, sprite.height).data); } catch { /* unreadable: keep it */ }
                if (molten > MOLTEN_ROCK_LIMIT) { shrink(sprite); continue; }
                const old = rock.get(biome); if (old) shrink(old); rock.set(biome, sprite); break;
            }
            revision++;
        }
    }
    /** Paints the world rectangle [left, right) x [top, bottom) through `ctx`, already in world units. */
    function paint(ctx: CanvasRenderingContext2D, left: number, top: number, right: number, bottom: number) {
        const visible = space.chunks.filter(c => c.x < right + 2 && c.x + 12 > left - 2 && c.y < bottom + 2 && c.y + 12 > top - 2);
        // Overlapping feathered fields have fixed world coordinates and blend biome boundaries.
        ctx.fillStyle = '#3b4238'; ctx.fillRect(left, top, right - left, bottom - top);
        for (let y = Math.floor(top / 8) * 8 - 8; y < bottom + 8; y += 8) for (let x = Math.floor(left / 8) * 8 - 8; x < right + 8; x += 8) {
            const chunk = nearestChunk(x, y), biome = chunk.biome ?? sectorBiomeOf(chunk.sector), key = terrainKey(chunk);
            let field = ground.get(key);
            if (coast && !field) {
                const region = Number(key);
                const sources = coastBrushes[region - 1]!.map(([id]) => `/coast-map/s${id}.webp`);
                const floors = sources.map(material);
                if (floors.every(usable)) {
                    field = fieldPainting(context => paintCoastGround(context, region, floors));
                    ground.set(key, field);
                    for (const source of sources) materials.delete(source);
                }
            }
            if (coast && field) {
                ctx.save(); ctx.translate(x, y); ctx.rotate(Math.floor(hash(x, y) * 4) * Math.PI / 2);
                ctx.drawImage(field, -8, -8, 16, 16); ctx.restore();
            } else if (field) ctx.drawImage(field, x - 8, y - 8, 16, 16);
            else { const fade = ctx.createRadialGradient(x, y, 5.5, x, y, 8); fade.addColorStop(0, colors[biome]!); fade.addColorStop(1, `${colors[biome]}00`); ctx.fillStyle = fade; ctx.fillRect(x - 8, y - 8, 16, 16); }
        }
        // Closed terrain is visible as organic cliff clusters; open land and roads stay clear.
        for (let y = Math.floor(top / 3) * 3 - 3; y < bottom + 3; y += 3) for (let x = Math.floor(left / 3) * 3 - 3; x < right + 3; x += 3) {
            const n = hash(x, y), px = x + n * 1.3, py = y + hash(y, x) * 1.3;
            if ((coast && n < .68) || !closedAround(Math.floor(px), Math.floor(py), 2)) continue;
            const key = biomeNear(px, py);
            if (coast) {
                const relief = material(`/coast-map/trail-relief-${key}.webp`);
                if (usable(relief)) ctx.drawImage(relief, px - 1.5, py - 1.5, 3, 3);
                continue;
            }
            const sprite = rock.get(key); if (!sprite) continue;
            const size = 3.6 + n * .5; ctx.save(); ctx.translate(px, py); ctx.rotate(Math.floor(n * 4) * Math.PI / 2); ctx.drawImage(sprite, -size / 2, -size / 2, size, size); ctx.restore();
        }
        // A rocky rim on closed ground beside open land, so every edge reads as a wall.
        if (!coast) for (let y = Math.floor(top) - 1; y < bottom + 1; y++) for (let x = Math.floor(left) - 1; x < right + 1; x++) {
            if (terrain.kind(x, y) || closedAround(x, y, 1)) continue;
            const sprite = rock.get(biomeNear(x, y)); if (!sprite) continue;
            const n = hash(x, y), size = 1.55 + n * .45;
            ctx.save(); ctx.translate(x + .5 + (n - .5) * .3, y + .5 + (hash(y, x) - .5) * .3); ctx.rotate(Math.floor(n * 4) * Math.PI / 2);
            ctx.drawImage(sprite, -size / 2, -size / 2, size, size); ctx.restore();
        }
        for (const road of roads) {
            if (road.left > right + 2 || road.right < left - 2 || road.top > bottom + 2 || road.bottom < top - 2) continue;
            if (coast) {
                const region = coastRegionOf(road.a.sector);
                const straight = material(`/coast-map/trail-straight-${region}.webp`);
                let trail = roadTextures.get(region);
                if (!trail && usable(straight)) {
                    trail = ctx.createPattern(straight, 'repeat')!;
                    trail.setTransform(new DOMMatrix().translate(0, -.8).scale(1 / 64, 1.6 / straight.naturalHeight));
                    roadTextures.set(region, trail);
                }
                for (let i = 1; i < road.points.length; i++) {
                    const a = road.points[i - 1], b = road.points[i];
                    ctx.save(); ctx.translate(a.x, a.y); ctx.rotate(Math.atan2(b.y - a.y, b.x - a.x));
                    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.hypot(b.x - a.x, b.y - a.y), 0);
                    ctx.lineCap = 'butt'; ctx.lineWidth = trail ? 1.6 : .65;
                    ctx.strokeStyle = trail ?? '#a69576'; ctx.stroke(); ctx.restore();
                }
                const corner = material(`/coast-map/trail-corner-${region}.webp`);
                for (let i = 1; usable(corner) && i < road.points.length - 1; i++) {
                    const a = road.points[i - 1], b = road.points[i], c = road.points[i + 1];
                    // The source elbow opens north and west. Rotate its bisector onto the two road arms.
                    const dx = Math.sign(a.x - b.x) + Math.sign(c.x - b.x), dy = Math.sign(a.y - b.y) + Math.sign(c.y - b.y);
                    if (!dx || !dy) continue;
                    ctx.save(); ctx.translate(b.x, b.y); ctx.rotate(Math.atan2(dy, dx) + Math.PI * .75);
                    ctx.drawImage(corner, -1.5, -1.5, 3, 3); ctx.restore();
                }
                continue;
            }
            const image = images.get(road.a.sector) ?? images.get(road.b.sector);
            const source = images.has(road.a.sector) ? road.a : road.b;
            let pattern = roadTextures.get(source.sector);
            if (!pattern && usable(image)) { pattern = ctx.createPattern(patch(image, source.tile), 'repeat')!; pattern.setTransform(new DOMMatrix().scale(1 / 128)); roadTextures.set(source.sector, pattern); }
            ctx.beginPath(); road.points.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)); ctx.lineJoin = 'round'; ctx.lineCap = 'round';
            ctx.strokeStyle = '#28291f66'; ctx.lineWidth = 1.45; ctx.stroke(); ctx.strokeStyle = pattern ?? '#8f8773'; ctx.lineWidth = 1.1; ctx.stroke();
        }
        for (const crossing of crossings) {
            if (crossing.x < left - 2 || crossing.x > right + 2 || crossing.y < top - 2 || crossing.y > bottom + 2) continue;
            const road = roads.find(r => `${r.a.sector}-${r.b.sector}` === crossing.over)!;
            const pattern = roadTextures.get(road.a.sector) ?? roadTextures.get(road.b.sector);
            ctx.save(); ctx.translate(crossing.x, crossing.y); if (!crossing.horizontal) ctx.rotate(Math.PI / 2);
            if (coast) {
                const bridge = material('/coast-map/trail-bridge.webp');
                if (usable(bridge)) ctx.drawImage(bridge, -1.21, -.65, 2.42, 1.4);
                ctx.restore(); continue;
            }
            ctx.fillStyle = '#101715a8'; ctx.fillRect(-1.7, -.8, 3.4, 1.9);
            ctx.fillStyle = pattern ?? '#8f8773'; ctx.fillRect(-1.7, -.65, 3.4, 1.3);
            // Paired stone parapets and their cast shadows identify a raised deck.
            for (const y of [-.7, .6]) { ctx.fillStyle = '#302e25'; ctx.fillRect(-1.75, y, 3.5, .16); ctx.fillStyle = pattern ?? '#aaa392'; ctx.fillRect(-1.75, y - .06, 3.5, .12); }
            ctx.restore();
        }
        // Only maps already requested: the camera's own neighbourhood decides what loads (see draw).
        for (const chunk of visible) { const image = images.get(chunk.sector); if (usable(image)) ctx.drawImage(painting(chunk.sector, image), chunk.x, chunk.y, 12, 12); }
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
            const sprite = rock.get(biomeNear(wall.x, wall.y)); if (!sprite) continue;
            for (const offset of [-.25, .25]) {
                const x = wall.horizontal ? wall.x + offset : wall.x, y = wall.horizontal ? wall.y : wall.y + offset;
                ctx.drawImage(sprite, x - .38, y - .38, .76, .76);
            }
        }
        // A small dotted line wherever walkable ground passes into another sector.
        const seams = boundaries.filter(b => b.x > left - 1 && b.x < right + 1 && b.y > top - 1 && b.y < bottom + 1);
        if (seams.length) {
            ctx.save(); ctx.lineCap = 'round'; ctx.setLineDash([.001, .249]); ctx.beginPath();
            for (const b of seams) {
                if (b.horizontal) { ctx.moveTo(b.x - .5, b.y); ctx.lineTo(b.x + .5, b.y); } else { ctx.moveTo(b.x, b.y - .5); ctx.lineTo(b.x, b.y + .5); }
            }
            ctx.strokeStyle = '#120e08a6'; ctx.lineWidth = .17; ctx.stroke();
            ctx.strokeStyle = '#fff0c8f0'; ctx.lineWidth = .09; ctx.stroke(); ctx.restore();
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
        if(bannerVersion!==sectorBannerRevision()){bannerVersion=sectorBannerRevision();for(const surface of paintings.values())shrink(surface);paintings.clear();revision++;}
        if(restorationVersion!==sectorRestorationRevision()){restorationVersion=sectorRestorationRevision();for(const surface of paintings.values())shrink(surface);paintings.clear();revision++;}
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
        const current = chunks.get(sector)!; texture(current, imageFor(sector));
        for (const chunk of ahead) texture(chunk, imageFor(chunk.sector));
        // The terrain snaps to whole device pixels (at most half a pixel off), so cached
        // tiles land crisply and meet exactly. The DOM overlay keeps the exact camera.
        const originX = Math.round(position.x * scale - canvas.width / 2), originY = Math.round(position.y * scale - canvas.height / 2);
        const i0 = Math.floor(originX / TILE), i1 = Math.floor((originX + canvas.width - 1) / TILE);
        const j0 = Math.floor(originY / TILE), j1 = Math.floor((originY + canvas.height - 1) / TILE);
        // Only the screen and the ring around it stay cached, checked when the screen
        // crosses into a new tile rather than every frame. This runs before any tile is
        // painted, so the tiles it lets go are the canvases the new ground reuses.
        if (tileKey(i0, j0) !== tileRange) {
            tileRange = tileKey(i0, j0); canvasBudget = (Math.ceil(canvas.width / TILE) + 3) * (Math.ceil(canvas.height / TILE) + 3);
            for (const [key, tile] of tiles) if (tile.i < i0 - 1 || tile.i > i1 + 1 || tile.j < j0 - 1 || tile.j > j1 + 1) { tiles.delete(key); release(tile.surface); }
            while (spare.length && tiles.size + spare.length > canvasBudget) shrink(spare.pop()!);
        }
        output.setTransform(1, 0, 0, 1, 0, 0); output.clearRect(0, 0, canvas.width, canvas.height);
        // A tile on screen is always drawn; a stale one (a map or texture arrived since)
        // is repainted within a few milliseconds a frame, then the ring just off screen,
        // so walking onto new ground rarely waits for a tile.
        const started = performance.now(), budget = () => performance.now() - started < 4;
        let behind = false;
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
            let tile = tiles.get(tileKey(i, j));
            if (!tile || (tile.revision !== revision && budget())) tile = renderTile(i, j);
            else if (tile.revision !== revision) behind = true;
            output.drawImage(tile.surface, i * TILE - originX, j * TILE - originY);
        }
        for (let j = j0 - 1; j <= j1 + 1; j++) for (let i = i0 - 1; i <= i1 + 1; i++) {
            if (tiles.get(tileKey(i, j))?.revision === revision) continue;
            if (budget()) renderTile(i, j); else behind = true;
        }
        const keep = new Set(ahead.map(c => c.sector)); keep.add(sector);
        for (const id of images.keys()) if (!keep.has(id) && images.size > 4) {
            // A floor painting is the size of its map (several MB); free it now, not at the next GC.
            const art = paintings.get(id); if (art) shrink(art);
            images.delete(id);pending.delete(id); paintings.delete(id); roadTextures.delete(id);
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
        for (const surface of [...[...tiles.values()].map(tile => tile.surface), ...spare, ...paintings.values(), ...ground.values(), ...rock.values()]) shrink(surface);
        tiles.clear(); spare.length = 0; images.clear();pending.clear(); paintings.clear(); materials.clear(); ground.clear(); rock.clear(); roadTextures.clear(); blockBiome.clear();
    } };
}
