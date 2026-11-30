/**
 * Live game-load counters (architecture item 6, 2026-11-29).
 *
 * Capacity used to be found only by load tests after the fact. These counters
 * show, on a live server, the numbers that set its ceiling: save writes, socket
 * fan-out per world move, lock waits and contention, roster cache work, and
 * fenced storage statements. They are read through the existing authenticated
 * `/health/runtime` endpoint (server.ts), so there is no new route or panel.
 *
 * In-process and bounded: one-minute buckets over a 15-minute window, a fixed
 * set of names (never a player name), and no I/O. Recording is a Map update, so
 * it is safe on hot paths.
 */

export type GameMetricName =
    | 'save.commit' | 'save.conflict'
    | 'world.move' | 'world.frame' | 'world.seamRooms'
    | 'lock.acquired' | 'lock.waitMs' | 'lock.contended' | 'lock.unlockedRun'
    // roster.active: a first load of this week's players only; roster.full: `?all=1`.
    | 'roster.build' | 'roster.full' | 'roster.active' | 'roster.delta'
    | 'kv.fenced' | 'kv.lockedRead';

type Bucket = { start: number; counts: Map<GameMetricName, number>; sums: Map<GameMetricName, number>; maxes: Map<GameMetricName, number> };

const WINDOW_MS = 15 * 60_000;
const BUCKET_MS = 60_000;
const buckets: Bucket[] = [];

function bucketAt(now: number): Bucket {
    const start = Math.floor(now / BUCKET_MS) * BUCKET_MS;
    const last = buckets[buckets.length - 1];
    if (last?.start === start) return last;
    while (buckets.length && buckets[0]!.start <= now - WINDOW_MS) buckets.shift();
    const bucket: Bucket = { start, counts: new Map(), sums: new Map(), maxes: new Map() };
    buckets.push(bucket);
    return bucket;
}

/** Count `n` occurrences of an event. */
export function countGameMetric(name: GameMetricName, n = 1, now = Date.now()): void {
    if (!(n > 0)) return;
    const bucket = bucketAt(now);
    bucket.counts.set(name, (bucket.counts.get(name) ?? 0) + n);
}

/** Record one sample of a quantity (a wait in ms, a fan-out size): count, sum and max. */
export function observeGameMetric(name: GameMetricName, value: number, now = Date.now()): void {
    if (!Number.isFinite(value) || value < 0) return;
    const bucket = bucketAt(now);
    bucket.counts.set(name, (bucket.counts.get(name) ?? 0) + 1);
    bucket.sums.set(name, (bucket.sums.get(name) ?? 0) + value);
    bucket.maxes.set(name, Math.max(bucket.maxes.get(name) ?? 0, value));
}

export type GameMetricsSnapshot = {
    windowMs: number;
    /** Events per minute over the window, by name. */
    perMinute: Partial<Record<GameMetricName, number>>;
    /** For observed quantities: average and max over the window. */
    observed: Partial<Record<GameMetricName, { average: number; max: number }>>;
    /** Derived ratios that answer the capacity questions directly. */
    derived: { framesPerMove: number; lockContentionRate: number; rosterDeltaShare: number; saveConflictRate: number };
};

export function readGameMetrics(now = Date.now()): GameMetricsSnapshot {
    while (buckets.length && buckets[0]!.start <= now - WINDOW_MS) buckets.shift();
    const counts = new Map<GameMetricName, number>(), sums = new Map<GameMetricName, number>(), maxes = new Map<GameMetricName, number>();
    for (const bucket of buckets) {
        for (const [name, n] of bucket.counts) counts.set(name, (counts.get(name) ?? 0) + n);
        for (const [name, n] of bucket.sums) sums.set(name, (sums.get(name) ?? 0) + n);
        for (const [name, n] of bucket.maxes) maxes.set(name, Math.max(maxes.get(name) ?? 0, n));
    }
    const minutes = WINDOW_MS / 60_000;
    const round = (n: number) => Math.round(n * 100) / 100;
    const total = (name: GameMetricName) => counts.get(name) ?? 0;
    const ratio = (a: number, b: number) => (b > 0 ? round(a / b) : 0);
    const perMinute: GameMetricsSnapshot['perMinute'] = {};
    for (const [name, n] of counts) perMinute[name] = round(n / minutes);
    const observed: GameMetricsSnapshot['observed'] = {};
    for (const [name, sum] of sums) observed[name] = { average: ratio(sum, total(name)), max: round(maxes.get(name) ?? 0) };
    return {
        windowMs: WINDOW_MS,
        perMinute,
        observed,
        derived: {
            framesPerMove: ratio(total('world.frame'), total('world.move')),
            lockContentionRate: ratio(total('lock.contended') + total('lock.unlockedRun'), total('lock.acquired') + total('lock.contended') + total('lock.unlockedRun')),
            rosterDeltaShare: ratio(total('roster.delta'), total('roster.delta') + total('roster.full') + total('roster.active')),
            saveConflictRate: ratio(total('save.conflict'), total('save.commit') + total('save.conflict')),
        },
    };
}

/** Test hook. */
export function __resetGameMetricsForTests(): void { buckets.length = 0; }
