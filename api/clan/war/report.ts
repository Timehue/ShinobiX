import type { VercelRequest, VercelResponse } from '../../_vercel.js';
import { kv } from '../../_storage.js';
import { cors } from '../../_utils.js';
import { authedPlayerOrAdmin } from '../../_auth.js';
import { enforceRateLimitKv } from '../../_ratelimit.js';
import { withKvLock } from '../../_lock.js';
import { awardWarEndClanXp } from './_war-xp.js';
import { awardFinalizedWarPoints } from './_war-points.js';
import { clanWarPvpReportAuthorityError } from '../../pvp/_clan-war-authorization.js';
import {
    applyFinalResult,
    settleElapsedClanWar,
    CLAN_WAR_REMATCH_COOLDOWN_SEC,
    clanWarCooldownKey,
    CHALLENGE_DAMAGE,
    type ChallengeResult,
    type ClanWar,
} from './_storage.js';

// An administrator can resolve a dispute. The battle services settle
// all five playable modes. A stored tentative report is never proof.
export default async function handler(req: VercelRequest, res: VercelResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') return res.status(405).end();

    const identity = await authedPlayerOrAdmin(req);
    if (!identity) return res.status(401).json({ error: 'Authentication required.' });
    if (!identity.admin && !(await enforceRateLimitKv(req, res, 'clan-war-report', 30, 60_000, identity.name))) return;

    try {
        const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
        const warId = String(body?.warId ?? '').trim();
        const challengeId = String(body?.challengeId ?? '').trim();
        const result = String(body?.result ?? '') as ChallengeResult;
        if (!warId || !challengeId) return res.status(400).json({ error: 'Missing warId or challengeId.' });
        if (result !== 'from-wins' && result !== 'to-wins' && result !== 'draw') {
            return res.status(400).json({ error: "Invalid result; must be 'from-wins' | 'to-wins' | 'draw'." });
        }

        const key = `clan-war:${warId}`;

        const lockResult = await withKvLock(key, async () => {
            const fresh = await kv.get<ClanWar>(key);
            if (!fresh) return { status: 404 as const, body: { error: 'War not found.' } };
            const { war, closed } = await settleElapsedClanWar(key, fresh);
            if (war.endedAt) return { status: 409 as const, body: { error: 'War has already ended.' }, closed };

            const ch = war.pendingChallenges.find(c => c.id === challengeId);
            if (!ch) return { status: 404 as const, body: { error: 'Challenge not found or already completed.' } };
            if (ch.status !== 'accepted') return { status: 409 as const, body: { error: 'Challenge has not been accepted yet.' } };
            if (!Object.prototype.hasOwnProperty.call(CHALLENGE_DAMAGE, ch.mode)) {
                return { status: 409 as const, body: { error: 'Unsupported clan war challenge mode.' } };
            }
            if (!identity.admin) {
                const error = war.campaign ? 'Clan war matches are settled by their battle server. No result report is required.'
                    : ch.mode === 'pet1v1' || ch.mode === 'pet2v2'
                        ? 'Pet battles are settled by the server when both sides send their pets, so there is nothing to report.'
                        : ch.mode === 'tilecards'
                            ? 'Card duels are settled by the server when the match ends. No result report is required.'
                            : clanWarPvpReportAuthorityError(ch) ?? 'Clan war results are settled by their battle service.';
                return { status: 409 as const, body: { error } };
            }

            const now = Date.now();
            const { war: nextWar, completed, warJustEnded } = applyFinalResult(war, ch, result, now);
            if (warJustEnded) {
                await kv.set(clanWarCooldownKey(war.clans[0], war.clans[1]), now, { ex: CLAN_WAR_REMATCH_COOLDOWN_SEC });
            }
            await kv.set(key, nextWar);
            return { status: 200 as const, body: { war: nextWar, challenge: completed, warEnded: warJustEnded, tentative: false } };
        }, { failClosed: true });
        if ('closed' in lockResult && lockResult.closed) {
            await awardWarEndClanXp(lockResult.closed).catch(error => console.error('[clan/war/report] clan-xp award failed', error));
        }
        if (lockResult.status === 200) {
            const actorName = identity.admin ? '' : identity.name;
            const awardedSave = await awardFinalizedWarPoints(lockResult.body as Record<string, unknown>, actorName);
            await awardWarEndClanXp((lockResult.body as { war?: ClanWar }).war)
                .catch((e) => console.error('[clan/war/report] clan-xp award failed', e));
            return res.status(lockResult.status).json({ ...(lockResult.body as Record<string, unknown>), ...(awardedSave ?? {}) });
        }
        return res.status(lockResult.status).json(lockResult.body);
    } catch (err) {
        console.error('[clan/war/report]', err);
        return res.status(500).json({ error: 'Internal server error.' });
    }
}
