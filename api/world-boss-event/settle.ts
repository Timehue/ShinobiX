import type { VercelRequest, VercelResponse } from '../_vercel.js';
import { authedPlayerOrAdmin } from '../_auth.js';
import { isNpcAccount } from '../../shared/npc-village-roster.js';
import { cors, safeName } from '../_utils.js';
import { enforceRateLimit } from '../_ratelimit.js';
import { withKvLock } from '../_lock.js';
import { readSession, writeSession, settleConsumedItemsForMember } from '../towers/_tower-store.js';
import { kv } from '../_storage.js';
import { releaseTowerBattleLeases, towerBattleLeaseMembers } from '../towers/_battle-lease.js';
import { WORLD_BOSS_TOP_CACHE_SETTLEMENT_GRACE_MS, worldBossEventStatus } from '../../shared/world-boss-event.js';
import { scoreWorldBossContribution } from './_contribution.js';
import {
    readWorldBossEvent,
    readWorldBossMatch,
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
import { rememberWorldBossTopCacheEvent, settleWorldBossTopCaches } from './_top-cache.js';
import { announceWorldBossEventTransition } from './_announcements.js';
import { bumpLegacyStats, acknowledgeLegacyCombatReceipt } from '../_legacy-track.js';
import { extractTowerLegacyDeltas } from '../_legacy-pve.js';
import { creditClanObjective, type ClanObjectiveCredit } from '../clan/_objective-credit.js';

function cleanDamage(value: unknown): number {
    const damage = Math.floor(Number(value));
    return Number.isFinite(damage) ? Math.max(0, damage) : 0;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') return res.status(405).end();
    try {
        const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body ?? {});
        const playerName = safeName(String(body.playerName ?? ''));
        const runId = String(body.runId ?? '');
        if (!playerName || !runId) return res.status(400).json({ error: 'Missing player or world boss run.' });
        if (!enforceRateLimit(req, res, 'world-boss-event-settle-preauth', 60, 60_000)) return;
        const identity = await authedPlayerOrAdmin(req, playerName);
        if (!identity) return res.status(401).json({ error: 'Authentication required.' });
        if (!identity.admin && identity.name !== playerName) return res.status(403).json({ error: 'Can only settle your own event match.' });
        const playerSlug = identity.admin ? playerName : identity.name;
        // A Cinderhold shinobi never contributes to or earns from a boss event.
        if (isNpcAccount(playerSlug)) return res.status(403).json({ error: 'Cinderhold shinobi do not fight the world boss.' });
        if (!enforceRateLimit(req, res, 'world-boss-event-settle', 12, 60_000, playerSlug)) return;

        const session = await readSession(runId);
        if (!session?.worldBossEvent || session.worldBossEvent.eventId.length < 1) return res.status(404).json({ error: 'World boss match not found.' });
        // The unguarded lookup can be cached on another worker. Validate the
        // terminal result from the fresh read under the match lock below.
        const isMember = identity.admin || session.actors.some(actor => actor.side === 'squad' && actor.ai === false && actor.ownerSlug === playerSlug);
        if (!isMember) return res.status(403).json({ error: 'Not a member of this event match.' });

        const { eventId, matchId } = session.worldBossEvent;
        let callerContribution: WorldBossContributionResult | null = null;
        let bankedDamage = 0;
        let hpRemaining = 0;
        const lockKey = worldBossMatchKey(eventId, matchId);
        const result = await withKvLock(lockKey, async () => {
            let callerReward: Awaited<ReturnType<typeof settleWorldBossReward>> = null;
            const match = await readWorldBossMatch(eventId, matchId);
            if (!match || match.runId !== runId || !match.members.some(member => member.slug === playerSlug)) return { ok: false as const, status: 404, error: 'World boss match receipt not found.' };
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

        if (!result.ok) return res.status(result.status).json({ error: result.error });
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
        const callerReward = result.callerReward;
        const reward = callerReward?.reward ?? member?.reward ?? null;
        const rewardSummary = reward
            ? `+${reward.ryo.toLocaleString()} Ryo · +${reward.statPoints} stat points · +${reward.boneCharms} Bone Charms · Boss Core · rare material${reward.gearDrop ? ' · weapon or armor' : ''}`
            : callerContribution?.active ? 'Your event reward was already claimed.' : 'Contribution recorded. Make a meaningful combat or support action in a future team to qualify for the event reward.';
        // Clan objective bars: each raider who actually fought counts this match
        // once (the event id dedupes a retried settle). Only the caller's credit
        // is returned, for its reward line.
        let clanObjectiveCredit: ClanObjectiveCredit | null = null;
        for (const raider of result.match.members) {
            if (!raider.contribution?.active || isNpcAccount(raider.slug)) continue;
            const credit = await creditClanObjective({ player: raider.slug, activity: 'worldBossFight', eventId: `world-boss:${eventId}:${matchId}` });
            if (raider.slug === playerSlug) clanObjectiveCredit = credit;
        }
        const response: Record<string, unknown> = {
            settled: true,
            eventId,
            matchId,
            ...(clanObjectiveCredit ? { clanObjectiveCredit } : {}),
            bankedDamage,
            hpRemaining,
            contribution: callerContribution,
            reward,
            rewardSummary,
            gearDrop: reward?.gearDrop ? { itemId: reward.gearDrop } : undefined,
        };
        if (callerReward) {
            response.character = callerReward.character;
            response._saveVersion = callerReward.saveVersion;
        }
        const callerCache = topCacheDeliveries.find(entry => entry.slug === playerSlug);
        if (callerCache) {
            response.character = callerCache.character;
            response._saveVersion = callerCache.saveVersion;
            response.hollowBeastCache = { itemId: 'hollow-beast-cache', rank: callerCache.rank };
        }
        // Even a non-qualifying contribution can spend a potion or ammunition.
        const callerSave = await kv.get<Record<string, unknown>>(`save:${playerSlug}`);
        if (callerSave?.character) {
            response.character = callerSave.character;
            response._saveVersion = callerSave._saveVersion;
        }
        return res.status(200).json(response);
    } catch (error) {
        console.error('[world-boss-event/settle]', error);
        return res.status(503).json({ error: 'World boss settlement could not be confirmed. Try again.' });
    }
}
