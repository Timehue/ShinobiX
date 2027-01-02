/*
 * Admin Panel runner for POST /api/admin/slim-player-saves.
 *
 * Ordinary saves stopped storing copies of shared admin content on 2026-10-01,
 * but only when a player's own autosave runs. Dormant saves still carry ~590 KB
 * of copies each, and those copies grow with every piece of authored content,
 * toward the 1 MB save upload limit. This walks every save with a read-only
 * check first, shows what it found, and writes only after the admin confirms.
 * The server re-checks each save's fights before every write and never writes
 * one whose fights would change.
 */

export type SlimBatch = {
    dryRun?: boolean;
    ok?: boolean;
    error?: string;
    totalSaves?: number;
    scanned?: number;
    unchanged?: number;
    slimmable?: number;
    written?: number;
    skippedBusy?: number;
    parityFailures?: Array<{ key: string; diffs: string[] }>;
    bytesBefore?: number;
    bytesAfter?: number;
    nextCursor?: number | null;
    /** The server's rate limit refused this page; retry the same cursor after `retryAfterMs`. */
    rateLimited?: boolean;
    retryAfterMs?: number;
};

export type SlimTotals = {
    scanned: number;
    unchanged: number;
    slimmable: number;
    written: number;
    skippedBusy: number;
    parityFailures: string[];
    bytesSaved: number;
    /** The walk hit its batch safety cap before the last save. */
    incomplete: boolean;
};

export type SlimSavesDeps = {
    adminPw: string;
    signal?: AbortSignal;
    setMessage: (message: string) => void;
    confirm: (message: string, options?: { danger?: boolean; confirmLabel?: string; signal?: AbortSignal }) => Promise<boolean>;
    post?: (adminPw: string, body: Record<string, unknown>, signal?: AbortSignal) => Promise<SlimBatch>;
    /** Test hook for the wait between rate-limited pages. */
    sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
};

const BATCH = 25;
/** Safety stop against a cursor that never ends: 100,000 saves (live has a few hundred). */
const MAX_BATCHES = 4_000;
/**
 * The route allows 30 pages a minute, so past ~750 saves a walk meets the
 * limit. It waits the server's hint and resumes the same page, rather than
 * stopping half-way; this many refusals in a row still stop it.
 */
const MAX_RATE_LIMIT_WAITS = 10;

