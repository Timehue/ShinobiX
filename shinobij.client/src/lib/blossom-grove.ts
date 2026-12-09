import type { DistrictPainting, Scenery } from './painted-districts';
import { heartwoodKit } from './heartwood-trial-assets';
import { heartwoodPropAnchors } from './heartwood-prop-anchors';

const grove = '/sector-map/blossom-grove/';

// Coordinates are trunk collars and plinth feet, in Blossom Grove's authored walk mask.
// The southeast opening in the old trees is where the single stone walk enters.
const floweringTrees = {
    arch: {file:'arch-cherry-v1.webp?v=c132e231', ratio:413/260, anchorX:.2137, anchorY:.9303},
    fork: {file:'fork-cherry-v1.webp?v=fa853371', ratio:317/288, anchorX:.4483, anchorY:.9346},
    split: {file:'split-cherry-v1.webp?v=6a5731b6', ratio:417/260, anchorX:.5932, anchorY:.9342},
};
function flowering(tree: keyof typeof floweringTrees, x: number, y: number, height: number): Scenery {
    const {file,ratio,anchorX,anchorY} = floweringTrees[tree];
    return {source: grove + file, x, y, width:height*ratio, height, anchorX, anchorY};
}

function woodland(art: keyof typeof heartwoodPropAnchors, x: number, y: number, width: number, height: number): Scenery {
    const [anchorX, anchorY] = heartwoodPropAnchors[art];
    return {source: heartwoodKit + art + '.webp?v=5', x, y, width, height, anchorX, anchorY};
}

export const blossomGrove: DistrictPainting = {
    sector: 11, rect: [-3,-3,18,18],
    ground: grove + 'grove-ground.avif?v=2a144dfc',
    shadows: grove + 'grove-shadows.webp?v=f880da3a',
    scenery: [
        flowering('arch', .42, 3.27, 2.90),
        flowering('fork', 1.50, .65, 3.43),
        flowering('split', 4.16, .70, 2.75),
        flowering('fork', 7.62, .44, 2.80),
        flowering('arch', 5.90, 3.03, 2.67),
        flowering('split', 1.43, 6.35, 3.06),
        {source: grove+'solar-stag-v1.webp?v=d917ba74', x:4.42, y:3.74, width:1.883, height:2.25, anchorX:.5, anchorY:.9014},
        {source: grove+'keepers-hut-v1.webp?v=2c9fbeb9', x:3.95, y:8.63, width:2.5384, height:1.95, anchorX:.5, anchorY:.9248},
        // The cedar wood continues along the bank behind the cherry crowns and the keeper's yard.
        woodland('lean-cedar', -.59, .72, 2.60, 3.22),
        woodland('grove-cedar', 8.75, -.42, 3.11, 2.74),
        woodland('pillar-cedar', 11.34, .71, 2.72, 3.30),
        woodland('storm-cedar', .46, 9.72, 3.07, 2.95),
        woodland('cedar-sapling', .61, 10.90, 1.01, 1.17),
        woodland('wood-ferns', .94, 8.26, .83, .69),
        woodland('huckleberry', .31, 8.52, 1.07, .74),
        woodland('wood-ferns', 9.54, .26, .69, .58),
    ],
};
