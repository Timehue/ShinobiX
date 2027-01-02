import type { VercelRequest, VercelResponse } from '../_vercel.js';
import { kv } from '../_storage.js';
import { authedPlayerOrAdmin } from '../_auth.js';
import { withKvLock } from '../_lock.js';
import { enforceRateLimit } from '../_ratelimit.js';
import { cors, safeName } from '../_utils.js';
import { writeVersionedPlayerSaveWithStore } from '../save/_mutate-player-save.js';
import { hollowGatePendingOperationOf, hollowGateSavedTokenMismatch, makeHollowGatePendingOperation, recoverHollowGatePendingOperation } from './_pending-operation.js';
import { HG_CLAWBACK_KEYS, hollowGateRunKey, HOLLOW_GATE_RUN_EXPIRED_MESSAGES, type HollowGateRunToken, type HgCurrencyKey } from './_run-token.js';
import { hollowGateRunLootKept, normalizeHollowGateLedger } from './_ledger.js';
import { hollowGateMarkVisited } from './_floor-manifest.js';
import { recordEconomyTxn } from '../_economy.js';

type Action = 'reignite' | 'skeleton-key' | 'hollow-ward' | 'diviner-eye' | 'sanctify' | 'arm-second-wind';
/** Hollow Shard prices (2026-10 rebalance #26), re-priced with the 0.6x shard
 *  faucets so a run-saver is a choice: at 14 shards, Sanctify made a ~31k haul
 *  death-proof by reflex. Client mirror: lib/hollow-gate-shards.ts (its
 *  `second-wind` is `arm-second-wind` here), pinned by _consumable-cost-parity.test.ts. */
export const HOLLOW_GATE_CONSUMABLE_COSTS: Readonly<Record<Action, number>> = {
    reignite: 10,
    'skeleton-key': 15,
    'hollow-ward': 25,
    'diviner-eye': 25,
    sanctify: 40,
    'arm-second-wind': 60,
};
const COSTS = HOLLOW_GATE_CONSUMABLE_COSTS;
const num = (value: unknown): number => Number.isFinite(Number(value)) ? Number(value) : 0;
const currentStep = (run: HollowGateRunToken) => Math.max(0, Math.floor(num(run.stepVersion)));
const publicRunState = (run: HollowGateRunToken) => ({
    keys: Math.max(0, Math.floor(num(run.keys))),
    torch: Math.max(0, Math.floor(num(run.torch))),
    threat: Math.max(0, Math.floor(num(run.threat))),
    wardSteps: Math.max(0, Math.floor(num(run.wardSteps))),
    divinerUsed: run.divinerUsed === true,
    secondWindArmed: run.secondWindArmed === true,
});

function isAction(value: unknown): value is Action {
    return value === 'reignite' || value === 'skeleton-key' || value === 'hollow-ward'
        || value === 'diviner-eye' || value === 'sanctify' || value === 'arm-second-wind';
}

