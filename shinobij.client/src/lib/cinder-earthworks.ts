import type { Scenery } from './painted-districts';

const bank = '/sector-map/lavafront/breached-earthworks.webp?v=0422a80b';
const graves = '/sector-map/cinder-foothills/graves.webp?v=d61eecb4';

// From the northern high ground, down through the breach and around the southern knoll.
// Each bank section and upright has its own painted contact with the terrain.
export const cinderEarthworks: readonly Scenery[] = [
    {source:bank, x:2.73, y:1.43, width:0.70953, height:0.8814, anchorX:0.26609, anchorY:0.952, crop:[104,2,115,130]},
    {source:bank, x:2.46111, y:1.67222, width:1.74444, height:1, anchorX:0.61465, anchorY:0.70556, groundShadow:true, crop:[2,270,157,90]},
    {source:bank, x:2.18, y:1.81, width:0.6174, height:0.91, anchorX:0.69357, anchorY:0.952, crop:[2,2,98,130]},
    {source:bank, x:2.79, y:2.24, width:0.72526, height:0.97, anchorX:0.44778, anchorY:0.952, crop:[333,2,108,130]},
    {source:bank, x:2.46111, y:2.50556, width:1.85556, height:1.32222, anchorX:0.6018, anchorY:0.69328, groundShadow:true, crop:[163,270,167,119]},
    {source:bank, x:2.21, y:2.7, width:0.79989, height:1.09, anchorX:0.54292, anchorY:0.952, crop:[223,2,106,130]},
    {source:bank, x:2.74, y:3.1, width:0.93947, height:1.2543, anchorX:0.43897, anchorY:0.952, crop:[2,136,107,130]},
    {source:bank, x:2.46111, y:3.39444, width:1.81111, height:1.13333, anchorX:0.61043, anchorY:0.76961, groundShadow:true, crop:[334,270,163,102]},
    {source:bank, x:2.16, y:3.48, width:0.7632, height:1.04, anchorX:0.48679, anchorY:0.952, crop:[445,2,106,130]},
    {source:bank, x:2.76, y:3.92, width:0.80959, height:1.0057, anchorX:0.26609, anchorY:0.952, crop:[104,2,115,130]},
    {source:bank, x:2.46111, y:4.11667, width:1.66667, height:1.12222, anchorX:0.60333, anchorY:0.73762, groundShadow:true, crop:[2,393,150,101]},
    {source:bank, x:2.23, y:4.2, width:0.52775, height:0.77, anchorX:0.70061, anchorY:0.952, crop:[113,136,99,130]},
    {source:bank, x:2.48, y:4.68, width:0.38215, height:0.48, anchorX:0.46, anchorY:0.952, crop:[216,136,115,130]},
    {source:bank, x:2.46111, y:4.82778, width:1.48889, height:0.91111, anchorX:0.64552, anchorY:0.87195, groundShadow:true, crop:[156,393,134,82]},
    {source:bank, x:2.61, y:6.34, width:0.23088, height:0.29, anchorX:0.46, anchorY:0.952, crop:[216,136,115,130]},
    {source:bank, x:2.61667, y:6.71667, width:1.15556, height:0.88889, anchorX:0.36058, anchorY:0.75625, groundShadow:true, crop:[294,393,104,80]},
    {source:bank, x:2.85, y:6.72, width:0.5175, height:0.65, anchorX:0.31783, anchorY:0.952, crop:[335,136,115,130]},
    {source:bank, x:2.28, y:7.12, width:0.61685, height:0.9, anchorX:0.70061, anchorY:0.952, crop:[113,136,99,130]},
    {source:bank, x:2.75, y:7.48, width:0.96423, height:1.1978, anchorX:0.26609, anchorY:0.952, crop:[104,2,115,130]},
    {source:bank, x:2.18333, y:7.48333, width:2.1, height:1.15556, anchorX:0.4418, anchorY:0.72596, groundShadow:true, crop:[2,498,189,104]},
    {source:bank, x:1.98, y:7.86, width:0.75586, height:1.03, anchorX:0.48679, anchorY:0.952, crop:[445,2,106,130]},
    {source:bank, x:2.4, y:8.15, width:0.94793, height:1.2656, anchorX:0.43897, anchorY:0.952, crop:[2,136,107,130]},
    {source:bank, x:1.76111, y:8.22778, width:2.4, height:1.15556, anchorX:0.43287, anchorY:0.69712, groundShadow:true, crop:[195,498,216,104]},
    {source:bank, x:1.49, y:8.59, width:0.72595, height:1.07, anchorX:0.69357, anchorY:0.952, crop:[2,2,98,130]},
    {source:bank, x:1.95, y:8.76, width:0.65797, height:0.88, anchorX:0.44778, anchorY:0.952, crop:[333,2,108,130]},
    {source:bank, x:1.50556, y:8.90556, width:1.73333, height:1, anchorX:0.52885, anchorY:0.73889, groundShadow:true, crop:[2,606,156,90]},
    {source:bank, x:1.23, y:9.26, width:0.75586, height:1.03, anchorX:0.48679, anchorY:0.952, crop:[445,2,106,130]},
    {source:bank, x:1.18333, y:9.53889, width:1.26667, height:0.86667, anchorX:0.54825, anchorY:0.86538, groundShadow:true, crop:[162,606,114,78]},
];

// Six low stones and the surviving banner share the eastern knoll.
export const cinderGraves: readonly Scenery[] = [
    {source:graves, x:11.15, y:8.42, width:0.51789, height:0.72, anchorX:0.5, anchorY:0.951, crop:[2,2,82,114]},
    {source:graves, x:12.19, y:8.43, width:0.57596, height:0.67, anchorX:0.5, anchorY:0.951, crop:[88,2,98,114]},
    {source:graves, x:12.53, y:8.86, width:1.25924, height:2.08, anchorX:0.79, anchorY:0.96, crop:[2,120,112,185]},
    {source:graves, x:11.67, y:9.03, width:0.37053, height:0.96, anchorX:0.5, anchorY:0.951, crop:[190,2,44,114]},
    {source:graves, x:12.62, y:9.48, width:0.71657, height:0.66, anchorX:0.5, anchorY:0.951, crop:[238,2,114,105]},
    {source:graves, x:11.15, y:9.95, width:0.5507, height:0.86, anchorX:0.5, anchorY:0.951, crop:[356,2,73,114]},
    {source:graves, x:11.96, y:10.39, width:0.49789, height:0.86, anchorX:0.5, anchorY:0.951, crop:[433,2,66,114]},
];
