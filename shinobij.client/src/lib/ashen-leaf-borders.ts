import { woodlandPlant as plant } from './deepwood-scenery';

const gate = '/sector-map/ashen-leaf-gates/';

export const ashenLeafBorders = [{
    neighbor: 10,
    neighborOffset: [-18, -38],
    scenery: [
        plant('cedar', -9.59, -17.57, 2.92),
        plant('storm-cedar', -8.47, -13.25, 3.03),
        plant('cedar-sapling', -15.65, -9.75, 1.79),
        plant('lean-cedar', -9.53, -6.67, 3.18),
        plant('pillar-cedar', -6.47, -4.63, 2.78),
    ],
    slices: [
        { source: gate + 'cliffside-way.avif?v=9e5cfe19', rect: [-22,-26,16,22], gutter: 4 },
        { source: gate + 'salt-bend.avif?v=dfe14ef3', rect: [-22,-4,16,20], gutter: 4 },
    ],
}, {
    neighbor: 15,
    neighborOffset: [34, -34],
    scenery: [
        plant('cedar', 15.43, -6.31, 3.30),
        plant('cedar-sapling', 9.60, -9.53, 1.85),
        plant('grove-cedar', 15.65, -13.69, 3.10),
        plant('lean-cedar', 9.26, -17.52, 2.86),
        plant('storm-cedar', 15.35, -20.62, 3.25),
        plant('cedar', 9.53, -25.58, 3.02),
        plant('pillar-cedar', 21.47, -32.73, 2.45),
    ],
    slices: [
        { source: gate + 'cedar-lane.avif?v=195b5f87', rect: [7,-22,11,18], gutter: 4 },
        { source: gate + 'shrine-bend.avif?v=726dd9a1', rect: [7,-35,13,13], gutter: 4 },
        { source: gate + 'heartwood-way.avif?v=3d8a60e7', rect: [20,-35,14,13], gutter: 4 },
    ],
}] as const;



// Inland extent of the painted coastal shelf and its rocky bank, in village-local cells.
// Native upland conifers resume beyond this outline. Their roots must stay off the shingle.
const coastalBank: readonly [number, number][] = [
    [-22,-16.85], [-20.1,-15.35], [-16,-15.12], [-12.6,-15.47],
    [-9.3,-14.20], [-6.8,-13.62], [-3.3,-12.88], [-.5,-12.76],
    [1.8,-11.90], [3.2,-8.29], [5.2,-4.84], [6.9,-2.87],
    [10.2,-2.56], [12.4,-3.21], [13.8,-4.74], [16.0,-9.68],
];

// The low southern bedrock shoulder runs under the open shelf south of the village.
const southernLip: readonly [number, number][] = [
    [-2.12,16.37], [.45,16.91], [3.15,17.40], [5.53,17.19],
    [8.05,17.73], [10.48,17.61], [12.49,16.92], [14.65,16.22],
];

function edgeHeight(profile: readonly [number, number][], at: number) {
    if (at < profile[0]![0]) return -Infinity;
    for (let i = 1; i < profile.length; i++) {
        const [end, next] = profile[i]!;
        if (at > end) continue;
        const [start, prior] = profile[i - 1]!;
        return prior + (next - prior) * (at - start) / (end - start);
    }
    return -Infinity;
}

export function ashenLeafCoastRim(x: number, y: number) {
    return (x >= -22 && x <= edgeHeight(coastalBank, y))
        || (y >= 13 && y <= edgeHeight(southernLip, x));
}
