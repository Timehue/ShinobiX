import { isRiftConditionId, riftConditionMet } from '../../shared/rift-conditions.js';
import { creditElderWins } from '../../shared/elder-elections.js';
import { HOLLOW_GATE_HUNTER_BREATHER_STEPS } from '../../shared/hollow-gate-pacing.js';
import { hollowGateLossHp } from '../../shared/hollow-gate-loss.js';
import { hollowGateShinobiRoundLimit } from '../../shared/hollow-gate-round-limit.js';
import type { SoloPveTerminalReason } from '../../shared/solo-pve-terminal.js';
import { createHash, randomInt } from 'node:crypto';
import type { VercelRequest, VercelResponse } from '../_vercel.js';
import { kv } from '../_storage.js';
import { cors, safeName } from '../_utils.js';
import { retireHollowGatePresenceByRunKey } from './_presence.js';
import { authedPlayerOrAdmin } from '../_auth.js';
import { enforceRateLimit } from '../_ratelimit.js';
import { withKvLock } from '../_lock.js';
import { writeVersionedPlayerSaveWithStore } from '../save/_mutate-player-save.js';
import { hollowGateProtectedCurrencyBaseline } from './_external-credits.js';
import { hollowGateEndedRunCharacter, hollowGatePendingOperationOf, hollowGateSavedTokenMismatch, makeHollowGatePendingOperation, recoverHollowGatePendingOperation } from './_pending-operation.js';
import { gainXp } from '../_xp-engine.js';
import { sessionSeededVitals, vitalLostSinceSeal } from '../missions/_ai-fight-outcome.js';
import { markPveOutcomeSettled, stampPveOutcomeBody } from '../pve/_fight-outcome-settlement.js';
import { readSoloPveSession, writeSoloPveSession } from '../solo-pve/_store.js';
import { applySoloPveUsageCosts, withSoloPveSettlementReceipt } from '../solo-pve/_settlement.js';
import { HG_CLAWBACK_KEYS, hollowGateRunKey, HOLLOW_GATE_RUN_EXPIRED_MESSAGES, itemStackCount, rewardMultiplierForToken, type HollowGateRunToken } from './_run-token.js';
import { hollowGateAmbushPurse, hollowGatePaidAmbushCount, hollowGateRunRyoScale, type HollowGateAmbushPurse } from './_gate-scale.js';
import {
    hollowGateCombatBindingKey,
    hollowGatePostWinHp,
    hollowGateCombatReward,
    hollowGateEncounterKey,
    HOLLOW_GATE_COMBAT_TTL_SECONDS,
    hollowGatePetReceiptMatchesBinding,
    isHollowGatePetAuthority,
    parseHollowGatePetResultReceipt,
    settleHollowGateCombatBinding,
    validateHollowGatePetClaim,
    validateHollowGateSoloPveSession,
    type HollowGateCombatBinding,
    type HollowGateCombatReward,
} from './_combat-session.js';
import {
    hollowGatePetResultKey,
    retireHollowGatePetChildLease,
} from './_pet-authority.js';
import { recordBetaMetric } from '../_beta-metrics.js';
import { recordEconomyTxn } from '../_economy.js';
import { isRiftVariantId, parseRiftQuestSeal, reconcileRiftRunBinding } from '../sector/_rift-quest.js';
import {
    creditHollowGateLedger,
    HOLLOW_GATE_LEDGER_ITEM_IDS,
    hollowGateDeathRetention,
    hollowGateRunLootKept,
    normalizeHollowGateLedger,
    reconcileLedgerAmount,
    setCountedItem,
} from './_ledger.js';

const COMBAT_RECEIPT_TTL_SECONDS = 8 * 24 * 60 * 60;
const HOSPITAL_DURATION_MS = 60_000;
const HG_FRAGMENT_ID = 'dungeon-legendary-fragment';
const ELEMENTAL_SHARD_ID = 'elemental-shard';
const VEIL_OF_THE_HOLLOW_ID = 'veil-of-the-hollow';

type CombatReceipt = {
    terminalReason?: SoloPveTerminalReason;
    opponentName?: string;
    roundLimit?: number;
    version?: 2;
    won: boolean;
    revived?: boolean;
    escaped?: boolean;
    petDefeat?: boolean;
    ended?: boolean;
    reward: HollowGateCombatReward;
    elementalShards: number;
    settledAt: number;
    /** Won threat ambushes only: this one's place against the per-run purse cap,
     *  so the reward line can say how many paid ambushes are left (owner rule:
     *  every limit is visible). Absent on older receipts. */
    ambushPurse?: HollowGateAmbushPurse;
};

