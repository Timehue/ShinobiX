import { safeLogValue } from '../_safe-log.js';
import { extractSoloPveLegacyDeltas } from '../_legacy-pve.js';
import { recordCircuitCombatVictory } from '../dojo-circuit/_store.js';
import type { VercelRequest, VercelResponse } from '../_vercel.js';
import { randomInt } from 'node:crypto';
import { kv } from '../_storage.js';
import { safeName, cors } from '../_utils.js';
import { authedPlayerOrAdmin } from '../_auth.js';
import { enforceRateLimitKv } from '../_ratelimit.js';
import { aiFightReward, aiFightStatPointsForWin, AI_FIGHT_DAILY_COUNT_TTL_SECONDS, AI_FIGHT_HARD_CAP_PER_DAY, AI_FIGHT_SOFT_CAP_PER_DAY } from './_ai-fight-reward.js';
import { legacyEnabled, bumpLegacyStats, type LegacyStatDeltas } from '../_legacy-track.js';
import { mutatePlayerSave } from '../save/_mutate-player-save.js';
import { applyDerivedLevel, gainXp } from '../_xp-engine.js';
import { DAILY_COMBAT_STAT_CAP, computeCombatStatGrowth } from '../_stat-growth.js';
import { reserveCombatStatBudget } from '../pvp/_combat-stat-budget.js';
import { dailyStatBudgetReply } from '../_daily-stat-budget.js';
import { withKvLock } from '../_lock.js';
import { recordEconomyTxn } from '../_economy.js';
import {
    AI_FIGHT_TOKEN_TTL_SECONDS,
    aiFightTokenKey,
    cleanAiFightToken,
    validateAiFightRewardClaim,
    type AiFightToken,
} from './_ai-fight-token.js';
import { settleRaidAiToken } from './_generic-ai-fight-authority.js';
import { applyAiFightSecondaryRewards } from './_ai-fight-secondary.js';
import { recordExamAiDefeat } from '../exams/_pass.js';
import { GEAR_DROP_CHANCE_BP, rollGearDrop } from '../_gear-drops.js';
import { liveSchematicRoll, rollSchematicDrops } from '../_schematic-drops.js';
import { grantItemIds } from '../../shared/stacked-materials.js';
import { compareWriteSoloPveSession, readSoloPveSession } from '../solo-pve/_store.js';
import { isSoloPveSession } from '../solo-pve/_session.js';
import { applySoloPveUsageCosts, withSoloPveSettlementReceipt } from '../solo-pve/_settlement.js';
import { settleSoloPveTerminalUsage } from '../solo-pve/_usage-authority.js';
import { deductUsedItems } from '../pvp/claim-rewards.js';
import {
    aiFightPaysReward,
    aiFightPlayerItemsUsed,
    sessionIsSpar,
    sessionUsesContinuousVitals,
    resolveAiFightOutcome,
    type AiFightOutcome,
    type AiFightSession,
} from './_ai-fight-outcome.js';
import { applyPveOutcomeBodyOnce, markPveOutcomeSettled, readPveOutcomeMarker } from '../pve/_fight-outcome-settlement.js';
import { huntMissionByAiProfileId, huntMissionById } from './_mission-catalog.js';
import {
    applyMissionProgressEvent,
    cleanMissionProgressReceipt,
    missionProgressReceiptKey,
    savedAcceptedMissionIds,
    savedMissionProgress,
} from './_mission-progress-receipt.js';
import {
    APEX_RECEIPT_TTL_SECONDS,
    apexKillReceiptKey,
    apexClaimableWeeks,
    apexClaimedThisWeek,
    canTakeApex,
    isApexBeastForWeek,
    isoWeekKey,
} from './_apex-contract.js';
import { settleMissionOutpostRaid, settleRaidProgression, type RaidProgressionSettlement } from './_raid-progression.js';
import {
    aiFightDailyCounterKey,
    aiFightRedemptionFingerprint,
    aiFightSavedDailyCounts,
    commitAiFightRedemptionAuthority,
    inspectAiFightRedemptionAuthority,
    mirrorAiFightDailyCountMonotonic,
    reserveAiFightDailyOrdinal,
    type AiFightRedemption,
} from './_ai-fight-redemption-authority.js';
import {
    applyWorldAiDurableProgression,
    applyWorldAiFightSettlement,
    cleanWorldAiActivePointer,
    settleWorldAiChainStage,
    worldAiBountyWindow,
    worldAiActiveKey,
    worldAiBountyCooldownKey,
    worldHuntKillEvidenceId,
} from './_world-ai-fight.js';
import type { WorldAiFightContext } from '../../shared/world-ai-fight.js';
import { applyDungeonWardenSettlement } from '../dungeon/_ai-fight.js';
import { recordWorldCrisisDefense } from '../world-crisis/_state.js';
import { recordCoastGarrisonWin } from '../coast/_land.js';
import { recordCoastRematchWin } from '../coast/_rematch.js';
import { recordTideRunWin } from '../coast/_tide-run.js';
import { recordMerchantFight } from '../world/_merchant-run.js';
import { recordSmugglerFight } from '../world/_smuggler-run.js';
import { recordManhuntFight } from '../world/_manhunt.js';
import { recordInfilFight } from '../world/_infiltration.js';
import { recordMessengerFight } from '../world/_sealed-messenger.js';
import { recordHoldoutFight } from '../world/_bandit-holdout.js';
import { recordMasterFight } from '../world/_wandering-master.js';
import { recordWeeklyOpFight } from '../world/_weekly-operation.js';
import { recordCoastPatrolWin } from '../coast/_patrols.js';
import { creditClanObjective, type ClanObjectiveCredit } from '../clan/_objective-credit.js';
import { noteCoastJobActivity } from '../coast/_faction-jobs.js';

/** Garrison wins that fill clan objective bars per player per UTC day. */
const COAST_GARRISON_OBJECTIVE_WINS_PER_DAY = 10;
const HUNT_RECEIPT_TTL_SECONDS = 14 * 24 * 60 * 60;
const genericAiFightActiveKey = (playerName: string) => `ai-fight-active:${playerName}`;