async function defaultPost(adminPw: string, body: Record<string, unknown>, signal?: AbortSignal): Promise<SlimBatch> {
    const timeout = AbortSignal.timeout(120_000);
    const res = await fetch('/api/admin/slim-player-saves', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-admin-password': adminPw },
        body: JSON.stringify(body),
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    const data = await res.json().catch(() => ({})) as SlimBatch;
    if (res.status === 429) {
        const hint = Number(data.retryAfterMs);
        return { ok: false, rateLimited: true, retryAfterMs: Number.isFinite(hint) && hint > 0 ? hint : 5_000, error: data.error ?? 'HTTP 429' };
    }
    if (!res.ok || !data.ok) return { ...data, ok: false, error: data.error ?? `HTTP ${res.status}` };
    return data;
}

const count = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

function validPage(page: SlimBatch, dryRun: boolean, cursor: number) {
    if (page.dryRun !== dryRun || !count(page.totalSaves) || !count(page.scanned)
        || !count(page.unchanged) || !count(page.slimmable) || !count(page.written)
        || !count(page.skippedBusy) || !count(page.bytesBefore) || !count(page.bytesAfter)
        || !Array.isArray(page.parityFailures) || !page.parityFailures.every(row =>
            typeof row?.key === 'string' && row.key.trim() && Array.isArray(row.diffs))) return false;
    // The server can skip a vanished or damaged record. Its cursor advances
    // by the number of keys in the batch, even when fewer saves can be read.
    const pageSize = Math.min(BATCH, Math.max(0, page.totalSaves - cursor));
    const next = cursor + pageSize < page.totalSaves ? cursor + pageSize : null;
    if (page.nextCursor !== next || page.scanned > pageSize || page.unchanged + page.slimmable > page.scanned
        || page.written + page.skippedBusy > page.slimmable || page.parityFailures.length > page.scanned) return false;
    // A second parity check during writes can move a candidate into the
    // failure list. During a preview each save belongs to exactly one group.
    return !dryRun || (page.written === 0 && page.skippedBusy === 0
        && page.unchanged + page.slimmable + page.parityFailures.length === page.scanned);
}

function realSleep(ms: number, signal?: AbortSignal): Promise<void> {
    return new Promise(resolve => {
        if (signal?.aborted) return resolve();
        const timer = setTimeout(done, ms);
        function done() {
            clearTimeout(timer);
            signal?.removeEventListener('abort', done);
            resolve();
        }
        signal?.addEventListener('abort', done, { once: true });
    });
}

function emptyTotals(): SlimTotals {
    return { scanned: 0, unchanged: 0, slimmable: 0, written: 0, skippedBusy: 0, parityFailures: [], bytesSaved: 0, incomplete: false };
}

/** Walk every save once. Returns the totals, or an error string. */
export async function walkSlimSaves(
    dryRun: boolean,
    deps: Pick<SlimSavesDeps, 'adminPw' | 'post' | 'setMessage' | 'sleep' | 'signal'>,
): Promise<SlimTotals | string> {
    const post = deps.post ?? defaultPost;
    const sleep = deps.sleep ?? realSleep;
    const totals = emptyTotals();
    let cursor: number | null = 0;
    let waits = 0;
    for (let batch = 0; cursor !== null && batch < MAX_BATCHES; batch += 1) {
        if (!deps.adminPw || deps.signal?.aborted) return 'Maintenance interrupted';
        const data: SlimBatch = await post(deps.adminPw, { dryRun, cursor, limit: BATCH }, dryRun ? deps.signal : undefined);
        if (deps.signal?.aborted) return 'Maintenance interrupted';
        if (!data.ok && data.rateLimited && waits < MAX_RATE_LIMIT_WAITS) {
            waits += 1;
            const ms = Math.min(60_000, Math.max(1_000, Number(data.retryAfterMs) || 5_000));
            deps.setMessage(`⏳ ${dryRun ? 'Checking' : 'Slimming'} saves… ${totals.scanned} so far. Waiting ${Math.ceil(ms / 1000)}s for the server's rate limit.`);
            await sleep(ms, deps.signal);
            batch -= 1; // the same page again; it was not processed
            continue;
        }
        if (data.ok !== true) return typeof data.error === 'string' ? data.error : 'Request failed';
        if (!validPage(data, dryRun, cursor)) return 'Incomplete or inconsistent save report';
        waits = 0;
        totals.scanned += data.scanned ?? 0;
        totals.unchanged += data.unchanged ?? 0;
        totals.slimmable += data.slimmable ?? 0;
        totals.written += data.written ?? 0;
        totals.skippedBusy += data.skippedBusy ?? 0;
        totals.parityFailures.push(...(data.parityFailures ?? []).map((failure) => failure.key));
        totals.bytesSaved += Math.max(0, (data.bytesBefore ?? 0) - (data.bytesAfter ?? 0));
        deps.setMessage(`⏳ ${dryRun ? 'Checking' : 'Slimming'} saves… ${totals.scanned} of ${data.totalSaves ?? '?'}`);
        cursor = data.nextCursor ?? null;
    }
    totals.incomplete = cursor !== null;
    return totals;
}

const mb = (bytes: number) => `${(bytes / 1_048_576).toFixed(1)} MB`;

export function slimConfirmMessage(preview: SlimTotals): string {
    const lines = [
        `${preview.slimmable} save(s) still carry copies of shared admin content (estimated reduction up to ${mb(preview.bytesSaved)}).`,
        `${preview.unchanged} save(s) are already slim.`,
    ];
    if (preview.parityFailures.length) {
        lines.push(`${preview.parityFailures.length} save(s) would change a fight and will be left alone: ${preview.parityFailures.slice(0, 5).join(', ')}${preview.parityFailures.length > 5 ? '…' : ''}`);
    }
    lines.push('Slim them now? Each save is re-checked before it is written. Players keep everything they own.');
    return lines.join('\n');
}

export async function runSlimSaves(deps: SlimSavesDeps): Promise<void> {
    if (!deps.adminPw || deps.signal?.aborted) return;
    deps.setMessage('⏳ Checking saves (read-only)…');
    let preview: SlimTotals | string;
    try {
        preview = await walkSlimSaves(true, deps);
    } catch {
        if (!deps.signal?.aborted) deps.setMessage('❌ Network error during the check. Nothing was written.');
        return;
    }
    if (deps.signal?.aborted) return;
    if (typeof preview === 'string') {
        deps.setMessage(`❌ Check failed: ${preview}. Nothing was written.`);
        return;
    }
    if (preview.incomplete) {
        deps.setMessage('❌ The check reached its safety limit before the last save. Nothing was written.');
        return;
    }
    if (preview.slimmable === 0) {
        deps.setMessage(`✅ Nothing to slim: ${preview.unchanged} save(s) are already slim${preview.parityFailures.length ? `, ${preview.parityFailures.length} kept full because their fights would change` : ''}.`);
        return;
    }
    const confirmed = await deps.confirm(slimConfirmMessage(preview), { confirmLabel: 'Slim saves', signal: deps.signal });
    if (deps.signal?.aborted) return;
    if (confirmed !== true) {
        deps.setMessage('');
        return;
    }
    let result: SlimTotals | string;
    try {
        result = await walkSlimSaves(false, deps);
    } catch {
        if (!deps.signal?.aborted) deps.setMessage('❌ Network error during maintenance. Check again to see which saves still need attention.');
        return;
    }
    if (deps.signal?.aborted) return;
    if (typeof result === 'string') {
        deps.setMessage(`❌ Stopped. ${result}. Check again to see which saves still need attention.`);
        return;
    }
    const busy = result.skippedBusy ? ` ${result.skippedBusy} were busy. Check them again later.` : '';
    const kept = result.parityFailures.length ? ` ${result.parityFailures.length} kept full (their fights would change).` : '';
    const more = result.incomplete ? ' It stopped at its 100,000-save safety limit before the last save.' : '';
    const savings = result.written === result.slimmable && !result.parityFailures.length && result.written > 0
        ? `, saving an estimated ${mb(result.bytesSaved)}` : '';
    deps.setMessage(`${result.incomplete ? '⚠️' : '✅'} Slimmed ${result.written} save(s)${savings}.${busy}${kept}${more}`);
}
