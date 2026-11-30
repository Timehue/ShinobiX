/**
 * Save-split phase 0: measure before moving anything (docs/save-split-plan.md,
 * owner-approved 2026-11-29). No storage change.
 *
 * On a sample of committed player-save writes this records:
 *   - how many bytes each field takes in the saved document (character fields
 *     as `character.<key>`, top-level fields by name), and
 *   - which writer (the first call site outside the save plumbing) changed
 *     which fields.
 * A week of these numbers decides which fields are worth their own row.
 *
 * Cost is bounded. One commit in SAMPLE_EVERY is measured, by JSON-stringifying
 * each field of that one save (a 63 KB median document). Names are field names
 * and code locations only, never player names. The tables are capped.
 * Read through the authenticated /health/runtime endpoint (server.ts).
 */

const SAMPLE_EVERY = 20;
const MAX_FIELDS = 400;
const MAX_SITES = 60;

type FieldSize = { samples: number; totalBytes: number; maxBytes: number };
const fieldSizes = new Map<string, FieldSize>();
/** writer site -> field -> times that writer changed the field */
const siteTouches = new Map<string, { commits: number; fields: Map<string, number> }>();
let commitsSeen = 0;
let samples = 0;

const PLUMBING = /_commit-player-save|_save-field-metrics|_save-write-guard|_mutate-player-save|_projected-write|node:/;

function writerSite(): string {
    // A short trace: the writer is within the first few frames, and formatting a
    // long trace (source-mapped under tsx) is the costly part of a sample.
    const limit = Error.stackTraceLimit;
    Error.stackTraceLimit = 12;
    let stack: string | undefined;
    try { stack = new Error().stack; } finally { Error.stackTraceLimit = limit; }
    const line = stack?.split('\n').slice(2).find((frame) => !PLUMBING.test(frame)) ?? '';
    // Keep the file:line part only: a stable, low-cardinality writer name.
    const match = /([\w.-]+\/[\w.[\]-]+\.(?:ts|js|mjs)):(\d+)/.exec(line.replace(/\\/g, '/'));
    return match ? `${match[1]}:${match[2]}` : 'unknown';
}

function entriesOf(record: Record<string, unknown> | null | undefined): Array<[string, unknown]> {
    if (!record || typeof record !== 'object') return [];
    const out: Array<[string, unknown]> = [];
    for (const [key, value] of Object.entries(record)) {
        if (key === 'character' && value && typeof value === 'object') {
            for (const [ck, cv] of Object.entries(value as Record<string, unknown>)) out.push([`character.${ck}`, cv]);
        } else out.push([key, value]);
    }
    return out;
}

const json = (value: unknown): string => { try { return JSON.stringify(value) ?? ''; } catch { return ''; } };

/** Call after a committed player-save write. Measures one commit in SAMPLE_EVERY. */
export function sampleSaveFieldMetrics(expected: Record<string, unknown> | null, intended: Record<string, unknown>, site: string | (() => string) = writerSite): void {
    commitsSeen++;
    if (commitsSeen % SAMPLE_EVERY !== 0) return;
    samples++;
    const before = new Map(entriesOf(expected));
    const writer = typeof site === 'function' ? site() : site;
    let touched = siteTouches.get(writer);
    if (!touched && siteTouches.size < MAX_SITES) { touched = { commits: 0, fields: new Map() }; siteTouches.set(writer, touched); }
    if (touched) touched.commits++;
    for (const [field, value] of entriesOf(intended)) {
        const text = json(value), size = text.length;
        let stat = fieldSizes.get(field);
        if (!stat && fieldSizes.size < MAX_FIELDS) { stat = { samples: 0, totalBytes: 0, maxBytes: 0 }; fieldSizes.set(field, stat); }
        if (stat) { stat.samples++; stat.totalBytes += size; stat.maxBytes = Math.max(stat.maxBytes, size); }
        if (touched && (!before.has(field) || json(before.get(field)) !== text)) {
            if (touched.fields.has(field) || touched.fields.size < MAX_FIELDS) touched.fields.set(field, (touched.fields.get(field) ?? 0) + 1);
        }
    }
}

export type SaveFieldMetricsSnapshot = {
    commitsSeen: number;
    samples: number;
    sampleEvery: number;
    /** The 25 fields with the largest average size in a sampled save. */
    largestFields: Array<{ field: string; averageBytes: number; maxBytes: number; presentIn: number }>;
    /** The 15 busiest writers and the fields each changed most often. */
    writers: Array<{ site: string; commits: number; topFields: Array<{ field: string; times: number }> }>;
};

export function readSaveFieldMetrics(): SaveFieldMetricsSnapshot {
    return {
        commitsSeen,
        samples,
        sampleEvery: SAMPLE_EVERY,
        largestFields: [...fieldSizes]
            .map(([field, s]) => ({ field, averageBytes: Math.round(s.totalBytes / Math.max(1, s.samples)), maxBytes: s.maxBytes, presentIn: s.samples }))
            .sort((a, b) => b.averageBytes - a.averageBytes || a.field.localeCompare(b.field))
            .slice(0, 25),
        writers: [...siteTouches]
            .map(([site, t]) => ({ site, commits: t.commits, topFields: [...t.fields].map(([field, times]) => ({ field, times })).sort((a, b) => b.times - a.times || a.field.localeCompare(b.field)).slice(0, 8) }))
            .sort((a, b) => b.commits - a.commits || a.site.localeCompare(b.site))
            .slice(0, 15),
    };
}

/** Test hook. */
export function __resetSaveFieldMetricsForTests(): void { fieldSizes.clear(); siteTouches.clear(); commitsSeen = 0; samples = 0; }
