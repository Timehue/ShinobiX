/*
 * Settle one finished world boss match: bank its damage against the event,
 * pay each raider who qualified, write back their HP, and close the match.
 *
 * Moved verbatim out of api/world-boss-event/settle.ts (2026-12-16) so the
 * background sweep below can run it too. Before, only a member's own call
 * banked a match: a team that left before settling never had its damage or
 * rewards recorded. Everything here is idempotent per match (settledMatchIds,
 * reward receipts, pve-outcome receipts, the Legacy receipt), so a player's
 * settle and the sweep can race and the slower one replays.
 */
import { isNpcAccount } from '../../shared/npc-village-roster.js';
import { withKvLock } from '../_lock.js';
import { readSession, writeSession, settleConsumedItemsForMember } from '../towers/_tower-store.js';
import { releaseTowerBattleLeases, towerBattleLeaseMembers } from '../towers/_battle-lease.js';
import { WORLD_BOSS_TOP_CACHE_SETTLEMENT_GRACE_MS, worldBossEventStatus } from '../../shared/world-boss-event.js';
import { scoreWorldBossContribution } from './_contribution.js';
import {
    readActiveWorldBossEvent,
    readWorldBossEvent,
    readWorldBossMatch,
    readWorldBossQueue,
    worldBossEventKey,
    worldBossMatchKey,
    writeWorldBossEvent,
    writeWorldBossMatch,
    updateWorldBossMatchPointer,
    type WorldBossContributionResult,
    type WorldBossMatchRecord,
} from './_event.js';
import { closeWorldBossQueue, removeWorldBossMatchFromQueue } from './_queue.js';
import { settleWorldBossReward } from './_reward.js';
import { settlePveFightOutcome } from '../pve/_fight-outcome-settlement.js';
import { applyWorldBossRetreatPenalty } from './_retreat.js';
import { rememberWorldBossTopCacheEvent, settleWorldBossTopCaches, type WorldBossTopCacheDelivery } from './_top-cache.js';
import { announceWorldBossEventTransition } from './_announcements.js';
import { bumpLegacyStats, acknowledgeLegacyCombatReceipt } from '../_legacy-track.js';
import { extractTowerLegacyDeltas } from '../_legacy-pve.js';
import { creditClanObjective, type ClanObjectiveCredit } from '../clan/_objective-credit.js';

function cleanDamage(value: unknown): number {
    const damage = Math.floor(Number(value));
    return Number.isFinite(damage) ? Math.max(0, damage) : 0;
}

export type WorldBossMatchSettlement =
    | { ok: false; status: number; error: string }
    | {
        ok: true;
        eventId: string;
        matchId: string;
        match: WorldBossMatchRecord;
        callerReward: Awaited<ReturnType<typeof settleWorldBossReward>>;
        callerContribution: WorldBossContributionResult | null;
        clanObjectiveCredit: ClanObjectiveCredit | null;
        topCacheDeliveries: WorldBossTopCacheDelivery[];
        bankedDamage: number;
        hpRemaining: number;
    };

/**
 * Settle the match that `runId` fought. `callerSlug` is the member asking (its
 * reward and clan credit come back); null is the background sweep, which
 * settles for everyone and needs no membership.
 */
