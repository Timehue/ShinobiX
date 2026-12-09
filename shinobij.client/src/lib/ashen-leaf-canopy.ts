import type { Scenery } from './painted-districts';
import { woodlandPlant } from './deepwood-scenery';

const canopy = '/sector-map/ashen-leaf-gates/village-maples-and-firs.avif?v=183c9119';

/** The village maples flank the inhabited wall. The taller firs grow on the outer banks. */
export const ashenLeafCanopy: readonly Scenery[] = [
    // yellow maple
    {source: canopy, crop: [193, 2, 186, 166], x: 3.46, y: 4.03, width: 3.689, height: 3.287,
        anchorX: 0.386, anchorY: 0.977},
    // twin color maple
    {source: canopy, crop: [511, 2, 134, 158], x: 9.78, y: 4.61, width: 2.785, height: 3.3,
        anchorX: 0.511, anchorY: 0.977},
    // spreading maple
    {source: canopy, crop: [2, 172, 217, 161], x: 2.09, y: 11.92, width: 4.29, height: 3.192,
        anchorX: 0.267, anchorY: 0.977},
    // red maple
    {source: canopy, crop: [223, 172, 223, 173], x: 7.53, y: 2.66, width: 4.647, height: 3.6,
        anchorX: 0.377, anchorY: 0.977},
    // north fir
    {source: canopy, crop: [450, 172, 179, 178], x: -0.68, y: 0.65, width: 3.727, height: 3.7,
        anchorX: 0.506, anchorY: 0.977},
    // shore fir
    {source: canopy, crop: [633, 172, 146, 193], x: -4.71, y: 4.22, width: 3.045, height: 4.02,
        anchorX: 0.491, anchorY: 0.977},
    // bent fir
    {source: canopy, crop: [2, 369, 157, 151], x: 14.68, y: 14.82, width: 3.268, height: 3.14,
        anchorX: 0.437, anchorY: 0.977},
    // canopy maple
    {source: canopy, crop: [163, 369, 196, 147], x: 8.37, y: 11.85, width: 4.089, height: 3.07,
        anchorX: 0.352, anchorY: 0.977},
    // gold maples
    {source: canopy, crop: [363, 369, 192, 166], x: 2.28, y: 7.998, width: 3.35, height: 2.9,
        anchorX: 0.435, anchorY: 0.977, posts: [0.435, 0.542]},
    woodlandPlant('grove-cedar', -4.40, 4.68, 2.84),
    woodlandPlant('pillar-cedar', -.58, 10.32, 2.73),
    woodlandPlant('storm-cedar', 15.71, 7.32, 3.05),
];
