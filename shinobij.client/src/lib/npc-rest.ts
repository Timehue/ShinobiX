/** A brief look along the road between duties. Time comes from the world clock,
 * so reopening a panel doesn't restart a whole crew in the same pose. */
export function postRhythm(id: string) {
    let seed = 2166136261;
    for (let i = 0; i < id.length; i++) seed = Math.imul(seed ^ id.charCodeAt(i), 16777619) >>> 0;
    const period = 4900 + seed % 2550;
    const hold = 1200 + (seed >>> 9) % 750;
    const offset = (seed >>> 11) % period;
    return { period, hold, offset };
}

export function glanceAt({ period, hold, offset }: ReturnType<typeof postRhythm>, now: number, resting: number) {
    const time = now + offset;
    const phase = time % period;
    const direction = Math.floor(time / period) % 2 ? 1 : -1;
    return {
        facing: phase < hold ? (resting + direction + 8) % 8 : resting,
        next: Math.max(16, Math.ceil((phase < hold ? hold : period) - phase)),
    };
}
