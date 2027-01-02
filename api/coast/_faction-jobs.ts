/*
 * Daily faction jobs on the server (docs/coast-of-exiles-plan.md, section 6;
 * the board itself is shared/coast-faction-jobs.ts).
 *
 *   coast-jobs:<slug>   { day, jobs: [...taken today], seen: [...event ids] }
 *
 * The row resets on a new UTC day. Progress is counted only by the server, from
 * the coast activity handlers (explore, gather, patrol and garrison wins), after
 * the activity committed: `noteCoastJobActivity`. Each event id counts once.
 *
 * Claiming pays Tide Coins and standing with the posting faction through the
 * save commit path. Materials, board progress and the payout receipt commit together.
 *
 * A delivery job has nothing to count: its claim takes the broker's materials
 * from the save in the same write that pays, or refuses if they are not held.
 */
import { createHash } from 'node:crypto';
import { noteTideRunActivity } from './_tide-run.js';
import { noteTideContractActivity } from './_tide-leads.js';
import { kv } from '../_storage.js';
import { withKvLock } from '../_lock.js';
import { recordEconomyTxn } from '../_economy.js';
import { appendSettlementReceipt, inspectSettlementReceipt } from '../_settlement-receipts.js';
import { mutatePlayerSave } from '../save/_mutate-player-save.js';
import { countOwned, removeOwned } from '../craft/_forge.js';
import { ITEM_CATALOG } from '../pvp/_item-catalog.js';
import { COAST_MIN_LEVEL } from '../../shared/world-maps.js';
import { COAST_FACTIONS, cleanCoastStanding, type CoastFaction } from '../../shared/coast-factions.js';
import {
    COAST_JOBS_PER_DAY, COAST_JOB_DELIVERY, COAST_JOB_KINDS, COAST_JOB_STANDING, COAST_JOB_TIDE_COINS,
    coastJobBoard, coastJobDay, coastJobPosting, coastJobResetAt, isCoastJobKind,
    type CoastJobKind, type CoastJobPosting,
} from '../../shared/coast-faction-jobs.js';

export interface CoastTakenJob extends CoastJobPosting {
    takenAt: number;
    progress: number;
    claimedAt: number | null;
}
export interface CoastJobsRow { day: string; jobs: CoastTakenJob[]; seen: string[] }

export type CoastJobsView = {
    day: string;
    resetAt: number;
    taken: number;
    max: number;
    board: Array<CoastJobPosting & { status: 'open' | 'taken' | 'ready' | 'claimed'; progress: number; itemName?: string }>;
};

/** Event ids remembered per day, enough for every activity a day can hold. */
const SEEN_MAX = 400;
const BOARD_TTL = 2 * 24 * 60 * 60;
const jobsKey = (slug: string) => `coast-jobs:${slug}`;
const receiptId = (slug: string, day: string, jobId: string) =>
    `coast-job-${createHash('sha256').update(`${slug}:${day}:${jobId}`).digest('hex').slice(0, 40)}`;

function cleanRow(raw: unknown, day: string): CoastJobsRow {
    const row = raw && typeof raw === 'object' ? raw as Partial<CoastJobsRow> : {};
    if (row.day !== day) return { day, jobs: [], seen: [] };
    // A job taken today stays taken even if the day's board is drawn differently
    // later (a deploy that changes the rotation must not drop a job mid-way).
    const jobs = Array.isArray(row.jobs) ? row.jobs.filter(takenJobOk).map((job) => {
        const need = COAST_JOB_KINDS[job.kind].need;
        const progress = Number.isFinite(job.progress) ? Math.min(need, Math.max(0, Math.floor(job.progress))) : 0;
        return {
            ...job, need, progress, tideCoins: COAST_JOB_TIDE_COINS, standing: COAST_JOB_STANDING,
            ...(job.kind === 'deliver' ? { itemId: COAST_JOB_DELIVERY[job.faction] } : {}),
        };
    }) : [];
    const seen = Array.isArray(row.seen) ? row.seen.filter((id): id is string => typeof id === 'string') : [];
    return { day, jobs, seen };
}

function takenJobOk(job: unknown): job is CoastTakenJob {
    const value = job as Partial<CoastTakenJob> | null;
    return !!value && typeof value.id === 'string' && (COAST_FACTIONS as readonly string[]).includes(String(value.faction))
        && isCoastJobKind(value.kind) && value.id === `${value.faction}:${value.kind}`
        && Number(value.need) === COAST_JOB_KINDS[value.kind].need && Number.isFinite(Number(value.takenAt));
}

