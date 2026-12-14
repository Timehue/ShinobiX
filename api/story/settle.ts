import { creditElderWins } from '../../shared/elder-elections.js';
import { safeLogValue } from '../_safe-log.js';
import { recordStoryKageDefection } from '../_npc-village-leaders.js';
import type { VercelRequest, VercelResponse } from '../_vercel.js';
import { kv } from '../_storage.js';
import { authedPlayerOrAdmin } from '../_auth.js';
import { enforceRateLimitKv } from '../_ratelimit.js';
import { cors, safeName } from '../_utils.js';
import { withKvLock } from '../_lock.js';
import { mutatePlayerSave } from '../save/_mutate-player-save.js';
import { recordEconomySaveDeltas } from '../_economy.js';
import { readSoloPveSession, writeSoloPveSession } from '../solo-pve/_store.js';
import { applySoloPveUsageCosts, withSoloPveSettlementReceipt } from '../solo-pve/_settlement.js';
import { applyAcademySparSettlement, applyStoryBossSettlement } from './_settle.js';
import { sessionSeededVitals, vitalLostSinceSeal } from '../missions/_ai-fight-outcome.js';
import { markPveOutcomeSettled, pveOutcomeBodyWritten, readPveOutcomeMarker, stampPveOutcomeBody } from '../pve/_fight-outcome-settlement.js';
import type { SoloPveSession } from '../solo-pve/_session.js';
import { bumpLegacyStats, legacyEnabled } from '../_legacy-track.js';
import { extractSoloPveLegacyDeltas } from '../_legacy-pve.js';
import type { StorySettlementDelivery } from '../../shared/story-settlement-presentation.js';
import { validateCompletedAcademySparSession } from './_academy-spar.js';
import {
    settleStoryCombatBinding,
    storyCombatBindingKey,
    storySessionSurvivingHp,
    validateCompletedStoryCombatSession,
    STORY_COMBAT_SESSION_TTL_SECONDS,
    type StoryCombatBinding,
} from './_authoritative-story-combat.js';

type StoryRedemption = {
    token: string;
    progress: number;
    xp: number;
    ryo: number;
    auraDust: number;
    finale: boolean;
    statPoints?: number;
    title?: string;
    chronicleCards?: string[];
};

/**
 * The HP the story settlement builds its +25 on, for a WON boss fight.
 *
 * The fight's own HP is written at most once, against the shared pve-outcome
 * receipt (api/pve/_fight-outcome-settlement.ts), the same body the client's
 * outcome report and a later fight's start (api/pve/_held-fights.ts) write.
 * When one of them already wrote it, the save's HP IS the fight's result, and
 * the 25 is added to that: it is this settlement's reward, not part of the
 * fight. Otherwise it is the HP the fight left, less whatever the save has lost
 * since the fight was sealed (missions/_ai-fight-outcome.ts
 * `vitalLostSinceSeal`), so a settle held back until after a fight elsewhere
 * cannot set HP back up over that fight's cost. Both orders end on the same HP.
 */
function storyBossSurvivingHp(character: Record<string, unknown>, session: SoloPveSession, playerName: string, bodyWritten: boolean): number {
    if (bodyWritten) return typeof character.hp === 'number' ? character.hp : Number(character.maxHp) || 0;
    const surviving = storySessionSurvivingHp(session, playerName);
    const lost = vitalLostSinceSeal(character, 'hp', sessionSeededVitals(session));
    return lost > 0 ? Math.max(1, surviving - lost) : surviving;
}

function cleanRunId(raw: unknown): string {
    const runId = typeof raw === 'string' ? raw.trim().slice(0, 96) : '';
    return /^[A-Za-z0-9:_-]{8,96}$/.test(runId) ? runId : '';
}

/* Settle a completed server-owned story boss or Academy spar. The request
 * carries identity, run id, and lane only; the solo-PvE session proves the win,
 * surviving HP, item use, companion use, and bound opponent. */
