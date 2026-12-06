import { kv } from '../_storage.js';
import { withKvLock } from '../_lock.js';
import { safeLogValue } from '../_safe-log.js';
import { awardClanPointsToPlayerSave } from '../_clan-points.js';
import { creditClanObjective, mergeClanObjectiveCredits, type ClanObjectiveCredit } from '../clan/_objective-credit.js';
import { CLAN_OBJECTIVE_DAILY_CAPS } from '../../shared/clan-objectives.js';

/*
 * Guard duty, settled (docs/clan-objectives-plan.md, Phase 2).
 *
 * A guard stays on the roster by re-queuing before its 5-minute row expires
 * (api/village-guard/queue.ts). Each re-queue that finds the previous row still
 * live has spent the time since that row's `lastSeen` on the wall, open to
 * attack: that time, capped at the row's 5 minutes, is duty served. A gap
 * where the row expired counts nothing, and re-queuing faster adds nothing,
 * because only elapsed time accrues. Leaving (api/village-guard/dequeue.ts)
 * settles the last partial span the same way.
 *
 * The row's read-and-swap runs under a lock on the row itself
 * (swapGuardRow), so two parallel heartbeats charge each interval once: the
 * second sees the first's `lastSeen`, not the same old one.
 *
 * Every 5 minutes served adds one clan objective point (guardDuty) and
 * GUARD_DUTY_CLAN_POINTS_PER_BLOCK Clan Points (the `guardDuty` source), from
 * level 15. Clan Points stop after GUARD_DUTY_CLAN_POINT_BLOCKS_PER_DAY blocks
 * a day, the same daily cap the objective sets, and stay inside the Clan
 * Points per-award and weekly caps (api/_clan-points.ts). Each block's award
 * carries its own event id (player, day, block), so a retry pays it once.
 */

export const GUARD_DUTY_BLOCK_MS = 5 * 60_000;
export const GUARD_DUTY_MIN_LEVEL = 15;
/** Clan Points one settled 5-minute block pays. */
export const GUARD_DUTY_CLAN_POINTS_PER_BLOCK = 1;
/** Blocks a day that pay Clan Points: the objective's own guardDuty cap. */
export const GUARD_DUTY_CLAN_POINT_BLOCKS_PER_DAY = CLAN_OBJECTIVE_DAILY_CAPS.guardDuty ?? 20;
const ROW_TTL_MS = 300_000;
const ROW_TTL_SEC = ROW_TTL_MS / 1000;
const LEDGER_TTL_SEC = 2 * 24 * 60 * 60;
const dayOf = (now: number) => new Date(now).toISOString().slice(0, 10);
export const guardDutyLedgerKey = (slug: string, day: string) => `guard-duty:${slug}:${day}`;
export const guardRowKey = (slug: string) => `guard:${slug}`;
export const guardDutyClanPointEventId = (slug: string, day: string, block: number) => `guard-duty:${slug}:${day}:${block}`;

type Ledger = { servedMs: number; credited: number };
export type GuardRow = { name: string; village: string; level: number; lastSeen: number };

const lastSeenOf = (row: { lastSeen?: unknown } | null | undefined): number | null => {
    const seen = Number(row?.lastSeen);
    return Number.isFinite(seen) && seen > 0 ? seen : null;
};

/**
 * Atomically replace (or, with `next` null, remove) a guard's roster row and
 * return the previous row's `lastSeen` and level. `now` is taken inside the
 * lock, so parallel heartbeats see strictly ordered times and each interval
 * is charged once.
 *
 * When the lock cannot be taken, the row is still written (a storage hiccup
 * must not drop a guard off the wall) but `previousSeen` is null, so nothing
 * is settled from an unlocked read.
 */
export async function swapGuardRow(
    slug: string,
    next: ((now: number) => GuardRow) | null,
): Promise<{ previousSeen: number | null; previousLevel: number; now: number }> {
    const key = guardRowKey(slug);
    const write = async (now: number) => {
        if (next) await kv.set(key, next(now), { ex: ROW_TTL_SEC });
        else await kv.del(key);
    };
    try {
        return await withKvLock(key, async () => {
            const now = Date.now();
            const previous = await kv.get<{ lastSeen?: unknown; level?: unknown }>(key).catch(() => null);
            await write(now);
            return { previousSeen: lastSeenOf(previous), previousLevel: Math.floor(Number(previous?.level) || 0), now };
        }, { failClosed: true });
    } catch (error) {
        console.warn('[village-guard] guard row lock unavailable; nothing settled', safeLogValue(String(error)));
        const now = Date.now();
        await write(now);
        return { previousSeen: null, previousLevel: 0, now };
    }
}

export async function settleGuardDuty(input: {
    slug: string; level: number; previousSeen: number | null; now: number;
}): Promise<ClanObjectiveCredit | null> {
    if (input.level < GUARD_DUTY_MIN_LEVEL || !input.previousSeen) return null;
    const served = Math.max(0, Math.min(ROW_TTL_MS, input.now - input.previousSeen));
    if (served <= 0) return null;
    const day = dayOf(input.now);
    const key = guardDutyLedgerKey(input.slug, day);
    const blocks = await withKvLock(key, async () => {
        const ledger = (await kv.get<Ledger>(key)) ?? { servedMs: 0, credited: 0 };
        const servedMs = Math.max(0, Number(ledger.servedMs) || 0) + served;
        const due = Math.floor(servedMs / GUARD_DUTY_BLOCK_MS);
        const credited = Math.max(0, Math.floor(Number(ledger.credited) || 0));
        await kv.set(key, { servedMs, credited: Math.max(credited, due) }, { ex: LEDGER_TTL_SEC });
        return Array.from({ length: Math.max(0, due - credited) }, (_, i) => credited + i + 1);
    }, { failClosed: true });
    const credits: Array<ClanObjectiveCredit | null> = [];
    for (const block of blocks) {
        // One event per 5-minute block of the day: a retried heartbeat never adds twice.
        credits.push(await creditClanObjective({ player: input.slug, activity: 'guardDuty', eventId: `guard:${input.slug}:${day}:${block}`, now: input.now }));
        if (block <= GUARD_DUTY_CLAN_POINT_BLOCKS_PER_DAY) {
            // Clan Points for the block. A player with no clan is refused inside
            // the award (not-in-clan); a failure costs this block's points only.
            await awardClanPointsToPlayerSave(input.slug, 'guardDuty', GUARD_DUTY_CLAN_POINTS_PER_BLOCK, {
                eventId: guardDutyClanPointEventId(input.slug, day, block),
            }).catch((error) => console.error('[village-guard] guard duty clan points failed', safeLogValue(String(error))));
        }
    }
    return mergeClanObjectiveCredits(...credits);
}
