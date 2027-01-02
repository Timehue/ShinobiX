import { hollowGateBossCleared } from '../../shared/hollow-gate-depth.js';
import { hollowGateSavedTokenMismatch, loadHollowGateRunForAction, readHollowGatePendingProof } from './_pending-operation.js';
import { repairHollowGateFloorProjection } from './_floor-projection.js';
import type { VercelRequest, VercelResponse } from '../_vercel.js';
import { isIncapacitated } from '../_elapsed-state.js';
import { kv } from '../_storage.js';
import { cors, safeName } from '../_utils.js';
import { authedPlayerOrAdmin } from '../_auth.js';
import { enforceRateLimit } from '../_ratelimit.js';
import { withKvLock } from '../_lock.js';
import { loadAdminCombatContent } from '../_admin-content.js';
import { augmentSaveWithForgedDefs } from '../_forged-item-registry.js';
import { readSoloPveSession, writeSoloPveSession } from '../solo-pve/_store.js';
import { discardFailedStart } from '../solo-pve/_discard-start.js';
import { hollowGateRunKey, HOLLOW_GATE_RUN_EXPIRED_MESSAGES } from './_run-token.js';
import {
    createHollowGateCombatBinding,
    hollowGateCombatBindingKey,
    hollowGateEncounterKey,
    HOLLOW_GATE_COMBAT_TTL_SECONDS,
    HOLLOW_GATE_MAX_COMBATS_PER_FLOOR,
    isHollowGateCombatKind,
    normalizeHollowGateNodeId,
} from './_combat-session.js';
import { loadAiFightProfile } from '../missions/_ai-fight-encounter.js';
import { soloPveSessionForResponse } from '../solo-pve/_session.js';
import { buildHollowGateSoloPveEncounter } from './_encounter.js';
import { recordBetaMetric } from '../_beta-metrics.js';
import { findTowerBattleStartConflict, towerBattleActiveErrorBody } from '../_tower-battle-guard.js';
import { hollowGateManifestNode, hollowGatePositionNodeId } from './_floor-manifest.js';
import { retireUnstartedHollowGatePetBinding } from './_pet-authority.js';
import { settleHeldFights } from '../pve/_held-fights.js';
import { hollowGateWandererForNode } from './_wanderers.js';
import { readPatrol } from './_party-patrol.js';
import { bindExpeditionCombat } from '../dungeon/_expedition-combat.js';
import { hollowGateWandererFriendly, hollowGateWandererDistance } from '../../shared/hollow-gate-wanderers.js';

type StartOutcome =
    | { status: number; body: Record<string, unknown> }
    | null;