export async function settleWorldBossMatchRun(runId: string, callerSlug: string | null): Promise<WorldBossMatchSettlement> {
    const session = await readSession(runId);
    if (!session?.worldBossEvent || session.worldBossEvent.eventId.length < 1) return { ok: false, status: 404, error: 'World boss match not found.' };
    const playerSlug = callerSlug;
    const { eventId, matchId } = session.worldBossEvent;
    let callerContribution: WorldBossContributionResult | null = null;
    let bankedDamage = 0;
    let hpRemaining = 0;
    const lockKey = worldBossMatchKey(eventId, matchId);
    const result = await withKvLock(lockKey, async () => {
        let callerReward: Awaited<ReturnType<typeof settleWorldBossReward>> = null;
        const match = await readWorldBossMatch(eventId, matchId);
        if (!match || match.runId !== runId || (playerSlug !== null && !match.members.some(member => member.slug === playerSlug))) return { ok: false as const, status: 404, error: 'World boss match receipt not found.' };
        if (match.status !== 'settled') {
            const freshSession = await readSession(runId);
            if (!freshSession?.worldBossEvent
                || freshSession.worldBossEvent.eventId !== eventId
                || freshSession.worldBossEvent.matchId !== matchId
                || freshSession.status !== 'done') {
                return { ok: false as const, status: 409, error: 'The server has not sealed a terminal result for this match.' };
            }
            for (const member of match.members) {
                const usage = await settleConsumedItemsForMember({ session: freshSession, slug: member.slug });
                if (!usage.consumed && !['none', 'already-consumed'].includes(usage.reason ?? '')) {
                    throw new Error('World boss item usage settlement is pending.');
                }
                const contributions = freshSession.worldBossContributions ?? {};
                const contribution = scoreWorldBossContribution(Object.hasOwn(contributions, member.slug) ? contributions[member.slug] : undefined);
                member.contribution = contribution;
            }
            const teamDamage = match.members.reduce((sum, member) => sum + cleanDamage(member.contribution?.damage), cleanDamage(freshSession.worldBossUnattributedDamage));
            const applied = await withKvLock(worldBossEventKey(eventId), async () => {
                const current = await readWorldBossEvent(eventId);
                if (!current) throw new Error('World boss event record is missing.');
                const hpBefore = Math.max(0, Number(current.hp) || 0);
                const wasStoppedByAdmin = current.status === 'stopped';
                const firstSettlement = !current.settledMatchIds.includes(matchId);
                const banked = firstSettlement ? wasStoppedByAdmin ? 0 : Math.min(hpBefore, teamDamage)
                    : cleanDamage(current.bankedDamageByMatch?.[matchId] ?? match.bankedDamage ?? Math.min(hpBefore, teamDamage));
                if (firstSettlement) {
                    if (!wasStoppedByAdmin) current.hp = Math.max(0, current.hp - teamDamage);
                    for (const member of match.members) {
                        const contribution = member.contribution;
                        if (!contribution?.active) continue;
                        const participants = new Map(Object.entries(current.participants));
                        const prior = participants.get(member.slug);
                        participants.set(member.slug, {
                            slug: member.slug,
                            name: member.name,
                            village: prior?.village ?? member.village,
                            clan: prior?.clan ?? member.clan,
                            damage: (prior?.damage ?? 0) + contribution.damage,
                            score: (prior?.score ?? 0) + contribution.score,
                            hollowShardsDeposited: prior?.hollowShardsDeposited ?? 0,
                            crystalPoints: prior?.crystalPoints ?? 0,
                            actions: (prior?.actions ?? 0) + contribution.actions,
                            matches: (prior?.matches ?? 0) + 1,
                            firstAt: prior?.firstAt ?? match.startedAt,
                        });
                        current.participants = Object.fromEntries(participants);
                    }
                    current.settledMatchIds = [...current.settledMatchIds, matchId].slice(-5_000);
                    const damageReceipts = { ...current.bankedDamageByMatch, [matchId]: banked };
                    const retainedMatches = new Set(current.settledMatchIds);
                    current.bankedDamageByMatch = Object.fromEntries(Object.entries(damageReceipts).filter(([id]) => retainedMatches.has(id)));
                    current.status = wasStoppedByAdmin
                        ? 'stopped'
                        : current.hp <= 0
                            ? 'victory'
                            : current.endsAt <= Date.now()
                                ? 'retreated'
                                : worldBossEventStatus(current, Date.now());
                    if (current.status === 'victory' || current.status === 'retreated') current.endedAt = current.endedAt ?? Date.now();
                    if (current.status === 'victory' && !Array.isArray(current.topCacheRecipients)) {
                        current.topCacheSettlementDeadlineAt ??= Date.now() + WORLD_BOSS_TOP_CACHE_SETTLEMENT_GRACE_MS;
                    }
                }
                if (current.status === 'retreated') await applyWorldBossRetreatPenalty(current, Date.now());
                if (firstSettlement || (current.status === 'retreated' && current.retreatPenaltyApplied)) {
                    current.updatedAt = Date.now();
                    await writeWorldBossEvent(current);
                }
                return { event: current, bankedDamage: banked };
            }, { failClosed: true });
            match.teamDamage = teamDamage;
            match.bankedDamage = applied.bankedDamage;
            await writeWorldBossMatch(match);
            bankedDamage = applied.bankedDamage;
            hpRemaining = applied.event.hp;
        } else {
            const event = await readWorldBossEvent(eventId);
            if (!event) throw new Error('World boss event record is missing.');
            hpRemaining = Math.max(0, Number(event.hp) || 0);
            bankedDamage = Math.max(0, Number(match.bankedDamage) || 0);
        }

        const settledMatch = await readWorldBossMatch(eventId, matchId);
        if (!settledMatch) return { ok: false as const, status: 404, error: 'World boss match receipt not found.' };
        // Each raider leaves with the HP they finished on; a raider knocked
        // out goes to the hospital. Written once per member under the shared
        // pve-outcome receipt, so a retry or the lapse reconciler replays it.
        // A raid sealed before raids seated current HP has no seal and keeps
        // its old no-write behaviour.
        const bodySession = await readSession(runId);
        if (bodySession?.worldBossEvent?.matchId === matchId && bodySession.worldBossEvent.seededVitals) {
            for (const member of settledMatch.members) {
                const body = await settlePveFightOutcome(bodySession, member.slug);
                if (!body.ok) throw new Error(`World boss HP settlement is pending: ${body.error}`);
            }
        }
        for (const member of settledMatch.members) {
            if (!member.contribution?.active) continue;
            const paid = await settleWorldBossReward({ eventId, eventStartedAt: (await readWorldBossEvent(eventId))?.startedAt ?? 0, playerSlug: member.slug });
            if (!paid) throw new Error('World boss reward settlement is pending.');
            member.reward = paid.reward;
            if (member.slug === playerSlug) callerReward = paid;
            if (!(await bumpLegacyStats(member.slug, {
                ...extractTowerLegacyDeltas(bodySession ?? session, member.slug, 0), worldBossOperations: 1,
            }, { receiptId: `world-boss-operation:${runId}:${member.slug}`, durableReceipt: true,
                sourceSettled: async () => {
                    const source = await readWorldBossMatch(eventId, matchId);
                    if (!source) throw new Error('Legacy World Boss source is unavailable.');
                    return source.status === 'settled';
                } }))) {
                throw new Error('World boss rewards are safe; Legacy contribution is pending. Retry this match.');
            }
        }
        callerContribution = settledMatch.members.find(member => member.slug === playerSlug)?.contribution ?? null;
        settledMatch.status = 'settled';
        settledMatch.settledAt = settledMatch.settledAt ?? Date.now();
        await writeWorldBossMatch(settledMatch);
        for (const member of settledMatch.members) await acknowledgeLegacyCombatReceipt(member.slug, `world-boss-operation:${runId}:${member.slug}`);
        const settledSession = await readSession(runId);
        if (settledSession?.worldBossEvent?.matchId === matchId && settledSession.rewardSettlementState !== 'settled') {
            settledSession.rewardSettlementState = 'settled';
            await writeSession(settledSession);
        }
        await releaseTowerBattleLeases(runId, towerBattleLeaseMembers(session));
        for (const member of settledMatch.members) await updateWorldBossMatchPointer(eventId, member.slug, {
            matchId,
            status: 'settled',
            updatedAt: Date.now(),
        });
        return { ok: true as const, match: settledMatch, callerReward };
    }, { failClosed: true });

    if (!result.ok) return result;
    const settledEvent = await readWorldBossEvent(eventId);
    if (settledEvent) await announceWorldBossEventTransition(settledEvent, worldBossEventStatus(settledEvent, Date.now()));
    if (settledEvent?.status === 'victory') await closeWorldBossQueue(eventId, Date.now());
    await removeWorldBossMatchFromQueue(eventId, matchId);
    if (settledEvent?.status === 'victory') await rememberWorldBossTopCacheEvent(eventId);
    const topCacheDeliveries = settledEvent?.status === 'victory'
        ? await settleWorldBossTopCaches(eventId)
        : [];
    const member = result.match.members.find(entry => entry.slug === playerSlug);
    callerContribution = member?.contribution ?? callerContribution;
    // Clan objective bars: each raider who actually fought counts this match
    // once (the event id dedupes a retried settle). Only the caller's credit
    // is returned, for its reward line.
    let clanObjectiveCredit: ClanObjectiveCredit | null = null;
    for (const raider of result.match.members) {
        if (!raider.contribution?.active || isNpcAccount(raider.slug)) continue;
        const credit = await creditClanObjective({ player: raider.slug, activity: 'worldBossFight', eventId: `world-boss:${eventId}:${matchId}` });
        if (raider.slug === playerSlug) clanObjectiveCredit = credit;
    }
    return {
        ok: true,
        eventId,
        matchId,
        match: result.match,
        callerReward: result.callerReward,
        callerContribution,
        clanObjectiveCredit,
        topCacheDeliveries,
        bankedDamage,
        hpRemaining,
    };
}

