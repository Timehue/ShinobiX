import type { DistrictPainting } from './painted-districts';
import { gorgeviewBorders } from './gorgeview-border';
import { heartwoodKit } from './heartwood-trial-assets';
import { heartwoodPropAnchors } from './heartwood-prop-anchors';

const plateau = '/sector-map/gorgeview-plateau/';
const kirin = plateau+'split-kirin-v2.webp?v=23bdf61d';

export const gorgeviewPlateau: DistrictPainting = {
    sector: 14,
    rect: [-4,-3,24,20],
    shadowRect: [-4,-3,21,20],
    nativeRimRect: [-4,-3,21,20],
    distantCanopyRect: [15.6,7.5,4.4,7.5],
    ground: plateau+'plateau-ground.avif?v=1633deb2',
    shadows: plateau+'plateau-shadows.webp?v=176bbfae',
    borders: gorgeviewBorders,
    scenery: [
        // Both fragments of the carved Kirin rest on the closed northeastern summit.
        {source:kirin, crop:[4,4,151,99], x:8.80,y:2.57,width:1.74802,height:1.15144,
            anchorX:.45,anchorY:.942},
        {source:kirin, crop:[159,4,100,123], x:9.87,y:1.48,width:1.15978,height:1.42678,
            anchorX:.56,anchorY:.913},
        {source:plateau+'lightning-cedar-v1.webp?v=0dd1e3db',x:10.46,y:1.59,width:1.9466,height:2.34,
            anchorX:.2694,anchorY:.9237},
        // The watch post's west wall continues into the windbreak around the cold hearth.
        {source:plateau+'stone-watch-post-v1.webp?v=960428fd',x:4.35,y:3.50,width:1.98,height:1.74,
            anchorX:.65,anchorY:.915},
        {source:plateau+'stone-windbreak-v1.webp?v=d33246f0',x:3.29,y:3.32,width:.92,height:.59,
            anchorX:.2827,anchorY:.7917},
        {source:plateau+'cold-fire-ring-v1.webp?v=087fe7df',x:3.72,y:3.78,width:.64,height:.39,
            anchorX:.4906,anchorY:.6258},
        {source:heartwoodKit+'storm-cedar.webp?v=5',x:1.48,y:2.28,width:2.98,height:2.88,
            anchorX:heartwoodPropAnchors['storm-cedar'][0],anchorY:heartwoodPropAnchors['storm-cedar'][1]},
        {source:heartwoodKit+'grove-cedar.webp?v=5',x:2.17,y:6.20,width:3.32,height:2.92,
            anchorX:heartwoodPropAnchors['grove-cedar'][0],anchorY:heartwoodPropAnchors['grove-cedar'][1]},
        {source:heartwoodKit+'lean-cedar.webp?v=5',x:1.18,y:11.56,width:2.23,height:2.76,
            anchorX:heartwoodPropAnchors['lean-cedar'][0],anchorY:heartwoodPropAnchors['lean-cedar'][1]},
    ],
};
