import { createHash } from 'node:crypto';
import type { KvLike } from './_storage.js';
import {
    PER_IMAGE_PREFIX, categoryFromId, forgetImageLists, isManifestCategory, legacyBlobKey, legacyHashKey,
    legacyHashWriteEnabled, legacyImageValue, perImageKey,
} from './images.js';

/*
 * Phase 3 of the shared-row split (docs/SHARED_HASH_ROW_SPLIT_PLAN.md §3.5):
 * retire the frozen legacy image rows. Operator steps and the disk budget:
 * docs/runbooks/retire-legacy-image-rows.md.
 *
 * Every image has had its own row, `shared:img:<id>`, since the split. The old
 * rows still hold a second copy of most of them: one hash per category
 * (`shared:imgfields:<cat>`), one older blob per category (`shared:images:<cat>`)
 * and the oldest single blob (`shared:images`), 9-16 MB each for the big
 * categories. Nothing writes image bytes to them any more. They are read only
 * as a fallback for an id with no row of its own.
 *
 * Three steps, each safe to repeat:
 *
 *   plan   read-only. Per legacy row: what it holds, which of its ids no
 *          per-image row covers yet, and a token that names exactly that state.
 *   copy   gives every image that only the legacy rows serve its own row.
 *          A few images per call; an id that already has a row is never
 *          touched, so a second run copies nothing.
 *   drop   deletes ONE legacy row per call. It plans the row again first and
 *          refuses unless the token still matches and nothing is uncovered.
 *
 * The state is the database itself: a copied id has a row, a dropped row is
 * gone. A run that stops half way is resumed by running it again.
 *
 * Disk. A whole-row rewrite of one of these rows costs its full size in new
 * TOAST and WAL, which is how a bulk image delete filled the 8 GB production
 * disk on 2026-09-19. So nothing here rewrites a legacy row: the copy writes
 * only small per-image rows, and the drop is a plain DELETE, whose WAL is at
 * worst about the row's stored size (page images of the TOAST pages it marks
 * dead). Drops are spaced DROP_MIN_INTERVAL_MS apart, one checkpoint interval,
 * so WAL from one row can be recycled before the next. Like the audit, it only
 * reads rows by key and key lists by prefix, and compares bytes in Node.
 */

export const LEGACY_MONOLITH_KEY = 'shared:images';

/** One checkpoint interval (production: checkpoint_timeout = 5 min). */
export const DROP_MIN_INTERVAL_MS = 5 * 60_000;
/** Most images one copy call writes. */
export const COPY_MAX_IMAGES = 10;
/** Most image data (characters) one copy call writes: about 8 MB of WAL. */
export const COPY_MAX_CHARS = 8_000_000;
/** Longest id list a section returns. The counts are always exact. */
export const RETIRE_LIST_CAP = 500;

const READ_CHUNK = 25;
// Any suffix counts, so a row with an odd name is still listed and can be
// dropped. `shared:img:` and `shared:imgver:` rows cannot match either prefix.
const LEGACY_ROW_KEY = /^shared:(images|imgfields):(.+)$/s;

export type LegacyRow = {
    key: string;
    /** `hash` = shared:imgfields:<cat>, `blob` = shared:images:<cat>, `monolith` = shared:images. */
    kind: 'hash' | 'blob' | 'monolith';
    /** The category in the key. Null for the monolith. */
    category: string | null;
};

/** The legacy row a key names, or null for any other key (per-image and version rows included). */
export function parseLegacyRowKey(key: string): LegacyRow | null {
    if (key === LEGACY_MONOLITH_KEY) return { key, kind: 'monolith', category: null };
    const match = LEGACY_ROW_KEY.exec(key);
    if (!match) return null;
    return { key, kind: match[1] === 'imgfields' ? 'hash' : 'blob', category: match[2] };
}

/**
 * Whether a reader can be sent to this row for this id. GET /api/img looks an
 * id up in its own category's hash and blob, and a `leader:` id also in the
 * misc hash. An id filed in any other row is reachable by no player-facing
 * read; it shows only in that row's admin listing.
 */
export function rowServes(row: LegacyRow, id: string): boolean {
    if (row.kind === 'monolith' || row.category === null) return false;
    const cat = categoryFromId(id);
    if (row.category === cat && isManifestCategory(cat)) return true;
    return row.kind === 'hash' && row.category === 'misc' && id.startsWith('leader:');
}

