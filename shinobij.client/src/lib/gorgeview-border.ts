import { gorgeviewRoadWoodland } from './gorgeview-road-woodland';

const art = '/sector-map/gorgeview-plateau/';

// Each source is cut from one painting in world coordinates. The ownership
// change is the shared vertical cut between the first two pieces.
export const gorgeviewBorders = [{
    neighbor: 15,
    neighborOffset: [-40, -12],
    scenery: gorgeviewRoadWoodland,
    slices: [
        { source: art + 'heartwood-road.avif?v=88b0b8d4', rect: [-32, -13, 24, 13], gutter: 4 },
        { source: art + 'shelf-road.avif?v=8b38e6c5', rect: [-8, -13, 4, 13], gutter: 4 },
        { source: art + 'woodland-elbow.avif?v=56ab12d7', rect: [-4, -13, 11, 10], gutter: 4 },
        { source: art + 'gorge-wall.avif?v=65ba5024', rect: [-10, 0, 6, 11], gutter: 4 },
    ],
}] as const;