// Settles ONE AI fight against its single-use token from /api/missions/ai-fight-start.
// The token seals opponentId, battleKind, the reward ceilings and (when the fight
// was resolved by the server engine) its runId; everything paid here is derived
// from that seal, never from the request body.
//
// TWO AUTHORITY TRACKS, chosen by whether the token carries a runId:
//
// Every accepted token carries `sessionRuntime: 'solo-pve'` and an exact
// `sessionId`. The stored session decides whether the player won, the vitals they
// survived with, and the hospital stay on defeat or forfeit. Tokens from the
// retired client-resolved/Tower tracks are rejected before any mutation.
//
// The reward amounts were never client-supplied on either track: the token carries
// baseXp/baseRyo (rewardSource 'server-save'), so validateAiFightRewardClaim
// ignores whatever the body says. AI-fight rewards affect PROGRESSION SPEED, not
// the PvP power ceiling, which is why the daily soft cap (the 90-day-curve
// concern) is the lever here — see feedback_balanced_pvp_design_pillar.
//
// The payout, the secondary rewards and the physical outcome all land in ONE
// mutatePlayerSave, so a win cannot bank its reward while losing the damage it
// cost. The field-raid/hunt/apex progress receipts are written after it,
// idempotent settlement pass. Durable mission proofs must finish before the
// retained token/active pointer is released, so a retry heals partial effects.

function worldHuntTargetWasCommitted(
    character: Record<string, unknown>,
    context: WorldAiFightContext | null,
    proofId: string,
): boolean {
    if (context?.kind !== 'hunt-target' || !context.missionId || !context.huntRunId) return false;
    const trails = character.serverHuntTrails;
    if (!trails || typeof trails !== 'object' || Array.isArray(trails)) return false;
    const trail = (trails as Record<string, unknown>)[context.missionId];
    if (!trail || typeof trail !== 'object' || Array.isArray(trail)) return false;
    const value = trail as Record<string, unknown>;
    return value.runId === context.huntRunId
        && value.targetDefeated === true
        && value.targetProofId === worldHuntKillEvidenceId(proofId);
}