export type RetireReadStore = Pick<KvLike, 'keys' | 'get' | 'mget'>;
export type RetireCopyStore = RetireReadStore & Pick<KvLike, 'set' | 'delIfEqual'>;
export type RetireDropStore = RetireReadStore & Pick<KvLike, 'del'>;

export type RowPlan = {
    key: string;
    kind: LegacyRow['kind'];
    category: string | null;
    exists: boolean;
    /** Characters of image data in the row: roughly the bytes a drop frees. */
    chars: number;
    counts: {
        /** Non-empty ids in the row. */
        ids: number;
        tombstones: number;
        /** Ids a reader can be sent here for. */
        served: number;
        /** Served ids with no usable per-image row. They block the drop. */
        uncovered: number;
        /** Served ids whose per-image row holds other bytes (the row players already see). */
        differing: number;
        /** Ids no reader is sent here for. */
        unserved: number;
        /** Unserved ids with no per-image row: they vanish from admin listings with the row. */
        strays: number;
    };
    uncovered: string[];
    /** Served ids whose own row differs: the row holds the older copy of each. */
    differing: string[];
    strays: string[];
    /** Names this exact state. A drop must repeat it. */
    token: string;
    /** True when the row exists and nothing in it is uncovered. */
    droppable: boolean;
};

type Values = Record<string, unknown>;

function asObject(value: unknown): Values {
    return value && typeof value === 'object' && !Array.isArray(value) ? value as Values : {};
}

const isImage = (value: unknown): value is string => typeof value === 'string' && value.length > 0;

/**
 * A legacy row's fields as [id, value]. The hashes and blobs are flat. The
 * monolith was written before categories had their own blobs, so it may nest
 * one level ({ <cat>: { <id>: bytes } }); both shapes are flattened.
 */
function rowEntries(row: LegacyRow, value: unknown): Array<[string, unknown]> {
    const top = Object.entries(asObject(value));
    if (row.kind !== 'monolith') return top;
    const out: Array<[string, unknown]> = [];
    for (const [key, entry] of top) {
        if (entry && typeof entry === 'object' && !Array.isArray(entry)) out.push(...Object.entries(entry as Values));
        else out.push([key, entry]);
    }
    return out;
}

async function readInChunks(store: Pick<KvLike, 'mget'>, keys: string[]): Promise<unknown[]> {
    const out: unknown[] = [];
    for (let i = 0; i < keys.length; i += READ_CHUNK) {
        out.push(...await store.mget(...keys.slice(i, i + READ_CHUNK)));
    }
    return out;
}

/** Every key that has a per-image row: one key-index scan, no values. */
async function perImageRowKeys(store: Pick<KvLike, 'keys'>): Promise<Set<string>> {
    return new Set((await store.keys(`${PER_IMAGE_PREFIX}*`)).filter((key) => key.startsWith(PER_IMAGE_PREFIX)));
}

function planToken(key: string, parts: { ids: string[]; tombstones: string[]; uncovered: string[]; strays: string[] }): string {
    return createHash('sha256')
        .update(JSON.stringify([key, parts.ids, parts.tombstones, parts.uncovered, parts.strays]))
        .digest('hex')
        .slice(0, 16);
}

/**
 * Every legacy row in the store, by key scan: the two prefixes are index range
 * scans that read no value. Per-image rows (`shared:img:`) and version rows
 * (`shared:imgver:`) share neither prefix's full form and are filtered out.
 */
export async function listLegacyRowKeys(store: Pick<KvLike, 'keys'>): Promise<string[]> {
    const found = [...await store.keys(`${LEGACY_MONOLITH_KEY}*`), ...await store.keys('shared:imgfields:*')];
    return [...new Set(found.filter((key) => parseLegacyRowKey(key) !== null))].sort();
}

/** The legacy rows a category's plan covers. `misc` also takes the monolith and any row of no known category. */
export async function legacyRowKeysForCategory(cat: string, store: Pick<KvLike, 'keys'>): Promise<string[]> {
    const own = [legacyHashKey(cat), legacyBlobKey(cat)];
    if (cat !== 'misc') return own;
    const extra = (await listLegacyRowKeys(store)).filter((key) => {
        const row = parseLegacyRowKey(key);
        return row !== null && (row.category === null || !isManifestCategory(row.category));
    });
    return [...new Set([...own, ...extra])];
}

