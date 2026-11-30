/**
 * Retire the legacy image rows (Phase 3 of the shared-row split). The owner
 * runs this against the live site; it only calls POST /api/admin/image-store
 * (api/_image-retire.ts holds the rules). Runbook:
 * docs/runbooks/retire-legacy-image-rows.md.
 *
 *   node --import tsx scripts/retire-legacy-image-rows.mts status
 *   node --import tsx scripts/retire-legacy-image-rows.mts plan
 *   node --import tsx scripts/retire-legacy-image-rows.mts copy --plan <plan file>
 *   node --import tsx scripts/retire-legacy-image-rows.mts drop --plan <plan file> --confirm-delete
 *
 * `status` and `plan` only read. `plan` writes a report the owner reviews, and
 * `drop` deletes only the rows in that report, in the state the report saw:
 * each row's token is checked by the server, so a row that changed since is
 * refused. Before each delete the row is downloaded to the backup folder and
 * checked against the report. One row every five minutes, smallest first.
 * Reports and backups go to Documents\legacy-image-retire in the user's
 * profile (RETIRE_OUT_DIR overrides it), outside the checkout.
 *
 * It can be stopped at any point and run again: a row already gone is skipped.
 *
 * Credentials: ADMIN_TOKEN or ADMIN_PASSWORD in the environment, else it asks
 * (the typing is hidden). SHINOBIX_BASE_URL overrides the site address.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { adminTokenProblem, cleanAdminToken } from './retire-old-vn-images.mts';

export const DEFAULT_BASE_URL = 'https://shinobijourney.com';
/** Every image category the server plans (api/images.ts KNOWN_PREFIXES, plus misc). */
export const CATEGORIES = ['ai', 'avatar', 'bloodline', 'card', 'event', 'item', 'jutsu', 'landmark', 'leader', 'misc', 'pet', 'shrine'] as const;
/** The server spaces drops this far apart; the script waits a little longer. */
export const DROP_INTERVAL_MS = 5 * 60_000 + 5_000;
const PLAN_PAUSE_MS = 5_000;

export type RowPlan = {
    key: string;
    kind: string;
    category: string | null;
    exists: boolean;
    chars: number;
    counts: { ids: number; tombstones: number; served: number; uncovered: number; differing: number; unserved: number; strays: number };
    uncovered: string[];
    differing: string[];
    strays: string[];
    token: string;
    droppable: boolean;
};
export type PlanFile = { format: 'legacy-image-retire-plan-v1'; baseUrl: string; createdAt: string; remaining: string[]; rows: RowPlan[] };

/** Rows that exist, each once (misc's plan repeats nothing, but a row is keyed to be safe). */
export function existingRows(rows: readonly RowPlan[]): RowPlan[] {
    const byKey = new Map<string, RowPlan>();
    for (const row of rows) if (row.exists && !byKey.has(row.key)) byKey.set(row.key, row);
    return [...byKey.values()];
}

/** The order rows are dropped in: smallest first, so a problem shows on a cheap row. */
export function dropOrder(rows: readonly RowPlan[]): RowPlan[] {
    return existingRows(rows).sort((a, b) => a.chars - b.chars || a.key.localeCompare(b.key));
}

/** Categories that still hold an image only a legacy row serves. */
export function categoriesToCopy(rows: readonly RowPlan[], categoryOf: (id: string) => string): string[] {
    const cats = new Set<string>();
    for (const row of existingRows(rows)) for (const id of row.uncovered) cats.add(categoryOf(id));
    return [...cats].sort();
}

/** The category an id is copied under: its prefix's category on the server. */
export function copyCategoryOf(id: string): string {
    const prefix = id.split(':')[0];
    const map: Record<string, string> = { vn: 'event', petbody: 'pet', petsheet: 'pet', petlayers: 'pet', petcard: 'pet' };
    if (Object.hasOwn(map, prefix)) return map[prefix];
    return (CATEGORIES as readonly string[]).includes(prefix) && prefix !== 'misc' ? prefix : 'misc';
}

