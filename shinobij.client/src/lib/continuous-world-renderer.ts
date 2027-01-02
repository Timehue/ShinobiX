import { coastalShorePainter } from './coastal-shore-painter';
import { drift as waver, groundBlend, OPEN_LAND_SEEDS } from './world-ground-transition';
import { indexBorderSheets } from '../../../shared/coast-border-index';
import { type ContinuousWorldSpace, type WorldChunk, type WorldPoint } from '../../../shared/continuous-world-space';
import type { WorldNavigation } from '../../../shared/continuous-world-navigation';
import { isWalkableTile, sectorWalkMask } from '../../../shared/sector-walk-mask';
import { sectorBiomeOf } from '../../../shared/sector-geo';
import { boardImageFallback, originalFloorThumb, paintedBoardPreview, sectorFloorImage, sectorFloorLayout } from './sector-floor-layout';
import { sectorLifePainting,sectorLifePaintingRevision,sectorGroundMarks,sectorGroundRevision } from './sector-life-art';
import { worldRoadCrossings } from '../../../shared/world-road-crossings';
import { paintedPlaceRoofs } from './painted-place-roofs';
import { sectorBannerColor } from './sector-banner-state';
import { sectorBannerRegions,sectorBannerRevision,tintSectorBanners } from './sector-banner';
import { drawSectorRestorations,sectorRestorationRevision } from './sector-restoration-art';
import {recordDisplayedSectorFloor,forgetDisplayedSectorFloor,forgetDisplayedFloors} from './sector-displayed-floor';
import { setWorldArtSource, worldArtIdentity } from './world-art-image';
import { worldActorForeground, type WorldFigureHosts } from './world-actor-foreground';
import { takeWarmImage, takePendingWarmImage, worldFloorSource, worldTerrainName, worldTerrainSource, liveLandscapeSource, roadSurfacesSource } from './world-floor-warm';
import { approachPaintings } from './world-approach-paintings';
import { paintLiveLandscape } from './sector-ground-repaint';
import { pavedDepth, sharedApproaches } from './world-road-mouths';
import { blendWorldFloor, FLOOR_SKIRT } from './world-floor-blend';
import { paintTrail, surveyTrail, trailEntrance, trailRow, trailPattern, type TrailEntrance } from './world-trail-paint';
import { terrainRim, rimFoot } from './world-terrain-rim';
import { forestGround, visitForestRim } from './world-tree-rim';
import { heartwoodTrial } from './heartwood-trial';
import { blossomHeartwoodRoad } from './blossom-heartwood-road';
import { paintedBorder } from './painted-borders';
import { HEARTWOOD, heartwoodGrovePainting } from './heartwood-trial-assets';
import { districtPaintings, opaqueGroundInset, paintedDistrict, sceneryInView, scenerySource, type DistrictPainting, type PaintBounds } from './painted-districts';
import { canvasStatefulScenery, statefulPiece } from './painted-scenery';
import { worldCanvasBands, worldCanvasScenery, worldCanvasSectors } from './world-canvas';

