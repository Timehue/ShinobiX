import type { DistrictPainting } from './painted-districts';

const land = '/sector-map/lantern-vigil/';
const bankArt = land + 'roadside-banks.webp?v=f76a711c';

export const lanternVigil: DistrictPainting = {
    sector: 64,
    opaqueInset: 5,
    rect: [-3, -3, 18, 18],
    ground: land + 'ground.avif?v=dc84a279',
    shadows: land + 'shadows.webp?v=c265454c',
    scenery: [
        // Upper east bank. Each slice has its own ground contact.
        {source: bankArt, crop: [0, 0, 84, 160], x: 11.51, y: 1.7024,
            width: 1.06, height: 2.23, anchorX: .5, anchorY: .88, groundShadow: true},
        {source: bankArt, crop: [0, 160, 84, 160], x: 11.51, y: 3.9324,
            width: 1.06, height: 2.23, anchorX: .5, anchorY: .88, groundShadow: true},
        // Lower east bank. Each slice has its own ground contact.
        {source: bankArt, crop: [100, 0, 84, 120], x: 11.51, y: 8.1785333,
            width: 1.06, height: 1.6233333, anchorX: .5, anchorY: .88, groundShadow: true},
        {source: bankArt, crop: [100, 120, 84, 120], x: 11.51, y: 9.8018667,
            width: 1.06, height: 1.6233333, anchorX: .5, anchorY: .88, groundShadow: true},
        {source: bankArt, crop: [100, 240, 84, 120], x: 11.51, y: 11.4252,
            width: 1.06, height: 1.6233333, anchorX: .5, anchorY: .88, groundShadow: true},
        // South bank. Each slice has its own ground contact.
        {source: bankArt, crop: [0, 366, 160, 102], x: 0.8666667, y: 11.896,
            width: 2.0533333, height: 1.2, anchorX: .5, anchorY: .88, groundShadow: true},
        {source: bankArt, crop: [160, 366, 160, 102], x: 2.92, y: 11.896,
            width: 2.0533333, height: 1.2, anchorX: .5, anchorY: .88, groundShadow: true},
        {source: bankArt, crop: [320, 366, 160, 102], x: 4.9733333, y: 11.896,
            width: 2.0533333, height: 1.2, anchorX: .5, anchorY: .88, groundShadow: true},
        {source: bankArt, crop: [480, 366, 160, 102], x: 7.0266667, y: 11.896,
            width: 2.0533333, height: 1.2, anchorX: .5, anchorY: .88, groundShadow: true},
        {source: bankArt, crop: [640, 366, 160, 102], x: 9.08, y: 11.896,
            width: 2.0533333, height: 1.2, anchorX: .5, anchorY: .88, groundShadow: true},
        {source: bankArt, crop: [800, 366, 160, 102], x: 11.1333333, y: 11.896,
            width: 2.0533333, height: 1.2, anchorX: .5, anchorY: .88, groundShadow: true},
        {source: land + 'vigil-shelter.avif?v=0cd57565', x: 3.745, y: 2.77, width: 2.4976, height: 1.5502,
            anchorX: 0.3845, anchorY: 0.9442, groundShadow: true, posts: [0.1383, 0.6307]},
        {source: land + 'behemoth-torso.avif?v=29a9f5ba', x: 2.62, y: 9.48, width: 3.1005, height: 2.7129,
            anchorX: 0.4237, anchorY: 0.9335, groundShadow: true, posts: [0.1528, 0.6947]},
        {source: land + 'behemoth-head.avif?v=78113327', x: 5.025, y: 9.22, width: 1.6651, height: 1.6651,
            anchorX: 0.4231, anchorY: 0.9252, groundShadow: true, posts: [0.1858, 0.6603]},
        {source: land + 'rear-vigil-lantern.avif?v=0e80c30e', x: 4.48, y: 7.72, width: 0.5311, height: 1.6938,
            anchorX: 0.4353, anchorY: 0.9477, groundShadow: true},
        {source: '/sector-map/lantern-approach/bank-lantern.avif?v=ff02543e', x: 1.13, y: 9.78, width: 0.7, height: 1.13,
            anchorX: 0.5377, anchorY: 0.8835},
        {source: '/sector-map/lantern-approach/keepers-lantern.avif?v=46de5d29', x: 6.35, y: 9.75, width: 0.68, height: 1.2,
            anchorX: 0.5291, anchorY: 0.9462},
    ],
    borders: [
        {neighbor: 56, neighborOffset: [-32, -12],
            slices: [
                {source: land + 'from-56.avif?v=41f276c8', rect: [-27, -13, 11, 25], gutter: 4},
                {source: land + 'toward-56.avif?v=fe192286', rect: [-16, -13, 23, 25], gutter: 4},
            ],
        },
    ],
};
