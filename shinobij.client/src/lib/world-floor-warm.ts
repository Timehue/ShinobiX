import { sectorBiomeOf, sectorRegionKey, type SectorRegionKey } from '../../../shared/sector-geo';
import { coastRegionOf, isCoastSector } from '../../../shared/world-maps';
import { sectorFloorImage } from './sector-floor-layout';
import { sectorLifePainting } from './sector-life-art';
import { HEARTWOOD, heartwoodGrovePainting, heartwoodKit, heartwoodMaterials, heartwoodRoadWear, heartwoodWoodlandEdge, heartwoodBoughs } from './heartwood-trial-assets';
import { heartwoodShadowPlate } from './heartwood-prop-anchors';
import { worldTilePx } from './world-view-scale';
import { steppedWorldZoom, storedWorldZoom } from './world-zoom';
import { districtPaintings, districtShadowSource, sceneryInView, scenerySource } from './painted-districts';
import { visibleBorderArt } from './painted-borders';
import { setWorldArtSource } from './world-art-image';

/** The painted floor the world renderer draws for a sector: its life painting when it has one. */
export const worldFloorSource = (sector: number) => sectorLifePainting(sector) ?? sectorFloorImage(sector);
const liveLandscapes: Record<number, string | undefined> = {
    2: 'north-docks', 4: 'clocktower-hill', 15: 'heartwood-grove', 23: 'moongrotto',
    31: 'shrinefall-shelf', 42: 'teahouse-fields', 44: 'watchruin-ridge', 52: 'festival-grounds',
    55: 'waymarker-road', 56: 'lantern-approach', 60: 'ashbrook-hills',
};
export function liveLandscapeSource(sector: number) {
    const name = liveLandscapes[sector];
    if (!name) return undefined;
    return '/sector-map/world-terrain/' + name + (sector === 60 ? '.webp?v=1edd265a' : '.webp');
}

/** The ground material that fills the land between floors, by biome. */
const coastGround = ['salt', 'brackwater', 'forest', 'schist', 'humus'] as const;
export function worldTerrainName(sector: number, biome: string = sectorBiomeOf(sector)) {
    if (isCoastSector(sector)) return coastGround[coastRegionOf(sector) - 1]!;
    if (biome === 'volcano') return 'cinder';
    if (biome === 'central') return 'meadow';
    return biome === 'snow' ? 'snow' : 'forest';
}
const regionalGround: Partial<Record<SectorRegionKey, string>> = {
    stormveil: 'coastal-slate', ashenleaf: 'cedar-floor', moonshadow: 'violet-wood',
    frostfang: 'snow-shelf', frostborder: 'snow-shelf', midlands: 'upland-grass',
    castle: 'garden-verge', festival: 'field-verge', hollowroad: 'cedar-floor',
    lavafront: 'ash-slope', cinderhold: 'ash-slope',
};
const coastalOutskirts = ['coastal-slate', 'field-verge', 'briarwood-floor', 'whitecrown-shelf', 'hushcrown-heath'] as const;
/** The 2026-12 one-world repaint replaced these files in place; the tag moves past a week-old cached copy. */
const repaintedTerrain: Readonly<Record<string, string>> = {
    'upland-grass': '12384770', 'garden-verge': 'beb4495c', 'field-verge': '8f21b634', 'coastal-slate': 'bb62ce6e',
    'cedar-floor': '4773ea47', 'violet-wood': '6dff6662', 'ash-slope': 'ed8eabcc', 'snow-shelf': '3adc2f30',
};
/** The shared road and shoulder atlas, repainted with the grounds. */
export const roadSurfacesSource = '/sector-map/world-terrain/road-surfaces.webp?v=c5da7b60';

export function worldTerrainSource(sector: number) {
    const region = sectorRegionKey(sector);
    const painted = isCoastSector(sector) ? coastalOutskirts[coastRegionOf(sector) - 1] : region && regionalGround[region];
    const name = painted ?? worldTerrainName(sector);
    const version = repaintedTerrain[name];
    return `/sector-map/world-terrain/${name}.webp${version ? `?v=${version}` : ''}`;
}

/** Keep one decoded copy available for the arriving renderer, including a decode still in flight. */
const warm = new Map<string, HTMLImageElement>();
type PendingImage = { image: HTMLImageElement; decoded: Promise<void>; claimed: boolean };
const decoding = new Map<string, PendingImage>();