async function readRow(slug: string, now: number): Promise<CoastJobsRow> {
    return cleanRow(await kv.get(jobsKey(slug)), coastJobDay(now));
}

async function writeRow(slug: string, raw: unknown, row: CoastJobsRow): Promise<boolean> {
    // Don't overwrite a newer board if the lock expired during this request.
    return kv.compareSet(jobsKey(slug), raw, row, { ex: BOARD_TTL });
}

export function coastJobsView(row: CoastJobsRow, now: number): CoastJobsView {
    const taken = new Map(row.jobs.map((job) => [job.id, job]));
    const board = coastJobBoard(row.day);
    // An accepted job must remain visible and claimable after a rotation change.
    for (const job of row.jobs) {
        if (!board.some(entry => entry.id === job.id)) {
            const { id, faction, kind, need, tideCoins, standing, itemId } = job;
            board.push({ id, faction, kind, need, tideCoins, standing, ...(itemId ? { itemId } : {}) });
        }
    }
    return {
        day: row.day,
        resetAt: coastJobResetAt(now),
        taken: row.jobs.length,
        max: COAST_JOBS_PER_DAY,
        board: board.map((posting) => {
            const job = taken.get(posting.id);
            // A delivery is ready as soon as it is taken: the claim is the hand-in.
            const status = !job ? 'open' : job.claimedAt ? 'claimed' : job.progress >= job.need || job.kind === 'deliver' ? 'ready' : 'taken';
            return { ...posting, status, progress: job ? Math.min(job.progress, job.need) : 0,
                ...(posting.itemId ? { itemName: ITEM_CATALOG[posting.itemId]?.name ?? posting.itemId } : {}) };
        }),
    };
}

export async function readCoastJobs(slug: string, now = Date.now()): Promise<CoastJobsView> {
    return coastJobsView(await readRow(slug, now), now);
}

type Refusal = { ok: false; status: number; code: string; error: string };
const refuse = (status: number, code: string, error: string): Refusal => ({ ok: false, status, code, error });

const boardChanged = () => refuse(409, 'board-changed', 'The job board changed. Check the current jobs and try again.');

/** Take one of today's posted jobs. */
export async function takeCoastJob(slug: string, jobId: unknown, now = Date.now()): Promise<{ ok: true; view: CoastJobsView } | Refusal> {
    const day = coastJobDay(now);
    const posting = coastJobPosting(jobId, day);
    if (!posting) return refuse(400, 'invalid-job', 'That job is not posted today.');
    const save = await kv.get<{ character?: { level?: unknown } }>(`save:${slug}`);
    if (!save?.character) return refuse(404, 'save-missing', 'Your save could not be read.');
    if ((Number(save.character.level) || 0) < COAST_MIN_LEVEL) return refuse(403, 'level', `Faction jobs open at level ${COAST_MIN_LEVEL}.`);
    return withKvLock(jobsKey(slug), async () => {
        const raw = await kv.get<CoastJobsRow>(jobsKey(slug));
        if (typeof raw?.day === 'string' && raw.day > day) return boardChanged();
        const row = cleanRow(raw, day);
        if (row.jobs.some((job) => job.id === posting.id)) return { ok: true as const, view: coastJobsView(row, now) };
        if (row.jobs.length >= COAST_JOBS_PER_DAY) return refuse(409, 'daily-limit', `You have taken ${COAST_JOBS_PER_DAY} faction jobs today. New jobs are posted at midnight UTC.`);
        row.jobs.push({ ...posting, takenAt: now, progress: 0, claimedAt: null });
        if (!await writeRow(slug, raw, row)) return boardChanged();
        return { ok: true as const, view: coastJobsView(row, now) };
    }, { failClosed: true });
}

/**
 * Count one committed coast activity toward the player's open jobs of that
 * kind. Each event id counts once. Never throws: a lost tick costs the player
 * one step of a job, never the activity itself.
 */
