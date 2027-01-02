import { recoverHollowGatePendingOperation } from './_pending-operation.js';
import { safeLogValue } from '../_safe-log.js';
import type { VercelRequest, VercelResponse } from '../_vercel.js';
import { kv } from '../_storage.js';
import { cors, safeName } from '../_utils.js';
import { retireHollowGatePresenceByRunKey } from './_presence.js';
import { captureHollowGateTilesMarker, clearHollowGateTilesMarker } from '../battle/_hollow-gate-tiles-marker.js';
import { authedPlayerOrAdmin } from '../_auth.js';
import { enforceRateLimitKv } from '../_ratelimit.js';
import { withKvLock } from '../_lock.js';
import { writeVersionedPlayerSaveWithStore } from '../save/_mutate-player-save.js';
import { hollowGateProtectedCurrencyBaseline } from './_external-credits.js';
import {
    HG_CLAWBACK_KEYS,
    HG_HIGH_VALUE_ITEM_ID,
    hollowGateRunKey,
    itemStackCount,
    type HollowGateRunToken,
} from './_run-token.js';
import { bumpLegacyStats } from '../_legacy-track.js';
import { acknowledgeEraContribution, bumpEraContributionOnce } from '../_era.js';
import { creditClanObjective } from '../clan/_objective-credit.js';
import {
    hollowGateCombatBindingKey,
    isHollowGatePetAuthority,
    type HollowGateCombatBinding,
} from './_combat-session.js';
import { hollowGatePetChildKey, hollowGatePetResultKey, hollowGateShowdownSidecarKey } from './_pet-authority.js';
import { recordBetaMetric } from '../_beta-metrics.js';
import { recordEconomyTxn } from '../_economy.js';
import { soloPveSessionKey } from '../solo-pve/_store.js';
import {
    HOLLOW_GATE_LEDGER_ITEM_IDS,
    hollowGateDeathRetention,
    hollowGateRunLootKept,
    normalizeHollowGateLedger,
    reconcileLedgerAmount,
    setCountedItem,
} from './_ledger.js';
import { hollowGateManifestNode, hollowGatePositionNodeId } from './_floor-manifest.js';
import { recordEraCampaignEvidence } from '../_era-campaign.js';
import { hollowGateIsBossFloor } from '../../shared/hollow-gate-depth.js';

/*
 * /api/hollow-gate/settle  — POST only  (docs/hollow-gate-augments.md)
 *
 * The authoritative end of a dive. The request carries only an action intent;
 * every retained currency/item is derived from the sealed entry snapshot and
 * the exact server reward ledger. Abandonment applies the stored Greedy Hands
 * retention rule. Single-use and safe to replay after a lost response.
 */

const num = (v: unknown): number => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const HOLLOW_GATE_HOSPITAL_MS = 60_000;

