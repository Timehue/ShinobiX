import type { Scenery } from './painted-districts';

const relief = '/sector-map/lavafront/earthwork-returns.webp?v=e12f623b';
const stakes = '/sector-map/lavafront/breached-earthworks.webp?v=0422a80b';

// The eroded north line resumes on the detached rock spur. The southern ridge
// curves around the closed shelf and ends before the south approach.
export const cinderBankReturns: readonly Scenery[] = [
    {source:stakes, x:0.34, y:-0.44, width:0.66815, height:0.83, anchorX:0.26609, anchorY:0.952, crop:[104,2,115,130]},
    {source:relief, x:0.35292, y:-0.38993, width:0.61327, height:0.92247, anchorX:0.43878, anchorY:0.46622, groundShadow:true, crop:[2,2,49,74]},
    {source:stakes, x:-0.65, y:0.38, width:0.43442, height:0.58, anchorX:0.43897, anchorY:0.952, crop:[2,136,107,130]},
    {source:stakes, x:-0.18, y:0.4, width:0.57572, height:0.77, anchorX:0.44778, anchorY:0.952, crop:[333,2,108,130]},
    {source:relief, x:-0.57324, y:0.40788, width:0.8761, height:0.66068, anchorX:0.46429, anchorY:0.46226, groundShadow:true, crop:[55,2,70,53]},
    {source:relief, x:0.20274, y:0.40788, width:0.97623, height:0.9474, anchorX:0.45513, anchorY:0.51974, groundShadow:true, crop:[129,2,78,76]},
    {source:stakes, x:0.6, y:0.7, width:0.477, height:0.65, anchorX:0.54292, anchorY:0.952, crop:[223,2,106,130]},
    {source:relief, x:0.64079, y:0.73199, width:0.82604, height:0.78534, anchorX:0.55303, anchorY:0.65873, groundShadow:true, crop:[211,2,66,63]},
    {source:relief, x:1.14625, y:9.55625, width:0.875, height:0.625, anchorX:0.52143, anchorY:0.45, groundShadow:true, crop:[281,2,70,50]},
    {source:stakes, x:0.83, y:9.86, width:0.64301, height:0.86, anchorX:0.44778, anchorY:0.952, crop:[333,2,108,130]},
    {source:relief, x:0.68375, y:9.91875, width:0.925, height:0.825, anchorX:0.62838, anchorY:0.58333, groundShadow:true, crop:[355,2,74,66]},
    {source:stakes, x:0.48, y:10.16, width:0.59171, height:0.79, anchorX:0.43897, anchorY:0.952, crop:[2,136,107,130]},
    {source:relief, x:0.47125, y:10.48125, width:0.75, height:0.9, anchorX:0.575, anchorY:0.57639, groundShadow:true, crop:[2,82,60,72]},
    {source:stakes, x:0.57, y:10.76, width:0.7406, height:0.92, anchorX:0.26609, anchorY:0.952, crop:[104,2,115,130]},
    {source:relief, x:0.49625, y:11.08125, width:0.9875, height:1.0125, anchorX:0.46203, anchorY:0.37654, groundShadow:true, crop:[66,82,79,81]},
    {source:stakes, x:0.26, y:11.16, width:0.45236, height:0.66, anchorX:0.70061, anchorY:0.952, crop:[113,136,99,130]},
    {source:stakes, x:1.21, y:11.42, width:0.55772, height:0.76, anchorX:0.54292, anchorY:0.952, crop:[223,2,106,130]},
    {source:stakes, x:2.16, y:11.49, width:0.42494, height:0.62, anchorX:0.70061, anchorY:0.952, crop:[113,136,99,130]},
    {source:stakes, x:0.72, y:11.58, width:0.7084, height:0.88, anchorX:0.26609, anchorY:0.952, crop:[104,2,115,130]},
    {source:stakes, x:3.15, y:11.58, width:0.5957, height:0.74, anchorX:0.26609, anchorY:0.952, crop:[104,2,115,130]},
    {source:relief, x:0.84625, y:11.61875, width:1.175, height:1.075, anchorX:0.5266, anchorY:0.50581, groundShadow:true, crop:[149,82,94,86]},
    {source:stakes, x:3.69, y:11.65, width:0.31846, height:0.4, anchorX:0.46, anchorY:0.952, crop:[216,136,115,130]},
    {source:stakes, x:1.69, y:11.73, width:0.65163, height:0.87, anchorX:0.43897, anchorY:0.952, crop:[2,136,107,130]},
    {source:relief, x:3.38375, y:11.73125, width:1.0375, height:0.875, anchorX:0.51205, anchorY:0.52143, groundShadow:true, crop:[2,172,83,70]},
    {source:stakes, x:2.62, y:11.76, width:0.62058, height:0.83, anchorX:0.44778, anchorY:0.952, crop:[333,2,108,130]},
    {source:relief, x:1.63375, y:11.76875, width:1.075, height:0.9875, anchorX:0.52907, anchorY:0.56329, groundShadow:true, crop:[247,82,86,79]},
    {source:relief, x:2.43375, y:11.78125, width:1.0375, height:0.9375, anchorX:0.46386, anchorY:0.56667, groundShadow:true, crop:[337,82,83,75]},
];