export async function noteCoastJobActivity(slug: string, kind: CoastJobKind, eventId: string, now = Date.now()): Promise<void> {
    // The same coast activity fills the player's side of the week's Tide Run. Never throws.
    await noteTideRunActivity(slug, kind, eventId, now);
    // ...and the contracts a Tide Run lead clan holds the week after it won or lost. Never throws.
    await noteTideContractActivity(slug, kind, eventId, now);
    try {
        if (!slug || !eventId) return;
        const current = await readRow(slug, now);
        if (!current.jobs.some((job) => job.kind === kind && !job.claimedAt && job.progress < job.need)) return;
        await withKvLock(jobsKey(slug), async () => {
            const raw = await kv.get(jobsKey(slug));
            const row = cleanRow(raw, coastJobDay(now));
            if (row.seen.includes(eventId)) return;
            let changed = false;
            for (const job of row.jobs) {
                if (job.kind !== kind || job.claimedAt || job.progress >= job.need || job.takenAt > now) continue;
                job.progress += 1;
                changed = true;
            }
            if (!changed) return;
            row.seen = [...row.seen, eventId].slice(-SEEN_MAX);
            if (!await writeRow(slug, raw, row)) throw new Error('The job board changed.');
        });
    } catch (error) {
        console.warn('[coast/jobs] progress not counted', error instanceof Error ? error.message : String(error));
    }
}

/** Claim a finished job: Tide Coins and standing with the faction that posted it. */
export async function claimCoastJob(slug: string, jobId: unknown, now = Date.now()): Promise<{ ok: true; character: Record<string, unknown>; _saveVersion: number; paid: { tideCoins: number; standing: number; faction: string }; view: CoastJobsView } | Refusal> {
    return withKvLock(jobsKey(slug), async () => {
        const raw = await kv.get(jobsKey(slug));
        const row = cleanRow(raw, coastJobDay(now));
        const job = row.jobs.find((entry) => entry.id === jobId);
        if (!job) return refuse(404, 'not-taken', 'You have not taken that job today.');
        if (job.claimedAt) return refuse(409, 'claimed', 'That job is already paid.');
        const delivery = job.kind === 'deliver' ? COAST_JOB_DELIVERY[job.faction as CoastFaction] : null;
        if (!delivery && job.progress < job.need) return refuse(409, 'not-done', 'That job is not finished yet.');
        const requestId = receiptId(slug, row.day, job.id);
        const fingerprint = `coast-job:${row.day}:${job.id}:${job.tideCoins}:${job.standing}${delivery ? `:${delivery}x${job.need}` : ''}`;
        if (delivery) job.progress = job.need;
        job.claimedAt = now;
        const short = { refused: false };
        const saved = await mutatePlayerSave(slug, ({ character }) => {
            const seen = inspectSettlementReceipt(character, requestId, fingerprint);
            if (seen.status === 'replay') return { ok: true as const, write: false, character, value: { balance: null as number | null } };
            if (seen.status !== 'fresh') return { ok: false as const, status: 409, error: 'The job payout receipt could not be read.' };
            if (delivery && countOwned(character, delivery) < job.need) {
                short.refused = true;
                return { ok: false as const, status: 409, error: `Bring ${job.need} ${ITEM_CATALOG[delivery]?.name ?? delivery} to hand in.` };
            }
            const handed = delivery ? removeOwned(character, delivery, job.need) : character;
            const balance = Math.max(0, Math.floor(Number(character.tideCoins) || 0)) + job.tideCoins;
            const earned = cleanCoastStanding(character.coastStanding);
            const credited: Record<string, unknown> = {
                ...handed,
                tideCoins: balance,
                coastStanding: { ...earned, [job.faction]: (earned[job.faction] ?? 0) + job.standing },
            };
            return { ok: true as const, value: { balance: balance as number | null },
                atomicProof: { key: jobsKey(slug), expected: raw, value: row, ex: BOARD_TTL },
                character: appendSettlementReceipt(credited, seen.receipts,
                { requestId, fingerprint, value: { tideCoins: job.tideCoins, standing: job.standing, faction: job.faction }, settledAt: now }) };
        });
        if (!saved.ok) return refuse(saved.status, short.refused ? 'missing-materials' : 'save-failed', saved.error);
        if (saved.value.balance !== null) {
            void recordEconomyTxn({ txnId: requestId, player: slug, currency: 'tideCoins', delta: job.tideCoins, source: 'coast.faction-job', balanceAfter: saved.value.balance }, { list: false });
        } else if (!await writeRow(slug, raw, row)) {
            // A receipt from an older save can predate the board update.
            return boardChanged();
        }
        return { ok: true as const, character: saved.character, _saveVersion: saved._saveVersion, paid: { tideCoins: job.tideCoins, standing: job.standing, faction: job.faction }, view: coastJobsView(row, now) };
    }, { failClosed: true });
}
