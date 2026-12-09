import { createHash } from 'node:crypto';
import { kv } from '../_storage.js';
import { withKvLock } from '../_lock.js';
import { clanBareSlug, clanRecordKey } from '../_utils.js';
import { appendSettlementReceipt, inspectSettlementReceipt, SERVER_SETTLEMENT_RECEIPT_LIMIT } from '../_settlement-receipts.js';
import { receiptAbsenceProvable } from '../_save-debit-saga.js';
import { mutatePlayerSave } from '../save/_mutate-player-save.js';
import { retryOnSaveVersionConflict } from '../save/_projected-write.js';
import { recordEconomyTxn } from '../_economy.js';
import { awardClanPoints } from '../_clan-points.js';
import { addClanXpServer } from './_mission-catalog.js';
import {
    CLAN_OBJECTIVES, CLAN_OBJECTIVE_CLAN_XP, clanObjectiveTier, type ClanObjectiveTierId,
} from '../../shared/clan-objectives.js';
import { cleanRun, clanObjectiveKey, eligibleRoster, hallTierIndex, loadRunPoints, storedHallTier } from './_objective-store.js';
import { clanPointWeekKey } from '../_clan-points.js';

/** Server-owned save field: the ISO week a clan objective last paid this member Fate Shards. */
export const SHARD_WEEK_FIELD = 'clanObjectiveShardWeek';
import { grantClanBoost } from './_clan-boost.js';
import { clanBladePayoffPatch, evictClanBladeCache } from './_clan-blade.js';
import { evictClanJutsuCache, grantClanJutsu } from './_clan-jutsu.js';
import { evictClanSpiritsCache, grantClanSpirits } from './_clan-spirits.js';
import { clanBossWeekId } from '../clan-boss/_storage.js';
import { tailedBeast, tailedBeastForClan } from '../../shared/tailed-beasts.js';
import { beastBoostOf, sealBeast } from '../../shared/beast-seal.js';
import { evictBeastSealCache } from './_beast-cloak.js';
import { grantCatacombsPass } from '../catacombs/_clan-pass.js';

/*
 * Pay a won clan objective (docs/clan-objectives-plan.md, owner ruling D2).
 *
 * Every contributor still in the clan gets their tier, scored as bar points
 * plus the finale bonus: ryo and Clan Points, and Fate Shards only for the big
 * objectives. Each member's package is one save write under one settlement
 * receipt, so a retried settle pays once. The clan's payoff (clan XP, the
 * clan-only boost and a System notice) is recorded on the clan record under
 * the run id, so it also lands once.
 */

const SETTLEMENT_JOURNAL = 'clanObjectiveSettlements';
const JOURNAL_LIMIT = 20;

export type ClanObjectiveMemberPayout = { name: string; score: number; tier: ClanObjectiveTierId | null; ryo: number; fateShards: number; clanPoints: number };
export type ClanObjectivePayoutResult = {
    members: ClanObjectiveMemberPayout[];
    caller?: { character: Record<string, unknown>; _saveVersion: number; payout: ClanObjectiveMemberPayout };
};

const receiptId = (runId: string, slug: string) => `cobj_${createHash('sha256').update(`${runId}:${slug}`).digest('hex').slice(0, 32)}`;

/**
 * What a won run paid this member, read back from the receipt on their own
 * save, so a member who was offline when the finale settled still sees their
 * share on the card. Null when the run paid them nothing or has not paid yet.
 */
export function readMemberPayout(character: Record<string, unknown> | null | undefined, runId: string, slug: string): { tier: ClanObjectiveTierId | null; ryo: number; fateShards: number; clanPoints: number } | null {
    if (!character) return null;
    const inspected = inspectSettlementReceipt(character, receiptId(runId, slug), `clan-objective:${runId}:${slug}`);
    if (inspected.status !== 'replay') return null;
    const value = inspected.receipt.value;
    const tier = value.tier === 'elite' || value.tier === 'veteran' || value.tier === 'field' ? value.tier : null;
    return { tier, ryo: Number(value.ryo) || 0, fateShards: Number(value.fateShards) || 0, clanPoints: Number(value.clanPoints) || 0 };
}