/** Plan one legacy row. Reads only. */
export async function planLegacyRow(
    key: string,
    store: RetireReadStore,
    known?: { perImageKeys?: Set<string> },
): Promise<RowPlan> {
    const row = parseLegacyRowKey(key);
    if (!row) throw new Error(`not a legacy image row: ${key}`);
    const value = await store.get<unknown>(key);
    const entries = rowEntries(row, value);
    const ids = entries.filter(([, v]) => isImage(v)).map(([id]) => id).sort();
    const tombstones = entries.filter(([, v]) => !isImage(v)).map(([id]) => id).sort();
    const values = new Map(entries.filter((entry): entry is [string, string] => isImage(entry[1])));
    let chars = 0;
    for (const v of values.values()) chars += v.length;

    const served = ids.filter((id) => rowServes(row, id));
    const unserved = ids.filter((id) => !rowServes(row, id));
    const own = await readInChunks(store, served.map(perImageKey));
    const uncovered: string[] = [];
    const differing: string[] = [];
    served.forEach((id, index) => {
        if (!isImage(own[index])) uncovered.push(id);
        else if (own[index] !== values.get(id)) differing.push(id);
    });
    const rowKeys = unserved.length ? (known?.perImageKeys ?? await perImageRowKeys(store)) : new Set<string>();
    const strays = unserved.filter((id) => !rowKeys.has(perImageKey(id)));

    const exists = value !== null && value !== undefined;
    return {
        key,
        kind: row.kind,
        category: row.category,
        exists,
        chars,
        counts: {
            ids: ids.length,
            tombstones: tombstones.length,
            served: served.length,
            uncovered: uncovered.length,
            differing: differing.length,
            unserved: unserved.length,
            strays: strays.length,
        },
        uncovered: uncovered.slice(0, RETIRE_LIST_CAP),
        differing: differing.slice(0, RETIRE_LIST_CAP),
        strays: strays.slice(0, RETIRE_LIST_CAP),
        token: planToken(key, { ids, tombstones, uncovered, strays }),
        droppable: exists && uncovered.length === 0,
    };
}

export type CategoryRetirePlan = { category: string; rows: RowPlan[]; readOnly: true };

/** Plan every legacy row of one category. Reads only. */
export async function planCategoryRetirement(cat: string, deps: { store: RetireReadStore }): Promise<CategoryRetirePlan> {
    const { store } = deps;
    const keys = await legacyRowKeysForCategory(cat, store);
    const perImageKeys = await perImageRowKeys(store);
    const rows: RowPlan[] = [];
    for (const key of keys) rows.push(await planLegacyRow(key, store, { perImageKeys }));
    return { category: cat, rows, readOnly: true };
}

export type CopyResult = {
    category: string;
    /** Ids that got their own row in this call. */
    copied: string[];
    /** Ids still without a row after this call (the per-call limit was reached). Run it again. */
    remaining: number;
    /** Ids whose row appeared between the read and the write (an upload won). Never overwritten. */
    raced: string[];
};

/**
 * Give every image that only the legacy rows serve its own row, with exactly
 * the bytes GET /api/img serves for it today (hash, then blob, then the misc
 * hash for a leader portrait). An id that has a usable row is skipped, and the
 * write is create-only, so an upload landing in between always wins. At most
 * COPY_MAX_IMAGES images and COPY_MAX_CHARS characters per call.
 */
export async function copyLegacyOnlyImages(cat: string, deps: { store: RetireCopyStore }): Promise<CopyResult> {
    const { store } = deps;
    const hash = asObject(await store.get<Values>(legacyHashKey(cat))) as Record<string, string>;
    const blob = asObject(await store.get<Values>(legacyBlobKey(cat))) as Record<string, string>;
    const misc = cat === 'leader' ? asObject(await store.get<Values>(legacyHashKey('misc'))) as Record<string, string> : {};
    const candidates = [...new Set([...Object.keys(hash), ...Object.keys(blob), ...Object.keys(misc)])]
        .filter((id) => categoryFromId(id) === cat)
        .sort();
    const own = await readInChunks(store, candidates.map(perImageKey));

    const copied: string[] = [];
    const raced: string[] = [];
    let remaining = 0;
    let chars = 0;
    for (const [index, id] of candidates.entries()) {
        const current = own[index];
        if (isImage(current)) continue;
        const value = legacyImageValue(id, hash, blob, misc);
        if (!value) continue;
        if (copied.length >= COPY_MAX_IMAGES || (copied.length > 0 && chars + value.length > COPY_MAX_CHARS)) {
            remaining++;
            continue;
        }
        // Create-only, so a concurrent upload is never replaced. A row holding
        // something unusable (empty) serves nothing: it is removed first, and
        // only while it still holds exactly what was read, so an upload that
        // landed in between survives both steps.
        const absent = current === null || current === undefined;
        if (!absent && !await store.delIfEqual(perImageKey(id), current)) { raced.push(id); continue; }
        const stored = await store.set(perImageKey(id), value, { nx: true });
        if (stored === null) { raced.push(id); continue; }
        copied.push(id);
        chars += value.length;
    }
    if (copied.length) forgetImageLists(cat);
    return { category: cat, copied, remaining, raced };
}

