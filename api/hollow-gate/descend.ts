import { makeHollowGatePendingOperation, recoverHollowGatePendingOperation } from './_pending-operation.js';
import { hollowGateFloorProjection, repairHollowGateFloorProjection } from './_floor-projection.js';
import { mutatePlayerSave } from '../save/_mutate-player-save.js';
import type { VercelRequest, VercelResponse } from '../_vercel.js';
import { kv } from '../_storage.js';
import { cors, safeName } from '../_utils.js';
import { authedPlayerOrAdmin } from '../_auth.js';
import { enforceRateLimit } from '../_ratelimit.js';
import { withKvLock } from '../_lock.js';
import {
    hollowGateRunKey,
    HOLLOW_GATE_RUN_EXPIRED_MESSAGES,
    type HollowGateRunToken,
} from './_run-token.js';
import { recordBetaMetric } from '../_beta-metrics.js';
import { recordEconomyTxn } from '../_economy.js';
import { hollowGateManifestNode, hollowGatePositionNodeId } from './_floor-manifest.js';
import { HOLLOW_GATE_STAIR_TORCH, hollowGateAffixById, hollowGateBossCleared, hollowGateNextDepthCap } from '../../shared/hollow-gate-depth.js';
import { applyHollowGateDepthReached } from './_depth.js';
import { upsertHollowGateDepthBoard } from './_depth-board.js';
import { weekKey } from '../missions/_weekly-board.js';

/** Advance the sealed run exactly one floor. Client map state is presentation;
 * combat-start accepts only this server-owned currentFloor. */
