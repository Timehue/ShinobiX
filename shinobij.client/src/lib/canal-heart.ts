import type { DistrictPainting } from './painted-districts';

const land = '/sector-map/canal-heart/';

export const canalHeart: DistrictPainting = {
    sector: 8,
    rect: [-3, -3, 18, 18],
    ground: land + 'ground.avif?v=fab34bba',
    shadows: land + 'shadows.webp?v=757e0507',
    scenery: [
        {source: land + 'quay-houses.avif?v=51ba1c7f', x: 4.005, y: 7.96, width: 2.7703, height: 2.555,
            anchorX: 0.4612, anchorY: 0.8682, groundShadow: true, posts: [0.2212, 0.7013]},
        {source: land + 'quay-watch.avif?v=c54bce87', x: 8.965, y: 8.85, width: 3.1579, height: 3.1866,
            anchorX: 0.4662, anchorY: 0.9619, groundShadow: true, posts: [0.2493, 0.6831]},
        {source: land + 'ryujin-fountain.avif?v=313b1b84', x: 9.32, y: 11.82, width: 2.8134, height: 2.4833,
            anchorX: 0.5219, anchorY: 0.9333, groundShadow: true},
    ],
    borders: [
        {neighbor: 2, neighborOffset: [-20, -24],
            slices: [
                {source: land + 'from-2.avif?v=41d2d9f5', rect: [-21, -19, 22, 26], gutter: 4},
                {source: land + 'toward-2.avif?v=b7ba2653', rect: [1, -19, 11, 26], gutter: 4},
            ],
        },
        {neighbor: 3, neighborOffset: [0, -36],
            slices: [
                {source: land + 'from-3.avif?v=bd9fea14', rect: [-2, -31, 13, 19], gutter: 4},
                {source: land + 'toward-3.avif?v=26c7874e', rect: [-2, -12, 13, 19], gutter: 4},
                {source: land + 'canal-verge.avif?v=07463d13', rect: [-14, -1.5, 22, 15]},
            ],
        },
    ],
};
