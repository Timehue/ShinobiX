import { canopyToHeadlandWoodland, plateauToHeadlandWoodland } from './headland-road-woodland';

const art = '/sector-map/headland-woods/';

export const headlandBorders = [{
    neighbor: 12, neighborOffset: [-28,-8], scenery: canopyToHeadlandWoodland,
    slices: [
        {source:art+'cedar-turn.avif?v=ccf02cea', rect:[-21,-8,9,20], gutter:4},
        {source:art+'spur-road.avif?v=3ee75b00', rect:[-12,-1,7,13], gutter:4},
    ],
}, {
    neighbor: 14, neighborOffset: [4,48], scenery: plateauToHeadlandWoodland,
    slices: [
        {source:art+'wind-road.avif?v=521518b2', rect:[3,18,13,10], gutter:4},
        {source:art+'gorge-approach.avif?v=7c042b03', rect:[3,28,13,23], gutter:4},
    ],
}] as const;