export default async function handler(req: VercelRequest, res: VercelResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') return res.status(405).end();
    try {
        const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body ?? {});
        const playerName = safeName(String(body.playerName ?? ''));
        const token = String(body.token ?? '').slice(0, 64);
        const rawFromFloor = Number(body.fromFloor);
        if (!playerName || !token || !Number.isInteger(rawFromFloor) || rawFromFloor < 1) {
            return res.status(400).json({ error: 'Invalid Hollow Gate descent.' });
        }
        const fromFloor = rawFromFloor;
        if (!enforceRateLimit(req, res, 'hollow-gate-descend-preauth', (15) * 20, 60_000)) return;
        const identity = await authedPlayerOrAdmin(req, playerName);
        if (!identity) return res.status(401).json({ error: 'Authentication required.' });
        if (!identity.admin && identity.name !== playerName) return res.status(403).json({ error: 'Not your run.' });
        if (!enforceRateLimit(req, res, 'hollow-gate-descend', 15, 60_000, identity.admin ? playerName : identity.name)) return;

        const runKey = hollowGateRunKey(playerName, token);
        const result = await withKvLock(runKey, async () => {
            const run = await recoverHollowGatePendingOperation(kv, runKey, await kv.get<HollowGateRunToken>(runKey), playerName, token);
            if (!run) return { status: 409, body: { error: HOLLOW_GATE_RUN_EXPIRED_MESSAGES.descend } };
            if (!run.chosenAugmentId) return { status: 409, body: { error: 'Choose the sealed augment before descending.' } };
            const currentFloor = run.currentFloor == null
                ? Math.max(1, Math.min(run.floorDepth, fromFloor))
                : Math.max(1, Math.floor(Number(run.currentFloor) || 1));
            if (fromFloor < currentFloor) {
                const repaired = await repairHollowGateFloorProjection(playerName, token, run);
                if (!repaired.ok) return { status: repaired.status, body: { error: repaired.error } };
                return { status: 200, body: { ok: true, floor: currentFloor, floorDepth: run.floorDepth, alreadyAdvanced: true,
                    character: repaired.character, _saveVersion: repaired._saveVersion } };
            }
            if (fromFloor !== currentFloor) return { status: 409, body: { error: 'The staircase does not match the sealed floor.' } };
            if (run.activeEncounter || run.pendingAmbush) return { status: 409, body: {
                error: 'Finish the sealed Hollow Gate encounter before descending.',
                pendingAmbush: run.pendingAmbush ?? null,
            } };
            // The stair below a fallen boss (floors 5, 10, 15) opens the next
            // block of five floors (shared/hollow-gate-depth.ts). Its sealed
            // depth rises one block at a time, so the next boss guards its end.
            let floorDepth = run.floorDepth;
            if (currentFloor >= run.floorDepth) {
                const deeper = hollowGateNextDepthCap(run);
                if (!deeper) return { status: 409, body: { error: 'This is the sealed final floor.' } };
                const bossFallen = hollowGateBossCleared(run.resolvedEncounterIds, currentFloor);
                if (!bossFallen) return { status: 409, body: { error: 'The floor boss still guards the stair below.' } };
                floorDepth = deeper;
            } else {
                const manifest = run.floorManifests?.[String(currentFloor)];
                const nodeId = hollowGatePositionNodeId(manifest, run.position);
                if (hollowGateManifestNode(manifest, nodeId) !== 'descend') {
                    return { status: 409, body: { error: 'You have not reached the sealed staircase.' } };
                }
            }
            const nextFloor = currentFloor + 1;
            // Guttering Torch, the weekly affix, rekindles less.
            const stairTorch = hollowGateAffixById(run.weeklyAffixId)?.stairTorch ?? HOLLOW_GATE_STAIR_TORCH;
            const next: HollowGateRunToken = {
                ...run,
                floorDepth,
                currentFloor: nextFloor,
                position: undefined,
                threat: 0,
                wardSteps: 0,
                ...(run.hunterBreatherSteps !== undefined ? { hunterBreatherSteps: 0 } : {}),
                divinerUsed: false,
                pendingAmbush: null,
                torch: Math.min(10, Math.max(0, Math.floor(Number(run.torch) || 0)) + stairTorch),
            };
            const response = { ok: true, floor: nextFloor, floorDepth };
            // Save-first proof: an interrupted run-row commit is repaired before
            // any other run action, including a replay of this staircase. The
            // Deepest Floor record and a first-arrival milestone ride the same
            // write, so a replayed stair (alreadyAdvanced above) never repays.
            const saved = await mutatePlayerSave(playerName, ({ character }) => {
                const projected = hollowGateFloorProjection(character, token, { ...run, currentFloor, floorDepth }, nextFloor);
                if (!projected.ok) return projected;
                const reached = applyHollowGateDepthReached(character, nextFloor);
                return { ok: true as const, character: { ...reached.character, hollowGateRun: { ...projected.projection,
                    torch: next.torch, threat: next.threat, wardSteps: next.wardSteps, diviner: false },
                    hollowGatePendingOperation: makeHollowGatePendingOperation({ token, kind: 'event',
                        id: `descend:${currentFloor}`, before: run, after: next, response }),
                }, value: reached.milestone };
            });
            if (!saved.ok) return { status: saved.status, body: { error: saved.error } };
            // Economy telemetry (I-19): a depth milestone pays once per account,
            // so its txn id is the account and floor.
            for (const currency of ['fateShards', 'hollowShards'] as const) {
                const amount = saved.value?.[currency] ?? 0;
                if (amount > 0) {
                    void recordEconomyTxn({
                        txnId: `hollowgate-depth:${playerName}:${saved.value!.floor}:${currency}`, player: playerName, currency,
                        delta: amount, source: 'hollowgate.depth_milestone',
                        balanceAfter: Number((saved.character as Record<string, unknown>)[currency] ?? 0),
                    }, { list: false });
                }
            }
            await recoverHollowGatePendingOperation(kv, runKey, run, playerName, token);
            return { status: 200, body: { ...response, ...(saved.value ? { milestone: saved.value } : {}),
                character: saved.character, _saveVersion: saved._saveVersion } };
        }, { failClosed: true, ttlSec: 10 });
        if (result.status === 200 && result.body.alreadyAdvanced !== true) {
            // The weekly Deepest Floor board: best-effort, outside the run lock.
            const character = result.body.character as Record<string, unknown> | undefined;
            const reachedFloor = Math.floor(Number(result.body.floor) || 0);
            if (character && reachedFloor > 0) {
                const now = Date.now();
                await upsertHollowGateDepthBoard({
                    slug: playerName, name: String(character.name ?? playerName), floor: reachedFloor, at: now,
                    ...(typeof character.village === 'string' ? { village: character.village } : {}),
                    ...(Number.isFinite(Number(character.level)) ? { level: Math.floor(Number(character.level)) } : {}),
                }, weekKey(now));
            }
            await recordBetaMetric({
                event: 'hollow_gate.floor_descended',
                playerName,
                source: `floor:${String(result.body.floor ?? fromFloor + 1)}`,
            });
        }
        return res.status(result.status).json(result.body);
    } catch (error) {
        console.error('[hollow-gate/descend]', error);
        return res.status(500).json({ error: 'The Hollow Gate staircase failed to seal.' });
    }
}
