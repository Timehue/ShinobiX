import { createSceneryLayer } from './painted-scenery';
export { sceneryInView, sceneryLayer, scenerySource, decodedWorkPainting } from './painted-scenery';
import type { WorldChunk } from '../../../shared/continuous-world-space';
import { cinderEarthworks, cinderGraves } from './cinder-earthworks';
import { cinderBankReturns } from './cinder-bank-returns';
import worldRepaintArt from './world-repaint-art.json';
import worldRepaintBorders from './world-repaint-borders.json';
import { blossomGrove } from './blossom-grove';
import { northReach } from './north-reach';
import { greatBridgeGorge } from './great-bridge-gorge';
import { westfurrowFields } from './westfurrow-fields';
import { crosswayHills } from './crossway-hills';
import { fallsOverlook } from './falls-overlook';
import { goatstoneTerraces } from './goatstone-terraces';
import { milestoneVale } from './milestone-vale';
import { greycliffLanding } from './greycliff-landing';
import { clocktowerHill } from './clocktower-hill';
import { westGardens } from './west-gardens';
import { teahouseFields } from './teahouse-fields';
import { walledGarden } from './walled-garden';
import { upperTerraces } from './upper-terraces';
import { northDocks } from './north-docks';
import { northGatePlaza } from './north-gate-plaza';
import { canalHeart } from './canal-heart';
import { grandEsplanade } from './grand-esplanade';
import { southTerraces } from './south-terraces';
import { eastRingRoad } from './east-ring-road';
import { southernCrossroads } from './southern-crossroads';
import { harborGates } from './harbor-gates';
import { westernPiers } from './western-piers';
import { easternStilts } from './eastern-stilts';
import { reedmarshBoardwalk } from './reedmarsh-boardwalk';
import { windmillFields } from './windmill-fields';
import { boardwalkScrub } from './boardwalk-scrub';
import { waymarkerRoad } from './waymarker-road';
import { hollowTemple } from './hollow-temple';
import { lanternApproach } from './lantern-approach';
import { lanternVigil } from './lantern-vigil';
import { festivalGrounds } from './festival-grounds';
import { tallgrassBend } from './tallgrass-bend';
import { fallswood } from './fallswood';
import { moongrotto } from './moongrotto';
import { jadeRiverBridge } from './jade-river-bridge';
import { westernEaves } from './western-eaves';
import { amethystCanopy } from './amethyst-canopy';
import { crystalPlaza } from './crystal-plaza';
import { moonlitCoveCliffs } from './moonlit-cove-cliffs';
import { moonshadowGates } from './moonshadow-gates';
import { icefallCliffs } from './icefall-cliffs';
import { glacierBridge } from './glacier-bridge';
import { northroadSaddle } from './northroad-saddle';
import { ashbrookHills } from './ashbrook-hills';
import { frostfangGates } from './frostfang-gates';
import { shrinefallShelf } from './shrinefall-shelf';
import { cinderfrostDivide } from './cinderfrost-divide';
import { glacierTerraces } from './glacier-terraces';
import { farGlacierShelf } from './far-glacier-shelf';
import { needleSpires } from './needle-spires';
import { highpassPeaks } from './highpass-peaks';
import { knifeEdgeSummit } from './knife-edge-summit';
import { eastwindCirque } from './eastwind-cirque';
import { emberspineRidge } from './emberspine-ridge';
import { cinderholdGates } from './cinderhold-gates';
import { basaltSteps } from './basalt-steps';
import { smokeventTerraces } from './smokevent-terraces';
import { magmaCistern } from './magma-cistern';
import { ashfallBarracks } from './ashfall-barracks';
import { obsidianDrillYard } from './obsidian-drill-yard';
import { calderaRim } from './caldera-rim';
import { slagwaterCrossing } from './slagwater-crossing';
import { deepwoodDistricts } from './deepwood-districts';
import type { PaintedBorder } from './painted-borders';