export default async function handler(req: VercelRequest, res: VercelResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') return res.status(405).end();

    try {
        const body = (typeof req.body === 'string' ? JSON.parse(req.body) : (req.body ?? {})) as Record<string, unknown>;
        const playerName = safeName(String(body.playerName ?? ''));
        const token = String(body.token ?? '').slice(0, 64);
        const action = body.action === 'abandon' ? 'abandon' : body.action === 'extract' ? 'extract' : null;
        if (!playerName || !token) return res.status(400).json({ error: 'Missing playerName or token.' });
        if (!action) return res.status(400).json({ error: 'Invalid Hollow Gate end action.' });
        const requested = action === 'abandon' ? 'death' : 'extract';

        const identity = await authedPlayerOrAdmin(req, playerName);
        if (!identity) return res.status(401).json({ error: 'Authentication required.' });
        if (!identity.admin && identity.name !== playerName) return res.status(403).json({ error: 'Not your run.' });
        if (!identity.admin && !(await enforceRateLimitKv(req, res, 'hollow-gate-settle', 20, 60_000, identity.name))) return;

        const runKey = hollowGateRunKey(playerName, token);
        const tilesMarker = await captureHollowGateTilesMarker(playerName, token);
        return await withKvLock(runKey, async () => {
        // A delayed forfeit and an extraction can cross. The first committed
        // result owns the destination and clear credit, including repair after
        // the save committed but the final run cleanup did not finish.
        const settledKey = `hg-settled:${playerName}:${token}`;
        const previous = await kv.get<{
            outcome: 'death' | 'extract'; legacyQualifyingClear: boolean; settledAt: number;
        }>(settledKey);
        const outcome = previous?.outcome ?? requested;
        const stored = await kv.get<HollowGateRunToken>(runKey);
        const run = previous ? stored : await recoverHollowGatePendingOperation(kv, runKey, stored, playerName, token);
        // Graceful: a stale client (or SESSION_SECRET unset re-mint) just gets a
        // no-op — never a save-breaking error (token-first invariant).
        if (!run) {
            // A retry can arrive after the single-use run token was consumed. Return
            // the current committed character so the client can still reconcile a
            // response that was lost after the save write succeeded.
            const current = await kv.get<Record<string, unknown>>(`save:${playerName}`);
            await recordBetaMetric({
                event: 'hollow_gate.run_settle_replayed',
                playerName,
                source: outcome,
            });
            return res.status(200).json({
                ok: true,
                reason: 'invalid-or-spent',
                ...(previous ? { outcome, alreadyReported: true } : {}),
                character: current?.character ?? null,
                _saveVersion: Number(current?._saveVersion ?? 0),
            });
        }
        if (run.playerName.toLowerCase() !== playerName.toLowerCase()) return res.status(403).json({ error: 'Not your run.' });
        // A retained board is useful for finishing a clear. Its position
        // can predate the exit, and the player may have started another run.
        const extracting = !previous && outcome === 'extract';
        if (extracting && !run.chosenAugmentId) {
            return res.status(409).json({ error: 'Choose the sealed augment before extracting.' });
        }

        if (extracting && run.activeEncounter) {
            return res.status(409).json({ error: 'Finish the active Hollow Gate encounter before leaving.' });
        }
        if (extracting && run.pendingAmbush) {
            return res.status(409).json({ error: 'Resolve the sealed ambush before leaving.', pendingAmbush: run.pendingAmbush });
        }
        // Emergency forfeits must remain available even if a combat renderer or
        // resume pointer is broken. A death settlement receives no combat reward,
        // closes the active binding, and then applies the normal run-loss rules.
        if (!previous && run.activeEncounter && outcome === 'death') {
            const abandonedRunId = run.activeEncounter.runId;
            const bindingKey = hollowGateCombatBindingKey(abandonedRunId);
            await withKvLock(bindingKey, async () => {
                const binding = await kv.get<HollowGateCombatBinding>(bindingKey);
                const petAuthority = isHollowGatePetAuthority(binding?.petAuthority)
                    ? binding.petAuthority
                    : null;
                const activeProof = petAuthority
                    ? petAuthority.proofId
                    : await kv.get<string>(`pet:battle-active:${playerName}`);
                const activeSeal = activeProof
                    ? await kv.get<{ playerName?: string; hollowGate?: { runId?: string } }>(
                        `pet:battle-token:${playerName}:${activeProof}`,
                    )
                    : null;
                const retainedLegacyProof = !petAuthority
                    && activeProof
                    && /^[A-Za-z0-9]{8,96}$/.test(activeProof)
                    && activeSeal?.playerName?.toLowerCase() === playerName.toLowerCase()
                    && activeSeal.hollowGate?.runId === abandonedRunId
                    ? activeProof
                    : null;
                const proofToRevoke = petAuthority?.proofId ?? retainedLegacyProof;
                // A Showdown-mounted pet duel's child proof is its live session,
                // which goes with the run record kept beside it.
                const showdownProof = petAuthority?.engine === 'showdown' ? petAuthority.proofId : null;
                await kv.del(
                    bindingKey,
                    soloPveSessionKey(abandonedRunId),
                    ...(proofToRevoke ? [
                        hollowGatePetResultKey(playerName, proofToRevoke),
                        `pet:battle-token:${playerName}:${proofToRevoke}`,
                    ] : []),
                    ...(showdownProof ? [
                        hollowGatePetChildKey(playerName, 'showdown', showdownProof),
                        hollowGateShowdownSidecarKey(playerName, showdownProof),
                    ] : []),
                );
                if (proofToRevoke) {
                    await kv.delIfEqual(`pet:battle-active:${playerName}`, proofToRevoke);
                }
            }, { failClosed: true });
            run.activeEncounter = null;
        }
        // Below floor 5 (shared/hollow-gate-depth.ts) a run has a boss every
        // fifth floor. Leaving from anywhere needs the boss of the floor the
        // player stands on; every other rule asks whether any boss fell. On a
        // standard five-floor dive the two are the same floor-5 Alpha.
        const resolvedIds = run.resolvedEncounterIds ?? [];
        const settledFloor = Math.max(1, Math.floor(Number(run.currentFloor) || 1));
        const bossResolved = resolvedIds.some((entry) => {
            const bossFloor = Number(/^(\d+):boss:/.exec(entry)?.[1]);
            return bossFloor === run.floorDepth || hollowGateIsBossFloor(bossFloor);
        });
        // A boss beaten on this floor (or, as a standard dive always had it,
        // below it) waives the exit tile. A deep run that walked past a beaten
        // boss is back on an ordinary floor and walks to the exit again.
        const floorBossResolved = resolvedIds.some((entry) => Number(/^(\d+):boss:/.exec(entry)?.[1]) >= settledFloor);
        if (extracting && run.chosenAugmentId === 'berserkers-gamble' && !bossResolved) {
            return res.status(409).json({ error: "Berserker's Gamble seals retreat until the final guardian falls." });
        }

        if (extracting && !floorBossResolved) {
            const position = run.position;
            const manifest = run.floorManifests?.[String(settledFloor)];
            const nodeId = hollowGatePositionNodeId(manifest, position);
            if (hollowGateManifestNode(manifest, nodeId) !== 'exit') {
                return res.status(409).json({ error: 'Reach the sealed exit before extracting.' });
            }
        }

        const runAgeMs = Date.now() - Number(run.mintedAt ?? 0);
        if (extracting && runAgeMs < 3 * 60 * 1000 && !floorBossResolved) {
            return res.status(409).json({ error: 'The run is too new to extract.' });
        }

        const settledAt = previous?.settledAt ?? Date.now();
        const legacyQualifyingClear = previous?.legacyQualifyingClear
            ?? (outcome === 'extract' && (runAgeMs >= 3 * 60 * 1000 || bossResolved));
        const ledger = normalizeHollowGateLedger(run);

        const credited = {} as Record<string, number>;
        // The loot this run keeps, for economy telemetry (hollowGateRunLootKept).
        const lootKept = {} as Record<string, number>;
        let fragmentsClampedTo: number | null = null;
        const saveKey = `save:${playerName}`;
        const result = await withKvLock(saveKey, async () => {
            const fresh = await kv.get<Record<string, unknown>>(saveKey);
            const c = (fresh?.character ?? null) as Record<string, unknown> | null;
            if (!fresh || !c) return { ok: false as const, character: null, _saveVersion: 0 };
            const redeemedRuns = Array.isArray(c.redeemedHollowGateRuns)
                ? (c.redeemedHollowGateRuns as unknown[]).filter((entry): entry is string => typeof entry === 'string')
                : [];
            if (previous || redeemedRuns.includes(token)) {
                return { ok: true as const, alreadyReported: true as const, character: c, _saveVersion: Number(fresh._saveVersion ?? 0) };
            }
            const activeToken = c.hollowGateRun && typeof c.hollowGateRun === 'object'
                ? (c.hollowGateRun as Record<string, unknown>).runToken : null;
            if (activeToken && activeToken !== token) {
                return { ok: false as const, conflict: true as const, character: c, _saveVersion: Number(fresh._saveVersion ?? 0) };
            }
            let next: Record<string, unknown> = { ...c };
            const retention = outcome === 'death' ? hollowGateDeathRetention(c) : 1;
            for (const k of HG_CLAWBACK_KEYS) {
                const protectedBaseline = hollowGateProtectedCurrencyBaseline(c, token, k, run.entryCurrencies[k]);
                const value = reconcileLedgerAmount(
                    c[k],
                    protectedBaseline,
                    ledger.currencies[k],
                    retention,
                );
                next[k] = value;
                credited[k] = Math.max(0, value - protectedBaseline);
                lootKept[k] = hollowGateRunLootKept(c[k], value, ledger.currencies[k]);
            }
            for (const itemId of HOLLOW_GATE_LEDGER_ITEM_IDS) {
                const current = itemStackCount(next.itemStacks, itemId);
                // Pre-ledger tokens did not seal all item baselines; preserve
                // their already-stored item state instead of confiscating it.
                const entry = run.entryItems
                    ? num(run.entryItems[itemId])
                    : itemId === HG_HIGH_VALUE_ITEM_ID && typeof run.entryFragments === 'number'
                        ? run.entryFragments
                        : current;
                const target = reconcileLedgerAmount(current, entry, ledger.items[itemId], 1);
                next.itemStacks = setCountedItem(next.itemStacks, itemId, target);
            }
            if (outcome === 'death') {
                const now = Date.now();
                next.hp = 0;
                next.hospitalized = true;
                next.hospitalizedAt = now;
                next.hospitalizedUntil = now + HOLLOW_GATE_HOSPITAL_MS;
            }
            next.hollowGateRun = null;
            next.hollowGatePendingOperation = null;
            // `undefined`, NEVER `delete`: writeVersionedPlayerSaveWithStore
            // merges onto the stored record, so a deleted key is restored and
            // the stale marker then blocks every later entry as "spent".
            next.lastHollowGateStart = undefined;
            next.redeemedHollowGateRuns = [...redeemedRuns.slice(-99), token];
            next = recordEraCampaignEvidence(next, { kind: 'gate', receiptId: `gate:${token}`, at: Date.now(), startedAt: run.mintedAt,
                depth: run.floorDepth, floor: run.currentFloor ?? 1, bossResolved, extracted: outcome === 'extract' });
            fragmentsClampedTo = itemStackCount(next.itemStacks, HG_HIGH_VALUE_ITEM_ID);
            const updated = await writeVersionedPlayerSaveWithStore(kv, saveKey, fresh, next, {}, {
                hollowGateCurrencySource: 'run',
                atomicProof: {
                    key: settledKey, expected: null, ex: 24 * 60 * 60,
                    value: { outcome, legacyQualifyingClear, settledAt },
                },
            });
            return {
                ok: true as const,
                alreadyReported: false as const,
                character: updated.record.character as Record<string, unknown>,
                _saveVersion: updated._saveVersion,
            };
        }, { failClosed: true });

        if (!result.ok) return res.status('conflict' in result ? 409 : 404).json({
            error: 'conflict' in result ? 'This Hollow Gate token does not match your active dive.' : 'Your save was not found.',
        });

        // Deliver the sidecar proof BEFORE consuming the run token. The player
        // save receipt above makes settlement replayable; a stable Legacy
        // receipt makes the associated clear exact-once. If delivery is
        // temporarily unavailable we leave the run record in place and return
        // a retryable response — the next call enters alreadyReported and
        // repairs the missing proof without paying currency twice.
        if (legacyQualifyingClear) {
            const legacyBootstrapCharacter = bossResolved
                ? {
                    ...result.character,
                    // combat-settle already raised this mirror for the run's
                    // boss. Seed pre-run history, then add the extraction deed.
                    hollowGateWardenKills: Math.max(
                        0,
                        Math.floor(Number(result.character.hollowGateWardenKills) || 0) - 1,
                    ),
                }
                : result.character;
            const legacyDelivered = await bumpLegacyStats(
                playerName,
                { hollowGateClears: 1, dungeonClears: 1, eliteKills: 2 },
                {
                    characterForBootstrap: legacyBootstrapCharacter,
                    receiptId: `hollow-gate:${playerName}:${token}`,
                },
            );
            if (!legacyDelivered) {
                return res.status(503).json({
                    error: 'Your extraction is safe, but its Legacy record is still being sealed. Please retry.',
                    code: 'legacy-delivery-pending',
                    character: result.character,
                    _saveVersion: result._saveVersion,
                });
            }
            const eraReceiptId = `hollow-gate:${playerName}:${token}:era`;
            await bumpEraContributionOnce('gateClears', eraReceiptId);
            await acknowledgeEraContribution('gateClears', eraReceiptId);
        }
        // Clan objective bars: the same qualifying extraction Legacy counts, once
        // per dive (the token dedupes a replayed settle). A death counts nothing.
        const clanObjectiveCredit = legacyQualifyingClear
            ? await creditClanObjective({ player: playerName, activity: 'hollowGateDive', eventId: `hollow-gate:${token}`, replaySettledAt: previous?.settledAt })
            : null;
        const creditField = clanObjectiveCredit ? { clanObjectiveCredit } : {};
        await kv.del(runKey).catch(() => undefined);
        await retireHollowGatePresenceByRunKey(kv, runKey);
        // The run is over, so no rift card screen can still need its marker
        // (see clearHollowGateTilesMarker).
        await clearHollowGateTilesMarker(playerName, tilesMarker);
        if (result.alreadyReported) {
            await recordBetaMetric({
                event: 'hollow_gate.run_settle_replayed',
                playerName,
                source: outcome,
            });
            return res.status(200).json({ ok: true, outcome, alreadyReported: true, character: result.character, _saveVersion: result._saveVersion, ...creditField });
        }
        // Economy telemetry (I-19): one txn per currency the run kept, at its
        // end: the loot the run credited less the clawback. Not `credited`,
        // which is net of in-run spends that log their own sinks (consumables,
        // attunement, key forging) and so would count each spend twice. Can be
        // negative when the clawback takes back wallet gains the run never
        // credited. Unlisted: a full run touches up to seven currencies.
        for (const [currency, amount] of Object.entries(lootKept)) {
            if (amount !== 0) {
                void recordEconomyTxn({
                    txnId: `hollowgate:${playerName}:${token}:${currency}`, player: playerName, currency, delta: amount,
                    source: outcome === 'death' ? 'hollowgate.death' : 'hollowgate.extract',
                    balanceAfter: Number(result.character[currency] ?? 0),
                }, { list: false });
            }
        }
        await recordBetaMetric({
            event: outcome === 'death'
                ? 'hollow_gate.run_forfeited'
                : bossResolved
                    ? 'hollow_gate.run_completed'
                    : 'hollow_gate.run_extracted',
            playerName,
            source: `floor-${run.currentFloor ?? 1}-of-${run.floorDepth}`,
        });
        return res.status(200).json({
            ok: true,
            outcome,
            credited,
            fragmentsClampedTo,
            ...creditField,
            character: result.character,
            _saveVersion: result._saveVersion,
        });
        }, { failClosed: true, ttlSec: 30 });
    } catch (err) {
        console.error('[hollow-gate/settle]', safeLogValue(err));
        return res.status(500).json({ error: 'Internal server error.' });
    }
}
