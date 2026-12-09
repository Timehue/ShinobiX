import { canopyBorders } from './canopy-border';
import { woodlandPlant } from './deepwood-scenery';
import type { DistrictPainting, Scenery } from './painted-districts';

const grove = '/sector-map/canopy-heights/';
const root = grove + 'vault-root-v1.webp?v=e41e80a6';
const stronghold = grove + 'guard-platform-v1.webp?v=9f5b72bd';
const giants = {
    mother: {source: grove+'mother-cedar-v1.webp?v=1aff214b', aspect:4.05548/5.9, anchorX:.53, anchorY:.93},
    forked: {source: grove+'forked-cedar-v1.webp?v=b3646345', aspect:3.75158/5.53, anchorX:.50, anchorY:.94},
    vault: {source: grove+'vault-cedar-v1.webp?v=2ccc055f', aspect:3.78353/5.74, anchorX:.55, anchorY:.94},
};

function giant(kind:keyof typeof giants, x:number, y:number, height:number):Scenery {
    const { source, aspect, anchorX, anchorY } = giants[kind];
    return { source, x, y, height, width:height*aspect, anchorX, anchorY };
}

export const canopyHeights: DistrictPainting = {
    sector:12, rect:[-4,-4,20,20],
    ground: grove+'rootwood-ground.avif?v=d0fc6a26',
    shadows: grove+'canopy-shadows.webp?v=09c47520',
    borders: canopyBorders,
    scenery: [
        giant('mother', 1.62, 4.46, 5.90),
        giant('forked', 6.35, 8.61, 5.53),
        giant('vault', 11.52, 7.57, 5.74),
        giant('forked', 3.58, .49, 4.63),
        giant('mother', 9.62, .55, 4.95),
        woodlandPlant('storm-cedar', .49, 1.67, 3.13),
        woodlandPlant('dome-cedar', 6.66, .61, 3.08),
        woodlandPlant('lean-cedar', .44, 11.61, 3.57),
        // One sweeping root crosses the road. Its two halves meet over the lane
        // and are drawn at the ground depth of the trunk and the near buttress.
        {source:root, crop:[0,0,101,383], x:1.62, y:4.46, width:1.381768, height:5.244,
            anchorX:.257822, anchorY:.369756},
        {source:root, crop:[100,0,117,383], x:3.52, y:7.45, width:1.600662, height:5.244,
            anchorX:.554872, anchorY:.939931},
        {source:grove+'worldroot-colossus-v1.webp?v=85106406', x:4.10, y:3.48,
            width:2.72284, height:2.58, anchorX:.51, anchorY:.95, posts:[.19,.68]},
        // Its lashings are high on both trunks. Sort the rope against the nearer trunk's foot.
        {source:grove+'rope-walk-v1.webp?v=b59bd23c', x:6.35, y:8.617, width:5.56, height:1.73,
            anchorX:.033, anchorY:2.16},
        // The deck is fastened to the forked cedar. Its ladder reaches the
        // southern edge of the stronghold parcel above the ordinary approach.
        {source:stronghold, crop:[0,0,180,182], x:6.35, y:8.625, width:2.50, height:182/72,
            anchorX:.317, anchorY:1.523077},
        {source:stronghold, crop:[48,181,60,179], x:6.48, y:9.70, width:60/72, height:179/72,
            anchorX:.307, anchorY:.969832},
    ],
};