export type DropResult =
    | { key: string; dropped: true; chars: number; strays: string[]; strayCount: number }
    | { key: string; dropped: false; reason: 'already-gone' }
    | { key: string; dropped: false; reason: 'lever-on' | 'uncovered' | 'stale-token' | 'too-soon'; detail: string; plan?: RowPlan; retryAfterMs?: number };

let lastDropAt = 0;

/** Test hook: forget when the last drop happened. */
export function resetDropPacing(): void { lastDropAt = 0; }

/**
 * Delete ONE legacy row. The row is planned again here, so what the caller
 * approved is checked against what is stored now:
 *   - the rollback lever must be off (with it on, the next upload would write
 *     the row back);
 *   - the token must match the plan the caller saw;
 *   - no id a reader can be sent to this row for may lack its own row.
 * A row that is already gone is a success, so a re-run skips it. Drops are
 * spaced DROP_MIN_INTERVAL_MS apart in this process.
 */
export async function dropLegacyRow(
    key: string,
    token: string,
    deps: { store: RetireDropStore; now?: () => number },
): Promise<DropResult> {
    const { store } = deps;
    const now = deps.now ?? Date.now;
    const row = parseLegacyRowKey(key);
    if (!row) throw new Error(`not a legacy image row: ${key}`);
    if (legacyHashWriteEnabled()) {
        return { key, dropped: false, reason: 'lever-on', detail: 'IMAGE_LEGACY_HASH_WRITE=1 is set: uploads would write this row back. Unset it first.' };
    }
    const plan = await planLegacyRow(key, store);
    if (!plan.exists) return { key, dropped: false, reason: 'already-gone' };
    if (plan.counts.uncovered > 0) {
        return { key, dropped: false, reason: 'uncovered', detail: `${plan.counts.uncovered} image(s) are served only by this row. Run the copy step first.`, plan };
    }
    if (plan.token !== token) {
        return { key, dropped: false, reason: 'stale-token', detail: 'The row changed since it was planned. Plan it again and review the new report.', plan };
    }
    const wait = lastDropAt + DROP_MIN_INTERVAL_MS - now();
    if (lastDropAt > 0 && wait > 0) {
        return { key, dropped: false, reason: 'too-soon', detail: `Drops are spaced ${DROP_MIN_INTERVAL_MS / 60_000} minutes apart.`, retryAfterMs: wait };
    }
    await store.del(key);
    lastDropAt = now();
    // The memoised legacy id list was built from this row.
    if (row.category !== null && isManifestCategory(row.category)) {
        forgetImageLists(row.category, { legacyRows: true });
        if (row.kind === 'hash' && row.category === 'misc') forgetImageLists('leader', { legacyRows: true });
    }
    return { key, dropped: true, chars: plan.chars, strays: plan.strays, strayCount: plan.counts.strays };
}

/**
 * One legacy row exactly as stored, for the operator's backup before a drop.
 * Null when the row is gone. Reads only.
 */
export async function exportLegacyRow(key: string, deps: { store: Pick<KvLike, 'get'> }): Promise<unknown> {
    if (!parseLegacyRowKey(key)) throw new Error(`not a legacy image row: ${key}`);
    return (await deps.store.get<unknown>(key)) ?? null;
}

export type RetireStatus = { remaining: string[]; retired: boolean };

/** Which legacy rows still exist: two key scans, no values. */
export async function retirementStatus(deps: { store: Pick<KvLike, 'keys'> }): Promise<RetireStatus> {
    const remaining = await listLegacyRowKeys(deps.store);
    return { remaining, retired: remaining.length === 0 };
}
