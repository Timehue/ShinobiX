import type { DistrictPainting, Scenery } from './painted-districts';
import { ashenLeafCanopy } from './ashen-leaf-canopy';
import { ashenLeafBorders, ashenLeafCoastRim } from './ashen-leaf-borders';

const village = '/sector-map/ashen-leaf-gates/';
const timber = village + 'stone-palisade.avif?v=c6209597';

function entryLantern(x: number, y: number): Scenery {
    return {source: '/sector-map/heartwood/lantern.webp?v=5', x, y,
        width: .46, height: .85, anchorX: .5, anchorY: .98};
}

export const ashenLeafGates: DistrictPainting = {
    sector: 9,
    rect: [-6, -4, 22, 20],
    nativeRimRect: [-6, -4, 22, 20],
    paintedRimAt: ashenLeafCoastRim,
    ground: village + 'gate-ground.avif?v=0a7f4b3f',
    shadows: village + 'gate-shadows.webp?v=c0f25e31',
    borders: ashenLeafBorders,
    scenery: [
        // Two stone-footed curtains flank the public road. The side walls climb back to the lookout.
        {source: timber, crop: [2, 2, 248, 140], x: 4.2029, y: 7.9076,
            width: 3.81, height: 2.13, anchorX: 0.5388, anchorY: 0.9096},
        {source: timber, crop: [252, 2, 98, 140], x: 7.7656, y: 7.9076,
            width: 1.5, height: 2.13, anchorX: 0.4837, anchorY: 0.9096},
        {source: village + 'inner-roofline.avif?v=bc3c38f4', x: 6.558, y: 3.7032,
            width: 5.99, height: 5.26, anchorX: 0.7442, anchorY: 0.3561},
        {source: village + 'east-return.avif?v=dfb09825', x: 7.95, y: 5.3949,
            width: 0.72, height: 2.6, anchorX: 0.8055, anchorY: 0.8096},
        {source: village + 'west-workshop.avif?v=311bec34', x: 4.545, y: 6.7507,
            width: 2.42, height: 1.82, anchorX: 0.688, anchorY: 0.8575},
        {source: village + 'inner-village.webp?v=fefca377', x: 5.9925, y: 6.2656,
            width: 2.1, height: 1.78, anchorX: 0.4536, anchorY: 0.9582},
        {source: village + 'guard-gallery.avif?v=b2108500', x: 7.36, y: 6.88,
            width: 1.51, height: 1.59, anchorX: 0.5695, anchorY: 0.9057},
        {source: village + 'leaf-gate-guard.webp?v=3b4c488d', x: 6.5, y: 7.9076,
            width: 1.8, height: 1.65, anchorX: 0.5278, anchorY: 0.9319, posts: [0.1852, 0.8783]},
        {source: village + 'founder.webp?v=759f7fd6', x: 5.34, y: 8.81,
            width: .63, height: 1.67, anchorX: .50, anchorY: .973},
        entryLantern(5.73, 7.995), entryLantern(7.27, 7.995),
        entryLantern(8.80, 4.83), entryLantern(8.80, 6.34),
        ...ashenLeafCanopy,
    ],
};
