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
    setMessage: (message: string) => void;
    confirm: (message: string, options?: { danger?: boolean; confirmLabel?: string }) => Promise<boolean>;
    post?: (adminPw: string, body: Record<string, unknown>) => Promise<SlimBatch>;
    /** Test hook for the wait between rate-limited pages. */
    sleep?: (ms: number) => Promise<void>;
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

async function defaultPost(adminPw: string, body: Record<string, unknown>): Promise<SlimBatch> {
    const res = await fetch('/api/admin/slim-player-saves', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-admin-password': adminPw },
        body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({})) as SlimBatch;
    if (res.status === 429) {
        const hint = Number(data.retryAfterMs);
        return { ok: false, rateLimited: true, retryAfterMs: Number.isFinite(hint) && hint > 0 ? hint : 5_000, error: data.error ?? 'HTTP 429' };
    }
    if (!res.ok || !data.ok) return { ...data, ok: false, error: data.error ?? `HTTP ${res.status}` };
    return data;
}

const realSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function emptyTotals(): SlimTotals {
    return { scanned: 0, unchanged: 0, slimmable: 0, written: 0, skippedBusy: 0, parityFailures: [], bytesSaved: 0, incomplete: false };
}

/** Walk every save once. Returns the totals, or an error string. */
export async function walkSlimSaves(
    dryRun: boolean,
    deps: Pick<SlimSavesDeps, 'adminPw' | 'post' | 'setMessage' | 'sleep'>,
): Promise<SlimTotals | string> {
    const post = deps.post ?? defaultPost;
    const sleep = deps.sleep ?? realSleep;
    const totals = emptyTotals();
    let cursor: number | null = 0;
    let waits = 0;
    for (let batch = 0; cursor !== null && batch < MAX_BATCHES; batch += 1) {
        const data: SlimBatch = await post(deps.adminPw, { dryRun, cursor, limit: BATCH });
        if (!data.ok && data.rateLimited && waits < MAX_RATE_LIMIT_WAITS) {
            waits += 1;
            const ms = Math.min(60_000, Math.max(1_000, Number(data.retryAfterMs) || 5_000));
            deps.setMessage(`⏳ ${dryRun ? 'Checking' : 'Slimming'} saves… ${totals.scanned} so far. Waiting ${Math.ceil(ms / 1000)}s for the server's rate limit.`);
            await sleep(ms);
            batch -= 1; // the same page again; it was not processed
            continue;
        }
        if (!data.ok) return data.error ?? 'Request failed';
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
        `${preview.slimmable} save(s) still carry copies of shared admin content (${mb(preview.bytesSaved)} in total).`,
        `${preview.unchanged} save(s) are already slim.`,
    ];
    if (preview.parityFailures.length) {
        lines.push(`${preview.parityFailures.length} save(s) would change a fight and will be left alone: ${preview.parityFailures.slice(0, 5).join(', ')}${preview.parityFailures.length > 5 ? '…' : ''}`);
    }
    lines.push('Slim them now? Each save is re-checked before it is written. Players keep everything they own.');
    return lines.join('\n');
}

export async function runSlimSaves(deps: SlimSavesDeps): Promise<void> {
    deps.setMessage('⏳ Checking saves (read-only)…');
    let preview: SlimTotals | string;
    try {
        preview = await walkSlimSaves(true, deps);
    } catch {
        deps.setMessage('❌ Network error during the check. Nothing was written.');
        return;
    }
    if (typeof preview === 'string') {
        deps.setMessage(`❌ Check failed: ${preview}. Nothing was written.`);
        return;
    }
    if (preview.slimmable === 0) {
        deps.setMessage(`✅ Nothing to slim: ${preview.unchanged} save(s) are already slim${preview.parityFailures.length ? `, ${preview.parityFailures.length} kept full because their fights would change` : ''}.`);
        return;
    }
    if (!(await deps.confirm(slimConfirmMessage(preview), { confirmLabel: 'Slim saves' }))) {
        deps.setMessage('');
        return;
    }
    let result: SlimTotals | string;
    try {
        result = await walkSlimSaves(false, deps);
    } catch {
        deps.setMessage('❌ Network error while slimming. Saves already written stay slim; run it again to finish.');
        return;
    }
    if (typeof result === 'string') {
        deps.setMessage(`❌ Stopped: ${result}. Saves already written stay slim; run it again to finish.`);
        return;
    }
    const busy = result.skippedBusy ? ` ${result.skippedBusy} were busy; run it again later to catch them.` : '';
    const kept = result.parityFailures.length ? ` ${result.parityFailures.length} kept full (their fights would change).` : '';
    const more = result.incomplete ? ' It stopped at its 100,000-save safety limit before the last save.' : '';
    deps.setMessage(`✅ Slimmed ${result.written} save(s), saving ${mb(result.bytesSaved)}.${busy}${kept}${more}`);
}