export async function payClanObjective(input: { clan: string; runId: string; bonus: Record<string, number>; caller: string; now: number; beastTails?: number }): Promise<ClanObjectivePayoutResult> {
    const run = cleanRun(await kv.get(clanObjectiveKey(input.clan)));
    if (!run || run.runId !== input.runId || run.status !== 'won') throw new Error('The objective is not won.');
    const def = CLAN_OBJECTIVES[run.objectiveId];
    const record = await kv.get<Record<string, unknown>>(clanRecordKey(input.clan));
    // Permanently banned members and ghost roster rows are neither paid nor
    // ranked for the blade or the Beast Host (api/clan/_objective-store.ts).
    const eligible = await eligibleRoster(record);
    const points = await loadRunPoints(run, eligible.map((member) => member.slug));
    const levels = new Map(eligible.map((member) => [member.slug, member.level]));
    const scoreOf = (row: (typeof points)[number]) =>
        row.bars.reduce((sum, bar) => sum + Math.min(run.memberCap, bar), 0) + Math.max(0, Math.floor(input.bonus[row.name] ?? 0));
    const shardWeek = clanPointWeekKey(new Date(input.now));

    await payClanPayoff(input.clan, run.runId, run.objectiveId, input.now, run.rival, rankForBlade(points.map((row) => ({ slug: row.name, score: scoreOf(row) })), levels), input.beastTails ?? 0);
    // A sealing's boost goes onto each paid member's mirror in the same write;
    // everyone else picks it up on their next save (api/save/[name].ts).
    const beastBoost = def.payoff.kind === 'beast-seal'
        ? beastBoostOf((await kv.get<Record<string, unknown>>(clanRecordKey(input.clan)))?.beastSeal, input.now) : null;

    const members: ClanObjectiveMemberPayout[] = [];
    let caller: ClanObjectivePayoutResult['caller'];
    for (const row of points) {
        const score = scoreOf(row);
        const tier = clanObjectiveTier(score);
        if (!tier) { members.push({ name: row.name, score, tier: null, ryo: 0, fateShards: 0, clanPoints: 0 }); continue; }
        const requestId = receiptId(run.runId, row.name);
        const fingerprint = `clan-objective:${run.runId}:${row.name}`;
        const planned = { ryo: tier.ryo, fateShards: def.paysFateShards ? tier.fateShards : 0, clanPoints: tier.clanPoints };
        const result = await retryOnSaveVersionConflict(() => mutatePlayerSave<ClanObjectiveMemberPayout>(row.name, ({ character }) => {
            const inspected = inspectSettlementReceipt(character, requestId, fingerprint);
            if (inspected.status === 'replay') {
                const value = inspected.receipt.value;
                return { ok: true, write: false, character, value: { name: row.name, score, tier: tier.id,
                    ryo: Number(value.ryo) || 0, fateShards: Number(value.fateShards) || 0, clanPoints: Number(value.clanPoints) || 0 } };
            }
            if (inspected.status !== 'fresh') throw new Error('Clan objective reward receipt is not safe to replay.');
            // Paid only to members still in this clan (leaving forfeits it).
            if (clanBareSlug(String(character.clan ?? '')) !== clanBareSlug(input.clan)
                || !receiptAbsenceProvable(inspected.receipts, SERVER_SETTLEMENT_RECEIPT_LIMIT, 'settledAt', run.wonAt ?? input.now)) {
                return { ok: true, write: false, character, value: { name: row.name, score, tier: tier.id, ryo: 0, fateShards: 0, clanPoints: 0 } };
            }
            const points = awardClanPoints(character, 'clanObjective', planned.clanPoints, { eventId: `clan-objective:${run.runId}`, clan: input.clan }, new Date(input.now));
            // Fate Shards at most once a week per member (owner ruling D2): the
            // week is stamped in this same write, so a second big win that week
            // still pays its ryo and Clan Points but no shards.
            const shardsThisWeek = planned.fateShards > 0 && character[SHARD_WEEK_FIELD] !== shardWeek;
            const paid = { ...planned, fateShards: shardsThisWeek ? planned.fateShards : 0, clanPoints: points.awarded };
            const credited = {
                ...points.character,
                ryo: Math.max(0, Number(character.ryo) || 0) + paid.ryo,
                ...(paid.fateShards ? { fateShards: Math.max(0, Number(character.fateShards) || 0) + paid.fateShards, [SHARD_WEEK_FIELD]: shardWeek } : {}),
                ...(beastBoost ? { clanBeastBoost: beastBoost } : {}),
            };
            return {
                ok: true,
                // The tier rides in the receipt so the card can name it later (readMemberPayout).
                character: appendSettlementReceipt(credited, inspected.receipts, { requestId, fingerprint, value: { ...paid, tier: tier.id }, settledAt: input.now }),
                value: { name: row.name, score, tier: tier.id, ...paid },
                afterCommit: () => {
                    void recordEconomyTxn({ txnId: `${requestId}:ryo`, player: row.name, currency: 'ryo', delta: paid.ryo, source: 'clanobjective.reward' });
                    if (paid.fateShards) void recordEconomyTxn({ txnId: `${requestId}:fateShards`, player: row.name, currency: 'fateShards', delta: paid.fateShards, source: 'clanobjective.reward' });
                },
            };
        }));
        if (!result.ok) throw new Error(`Clan objective reward for ${row.name} is pending.`);
        members.push(result.value);
        if (row.name === input.caller) caller = { character: result.character as Record<string, unknown>, _saveVersion: result._saveVersion, payout: result.value };
    }
    return { members, ...(caller ? { caller } : {}) };
}