export function summarize(plan: Pick<PlanFile, 'rows' | 'remaining'>) {
    const rows = existingRows(plan.rows);
    const chars = rows.reduce((sum, row) => sum + row.chars, 0);
    const largest = rows.reduce((max, row) => Math.max(max, row.chars), 0);
    const planned = new Set(rows.map((row) => row.key));
    return {
        rows: rows.length,
        chars,
        largestRowChars: largest,
        uncovered: rows.reduce((sum, row) => sum + row.counts.uncovered, 0),
        differing: rows.reduce((sum, row) => sum + row.counts.differing, 0),
        strays: rows.reduce((sum, row) => sum + row.counts.strays, 0),
        blocked: rows.filter((row) => !row.droppable).map((row) => row.key),
        /** Rows the server lists that no category plan covered: the plan is incomplete. */
        unplanned: plan.remaining.filter((key) => !planned.has(key)),
        // A DELETE logs at worst one page image per TOAST page: about the row's size.
        // Twice that is the stop line for the whole run and for the largest step.
        walBudgetBytes: chars * 2,
        walBudgetLargestStepBytes: largest * 2,
        minutes: Math.ceil((Math.max(rows.length - 1, 0) * DROP_INTERVAL_MS) / 60_000),
    };
}

/** Characters of image data in a downloaded row, counted the way the server's plan counts them. */
export function exportedChars(value: unknown, kind: string): number {
    const isObject = (node: unknown): node is Record<string, unknown> => !!node && typeof node === 'object' && !Array.isArray(node);
    const strings = (node: unknown) => (isObject(node) ? Object.values(node) : []).reduce<number>((sum, v) => sum + (typeof v === 'string' ? v.length : 0), 0);
    if (!isObject(value)) return 0;
    // The oldest blob may nest one level; the server flattens it the same way.
    const nested = kind === 'monolith' ? Object.values(value).reduce<number>((sum, v) => sum + strings(v), 0) : 0;
    return strings(value) + nested;
}

const mb = (chars: number) => `${(chars / 1_000_000).toFixed(2)} MB`;
const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
const fileSafe = (key: string) => key.replace(/[^A-Za-z0-9_-]+/g, '_');

export function reportText(plan: PlanFile): string {
    const s = summarize(plan);
    const lines = [
        `Legacy image rows on ${plan.baseUrl} at ${plan.createdAt}`,
        '',
        'row                              size      ids  uncovered  older-copy  strays  ready',
        ...dropOrder(plan.rows).map((row) => [
            row.key.padEnd(30), mb(row.chars).padStart(9), String(row.counts.ids).padStart(8), String(row.counts.uncovered).padStart(10),
            String(row.counts.differing).padStart(11), String(row.counts.strays).padStart(7), row.droppable ? '  yes' : '  NO',
        ].join('')),
        '',
        `Rows to delete: ${s.rows}, holding ${mb(s.chars)} of image data.`,
        '(Sizes here count characters of image data. The stored size in the database differs a little.)',
        `Images only a legacy row serves (copied first): ${s.uncovered}.`,
        `Images whose own row differs from the legacy copy: ${s.differing}.`,
        '  Players are served the own row. The legacy copy is the older picture; it is deleted with the row and kept only in the backup.',
        '  The October plan held such a category back. This run does not: signing off this report approves that.',
        ...existingRows(plan.rows).filter((row) => row.differing?.length).map((row) => `  ${row.key}: ${row.differing.join(', ')}`),
        `Ids filed in a row no reader looks in, with no row of their own (gone with the row): ${s.strays}.`,
        ...existingRows(plan.rows).filter((row) => row.strays.length).map((row) => `  ${row.key}: ${row.strays.join(', ')}`),
        `WAL stop line: ${mb(s.walBudgetBytes)} for the run, ${mb(s.walBudgetLargestStepBytes)} for the largest step.`,
        `Time: about ${s.minutes} minutes, one row every five.`,
    ];
    if (s.unplanned.length) lines.push(`NOT PLANNED (the plan is incomplete, do not drop): ${s.unplanned.join(', ')}`);
    if (s.blocked.length) lines.push(`Not ready: ${s.blocked.join(', ')}. Run the copy step, then plan again.`);
    return lines.join('\n');
}

type Call = (query: Record<string, string>) => Promise<{ status: number; body: Record<string, unknown>; retryAfterMs: number }>;