export interface Scenery {
    source: string;
    /** Staff use this workplace only after this piece has actually been drawn. */
    workPainting?: string;
    /** Painted states of an existing repairable site, in the same footprint. */
    restoration?: {id: string; restored: string; weathered: string};
    /** Existing sector-life states represented by this piece of scenery. */
    workState?: {base: string; active: string; activeSource: string; retainPrevious?: boolean; variants?: Readonly<Record<string, string>>};
    /** Foot position in local cells, then rendered width and height. */
    x: number;
    y: number;
    width: number;
    height: number;
    /** Anchor within the cropped drawing. */
    anchorX: number;
    anchorY: number;
    /** Separate physical feet, for a gate spanning a walkable passage. */
    posts?: readonly number[];
    /** Source pixels of a complete, independently foot-sorted part of an atlas. */
    crop?: readonly [number, number, number, number];
    /** The ground already includes the cast shadow of this continuous bank. */
    groundShadow?: boolean;
    /** Radius around each physical trunk kept clear of ordinary rim art. */
    rimClearance?: number;
    /** Extra cells to warm a small piece drawn in the first frame's surrounding map tiles. */
    arrivalMargin?: number;
}
export interface DistrictPainting {
    sector: number;
    /** Extend nativeRimRect where the painting supplies scenery beyond its original footprint. */
    paintedRimAt?: (x: number, y: number) => boolean;
    ground: string;
    /** Resident work already visible in the ground itself. */
    workPainting?: string;
    /** Extent of the painted ground including the approach roads. */
    rect: readonly [number, number, number, number];
    /** Inside this inset (in cells) every ground pixel is opaque, including a sampling gutter. */
    opaqueInset?: number;
    /** A longer road approach can extend beyond the area used by the upright scenery. */
    shadowRect?: readonly [number, number, number, number];
    /** Original scenery footprint when new ground extends into an existing native forest. */
    nativeRimRect?: readonly [number, number, number, number];
    /** Lower ground whose distant treetops are painted directly into the landscape. Local cells. */
    distantCanopyRect?: readonly [left: number, top: number, width: number, height: number];
    shadows: string;
    scenery: readonly Scenery[];
    /** Default road pieces deliberately incorporated into this painting, at local cell coordinates. */
    roadFurniture?: readonly {kind: 'overpass' | 'wall'; x: number; y: number}[];
    borders?: readonly PaintedBorder[];
}

/** The standard 18-cell plate has a three-cell blended shoulder around its
 * 12-cell interior. The seamless-world pass carried that fade a further 2.5
 * cells in, with a wandering edge, so only the middle still skips its
 * underpainting. The alpha check decodes every qualifying ground file. */
const WANDERING_FADE = 2.5;
export function opaqueGroundInset(painting: DistrictPainting) {
    const [,, width, height] = painting.rect;
    const shoulder = painting.opaqueInset ?? (width === 18 && height === 18 ? 3 : undefined);
    return shoulder === undefined ? undefined : shoulder + WANDERING_FADE;
}
const ridge = '/sector-map/watchruin/';
const hills = '/sector-map/midlands/';
const cinder = '/sector-map/cinder-foothills/';
const summit = '/sector-map/moonstone-rise/';
const moonwood = '/sector-map/moonshadow/';

