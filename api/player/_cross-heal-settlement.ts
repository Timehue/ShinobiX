import { kv } from '../_storage.js';
import { hospitalDischargeRestoresHpOnly } from '../_release-flags.js';
import { dischargeJourneyAdmission } from '../../shared/first-pact-recovery.js';
import { mutatePlayerSaves, PlayerSavesPartialCommitError, type PlayerSavesSide } from '../save/_mutate-player-save.js';
import { retryOnSaveVersionConflict } from '../save/_projected-write.js';
import {
    beginDurableSettlement,
    cancelDurableSettlement,
    completeDurableSettlement,
    settlementFingerprint,
    settlementTransactionId,
    updateDurableSettlement,
} from '../_durable-settlement.js';
import { appendSettlementReceipt, inspectSettlementReceipt, ownReceiptValue } from '../_settlement-receipts.js';
import { healerHealXpBonusPct, HEALER_WORLDWIDE_RANK, professionRankForXp } from '../missions/_progress.js';
import { masteryBonus, masteryHasCapstone } from '../_profession-mastery.js';
import { healerBaseHealXp } from './_healer-heal-xp.js';
import { onlineStore } from '../_realtime/online-store.js';
import { legacyActivityCommit } from '../_legacy-activity-commit.js';

export type CrossHealCore = {
    xpGained: number;
    raidAssist: boolean;
    chakraCost: number;
    targetHospitalized: boolean;
};

export type CrossHealResult = CrossHealCore & {
    professionXp: number;
    professionRank: number;
    _saveVersion: number;
};

// Healer assist synergy: +50% XP for healing a target who was hospitalized
// within the last 10 minutes (recent-fight proxy — players are hospitalized
// from PvP losses, so a fresh hospitalization means combat assist).
const HEALER_RAID_ASSIST_WINDOW_MS = 10 * 60 * 1000;
const HEALER_RAID_ASSIST_MULT = 1.5;
const HOSPITAL_DURATION_MS = 60_000;

/** Calculate the existing healer rates against a specific pair of character snapshots. */
export function crossHealTerms(healerChar: Record<string, unknown>, targetChar: Record<string, unknown>): CrossHealCore {
    const healerRank = professionRankForXp('healer', Number(healerChar.professionXp ?? 0));
    // Compute XP from % HP restored. HP is restored to full, so the base is
    // (1 - currentHp/maxHp) * 100, capped at 100, then doubled by
    // HEALER_HEAL_XP_MULT (2026-10 rebalance #37, ./_healer-heal-xp.ts).
    const curHp = Number(targetChar.hp ?? 0);
    const maxHp = Number(targetChar.maxHp ?? 1);
    const pctHealed = maxHp > 0 ? Math.max(0, Math.min(1, 1 - curHp / maxHp)) : 0;
    let xpGained = healerBaseHealXp(pctHealed);

    // Rank-scaled heal XP bonus: r2=+5%, r3=+10%, …, r10=+50%. Applied
    // BEFORE the raid-assist multiplier so the two perks stack cleanly.
    const xpBonusPct = healerHealXpBonusPct(healerRank);
    if (xpBonusPct > 0) {
        xpGained = Math.floor(xpGained * (1 + xpBonusPct / 100));
    }
    // Mastery (Diligent Care / Wandering Medic): extra heal XP, faster progression.
    const healXpMasteryPct = masteryBonus('healer', healerChar.masterySpec, 'healXpPct');
    if (healXpMasteryPct > 0) {
        xpGained = Math.floor(xpGained * (1 + healXpMasteryPct / 100));
    }

    // Healer raid-assist synergy: +50% XP if the target was hospitalized
    // within the last 10 minutes (proxy for "fresh from a fight").
    // Prefer the directly-stamped hospitalizedAt timestamp (added by the
    // save endpoint when a player flips into hospitalization); fall back
    // to reconstructing it from hospitalizedUntil for older saves that
    // pre-date the dedicated stamp.
    const hospitalizedAtStamp = Number(targetChar.hospitalizedAt ?? 0);
    const hospitalizedUntilTs = Number(targetChar.hospitalizedUntil ?? 0);
    const hospitalizedAt = hospitalizedAtStamp > 0
        ? hospitalizedAtStamp
        : (hospitalizedUntilTs ? hospitalizedUntilTs - HOSPITAL_DURATION_MS : 0);
    const raidAssist = hospitalizedAt > 0 && (Date.now() - hospitalizedAt) < HEALER_RAID_ASSIST_WINDOW_MS;
    if (raidAssist) {
        xpGained = Math.floor(xpGained * HEALER_RAID_ASSIST_MULT);
    }

    // Conduit and Conservation reduce the cost of the HP actually restored.
    const amountToHeal = Math.max(0, maxHp - curHp);
    const chakraRate = masteryHasCapstone('healer', healerChar.masterySpec, 'chakra-conduit') ? 0.10 : 0.25;
    // Mastery (Conservation): trims the chakra cost of healing so a prolific
    // Healer can sustain more heals before resting. PvE/utility only.
    const chakraCostPct = Math.min(80, masteryBonus('healer', healerChar.masterySpec, 'healChakraCostPct'));
    const chakraCost = Math.ceil(amountToHeal * chakraRate * (1 - chakraCostPct / 100));
    return { xpGained, raidAssist, chakraCost, targetHospitalized: targetChar.hospitalized === true };
}