function combatReplayBody(receipt: CombatReceipt, current: Record<string, unknown> | null) {
    return { ok: true, alreadyReported: true, won: receipt.won,
        revived: receipt.revived ?? false, escaped: receipt.escaped ?? false,
        petDefeat: receipt.petDefeat ?? false, ended: receipt.ended ?? false,
        reward: receipt.reward, elementalShards: receipt.elementalShards,
        terminalReason: receipt.terminalReason, opponentName: receipt.opponentName, roundLimit: receipt.roundLimit,
        ...(receipt.ambushPurse ? { ambushPurse: receipt.ambushPurse } : {}),
        character: current?.character ?? null, _saveVersion: Number(current?._saveVersion ?? 0) };
}

export function hollowGateCombatReceiptNeedsRecovery(
    receipt: Pick<CombatReceipt, 'version'>,
    appliedIds: readonly unknown[],
    runId: string,
): boolean {
    return receipt.version === 2 && !appliedIds.includes(runId);
}

function num(value: unknown): number {
    const n = Number(value);
    return Number.isFinite(n) ? n : 0;
}

function addCountedItem(itemStacks: unknown, itemId: string, amountRaw: unknown): Array<Record<string, unknown>> {
    const amount = Math.max(0, Math.floor(num(amountRaw)));
    const stacks = Array.isArray(itemStacks) ? itemStacks as Array<Record<string, unknown>> : [];
    if (!amount) return stacks;
    let found = false;
    const next = stacks.map((stack) => {
        if (!stack || String(stack.itemId ?? '') !== itemId) return stack;
        found = true;
        return { ...stack, count: Math.max(0, Math.floor(num(stack.count))) + amount };
    });
    return found ? next : [...next, { itemId, count: amount }];
}

function runAfterCombatSettlement(
    run: HollowGateRunToken,
    binding: HollowGateCombatBinding,
    receipt: CombatReceipt,
): HollowGateRunToken | null {
    if (receipt.ended) return null;
    const encounterKey = hollowGateEncounterKey(binding.floor, binding.kind, binding.nodeId);
    const resolved = Array.isArray(run.resolvedEncounterIds) ? run.resolvedEncounterIds : [];
    const alreadyResolved = resolved.includes(encounterKey);
    const paid = receipt.reward;
    const activeIsThisFight = run.activeEncounter?.runId === binding.runId;
    if (!activeIsThisFight && !alreadyResolved) {
        return run;
    }
    // Leaving alive without clearing the encounter must not strand the player
    // on its tile: step.ts refuses to leave an unresolved combat tile unless
    // the encounter is recorded here.
    const withdrew = (receipt.revived || receipt.escaped || receipt.petDefeat) && activeIsThisFight && !alreadyResolved;
    const withdrawn = Array.isArray(run.withdrawnEncounterIds) ? run.withdrawnEncounterIds : [];
    const ledgerResult = receipt.won && !alreadyResolved
        ? creditHollowGateLedger(run, `combat:${encounterKey}`, {
            currencies: {
                ryo: paid.ryo,
                auraDust: paid.auraDust,
                honorSeals: paid.honorSeals,
                boneCharms: paid.boneCharms,
                fateShards: paid.fateShards,
                hollowShards: paid.hollowShards,
            },
            items: {
                [HG_FRAGMENT_ID]: paid.fragments,
                [VEIL_OF_THE_HOLLOW_ID]: paid.veils,
                [ELEMENTAL_SHARD_ID]: receipt.elementalShards,
            },
        })
        : { ledger: normalizeHollowGateLedger(run), alreadyCredited: true };
    const nextRun: HollowGateRunToken = {
        ...run,
        ...(activeIsThisFight ? { activeEncounter: null } : {}),
        ...(activeIsThisFight ? { threat: 0, pendingAmbush: null } : {}),
        ...(activeIsThisFight && receipt.won && binding.kind !== 'boss' ? { hunterBreatherSteps: HOLLOW_GATE_HUNTER_BREATHER_STEPS } : {}),
        ...(receipt.revived ? { secondWindArmed: false } : {}),
        resolvedEncounterIds: receipt.revived || receipt.escaped || receipt.petDefeat || alreadyResolved
            ? resolved
            : [...resolved.slice(-127), encounterKey],
        ...(withdrew && !withdrawn.includes(encounterKey)
            ? { withdrawnEncounterIds: [...withdrawn.slice(-63), encounterKey] }
            : {}),
        rewardLedger: ledgerResult.ledger,
        serverCreditedCurrencies: ledgerResult.ledger.currencies,
    };
    return !receipt.won && !receipt.revived && !receipt.escaped && !receipt.petDefeat ? null : nextRun;
}

