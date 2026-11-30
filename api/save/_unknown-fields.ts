/*
 * Unknown fields on a generic player save fail safe (2026-11-30).
 *
 * The generic save used to return `{ ...incoming, character: finalChar }`, so a
 * field with no entry in the ownership manifest (api/save/_state-ownership.ts)
 * went straight from the client into the stored save. That is how reward fields
 * that nobody had classified yet became client-forgeable.
 *
 * Now a field the manifest does not know is never taken from the client:
 *   - if the stored save has it, the stored copy is kept;
 *   - if it was never stored, it is dropped.
 * Fields the manifest DOES list are left exactly as their own sanitizers made
 * them. Fields the client leaves out are untouched here; the merge in the POST
 * handler (mergePreservingImages) already keeps their stored copy.
 *
 * Each ignored field name is logged at most once a minute, so a forgotten
 * classification shows up in the logs instead of silently freezing.
 */
import { isSafeRecordKey } from '../_utils.js';
import { CLASSIFIED_CHARACTER_FIELDS, CLASSIFIED_TOPLEVEL_FIELDS } from './_state-ownership.js';

/** Top-level request plumbing the POST handler reads and strips itself. */
const TOPLEVEL_REQUEST_KEYS: ReadonlySet<string> = new Set(['character', '_baseSaveVersion']);

const LOG_INTERVAL_MS = 60_000;
// Field names come from the request body, so the throttle map is bounded.
const LOG_MEMORY_LIMIT = 500;
const LOG_NAMES_PER_LINE = 20;
const lastLoggedAt = new Map<string, number>();

function sameValue(a: unknown, b: unknown): boolean {
    if (a === b) return true;
    try {
        return JSON.stringify(a) === JSON.stringify(b);
    } catch {
        return false;
    }
}

function keepStoredOrDrop(
    target: Record<string, unknown>,
    stored: Record<string, unknown> | null,
    known: ReadonlySet<string>,
    skip: ReadonlySet<string>,
): string[] {
    const ignored: string[] = [];
    for (const key of Object.keys(target)) {
        if (known.has(key) || skip.has(key)) continue;
        const has = stored !== null && Object.prototype.hasOwnProperty.call(stored, key);
        const storedValue = has ? stored![key] : undefined;
        if (has && sameValue(target[key], storedValue)) {
            // Echoing the stored value back is the normal autosave case.
            target[key] = storedValue;
            continue;
        }
        if (has && isSafeRecordKey(key)) target[key] = storedValue;
        else Reflect.deleteProperty(target, key);
        ignored.push(key);
    }
    return ignored;
}

function logIgnored(scope: 'character' | 'top', names: readonly string[], now: number): void {
    if (names.length === 0) return;
    if (lastLoggedAt.size > LOG_MEMORY_LIMIT) lastLoggedAt.clear();
    const due: string[] = [];
    for (const name of names) {
        const id = `${scope}:${name}`;
        const last = lastLoggedAt.get(id);
        if (last !== undefined && now - last < LOG_INTERVAL_MS) continue;
        lastLoggedAt.set(id, now);
        due.push(name);
    }
    if (due.length === 0) return;
    console.warn('[save] ignored unclassified save fields (stored copy kept)', {
        scope,
        fields: due.slice(0, LOG_NAMES_PER_LINE).map((name) => name.slice(0, 64)),
        more: Math.max(0, due.length - LOG_NAMES_PER_LINE),
    });
}

/**
 * Replace every unclassified field the client sent with its stored copy, or
 * drop it when it was never stored. Mutates `out` (and `out.character`).
 * `existing` is null on a first save, so every unclassified field is dropped.
 */
export function keepStoredUnknownSaveFields(
    out: Record<string, unknown>,
    existing: Record<string, unknown> | null,
    now: number = Date.now(),
): void {
    const ignoredTop = keepStoredOrDrop(out, existing, CLASSIFIED_TOPLEVEL_FIELDS, TOPLEVEL_REQUEST_KEYS);
    const char = out.character;
    const storedChar = existing?.character;
    let ignoredChar: string[] = [];
    if (char && typeof char === 'object' && !Array.isArray(char)) {
        ignoredChar = keepStoredOrDrop(
            char as Record<string, unknown>,
            storedChar && typeof storedChar === 'object' && !Array.isArray(storedChar)
                ? storedChar as Record<string, unknown>
                : null,
            CLASSIFIED_CHARACTER_FIELDS,
            new Set(),
        );
    }
    logIgnored('top', ignoredTop, now);
    logIgnored('character', ignoredChar, now);
}

/** Test hook: forget the once-a-minute log throttle. */
export function resetUnknownFieldLogThrottle(): void {
    lastLoggedAt.clear();
}
