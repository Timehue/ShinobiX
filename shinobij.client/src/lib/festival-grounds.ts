import type { DistrictPainting } from './painted-districts';

import { FESTIVAL_SITE } from '../../../shared/sector-festival-work';

const land = '/sector-map/festival-grounds/';

export const festivalGrounds: DistrictPainting = {
    sector: 52,
    rect: [-3, -3, 18, 18],
    ground: land + 'ground.avif?v=c3990264',
    shadows: land + 'shadows.webp?v=b0eef6b1',
    scenery: [
        // The divider and both verges are walkable. The welcome house's stone
        // shoulder at tile 15 carries both lights along the western approach.
        {source: '/sector-map/lantern-approach/north-lantern-west.avif?v=d823b10f', x: 3.82, y: 1.06,
            width: 0.8182, height: 1.4498, anchorX: 0.1138, anchorY: 0.9692},
        {source: '/sector-map/lantern-approach/north-lantern-east.avif?v=00640138', x: 3.96, y: 1.98,
            width: 0.7895, height: 1.5359, anchorX: 0.5276, anchorY: 0.9531},
        {source: land + 'west-stall.avif?v=dcd68c7d', x: 2.45, y: 5.68, width: 1.9091, height: 1.1483,
            anchorX: 0.4939, anchorY: 0.9713, groundShadow: true, posts: [0.0801, 0.9077]},
        {source: land + 'southeast-stall.avif?v=201321a4', x: 11.49, y: 8.97, width: 1.177, height: 1.2632,
            anchorX: 0.4813, anchorY: 0.9763, groundShadow: true, posts: [0.116, 0.8467]},
        {source: land + 'south-stall.avif?v=0f9e7155', x: 0.845, y: 11.61, width: 2.0096, height: 1.0191,
            anchorX: 0.4919, anchorY: 0.9976, groundShadow: true, posts: [0.0814, 0.9025]},
        {source: land + 'southern-bench-stall.avif?v=88afb7b8', x: 7.555, y: 11.6, width: 1.9809, height: 1.0478,
            anchorX: 0.4952, anchorY: 0.9744, groundShadow: true, posts: [0.0837, 0.9066]},
        {source: land + 'far-stall.avif?v=67f4f792', x: 10.615, y: 11.56, width: 1.6794, height: 1.0478,
            anchorX: 0.5001, anchorY: 0.9774, groundShadow: true, posts: [0.0922, 0.908]},
        {source: land + 'welcome-ruin.avif?v=bbe2f78e', x: 2.1, y: 2.9, width: 3.12, height: 2.05,
            anchorX: 0.5, anchorY: 0.965,
            restoration: {id: 'festival-welcome', restored: land + 'welcome-restored.avif?v=683cd774', weathered: land + 'welcome-weathered.avif?v=67a7505b'}},
        {source: land + 'performers-ruin.avif?v=613e96da', x: 1.62, y: 8.83, width: 2.11, height: 1.83,
            anchorX: 0.5, anchorY: 0.965,
            restoration: {id: 'festival-steps-house', restored: land + 'performers-restored.avif?v=3d989bb6', weathered: land + 'performers-weathered.avif?v=632af394'}},
        {source: land + 'lantern-ruin.avif?v=137c603b', x: 4.42, y: 9.71, width: 1.15, height: 1.54,
            anchorX: 0.5, anchorY: 0.965,
            restoration: {id: 'festival-lantern-house', restored: land + 'lantern-restored.avif?v=b6c8d33c', weathered: land + 'lantern-weathered.avif?v=7d2248ed'}},
        {source: land + 'tea-covered.avif?v=71e3f6f6', x: 9.52, y: 8.58, width: 1.78, height: 1.6,
            anchorX: 0.5, anchorY: 0.965,
            workState: {base: FESTIVAL_SITE.packed, active: FESTIVAL_SITE.open, activeSource: land + 'tea-serving.avif?v=516a1af6'}},
    ],
    roadFurniture: [{kind: 'overpass', x: 12.5, y: 4.5}],
    borders: [
        {neighbor: 56, neighborOffset: [0, -64],
            slices: [
                {source: land + 'from-56.avif?v=a2fd8859', rect: [-1, -59, 13, 33], gutter: 4},
                {source: land + 'toward-56.avif?v=60775390', rect: [-1, -26, 13, 33], gutter: 4},
            ],
        },
        {neighbor: 57, neighborOffset: [40, -108],
            slices: [
                {source: land + 'temple-lane.avif?v=ea27d037', rect: [41, -103, 13, 57], gutter: 4},
                {source: land + 'from-57.avif?v=4cdb2a1d', rect: [1, -46, 27, 14], gutter: 4},
                {source: land + 'toward-57.avif?v=1c3c2aba', rect: [28, -48, 16, 16], gutter: 4},
                {source: land + 'crossing-57-3.avif?v=86c8f030', rect: [44, -46, 10, 13], gutter: 4},
            ],
        },
    ],
};
