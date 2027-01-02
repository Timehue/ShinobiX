import type { JourneyProgress } from './first-pact-journey.js';

/** Species bound along the road, and what the field guide hands over for each mark. Supplies only. */
export const FIELD_MARKS = [
    { count: 1, meals: 1, charms: 0 }, { count: 5, meals: 1, charms: 1 }, { count: 15, meals: 2, charms: 1 },
    { count: 30, meals: 2, charms: 2 }, { count: 60, meals: 3, charms: 3 }, { count: 100, meals: 5, charms: 5 },
] as const;

export const speciesBound = (j: JourneyProgress) => Object.values(j.sightings ?? {}).filter(row => row.bound > 0).length;

/** Marks the traveler has reached but not collected, in order. */
export function waitingMarks(j: JourneyProgress) {
    const bound = speciesBound(j);
    return FIELD_MARKS.filter(mark => mark.count <= bound && !j.camp?.marks?.includes(mark.count));
}
export const supplyWords = ({ meals, charms }: { meals?: number; charms?: number }) => [
    meals && meals + (meals === 1 ? ' trail meal' : ' trail meals'), charms && charms + (charms === 1 ? ' paper charm' : ' paper charms'),
].filter(Boolean).join(' and ');

export type RegionRecord = { district: number; total: number; seen: number; bound: number };
export type TechniqueRecord = { name: string; element: string; effect: string; signature: boolean; known: string[] };

/** Longest gap between two actions that still counts as playing. */
const IDLE_MS = 5 * 60_000;
export function tickJourneyClock(j: JourneyProgress, now: number): NonNullable<JourneyProgress['clock']> {
    const gap = j.clock ? now - j.clock.at : 0;
    return { ms: (j.clock?.ms ?? 0) + (gap > 0 && gap <= IDLE_MS ? gap : 0), at: Math.max(now, j.clock?.at ?? 0) };
}
export function playedFor(ms = 0) {
    const minutes = Math.floor(ms / 60_000);
    return Math.floor(minutes / 60) + ':' + String(minutes % 60).padStart(2, '0');
}
