import { kv } from '../_storage.js';
import { withKvLock } from '../_lock.js';
import { readKvProjection } from '../_storage-projection.js';
import { clanBareSlug, clanRecordKey, safeName } from '../_utils.js';
import { safeLogValue } from '../_safe-log.js';
import {
    CLAN_OBJECTIVES, CLAN_OBJECTIVE_DAILY_CAPS, CLAN_OBJECTIVE_POINTS, EXPLORES_PER_POINT,
    type ClanObjectiveActivity, type ClanObjectiveMemberPoints,
} from '../../shared/clan-objectives.js';
import {
    OBJECTIVE_POINTS_TTL_SEC, clanObjectivePointsKey, cleanPoints, loadClanObjectiveRun, newPointsRow, withOtherFields,
} from './_objective-store.js';

/*
 * creditClanObjective — add points to the player's clan objective for one
 * activity that has ALREADY settled on the server (docs/clan-objectives-plan.md).
 *
 * Call it after the activity's own write commits, with that settlement's
 * receipt or event id. The credit is deduped by `eventId`, so a retried settle
 * never adds twice. It never throws: a failed credit costs the player those
 * points and nothing else, and must never fail the activity it rides on.
 *
 * Points only ever come from this server-side call. The client never reports
 * an amount.
 */

const SEEN_LIMIT = 200;
/** What an activity adds, returned to the client as `clanObjectiveCredit` for its reward line. */
export type ClanObjectiveCredit = { objectiveId: string; objectiveName: string; bars: Array<{ key: string; label: string; added: number }> };

export type CreditClanObjectiveInput = {
    player: string;
    /** The player's clan, when the caller already has it; read from the save otherwise. */
    clan?: string | null;
    activity: ClanObjectiveActivity;
    /** Override the table's points (hunts by rank, donations by item). */
    points?: number;
    eventId: string;
    /** Service-stamped time for a previously settled activity, never the attempted retry time. */
    replaySettledAt?: number;
    /** An extra per-day limit for this credit, e.g. PvP per opponent. */
    dailyLimit?: { key: string; max: number };
    /** PvP: the opponent's clan. A win over the clan an Avenge objective targets also counts as pvpWinRival. */
    opponentClan?: string | null;
    now?: number;
};

/** One reward line for an action that credited twice (a PvP win that was also a raid). */
export function mergeClanObjectiveCredits(...credits: Array<ClanObjectiveCredit | null | undefined>): ClanObjectiveCredit | null {
    const present = credits.filter((credit): credit is ClanObjectiveCredit => !!credit);
    if (!present.length) return null;
    const bars = new Map<string, { key: string; label: string; added: number }>();
    for (const credit of present) for (const bar of credit.bars) {
        const prior = bars.get(bar.key);
        bars.set(bar.key, { ...bar, added: (prior?.added ?? 0) + bar.added });
    }
    return { ...present[0]!, bars: [...bars.values()] };
}

const utcDay = (now: number) => new Date(now).toISOString().slice(0, 10);

export async function creditClanObjective(input: CreditClanObjectiveInput): Promise<ClanObjectiveCredit | null> {
    try {
        return await creditOnce(input);
    } catch (error) {
        console.error('[clan-objective] credit failed', input.activity, safeLogValue(String(error)));
        return null;
    }
}