/** Start or resume one run-bound Hollow Gate shinobi encounter. */
export default async function handler(req: VercelRequest, res: VercelResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') return res.status(405).end();
    try {
        const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body ?? {});
        const playerName = safeName(String(body.playerName ?? ''));
        const token = String(body.token ?? '').slice(0, 64);
        const floor = Math.floor(Number(body.floor));
        const kind = body.kind;
        const combatMode = body.mode === 'pet' ? 'pet' : 'solo-pve';
        const nodeId = normalizeHollowGateNodeId(body.nodeId);
        if (!playerName || !token || !nodeId || !Number.isFinite(floor) || !isHollowGateCombatKind(kind)) {
            return res.status(400).json({ error: 'Invalid Hollow Gate encounter.' });
        }
        if (!nodeId.startsWith(`floor:${floor}:`)) return res.status(400).json({ error: 'Encounter node/floor mismatch.' });
        if (!enforceRateLimit(req, res, 'hollow-gate-combat-start-preauth', (20) * 20, 60_000)) return;

        const identity = await authedPlayerOrAdmin(req, playerName);
        if (!identity) return res.status(401).json({ error: 'Authentication required.' });
        if (!identity.admin && identity.name !== playerName) return res.status(403).json({ error: 'Not your run.' });
        if (!enforceRateLimit(req, res, 'hollow-gate-combat-start', 20, 60_000, identity.admin ? playerName : identity.name)) return;
        if (!identity.admin && combatMode === 'solo-pve' && await findTowerBattleStartConflict([playerName])) {
            return res.status(409).json(towerBattleActiveErrorBody());
        }

        const runKey = hollowGateRunKey(playerName, token);
        const outcome = await withKvLock<StartOutcome>(runKey, async () => {
            const run = await loadHollowGateRunForAction(kv, runKey, playerName, token);
            if (!run) return { status: 409, body: { error: HOLLOW_GATE_RUN_EXPIRED_MESSAGES.combatStart } };
            if (run.playerName !== playerName) return { status: 403, body: { error: 'Not your run.' } };
            // Only the saved run token is compared here, so read just that field;
            // the whole save is read once, below, to seed the fight.
            const savedRunToken = await readHollowGatePendingProof(kv, playerName);
            if (savedRunToken && hollowGateSavedTokenMismatch(savedRunToken, token)) {
                return { status: 409, body: { error: 'This Hollow Gate token does not match your active dive.' } };
            }
            if (!run.chosenAugmentId) return { status: 409, body: { error: 'Choose the sealed augment before entering combat.' } };
            // One-time migration for runs minted before currentFloor was sealed:
            // adopt the client's already-saved floor, then persist it below.
            const currentFloor = run.currentFloor == null
                ? Math.max(1, Math.min(run.floorDepth, floor))
                : Math.max(1, Math.floor(Number(run.currentFloor) || 1));
            if (floor !== currentFloor || floor > run.floorDepth) return { status: 409, body: { error: 'The encounter floor does not match the sealed run progress.' } };
            if (kind === 'boss' && floor !== run.floorDepth) {
                return { status: 409, body: { error: 'The floor boss is not available before the sealed final floor.' } };
            }

            // Set when this request re-seals an untouched pet duel as a shinobi
            // fight for the same encounter (see _pet-authority.ts).
            let replacedPetDuelRunId: string | null = null;
            if (run.activeEncounter) {
                const active = run.activeEncounter;
                const activeBinding = await kv.get<ReturnType<typeof createHollowGateCombatBinding>>(hollowGateCombatBindingKey(active.runId));
                const sameEncounter = active.floor === floor && active.nodeId === nodeId && active.kind === kind;
                if (sameEncounter && activeBinding?.combatMode === combatMode && activeBinding.status === 'active') {
                    const activeSession = combatMode === 'solo-pve' ? await readSoloPveSession(active.runId) : null;
                    if (combatMode === 'solo-pve' && !activeSession) {
                        return { status: 409, body: { error: 'The active Hollow Gate combat session expired.' } };
                    }
                    return {
                        status: 200,
                        body: {
                            ok: true,
                            resumed: true,
                            runId: active.runId,
                            combatMode,
                            ...(activeSession ? { session: soloPveSessionForResponse(activeSession) } : {}),
                        },
                    };
                }
                // The browser may ask to fight an open pet duel as a shinobi. It
                // is checked below and retired only once this request can bind
                // its replacement, so a refusal leaves the pet duel intact.
                if (sameEncounter && combatMode === 'solo-pve'
                    && activeBinding?.combatMode === 'pet' && activeBinding.status === 'active') {
                    replacedPetDuelRunId = active.runId;
                } else if (activeBinding?.status === 'active') {
                    return { status: 409, body: { error: 'Finish the active Hollow Gate encounter before moving.' } };
                }
                run.activeEncounter = null;
            }

            const resolved = Array.isArray(run.resolvedEncounterIds) ? run.resolvedEncounterIds : [];
            const encounterKey = hollowGateEncounterKey(floor, kind, nodeId);
            if (resolved.includes(encounterKey)) return { status: 409, body: { error: 'That encounter was already resolved.' } };
            if (kind === 'boss' && hollowGateBossCleared(resolved, floor)) {
                return { status: 409, body: { error: 'The floor boss was already resolved.' } };
            }
            if (resolved.filter((entry) => entry.startsWith(`${floor}:`)).length >= HOLLOW_GATE_MAX_COMBATS_PER_FLOOR) {
                return { status: 429, body: { error: 'The sealed floor encounter limit was reached.' } };
            }

            // A shinobi fight is seeded from the save, so every other fight this
            // player is holding is settled first (api/pve/_held-fights.ts). The
            // dive's own open encounter was resumed or refused above.
            if (combatMode === 'solo-pve') {
                const held = await settleHeldFights(playerName);
                if (!held.ok) return { status: held.status, body: { error: held.error, reason: held.reason } };
            }

            const projected = await repairHollowGateFloorProjection(playerName, token, { ...run, currentFloor });
            if (!projected.ok) return { status: projected.status, body: { error: projected.error } };
            const save = await augmentSaveWithForgedDefs(projected.record);
            const char = save?.character as Record<string, unknown> | undefined;
            if (!save || !char) return { status: 404, body: { error: 'Player save not found.' } };
            if (isIncapacitated(char)) {
                return { status: 409, body: { error: 'You cannot enter combat while hospitalized.' } };
            }

            const savedRun = char.hollowGateRun && typeof char.hollowGateRun === 'object'
                ? char.hollowGateRun as Record<string, unknown>
                : null;
            if (!savedRun || savedRun.runToken !== token || savedRun.serverSeed !== run.seed || Math.floor(Number(savedRun.floor)) !== currentFloor) {
                return { status: 409, body: { error: 'The saved shrine floor does not match the sealed run.' } };
            }
            const personal = hollowGateWandererForNode(run, nodeId);
            const wanderer = personal && !run.pendingAmbush && run.patrolRoom
                ? (await readPatrol(run, token))?.find(n => n.nodeId === nodeId) ?? personal : personal;
            if (wanderer) {
                if (run.pendingAmbush && run.pendingAmbush.nodeId !== nodeId) return { status: 409, body: { error: 'Resolve the pending sealed encounter before challenging another hunter.' } };
                const manifest = run.floorManifests?.[String(currentFloor)];
                const playerTile = manifest && run.position ? run.position.y * manifest.width + run.position.x : -1;
                if (!manifest || playerTile < 0 || hollowGateWandererFriendly(wanderer) || wanderer.spent || kind !== 'battle'
                    || hollowGateWandererDistance(playerTile, wanderer.tile, manifest.width) > 1) {
                    return { status: 409, body: { error: 'That hunter is not within reach on the sealed floor.' } };
                }
                if (combatMode !== 'solo-pve') return { status: 409, body: { error: 'Human hunters must be fought as a shinobi.' } };
            } else if (nodeId.includes(':tile:')) {
                const expectedTileKind = kind === 'beast' ? 'pet_battle' : kind;
                const manifest = run.floorManifests?.[String(currentFloor)];
                if (hollowGatePositionNodeId(manifest, run.position) !== nodeId
                    || hollowGateManifestNode(manifest, nodeId) !== expectedTileKind) {
                    return { status: 409, body: { error: 'The encounter node does not match the sealed shrine floor.' } };
                }
            } else if (!replacedPetDuelRunId
                && (!run.pendingAmbush || run.pendingAmbush.nodeId !== nodeId || run.pendingAmbush.kind !== kind)) {
                // (A replaced pet duel already consumed this sealed ambush when
                // its own binding was created for the same node and kind.)
                return { status: 409, body: { error: 'Only the server-sealed threat encounter may use a non-tile identity.' } };
            }
            if (replacedPetDuelRunId && !await retireUnstartedHollowGatePetBinding({ runId: replacedPetDuelRunId, playerName })) {
                return { status: 409, body: { error: 'This pet duel has already begun. Finish it before fighting the encounter yourself.' } };
            }
            const binding = createHollowGateCombatBinding({
                playerName,
                token,
                floor,
                nodeId,
                kind,
                combatMode,
                secondWindArmed: run.secondWindArmed === true && savedRun?.runToken === token,
            });

            if (wanderer) binding.enemyProfileId = `hollow-hunter-${wanderer.role}-f${floor}`;
            try {
                const session = combatMode === 'solo-pve'
                    ? buildHollowGateSoloPveEncounter({ binding, run, save, now: binding.createdAt, admin: await loadAdminCombatContent(),
                        namedBossProfile: kind === 'boss' && run.bossProfileId ? await loadAiFightProfile(run.bossProfileId) : null })
                    : null;
                if (session && run.paidRelay && !run.variantId && (wanderer || kind === 'boss' || nodeId.includes(':tile:'))) {
                    await bindExpeditionCombat(session, token, body.relayCode,
                        { activity: 'hollow', seed: run.seed, floor, node: nodeId, kind });
                }
                if (session) await writeSoloPveSession(session);
                await kv.set(hollowGateCombatBindingKey(binding.runId), binding, { ex: HOLLOW_GATE_COMBAT_TTL_SECONDS });
                await kv.set(runKey, { ...run, currentFloor, pendingAmbush: null, activeEncounter: {
                    runId: binding.runId,
                    nodeId: binding.nodeId,
                    floor: binding.floor,
                    kind: binding.kind,
                    enemyProfileId: binding.enemyProfileId,
                    createdAt: binding.createdAt,
                } });
            } catch (error) {
                // Outside the lock context, which the error may have poisoned
                // (see discardFailedStart).
                await discardFailedStart({ playerName, sessionId: binding.runId, keys: [hollowGateCombatBindingKey(binding.runId)] });
                throw error;
            }
            const session = combatMode === 'solo-pve' ? await readSoloPveSession(binding.runId) : null;
            return { status: 200, body: { ok: true, runId: binding.runId, combatMode, ...(session ? { session } : {}) } };
        }, { failClosed: true, ttlSec: 10 });

        if (!outcome) return res.status(503).json({ error: 'The Hollow Gate is busy. Retry shortly.' });
        if (outcome.status === 200) {
            await recordBetaMetric({
                event: outcome.body.resumed === true ? 'hollow_gate.combat_resumed' : 'hollow_gate.combat_started',
                playerName,
                source: `${combatMode}:floor-${floor}:${String(kind)}`,
            });
        }
        return res.status(outcome.status).json(outcome.body);
    } catch (err) {
        console.error('[hollow-gate/combat-start]', err);
        return res.status(500).json({ error: 'Internal server error.' });
    }
}
