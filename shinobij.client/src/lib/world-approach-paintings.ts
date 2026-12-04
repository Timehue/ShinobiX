import { pointAlong, type WorldRoad } from '../../../shared/continuous-world-space';

const approaches = [
    { from: 56, to: 57, distance: 70, name: 'hollow-temple-crossing' },
    { from: 66, to: 72, distance: 16, name: 'obsidian-drill-approach' },
    { from: 112, to: 116, distance: 24, name: 'low-water-quay' },
];

/** The centre of each painting is registered to its bend on the travel path. */
export function approachPaintings(roads: readonly WorldRoad[]) {
    return approaches.flatMap(approach => {
        const road = roads.find(r => r.a.sector === approach.from && r.b.sector === approach.to);
        return road ? [{ ...pointAlong(road.points, approach.distance), name: approach.name }] : [];
    });
}