const vergeRow = (terrain: string) => terrain === 'snow' ? 2 : ['cinder', 'schist'].includes(terrain) ? 3 : forestGround(terrain) ? 0 : 1;
const colors: Record<string, string> = { forest: '#495338', central: '#747052', snow: '#b5bdba', shadow: '#55505c', volcano: '#4a3d36' };
const hash = (x: number, y: number) => Math.abs(Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1;
/** Side of a cached terrain tile, in device pixels. */
const TILE = 256;
/** World-canvas cut-outs within this many tiles of the view stay decoded; farther ones are let go. */
const CANVAS_CUTOUT_KEEP = 12;
/** How far past the screen edge, in tiles, a sector's floor is requested and decoded:
 *  about 2.8 s ahead at a run (5 tiles/s), time for a phone to fetch a ~240 KB floor. */
export const WORLD_FLOOR_LOOKAHEAD_TILES = 14;
export { worldTilePx, worldTilesAcross, worldZoomRange, WORLD_ZOOM_IN, WORLD_ZOOM_OUT_TILES } from './world-view-scale';
import { worldTilePx } from './world-view-scale';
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
    navigation: Pick<WorldNavigation, 'terrain' | 'walls'> & Partial<Pick<WorldNavigation, 'boundaries'>> = { terrain: { kind: () => 0 }, walls: [] }, hosts?: WorldFigureHosts) {
    const { terrain, walls, boundaries = [] } = navigation;
    const output = canvas.getContext('2d')!;
    type FloorImage=HTMLImageElement&{floorSource:string;failedRevision?:number};
    const images = new Map<number, FloorImage>(), pending=new Map<number,FloorImage>(), ground = new Map<string, HTMLCanvasElement>();
    const chunks = new Map(space.chunks.map(c => [c.sector, c]));
    const coast = space.chunks[0]?.floor?.startsWith('/coast-map/');
    const terrainKey = (chunk: WorldChunk) => worldTerrainName(chunk.sector, chunk.biome ?? sectorBiomeOf(chunk.sector));
    const trailFor = (sector: number) => trailRow(sector >= 46 && sector <= 50 ? 'masonry' : terrainKey(chunks.get(sector)!));
    const trailSource = roadSurfacesSource;
    let trailPatterns: CanvasPattern[] | undefined;
    const materials = new Map<string, HTMLImageElement>();
    let groundGrain: CanvasPattern | null | undefined;
    type FloorPaint = { scene: HTMLCanvasElement; skirt?: HTMLCanvasElement; roads: Map<string, TrailEntrance> };
    const paintings = new Map<number, FloorPaint>();
    const villages = coast ? [] : space.chunks.filter(chunk => sectorFloorLayout(chunk.sector)?.village);
    const villageIds = new Set(villages.map(v => v.sector));
    const roadRow = (sector: number) => villageIds.has(sector) ? 4 + sector : trailFor(sector);
    const approaches = sharedApproaches(space, terrain, coast);
    // The mainland's one-picture canvas rides the Coast's border-sheet path, but is drawn over the floors.
    const mainlandCanvas = coast ? undefined : worldCanvasBands();
    const bands = space.borderBands ?? mainlandCanvas, bandSize = bands?.tileSize ?? 16;
    const canvasSectors = worldCanvasSectors(space.chunks, mainlandCanvas);
    // Coast sheet names are relative to /coast-map/; the mainland canvas names carry their own folder.
    const bandRoot = coast ? '/coast-map/' : '/';
    const borderIndex = indexBorderSheets(bands);
    const loadedBands = new Set<NonNullable<ReturnType<typeof borderIndex.at>>>();
    const groundSheetAt = borderIndex.at;
    function paintedGroundAt(x: number, y: number) {
        const sheet = groundSheetAt(x, y);
        return !!sheet && usable(materials.get(bandRoot + sheet.image));
    }
    // The actor layer uses this same list to fade a walker beneath a visible bridge.
    const crossings = worldRoadCrossings(space.roads).filter(c => !groundSheetAt(c.x, c.y));
    const villageCrossings = new Set(crossings.filter(crossing => !coast && space.chunks.some(chunk =>
        sectorFloorLayout(chunk.sector)?.village && crossing.x >= chunk.x - 2 && crossing.x <= chunk.x + 14
        && crossing.y >= chunk.y - 2 && crossing.y <= chunk.y + 14)));
    const finishedFloors = new Set<number>();
    // The painted world never moves, only the camera does. It is rastered once into
    // fixed world tiles, so a walking frame copies a few tiles instead of repainting
    // every layer: that repaint was most of a phone's frame while walking.
    type Tile = { surface: HTMLCanvasElement; revision: number; i: number; j: number; missing?: Set<string>; groundChanged?: boolean };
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
    let paintingTile: Tile | undefined, artRevision = 0, disposed = false, paintingForeground = false;
    const missingForeground = new Set<string>();
    const districtLoads = new Set<string>();
    const districtGround = new Set<string>();
    function districtArrived(source: string) {
        // Each paint records only the missing images it actually tried to draw.
        // A shared atlas can therefore refresh disjoint pieces without touching other tiles.
        let changed = missingForeground.delete(source);
        for (const tile of tiles.values()) if (tile.missing?.delete(source)) {
            if (districtGround.has(source)) tile.groundChanged = true;
            tile.revision = -1; changed = true;
        }
        if (changed) artRevision++;
    }
    // Read on resize, not per frame: a per-frame clientWidth forced a layout every frame.
    let width = canvas.clientWidth, height = canvas.clientHeight;
    const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => { width = canvas.clientWidth; height = canvas.clientHeight; });
    resize?.observe(canvas);
    let revision = 0, lastDraw = '', groundVersion=sectorGroundRevision(),bannerVersion=sectorBannerRevision(),restorationVersion=sectorRestorationRevision();
    let lastView: { tilePx: number; chunk: WorldChunk; crossings: typeof crossings; x: number; y: number;
        originX: number; originY: number; scale: number; dpr: number } | undefined;
    // An image counts as arrived once it is DECODED, not merely loaded: drawing a
    // loaded-but-undecoded 1024px webp decodes it synchronously inside a frame,
    // and that first frame over new ground was a visible hitch while walking.
    // Waiting for decode() keeps that work out of the walking frames. It is not
    // always off the main thread: a software canvas (headless Chromium, traced)
    // still decodes when the painting below first draws the map, in the decode's
    // own task.
    const decoded = new WeakSet<HTMLImageElement>();
    function requestImage(source:string, install:(im:HTMLImageElement)=>void, current:(im:HTMLImageElement)=>boolean,
        arrived:(im:HTMLImageElement)=>void, failed?:(im:HTMLImageElement)=>void, retry = current) {
        function finish(im:HTMLImageElement) {
            if (disposed || !current(im)) return;
            decoded.add(im); arrived(im);
        }
        function ordinary() {
            const im = new Image();
            install(im);
            im.onload = () => {
                if (disposed || !current(im)) return;
                if (typeof im.decode === 'function') im.decode().then(() => finish(im), () => finish(im));
                else finish(im);
            };
            if (failed) im.onerror = () => { if (!disposed && current(im)) failed(im); };
            setWorldArtSource(im, source);
            return im;
        }
        const warm = takeWarmImage(source);
        if (warm) { install(warm); finish(warm); return warm; }
        const handoff = takePendingWarmImage(source);
        if (!handoff) return ordinary();
        const im = handoff.image;
        install(im);
        handoff.decoded.then(() => finish(im), () => {
            if (!disposed && retry(im)) ordinary();
        });
        return im;
    }
    // Without decode() (an older engine) a loaded image is used as before.
    const usable = (image: HTMLImageElement | undefined): image is HTMLImageElement => !!image && image.complete && image.naturalWidth > 0
        && (decoded.has(image) || typeof image.decode !== 'function');
    const material = (source: string, district = false) => {
        let image = materials.get(source);
        if (!image) {
            if (district) districtLoads.add(source);
            image = requestImage(source, im => materials.set(source,im), im => materials.get(source)===im, () => {
                if (district) { districtLoads.delete(source); districtArrived(source); }
                else revision++;
            }, () => { districtLoads.delete(source); });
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
    const shrineChunk = !coast && chunks.get(HEARTWOOD);
    const sites = new Map<number, ReturnType<typeof paintedDistrict>>();
    const plannedDistricts: {chunk:WorldChunk; painting:DistrictPainting}[] = [];
    const paintedSources = new Map<number, string>();
    // A district includes the ground beyond its exits. Standalone maps and
    // custom floors can use the same sector number without those approaches.
    function matchesApproaches(chunk: WorldChunk) {
        return !chunk.floor && space.roads.some(({a,b}) => a.sector === chunk.sector || b.sector === chunk.sector);
    }
    function readyScenery(url:string,image:HTMLImageElement | undefined) {
        if (usable(image)) return image;
        if (paintingTile) (paintingTile.missing ??= new Set()).add(url);
        if (paintingForeground) missingForeground.add(url);
        return undefined;
    }
    let cameraBounds: PaintBounds | undefined;
    const deferredArt = new Map<string, { bounds: Set<PaintBounds>; request: () => HTMLImageElement | undefined }>();
    function onScreen(b: PaintBounds) {
        return !cameraBounds || (b[0] < cameraBounds[2] && b[2] > cameraBounds[0]
            && b[1] < cameraBounds[3] && b[3] > cameraBounds[1]);
    }
    // A cache tile can extend a whole crown beyond the screen. Remember its missing
    // painting, so the first camera move that reveals it starts the real request.
    function visibleArt(load: (url: string) => HTMLImageElement | undefined, cached: (url: string) => boolean = url => materials.has(url)) {
        return (url: string, bounds?: PaintBounds) => {
            if (bounds && !onScreen(bounds) && !cached(url)) {
                let entry=deferredArt.get(url);
                if (!entry) {
                    entry={bounds:new Set(), request:()=>load(url)};
                    deferredArt.set(url,entry);
                }
                entry.bounds.add(bounds);
                return readyScenery(url,undefined);
            }
            deferredArt.delete(url);
            return readyScenery(url,load(url));
        };
    }
    const borderArt=visibleArt(url=>material(url,true));
    function siteArt(sector: number, source: string) {
        districtGround.add(source);
        paintedSources.set(sector, source);
        return visibleArt(url=>url===source?imageFor(sector):material(url,true),
            url=>url===source?images.has(sector):materials.has(url));
    }
    const blossomChunk = !coast && chunks.get(11);
    const blossomRoad = blossomChunk && shrineChunk ? blossomHeartwoodRoad(blossomChunk,shrineChunk,space.roads,terrain,
        url=>readyScenery(url,material(url,true))) : undefined;
    type Border = NonNullable<ReturnType<typeof paintedBorder>>;
    const heartwoodBorders: Border[] = [], otherBorders: Border[] = [];
    const grove = shrineChunk && matchesApproaches(shrineChunk) ? heartwoodTrial(shrineChunk, space.roads, terrain,
        siteArt(HEARTWOOD, heartwoodGrovePainting),(ctx,l,t,r,b)=>{
            blossomRoad?.ground(ctx,l,t,r,b);
            for(const border of heartwoodBorders) border.ground(ctx,l,t,r,b);
        }) : undefined;
    if(grove) sites.set(HEARTWOOD,grove);
    // On a sector the one mainland painting covers, the district painting itself is not drawn, but
    // the pieces whose look follows the game (a funded shrine, a restored house, an open tea
    // counter) still stand over the painting, and its work stop still reaches the NPCs.
    const canvasWork = new Map<number, ReturnType<typeof canvasStatefulScenery>>();
    const canvasWorkPlans: {chunk:WorldChunk; painting:DistrictPainting}[] = [];
    // Every painted stronghold keeps its ownership cloth, also one under the mainland painting,
    // where the district floor that tintSectorBanners dyes is not drawn.
    const bannerSectors = new Set<number>();
    if (!coast) for (const painting of districtPaintings) {
        const chunk = chunks.get(painting.sector);
        if (!chunk || !matchesApproaches(chunk)) continue;
        bannerSectors.add(chunk.sector);
        if (!canvasSectors.touched.has(chunk.sector)) {
            sites.set(chunk.sector, paintedDistrict(chunk, painting, siteArt(chunk.sector, painting.ground)));
            plannedDistricts.push({chunk,painting});
        } else if (painting.workPainting || painting.scenery.some(statefulPiece)) {
            canvasWork.set(chunk.sector, canvasStatefulScenery(chunk, painting, borderArt));
            canvasWorkPlans.push({chunk,painting});
        }
    }
    // Hang the dyed cloth on the rebuilt watch post, using its painted eave and footing.
    const banners = [...new Set([...sites.keys(), ...bannerSectors])].flatMap(id => {
        const roof = paintedPlaceRoofs[id]?.stronghold;
        const chunk = chunks.get(id);
        if (!roof || !chunk || !sectorBannerRegions(id).length) return [];
        const [center,top,base,width] = roof;
        return [{id, x:chunk.x+center-width*.28, y:chunk.y+top+(base-top)*.57, foot:chunk.y+base}];
    });
    function drawBanners(target:CanvasRenderingContext2D|(()=>CanvasRenderingContext2D),left:number,top:number,right:number,bottom:number,foot=-Infinity) {
        for (const banner of banners) {
            const {x,y} = banner;
            if (banner.foot<foot || right<=x || left>=x+.22 || bottom<=y || top>=y+.44) continue;
            const image = borderArt('/sector-map/stronghold-cloth/'+sectorBannerColor(banner.id).slice(1)+'.webp',[x,y,x+.22,y+.44]);
            if (image) (typeof target==='function'?target():target).drawImage(image,x,y,.22,.44);
        }
    }
    const districts = [...sites.values()];
    const opaqueGrounds = plannedDistricts.flatMap(({chunk, painting}) => {
        const inset = opaqueGroundInset(painting);
        if (inset === undefined) return [];
        const [x, y, w, h] = painting.rect;
        return [{sector: chunk.sector, source: painting.ground, left: chunk.x + x + inset, top: chunk.y + y + inset,
            right: chunk.x + x + w - inset, bottom: chunk.y + y + h - inset}];
    });
    const workplaces = new Map([...plannedDistricts.map(plan => ({...plan, canvas:false})), ...canvasWorkPlans.map(plan => ({...plan, canvas:true}))]
        .flatMap(({chunk,painting,canvas}) => {
        const counter = painting.scenery.find(piece => piece.workState || piece.workPainting);
        const place = {chunk,ground:painting.ground,canvas,workPainting:painting.workPainting,counter,source:counter && scenerySource(counter,chunk.sector)};
        return painting.workPainting || counter ? [[chunk.sector,place] as const] : [];
    }));
    if (grove && shrineChunk) workplaces.set(HEARTWOOD,{chunk:shrineChunk,ground:heartwoodGrovePainting,canvas:false,
        counter:grove.workplace,workPainting:undefined,source:scenerySource(grove.workplace,HEARTWOOD)});
    let workRevision = sectorLifePaintingRevision();
    function refreshWorkplaces(nextRevision: number) {
        if (workRevision === nextRevision) return;
        workRevision = nextRevision;
        for (const place of workplaces.values()) {
            const piece = place.counter;
            if (!piece) continue;
            const source = scenerySource(piece,place.chunk.sector);
            let retry = false;
            for (const url of new Set([source,piece.source])) {
                const image = materials.get(url);
                if (image?.complete && !image.naturalWidth) { materials.delete(url); retry = true; }
            }
            if (place.source === source && !retry) continue;
            place.source = source;
            const span = TILE / tileScale;
            for (const tile of tiles.values()) {
                const left = tile.i * span - place.chunk.x, top = tile.j * span - place.chunk.y;
                if (sceneryInView(piece,left,top,left+span,top+span)) tile.revision = -1;
            }
            artRevision++;
        }
    }
    for(const {chunk,painting} of plannedDistricts) for(const plan of painting.borders??[]) {
        const neighbor=chunks.get(plan.neighbor);
        if(!neighbor || !sites.has(neighbor.sector)) continue;
        const road=space.roads.find(r=>r.a.sector===chunk.sector && r.b.sector===neighbor.sector ||
            r.b.sector===chunk.sector && r.a.sector===neighbor.sector);
        if(!road) continue;
        const border=paintedBorder(chunk,neighbor,road,plan,borderArt);
        if (border) {
            for (const slice of plan.slices) districtGround.add(slice.source);
            (neighbor.sector===HEARTWOOD?heartwoodBorders:otherBorders).push(border);
        }
    }
    const borders=[...heartwoodBorders,...otherBorders];
    const landscapes=[...districts,...borders];
    // Render the same silhouettes in the same order in the terrain and over a walking actor.
    // A roof or crown can hang across the edge of the painting that owns it.
    // The canvas has thousands of cut-outs; remember the ones asked for, so those far behind the
    // camera can be let go like the ground sheets (a long walk would otherwise keep them all decoded).
    const canvasCutouts = new Map<string, PaintBounds>();
    const canvasCutoutArt = (url: string, bounds?: PaintBounds) => {
        if (bounds) canvasCutouts.set(url, bounds);
        return borderArt(url, bounds);
    };
    const sceneryLayers = [...landscapes, ...canvasWork.values(), ...(blossomRoad ? [blossomRoad] : []), ...(mainlandCanvas ? worldCanvasScenery(canvasCutoutArt) : [])];
    const paintedBounds = [...landscapes.flatMap(site => site.groundBounds), ...(blossomRoad?.groundBounds ?? [])];
    const requestedFurniture = plannedDistricts.flatMap(({chunk, painting}) => (painting.roadFurniture ?? [])
        .map(piece => ({kind:piece.kind, x:chunk.x+piece.x, y:chunk.y+piece.y})));
    function useRoadFurniture(kind:'overpass'|'wall', piece:{x:number; y:number; horizontal:boolean}, length:number, top:number, bottom:number) {
        const {x,y,horizontal} = piece;
        if (requestedFurniture.some(item => item.kind===kind && item.x===x && item.y===y)) return true;
        // Match the drawImage destination, including its quarter turn. An abutment or wall
        // end can reach into a painting even when the road intersection is just outside.
        const left = x-(horizontal ? length/2 : bottom), right = x+(horizontal ? length/2 : -top);
        const upper = y+(horizontal ? top : -length/2), lower = y+(horizontal ? bottom : length/2);
        return !paintedBounds.some(([l,t,r,b]) => left<r && right>l && upper<b && lower>t);
    }
    const spanWidth = (c:typeof crossings[number]) => coast || villageCrossings.has(c) ? 2.42 : 3.4;
    const drawnCrossings = crossings.filter(c => useRoadFurniture('overpass',c,spanWidth(c),-.65,.75));
    const drawnWalls = walls.filter(w => useRoadFurniture('wall',w,1.06,-.11,.11));
    const replacesNativeRim = (x:number,y:number) => blossomRoad?.contains(x,y) || borders.some(border=>border.contains(x,y)) || districts.some(site =>
        (site.replacesNativeRim ?? site.contains)(x,y));
    // A renderer may open thousands of cells from most roads. Construct their Path2D
    // brushwork on first sight, then reuse it for adjacent tiles and subsequent frames.
    const roads = space.roads.map(road => ({
        ...road, brushes: undefined as ReturnType<typeof surveyTrail> | undefined,
        left: Math.min(...road.points.map(p => p.x)), right: Math.max(...road.points.map(p => p.x)),
        top: Math.min(...road.points.map(p => p.y)), bottom: Math.max(...road.points.map(p => p.y)),
    }));
    function nearestChunk(x: number, y: number) {
        let best = space.chunks[0]!, shortest = Infinity;
        for (const chunk of space.chunks) {
            const dx = chunk.x + 6 - x, dy = chunk.y + 6 - y;
            const squared = dx * dx + dy * dy;
            if (squared < shortest) { best = chunk; shortest = squared; }
        }
        return best;
    }
    const bandExits = new Set(bands?.exits);
    const bandRoads = roads.filter(road => bandExits.has(road.a.id) || bandExits.has(road.b.id));
    const ordinaryRoads = roads.filter(road => !bandExits.has(road.a.id) && !bandExits.has(road.b.id));
    const approachArt = approachPaintings(ordinaryRoads);
    const blockBiome = new Map<number, string>();
    const biomeNear = (x: number, y: number) => {
        const key = Math.floor(x / 4) * 4096 + Math.floor(y / 4);
        let biome = blockBiome.get(key);
        if (!biome) { biome = terrainKey(nearestChunk(Math.floor(x / 4) * 4 + 2, Math.floor(y / 4) * 4 + 2)); blockBiome.set(key, biome); }
        return biome;
    };
    const floorSource = (sector: number) => paintedSources.get(sector) ?? chunks.get(sector)?.floor ?? worldFloorSource(sector);
    const imageFor = (sector: number) => {
        let image = images.get(sector);
        const source=floorSource(sector);
        const loading=pending.get(sector);
        if ((image?.floorSource!==source||image.failedRevision!==undefined&&image.failedRevision!==sectorLifePaintingRevision())&&(loading?.floorSource!==source||loading.failedRevision!==undefined&&loading.failedRevision!==sectorLifePaintingRevision())) {
            requestImage(source, raw=>{
                const next=raw as FloorImage, prior=pending.get(sector);
                next.floorSource=source;pending.set(sector,next);
                // Keep a decoded previous phase visible when replacing its floor.
                if(!image || (image===prior && image.floorSource===source && !usable(image))) {image=next;images.set(sector,next);}
            }, raw=>pending.get(sector)===raw || images.get(sector)===raw, raw=>{
                const created=raw as FloorImage;
                if(pending.get(sector)!==created) {
                    // A newly requested shrine state may still be loading when the displayed base arrives.
                    if(images.get(sector)===created){painting(sector,created);revision++;}
                    return;
                }
                pending.delete(sector);
                if(floorSource(sector)!==source)return;
                dropPainting(sector);finishedFloors.delete(sector);images.set(sector,created);
                painting(sector,created);
                if(sites.has(sector))districtArrived(source);else revision++;
            },raw=>{
                const created=raw as FloorImage;
                if(pending.get(sector)!==created)return;
                const life=!sites.has(sector) && sectorLifePainting(sector);
                const base=life ? sectorLifePainting(sector,true) : undefined;
                created.failedRevision=sectorLifePaintingRevision();
                const ordinary = life ? sectorFloorImage(sector) : undefined;
                const fallback = base && base !== source ? base : ordinary && ordinary !== source ? ordinary : boardImageFallback;
                created.onerror = fallback === boardImageFallback ? null : () => {
                    if (pending.get(sector)!==created) return;
                    created.onerror=null; setWorldArtSource(created, boardImageFallback);
                };
                setWorldArtSource(created, fallback);
            },raw=>pending.get(sector)===raw && floorSource(sector)===source);
        }
        return images.get(sector)!;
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
        if (sites.has(sector)) return;
        let result = paintings.get(sector);
        const preview = paintedBoardPreview(sector);
        const isBoard = image.src?.endsWith(boardImageFallback) || (preview && (image.floorSource === preview || image.src?.endsWith(preview)));
        const source = isBoard ? undefined : liveLandscapeSource(sector);
        const authored = source ? material(source) : undefined;
        // A legacy life painting on an alternate layout still needs its original
        // composition for the difference mask. Its existing thumbnail has that geometry.
        const comparison = preview ? originalFloorThumb(sector) : sectorFloorImage(sector);
        const base = source && comparison ? material(comparison) : undefined;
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
    const selectGround = groundBlend(coast ? space.chunks : [...space.chunks, ...OPEN_LAND_SEEDS], worldTerrainSource);
    const fieldSources = new Map<string, ReturnType<typeof selectGround>>();
    function fieldPainting(image: HTMLImageElement, variant: number) {
        const field = document.createElement('canvas');
        const size = field.width = field.height = Math.round(image.naturalWidth * .76);
        const context = field.getContext('2d')!;
        const sx = (variant % 2) * (image.naturalWidth - size);
        const sy = Math.floor(variant / 2) * (image.naturalHeight - size);
        context.drawImage(image, sx, sy, size, size, 0, 0, size, size);
        const radius = size / 2;
        const fade = context.createRadialGradient(radius, radius, radius * .53, radius, radius, radius);
        fade.addColorStop(0, '#fff'); fade.addColorStop(1, '#fff0');
        context.globalCompositeOperation = 'destination-in';
        context.fillStyle = fade; context.fillRect(0, 0, size, size);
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
    type OverPatch = { field: HTMLCanvasElement; px: number; py: number; radius: number; mirrored: boolean };
    function drawField(ctx: CanvasRenderingContext2D, field: HTMLCanvasElement, px: number, py: number, radius: number, mirrored: boolean) {
        if (!mirrored) { ctx.drawImage(field, px - radius, py - radius, radius * 2, radius * 2); return; }
        ctx.save(); ctx.translate(px, py); ctx.scale(-1, 1);
        ctx.drawImage(field, -radius, -radius, radius * 2, radius * 2);
        ctx.restore();
    }
    let overScratch: HTMLCanvasElement | undefined, overMask: HTMLCanvasElement | undefined;
    /** A black field over a tile, one sample per cell with a cell of margin, ready to be drawn
     * stretched smoothly. Filled a cell at a time: putImageData took 98% of the border blend's
     * time in WebKit. `strength` must return 0..1. */
    function cellField(left: number, top: number, right: number, bottom: number, strength: (x: number, y: number) => number) {
        const mask = overMask ??= document.createElement('canvas'), mctx = mask.getContext('2d')!;
        const gx = Math.floor(left) - 1, gy = Math.floor(top) - 1, columns = Math.ceil(right) + 2 - gx, rows = Math.ceil(bottom) + 2 - gy;
        // Tiles are nearly always one size, and a new backing store per tile is slow in WebKit.
        if (mask.width !== columns || mask.height !== rows) { mask.width = columns; mask.height = rows; }
        else mctx.clearRect(0, 0, columns, rows);
        for (let j = 0; j < rows; j++) for (let i = 0; i < columns; i++) {
            mctx.globalAlpha = strength(gx + i, gy + j);
            mctx.fillRect(i, j, 1, 1);
        }
        return [mask, gx - .5, gy - .5, columns, rows] as const;
    }
    /** Lays one neighbouring terrain over a tile through a single smooth mask. Blending each
     * round patch at its own strength showed the patch lattice; the mask is one field. */
    function layOver(ctx: CanvasRenderingContext2D, source: string, list: readonly OverPatch[], left: number, top: number, right: number, bottom: number) {
        const m = ctx.getTransform?.();
        if (!m) return;
        const scratch = overScratch ??= document.createElement('canvas'), sctx = scratch.getContext('2d')!;
        const x0 = Math.floor(m.a * left + m.e), y0 = Math.floor(m.d * top + m.f);
        const w = Math.ceil(m.a * right + m.e) - x0, h = Math.ceil(m.d * bottom + m.f) - y0;
        if (w <= 0 || h <= 0) return;
        if (scratch.width !== w || scratch.height !== h) { scratch.width = w; scratch.height = h; }
        else { sctx.setTransform(1, 0, 0, 1, 0, 0); sctx.globalCompositeOperation = 'source-over'; sctx.clearRect(0, 0, w, h); }
        sctx.setTransform(m.a, 0, 0, m.d, m.e - x0, m.f - y0);
        for (const p of list) drawField(sctx, p.field, p.px, p.py, p.radius, p.mirrored);
        // The share of this terrain at each place.
        sctx.globalCompositeOperation = 'destination-in';
        sctx.drawImage(...cellField(left, top, right, bottom, (x, y) => {
            const at = selectGround(x, y);
            return at.base.source === source ? 1 : at.over?.source === source ? at.mix
                : at.more?.find(layer => layer.centre.source === source)?.mix ?? 0;
        }));
        ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(scratch, x0, y0); ctx.restore();
    }
    function paintUnderlay(ctx: CanvasRenderingContext2D, left: number, top: number, right: number, bottom: number,
        floors: readonly {chunk: WorldChunk; art: FloorPaint}[]) {
        // Overlapping feathered fields have fixed world coordinates and blend biome boundaries.
        ctx.fillStyle = '#3b4238'; ctx.fillRect(left, top, right - left, bottom - top);
        let interim = false;
        const overlays = new Map<string, OverPatch[]>();
        let shaded = false;
        for (let y = Math.floor((top - 6) / 4) * 4; y < bottom + 6; y += 4) for (let x = Math.floor((left - 6) / 4) * 4; x < right + 6; x += 4) {
            const radius = 3.9 + hash(x + 11, y) * .35;
            const px = x + (hash(x + 9, y) - .5) * 1.2, py = y + (hash(y - 8, x) - .5) * 1.2;
            // Bounds include the irregularly spaced centre of the painted patch.
            if (px + radius + .02 < left || px - radius - .02 > right || py + radius + .02 < top || py - radius - .02 > bottom) continue;
            const position = x + ',' + y;
            let blend = fieldSources.get(position);
            if (!blend) {
                blend = selectGround(px, py);
                fieldSources.set(position, blend);
            }
            const seed = blend.base;
            const variant = Math.floor(hash(x - 37, y + 19) * 4);
            const patch = (sourcePath: string) => {
                const fieldKey = sourcePath + variant;
                let made = ground.get(fieldKey);
                if (!made) {
                    const source = material(sourcePath);
                    if (usable(source)) { made = fieldPainting(source, variant); ground.set(fieldKey, made); }
                }
                return made;
            };
            const field = patch(seed.source);
            // The same four crops would repeat across a plain; half of them are mirrored.
            const mirrored = hash(x + 5, y - 61) < .5;
            if (field) {
                drawField(ctx, field, px, py, radius, mirrored);
                // Near a biome border the neighbouring terrain lies over this one, thinning with distance.
                const lay = (source: string) => {
                    const over = patch(source);
                    if (!over) return;
                    let list = overlays.get(source);
                    if (!list) overlays.set(source, list = []);
                    list.push({ field: over, px, py, radius, mirrored });
                };
                if (blend.over) lay(blend.over.source);
                if (blend.more) for (const layer of blend.more) lay(layer.centre.source);
                shaded = true;
            } else {
                interim = true;
                const color = colors[chunks.get(seed.sector)?.biome ?? sectorBiomeOf(seed.sector)] ?? colors.central;
                const fade = ctx.createRadialGradient(px, py, radius * .55, px, py, radius);
                fade.addColorStop(0, color); fade.addColorStop(1, color + '00');
                ctx.fillStyle = fade; ctx.fillRect(px - radius, py - radius, radius * 2, radius * 2);
            }
        }
        // Sorted like the blend's own layers: each mask is that terrain's share of everything under it.
        for (const source of [...overlays.keys()].sort()) layOver(ctx, source, overlays.get(source)!, left, top, right, bottom);
        // Broad, slow drifts of shade keep open land from reading as one stamp. Black scales the
        // ground under it, so nothing is fogged, and one plain draw per tile is cheap: a
        // soft-light pass of light and shade per patch cost WebKit 70% more per fresh frame.
        if (shaded) ctx.drawImage(...cellField(left, top, right, bottom,
            (x, y) => Math.max(0, Math.min(.11, (.44 - waver(x, y, 19)) * .45))));
        // Keep the first frame textured even if the full ground art is still decoding.
        const grain = interim && interimGrain();
        if (grain) { ctx.fillStyle = grain; ctx.fillRect(left, top, right - left, bottom - top); }
        // One landscape per village. Its feathered slopes extend across the sector
        // boundary; world roads and neighboring floor paintings sit above it.
        for (const chunk of villages) {
            if (sites.has(chunk.sector)) continue;
            if (chunk.x + 22 <= left || chunk.x - 10 >= right || chunk.y + 22 <= top || chunk.y - 10 >= bottom) continue;
            const fringe = fringeFor(chunk.sector);
            if (usable(fringe)) ctx.drawImage(fringe, 0, 0, fringe.naturalWidth, fringe.naturalWidth, chunk.x - 10, chunk.y - 10, 32, 32);
        }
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
                    if (!road.brushes) {
                        const a = roadRow(road.a.sector), b = roadRow(road.b.sector);
                        road.brushes = surveyTrail(road, a, b, road.a.sector + road.b.sector, a >= 4, b >= 4);
                    }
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
        if (bands && coast) {
            drawBandSheets(ctx, left, top, right, bottom);
            shore?.paint(ctx, left, top, right, bottom);
        }
        drawRoads(ordinaryRoads);
        for (const scene of approachArt) {
            if (scene.x + 6 <= left || scene.x - 6 >= right || scene.y + 6 <= top || scene.y - 6 >= bottom) continue;
            if (!coast && groundSheetAt(scene.x, scene.y)) continue;
            const approach = material(`/sector-map/world-terrain/${scene.name}.webp`);
            if (usable(approach)) ctx.drawImage(approach, scene.x - 6, scene.y - 6, 12, 12);
        }
    }
    function drawBandSheets(ctx: CanvasRenderingContext2D, left: number, top: number, right: number, bottom: number) {
        for (const tile of borderIndex.inBounds(left, top, right, bottom)) {
            loadedBands.add(tile);
            const image = material(bandRoot + tile.image);
            if (usable(image)) {
                // The two neighbouring paintings share the same device pixel at fractional zoom.
                const x0 = Math.round(tile.x * tileScale), y0 = Math.round(tile.y * tileScale);
                ctx.drawImage(image, x0 / tileScale, y0 / tileScale,
                    (Math.round((tile.x + tile.size) * tileScale) - x0) / tileScale,
                    (Math.round((tile.y + tile.size) * tileScale) - y0) / tileScale);
            }
        }
    }
    const shore = coast ? coastalShorePainter(material) : undefined;
    /** Paints the world rectangle [left, right) x [top, bottom) through `ctx`, already in world units. */
    function paint(ctx: CanvasRenderingContext2D, left: number, top: number, right: number, bottom: number) {
        const visible = space.chunks.filter(c => c.x < right + 3 && c.x + 12 > left - 3 && c.y < bottom + 3 && c.y + 12 > top - 3);
        const floors = visible.flatMap(chunk => {
            if (canvasSectors.full.has(chunk.sector)) return [];
            const image = images.get(chunk.sector);
            const art = usable(image) && painting(chunk.sector, image);
            return art ? [{ chunk, art }] : [];
        });
        const covered = opaqueGrounds.some(area => {
            if (left < area.left || right > area.right || top < area.top || bottom > area.bottom) return false;
            const image = images.get(area.sector);
            return usable(image) && worldArtIdentity(image).endsWith(area.source);
        });
        if (!covered) paintUnderlay(ctx, left, top, right, bottom, floors);
        for (const site of districts) site.ground(ctx,left,top,right,bottom);
        blossomRoad?.keeperMeadow(ctx,left,top,right,bottom);
        // The cropped approach includes its neighbor's finished edge. Its alpha protects the
        // existing interior while allowing the real road to turn just outside the exit.
        for(const border of otherBorders) border.ground(ctx,left,top,right,bottom);
        // Only maps already requested: the camera's own neighbourhood decides what loads (see draw).
        for (const { chunk, art } of floors) ctx.drawImage(art.scene, chunk.x, chunk.y, 12, 12);
        if (bands && !coast) drawBandSheets(ctx, left, top, right, bottom);
        // Raster the crossing dots into the ground cache, beneath scenery and walkers.
        ctx.save();
        ctx.beginPath();
        for (const edge of boundaries) {
            if (edge.x + .5 < left || edge.x - .5 > right || edge.y + .5 < top || edge.y - .5 > bottom) continue;
            for (const offset of [-.375, -.125, .125, .375]) {
                const x = edge.x + (edge.horizontal ? offset : 0);
                const y = edge.y + (edge.horizontal ? 0 : offset);
                ctx.moveTo(x + .032, y);
                ctx.arc(x, y, .032, 0, Math.PI * 2);
            }
        }
        ctx.lineWidth = .019;
        ctx.strokeStyle = 'rgba(52, 40, 31, .80)';
        ctx.fillStyle = 'rgba(252, 236, 195, .86)';
        ctx.stroke();
        ctx.fill();
        ctx.restore();
        const rimAt = terrainRim(terrain, visible, !!coast);
        const borderCell = (x: number, y: number) => visible.some(c => x >= c.x && x < c.x + 12 && y >= c.y && y < c.y + 12
            && (x === c.x || x === c.x + 11 || y === c.y || y === c.y + 11));
        for (let y = Math.floor(top) - 2; y < bottom + 2; y++) for (let x = Math.floor(left) - 2; x < right + 2; x++) {
            const rim = rimAt(x, y);
            if (!rim || replacesNativeRim(x + .5, y + .5) || paintedGroundAt(x + .5, y + .5)) continue;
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
            if (!coast) {
                // One piece per cell along a straight edge reads, from a distance, as a ruled box
                // around the district. The line now breaks into loose runs that drift off the edge.
                if (waver(x + 90, y - 40, 3.5) < .34) continue;
                const off = (waver(y, x, 5) - .5) * 1.5;
                foot.x += off; foot.y -= off;
            }
            drawRim(ctx, biome, foot.x, foot.y, understory ? size * .75 : size,
                understory && biome === 'snow' ? 3 : variant, noise < .5);
        }
        visitForestRim(terrain, biomeNear, left, top, right, bottom, (x, y, size, variant) => {
            if (paintedGroundAt(x, y) || replacesNativeRim(x,y) || blossomRoad?.replacesMouthConifer(x,y)) return;
            const trees = material('/sector-map/world-terrain/conifer-rim-v1.webp');
            if (!usable(trees)) return;
            const cell = trees.naturalWidth / 3;
            ctx.drawImage(trees, variant % 3 * cell, Math.floor(variant / 3) * cell, cell, cell,
                x - size / 2, y - size, size, size);
        });
        for (const site of sceneryLayers) site.objects(ctx,left,top,right,bottom);
        drawBanners(ctx,left,top,right,bottom);
        // Both ends of an outside span sit above their banks.
        for (const crossing of drawnCrossings) {
            if (crossing.x < left - 2 || crossing.x > right + 2 || crossing.y < top - 2 || crossing.y > bottom + 2) continue;
            const timber = coast || villageCrossings.has(crossing);
            const bridge = material(timber ? '/coast-map/trail-bridge.webp' : '/sector-map/world-terrain/fieldstone-overpass-v1.webp');
            if (!usable(bridge)) continue;
            ctx.save(); ctx.translate(crossing.x, crossing.y);
            if (!crossing.horizontal) ctx.rotate(Math.PI / 2);
            const width = spanWidth(crossing);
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
        for (const wall of drawnWalls) {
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
        tile.missing?.clear(); tile.groundChanged = false; paintingTile = tile;
        try { paint(context, i * TILE / tileScale, j * TILE / tileScale, (i + 1) * TILE / tileScale, (j + 1) * TILE / tileScale); }
        finally { paintingTile = undefined; }
        tile.revision = revision;
        return tile;
    }
    let lastGrade = 0, scoutPosition: WorldPoint | undefined, scoutSector: number | undefined;
    function warmLeadingScenery(position: WorldPoint, sector:number, halfWidth:number, halfHeight:number) {
        const prior=scoutPosition;
        if(!prior || scoutSector!==sector) {scoutPosition={...position};scoutSector=sector;return;}
        const dx=position.x-prior.x,dy=position.y-prior.y,distance=Math.hypot(dx,dy);
        if(distance<.65)return;
        scoutPosition={...position};
        if(distance>5 || districtLoads.size>=2)return;
        const cx=position.x+4*dx/distance,cy=position.y+4*dy/distance;
        const roadX=position.x+6*dx/distance,roadY=position.y+6*dy/distance;
        let remaining=2-districtLoads.size;
        function request(source:string) {
            if(!materials.has(source)){material(source,true);remaining--;}
            return remaining>0;
        }
        // Decode the next stretch of road before the camera exposes its first row of tiles.
        // At junctions the visible strip can belong to a third district. Keep
        // the two decode slots and give the current road first choice.
        for (const local of [true, false]) for (const border of borders) {
            if ((border.owner === sector || border.neighbor === sector) !== local) continue;
            if (!border.leadingGround(roadX-halfWidth,roadY-halfHeight,roadX+halfWidth,roadY+halfHeight,request)) return;
        }
        grove?.leadingArt(cx-halfWidth,cy-halfHeight,cx+halfWidth,cy+halfHeight,request);
        if(!remaining)return;
        for(const {chunk,painting} of plannedDistricts) {
            const x=cx-chunk.x,y=cy-chunk.y,[l,t,w,h]=painting.rect;
            if(x+halfWidth<=l||x-halfWidth>=l+w||y+halfHeight<=t||y-halfHeight>=t+h)continue;
            for(const piece of painting.scenery) {
                if(!sceneryInView(piece,x-halfWidth,y-halfHeight,x+halfWidth,y+halfHeight))continue;
                const source=scenerySource(piece,chunk.sector);
                if(!materials.has(source)&&!request(source))return;
            }
        }
    }
    let entryPoint: WorldPoint | undefined, entrySector: number | undefined;
    let lastScreen = '';
    function releaseRaster() {
        for (const tile of tiles.values()) shrink(tile.surface);
        for (const surface of spare) shrink(surface);
        for (const surface of ground.values()) shrink(surface);
        if (overMask) shrink(overMask);
        if (overScratch) shrink(overScratch);
        overMask = overScratch = undefined;
        clearPaintings(); finishedFloors.clear(); tiles.clear(); spare.length = 0; ground.clear(); fieldSources.clear();
        groundGrain = trailPatterns = undefined;
        tileRange = NaN;
        lastDraw = lastScreen = '';
    }

    function draw(position: WorldPoint, sector: number, zoom = 1) {
        try { return drawFrame(position, sector, zoom); }
        catch (error) {
            // A canvas can lose its backing image between frames. A partially
            // painted tile must never count as current, even on the first draw.
            if (!(error instanceof DOMException && error.name === 'InvalidStateError')) throw error;
            releaseRaster();
            return drawFrame(position, sector, zoom);
        }
    }

    function drawFrame(position: WorldPoint, sector: number, zoom: number) {
        if(bannerVersion!==sectorBannerRevision()){bannerVersion=sectorBannerRevision();clearPaintings();revision++;}
        if(restorationVersion!==sectorRestorationRevision()){restorationVersion=sectorRestorationRevision();clearPaintings();revision++;}
        if(groundVersion!==sectorGroundRevision()){groundVersion=sectorGroundRevision();revision++;}
        if (!resize) { width = canvas.clientWidth; height = canvas.clientHeight; }
        const tilePx = worldTilePx(width, height, zoom), dpr = Math.min(devicePixelRatio, 2), scale = tilePx * dpr;
        // The painting is static: actors/weather animate in separate DOM layers.
        // Keep the raster while idle; image arrivals, camera, zoom, zone or size invalidate it.
        refreshWorkplaces(sectorLifePaintingRevision());
        const signature = `${position.x}:${position.y}:${sector}:${width}:${height}:${tilePx}:${dpr}:${revision}:${artRevision}:${workRevision}`;
        if (signature === lastDraw && lastView) return lastView;
        // The grove's colour dissipates through its painted verge as the camera
        // travels. Sector ownership can switch halfway down a connecting road.
        const currentSite = sites.get(sector);
        const localBlend = currentSite?.blendAt(position.x,position.y) ?? 0;
        // Inside a painting its weight already reaches the maximum. Only at a
        // boundary can another painting change the grade or cover this point.
        const grade = localBlend === 1 ? 1 : Math.round(32 * landscapes.reduce((strength,site) =>
            Math.max(strength,site.blendAt(position.x,position.y)), blossomRoad?.blendAt(position.x,position.y) ?? 0)) / 32;
        if (grade !== lastGrade) {
            const style = canvas.parentElement?.style;
            if (grade) style?.setProperty('--heartwood-grade', `sepia(${.065*grade}) saturate(${1-.06*grade}) contrast(${1-.01*grade})`);
            else style?.removeProperty('--heartwood-grade');
            lastGrade = grade;
        }
        if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) { canvas.width = Math.round(width * dpr); canvas.height = Math.round(height * dpr); }
        if (scale !== tileScale) { for (const tile of tiles.values()) release(tile.surface); tiles.clear(); tileScale = scale; tileRange = NaN; }
        const left = position.x - width / tilePx / 2, right = position.x + width / tilePx / 2;
        const top = position.y - height / tilePx / 2, bottom = position.y + height / tilePx / 2;
        if (!cameraBounds || cameraBounds[0]!==left || cameraBounds[1]!==top || cameraBounds[2]!==right || cameraBounds[3]!==bottom) {
            cameraBounds=[left,top,right,bottom];
            for (const [url,entry] of deferredArt) {
                for (const bounds of entry.bounds) if (onScreen(bounds)) {
                    deferredArt.delete(url);
                    if (usable(entry.request())) districtArrived(url);
                    break;
                }
            }
        }
        if (entrySector!==sector) {
            entrySector=sector;
            entryPoint=sites.has(sector)?{...position}:undefined;
        } else if (entryPoint && Math.hypot(position.x-entryPoint.x,position.y-entryPoint.y)>.15) {
            entryPoint=undefined;
        }
        warmLeadingScenery(position,sector,width/tilePx/2,height/tilePx/2);
        const within = (margin: number) => space.chunks.filter(c => c.x < right + margin && c.x + 12 > left - margin && c.y < bottom + margin && c.y + 12 > top - margin);
        // The next floor is asked for well before it scrolls in. Two tiles of margin was a
        // fraction of a second at a run, and a phone could not download a ~240 KB floor in
        // that time, so the sector came in as bare ground. Most roads between sectors are
        // about 16 tiles, so up to 3 neighbours can be in reach on arrival in either world.
        // That stays within the 4 floors the eviction below already keeps.
        const ahead = within(entryPoint ? FLOOR_SKIRT : WORLD_FLOOR_LOOKAHEAD_TILES);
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
            if (bands) {
                const lookahead = 6;
                for (const sheet of borderIndex.inBounds(left - lookahead, top - lookahead, right + lookahead, bottom + lookahead)) {
                    loadedBands.add(sheet);
                    material(bandRoot + sheet.image);
                }
            }
            // Keep nearby sheets for the next steps and release the decoded bitmaps behind us.
            for (const tile of loadedBands) {
                if (tile.x < right + bandSize && tile.x + tile.size > left - bandSize &&
                    tile.y < bottom + bandSize && tile.y + tile.size > top - bandSize) continue;
                materials.delete(bandRoot + tile.image);
                loadedBands.delete(tile);
            }
            for (const [url, [l, t, r, b]] of canvasCutouts) {
                if (r > left - CANVAS_CUTOUT_KEEP && l < right + CANVAS_CUTOUT_KEEP && b > top - CANVAS_CUTOUT_KEEP && t < bottom + CANVAS_CUTOUT_KEEP) continue;
                materials.delete(url);
                deferredArt.delete(url);
                canvasCutouts.delete(url);
            }
            tileRange = tileKey(i0, j0); canvasBudget = (Math.ceil(canvas.width / TILE) + 3) * (Math.ceil(canvas.height / TILE) + 3);
            for (const [key, tile] of tiles) if (tile.i < i0 - 1 || tile.i > i1 + 1 || tile.j < j0 - 1 || tile.j > j1 + 1) { tiles.delete(key); release(tile.surface); }
            while (spare.length && tiles.size + spare.length > canvasBudget) shrink(spare.pop()!);
        }
        const screen = `${originX}:${originY}:${canvas.width}:${canvas.height}:${scale}:${revision}`;
        const redrawScreen = screen !== lastScreen;
        lastScreen = screen;
        output.setTransform(1, 0, 0, 1, 0, 0);
        if (redrawScreen) output.clearRect(0, 0, canvas.width, canvas.height);
        // A tile on screen is always drawn; a stale one (a map or texture arrived since)
        // is repainted within a few milliseconds a frame, then the ring just off screen,
        // so walking onto new ground rarely waits for a tile.
        const started = performance.now(), budget = () => performance.now() - started < 4;
        let behind = false;
        // The forest arrives as separate cutouts. A slow phone can spend its whole
        // copy budget before reaching a stale tile halfway across the clearing.
        let needsFirstForestTile = !!coast || currentSite?.contains(position.x,position.y)
            || landscapes.some(site => site.contains(position.x,position.y)) || !!blossomRoad?.foregroundAt(position.x,position.y);
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
            let tile = tiles.get(tileKey(i, j));
            let copy = redrawScreen;
            // A newly decoded floor must reach all visible tiles in the same frame.
            // Otherwise a rectangular piece of the old terrain cuts through the road.
            if (!tile || tile.groundChanged || (tile.revision !== revision && (needsFirstForestTile || budget()))) {
                tile = renderTile(i, j);
                copy = true;
                needsFirstForestTile = false;
            }
            else if (tile.revision !== revision) behind = true;
            // A stationary camera already displays every unchanged opaque tile.
            if (copy) output.drawImage(tile.surface, i * TILE - originX, j * TILE - originY);
        }
        if (bands) {
            const ready = !behind && usable(images.get(sector)) && [...loadedBands].every(sheet =>
                sheet.x >= right || sheet.x + sheet.size <= left || sheet.y >= bottom || sheet.y + sheet.size <= top ||
                usable(materials.get(bandRoot + sheet.image)));
            const state = ready ? 'ready' : 'loading';
            if (canvas.dataset.groundPaint !== state) canvas.dataset.groundPaint = state;
        }
        for (let j = j0 - 1; j <= j1 + 1; j++) for (let i = i0 - 1; i <= i1 + 1; i++) {
            if (tiles.get(tileKey(i, j))?.revision === revision) continue;
            if (needsFirstForestTile || budget()) {
                renderTile(i, j);
                needsFirstForestTile = false;
            } else behind = true;
        }
        const keep = new Set(ahead.map(c => c.sector)); keep.add(sector);
        for (const id of images.keys()) if (!keep.has(id) && images.size > 4) {
            // A floor painting is the size of its map (several MB); free it now, not at the next GC.
            dropPainting(id);
            images.delete(id);pending.delete(id);finishedFloors.delete(id);
            const source = liveLandscapeSource(id);
            if (source) {
                materials.delete(source);
                const comparison = paintedBoardPreview(id) ? originalFloorThumb(id) : sectorFloorImage(id);
                if (comparison) materials.delete(comparison);
            }
            forgetDisplayedSectorFloor(images,id);
        }
        // With tiles still stale, the next frame repaints even if nothing moved.
        lastDraw = behind ? '' : signature;
        const shown=images.get(sector);
        if (!behind && usable(shown)) {
            const src = worldArtIdentity(shown), place = workplaces.get(sector);
            if (canvas.dataset && canvas.dataset.worldFloor !== src) canvas.dataset.worldFloor = src;
            let workPainting: string | undefined;
            if (place && (place.canvas || src.endsWith(place.ground))) {
                workPainting = place.workPainting;
                const piece = place.counter;
                if (piece && place.source && sceneryInView(piece,left-place.chunk.x,top-place.chunk.y,right-place.chunk.x,bottom-place.chunk.y)) {
                    workPainting = (sites.get(sector) ?? canvasWork.get(sector))?.displayedWork(piece);
                }
            }
            // On a canvas-covered workplace the sector's own floor image is loaded but never drawn
            // (the mainland painting replaces it). When no work cut-out was drawn either, report the
            // district ground it stands in for, so a failed cut-out is not mistaken for the undrawn
            // life painting's work state.
            recordDisplayedSectorFloor(images,sector,place?.canvas && !workPainting ? place.ground : src,workPainting);
        }
        // originX/originY: device px of the canvas's top-left on the snapped ground, scale: device px
        // per world tile. Overlays (lib/world-ambient) line up with the terrain from these.
        return lastView = { tilePx, chunk: current, crossings, x: width / 2 + (current.x - position.x) * tilePx, y: height / 2 + (current.y - position.y) * tilePx,
            originX, originY, scale, dpr };
    }
    const figures = worldActorForeground(canvas,(target,left,top,right,bottom,foot) => {
        for (const site of sceneryLayers) site.objects(target,left,top,right,bottom,foot);
        drawBanners(target,left,top,right,bottom,foot);
    },hosts);
    function foreground(view: NonNullable<typeof lastView>, foot: WorldPoint) {
        if (!width || !canvas.width) return;
        paintingForeground = true;
        try { figures.draw(view,foot,canvas.width/width,revision+artRevision); }
        finally { paintingForeground = false; }
    }
    return { draw, foreground, chunks, get imageCount() { return images.size; }, get canvasCutoutCount() { return canvasCutouts.size; }, dispose() {
        disposed = true; missingForeground.clear(); deferredArt.clear();
        if (lastGrade) canvas.parentElement?.style?.removeProperty('--heartwood-grade');
        figures.dispose();
        shore?.dispose();
        forgetDisplayedFloors(images);
        resize?.disconnect();
        // Shrink every offscreen canvas this renderer made, so leaving the world returns its GPU memory at once.
        releaseRaster();
        images.clear(); pending.clear(); materials.clear(); districtLoads.clear(); blockBiome.clear();
    } };
}