export class CrossHealSettlementError extends Error {
    constructor(public readonly status: number, message: string, public readonly details: Record<string, unknown> = {}) {
        super(message);
        this.name = 'CrossHealSettlementError';
    }
}

const HEAL_REFUNDED_MESSAGE = 'The patient’s hospital stay changed before the heal arrived. The heal was cancelled and your chakra was returned.';
const healRefunded = () => new CrossHealSettlementError(409, HEAL_REFUNDED_MESSAGE, { refunded: true });

/**
 * The healer with a paid but undeliverable heal undone: the chakra and XP its
 * own receipt recorded, taken back as deltas so anything earned since is kept.
 * Null when the receipt does not hold whole amounts.
 */
function healerAfterRefund(
    healer: Record<string, unknown>,
    paid: Pick<CrossHealCore, 'chakraCost' | 'xpGained'>,
): Record<string, unknown> | null {
    const cost = Number(paid.chakraCost);
    const xp = Number(paid.xpGained);
    if (!Number.isSafeInteger(cost) || cost < 0 || !Number.isSafeInteger(xp) || xp < 0) return null;
    const have = Number(healer.chakra ?? 0);
    const pool = Number(healer.maxChakra);
    // The pool may have refilled since the payment. Never return chakra past it.
    const chakra = Number.isFinite(pool) && pool > 0 ? Math.max(have, Math.min(pool, have + cost)) : have + cost;
    // Choosing another profession already reset this XP.
    if (healer.profession !== 'healer') return { ...healer, chakra };
    const professionXp = Math.max(0, Number(healer.professionXp ?? 0) - xp);
    return { ...healer, chakra, professionXp, professionRank: professionRankForXp('healer', professionXp) };
}

export function crossHealTransaction(requestId: string, actorName: string, targetName: string) {
    return {
        transactionId: settlementTransactionId('healer-cross-heal', requestId),
        fingerprint: settlementFingerprint({ operation: 'healer-cross-heal', actorName, targetName }),
    };
}

/**
 * Receipt-backed two-save settlement. The healer debit/XP write is the source
 * side and the target restoration is the recipient side. A retry resumes from
 * whichever receipt exists, so neither a process stop nor a lost response can
 * double-charge chakra, double-award XP, or strand an already-paid heal.
 */
