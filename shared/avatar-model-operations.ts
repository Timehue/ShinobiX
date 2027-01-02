export type ModelRetryCause = 'expired-style' | 'worker-failure';

export type ModelOperations = {
    windowDays: number;
    creationConfigured: boolean;
    paths: Record<'A' | 'B' | 'unknown', { admitted: number; ready: number; failed: number; cancelled: number }>;
    queue: { dispatch: number; publication: number; oldestSeconds: number | null };
    retries: Record<ModelRetryCause | 'unknown', number>;
    failures: Record<string, number>;
    billing: { settledReady: number; averageReadyMicros: number | null; timedJobs: number; workerMilliseconds: number | null };
    versions: { pipeline: string; kit: string; count: number }[];
};

function count(n: unknown) {
    return typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;
}

function counts(row: unknown, keys: string[]) {
    return !!row && typeof row === 'object' && !Array.isArray(row) &&
        keys.every(key => count((row as Record<string, unknown>)[key]));
}

/** A missing total must not look like a zero or break the moderation screen. */
export function isModelOperations(value: unknown): value is ModelOperations {
    if (!value || typeof value !== 'object') return false;
    const { windowDays, creationConfigured, paths, queue, retries, billing, failures, versions } = value as Partial<ModelOperations>;
    return count(windowDays) && windowDays !== 0 && typeof creationConfigured === 'boolean' &&
        (['A', 'B', 'unknown'] as const).every(path => counts(paths?.[path], ['admitted', 'ready', 'failed', 'cancelled'])) &&
        counts(queue, ['dispatch', 'publication']) && (queue?.oldestSeconds === null || count(queue?.oldestSeconds)) &&
        counts(retries, ['expired-style', 'worker-failure', 'unknown']) &&
        counts(billing, ['settledReady', 'timedJobs']) &&
        (billing?.averageReadyMicros === null || count(billing?.averageReadyMicros)) &&
        (billing?.workerMilliseconds === null || count(billing?.workerMilliseconds)) &&
        !!failures && typeof failures === 'object' && !Array.isArray(failures) && Object.values(failures).every(count) &&
        Array.isArray(versions) && versions.every(row => typeof row?.pipeline === 'string' &&
            typeof row.kit === 'string' && count(row.count));
}