async function creditOnce(input: CreditClanObjectiveInput): Promise<ClanObjectiveCredit | null> {
    const player = safeName(input.player);
    const eventId = String(input.eventId ?? '').slice(0, 200);
    if (!player || !eventId) return null;
    const now = input.now ?? Date.now();
    let clan = typeof input.clan === 'string' ? input.clan.trim() : '';
    if (input.clan === undefined) {
        const [row] = await readKvProjection(kv, [`save:${player}`], { clan: ['character', 'clan'] });
        clan = String(row?.clan ?? '').trim();
    }
    if (!clan) return null;
    // A PvP fight between two members of one clan fills no bar, so clanmates
    // cannot feed their objective with arranged duels.
    if ((input.activity === 'pvpWin' || input.activity === 'pvpLoss') && input.opponentClan
        && clanBareSlug(input.opponentClan) === clanBareSlug(clan)) return null;
    const replay = input.replaySettledAt;
    const run = await loadClanObjectiveRun(clan, { now, fresh: replay !== undefined });
    if (!run || run.status !== 'filling') return null;
    if (replay !== undefined) {
        // A different objective or a clan joined since the activity cannot
        // inherit its points. Only the server-maintained tenure is evidence.
        if (!Number.isSafeInteger(replay) || replay <= 0 || replay > now
            || !Number.isSafeInteger(run.startedAt) || run.startedAt > replay) return null;
        const [membership] = await readKvProjection(kv, [clanRecordKey(clan)], {
            joinedAt: ['memberJoinedAt', player],
        });
        const joined = Number(membership?.joinedAt);
        if (!Number.isSafeInteger(joined) || joined <= 0 || joined > replay) return null;
    }
    const def = CLAN_OBJECTIVES[run.objectiveId];
    // A PvP win over the clan being avenged counts as a rival win as well.
    const beatRival = input.activity === 'pvpWin' && !!run.rival && !!input.opponentClan
        && clanBareSlug(input.opponentClan) === clanBareSlug(run.rival);
    const activities: ClanObjectiveActivity[] = beatRival ? [input.activity, 'pvpWinRival'] : [input.activity];
    const barIndexes = def.bars.flatMap((bar, index) => activities.some((activity) => bar.activities.includes(activity)) ? [index] : []);
    if (!barIndexes.length) return null;
    // Points come from the rival entry when that is what the bar counts.
    const rivalOnly = beatRival && !def.bars.some((bar) => bar.activities.includes(input.activity));

    const key = clanObjectivePointsKey(run.runId, player);
    return await withKvLock(key, async () => {
        const raw = await kv.get(key);
        const stored = cleanPoints(raw, run.runId);
        const row: ClanObjectiveMemberPoints = stored ?? newPointsRow(run.runId, clan, now);
        if (row.seen.includes(eventId)) return null;
        // A full window cannot prove that an older receipt was never counted.
        if (replay !== undefined && row.seen.length >= SEEN_LIMIT) return null;
        const day = utcDay(now);
        // Daily counters from earlier days are dropped as the row is rewritten.
        row.daily = Object.fromEntries(Object.entries(row.daily).filter(([k]) => k.startsWith(`${day}:`)));

        let points = Math.max(0, Math.floor(input.points ?? CLAN_OBJECTIVE_POINTS[rivalOnly ? 'pvpWinRival' : input.activity]));
        if (input.activity === 'explore') {
            // Every EXPLORES_PER_POINT explores add one point.
            const rawKey = `${day}:explore-raw`;
            row.daily[rawKey] = (row.daily[rawKey] ?? 0) + 1;
            points = row.daily[rawKey]! % EXPLORES_PER_POINT === 0 ? 1 : 0;
        }
        if (input.dailyLimit) {
            const limitKey = `${day}:limit:${input.dailyLimit.key}`;
            const used = row.daily[limitKey] ?? 0;
            if (used >= input.dailyLimit.max) points = 0;
            else row.daily[limitKey] = used + 1;
        }
        const cap = CLAN_OBJECTIVE_DAILY_CAPS[input.activity];
        if (cap !== undefined) {
            const capKey = `${day}:${input.activity}`;
            const used = row.daily[capKey] ?? 0;
            points = Math.max(0, Math.min(points, cap - used));
            row.daily[capKey] = used + points;
        }

        const added = barIndexes.map((index) => {
            const room = Math.max(0, run.memberCap - row.bars[index]!);
            const gain = Math.min(room, points);
            row.bars[index] = row.bars[index]! + gain;
            return { index, gain };
        });
        row.seen = [...row.seen, eventId].slice(-SEEN_LIMIT);
        row.updatedAt = now;
        // withOtherFields keeps the donate saga's receipts on the same row.
        await kv.set(key, withOtherFields(raw, row), { ex: OBJECTIVE_POINTS_TTL_SEC });
        const bars = added.filter((entry) => entry.gain > 0)
            .map((entry) => ({ key: def.bars[entry.index]!.key, label: def.bars[entry.index]!.label, added: entry.gain }));
        return bars.length ? { objectiveId: run.objectiveId, objectiveName: def.name, bars } : null;
    }, { failClosed: true });
}
