import type { DistrictPainting } from './painted-districts';

const land = '/sector-map/clocktower-hill/';

export const clocktowerHill: DistrictPainting = {
    sector: 4,
    rect: [-3, -3, 18, 18],
    ground: land + 'ground.avif?v=9e762a24',
    shadows: land + 'shadows.webp?v=563eaa81',
    scenery: [
        {source: land + 'clock-watch.avif?v=ac996fb1', x: 4.01, y: 9.88, width: 2.71, height: 4.55,
            anchorX: 0.5, anchorY: 0.96},
        {source: land + 'tidecaller.avif?v=fbadee21', workState: {base: 'tide-dormant-shrine-v1', active: 'tide-supported-shrine-v1',
            activeSource: land + 'tidecaller-supported.webp', variants: {'tide-radiant-shrine-v1': land + 'tidecaller-radiant.webp'}}, x: 9, y: 4.81, width: 2.23, height: 2.32,
            anchorX: 0.5, anchorY: 0.96},
        {source: land + 'raijin.avif?v=4e763572', x: 2.09, y: 0.55, width: 2.15, height: 2.72,
            anchorX: 0.5, anchorY: 0.945},
        {source: land + 'harbour-lamp.avif?v=33e37342', x: 8.13, y: 6.18, width: 0.44, height: 1.24,
            anchorX: 0.5, anchorY: 0.96},
        {source: land + 'harbour-lamp.avif?v=33e37342', x: 9.84, y: 6.16, width: 0.44, height: 1.24,
            anchorX: 0.5, anchorY: 0.96},
    ],
    borders: [
        {neighbor: 40, neighborOffset: [28, -44],
            slices: [
                {source: land + 'from-40.avif?v=8ce05ff2', rect: [-1, -39, 41, 9], gutter: 4},
                {source: land + 'toward-40.avif?v=a06cd9e0', rect: [-1, -30, 41, 37], gutter: 4},
            ],
        },
    ],
};
