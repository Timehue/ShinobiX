import { randomUUID } from 'node:crypto';
import { parseSettlementRequestId } from '../_settlement-receipts.js';
import { warDeclarationFundingMarkerFromRow } from '../_war-declaration-funding.js';
import { safeLogValue } from '../_safe-log.js';
import type { VercelRequest, VercelResponse } from '../_vercel.js';
import { cors, safeName } from '../_utils.js';
import { authedPlayerOrAdmin } from '../_auth.js';
import { enforceRateLimitKv } from '../_ratelimit.js';
import { kv } from '../_storage.js';
import { mutatePlayerSave } from '../save/_mutate-player-save.js';
import { isPlayerSaveVersionConflict, retryOnSaveVersionConflict, SAVE_VERSION_CONFLICT_REPLY } from '../save/_projected-write.js';
import { saveUnchangedSince } from '../save/_save-unchanged.js';
import { applyVillageWarMissionClaim } from './_war-mission.js';
import { creditClanObjective } from '../clan/_objective-credit.js';
import { warMissionTarget, warMissionTokenKey, WAR_MISSION_TOKEN_TTL_SEC, type WarMissionToken } from '../_war-battle-receipt.js';

// War-HP damage a settled daily mission authorizes. KEEP IN SYNC with
// shinobij.client/src/lib/world-state.ts VILLAGE_WAR_MISSION_DAMAGE.
const VILLAGE_WAR_MISSION_DAMAGE = 30;

type MissionWar = {
    id: string; startedAt: number; villages: string[]; declarationGeneration?: number;
    pendingUntil?: number; endedAt?: number; campaign?: unknown; campaignVersion?: number;
    warMissionTokenReceipts?: Record<string, number>;
};

/*
 * /api/village/war-mission — POST only. Settles one village-war daily mission.
 *
 * The reward (villageWarMissionsCompleted, clanMissionContrib,
 * totalMissionsCompleted) is entirely server-owned in the save sanitizer, so
 * the old client-side claim paid nothing while still burning the day's stamp.
 * This commits it under lock:save:<name> via mutatePlayerSave.
 *
 * Body: { playerName, missionIndex, requestId?, missionDay?, war? }.
 * The completed count pays a slot once. The original request may recover
 * its token on a retry without incrementing any counters.
 */

const REFUSAL_STATUS: Record<string, number> = {
    'invalid-mission': 400,
    'no-village': 409,
    'out-of-order': 409,
    'not-enough-raids': 409,
};

