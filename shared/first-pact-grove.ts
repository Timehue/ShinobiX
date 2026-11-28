/** The grove keeper admits winners of the last tournament bout. */
export const GROVE_AREA = 'cedar-house';
export const GROVE_CLEARING = [19, 10] as const;
export const groveDay = (now: number) => new Date(now).toISOString().slice(0, 10);

const visitors = {
    standard: ['standard-0', 'standard-10', 'standard-16', 'standard-20', 'standard-46'],
    rare: ['rare-0', 'rare-10', 'rare-12', 'rare-16'],
    legendary: ['legendary-2', 'legendary-3', 'legendary-29'],
    mythic: ['mythic-0', 'mythic-3'],
} as const;

export function rollGroveVisitor(pick: (exclusive: number) => number) {
    const ticket = pick(10_000);
    const tier = ticket < 1 ? 'mythic' : ticket < 101 ? 'legendary' : ticket < 3101 ? 'rare' : 'standard';
    const pool = visitors[tier];
    return pool[pick(pool.length)];
}