/** A finished match is left this long for its own members to settle first. */
export const WORLD_BOSS_UNSETTLED_GRACE_MS = 2 * 60_000;

/**
 * Settle every finished match of the current (or last) event that no member
 * settled within the grace period. One queue row read a minute when nothing
 * is waiting. Failures are reported and retried on the next pass.
 */
export async function sweepUnsettledWorldBossMatches(now = Date.now()): Promise<{ settled: string[]; failures: string[] }> {
    const settled: string[] = [];
    const failures: string[] = [];
    const event = await readActiveWorldBossEvent();
    if (!event) return { settled, failures };
    const queue = await readWorldBossQueue(event.eventId);
    for (const matchId of queue.activeMatchIds ?? []) {
        try {
            const match = await readWorldBossMatch(event.eventId, matchId);
            if (!match || match.status !== 'active') continue;
            const session = await readSession(match.runId);
            if (!session || session.status !== 'done') continue;
            if (now - Math.max(0, Number(session.lastActionAt) || 0) < WORLD_BOSS_UNSETTLED_GRACE_MS) continue;
            const outcome = await settleWorldBossMatchRun(match.runId, null);
            if (outcome.ok) settled.push(matchId);
            else failures.push(`${matchId}: ${outcome.error}`);
        } catch (error) {
            failures.push(`${matchId}: ${error instanceof Error ? error.message : String(error)}`);
        }
    }
    return { settled, failures };
}