async function persistRunCombatSettlement(
    runKey: string, run: HollowGateRunToken, binding: HollowGateCombatBinding, receipt: CombatReceipt, token: string,
): Promise<void> {
    const current = await kv.get<{ character?: Record<string, unknown> }>(`save:${binding.playerName}`);
    const proof = hollowGatePendingOperationOf(current?.character, token);
    if (proof?.kind === 'combat' && proof.id === binding.runId) {
        await recoverHollowGatePendingOperation(kv, runKey, run, binding.playerName, token);
    } else {
        // Older committed receipts predate the save-side repair proof.
        const next = runAfterCombatSettlement(run, binding, receipt);
        if (next) await kv.set(runKey, next);
        else {
            await kv.del(runKey);
            await retireHollowGatePresenceByRunKey(kv, runKey);
        }
    }
    await kv.set(hollowGateCombatBindingKey(binding.runId), settleHollowGateCombatBinding(binding, receipt.won, receipt.settledAt), { ex: HOLLOW_GATE_COMBAT_TTL_SECONDS });
}

/** Idempotently banks the server-recorded combat result and clears the run's active encounter. */
export default async function handler(req: VercelRequest, res: VercelResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') return res.status(405).end();
    try {
        const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body ?? {});
        const playerName = safeName(String(body.playerName ?? ''));
        const token = String(body.token ?? '').slice(0, 64);
        const runId = String(body.runId ?? '').slice(0, 96);
        const petReceipt = typeof body.petReceipt === 'string' && /^[A-Za-z0-9]+$/.test(body.petReceipt)
            ? body.petReceipt
            : '';
        if (!playerName || !token || !runId) return res.status(400).json({ error: 'Missing Hollow Gate combat identity.' });
        if (!enforceRateLimit(req, res, 'hollow-gate-combat-settle-preauth', (30) * 20, 60_000)) return;

        const identity = await authedPlayerOrAdmin(req, playerName);
        if (!identity) return res.status(401).json({ error: 'Authentication required.' });
        if (!identity.admin && identity.name !== playerName) return res.status(403).json({ error: 'Not your run.' });
        if (!enforceRateLimit(req, res, 'hollow-gate-combat-settle', 30, 60_000, identity.admin ? playerName : identity.name)) return;

        const bindingKey = hollowGateCombatBindingKey(runId);
        const initialBinding = await kv.get<HollowGateCombatBinding>(bindingKey);
        if (!initialBinding || initialBinding.playerName !== playerName) return res.status(404).json({ error: 'Encounter not found.' });
        const tokenDigest = createHash('sha256').update(token).digest('hex');
        if (initialBinding.tokenDigest !== tokenDigest) return res.status(409).json({ error: 'The combat binding does not match this run token.' });
        const receiptKey = `hg-combat-paid:${runId}`;

        const runKey = hollowGateRunKey(playerName, token);
        const result = await withKvLock(runKey, async () => {
            const [loadedRun, loadedBinding, session, storedReceipt] = await Promise.all([
                kv.get<HollowGateRunToken>(runKey),
                kv.get<HollowGateCombatBinding>(bindingKey),
                readSoloPveSession(runId),
                kv.get<CombatReceipt>(receiptKey),
            ]);
            const binding = loadedBinding;
            if (!binding || binding.playerName !== playerName) return { status: 404, body: { error: 'Encounter not found.' } };
            if (binding.tokenDigest !== tokenDigest) return { status: 409, body: { error: 'The combat binding does not match this run token.' } };
            const run = await recoverHollowGatePendingOperation(kv, runKey, loadedRun, playerName, token);
            let existingReceipt = storedReceipt;
            if (existingReceipt) {
                const current = await kv.get<Record<string, unknown>>(`save:${playerName}`);
                const currentCharacter = current?.character as Record<string, unknown> | undefined;
                const appliedIds = Array.isArray(currentCharacter?.settledHollowGateCombatIds)
                    ? currentCharacter.settledHollowGateCombatIds as unknown[]
                    : [];
                if (currentCharacter && hollowGateSavedTokenMismatch(currentCharacter, token)) {
                    if (hollowGateCombatReceiptNeedsRecovery(existingReceipt, appliedIds, runId)) {
                        return { status: 409, body: { error: 'The saved run does not match this combat.' } };
                    }
                    // A paid old result remains readable. Never reconcile its
                    // projection into the player's newer dive or repeat effects.
                    return { status: 200, body: combatReplayBody(existingReceipt, current) };
                }
                if (hollowGateCombatReceiptNeedsRecovery(existingReceipt, appliedIds, runId)) {
                    // The process can stop after reserving a receipt but before
                    // the atomic save write. Such an orphan is safe to rerun.
                    await kv.del(receiptKey);
                    existingReceipt = null;
                } else {
                    if (binding.combatMode === 'pet' && currentCharacter && hollowGateEndedRunCharacter(currentCharacter, token)
                        && !(existingReceipt.ended && !run && currentCharacter.hollowGateRun === null && !currentCharacter.lastHollowGateStart)) {
                        // A legacy paid result can outlive its run. Repair only
                        // the stale projection; never repeat damage or rewards.
                        const cleaned = await withKvLock(`save:${playerName}`, async () => {
                            const latest = await kv.get<Record<string, unknown>>(`save:${playerName}`);
                            const char = latest?.character as Record<string, unknown> | undefined;
                            const projection = char && hollowGateEndedRunCharacter(char, token);
                            if (!latest || !projection) return null;
                            const endedReceipt = { ...existingReceipt!, ended: true };
                            const next = { ...projection, hollowGatePendingOperation: makeHollowGatePendingOperation({
                                token, kind: 'combat', id: runId, before: run, after: null,
                                response: { ok: true, won: endedReceipt.won, ended: true, terminalReason: endedReceipt.terminalReason, opponentName: endedReceipt.opponentName, roundLimit: endedReceipt.roundLimit },
                            }) };
                            return writeVersionedPlayerSaveWithStore(kv, `save:${playerName}`, latest, next, {}, { hollowGateCurrencySource: 'run' });
                        }, { failClosed: true, ttlSec: 10 });
                        if (!cleaned) return { status: 409, body: { error: 'The saved run changed before recovery.' } };
                        existingReceipt = { ...existingReceipt, ended: true };
                        await kv.set(receiptKey, existingReceipt, { ex: COMBAT_RECEIPT_TTL_SECONDS });
                        await recoverHollowGatePendingOperation(kv, runKey, run, playerName, token);
                        await kv.set(bindingKey, settleHollowGateCombatBinding(binding, existingReceipt.won, existingReceipt.settledAt), { ex: HOLLOW_GATE_COMBAT_TTL_SECONDS });
                        return { status: 200, body: { ok: true, alreadyReported: true, ...existingReceipt,
                            character: cleaned.record.character, _saveVersion: cleaned._saveVersion } };
                    }
                    if (run) await persistRunCombatSettlement(runKey, run, binding, existingReceipt, token);
                    else await kv.set(bindingKey, settleHollowGateCombatBinding(binding, existingReceipt.won, existingReceipt.settledAt), { ex: HOLLOW_GATE_COMBAT_TTL_SECONDS });
                    return { status: 200, body: combatReplayBody(existingReceipt, current) };
                }
            }
            if (binding.status !== 'active' || binding.settledAt) {
                return { status: 409, body: { error: 'The encounter is settled but its reward receipt is unavailable.' } };
            }
            if (!run) return { status: 409, body: { error: HOLLOW_GATE_RUN_EXPIRED_MESSAGES.combatSettle } };
            let won = false;
            let escaped = false;
            let petDefeat = false;
            let petIds: string[] = [];
            let survivingHp = 0;
            if (binding.combatMode === 'pet') {
                const validation = validateHollowGatePetClaim({ binding, activeEncounter: run.activeEncounter, playerName, token });
                if (!validation.ok) return { status: 409, body: { error: `Hollow Gate pet settlement rejected: ${validation.reason}.` } };
                if (!petReceipt) return { status: 400, body: { error: 'A server-verified Hollow Hound pet result is required.' } };
                if (!binding.petAuthority) {
                    return { status: 409, body: { error: 'This legacy Hollow Hound encounter has no exact server-selected child proof.' } };
                }
                const verifiedPetResult = parseHollowGatePetResultReceipt(
                    await kv.get(hollowGatePetResultKey(playerName, petReceipt)),
                );
                if (!verifiedPetResult
                    || verifiedPetResult.proofId !== petReceipt
                    || !hollowGatePetReceiptMatchesBinding(binding, verifiedPetResult, playerName)) {
                    return { status: 409, body: { error: 'The Hollow Hound result is not the exact child proof selected by this encounter.' } };
                }
                won = verifiedPetResult.outcome === 'win';
                petDefeat = !won;
                const fielded = Array.isArray(verifiedPetResult.playerPetIds) ? verifiedPetResult.playerPetIds : [];
                // Only the pet the player sent spends its battle consumable, as it
                // always has. A Showdown duel draws its partners at random, the way
                // a road beast's team is drawn, so their consumables fire without
                // being spent, as they do on the road. The lead is listed first.
                petIds = verifiedPetResult.consumablesCommitted ? []
                    : verifiedPetResult.engine === 'showdown' ? fielded.slice(0, 1) : fielded;
            } else {
                const validation = validateHollowGateSoloPveSession({ binding, session, activeEncounter: run.activeEncounter, playerName, token });
                if (!validation.ok) return { status: 409, body: { error: `Hollow Gate settlement rejected: ${validation.reason}.` } };
                won = session!.outcome === 'win';
                escaped = session!.outcome === 'fled';
                survivingHp = Math.max(0, Math.floor(Number(session!.player.hp) || 0));
            }
            const revived = !won && !escaped && !petDefeat && binding.secondWindArmed === true;
            const saveKey = `save:${playerName}`;
            const banked = await withKvLock(saveKey, async () => {
                const record = await kv.get<Record<string, unknown>>(saveKey);
                const char = record?.character as Record<string, unknown> | undefined;
                if (!record || !char) return null;
                const existing = await kv.get<CombatReceipt>(receiptKey);
                if (existing) return { receipt: existing, character: char, saveVersion: Number(record._saveVersion ?? 0) };
                if (hollowGateSavedTokenMismatch(char, token)) return { error: 'The saved run does not match this combat.' };

                const endedProjection = binding!.combatMode === 'pet' ? hollowGateEndedRunCharacter(char, token) : null;
                // The ryo scale is the run's sealed entry level, and the ambush
                // cap counts wins before this one (the run's resolved list
                // gains this encounter only after settlement).
                const rewardOptions = { ryoScale: hollowGateRunRyoScale(run), paidAmbushes: hollowGatePaidAmbushCount(run) };
                const reward = won
                    ? hollowGateCombatReward(binding!.floor, binding!.kind, char.profession, rewardOptions)
                    : hollowGateCombatReward(binding!.floor, binding!.kind, undefined, rewardOptions);
                if (won) {
                    const multiplier = rewardMultiplierForToken(run);
                    for (const key of ['ryo', 'auraDust', 'honorSeals', 'boneCharms', 'fateShards', 'hollowShards'] as const) {
                        reward[key] = Math.floor(reward[key] * multiplier);
                    }
                }
                if (!won || endedProjection) {
                    for (const key of Object.keys(reward) as Array<keyof HollowGateCombatReward>) reward[key] = 0;
                }
                if (isRiftVariantId(run.variantId)) reward.veils = 0;
                const elementalShards = won && !endedProjection && binding!.kind === 'boss'
                    && randomInt(0, 10_000) < Math.floor(Math.min(0.8, 0.5 + binding!.floor * 0.03) * 10_000) ? 1 : 0;
                // An ended pet projection pays nothing, so it reports no purse.
                const ambushPurse = hollowGateAmbushPurse(binding!.kind, won && !endedProjection, rewardOptions.paidAmbushes);
                const receipt: CombatReceipt = { version: 2, won, revived, escaped, petDefeat,
                    ...(session ? { terminalReason: session.terminalReason, opponentName: session.enemy?.name, roundLimit: hollowGateShinobiRoundLimit(session) } : {}),
                    ...(endedProjection ? { ended: true } : {}), reward, elementalShards, settledAt: Date.now(),
                    ...(ambushPurse ? { ambushPurse } : {}) };
                const placed = await kv.set(receiptKey, receipt, { nx: true, ex: COMBAT_RECEIPT_TTL_SECONDS });
                if (!placed) {
                    const raced = await kv.get<CombatReceipt>(receiptKey);
                    return { receipt: raced ?? receipt, character: char, saveVersion: Number(record._saveVersion ?? 0) };
                }

                // What a death here keeps of the run (economy telemetry, below).
                const deathRetained: Partial<Record<(typeof HG_CLAWBACK_KEYS)[number], number>> = {};
                let next = binding!.combatMode === 'solo-pve' && session
                    ? applySoloPveUsageCosts({ ...char } as Record<string, unknown>, session)
                    : { ...char } as Record<string, unknown>;
                const savedGateRunToken = char.hollowGateRun && typeof char.hollowGateRun === 'object'
                    ? (char.hollowGateRun as Record<string, unknown>).runToken
                    : null;
                const activeRiftSeal = typeof run.variantId === 'string' && run.variantId.startsWith('rift-')
                    ? parseRiftQuestSeal(record.activeRiftQuestSeal)
                        ?? parseRiftQuestSeal(await kv.get(`rift-quest:${playerName}`))
                    : null;
                const exactRiftBinding = binding!.kind === 'boss' && activeRiftSeal
                    ? reconcileRiftRunBinding(activeRiftSeal, {
                        variantId: run.variantId,
                        runToken: token,
                        mintedAt: run.mintedAt,
                        riftQuestAcceptedAt: run.riftQuestAcceptedAt,
                    }, savedGateRunToken)
                    : null;
                if (!endedProjection && binding!.combatMode === 'pet' && petIds.length) {
                    const pets = Array.isArray(next.pets) ? next.pets as Array<Record<string, unknown>> : [];
                    next.pets = pets.map((pet) => petIds.includes(String(pet?.id ?? '')) && pet.loadout && typeof pet.loadout === 'object'
                        ? { ...pet, loadout: { ...(pet.loadout as Record<string, unknown>), consumable: undefined } }
                        : pet);
                }
                if (endedProjection) {
                    next = endedProjection;
                } else if (won) {
                    // The win writes the fight's surviving HP as an absolute
                    // value, so a settle held back past HP lost elsewhere since
                    // the fight was sealed set HP back up over it. Read against
                    // the save as stored, before this settle's own changes.
                    const lostSinceSeal = binding!.combatMode === 'solo-pve' && session
                        ? vitalLostSinceSeal(char, 'hp', sessionSeededVitals(session))
                        : 0;
                    if (binding!.combatMode === 'solo-pve') next = creditElderWins(next, 0, 1);
                    next = gainXp(next, reward.xp) as Record<string, unknown>;
                    next.hp = binding!.combatMode === 'pet'
                        ? Math.max(1, Math.min(Math.floor(num(next.maxHp) || 1), Math.floor(num(next.hp) || 1)))
                        : hollowGatePostWinHp(next.maxHp, lostSinceSeal > 0 ? Math.max(1, survivingHp - lostSinceSeal) : survivingHp, binding!.kind);
                    next.ryo = num(next.ryo) + reward.ryo;
                    next.auraDust = num(next.auraDust) + reward.auraDust;
                    next.honorSeals = num(next.honorSeals) + reward.honorSeals;
                    next.boneCharms = num(next.boneCharms) + reward.boneCharms;
                    next.fateShards = num(next.fateShards) + reward.fateShards;
                    next.hollowShards = num(next.hollowShards) + reward.hollowShards;
                    next.itemStacks = addCountedItem(next.itemStacks, HG_FRAGMENT_ID, reward.fragments);
                    next.itemStacks = addCountedItem(next.itemStacks, VEIL_OF_THE_HOLLOW_ID, reward.veils);
                    next.itemStacks = addCountedItem(next.itemStacks, ELEMENTAL_SHARD_ID, elementalShards);
                    if (binding!.kind === 'boss') next.hollowGateWardenKills = num(next.hollowGateWardenKills) + 1;
                    if (exactRiftBinding) {
                        next.riftQuestBossReceipt = {
                            riftId: exactRiftBinding.seal.id,
                            runToken: token,
                            combatRunId: binding!.runId,
                            acceptedAt: exactRiftBinding.acceptedAt,
                            clearedAt: receipt.settledAt,
                            // A condition taken at entry is judged here, from the run row the server kept.
                            ...(isRiftConditionId(run.riftConditionId) ? {
                                conditionId: run.riftConditionId,
                                conditionMet: riftConditionMet(run.riftConditionId, {
                                    steps: Number(run.stepVersion) || 0, floors: Number(run.floorDepth) || 1,
                                    relicsUsed: run.recentConsumableIds?.length ?? 0, withdrawals: run.withdrawnEncounterIds?.length ?? 0,
                                }),
                            } : {}),
                        };
                    }
                    if (next.hollowGateRun && typeof next.hollowGateRun === 'object') {
                        const nextRun = { ...(next.hollowGateRun as Record<string, unknown>) };
                        delete nextRun.activeCombat;
                        next.hollowGateRun = nextRun;
                    }
                } else if (petDefeat) {
                    const savedRun = next.hollowGateRun && typeof next.hollowGateRun === 'object'
                        ? next.hollowGateRun as Record<string, unknown>
                        : {};
                    next = {
                        ...next,
                        hp: hollowGateLossHp(next.hp, next.maxHp),
                        hospitalized: false,
                        hollowGateRun: { ...savedRun, threat: 0, activeCombat: undefined },
                    };
                } else if (escaped) {
                    const savedRun = next.hollowGateRun && typeof next.hollowGateRun === 'object'
                        ? next.hollowGateRun as Record<string, unknown>
                        : {};
                    next = {
                        ...next,
                        hp: Math.min(
                            Math.max(1, Math.floor(num(next.hp) || 1)),
                            Math.max(1, Math.floor(survivingHp || 1)),
                        ),
                        hospitalized: false,
                        hollowGateRun: { ...savedRun, threat: 0, activeCombat: undefined },
                    };
                } else if (revived) {
                    const savedRun = next.hollowGateRun && typeof next.hollowGateRun === 'object'
                        ? next.hollowGateRun as Record<string, unknown>
                        : {};
                    next = {
                        ...next,
                        hp: Math.max(1, Math.floor(num(next.maxHp) * 0.5)),
                        hospitalized: false,
                        hospitalizedAt: 0,
                        hospitalizedUntil: 0,
                        hollowGateRun: { ...savedRun, secondWindArmed: false, threat: 0, activeCombat: undefined },
                    };
                } else {
                    const now = Date.now();
                    // Reconcile only server-recorded run gains. Greedy Hands is
                    // derived from the stored character, never from the client.
                    const ledger = normalizeHollowGateLedger(run);
                    const retention = hollowGateDeathRetention(next);
                    for (const key of HG_CLAWBACK_KEYS) {
                        const beforeDeath = next[key];
                        next[key] = reconcileLedgerAmount(
                            next[key],
                            hollowGateProtectedCurrencyBaseline(next, token, key, run.entryCurrencies[key]),
                            ledger.currencies[key as keyof typeof ledger.currencies],
                            retention,
                        );
                        const kept = hollowGateRunLootKept(beforeDeath, next[key], ledger.currencies[key as keyof typeof ledger.currencies]);
                        if (kept !== 0) deathRetained[key] = kept;
                    }
                    for (const itemId of HOLLOW_GATE_LEDGER_ITEM_IDS) {
                        const current = itemStackCount(next.itemStacks, itemId);
                        const entry = run.entryItems ? num(run.entryItems[itemId]) : current;
                        next.itemStacks = setCountedItem(
                            next.itemStacks,
                            itemId,
                            reconcileLedgerAmount(current, entry, ledger.items[itemId], 1),
                        );
                    }
                    next = {
                        ...next,
                        hp: 0,
                        hospitalized: true,
                        hospitalizedAt: now,
                        hospitalizedUntil: now + HOSPITAL_DURATION_MS,
                        hollowGateRun: null,
                        // The run is over; a leftover start marker would make the
                        // next entry replay a dead run. `undefined`, never delete:
                        // mergePreservingImages would restore a deleted key.
                        lastHollowGateStart: undefined,
                    };
                }
                // Whichever way the dive fight ended, this write settles its
                // physical consequence. Stamp the shared pve-outcome receipt,
                // as every mode that writes a fight's body does, so a later
                // fight's start sees it settled (api/pve/_held-fights.ts) and no
                // other path can write it a second time.
                if (binding!.combatMode === 'solo-pve' && session) {
                    next = stampPveOutcomeBody(next, session, playerName, receipt.settledAt);
                }
                const settledIds = Array.isArray(next.settledHollowGateCombatIds)
                    ? (next.settledHollowGateCombatIds as unknown[]).filter((id): id is string => typeof id === 'string')
                    : [];
                next.settledHollowGateCombatIds = [...settledIds.filter((id) => id !== runId).slice(-199), runId];
                next.hollowGatePendingOperation = makeHollowGatePendingOperation({
                    token, kind: 'combat', id: runId, before: run, after: runAfterCombatSettlement(run, binding, receipt),
                    response: {
                        ok: true, won, revived, escaped, petDefeat, reward: receipt.reward, elementalShards,
                        terminalReason: receipt.terminalReason, opponentName: receipt.opponentName, roundLimit: receipt.roundLimit,
                        ...(receipt.ambushPurse ? { ambushPurse: receipt.ambushPurse } : {}),
                    },
                });
                // Retain the receipt when commitment is uncertain. Retry checks
                // the server-owned applied IDs before deciding whether to pay.
                const updated = await writeVersionedPlayerSaveWithStore(kv, saveKey, record, next,
                    exactRiftBinding ? { activeRiftQuestSeal: exactRiftBinding.seal } : {},
                    { hollowGateCurrencySource: 'run' });
                // Economy telemetry (I-19), after the commit. Run loot a fight
                // credits is netted into settle's hollowgate.extract/death txn,
                // so a win records nothing here. A death ends the run in this
                // write and settle never sees it, so record the loot the run
                // kept, exactly as settle's death outcome would.
                for (const [currency, amount] of Object.entries(deathRetained)) {
                    void recordEconomyTxn({
                        txnId: `hollowgate-combat-death:${playerName}:${token}:${currency}`, player: playerName, currency, delta: amount,
                        source: 'hollowgate.combat-death',
                        balanceAfter: Number((updated.record.character as Record<string, unknown>)[currency] ?? 0),
                    }, { list: false });
                }
                return { receipt, character: updated.record.character as Record<string, unknown>, saveVersion: updated._saveVersion };
            }, { failClosed: true, ttlSec: 10 });
            if (!banked) return { status: 404, body: { error: 'Player save not found.' } };
            if ('error' in banked) return { status: 409, body: { error: banked.error } };

            await persistRunCombatSettlement(runKey, run, binding, banked.receipt, token);
            if (binding.combatMode === 'solo-pve' && session) await markPveOutcomeSettled(session, playerName, banked.receipt.settledAt);

            if (binding.combatMode === 'solo-pve' && session?.status === 'done' && session.settlementState !== 'settled') {
                await writeSoloPveSession(withSoloPveSettlementReceipt(session, {
                    kind: 'hollow-gate',
                    id: binding.runId,
                    settledAt: banked.receipt.settledAt,
                    rewards: { outcome: session.outcome ?? 'loss', won: banked.receipt.won },
                }));
            }

            return { status: 200, body: {
                ok: true,
                won,
                revived,
                escaped,
                petDefeat,
                ended: banked.receipt.ended ?? false,
                terminalReason: banked.receipt.terminalReason,
                opponentName: banked.receipt.opponentName,
                roundLimit: banked.receipt.roundLimit,
                reward: banked.receipt.reward,
                elementalShards: banked.receipt.elementalShards,
                ...(banked.receipt.ambushPurse ? { ambushPurse: banked.receipt.ambushPurse } : {}),
                character: banked.character,
                _saveVersion: banked.saveVersion,
            } };
        }, { failClosed: true, ttlSec: 15 });

        if (result.status === 200) {
            if (initialBinding.combatMode === 'pet'
                && isHollowGatePetAuthority(initialBinding.petAuthority)
                && initialBinding.petAuthority.engine === 'cinematic') {
                try {
                    await retireHollowGatePetChildLease(playerName, initialBinding.petAuthority.proofId);
                } catch (error) {
                    console.error('[hollow-gate/combat-settle] Pet child cleanup failed', error);
                    return res.status(503).json({ error: 'Your Hollow Gate result is saved, but the gate is still closing this pet fight. Try again in a moment.' });
                }
            }
            if (initialBinding.combatMode === 'solo-pve') {
                const [terminal, receipt] = await Promise.all([
                    readSoloPveSession(runId),
                    kv.get<CombatReceipt>(receiptKey),
                ]);
                if (terminal?.status === 'done' && terminal.settlementState !== 'settled' && receipt) {
                    await writeSoloPveSession(withSoloPveSettlementReceipt(terminal, {
                        kind: 'hollow-gate',
                        id: runId,
                        settledAt: receipt.settledAt,
                        rewards: { outcome: terminal.outcome ?? 'loss', won: receipt.won },
                    }));
                }
            }
            const resultBody = result.body as Record<string, unknown>;
            const outcome = resultBody.won === true
                ? 'win'
                : resultBody.escaped === true
                    ? 'escaped'
                    : resultBody.revived === true
                        ? 'revived'
                        : 'loss';
            await recordBetaMetric({
                event: resultBody.alreadyReported === true
                    ? 'hollow_gate.combat_settle_replayed'
                    : 'hollow_gate.combat_settled',
                playerName,
                source: `${initialBinding.combatMode}:floor-${initialBinding.floor}:${initialBinding.kind}:${outcome}`,
            });
        }
        return res.status(result.status).json(result.body);
    } catch (err) {
        console.error('[hollow-gate/combat-settle]', err);
        return res.status(500).json({ error: 'Internal server error.' });
    }
}