/**
 * Contributors, top score first, with the level the blade checks. Only eligible
 * members are scored (banned and ghost rows are filtered upstream), so this
 * ranking feeds both the blade and the Beast Host order.
 */
export function rankForBlade(scores: Array<{ slug: string; score: number }>, levels: ReadonlyMap<string, number>): Array<{ slug: string; level: number }> {
    return scores.filter((s) => s.score > 0 && levels.has(s.slug))
        .sort((a, b) => b.score - a.score || a.slug.localeCompare(b.slug))
        .map((s) => ({ slug: s.slug, level: levels.get(s.slug) ?? 0 }));
}

/** Clan XP, the clan-only boost, the blade and the System notice: once per won run. */
async function payClanPayoff(clan: string, runId: string, objectiveId: keyof typeof CLAN_OBJECTIVES, now: number, rival: string | undefined, ranked: Array<{ slug: string; level: number }>, beastTails: number): Promise<void> {
    const def = CLAN_OBJECTIVES[objectiveId];
    const key = clanRecordKey(clan);
    // A coast rematch decides an Avenge run's banner at its depots (api/coast/_rematch.ts), not here.
    const rematchDecides = def.payoff.kind === 'rival-banner' && await (await import('../coast/_rematch.js')).coastRematchDecidesBanner(runId);
    const granted = await withKvLock(key, async () => {
        const current = await kv.get<Record<string, unknown>>(key);
        if (!current) return false;
        const journal = Array.isArray(current[SETTLEMENT_JOURNAL]) ? current[SETTLEMENT_JOURNAL] as Array<{ runId?: unknown }> : [];
        if (journal.some((entry) => entry?.runId === runId)) return false;
        const notices = Array.isArray(current.notices) ? current.notices.filter((n): n is Record<string, unknown> => !!n && typeof n === 'object') : [];
        const notice = {
            id: `clan-objective:${runId}`, type: 'clan', title: `${def.name} complete`,
            body: rematchDecides
                ? 'The clan won its finale. Their banner is won or lost at the rematch depots.'
                : `The clan won its finale. ${def.payoffText}`, author: 'System', authorRole: 'System', createdAt: now, pinned: true,
        };
        // Claim New Ground raises the stored hall one tier, never past what the level allows.
        const hallTierPatch = def.payoff.kind === 'hall-tier'
            ? { hallTier: Math.min(hallTierIndex(current.level), storedHallTier(current) + 1) } : {};
        // Avenge the Clan hangs the rival's banner on the trophy wall (newest first, 12 kept).
        const trophies = Array.isArray(current.trophies) ? current.trophies as Array<Record<string, unknown>> : [];
        const trophyPatch = def.payoff.kind === 'rival-banner' && rival && !rematchDecides
            ? { trophies: [{ kind: 'rival-banner', clan: rival, runId, at: now }, ...trophies.filter((t) => t.runId !== runId)].slice(0, 12) } : {};
        // Forge a Legendary Blade makes the blade on its first win (and, for an
        // Iron Sovereigns banner clan, the second blade on its next win). After
        // that, a won objective passes each blade to the top eligible
        // contributor once its holder's week is up (one holder per week, ruling D3).
        const bladePatch = clanBladePayoffPatch(current, def.payoff.kind === 'clan-blade', String(current.name ?? clan), ranked, now);
        // Recover a Forbidden Scroll: four weeks of the clan jutsu, added to any time left.
        const jutsuPatch = def.payoff.kind === 'clan-jutsu' ? { clanJutsu: grantClanJutsu(current.clanJutsu, now) } : {};
        // Summoning Contract: four weeks of all four clan spirits, added to any time left.
        const spiritsPatch = def.payoff.kind === 'clan-spirits' ? { clanSpirits: grantClanSpirits(current.clanSpirits, now) } : {};
        // Seal a Tailed Beast: the beast the finale fought (its floor gives the
        // tails), bound for four weeks, with the Beast Hosts in ranking order.
        const beast = def.payoff.kind === 'beast-seal'
            ? tailedBeast(beastTails) ?? tailedBeastForClan(storedHallTier(current), clanBossWeekId(now)) : null;
        const beastPatch = beast ? { beastSeal: sealBeast(current.beastSeal, beast, ranked.map((r) => r.slug), now) } : {};
        const next = {
            ...current,
            ...hallTierPatch,
            ...trophyPatch,
            ...bladePatch,
            ...jutsuPatch,
            ...spiritsPatch,
            ...beastPatch,
            // The XP stamps the tier (Claim New Ground's raise when there is one).
            ...addClanXpServer(Number(current.xp) || 0, Number(current.level) || 1, CLAN_OBJECTIVE_CLAN_XP,
                'hallTier' in hallTierPatch ? hallTierPatch.hallTier : current.hallTier),
            [SETTLEMENT_JOURNAL]: [{ runId, objectiveId, at: now }, ...journal].slice(0, JOURNAL_LIMIT),
            notices: [notice, ...notices.filter((n) => n.id !== notice.id)]
                .sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || Number(b.createdAt ?? 0) - Number(a.createdAt ?? 0))
                .slice(0, 24),
        };
        if (!(await kv.compareSet(key, current, next))) throw new Error('clan-objective-payoff-conflict');
        return true;
    }, { failClosed: true });
    if (granted) { evictClanBladeCache(); evictClanJutsuCache(); evictBeastSealCache(); evictClanSpiritsCache(); }
    // The boost row is keyed by run, so writing it again on a retry is harmless.
    if (def.payoff.kind === 'clan-boost') {
        await grantClanBoost(clan, { runId, target: def.payoff.target, multiplier: def.payoff.multiplier, until: now + def.payoff.hours * 3_600_000 }, granted);
    }
    // The Catacombs pass is keyed by run in the same way.
    if (def.payoff.kind === 'catacombs-pass') {
        await grantCatacombsPass(clan, { runId, until: now + def.payoff.days * 86_400_000 }, granted);
    }
}