export async function settleCrossPlayerHeal(options: {
    requestId: string;
    actorName: string;
    targetName: string;
    core?: CrossHealCore;
    /** Prevent the preflight for one stay from discharging a later admission. */
    admissionAt?: number;
}): Promise<{ result: CrossHealResult; replayed: boolean; appliedToTarget: boolean }> {
    const { transactionId, fingerprint } = crossHealTransaction(options.requestId, options.actorName, options.targetName);
    const healerKey = `save:${options.actorName}`;
    const targetKey = `save:${options.targetName}`;
    const refreshResult = async (result: CrossHealResult): Promise<CrossHealResult> => {
        const latest = await kv.get<Record<string, unknown>>(healerKey);
        const latestChar = latest?.character as Record<string, unknown> | undefined;
        return {
            ...result,
            professionXp: Number(latestChar?.professionXp ?? result.professionXp),
            professionRank: Number(latestChar?.professionRank ?? result.professionRank),
            _saveVersion: Number(latest?._saveVersion ?? result._saveVersion),
        };
    };
    const amount = Math.max(0, Math.floor(Number(options.core?.chakraCost ?? 0)));
    const input = {
        transactionId,
        idempotencyKey: options.requestId,
        operationType: 'healer-cross-heal',
        fingerprint,
        actorIds: [options.actorName, options.targetName],
        resource: 'chakra',
        amount,
        meta: { actorName: options.actorName, targetName: options.targetName },
    };
    const started = await beginDurableSettlement(input, { kv });
    if (started.status === 'conflict') throw new CrossHealSettlementError(409, 'That heal request ID is already bound to another action.');
    if (started.record.state === 'completed' && started.record.result) {
        return { result: await refreshResult(started.record.result as CrossHealResult), replayed: true, appliedToTarget: false };
    }
    // Written only after the refund is in the healer's save.
    if (started.record.state === 'refunded') throw healRefunded();

    type Settled =
        | { replay: CrossHealResult }
        | { refunded: true }
        | { core: Omit<CrossHealResult, '_saveVersion'>; replayed: boolean };
    // Both saves are locked (one sorted order, fail-closed) and must exist
    // before either is written. The healer write commits first; each side's
    // receipt rides in its own write, so a retry resumes from whichever exists.
    let mutationObserved = false;
    let settled: Awaited<ReturnType<typeof mutatePlayerSaves<Settled>>>;
    try {
        settled = await retryOnSaveVersionConflict(() => mutatePlayerSaves<Settled>([options.actorName, options.targetName], async (sides) => {
            mutationObserved = false;
            const current = await beginDurableSettlement(input, { kv });
            if (current.status === 'conflict') throw new CrossHealSettlementError(409, 'That heal request ID is already bound to another action.');
            const healer = sides[options.actorName]!.character;
            const target = sides[options.targetName]!.character;
            // The save writer wants its sides keyed by player name. Build that map from
            // pairs, so no property is ever written under a caller-supplied name.
            const sidesByName = (healerSide: PlayerSavesSide, targetSide: PlayerSavesSide): Record<string, PlayerSavesSide> =>
                Object.fromEntries([[options.actorName, healerSide], [options.targetName, targetSide]]);
            const untouchedHealer: PlayerSavesSide = { write: false, character: healer };
            const untouchedTarget: PlayerSavesSide = { write: false, character: target };
            if (current.record.state === 'completed' && current.record.result) {
                return { ok: true, value: { replay: current.record.result as CrossHealResult }, sides: sidesByName(untouchedHealer, untouchedTarget) };
            }
            if (current.record.state === 'refunded') {
                return { ok: true, value: { refunded: true }, sides: sidesByName(untouchedHealer, untouchedTarget) };
            }

            const healerReceipt = inspectSettlementReceipt(healer, transactionId, fingerprint);
            const targetReceipt = inspectSettlementReceipt(target, transactionId, fingerprint);
            if (healerReceipt.status === 'conflict' || healerReceipt.status === 'invalid'
                || targetReceipt.status === 'conflict' || targetReceipt.status === 'invalid') {
                await updateDurableSettlement(transactionId, {
                    state: 'reconciliation-required',
                    failureReason: 'Conflicting cross-heal receipt.',
                }, { kv }).catch(() => undefined);
                throw new CrossHealSettlementError(409, 'This heal has a conflicting settlement receipt.');
            }
            if (healerReceipt.status === 'fresh' && targetReceipt.status === 'replay') {
                await updateDurableSettlement(transactionId, {
                    state: 'reconciliation-required',
                    failureReason: 'Target heal exists without healer debit.',
                }, { kv }).catch(() => undefined);
                throw new CrossHealSettlementError(409, 'This heal requires settlement reconciliation.');
            }

            mutationObserved = healerReceipt.status === 'replay' || targetReceipt.status === 'replay';
            let coreResult: Omit<CrossHealResult, '_saveVersion'>;
            let healerSide: PlayerSavesSide = untouchedHealer;
            if (healerReceipt.status === 'fresh') {
                if (!options.core) {
                    throw new CrossHealSettlementError(409, 'This heal has no recoverable source receipt.');
                }
                if (healer.profession !== 'healer') {
                    await cancelDurableSettlement(transactionId, { status: 403, error: 'Only Healers can heal other players.' }, { kv }).catch(() => undefined);
                    throw new CrossHealSettlementError(403, 'Only Healers can heal other players.');
                }
                if (healer.village !== target.village) {
                    await cancelDurableSettlement(transactionId, { status: 403, error: 'Healer and target must be in the same village.' }, { kv }).catch(() => undefined);
                    throw new CrossHealSettlementError(403, 'Healer and target must be in the same village.');
                }
                // Both saves now include their idle recovery. A changed admission
                // or a newly started fight must never turn into a different heal.
                const hospital = target.hospitalized === true;
                const fieldEligible = Number(target.hp ?? 0) < Number(target.maxHp ?? 0)
                    && (professionRankForXp('healer', Number(healer.professionXp ?? 0)) >= HEALER_WORLDWIDE_RANK
                        || masteryHasCapstone('healer', healer.masterySpec, 'village-lifeline'));
                const sameStay = options.admissionAt === undefined || options.admissionAt === Number(target.hospitalizedAt ?? 0);
                const targetStillEligible = options.core.targetHospitalized === hospital
                    && !onlineStore.get(options.targetName)?.inBattle
                    && (hospital ? sameStay : fieldEligible);
                if (!targetStillEligible) {
                    await cancelDurableSettlement(transactionId, { status: 409, error: 'Target state changed before the heal settled.' }, { kv }).catch(() => undefined);
                    throw new CrossHealSettlementError(409, 'Target state changed before the heal settled.');
                }
                // A resumed treatment keeps its original price in the healer receipt.
                const terms = crossHealTerms(healer, target);
                const have = Number(healer.chakra ?? 0);
                if (have < terms.chakraCost) {
                    await cancelDurableSettlement(transactionId, {
                        status: 400,
                        error: 'Not enough chakra.',
                        chakraCost: terms.chakraCost,
                    }, { kv }).catch(() => undefined);
                    throw new CrossHealSettlementError(400, `Not enough chakra. Healing costs ${terms.chakraCost} chakra.`, {
                        chakraCost: terms.chakraCost,
                    });
                }
                const professionXp = Number(healer.professionXp ?? 0) + terms.xpGained;
                const professionRank = professionRankForXp('healer', professionXp);
                coreResult = { ...terms, professionXp, professionRank };
                await updateDurableSettlement(transactionId, { state: 'reserved', amount: terms.chakraCost }, { kv });
                healerSide = {
                    character: appendSettlementReceipt({
                        ...healer,
                        chakra: have - terms.chakraCost,
                        professionXp,
                        professionRank,
                    }, healerReceipt.receipts, {
                        requestId: transactionId,
                        fingerprint,
                        value: coreResult,
                        settledAt: Date.now(),
                    }),
                    afterCommit: async () => {
                        mutationObserved = true;
                        await updateDurableSettlement(transactionId, { state: 'debit-applied' }, { kv });
                    },
                };
            } else {
                coreResult = ownReceiptValue(healerReceipt.receipt.value, ['xpGained', 'raidAssist', 'chakraCost', 'targetHospitalized', 'professionXp', 'professionRank']) as Omit<CrossHealResult, '_saveVersion'>;
            }

            let targetSide: PlayerSavesSide = untouchedTarget;
            if (targetReceipt.status === 'fresh') {
                if (healerReceipt.status === 'replay') {
                    const paid = healerReceipt.receipt;
                    const closeRefunded = async () => {
                        await updateDurableSettlement(transactionId, {
                            state: 'refunded',
                            completedAt: Date.now(),
                            failureReason: 'The patient’s stay changed before the heal was delivered. The healer was refunded.',
                            result: { status: 409, error: HEAL_REFUNDED_MESSAGE, refunded: true },
                        }, { kv });
                    };
                    // The refund write stamps the receipt it undoes, so a retry
                    // whose journal never closed cannot refund a second time.
                    if (Number(paid.value.refundedAt) > 0) {
                        return {
                            ok: true,
                            value: { refunded: true },
                            sides: sidesByName(untouchedHealer, untouchedTarget),
                            afterCommit: closeRefunded,
                        };
                    }
                    // Only the original treatment is owed. Never carry it into a
                    // later admission or apply a pending heal during a fight.
                    const paidAt = paid.settledAt;
                    if ((target.hospitalized === true) !== coreResult.targetHospitalized
                        || Number(target.hospitalizedAt ?? 0) > paidAt || Number(target.lastDischargeAt ?? 0) > paidAt) {
                        // That treatment can never be delivered now. Undo the
                        // healer's side from their own receipt, or they stay
                        // charged and every retry is refused.
                        const refunded = healerAfterRefund(healer, coreResult);
                        if (!refunded) {
                            throw new CrossHealSettlementError(409, 'The patient’s hospital stay changed. The previous payment needs review.');
                        }
                        return {
                            ok: true,
                            value: { refunded: true },
                            sides: sidesByName({
                                character: appendSettlementReceipt(refunded, healerReceipt.receipts, {
                                    ...paid,
                                    value: { ...paid.value, refundedAt: Date.now() },
                                }),
                            }, untouchedTarget),
                            afterCommit: closeRefunded,
                        };
                    }
                    if (onlineStore.get(options.targetName)?.inBattle) {
                        throw new CrossHealSettlementError(409, 'Treatment is pending. Retry after the patient’s battle.');
                    }
                }
                // A Healer mends INJURY, on someone else exactly as on themselves.
                // Restoring chakra and stamina here too would just move the free
                // full-refill loop one player sideways — "find a Healer" instead
                // of "die". (MMORPG behavior audit F1.)
                const restoresHpOnly = hospitalDischargeRestoresHpOnly();
                const legacyCredit = await legacyActivityCommit(options.actorName, healer, {
                    professionActions: Number(target.maxHp) > Number(target.hp) ? 1 : 0,
                });
                const dischargedAt=Date.now();
                targetSide = {
                    ...legacyCredit,
                    character: appendSettlementReceipt({
                        ...target,
                        hp: target.maxHp,
                        ...(restoresHpOnly ? {} : {
                            chakra: target.maxChakra,
                            stamina: target.maxStamina,
                        }),
                        hospitalized: false,
                        hospitalizedUntil: 0,
                        hospitalizedAt: 0,
                        ...(coreResult.targetHospitalized ? {lastDischargeAt:dischargedAt,...dischargeJourneyAdmission(target,dischargedAt)} : {}),
                    }, targetReceipt.receipts, {
                        requestId: transactionId,
                        fingerprint,
                        value: coreResult,
                        settledAt: Date.now(),
                    }),
                    afterCommit: async () => {
                        mutationObserved = true;
                        await updateDurableSettlement(transactionId, { state: 'credit-applied' }, { kv });
                        await legacyCredit.afterCommit?.();
                    },
                };
            }

            return {
                ok: true,
                value: { core: coreResult, replayed: healerReceipt.status === 'replay' || targetReceipt.status === 'replay' },
                sides: sidesByName(healerSide, targetSide),
                // Complete under both locks, with the healer's exact committed version.
                afterCommit: async (saves) => {
                    await completeDurableSettlement(transactionId, {
                        ...coreResult,
                        _saveVersion: saves[options.actorName]!._saveVersion,
                    } satisfies CrossHealResult, { kv });
                },
            };
        }));
    } catch (error) {
        if (mutationObserved || error instanceof PlayerSavesPartialCommitError) {
            await updateDurableSettlement(transactionId, {
                state: 'reconciliation-required',
                failureReason: error instanceof Error ? error.message : String(error),
            }, { kv }).catch(() => undefined);
        }
        throw error;
    }
    if (!settled.ok) {
        throw new CrossHealSettlementError(404, settled.playerName === options.targetName ? 'Target not found.' : 'Healer not found.');
    }
    if ('refunded' in settled.value) throw healRefunded();
    if ('replay' in settled.value) return { result: await refreshResult(settled.value.replay), replayed: true, appliedToTarget: false };
    return {
        result: { ...settled.value.core, _saveVersion: settled.saves[options.actorName]!._saveVersion },
        replayed: settled.value.replayed,
        appliedToTarget: settled.saves[options.targetName]!.written,
    };
}