export default async function handler(req: VercelRequest, res: VercelResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') return res.status(405).end();
    try {
        const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body ?? {});
        const playerName = safeName(String(body.playerName ?? ''));
        const runId = cleanRunId(body.runId);
        const kind = body.kind === 'academySparring' ? 'academySparring' : body.kind === 'storyBoss' ? 'storyBoss' : '';
        if (!playerName || !runId || !kind) {
            return res.status(400).json({ error: 'Player name, run id, and story battle kind are required.' });
        }
        const identity = await authedPlayerOrAdmin(req, playerName);
        if (!identity) return res.status(401).json({ error: 'Authentication required.' });
        if (!identity.admin && identity.name !== playerName) {
            return res.status(403).json({ error: 'Can only settle your own story battle.' });
        }
        if (!identity.admin && !(await enforceRateLimitKv(req, res, 'story-settle', 12, 60_000, identity.name))) return;

        const outcome = await settleSealedStoryRun({
            runId,
            playerName,
            isSpar: kind === 'academySparring',
        });
        if (!outcome.ok) return res.status(outcome.status).json({
            error: outcome.error,
            ...('settlement' in outcome ? { rewardCommitted: true, settlement: outcome.settlement } : {}),
        });
        return res.status(200).json({
            ok: true,
            ...outcome.value,
            character: outcome.character,
            _saveVersion: outcome._saveVersion,
        });
    } catch (err) {
        console.error('[story/settle]', safeLogValue(err));
        return res.status(500).json({ error: 'Internal server error.' });
    }
}