/** Authoritative settlement-affecting Hollow Shard consumables. */
export default async function handler(req: VercelRequest, res: VercelResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') return res.status(405).end();
    try {
        const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body ?? {});
        const playerName = safeName(String(body.playerName ?? ''));
        const token = String(body.token ?? '').slice(0, 64);
        const action = body.action;
        const requestId = typeof body.requestId === 'string' && /^[A-Za-z0-9:_-]{8,96}$/.test(body.requestId) ? body.requestId : '';
        if (!playerName || !token || !requestId || !isAction(action)) return res.status(400).json({ error: 'Invalid Hollow Gate consumable.' });
        if (!enforceRateLimit(req, res, 'hollow-gate-consumable-preauth', (30) * 20, 60_000)) return;
        const identity = await authedPlayerOrAdmin(req, playerName);
        if (!identity) return res.status(401).json({ error: 'Authentication required.' });
        if (!identity.admin && identity.name !== playerName) return res.status(403).json({ error: 'Not your run.' });
        if (!enforceRateLimit(req, res, 'hollow-gate-consumable', 30, 60_000, identity.admin ? playerName : identity.name)) return;

        const runKey = hollowGateRunKey(playerName, token);
        const result = await withKvLock(runKey, async () => {
            let run = await kv.get<HollowGateRunToken>(runKey);
            run = await recoverHollowGatePendingOperation(kv, runKey, run, playerName, token);
            const floor = Math.max(1, Math.floor(Number(run?.currentFloor) || 1));
            if (run && body.floor !== undefined && body.floor !== floor) {
                return { status: 409, body: { error: 'The floor changed. Check your relics before trying again.' } };
            }
            const replayRecord = await kv.get<Record<string, unknown>>(`save:${playerName}`);
            const replayCharacter = replayRecord?.character as Record<string, unknown> | undefined;
            const proof = hollowGatePendingOperationOf(replayCharacter, token);
            if (proof?.kind === 'consumable' && proof.id === requestId) {
                if (proof.response.action !== action) return { status: 409, body: { error: 'The consumable request does not match its committed action.' } };
                const response: Record<string, unknown> = { ...proof.response, requestId, floor, alreadyReported: true,
                    character: replayCharacter, _saveVersion: Number(replayRecord?._saveVersion ?? 0) };
                delete response.runState;
                delete response.entryCurrencies;
                delete response.secondWindArmed;
                if (run && replayCharacter && !hollowGateSavedTokenMismatch(replayCharacter, token)) {
                    response.stepVersion = currentStep(run);
                    response.runState = publicRunState(run);
                    response.entryCurrencies = run.entryCurrencies;
                    response.secondWindArmed = run.secondWindArmed === true;
                }
                return { status: 200, body: response };
            }
            if (!run || run.playerName !== playerName) return { status: 409, body: { error: HOLLOW_GATE_RUN_EXPIRED_MESSAGES.consumable } };
            if (!run.chosenAugmentId) return { status: 409, body: { error: 'Choose the sealed augment before using relics.' } };
            const recent = Array.isArray(run.recentConsumableIds) ? run.recentConsumableIds : [];
            if (recent.includes(requestId)) {
                const record = await kv.get<Record<string, unknown>>(`save:${playerName}`);
                return { status: 200, body: {
                    ok: true,
                    action, requestId, floor,
                    alreadyReported: true,
                    character: record?.character ?? null,
                    entryCurrencies: run.entryCurrencies,
                    secondWindArmed: run.secondWindArmed === true,
                    stepVersion: currentStep(run),
                    runState: publicRunState(run),
                    _saveVersion: Number(record?._saveVersion ?? 0),
                } };
            }
            if (run.activeEncounter || run.pendingAmbush) return { status: 409, body: { error: 'Finish the active encounter first.' } };
            if (action === 'arm-second-wind' && run.secondWindArmed) return { status: 409, body: { error: 'Second Wind is already armed.' } };
            if (action === 'diviner-eye' && run.divinerUsed) return { status: 409, body: { error: "Diviner's Eye was already used this floor." } };
            if (action === 'reignite' && num(run.torch) >= 10) return { status: 409, body: { error: 'The Torch of Reiki is already full.' } };

            const saveKey = `save:${playerName}`;
            const saved = await withKvLock(saveKey, async () => {
                const record = await kv.get<Record<string, unknown>>(saveKey);
                const char = record?.character as Record<string, unknown> | undefined;
                if (!record || !char) return null;
                const savedRun = char.hollowGateRun && typeof char.hollowGateRun === 'object'
                    ? char.hollowGateRun as Record<string, unknown>
                    : null;
                if (hollowGateSavedTokenMismatch(char, token)) return { error: 'The saved run does not match the sealed run.' };

                const cost = COSTS[action];
                if (num(char.hollowShards) < cost) return { error: 'Not enough Hollow Shards.' };
                const nextChar: Record<string, unknown> = { ...char, hollowShards: Math.max(0, Math.floor(num(char.hollowShards) - cost)) };
                let nextRun: HollowGateRunToken = { ...run };
                let nextSavedRun: Record<string, unknown> | null = savedRun ? { ...savedRun } : null;
                // What Sanctify banks of the run so far (economy telemetry, below).
                const sanctified: Partial<Record<HgCurrencyKey, number>> = {};
                if (action === 'sanctify') {
                    const entry = {} as Partial<Record<HgCurrencyKey, number>>;
                    for (const key of HG_CLAWBACK_KEYS) entry[key] = Math.max(0, Math.floor(num(nextChar[key])));
                    const ledger = normalizeHollowGateLedger(nextRun);
                    // Sanctify keeps everything (nothing is clawed back), so the
                    // run banks its whole ledger credit so far.
                    for (const key of HG_CLAWBACK_KEYS) {
                        const kept = hollowGateRunLootKept(nextChar[key], nextChar[key], ledger.currencies[key]);
                        if (kept !== 0) sanctified[key] = kept;
                    }
                    nextRun = {
                        ...nextRun,
                        entryCurrencies: entry,
                        serverCreditedCurrencies: {},
                        rewardLedger: { ...ledger, currencies: {} },
                    };
                    if (nextSavedRun) nextSavedRun = { ...nextSavedRun, entryCurrencies: entry };
                } else if (action === 'arm-second-wind') {
                    nextRun = { ...nextRun, secondWindArmed: true };
                    if (nextSavedRun) nextSavedRun = { ...nextSavedRun, secondWindArmed: true };
                } else if (action === 'reignite') {
                    nextRun = { ...nextRun, torch: 10 };
                    if (nextSavedRun) nextSavedRun = { ...nextSavedRun, torch: 10 };
                } else if (action === 'skeleton-key') {
                    nextRun = { ...nextRun, keys: Math.max(0, Math.floor(num(nextRun.keys))) + 1 };
                    if (nextSavedRun) nextSavedRun = { ...nextSavedRun, keys: nextRun.keys };
                } else if (action === 'hollow-ward') {
                    nextRun = { ...nextRun, threat: 0, wardSteps: 6 };
                    if (nextSavedRun) nextSavedRun = { ...nextSavedRun, threat: 0, wardSteps: 6 };
                } else if (action === 'diviner-eye') {
                    nextRun = { ...nextRun, divinerUsed: true };
                    const manifest = run.floorManifests?.[String(Math.max(1, Math.floor(Number(run.currentFloor) || 1)))];
                    if (manifest) nextRun.divinerVisitedTiles = hollowGateMarkVisited(run.divinerVisitedTiles, manifest, run.position ?? manifest.spawn);
                    if (nextSavedRun) nextSavedRun = { ...nextSavedRun, diviner: true };
                }
                nextRun = { ...nextRun, recentConsumableIds: [...recent, requestId].slice(-64) };
                if (nextSavedRun) nextChar.hollowGateRun = nextSavedRun;
                nextChar.hollowGatePendingOperation = makeHollowGatePendingOperation({
                    token, kind: 'consumable', id: requestId, before: run, after: nextRun,
                    response: { ok: true, action, entryCurrencies: nextRun.entryCurrencies,
                        secondWindArmed: nextRun.secondWindArmed === true, runState: publicRunState(nextRun) },
                });
                const updated = await writeVersionedPlayerSaveWithStore(kv, saveKey, record, nextChar, {}, {
                    hollowGateCurrencySource: action === 'sanctify' ? 'checkpoint' : 'run',
                });
                // Economy telemetry (I-19), after the commit. The Hollow Shards
                // this consumable cost are a sink of their own; settle logs the
                // run's loot without netting spends out. Sanctify also re-seals
                // the entry baseline and empties the run ledger, so the loot the
                // run credited up to here can never reach settle: record it here.
                const shardsSpent = Math.max(0, Math.floor(num(char.hollowShards))) - Math.max(0, Math.floor(num(nextChar.hollowShards)));
                if (shardsSpent > 0) {
                    void recordEconomyTxn({
                        txnId: `hollowgate-consumable:${playerName}:${requestId}`, player: playerName, currency: 'hollowShards', delta: -shardsSpent,
                        source: 'hollowgate.consumable',
                        balanceAfter: Number((updated.record.character as Record<string, unknown>).hollowShards ?? 0),
                    }, { list: false });
                }
                for (const [currency, amount] of Object.entries(sanctified)) {
                    void recordEconomyTxn({
                        txnId: `hollowgate-sanctify:${playerName}:${requestId}:${currency}`, player: playerName, currency, delta: amount,
                        source: 'hollowgate.sanctify',
                        balanceAfter: Number((updated.record.character as Record<string, unknown>)[currency] ?? 0),
                    }, { list: false });
                }
                await recoverHollowGatePendingOperation(kv, runKey, run, playerName, token);
                return {
                    character: updated.record.character,
                    saveVersion: updated._saveVersion,
                    entryCurrencies: nextRun.entryCurrencies,
                    secondWindArmed: nextRun.secondWindArmed === true,
                    runState: publicRunState(nextRun),
                };
            }, { failClosed: true, ttlSec: 10 });
            if (!saved) return { status: 404, body: { error: 'Player save not found.' } };
            if ('error' in saved) return { status: 409, body: { error: saved.error } };
            return { status: 200, body: {
                ok: true,
                action, requestId, floor,
                character: saved.character,
                entryCurrencies: saved.entryCurrencies,
                secondWindArmed: saved.secondWindArmed,
                stepVersion: currentStep(run),
                runState: saved.runState,
                _saveVersion: saved.saveVersion,
            } };
        }, { failClosed: true, ttlSec: 10 });
        return res.status(result.status).json(result.body);
    } catch (error) {
        console.error('[hollow-gate/use-consumable]', error);
        return res.status(500).json({ error: 'Internal server error.' });
    }
}
