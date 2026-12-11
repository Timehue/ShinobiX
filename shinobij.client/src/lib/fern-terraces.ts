import type { DistrictPainting } from './painted-districts';
import { woodlandPlant } from './deepwood-scenery';
import { fernBorders } from './fern-borders';

const terraces = '/sector-map/fern-terraces/';

export const fernTerraces: DistrictPainting = {
    sector: 16,
    rect: [-4, -4, 20, 20],
    ground: terraces + 'terrace-ground.avif?v=2b183a55',
    shadows: terraces + 'terrace-shadows.webp?v=2cd54dd2',
    borders: fernBorders,
    scenery: [
        {source: terraces + 'terrace-hut-v1.webp?v=aabac574',
            x: 3.69, y: 4.43, width: 2.35, height: 1.98, anchorX: .599, anchorY: .854},
        {source: terraces + 'warden-post-v1.webp?v=491a35fb',
            x: 7.43, y: 9.65, width: 2.0, height: 1.65, anchorX: .709, anchorY: .85},
        woodlandPlant('grove-cedar', .60, 1.40, 2.78),
        woodlandPlant('pillar-cedar', 1.60, 11.50, 2.58),
    ],
};