export const authoredDistrictPaintings: readonly DistrictPainting[] = [blossomGrove, ...deepwoodDistricts, slagwaterCrossing, calderaRim, obsidianDrillYard, ashfallBarracks, magmaCistern, smokeventTerraces, basaltSteps, cinderholdGates, emberspineRidge, eastwindCirque, knifeEdgeSummit, highpassPeaks, needleSpires, farGlacierShelf, glacierTerraces, cinderfrostDivide, shrinefallShelf, frostfangGates, ashbrookHills, northroadSaddle, glacierBridge, icefallCliffs, moonshadowGates, moonlitCoveCliffs, crystalPlaza, amethystCanopy, westernEaves, jadeRiverBridge, moongrotto, fallswood, tallgrassBend, festivalGrounds, lanternVigil, lanternApproach, boardwalkScrub, windmillFields, reedmarshBoardwalk, easternStilts, westernPiers, harborGates, southernCrossroads, eastRingRoad, southTerraces, waymarkerRoad, hollowTemple, grandEsplanade, canalHeart, northGatePlaza, northDocks, upperTerraces, walledGarden, teahouseFields, westGardens, clocktowerHill, greycliffLanding, milestoneVale, goatstoneTerraces, fallsOverlook, crosswayHills, westfurrowFields, greatBridgeGorge, northReach, {
    sector: 44, ground: ridge + 'ridge-ground.avif?v=20acd39c', rect: [-4,-4,20,20],
    shadows: ridge + 'cast-shadow.webp?v=5c0a9705',
    scenery: [
        // The old tower has fallen from the spine towards the bend in the road.
        {source:ridge+'fallen-tower.webp', x:3.43, y:4.12, width:3.56, height:2.48, anchorX:.57, anchorY:.89},
        // The worked mineral face sits under the ordinary quarry marker at target 53.
        {source:'/sector-map/heartwood/rootbound-ledge.webp?v=5', x:5.50, y:4.80, width:2.40, height:1.10, anchorX:.66, anchorY:.837},
        {source:hills+'rooted-wall.webp', x:1.84, y:9.73, width:3.46, height:2.49, anchorX:.43, anchorY:.94},
        {source:hills+'curtain-wall.webp', x:9.26, y:6.512, width:2.71, height:1.37, anchorX:.5, anchorY:.78},
        // The shrine counter is reached from the steps of the cold beacon.
        {source:ridge+'signal.webp', workState: {base: 'ancients-dormant-shrine-v1', active: 'ancients-supported-shrine-v1',
            activeSource: ridge + 'signal-supported.webp', variants: {'ancients-radiant-shrine-v1': ridge + 'signal-radiant.webp'}}, x:7.91, y:9.72, width:2.56, height:2.12, anchorX:.49, anchorY:.95},
        // The gate crosses the last surviving opening in the east curtain.
        {source:ridge+'gate.webp', x:10.46, y:9.55, width:4.28, height:3.23, anchorX:.402, anchorY:.953, posts:[.166,.636]},
        {source:ridge+'guardian.webp', x:11.45, y:10.65, width:1.94, height:1.16, anchorX:.57, anchorY:.91},
    ],
}, {
    sector: 58, ground: cinder + 'battle-ground.avif?v=c57e70b0', rect: [-6.5,-4,22.5,20], shadowRect: [-4,-4,20,20],
    shadows: cinder + 'cast-shadow.webp?v=ec2223fa',
    scenery: [
        ...cinderEarthworks,
        ...cinderBankReturns,
        {source:'/sector-map/lavafront/scorched-cedar.webp?v=e4b8bc9f', x:.76, y:8.60, width:1.53, height:.76, anchorX:.46, anchorY:.82},
        // The lava tongue covers the commander's broken shoulder and plinth.
        {source:cinder+'commander.webp?v=4a151e4e', x:8.58, y:2.02, width:3.02, height:1.78, anchorX:.53, anchorY:.84},
        ...cinderGraves,
    ],
}, {
    sector: 21, ground: summit + 'shrine-ground.avif?v=55ea938c', rect: [-8,-5,24,23], shadowRect: [-8,-4,24,20],
    nativeRimRect: [-4,-4,20,20],
    shadows: summit + 'cast-shadow.webp?v=19451b2d',
    scenery: [
        // The sanctuary door faces the one-cell notch between the two rock shoulders.
        {source:summit+'hokora.webp', x:4.90, y:1.03, width:1.43, height:1.72, anchorX:.777, anchorY:.928},
        {source:summit+'kitsune-west.webp?v=b22a449d', x:3.23, y:1.60, width:.9804, height:1.14, anchorX:.680, anchorY:.966},
        {source:summit+'kitsune-east.webp?v=091e1d1b', x:5.23, y:1.49, width:.97, height:1.09, anchorX:.309, anchorY:.966},
        // The jambs stand on the stone shoulders of tile 28, framing successive treads up to the plinths.
        {source:moonwood+'small-torii.webp?v=a7f333e3', crop:[4,4,160,134], x:4.44, y:2.53, width:1.74, height:1.54, anchorX:.5, anchorY:.955, posts:[.091,.897]},
        {source:moonwood+'small-torii.webp?v=a7f333e3', crop:[172,4,160,134], x:4.55, y:2.77, width:2.01, height:1.38, anchorX:.5, anchorY:.955, posts:[.134,.856]},
        {source:moonwood+'small-torii.webp?v=a7f333e3', crop:[340,4,160,134], x:4.48, y:2.98, width:2.19, height:1.23, anchorX:.5, anchorY:.955, posts:[.097,.903]},
        // The watch-post threshold faces the Stronghold interaction tile immediately to its south.
        {source:summit+'watch-post.webp?v=9fa7f77a', x:6.50, y:2.94, width:2.48, height:2.17, anchorX:.35, anchorY:.935},
        {source:summit+'viewing-deck.webp?v=a4ded59c', x:11.43, y:4.86, width:2.56, height:1.43, anchorX:.58, anchorY:.95, posts:[.427,.745]},
        {source:summit+'message-perch.webp?v=7bb5f505', x:7.18, y:6.32, width:.81, height:1.73, anchorX:.166, anchorY:.963},
        // Two different centuries-old cedar groups hold the path against the violet wood.
        {source:moonwood+'grove-cedars.webp?v=4b201844', x:1.50, y:1.82, width:2.36, height:2.45, anchorX:.47, anchorY:.968, posts:[.47,.704]},
        {source:moonwood+'wind-cedars.webp?v=6e255eab', x:.29, y:8.65, width:2.21, height:2.46, anchorX:.36, anchorY:.966, posts:[.36,.588]},
        {source:moonwood+'grove-cedars.webp?v=4b201844', x:7.22, y:8.72, width:2.03, height:2.11, anchorX:.47, anchorY:.968, posts:[.47,.704]},
        {source:moonwood+'wind-cedars.webp?v=6e255eab', x:11.46, y:7.85, width:1.87, height:2.08, anchorX:.36, anchorY:.966, posts:[.36,.588]},
        // Younger trees take root on the rock shoulders of the outer bend and southern fork.
        {source:moonwood+'grove-cedars.webp?v=4b201844', x:-6.62, y:4.66, width:1.36, height:1.50, anchorX:.47, anchorY:.968, posts:[.47,.704], rimClearance:.60},
        {source:moonwood+'wind-cedars.webp?v=6e255eab', x:7.60, y:12.63, width:1.36, height:1.55, anchorX:.36, anchorY:.966, posts:[.36,.588]},
    ],
}];

