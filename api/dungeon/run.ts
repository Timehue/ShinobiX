import { safeLogValue } from '../_safe-log.js';
import { randomUUID } from 'node:crypto';
import { bumpLegacyStats } from '../_legacy-track.js';
import type { VercelRequest, VercelResponse } from '../_vercel.js';
import { authedPlayerOrAdmin } from '../_auth.js';
import { enforceRateLimitKv } from '../_ratelimit.js';
import { recordEconomyTxn } from '../_economy.js';
import { creditClanObjective } from '../clan/_objective-credit.js';
import { cors, safeName } from '../_utils.js';
import { mutatePlayerSave } from '../save/_mutate-player-save.js';
import {
    cleanDungeonProbeRequestId,
    DUNGEON_CLEAR_REWARD,
    freeDungeonProbeReceipt,
    FREE_DUNGEON_DAILY_PROBE_LIMIT,
    mutateDungeonRun,
    resolveFreeDungeonMiss,
    unresolvedFreeDungeonMiss,
} from './_run.js';
import { sectorPresenceBlock } from '../_sector-presence-gate.js';
import { kv } from '../_storage.js';
import { LockContendedError } from '../_lock.js';
import { cleanPetEncounterPointer, petEncounterRequestKey, petEncounterPointerIsResolved } from '../pet/_encounter-pointer.js';
import { readActivePetEncounter } from '../pet/_active-encounter.js';
import { prepareTrailSeat } from './_seal-relay.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
    cors(res, req); if (req.method === 'OPTIONS') return res.status(200).end(); if (req.method !== 'POST') return res.status(405).end();
    try {
        const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body ?? {}); const playerName = safeName(String(body.playerName ?? ''));
        if (!playerName) return res.status(400).json({ error: 'Invalid player.' });
        const identity = await authedPlayerOrAdmin(req, playerName); if (!identity) return res.status(401).json({ error: 'Authentication required.' });
        if (!identity.admin && identity.name !== playerName) return res.status(403).json({ error: 'Not your dungeon run.' });
        const action = typeof body.action === 'string' ? body.action : '';
        const requestId = cleanDungeonProbeRequestId(body.requestId);
        if (action === 'probe-free' && !requestId && !identity.admin) {
            return res.status(400).json({ error: 'A stable dungeon probe requestId is required.' });
        }
        if (!identity.admin && !(await enforceRateLimitKv(req, res, action === 'probe-free' ? 'dungeon-probe' : 'dungeon-run', action === 'probe-free' ? 180 : 20, 60_000, identity.name))) return;
        let failureReason: string | undefined;
        const result = await mutatePlayerSave<Record<string, unknown>>(playerName, async ({ character }) => {
            const activeBefore = character.activeDungeonRun && typeof character.activeDungeonRun === 'object'
                ? character.activeDungeonRun as Record<string, unknown>
                : null;
            const priorProbe = action === 'probe-free' ? freeDungeonProbeReceipt(character, requestId) : null;
            const pendingMiss = action === 'probe-free' ? unresolvedFreeDungeonMiss(character) : null;
            const activePet = action === 'probe-free'
                ? cleanPetEncounterPointer(await readActivePetEncounter(playerName))
                : null;
            const petResolved = activePet && petEncounterPointerIsResolved(activePet,
                await kv.get(petEncounterRequestKey(playerName, activePet.requestId)));
            if (action === 'probe-free' && activePet?.playerName.toLowerCase() === playerName.toLowerCase()
                && (!petResolved || activePet.requestId === requestId)) {
                // One discovery operation owns the pipeline. If another device
                // starts at the dungeon probe while an older pet result awaits,
                // rebound directly to that pet authority instead of minting a
                // second dungeon miss that would deadlock the two request IDs.
                // A stale terminal pointer can coexist with a newer admitted
                // miss. Its exact retry may only reconcile its own discovery.
                const reconciled = pendingMiss && (!petResolved || pendingMiss.requestId === activePet.requestId)
                    ? resolveFreeDungeonMiss(character, pendingMiss.requestId)
                    : character;
                return {
                    ok: true as const,
                    character: reconciled,
                    value: {
                        token: '',
                        found: false,
                        alreadyApplied: true,
                        requestId: activePet.requestId,
                        sector: activePet.sector,
                        handoff: 'pet',
                    },
                    write: reconciled !== character,
                };
            }
            // A committed discovery replays from its sealed sector even after
            // movement or a reload. Presence is required only for a NEW probe.
            if (action === 'probe-free' && !identity.admin
                && !(activeBefore?.entry === 'free' && activeBefore.token)) {
                if (priorProbe || pendingMiss) {
                    // Exact hit/miss replay is already presence-authorized by
                    // the original probe and must survive movement/reconnect.
                } else {
                    const presenceBlock = sectorPresenceBlock(playerName, body.sector);
                    if (presenceBlock) {
                        failureReason = presenceBlock.reason;
                        return { ok: false as const, status: presenceBlock.status, error: presenceBlock.error };
                    }
                }
            }
            const now = Date.now();
            const out = mutateDungeonRun(character, body.action, body.token, randomUUID().replaceAll('-', ''), now, Math.random(), body.sector, requestId || `admin_${randomUUID().replaceAll('-', '')}`, body.presentationEventId);
            if (!out.ok) {
                failureReason = out.reason;
                let error: string = out.reason;
                if (action === 'probe-free') {
                    if (out.reason === 'dungeon-probe-not-earned') {
                        const today = new Date(now).toISOString().slice(0, 10);
                        const atDailyLimit = character.serverFreeDungeonProbeDate === today
                            && Number(character.serverFreeDungeonProbesToday) >= FREE_DUNGEON_DAILY_PROBE_LIMIT;
                        if (atDailyLimit) {
                            failureReason = 'daily-limit';
                            error = 'Daily hidden-dungeon search limit reached. Searches reset at midnight UTC.';
                        } else {
                            error = 'Finish or recover your previous exploration before searching for another hidden dungeon.';
                        }
                    } else if (out.reason === 'active-dungeon-conflict') {
                        error = 'Finish or leave your active dungeon before searching for another hidden dungeon.';
                    } else if (out.reason === 'dungeon-level-required') {
                        error = 'Hidden-dungeon searches unlock at level 50.';
                    }
                }
                if (action === 'start') {
                    if (out.reason === 'dungeon-pet-required') error = 'Carry a pet before opening a relic dungeon. Your Dungeon Key was not used.';
                    else if (out.reason === 'dungeon-key-required') error = 'You need this element\'s key or a Dungeon Key to open this relic dungeon.';
                    else if (out.reason === 'dungeon-element-required') error = 'Choose which elemental dungeon to open.';
                }
                return { ok: false as const, status: 409, error };
            }
            const activeAfter = out.character.activeDungeonRun && typeof out.character.activeDungeonRun === 'object'
                ? out.character.activeDungeonRun as Record<string, unknown>
                : null;
            const join = action === 'start' && !out.alreadyApplied && body.relayCode != null;
            const seat = join ? await prepareTrailSeat(playerName, out.token, body.relayCode,
                { activity: 'dungeon', element: activeAfter?.element }) : null;
            if (join) {
                if (!activeAfter || seat?.activity !== 'dungeon') return { ok: false as const, status: 409,
                    error: 'Check the invitation, the chosen element and the open seats. No key was spent.' };
                activeAfter.partyPattern = seat.pattern;
            }
            const authoritativeSector = action === 'probe-free' && activeAfter?.entry === 'free'
                ? Math.floor(Number(activeAfter.sector))
                : action === 'probe-free' && 'sector' in out && Number.isSafeInteger(Number(out.sector))
                    ? Math.floor(Number(out.sector))
                : action === 'probe-free' && priorProbe
                    ? priorProbe.sector
                : action === 'probe-free'
                    ? Math.floor(Number(body.sector))
                    : undefined;
            // A discovery receipt may restore a lost active run. Only an unchanged replay is read-only.
            return { ok: true as const, character: out.character, write: !out.alreadyApplied || out.character !== character, atomicProof: seat?.atomicProof, value: {
                token: out.token,
                found: 'found' in out ? out.found : undefined,
                alreadyApplied: out.alreadyApplied,
                ...('requestId' in out && out.requestId ? { requestId: out.requestId } : {}),
                ...('resolved' in out ? { resolved: out.resolved } : {}),
                ...('gearDropId' in out && out.gearDropId ? { gearDrop: { itemId: out.gearDropId } } : {}),
                ...('medallionId' in out && out.medallionId ? { medallionId: out.medallionId } : {}),
                ...(activeAfter?.entry === 'free' && typeof activeAfter.exploreReceiptId === 'string'
                    ? { exploreReceiptId: activeAfter.exploreReceiptId }
                    : {}),
                ...(Number.isSafeInteger(authoritativeSector) ? { sector: authoritativeSector } : {}),
            } };
        });
        if (!result.ok) return res.status(result.status).json({ error: result.error, ...(failureReason ? { reason: failureReason } : {}) });
        // Economy telemetry (I-19), logged before the Legacy step: its 503 retry
        // replays as alreadyApplied, so a retry can neither skip nor repeat it.
        if (action === 'settle' && !result.value.alreadyApplied) {
            const runToken = String(result.value.token);
            await Promise.allSettled((['fateShards', 'boneCharms', 'auraStones'] as const).map((currency) => recordEconomyTxn({
                txnId: `dungeon:${runToken}:${currency}`, player: playerName, currency, delta: DUNGEON_CLEAR_REWARD[currency], source: 'dungeon.clear',
            })));
        }
        if (action === 'settle' && !(await bumpLegacyStats(playerName, { dungeonClears: 1 }, {
            characterForBootstrap: result.character,
            receiptId: `dungeon:${String(result.value.token)}`,
            durableReceipt: true,
        }))) {
            return res.status(503).json({ error: 'Dungeon rewards are safe; its Legacy record is pending. Retry the same run.', reason: 'legacy-delivery-pending', retryable: true });
        }
        // Clan objective bars: a cleared run counts once (the run token dedupes
        // a replayed settle, which returns alreadyApplied and reaches here too).
        const clanObjectiveCredit = action === 'settle'
            ? await creditClanObjective({ player: playerName, activity: 'dungeonClear', eventId: `dungeon:${String(result.value.token)}` })
            : null;
        return res.status(200).json({ ok: true, ...result.value, ...(clanObjectiveCredit ? { clanObjectiveCredit } : {}), character: result.character, _saveVersion: result._saveVersion });
    } catch (error) {
        if (req.body?.relayCode && error instanceof Error && error.message === 'player-save-version-conflict') {
            return res.status(409).json({ error: 'Your party or save changed. Check your seat and try again.' });
        }
        if (error instanceof LockContendedError) {
            return res.status(503).json({ error: 'Your dungeon request is busy. Try again in a moment.', reason: 'busy', retryable: true });
        }
        console.error('[dungeon/run]', safeLogValue(error));
        return res.status(500).json({ error: 'Internal server error.' });
    }
}