export default async function handler(req: VercelRequest, res: VercelResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') return res.status(405).end();
    try {
        const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body ?? {});
        const playerName = safeName(String(body.playerName ?? ''));
        if (!playerName) return res.status(400).json({ error: 'Invalid player.' });
        const identity = await authedPlayerOrAdmin(req, playerName);
        if (!identity) return res.status(401).json({ error: 'Authentication required.' });
        if (!identity.admin && identity.name !== playerName) return res.status(403).json({ error: 'Not your mission.' });
        if (!identity.admin && !(await enforceRateLimitKv(req, res, 'village-war-mission', 30, 60_000, identity.name))) return;

        const now = new Date();
        const today = now.toISOString().slice(0, 10);
        const month = now.toISOString().slice(0, 7);

        // Updated clients send a tab-stable request id together with the
        // declaration they saw. Keep older requests on the opaque token path.
        const identified = body.requestId !== undefined || body.missionDay !== undefined || body.war !== undefined;
        const requestId = parseSettlementRequestId(body.requestId);
        const target = warMissionTarget(body.war);
        if (identified && (!requestId || !target)) return res.status(400).json({ error: 'invalid-mission' });
        if (identified && body.missionDay !== today) return res.status(409).json({ error: 'day-changed' });

        type Result = { completed: number; replayed?: true; warMissionToken: string };
        // The claim asserts the whole war row, which war damage from any other
        // fighter rewrites. Losing that race is ordinary: read both again and
        // retry once. The token id is fixed by the request, and the fallback
        // path drops its prewritten token on a conflict, so a rerun cannot mint
        // a second one.
        const result = await retryOnSaveVersionConflict(() => mutatePlayerSave<Result>(playerName, async ({ character, record, saveKey }) => {
            const applied = applyVillageWarMissionClaim(character, body.missionIndex, today, month);
            if (!applied.ok && applied.reason !== 'out-of-order') {
                return { ok: false, status: REFUSAL_STATUS[applied.reason] ?? 409, error: applied.reason };
            }
            const village = String(character.village ?? '').trim();
            const token: WarMissionToken = {
                playerName, village, damage: VILLAGE_WAR_MISSION_DAMAGE,
                expiresAt: Date.now() + WAR_MISSION_TOKEN_TTL_SEC * 1000,
            };
            if (target && requestId) {
                const warKey = `world:war:${body.war.id}`;
                const war = await kv.get<MissionWar>(warKey);
                if (!war || target !== warMissionTarget(war) || !war.villages?.includes(village)
                    || war.campaign || war.campaignVersion || Number(war.pendingUntil) > Date.now()
                    || ('declarationFunding' in war && warDeclarationFundingMarkerFromRow(war)?.status !== 'active')) {
                    return { ok: false, status: 409, error: 'war-unavailable' };
                }
                const tokenId = `${target}${playerName}:${today}:${body.missionIndex}:${requestId}`;
                const key = warMissionTokenKey(tokenId);
                if (!applied.ok && applied.completed > body.missionIndex) {
                    // Recover the original proof, never recreate or renew it.
                    // After use, the exact receipt on the war can still replay.
                    const proof = await kv.get<WarMissionToken>(key);
                    if (war.warMissionTokenReceipts?.[tokenId] || (proof?.playerName === playerName
                        && proof.village === village && proof.damage === token.damage && proof.expiresAt > Date.now())) {
                        return { ok: true, write: false, character,
                            value: { completed: body.missionIndex + 1, warMissionToken: tokenId, replayed: true } };
                    }
                }
                if (war.endedAt || Date.now() - (war.pendingUntil || war.startedAt) > 14 * 86_400_000) {
                    return { ok: false, status: 409, error: 'war-unavailable' };
                }
                if (applied.ok && kv.compareSetMany) {
                    // A reproducible token must never be spendable before its
                    // save commits. Reject a changed war in this same transaction.
                    return { ok: true, character: applied.character,
                        value: { completed: applied.completed, warMissionToken: tokenId },
                        atomicProof: { key, value: token, ex: WAR_MISSION_TOKEN_TTL_SEC,
                            additionalOps: [{ op: 'assert', key: warKey, expected: war }] } };
                }
            }
            if (!applied.ok) return { ok: false, status: 409, error: applied.reason };

            // A store without atomic proofs must keep the prewritten key
            // unguessable until the claim commits. Discard it on a known loss.
            const tokenId = `${target ?? ''}${playerName}:${Date.now()}:${randomUUID()}`;
            const tokenKey = warMissionTokenKey(tokenId);
            await kv.set(tokenKey, token, { ex: WAR_MISSION_TOKEN_TTL_SEC } as never);
            const dropToken = async () => { await kv.del(tokenKey); };
            return {
                ok: true, character: applied.character,
                value: { completed: applied.completed, warMissionToken: tokenId },
                onConflict: dropToken,
                onUnconfirmedWrite: async () => {
                    if (await saveUnchangedSince(saveKey, record)) await dropToken();
                },
            };
        }));
        if (!result.ok) return res.status(result.status).json({ error: result.error });
        const clanObjectiveCredit = result.value.replayed ? undefined : await creditClanObjective({
            player: playerName, clan: String(result.character?.clan ?? ''), activity: 'mission',
            eventId: `village-war-mission:${playerName}:${today}:${result.value.completed - 1}`,
        });
        return res.status(200).json({
            ok: true, ...result.value, ...(requestId ? { requestId } : {}), character: result.character, _saveVersion: result._saveVersion,
            ...(clanObjectiveCredit ? { clanObjectiveCredit } : {}),
        });
    } catch (error) {
        if (isPlayerSaveVersionConflict(error)) return res.status(503).json(SAVE_VERSION_CONFLICT_REPLY);
        console.error('[village/war-mission]', safeLogValue(error));
        return res.status(500).json({ error: 'Internal server error.' });
    }
}