function makeCall(base: string, auth: Record<string, string>): Call {
    return async (query) => {
        for (let attempt = 0; ; attempt++) {
            const res = await fetch(`${base}/api/admin/image-store?${new URLSearchParams(query)}`, { method: 'POST', headers: auth, cache: 'no-store' });
            const body = await res.json().catch(() => ({})) as Record<string, unknown>;
            const header = Number(res.headers.get('retry-after'));
            const retryAfterMs = typeof body.retryAfterMs === 'number' ? body.retryAfterMs : header > 0 ? header * 1000 : 0;
            if (res.status === 401 || res.status === 403) throw new Error(`The server did not accept the admin credential (${res.status}). Nothing was changed by this call.`);
            // Another call still running, or the hourly request limit: wait and repeat the same call.
            const busy = res.status === 409 && typeof body.reason !== 'string';
            const limited = res.status === 429 && body.reason !== 'too-soon';
            if ((busy || limited) && attempt < 6) {
                // The endpoint allows 30 calls an hour, so a plan followed at
                // once by a drop reaches the limit part way. The wait can be
                // most of an hour; nothing is lost by it.
                const wait = busy ? 15_000 : Math.max(retryAfterMs, 60_000) + 2_000;
                console.log(`  server asked to wait (${res.status}${limited ? ', hourly request limit' : ''}); retrying in ${Math.ceil(wait / 60_000)} min`);
                await sleep(wait);
                continue;
            }
            return { status: res.status, body, retryAfterMs };
        }
    };
}

async function askHidden(question: string): Promise<string> {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    const out = rl as unknown as { _writeToOutput: (text: string) => void };
    let muted = false;
    const write = out._writeToOutput.bind(rl);
    out._writeToOutput = (text: string) => { if (!muted) write(text); };
    return new Promise((done) => {
        rl.question(question, (answer) => { rl.close(); process.stdout.write('\n'); done(answer.trim()); });
        muted = true;
    });
}

async function credentials(): Promise<Record<string, string>> {
    const token = cleanAdminToken(process.env.ADMIN_TOKEN);
    if (token) {
        const problem = adminTokenProblem(token);
        if (problem) throw new Error(`${problem} Nothing was changed.`);
        return { 'x-admin-token': token };
    }
    const password = process.env.ADMIN_PASSWORD?.trim() || await askHidden('Admin password (hidden): ');
    if (!password) throw new Error('No admin credential given. Nothing was requested.');
    return { 'x-admin-password': password };
}

function readPlan(args: string[]): PlanFile {
    const path = args.includes('--plan') ? args[args.indexOf('--plan') + 1] : undefined;
    if (!path || !existsSync(path)) throw new Error('Pass --plan <the file the plan step wrote>.');
    const plan = JSON.parse(readFileSync(path, 'utf8')) as PlanFile;
    if (plan.format !== 'legacy-image-retire-plan-v1' || !Array.isArray(plan.rows)) throw new Error(`${path} is not a retirement plan file.`);
    return plan;
}