function utcDateKey(): string {
    return new Date().toISOString().slice(0, 10);
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') return res.status(405).end();

    try {
        const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
        const playerName = safeName(String(body.playerName ?? ''));
        if (!playerName) return res.status(400).json({ error: 'Invalid player name.' });

        const identity = await authedPlayerOrAdmin(req, playerName);
        if (!identity) return res.status(401).json({ error: 'Authentication required.' });
        if (!identity.admin && identity.name !== playerName) {
            return res.status(403).json({ error: 'Can only report your own fights.' });
        }
        if (!identity.admin && !(await enforceRateLimitKv(req, res, 'report-ai-fight', 30, 60_000, identity.name))) return;

        const aiFightToken = cleanAiFightToken(body.aiFightToken ?? body.token);
        if (!aiFightToken) {
            return res.status(200).json({ ok: true, xp: 0, ryo: 0, capped: false, dailyCount: null, reason: 'missing-ai-fight-token' });
        }
        const tokenKey = aiFightTokenKey(playerName, aiFightToken);
        // Peek the token BEFORE the reward mutation consumes it: the hunt-kill
        // producer below matches its sealed opponentId against an accepted hunt,
        // and its sealed runId selects which authority track this report takes.
        const peeked = await kv.get<AiFightToken>(tokenKey).catch(() => null);
        const sealedOpponentId = typeof peeked?.opponentId === 'string' ? peeked.opponentId : '';
        const sealedSessionId = peeked?.sessionRuntime === 'solo-pve' && typeof peeked.sessionId === 'string'
            ? peeked.sessionId
            : '';
        const sealedBattleKind = peeked?.battleKind ?? 'practice';
        const sealedRaidTokenId = typeof peeked?.raidTokenId === 'string' ? peeked.raidTokenId : '';
        const sealedRaidMissionId = typeof peeked?.raidMissionId === 'string' ? peeked.raidMissionId : '';
        const sealedSector = Math.floor(Number(peeked?.sector));
        const sealedWorldContext: WorldAiFightContext | null = peeked?.worldContext ?? null;
        if (!sealedSessionId) {
            return res.status(409).json({ error: 'AI fight token has no standalone combat authority.', outcome: 'unknown' });
        }

        // ── Step 4: the SESSION decides, not the caller ──────────────────────
        // The mandatory Solo-PvE session is authoritative for both questions
        // that used to be taken on trust: did the player win, and what vitals did
        // they walk away with. The token/runtime checks above make a missing or
        // retired encounter shape a hard failure, never a client-trust fallback.
        const sealedSession: AiFightSession | null = await readSoloPveSession(sealedSessionId).catch(() => null);
        const outcome: AiFightOutcome = resolveAiFightOutcome(sealedSession);
        // Read the continuity off the SEALED session, not the request: an
        // open-world encounter was seeded from the player's real vitals, so its
        // leftovers are a genuine cost. A fresh-start session's are not.
        const continuousVitals = sessionUsesContinuousVitals(sealedSession);
        // A spar writes no physical consequence. The token's sealed battle kind
        // also answers it, so a practice session sealed before the encounter
        // carried its `spar` flag still settles as the spar it was. Read off the
        // peeked token itself, never `sealedBattleKind`'s 'practice' fallback,
        // so a token that could not be read is never mistaken for a spar.
        const spar = peeked?.battleKind === 'practice' || sessionIsSpar(sealedSession);
        const playerItemsUsed = aiFightPlayerItemsUsed(sealedSession);
        // A vanished session neither pays nor punishes — see _ai-fight-outcome.
        // 409 so the client's settle retry can pick it up if it was a slow read.
        if (outcome === 'unknown') {
            return res.status(409).json({ error: 'The sealed fight could not be verified.', outcome });
        }
        if (!isSoloPveSession(sealedSession)) {
            return res.status(409).json({ error: 'The sealed fight has no solo-PvE usage authority.', outcome });
        }
        const usage = await settleSoloPveTerminalUsage(sealedSession, playerName);
        if (!usage.ok) return res.status(usage.status).json({ error: usage.error, outcome });
        const settledUsageSession = usage.session;
        // Mission outpost victories only stamp the accepted contract. The
        // contract claim is their reward authority, not generic AI farming.
        // A land-contest garrison fight on the coast scores for the clan and
        // pays no purse (api/coast/_land.ts), so it cannot be farmed for ryo.
        // A rematch depot fight is the same: it takes a depot's mark and nothing more.
        const paysReward = aiFightPaysReward(outcome, sealedBattleKind) && !sealedRaidMissionId
            && sealedWorldContext?.kind !== 'coast-garrison' && sealedWorldContext?.kind !== 'coast-rematch'
            && sealedWorldContext?.kind !== 'tide-run'
            // A fight beside the merchant pays nothing itself: the run pays on arrival.
            && sealedWorldContext?.kind !== 'merchant-run'
            // Nor does a fight for the road on a smuggler's run: the delivery pays.
            && sealedWorldContext?.kind !== 'smuggler-run'
            // Nor does the fight with a hunted deserter: the catch pays.
            && sealedWorldContext?.kind !== 'manhunt'
            // Nor does the fight with a cellar sentry: the job pays.
            && sealedWorldContext?.kind !== 'infiltration'
            // Nor does a sealed messenger fight: the event pays when it ends.
            && sealedWorldContext?.kind !== 'messenger'
            // Nor does a fight at the captain's camp: the week's Operation pays.
            && sealedWorldContext?.kind !== 'weekly-op'
            // Nor does a fight at the bandit holdout: the holdout pays when it falls.
            && sealedWorldContext?.kind !== 'holdout'
            // Nor does a fight with the Wandering Master: beating him pays, once.
            && sealedWorldContext?.kind !== 'master';
        const requestedDailyDate = utcDateKey();
        let dailyCounterKey = aiFightDailyCounterKey(playerName, requestedDailyDate);
        // The upgrade gear piece this settle granted, for the result card. Reset
        // on every attempt, and unset on a replay (the pop-up still announces it).
        let grantedGearDropId = null as string | null;
        let grantedSchematics: string[] = [];
        // The fight's HP lands ONCE across this settle and the generic
        // pve-outcome path (the lapse reconciler, /api/pve/fight-outcome), which
        // writes it from the same session. Both used to, so a late second write
        // set HP back up to the fight's end value.
        const markedSettled = await readPveOutcomeMarker(settledUsageSession, playerName);
        let bodyWritten = false;
        const result = await mutatePlayerSave(playerName, async ({ character, record }) => {
            grantedGearDropId = null;
            grantedSchematics = [];
            bodyWritten = false;
            const redeemed = Array.isArray(character.redeemedAiFightRewards)
                ? (character.redeemedAiFightRewards as unknown[]).filter((entry): entry is { token: string; xp: number; ryo: number; capped: boolean; dailyCount: number; statPoints?: number } =>
                    !!entry && typeof entry === 'object' && typeof (entry as { token?: unknown }).token === 'string')
                : [];
            const tokenData = await kv.get<AiFightToken>(tokenKey);
            if (!tokenData) return { ok: false as const, status: 409, error: 'AI fight token is invalid or already spent.' };
            if ((tokenData.playerName ?? '').toLowerCase() !== playerName.toLowerCase()) {
                return { ok: false as const, status: 403, error: 'AI fight token does not belong to this player.' };
            }
            const claim = validateAiFightRewardClaim(tokenData, body.xp, body.ryo);
            if (!claim.ok) return { ok: false as const, status: 409, error: claim.reason };
            const now = Date.now();
            const fingerprint = aiFightRedemptionFingerprint({
                playerName,
                token: aiFightToken,
                tokenData,
                sessionId: settledUsageSession.sessionId,
                outcome,
                battleKind: sealedBattleKind,
                claim,
            });
            const prior = redeemed.find((entry) => entry.token === aiFightToken);
            // Do not allocate a daily ordinal for an unsafe pre-cutover token
            // that has no exact legacy save proof. Existing legacy receipts are
            // migrated below and new v1 tokens reserve against the old scalar.
            if (tokenData.redemptionAuthorityVersion !== 1 && !prior) {
                return { ok: false as const, status: 409, error: 'This pre-upgrade AI-fight token cannot be redeemed safely.' };
            }
            const dailyReservation = paysReward
                ? await reserveAiFightDailyOrdinal(kv, {
                    playerName,
                    token: aiFightToken,
                    mintedAt: tokenData.mintedAt,
                    requestedDate: requestedDailyDate,
                    minimumDailyCounts: aiFightSavedDailyCounts(character),
                    ttlSeconds: AI_FIGHT_DAILY_COUNT_TTL_SECONDS,
                })
                : null;
            const dailyDate = dailyReservation?.date ?? requestedDailyDate;
            dailyCounterKey = dailyReservation?.counterKey ?? aiFightDailyCounterKey(playerName, dailyDate);
            const authority = inspectAiFightRedemptionAuthority({
                character,
                token: aiFightToken,
                fingerprint,
                mintedAt: tokenData.mintedAt,
                now,
                date: dailyDate,
                paysReward,
                reservedDailyCount: dailyReservation?.dailyCount,
                tokenTtlSeconds: tokenData.ttlSeconds,
                extendedUntil: tokenData.extendedUntil,
            });
            if (!authority.ok) return authority;
            if (authority.replayed) {
                return { ok: true as const, character, value: { ...authority.redemption, replayed: true, settledAt: authority.settledAt }, write: false as const };
            }
            if (prior) {
                const migrated: AiFightRedemption = {
                    token: aiFightToken,
                    xp: Math.max(0, Math.floor(Number(prior.xp) || 0)),
                    ryo: Math.max(0, Math.floor(Number(prior.ryo) || 0)),
                    capped: prior.capped === true,
                    dailyCount: Math.max(0, Math.floor(Number(prior.dailyCount) || 0)),
                    statPoints: Math.max(0, Math.floor(Number(prior.statPoints) || 0)),
                };
                const migratedWorld = sealedWorldContext
                    ? applyWorldAiFightSettlement(character, sealedWorldContext, outcome, aiFightToken, now)
                    : character;
                const migratedProgression = sealedWorldContext
                    ? applyWorldAiDurableProgression(record, migratedWorld, sealedWorldContext, outcome)
                    : { character: migratedWorld };
                return {
                    ok: true as const,
                    character: commitAiFightRedemptionAuthority(migratedProgression.character, authority, migrated, { counterAlreadyCommitted: true }),
                    ...(migratedProgression.recordPatch ? { recordPatch: migratedProgression.recordPatch } : {}),
                    value: { ...migrated, replayed: true, settledAt: now },
                };
            }
            // The per-token redemption below is the exactly-once receipt. Item
            // deduction rides in this SAME save mutation as HP and payout, so a
            // retry cannot keep a spent consumable or deduct it twice.
            const companionCharacter = isSoloPveSession(settledUsageSession)
                ? applySoloPveUsageCosts(character, settledUsageSession)
                : Object.keys(playerItemsUsed).length > 0
                    ? deductUsedItems(character, playerItemsUsed)
                    : character;

            // Losses, draws, forfeits and practice wins skip rewards. Dungeon
            // wins also skip this ordinary purse because their run has a separate
            // settlement, but still receive the shared capped PvE stat growth.
            if (!paysReward) {
                const dungeonSettled = sealedBattleKind === 'dungeon'
                    ? applyDungeonWardenSettlement({
                        character: companionCharacter,
                        dungeonRunToken: tokenData.dungeonRunToken,
                        opponentId: tokenData.opponentId,
                        proofId: aiFightToken,
                        outcome,
                    })
                    : { ok: true as const, character: companionCharacter };
                if (!dungeonSettled.ok) {
                    return { ok: false as const, status: 409, error: dungeonSettled.error };
                }
                let noPurseCharacter = dungeonSettled.character;
                // An exam bout is a practice fight, so it pays nothing, but the
                // Chunin and Jonin exams read its defeat from `defeatedAiIds`.
                if (outcome === 'win' && sealedBattleKind === 'practice') {
                    noPurseCharacter = recordExamAiDefeat(noPurseCharacter, tokenData.opponentId, tokenData.opponentLevel);
                }
                let statPoints = 0;
                // Dungeon Warden wins use their own reward settlement, so they
                // skip the ordinary AI purse above. They still receive the same
                // small PvE stat growth as every other eligible PvE win.
                if (outcome === 'win' && sealedBattleKind === 'dungeon') {
                    const statBudget = await reserveCombatStatBudget(kv, {
                        playerName,
                        battleId: `ai-fight:${aiFightToken}`,
                        eventAt: tokenData.mintedAt,
                        requested: aiFightStatPointsForWin(playerName, aiFightToken),
                        cap: DAILY_COMBAT_STAT_CAP,
                    });
                    const earnedStatPoints = statBudget.points;
                    const growth = computeCombatStatGrowth(
                        (noPurseCharacter.stats ?? {}) as Record<string, number>,
                        Number(noPurseCharacter.level) || 1,
                        earnedStatPoints,
                        earnedStatPoints,
                    );
                    if (growth.spent > 0) {
                        const stats: Record<string, number> = { ...((noPurseCharacter.stats ?? {}) as Record<string, number>) };
                        for (const [key, value] of Object.entries(growth.allocated)) {
                            stats[key] = (Number(stats[key]) || 0) + (value ?? 0);
                        }
                        noPurseCharacter = applyDerivedLevel({
                            ...noPurseCharacter,
                            stats,
                            unspentStats: Math.max(0, Math.floor(Number(noPurseCharacter.unspentStats) || 0)) + growth.unspentGain,
                        }) as Record<string, unknown>;
                    }
                    statPoints = growth.spent;
                }
                const physical = applyPveOutcomeBodyOnce({
                    character: noPurseCharacter, session: settledUsageSession, playerName, now: Date.now(),
                    outcome, continuousVitals, spar, markedSettled,
                });
                bodyWritten = physical.bodyWritten;
                const settled = physical.character;
                const worldSettled = sealedWorldContext
                    ? applyWorldAiFightSettlement(settled, sealedWorldContext, outcome, aiFightToken, now)
                    : settled;
                const worldProgression = sealedWorldContext
                    ? applyWorldAiDurableProgression(record, worldSettled, sealedWorldContext, outcome)
                    : { character: worldSettled };
                const redemption: AiFightRedemption = { token: aiFightToken, xp: 0, ryo: 0, capped: false, dailyCount: 0, statPoints };
                const withLegacyReceipt = { ...worldProgression.character, redeemedAiFightRewards: [...redeemed.slice(-99), redemption] };
                return {
                    ok: true as const,
                    character: commitAiFightRedemptionAuthority(withLegacyReceipt, authority, redemption),
                    ...(worldProgression.recordPatch ? { recordPatch: worldProgression.recordPatch } : {}),
                    value: { ...redemption, replayed: false, settledAt: now },
                };
            }

            const dailyCount = authority.dailyCount;
            const reward = aiFightReward(claim.xp, claim.ryo, dailyCount);
            const leveled = gainXp(companionCharacter, reward.xp) as Record<string, unknown>;
            const statBudget = await reserveCombatStatBudget(kv, {
                playerName,
                battleId: `ai-fight:${aiFightToken}`,
                eventAt: tokenData.mintedAt,
                requested: aiFightStatPointsForWin(playerName, aiFightToken),
                cap: DAILY_COMBAT_STAT_CAP,
            });
            const earnedStatPoints = statBudget.points;
            const growth = computeCombatStatGrowth(
                (leveled.stats ?? {}) as Record<string, number>,
                Number(leveled.level) || 1,
                earnedStatPoints,
                earnedStatPoints,
            );
            let paid: Record<string, unknown> = { ...leveled, ryo: Number(leveled.ryo ?? 0) + reward.ryo };
            if (growth.spent > 0) {
                const stats: Record<string, number> = { ...((paid.stats ?? {}) as Record<string, number>) };
                for (const [key, value] of Object.entries(growth.allocated)) {
                    stats[key] = (Number(stats[key]) || 0) + (value ?? 0);
                }
                paid = applyDerivedLevel({
                    ...paid,
                    stats,
                    unspentStats: Math.max(0, Math.floor(Number(paid.unspentStats) || 0)) + growth.unspentGain,
                }) as Record<string, unknown>;
            }
            // Gear step drop: bosses 5 percent, ordinary fights 0.5 percent, and none
            // for mission or hunt fights or inside a dungeon run. A win whose rewards are
            // already reduced for the day (past the soft cap) rolls nothing, so grinding
            // past the cap cannot farm gear and the result card stays truthful.
            const worldKind = sealedWorldContext?.kind;
            const bossFight = worldKind === 'questbook-boss' || worldKind === 'story-reckoning';
            const noDrop = tokenData.battleKind === 'mission' || tokenData.battleKind === 'dungeon' || worldKind === 'hunt-target' || worldKind === 'hunt-pack';
            const gearDropId = dailyCount <= AI_FIGHT_HARD_CAP_PER_DAY && !reward.capped && (bossFight || !noDrop)
                ? rollGearDrop(paid, bossFight ? GEAR_DROP_CHANCE_BP.boss : GEAR_DROP_CHANCE_BP.normalFight)
                : null;
            grantedGearDropId = gearDropId && (tokenData.battleKind ?? 'practice') !== 'practice' ? gearDropId : null;
            // Schematic roll: the same gate as the step drop, and never from a practice fight.
            // The sealed opponent's level caps the tier, so weak opponents cannot be farmed for high tiers.
            grantedSchematics = dailyCount <= AI_FIGHT_HARD_CAP_PER_DAY && !reward.capped && (bossFight || !noDrop) && (tokenData.battleKind ?? 'practice') !== 'practice'
                ? rollSchematicDrops(paid.level, bossFight ? 'boss' : 'normalFight', liveSchematicRoll, { contentLevel: tokenData.opponentLevel })
                : [];
            const secondary = applyAiFightSecondaryRewards(
                paid,
                tokenData,
                dailyCount <= AI_FIGHT_HARD_CAP_PER_DAY,
                randomInt(100) < 15,
                gearDropId,
                dailyDate,
            );
            const rewarded = grantedSchematics.length ? grantItemIds(secondary, grantedSchematics) : secondary;
            // The surviving HP rides in the SAME mutation as the payout, so a win
            // can never bank the reward while losing the damage it cost (or the
            // other way round). The player actor comes only from the mandatory
            // sealed Solo-PvE session.
            const physical = applyPveOutcomeBodyOnce({
                character: rewarded, session: settledUsageSession, playerName, now: Date.now(),
                outcome, continuousVitals, spar, markedSettled,
            });
            bodyWritten = physical.bodyWritten;
            const physicallySettled = physical.character;
            const nextCharacter = sealedWorldContext
                ? applyWorldAiFightSettlement(physicallySettled, sealedWorldContext, outcome, aiFightToken, now)
                : physicallySettled;
            const worldProgression = sealedWorldContext
                ? applyWorldAiDurableProgression(record, nextCharacter, sealedWorldContext, outcome)
                : { character: nextCharacter };
            const redemption: AiFightRedemption = {
                token: aiFightToken,
                xp: reward.xp,
                ryo: reward.ryo,
                capped: reward.capped,
                dailyCount,
                statPoints: growth.spent,
            };
            const withLegacyReceipt = { ...worldProgression.character, redeemedAiFightRewards: [...redeemed.slice(-99), redemption] };
            const worldHunt = sealedWorldContext?.kind === 'hunt-target'
                && sealedWorldContext.missionId
                && worldHuntTargetWasCommitted(withLegacyReceipt, sealedWorldContext, aiFightToken)
                ? huntMissionById(sealedWorldContext.missionId)
                : undefined;
            const missionProgress = savedMissionProgress(record);
            return {
                ok: true as const,
                character: commitAiFightRedemptionAuthority(withLegacyReceipt, authority, redemption),
                ...(worldHunt || worldProgression.recordPatch ? {
                    recordPatch: {
                        ...(worldProgression.recordPatch ?? {}),
                        ...(worldHunt ? { missionProgress: { ...missionProgress, [worldHunt.id]: Math.max(1, Math.floor(Number(worldHunt.exploreCount) || 1)) } } : {}),
                    },
                } : {}),
                value: { ...redemption, replayed: false, settledAt: now },
            };
        });
        if (!result.ok) return res.status(result.status).json({ error: result.error });
        if (bodyWritten) await markPveOutcomeSettled(settledUsageSession, playerName, Date.now());
        const reward = result.value;
        const dailyCount = reward.dailyCount;
        if (paysReward && dailyCount > 0) {
            await mirrorAiFightDailyCountMonotonic(
                kv,
                dailyCounterKey,
                dailyCount,
                AI_FIGHT_DAILY_COUNT_TTL_SECONDS,
            );
        }
        // Faucet telemetry (2026-10 rebalance, I-19): the level-scaled AI purse
        // is the largest repeatable PvE ryo source. Committed, non-replayed
        // paying wins only; best-effort, and 'ai-fight.' is a high-frequency
        // prefix, so it updates the aggregates without flooding econ:txns.
        if (paysReward && !reward.replayed && reward.ryo > 0) {
            void recordEconomyTxn({ txnId: `ai-fight:${aiFightToken}`, player: playerName, currency: 'ryo', delta: reward.ryo, source: 'ai-fight.win' });
        }
        if (isSoloPveSession(settledUsageSession) && settledUsageSession.terminalEvidence) {
            try {
                const priorReceipt = settledUsageSession.terminalEvidence.receipt;
                if (settledUsageSession.settlementState === 'settled') {
                    if (priorReceipt?.kind !== 'ai-fight' || priorReceipt.id !== aiFightToken) {
                        throw new Error('ai-fight-session-settlement-conflict');
                    }
                } else {
                    const settled = withSoloPveSettlementReceipt(settledUsageSession, {
                        kind: 'ai-fight',
                        id: aiFightToken,
                        settledAt: Date.now(),
                        rewards: { outcome, xp: reward.xp, ryo: reward.ryo, replayed: reward.replayed },
                    });
                    if (!(await compareWriteSoloPveSession(settledUsageSession, settled))) {
                        const readback = await readSoloPveSession(settledUsageSession.sessionId);
                        if (!readback
                            || readback.settlementState !== 'settled'
                            || readback.terminalEvidence?.receipt?.kind !== 'ai-fight'
                            || readback.terminalEvidence.receipt.id !== aiFightToken) {
                            throw new Error('ai-fight-session-settlement-conflict');
                        }
                    }
                }
            } catch (sessionError) {
                // The save receipt above is the payout authority. Once it is
                // committed, a secondary session-projection conflict must not
                // turn a truthful paid response into a 500; a replay remains
                // exact from the non-evicting save manifest.
                console.error('[report-ai-fight] terminal session projection remains pending:', safeLogValue(sessionError));
            }
        }
        // Keep the spent token until its short TTL so a lost settle response can
        // replay the exact in-save receipt. The reward/usage mutation above is
        // already exactly-once; deleting this lookup made that durable replay
        // unreachable.

        let durableSideEffectError: unknown = null;
        // Coast patrol and garrison wins fill clan objective bars; sent back for the reward line.
        let clanObjectiveCredit: ClanObjectiveCredit | null = null;
        if (outcome === 'win' && !sealedRaidMissionId && settledUsageSession.terminalEvidence) {
            try {
                await recordCircuitCombatVictory(playerName, settledUsageSession.createdAt, settledUsageSession.terminalEvidence.finishedAt);
            } catch (error) {
                durableSideEffectError = error;
            }
        }

        // Legacy tracking (ENABLE_LEGACY): PvE kill credit follows the same
        // daily soft cap as the reward — grinding past it stops feeding Legacy
        // eligibility too. Style kills bucket by the save's declared specialty.
        if (paysReward && legacyEnabled() && dailyCount <= AI_FIGHT_SOFT_CAP_PER_DAY) {
            try {
                const char = result.character;
                const deltas: LegacyStatDeltas = { pveKills: 1, ...extractSoloPveLegacyDeltas(settledUsageSession) };
                const bootstrapCharacter = {
                    ...char,
                    // This payout already raised the save mirror. A brand-new
                    // Legacy row must seed from the pre-fight value, then apply
                    // the token receipt exactly once.
                    totalAiKills: Math.max(0, Math.floor(Number(char?.totalAiKills) || 0) - 1),
                };
                const delivered = await bumpLegacyStats(playerName, deltas, {
                    characterForBootstrap: bootstrapCharacter,
                    receiptId: `ai-fight:${playerName}:${aiFightToken}`,
                });
                if (!delivered) durableSideEffectError = new Error('legacy-ai-fight-delivery-pending');
            } catch (legacyErr) {
                console.error('[report-ai-fight] legacy tracking failed:', legacyErr);
                durableSideEffectError = durableSideEffectError ?? legacyErr;
            }
        }
        // ── Field-raid producer ───────────────────────────────────────────────
        // AI village raids now settle through THIS endpoint and its sealed
        // solo-PvE session. The older client path followed settlement with
        // report-raid, but it had neither a PvP battleId nor a raid-start token,
        // so claim-mission's receipt remained at 0 raids while the local board
        // showed the win. Stamp the proven raid from the same AI-fight token
        // whose sealed session supplied the WIN. The helper hashes the proof and
        // deduplicates it, so retries cannot count one fight twice.
        let fetchMissionsCredited: string[] = [];
        let raidProgression: RaidProgressionSettlement | null = null;
        let raidProgressionReplayed = false;
        let finalCharacter = result.character as Record<string, unknown>;
        let finalSaveVersion = result._saveVersion;
        try {
            if (outcome === 'win' && sealedBattleKind === 'raidAi' && sealedRaidTokenId && !sealedWorldContext) {
                const raidTokenRecord = await kv.get<Record<string, unknown>>(`raid-token:${playerName}:${sealedRaidTokenId}`);
                if (sealedRaidMissionId || raidTokenRecord?.source === 'field-mission-raid') {
                    const missionId = sealedRaidMissionId || String(raidTokenRecord?.missionId ?? '');
                    if (!raidTokenRecord
                        || raidTokenRecord.playerName !== playerName
                        || raidTokenRecord.aiFightToken !== aiFightToken
                        || raidTokenRecord.sessionId !== sealedSessionId
                        || raidTokenRecord.source !== 'field-mission-raid'
                        || raidTokenRecord.missionId !== missionId) {
                        throw new Error('mission-outpost-raid-token-binding-mismatch');
                    }
                    raidProgression = await settleMissionOutpostRaid({
                        playerName,
                        missionId,
                        missionRunId: String(raidTokenRecord.missionRunId ?? ''),
                        proofId: `ai-fight:${aiFightToken}`,
                        proofAt: Number(peeked?.mintedAt ?? 0),
                        sector: sealedSector,
                    });
                    fetchMissionsCredited = raidProgression.fetchMissionsCredited;
                } else {
                    const progression = await settleRaidProgression({
                        playerName,
                        proofId: `ai-fight:${aiFightToken}`,
                        proofAt: Number(peeked?.mintedAt ?? 0),
                        sector: sealedSector,
                    });
                    raidProgression = progression.settlement;
                    raidProgressionReplayed = progression.replayed;
                    fetchMissionsCredited = progression.settlement.fetchMissionsCredited;
                    finalCharacter = progression.character;
                    finalSaveVersion = progression._saveVersion;
                }
            }
        } catch (error) {
            durableSideEffectError = error;
        }
        // ── Hunt-kill producer ───────────────────────────────────────────────
        // A validated win against a hunt's beast (opponentId sealed at fight start)
        // stamps that accepted hunt's kill onto its progress receipt so claim-mission
        // can pay the Hunter contract. Gated on the hunt being ACCEPTED and its
        // tracking already done (applyMissionProgressEvent only flips huntKill once
        // exploreCount has reached target-1). Best-effort + idempotent (the sealed
        // token id dedups), and never fails the already-applied reward.
        if (paysReward && sealedOpponentId) {
            const hunt = sealedWorldContext?.kind === 'hunt-target'
                && sealedWorldContext.missionId
                && worldHuntTargetWasCommitted(result.character as Record<string, unknown>, sealedWorldContext, aiFightToken)
                ? huntMissionById(sealedWorldContext.missionId)
                : !sealedWorldContext ? huntMissionByAiProfileId(sealedOpponentId) : undefined;
            // acceptedMissionIds is a top-level save-record field, not a character
            // one — reading it off result.character always found nothing, so the
            // kill receipt was never stamped and no hunt could be claimed.
            const acceptedIds = savedAcceptedMissionIds(result.record as Record<string, unknown> | undefined);
            if (hunt && acceptedIds.includes(hunt.id)) {
                try {
                    const receiptKey = missionProgressReceiptKey(playerName, hunt.id);
                    await withKvLock(receiptKey, async () => {
                        const existing = cleanMissionProgressReceipt(await kv.get(receiptKey));
                        const next = applyMissionProgressEvent(existing, {
                            playerName, missionId: hunt.id, missionType: 'hunt', kind: 'hunt-kill',
                            exploreTarget: Math.floor(Number(hunt.exploreCount ?? 0)), raidTarget: 0,
                            evidenceId: worldHuntKillEvidenceId(aiFightToken),
                        });
                        await kv.set(receiptKey, next, { ex: HUNT_RECEIPT_TTL_SECONDS });
                    }, { failClosed: true });
                } catch (e) {
                    durableSideEffectError = durableSideEffectError ?? e;
                }
            }
        }
        // ── Apex-kill producer ───────────────────────────────────────────────
        // A Sunday victory can reach this handler on Monday. The server's
        // terminal evidence and sealed opponent determine which roster counts.
        if (paysReward && !sealedWorldContext && sealedOpponentId.startsWith('apex-ai-')) {
            try {
                const rc = result.character as Record<string, unknown> | undefined;
                const finishedAt = settledUsageSession.terminalEvidence?.finishedAt;
                const weekKey = finishedAt ? isoWeekKey(new Date(finishedAt)) : '';
                if (canTakeApex(rc) && apexClaimableWeeks(new Date()).includes(weekKey)
                    && !apexClaimedThisWeek(rc, weekKey) && isApexBeastForWeek(sealedOpponentId, weekKey)) {
                    await kv.set(apexKillReceiptKey(playerName, weekKey), { playerName, weekKey, apexAiId: sealedOpponentId, at: finishedAt }, { ex: APEX_RECEIPT_TTL_SECONDS });
                }
            } catch (e) {
                durableSideEffectError = durableSideEffectError ?? e;
            }
        }
        if (sealedWorldContext) {
            try {
                await settleWorldAiChainStage(playerName, sealedWorldContext, outcome, aiFightToken, kv, reward.replayed);
                if (sealedWorldContext.kind === 'world-crisis' && sealedWorldContext.crisisVillage && outcome === 'win') {
                    await recordWorldCrisisDefense({
                        playerName,
                        village: sealedWorldContext.crisisVillage,
                        sourceId: sealedWorldContext.sourceId,
                        proofId: aiFightToken,
                        outcome,
                    });
                }
                if (sealedWorldContext.kind === 'coast-garrison' && outcome === 'win') {
                    // One point for the clan's contest, counted once per fight token.
                    await recordCoastGarrisonWin({
                        playerName,
                        sector: sealedWorldContext.sector,
                        contestId: sealedWorldContext.sourceId,
                        proofId: aiFightToken,
                    });
                    // Clan objective bars: a garrison fight counts like a raid
                    // win, once per fight token and at most 10 a day. Never throws.
                    clanObjectiveCredit = await creditClanObjective({ player: playerName, activity: 'raidWin', eventId: `coast-garrison:${aiFightToken}`, dailyLimit: { key: 'coast-garrison', max: COAST_GARRISON_OBJECTIVE_WINS_PER_DAY } });
                    // Coast faction jobs: once per fight token. Never throws.
                    await noteCoastJobActivity(playerName, 'garrison', `coast-garrison:${aiFightToken}`);
                }
                if (sealedWorldContext.kind === 'coast-rematch' && outcome === 'win') {
                    // The depot's mark for the player's side, counted once per fight token.
                    await recordCoastRematchWin({ playerName, sourceId: sealedWorldContext.sourceId, proofId: aiFightToken });
                }
                if (sealedWorldContext.kind === 'tide-run' && outcome === 'win') {
                    // The chest moves for the player's side, counted once per fight token. Pays nothing.
                    await recordTideRunWin({ playerName, sourceId: sealedWorldContext.sourceId, proofId: aiFightToken });
                }
                if (sealedWorldContext.kind === 'merchant-run') {
                    // Win or lose, the merchant run hears of it once per fight token: a win beats
                    // a caravan guard or the bandits, anything else puts the fighter out for that stop.
                    await recordMerchantFight({ playerName, sourceId: sealedWorldContext.sourceId, proofId: aiFightToken, won: outcome === 'win' });
                }
                if (sealedWorldContext.kind === 'weekly-op') {
                    // A win puts a guard or the captain down; a loss costs the attempt. Once per fight token.
                    await recordWeeklyOpFight({ playerName, sourceId: sealedWorldContext.sourceId, proofId: aiFightToken, won: outcome === 'win' });
                }
                if (sealedWorldContext.kind === 'holdout') {
                    // Win or lose, the holdout hears of it once per fight token.
                    await recordHoldoutFight({ playerName, sourceId: sealedWorldContext.sourceId, proofId: aiFightToken, won: outcome === 'win' });
                }
                if (sealedWorldContext.kind === 'master') {
                    // Win or lose, his bout hears of it once per fight token, with the share of that fight's health he had left.
                    const { hp, maxHp } = settledUsageSession.enemy;
                    await recordMasterFight({ playerName, sourceId: sealedWorldContext.sourceId, proofId: aiFightToken, won: outcome === 'win', enemyShare: Number(hp) / Math.max(1, Number(maxHp)) });
                }
                if (sealedWorldContext.kind === 'messenger') {
                    await recordMessengerFight({ playerName, sourceId: sealedWorldContext.sourceId, proofId: aiFightToken, won: outcome === 'win' });
                }
                if (sealedWorldContext.kind === 'infiltration') {
                    // Win or lose, the job hears of it once per fight token: a win puts the sentry down, a loss ends the job.
                    await recordInfilFight({ playerName, sourceId: sealedWorldContext.sourceId, proofId: aiFightToken, won: outcome === 'win' });
                }
                if (sealedWorldContext.kind === 'manhunt') {
                    // Win or lose, the hunt hears of it once per fight token: a win is the catch, a loss lets him run.
                    await recordManhuntFight({ playerName, sourceId: sealedWorldContext.sourceId, proofId: aiFightToken, won: outcome === 'win' });
                }
                if (sealedWorldContext.kind === 'smuggler-run') {
                    // Win or lose, the smuggler's run hears of it once per fight token: a win keeps the load whole.
                    await recordSmugglerFight({ playerName, sourceId: sealedWorldContext.sourceId, proofId: aiFightToken, won: outcome === 'win' });
                }
                if (sealedWorldContext.kind === 'coast-patrol' && outcome === 'win') {
                    // Driven off for the day: the same patrol cannot be fought again until tomorrow.
                    await recordCoastPatrolWin(playerName, sealedWorldContext.sourceId);
                    // Clan objective bars: a patrol driven off counts as a hunt,
                    // once per fight token. Each patrol can only be beaten once a day.
                    clanObjectiveCredit = await creditClanObjective({ player: playerName, activity: 'hunt', eventId: `coast-patrol:${aiFightToken}` });
                    await noteCoastJobActivity(playerName, 'patrol', `coast-patrol:${aiFightToken}`);
                }
                if (sealedWorldContext.kind === 'bounty-hunter') {
                    const cooldownKey = worldAiBountyCooldownKey(playerName, sealedWorldContext.sourceId);
                    await withKvLock(cooldownKey, async () => {
                        const window = worldAiBountyWindow(reward.settledAt);
                        if (!window) return;
                        const prior = await kv.get<{ until: number; proofId: string }>(cooldownKey);
                        if (prior?.proofId === aiFightToken || Number(prior?.until) >= window.until) return;
                        await kv.set(cooldownKey, { until: window.until, proofId: aiFightToken }, { ex: window.ex });
                    }, { failClosed: true });
                }
            } catch (error) {
                durableSideEffectError = durableSideEffectError ?? error;
            }
        }
        if (!sealedWorldContext && sealedBattleKind === 'raidAi' && sealedRaidTokenId) {
            try {
                await settleRaidAiToken({
                    store: kv,
                    playerName,
                    raidTokenId: sealedRaidTokenId,
                    aiFightToken,
                    sessionId: sealedSessionId,
                    outcome,
                    ttlSeconds: AI_FIGHT_TOKEN_TTL_SECONDS,
                });
            } catch (error) {
                durableSideEffectError = durableSideEffectError ?? error;
            }
        }
        if (durableSideEffectError) {
            // Token + active pointer remain available, so the identical report
            // replay can heal every idempotent progress receipt after a crash.
            return res.status(503).json({
                error: 'AI encounter settlement is still finalizing. Retry with the same token.',
                outcome,
                retryable: true,
                ...(sealedWorldContext ? { worldContext: sealedWorldContext } : {}),
                ...(peeked?.encounter ? { encounter: peeked.encounter } : {}),
            });
        }

        const activeKey = sealedWorldContext ? worldAiActiveKey(playerName) : genericAiFightActiveKey(playerName);
        await withKvLock(activeKey, async () => {
            if (sealedWorldContext) {
                const active = cleanWorldAiActivePointer(await kv.get(activeKey));
                if (active?.token === aiFightToken) await kv.del(activeKey);
                return;
            }
            const active = await kv.get<{ token?: unknown }>(activeKey);
            if (active?.token === aiFightToken) await kv.del(activeKey);
        }, { failClosed: true });
        // `outcome` lets the client's result card state what actually happened
        // instead of assuming a win — a forfeit and a loss read differently.
        return res.status(200).json({
            ok: true,
            outcome,
            ...(isSoloPveSession(sealedSession) && sealedSession.terminalReason ? { terminalReason: sealedSession.terminalReason } : {}),
            xp: reward.xp,
            ryo: reward.ryo,
            statPoints: reward.statPoints,
            ...(outcome === 'win' ? await dailyStatBudgetReply(kv, playerName) : {}),
            capped: reward.capped,
            replayed: reward.replayed,
            dailyCount,
            fetchMissionsCredited,
            ...(grantedGearDropId ? { gearDrop: { itemId: grantedGearDropId } } : {}),
            ...(grantedSchematics.length ? { schematicDrops: grantedSchematics } : {}),
            ...(raidProgression ? { raidProgression: {
                fetchMissionsCredited: raidProgression.fetchMissionsCredited,
                missionsCompleted: raidProgression.missionsCompleted,
                xpAwarded: raidProgression.xpAwarded,
                bonusRyo: raidProgression.bonusRyo,
                bonusSeals: raidProgression.bonusSeals,
                territoryDamage: raidProgression.territoryDamage,
                sector: raidProgression.sector,
                replayed: raidProgressionReplayed,
            } } : {}),
            character: finalCharacter,
            _saveVersion: finalSaveVersion,
            ...(sealedBattleKind === 'dungeon' ? {
                dungeonRunToken: peeked?.dungeonRunToken ?? null,
                dungeonRun: finalCharacter.activeDungeonRun ?? null,
            } : {}),
            ...(sealedWorldContext ? { worldContext: sealedWorldContext } : {}),
            ...(peeked?.encounter ? { encounter: peeked.encounter } : {}),
            ...(clanObjectiveCredit ? { clanObjectiveCredit } : {}),
        });
    } catch (err) {
        console.error('[missions/report-ai-fight]', safeLogValue(err));
        return res.status(500).json({ error: 'Internal server error.' });
    }
}