function start(source: string): Promise<void> | undefined {
    if (warm.has(source)) return;
    const pending = decoding.get(source);
    if (pending) return pending.decoded;
    const image = new Image();
    setWorldArtSource(image, source);
    // Older engines still populate their HTTP cache.
    if (!image.decode) return;
    const entry: PendingImage = { image, decoded: image.decode(), claimed: false };
    decoding.set(source, entry);
    entry.decoded.then(() => {
        decoding.delete(source);
        if (entry.claimed) return;
        warm.set(source, image);
        setTimeout(() => { if (warm.get(source) === image) warm.delete(source); }, 30_000);
    }, () => { decoding.delete(source); });
    return entry.decoded;
}

export function paintedFloorSource(sector: number) {
    return sector === HEARTWOOD ? heartwoodGrovePainting : districtPaintings.find(p => p.sector === sector)?.ground;
}

export type ArrivalView = readonly [left: number, top: number, right: number, bottom: number];

/** The map is square on the atlas layout. Use the visible rectangle when admitting scenery to the travel queue. */
export function arrivalView(tile: number): ArrivalView {
    const board = typeof document === 'undefined' ? null : document.querySelector('.continuous-world-map');
    const side = typeof window === 'undefined' ? 624 : Math.min(window.innerWidth, window.innerHeight);
    const width = board?.clientWidth || side;
    const height = board?.clientHeight || side;
    const pixels = worldTilePx(width, height, steppedWorldZoom(storedWorldZoom(), width, height));
    const halfX = pixels > 0 ? width / (2*pixels) : 6;
    const halfY = pixels > 0 ? height / (2*pixels) : 6;
    const x = tile % 12 + .5, y = Math.floor(tile / 12) + .5;
    return [x-halfX, y-halfY, x+halfX, y+halfY];
}

let arrivalGeneration = 0;
function warmPieces(sources: readonly string[], generation: number) {
    const queue = new Set(sources).values();
    async function consume() {
        for (const url of queue) {
            if (generation !== arrivalGeneration) return;
            await start(url)?.catch(() => {});
        }
    }
    // Two scenery decodes alongside the floor and shadow leave capacity for character art.
    return Promise.all([consume(), consume()]);
}

export function warmWorldFloors(sector: number, view?: ArrivalView, groveProps?: Promise<string[]>) {
    const generation = ++arrivalGeneration;
    if (sector === HEARTWOOD) {
        start(heartwoodGrovePainting);
        start(heartwoodKit + heartwoodShadowPlate.file);
        const surfaces = [heartwoodMaterials, heartwoodRoadWear, heartwoodBoughs];
        if (view && (view[0] < -2.6 || view[1] < -2.6 || view[2] > 14.6 || view[3] > 14.6)) surfaces.push(heartwoodWoodlandEdge);
        // The grove plan becomes available when the world layout arrives. Warm its shared surfaces meanwhile.
        if(view) surfaces.push(...visibleBorderArt(sector,view,districtPaintings,HEARTWOOD));
        const warming = warmPieces(surfaces, generation);
        if (groveProps) void Promise.all([warming, groveProps]).then(([, props]) => warmPieces(props, generation)).catch(() => {});
        return;
    }
    const district = districtPaintings.find(p => p.sector === sector);
    if (district) {
        start(district.ground);
        const shadow = districtShadowSource(district);
        if (shadow) start(shadow);
        const bounds = view ?? arrivalView(78);
        const [left, top, right, bottom] = bounds;
        const visible = district.scenery.filter(piece => {
            const margin = piece.arrivalMargin ?? 0;
            return sceneryInView(piece, left - margin, top - margin, right + margin, bottom + margin);
        }).map(piece => scenerySource(piece, sector));
        const borders = visibleBorderArt(sector,bounds,districtPaintings,HEARTWOOD);
        const showsApproach = bounds[0] < 0 || bounds[1] < 0 || bounds[2] > 12 || bounds[3] > 12;
        // At an exit the outer paint gives way to the common ground and road shoulder.
        const approaches = showsApproach && borders.length ? [
            worldTerrainSource(sector), roadSurfacesSource,
            '/sector-map/world-terrain/verge-v1.webp',
        ] : [];
        void warmPieces([...visible,...borders,...approaches], generation);
        return;
    }
    start(worldFloorSource(sector));
    start(worldTerrainSource(sector));
    const landscape = liveLandscapeSource(sector);
    if (landscape) {
        start(landscape);
        start(sectorFloorImage(sector));
    }
}

export const warmLifePainting = (key: string) => start(`/sector-life/${key}.webp`);

export function takeWarmImage(source: string) {
    const image = warm.get(source);
    warm.delete(source);
    return image;
}

/** A renderer arriving before decode completes shares that request and owns its result. */
export function takePendingWarmImage(source: string) {
    const entry = decoding.get(source);
    if (!entry) return undefined;
    entry.claimed = true;
    return entry;
}