/** Packed per sector: [ground, shadows, folder, pieces]; a piece is
 * [x, y, width, height, version, ...posts], its file `${folder}occ-NN.webp` in list order.
 * A version written `hash@a` carries anchorY a: the piece sorts above its painted base. */
type PackedRepaint = readonly [string, string | null, string, readonly (readonly (number | string)[])[]];
/** The 2026-12 one-world repaint, per sector: a new ground, its shadows and the
 * upright objects cut out of that painting, each foot-sorted at its painted base.
 * Pieces tied to play (repairable sites, resident work) keep their authored art. */
function repainted(painting: DistrictPainting): DistrictPainting {
    const art = (worldRepaintArt as unknown as Readonly<Record<string, PackedRepaint>>)[painting.sector];
    if (!art) return painting;
    const [ground, shadows, folder, pieces] = art;
    const kept = painting.scenery.filter(piece => piece.workState || piece.workPainting || piece.restoration);
    const cut = pieces.map(([x, y, width, height, tag, ...posts], index): Scenery => {
        const [version, anchor] = String(tag).split('@');
        return {
            source: `${folder}occ-${String(index).padStart(2, '0')}.webp?v=${version}`,
            x: x as number, y: y as number, width: width as number, height: height as number,
            anchorX: 0.5, anchorY: anchor ? Number(anchor) : 1, posts: posts as number[],
        };
    });
    return {...painting, ground, shadows: shadows ?? painting.shadows, scenery: [...kept, ...cut],
        ...(painting.borders ? {borders: painting.borders.map(border => repaintedBorder(painting.sector, border))} : {})};
}
/** Repainted road bands, by owner then neighbour: one version per slice, in slice order. The files were
 * replaced in place; their painting carries its own trees, so the old ones planted on the band go. */