async function main() {
    const [command, ...args] = process.argv.slice(2);
    if (!['status', 'plan', 'copy', 'drop'].includes(command ?? '')) {
        console.error('Usage: retire-legacy-image-rows.mts status | plan | copy --plan <file> | drop --plan <file> --confirm-delete');
        process.exitCode = 2;
        return;
    }
    const base = (process.env.SHINOBIX_BASE_URL?.trim() || DEFAULT_BASE_URL).replace(/\/+$/, '');
    // Outside the checkout: `git clean` or removing a worktree must not take the backups.
    const outDir = process.env.RETIRE_OUT_DIR?.trim() || join(homedir(), 'Documents', 'legacy-image-retire');
    const call = makeCall(base, await credentials());

    const status = await call({ mode: 'retire-status' });
    if (status.status !== 200) throw new Error(`retire-status returned ${status.status}: ${JSON.stringify(status.body)}`);
    const remaining = status.body.remaining as string[];
    console.log(`${base}: ${remaining.length} legacy image row(s) remain.`);
    if (command === 'status') { for (const key of remaining) console.log(`  ${key}`); return; }

    if (command === 'plan') {
        const rows: RowPlan[] = [];
        for (const cat of CATEGORIES) {
            const res = await call({ mode: 'retire-plan', cat });
            if (res.status !== 200) throw new Error(`retire-plan ${cat} returned ${res.status}: ${JSON.stringify(res.body)}`);
            rows.push(...res.body.rows as RowPlan[]);
            console.log(`  planned ${cat}`);
            await sleep(PLAN_PAUSE_MS);
        }
        const plan: PlanFile = { format: 'legacy-image-retire-plan-v1', baseUrl: base, createdAt: new Date().toISOString(), remaining, rows };
        mkdirSync(outDir, { recursive: true });
        const file = join(outDir, `plan-${plan.createdAt.replace(/[:.]/g, '-')}.json`);
        writeFileSync(file, JSON.stringify(plan, null, 2));
        writeFileSync(file.replace(/\.json$/, '.txt'), reportText(plan));
        console.log(`\n${reportText(plan)}\n\nPlan file: ${file}`);
        return;
    }

    const plan = readPlan(args);
    if (plan.baseUrl !== base) throw new Error(`The plan was made for ${plan.baseUrl}, not ${base}. Nothing was changed.`);

    if (command === 'copy') {
        for (const cat of categoriesToCopy(plan.rows, copyCategoryOf)) {
            for (;;) {
                const res = await call({ mode: 'retire-copy', cat, confirm: cat });
                if (res.status !== 200) throw new Error(`retire-copy ${cat} returned ${res.status}: ${JSON.stringify(res.body)}`);
                console.log(`  ${cat}: copied ${(res.body.copied as string[]).join(', ') || 'nothing'}; ${res.body.remaining} left`);
                if (!res.body.remaining) break;
                await sleep(PLAN_PAUSE_MS);
            }
        }
        console.log('Copy done. Run plan again and review the new report before dropping.');
        return;
    }

    if (!args.includes('--confirm-delete')) throw new Error('drop deletes rows for good: add --confirm-delete once the owner has signed off the plan report.');
    const summary = summarize(plan);
    if (summary.blocked.length || summary.unplanned.length) {
        throw new Error(`The plan is not ready (${[...summary.blocked, ...summary.unplanned].join(', ')}). Nothing was deleted.`);
    }
    const backupDir = join(outDir, 'backup');
    mkdirSync(backupDir, { recursive: true });
    const queue = dropOrder(plan.rows).filter((row) => remaining.includes(row.key));
    console.log(`Dropping ${queue.length} row(s), smallest first. Backups: ${backupDir}`);
    for (const [index, row] of queue.entries()) {
        const exported = await call({ mode: 'retire-export', row: row.key });
        if (exported.status !== 200) throw new Error(`Could not download ${row.key} (${exported.status}). Stopped; nothing more was deleted.`);
        if (exported.body.value !== null) {
            const chars = exportedChars(exported.body.value, row.kind);
            if (chars !== row.chars) throw new Error(`${row.key} holds ${chars} characters, the plan saw ${row.chars}. Stopped: plan again.`);
            const json = JSON.stringify(exported.body.value);
            const file = join(backupDir, `${fileSafe(row.key)}.json`);
            writeFileSync(file, json);
            const sha = createHash('sha256').update(readFileSync(file)).digest('hex');
            if (sha !== createHash('sha256').update(json).digest('hex')) throw new Error(`The backup of ${row.key} did not read back intact. Stopped.`);
            console.log(`  backed up ${row.key} (${mb(chars)}, sha256 ${sha.slice(0, 16)})`);
        }
        for (;;) {
            const res = await call({ mode: 'retire-drop', row: row.key, confirm: row.token });
            if (res.status === 429) { await sleep(Math.max(res.retryAfterMs, 5_000) + 2_000); continue; }
            if (res.status !== 200) throw new Error(`${row.key} was NOT deleted (${res.status} ${String(res.body.reason ?? '')}): ${String(res.body.error ?? '')} Stopped.`);
            console.log(`  ${index + 1}/${queue.length} ${res.body.dropped ? 'deleted' : 'already gone'}: ${row.key}`);
            break;
        }
        if (index < queue.length - 1) await sleep(DROP_INTERVAL_MS);
    }
    const after = await call({ mode: 'retire-status' });
    console.log(`Done. Legacy rows remaining: ${(after.body.remaining as string[]).length}.`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
    main().catch((error) => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; });
}