async function settleSealedStoryRun(params: { runId: string; playerName: string; isSpar: boolean }) {
    const { runId, playerName, isSpar } = params;
    const bindingKey = storyCombatBindingKey(runId);
    return withKvLock(bindingKey, async () => {
        const binding = await kv.get<StoryCombatBinding>(bindingKey);
        const session = await readSoloPveSession(runId);
        // A won boss fight's HP lands once across this settle, the client's
        // outcome report and a later fight's start (see storyBossSurvivingHp).
        const markedSettled = !isSpar && session ? await readPveOutcomeMarker(session, playerName) : false;
        let bodyWritten = false;
        const result = await mutatePlayerSave(playerName, async ({ character }) => {
            bodyWritten = false;
            const redeemed = Array.isArray(character.redeemedStoryBattles)
                ? (character.redeemedStoryBattles as unknown[]).filter((entry): entry is StoryRedemption => (
                    !!entry && typeof entry === 'object' && typeof (entry as StoryRedemption).token === 'string'
                ))
                : [];
            const redemptionKey = `run:${runId}`;
            const prior = redeemed.find((entry) => entry.token === redemptionKey);
            if (prior) return {
                ok: true as const,
                character,
                value: { ...prior, replayed: true },
                write: false,
            };

            const validation = isSpar
                ? validateCompletedAcademySparSession({ binding, session, playerName, character })
                : validateCompletedStoryCombatSession({ binding, session, playerName, character });
            if (!validation.ok) {
                const label = isSpar ? 'Sparring match' : 'Story battle';
                return { ok: false as const, status: 409, error: `${label} could not be verified (${validation.reason}).` };
            }

            const chargedCharacter = applySoloPveUsageCosts(character, session!);
            const fightBodyWritten = !isSpar && (markedSettled || pveOutcomeBodyWritten(chargedCharacter, session!, playerName));
            const settled = isSpar
                ? applyAcademySparSettlement(chargedCharacter, { opponentId: validation.binding.opponentId })
                : applyStoryBossSettlement(
                    chargedCharacter,
                    { opponentId: validation.binding.opponentId },
                    storyBossSurvivingHp(chargedCharacter, session!, playerName, fightBodyWritten),
                );
            if (!settled.ok) return settled;
            bodyWritten = !isSpar && !fightBodyWritten;
            const redemption: StoryRedemption = {
                token: redemptionKey,
                progress: settled.progress,
                xp: settled.xp,
                statPoints: settled.statPoints,
                ryo: settled.ryo,
                auraDust: settled.auraDust,
                finale: settled.finale,
                ...(settled.chronicleCards?.length ? { chronicleCards: settled.chronicleCards } : {}),
                ...(settled.title ? { title: settled.title } : {}),
            };
            // A body this settle wrote stamps the shared receipt, so the
            // outcome report and a later fight's start replay instead of
            // writing the fight's HP a second time.
            const rewarded = isSpar ? settled.character : creditElderWins(settled.character, 0, 1);
            return {
                ok: true as const,
                character: {
                    ...(bodyWritten ? stampPveOutcomeBody(rewarded, session!, playerName, Date.now()) : rewarded),
                    redeemedStoryBattles: [...redeemed.slice(-19), redemption],
                },
                value: { ...redemption, replayed: false },
                // Economy telemetry (I-19): the ryo and Aura Dust this settle
                // paid. A replay returns above and commits nothing.
                afterCommit: (committed) => {
                    if (isSpar) void recordEconomySaveDeltas({ txnBase: `academy.spar:${playerName}:${runId}`, player: playerName, source: 'academy.spar', before: character, after: committed.character });
                    else void recordEconomySaveDeltas({ txnBase: `story.boss:${playerName}:${runId}`, player: playerName, source: 'story.boss', before: character, after: committed.character });
                },
            };
        });

        if (!result.ok) return result;
        if (bodyWritten) await markPveOutcomeSettled(session!, playerName, Date.now());
        const delivery: StorySettlementDelivery = {
            battle: 'confirmed', personalReward: 'committed', combatRecord: 'unavailable',
            legacyRecord: isSpar || !legacyEnabled() ? 'not-applicable' : 'unavailable',
        };
        // Keep the established failure/retry contract while returning the reward
        // already committed to this authenticated owner's save. Unknown record
        // status is not evidence of either success or a pending delivery.
        const partial = (error: string) => ({
            ok: false as const, status: 503, error,
            settlement: { ok: true, ...result.value, character: result.character, _saveVersion: result._saveVersion, delivery },
        });
        // Finalize both authority records after the save mutation. On a retry,
        // the redemption row above prevents rewards and costs from being applied
        // twice and this block repairs an interrupted metadata write.
        try {
            if (binding && session && binding.playerName === playerName && session.ownerSlug === playerName) {
                if (session.settlementState !== 'settled') {
                    await writeSoloPveSession(withSoloPveSettlementReceipt(session, {
                        kind: isSpar ? 'academy-spar' : 'story-boss',
                        id: runId,
                        settledAt: Date.now(),
                        rewards: {
                            progress: Number(result.value.progress) || 0,
                            statPoints: Number(result.value.statPoints) || 0,
                            ryo: Number(result.value.ryo) || 0,
                            auraDust: Number(result.value.auraDust) || 0,
                            finale: result.value.finale === true,
                        },
                    }));
                }
                if (!binding.settledAt && binding.status === 'active') {
                    await kv.set(
                        bindingKey,
                        settleStoryCombatBinding(binding),
                        { ex: STORY_COMBAT_SESSION_TTL_SECONDS },
                    );
                }
                delivery.combatRecord = 'confirmed';
            }
        } catch (err) {
            console.error('[story/settle] record verification', safeLogValue(err));
            return partial('Story reward committed; associated combat record status is unavailable. Retry to verify.');
        }
        // A story first-clear is a witnessed deed for Legacy purposes. The
        // run-scoped receipt makes retries exact-once. The redemption remains
        // replayable until this sidecar confirms, so an outage cannot silently
        // discard the witnessed deed after paying the story reward.
        if (!isSpar) {
            const delivered = await bumpLegacyStats(
                playerName,
                { firstClears: 1, bossContribution: 1, ...(session ? extractSoloPveLegacyDeltas(session) : {}) },
                {
                    characterForBootstrap: result.character,
                    receiptId: `story:${runId}`,
                    durableReceipt: true,
                },
            );
            if (!delivered) {
                delivery.legacyRecord = 'pending';
                return partial('Story reward committed; Legacy record delivery is pending. Retry to reconcile.');
            }
            if (delivery.legacyRecord !== 'not-applicable') delivery.legacyRecord = 'confirmed';
        }
        // Owner, 2026-11-08: the first time any player beats their village's
        // story Kage, that Kage defects to Cinderhold and takes a seat there.
        // Best-effort and idempotent; it never changes this player's reward.
        if (!isSpar && result.value.finale === true && binding?.village) {
            await recordStoryKageDefection(binding.village, playerName)
                .then((seat) => { if (seat) console.log(`[story/settle] ${seat.name} defected to Cinderhold as ${seat.seat}.`); })
                .catch((err) => console.error('[story/settle] Cinderhold defection', safeLogValue(err)));
        }
        return { ...result, value: { ...result.value, delivery } };
    }, { failClosed: true });
}