function repaintedBorder(owner: number, border: NonNullable<DistrictPainting['borders']>[number]) {
    const versions = (worldRepaintBorders as Readonly<Record<string, Readonly<Record<string, readonly string[]>>>>)[owner]?.[border.neighbor];
    if (!versions) return border;
    return {...border, scenery: [], slices: border.slices.map((slice, index) =>
        ({...slice, source: `${slice.source.split('?')[0]}?v=${versions[index]}`}))};
}
export const districtPaintings: readonly DistrictPainting[] = authoredDistrictPaintings.map(repainted);

/** World bounds of a placed painting, including any canopy above its root collar. */
export type PaintBounds = readonly [left: number, top: number, right: number, bottom: number];
export type DistrictArt = (source: string, bounds: PaintBounds) => HTMLImageElement | undefined;

/** Some districts bake shade into the ground and supply the same empty
 * overlay. A new image revision automatically resumes loading and drawing. */
export function districtShadowSource(painting: DistrictPainting) {
    return painting.shadows.endsWith('/shadows.webp?v=757e0507') ? undefined : painting.shadows;
}

export function paintedDistrict(chunk: WorldChunk, painting: DistrictPainting,
    getArt: DistrictArt) {
    const [dx,dy,width,height] = painting.rect;
    const [sx,sy,sw,sh] = painting.shadowRect ?? painting.rect;
    const bx = chunk.x+dx, by = chunk.y+dy;
    const groundBounds: PaintBounds = [bx, by, bx + width, by + height];
    const shadowSource = districtShadowSource(painting);
    const shadowBounds: PaintBounds = [chunk.x + sx, chunk.y + sy, chunk.x + sx + sw, chunk.y + sy + sh];
    const drawScenery = createSceneryLayer(chunk,painting.scenery,getArt);
    const ownershipThreshold = .45;
    function blendAt(x:number, y:number, rect = painting.rect) {
        const [left,top,w,h] = rect;
        const lx=x-chunk.x-left, ly=y-chunk.y-top;
        const edge = Math.min(lx,ly,w-lx,h-ly);
        return Math.min(1,Math.max(0,edge/3));
    }
    function ground(ctx:CanvasRenderingContext2D,left:number,top:number,right:number,bottom:number) {
        if (right<=bx || bottom<=by || left>=bx+width || top>=by+height) return;
        const base = getArt(painting.ground, groundBounds);
        if (base) ctx.drawImage(base,bx,by,width,height);
        if (!shadowSource) return;
        const shadow = getArt(shadowSource, shadowBounds);
        if (shadow) ctx.drawImage(shadow,chunk.x+sx,chunk.y+sy,sw,sh);
    }
    const trunks = painting.scenery.flatMap(p => {
        const clearance = p.rimClearance;
        if (!clearance) return [];
        return (p.posts ?? [p.anchorX]).map(u => ({
            x:chunk.x+p.x+(u-p.anchorX)*p.width, y:chunk.y+p.y, radiusSquared:clearance*clearance,
        }));
    });
    function replacesNativeRim(x:number,y:number) {
        if (painting.distantCanopyRect) {
            const [left,top,width,height] = painting.distantCanopyRect;
            const dx = x - chunk.x - left, dy = y - chunk.y - top;
            if (dx >= 0 && dx < width && dy >= 0 && dy < height) return true;
        }
        return blendAt(x,y,painting.nativeRimRect)>ownershipThreshold
            || !!painting.paintedRimAt?.(x-chunk.x,y-chunk.y)
            || trunks.some(t => (t.x-x)**2+(t.y-y)**2<t.radiusSquared);
    }
    return {groundBounds: [groundBounds], contains:(x:number,y:number) => blendAt(x,y)>ownershipThreshold, blendAt, ground, objects:drawScenery.draw, displayedWork:drawScenery.displayedWork,
        ...(painting.nativeRimRect || painting.distantCanopyRect ? {replacesNativeRim} : {})};
}
