import { useEffect, useState } from 'react';
import { cartDistance, pointOnRoad } from '../../../shared/merchant-road';
import { cartRoad, tracedRoads, type Traced } from './merchant-cart-road';
import type { LoiterPosition } from './wanderer-loiter';

/*
 * People and beasts who travel from sector to sector on foot: the couriers and
 * the migrating herd. Like the merchant's cart they follow the painted road,
 * rest on the way and reach the edge as they leave, all from the event's own
 * clock, so every player sees them in the same place.
 */

/** The traced roads, once they are here. Until then a traveller waits at its post. */
export function useTracedRoads(wanted: boolean): Traced | null {
    const [roads, setRoads] = useState<Traced | null>(null);
    useEffect(() => {
        if (!wanted || roads) return;
        let gone = false, retry = 0;
        const load = () => { tracedRoads().then((traced) => { if (!gone) setRoads(traced); }, () => { if (!gone) retry = window.setTimeout(load, 5000); }); };
        load();
        return () => { gone = true; window.clearTimeout(retry); };
    }, [wanted, roads]);
    return roads;
}

/**
 * When each trip through a sector began and ends, on this device's clock. A
 * read arrives a little late by a different amount each time; the earliest
 * estimate is the truest, and keeping it stops a walker twitching at each read.
 */
type Trip = { from: number; until: number; /** How far it was drawn along the road, and when. */ d: number; t: number };
const trips = new Map<string, Trip>();
function tripOf(key: string, from: number, until: number): Trip {
    const known = trips.get(key);
    const settle = (was: number, now: number) => Math.abs(was - now) > 2500 ? now : Math.min(was, now);
    if (known) return Object.assign(known, { from: settle(known.from, from), until: settle(known.until, until) });
    if (trips.size > 40) trips.clear();
    const trip = { from, until, d: 0, t: 0 };
    trips.set(key, trip);
    return trip;
}

export type RoadTrip = {
    /** One traveller's trip through one sector. */
    key: string;
    sector: number; previous: number | null; next: number | null;
    hereMs: number; leavesInMs: number;
    /** When those two were read, on this device's clock. */
    at: number;
    /** Tiles a second. */
    speed: number;
    /** Tiles to the side of the road's middle, and behind the first of the group. */
    side: number; behind: number;
    /** Not on the way yet: it stands this far along the road until it is time to go. */
    post?: number;
};

/** Where each courier stands along its road before it sets out, in tiles from the village gate. The first is ahead. */
export const courierPost = (index: number): number => 1.4 + (2 - index) * 1.1;

/** Where a traveller is at any moment of its trip. */
export function roadPose(traced: Traced, trip: RoadTrip): () => LoiterPosition {
    const { line, fork } = cartRoad(traced, trip.sector, trip.previous, trip.next);
    const time = tripOf(trip.key, trip.at - trip.hereMs, trip.at + trip.leavesInMs);
    const along = (now: number) => {
        const left = Math.max(0, time.until - now);
        const first = trip.post === undefined ? cartDistance(line, fork, Math.max(0, now - time.from), left, trip.speed) : line.length - left / 1000 * trip.speed;
        // The group closes up as it leaves, so its last one is at the edge too.
        return Math.max(trip.post ?? 0, first - trip.behind * Math.min(1, (line.length - first) / 3));
    };
    return () => {
        const now = Date.now(), due = along(now), late = now - time.t;
        // A corrected clock never makes it hop or step back: it hurries a little, or waits. After a pause it is simply there.
        const d = late > 1500 ? due : Math.max(time.d, Math.min(due, time.d + late / 1000 * trip.speed * 2));
        time.d = d; time.t = now;
        const spot = pointOnRoad(line, d), a = pointOnRoad(line, d - .6), b = pointOnRoad(line, d + .6);
        const col = b.col - a.col, row = b.row - a.row, long = Math.hypot(col, row) || 1;
        const side = trip.side * Math.min(1, (line.length - d) / 1.5);
        return { col: spot.col - row / long * side, row: spot.row + col / long * side, walking: along(now + 250) - d > .001, facing: col < 0 ? -1 : 1 };
    };
}
