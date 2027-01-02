import type { VercelRequest, VercelResponse } from '../_vercel.js';
import { authedPlayerOrAdmin } from '../_auth.js';
import { isNpcAccount } from '../../shared/npc-village-roster.js';
import { cors, safeName } from '../_utils.js';
import { enforceRateLimit } from '../_ratelimit.js';
import { readSession } from '../towers/_tower-store.js';
import { kv } from '../_storage.js';
import { settleWorldBossMatchRun } from './_settle-match.js';
import { medallionName } from '../../shared/model-medallions.js';

// The settlement itself lives in ./_settle-match.ts, shared with the
// background sweep that settles matches nobody settled (api/cron/_scheduler.ts).
export default async function handler(req: VercelRequest, res: VercelResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') return res.status(405).end();
    try {
        const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body ?? {});
        const playerName = safeName(String(body.playerName ?? ''));
        const runId = String(body.runId ?? '');
        if (!playerName || !runId) return res.status(400).json({ error: 'Missing player or world boss run.' });
        if (!enforceRateLimit(req, res, 'world-boss-event-settle-preauth', 60, 60_000)) return;
        const identity = await authedPlayerOrAdmin(req, playerName);
        if (!identity) return res.status(401).json({ error: 'Authentication required.' });
        if (!identity.admin && identity.name !== playerName) return res.status(403).json({ error: 'Can only settle your own event match.' });
        const playerSlug = identity.admin ? playerName : identity.name;
        // A Cinderhold shinobi never contributes to or earns from a boss event.
        if (isNpcAccount(playerSlug)) return res.status(403).json({ error: 'Cinderhold shinobi do not fight the world boss.' });
        if (!enforceRateLimit(req, res, 'world-boss-event-settle', 12, 60_000, playerSlug)) return;

        const session = await readSession(runId);
        if (!session?.worldBossEvent || session.worldBossEvent.eventId.length < 1) return res.status(404).json({ error: 'World boss match not found.' });
        // The unguarded lookup can be cached on another worker. Validate the
        // terminal result from the fresh read under the match lock.
        const isMember = identity.admin || session.actors.some(actor => actor.side === 'squad' && actor.ai === false && actor.ownerSlug === playerSlug);
        if (!isMember) return res.status(403).json({ error: 'Not a member of this event match.' });

        const result = await settleWorldBossMatchRun(runId, playerSlug);
        if (!result.ok) return res.status(result.status).json({ error: result.error });
        const { eventId, matchId, bankedDamage, hpRemaining, clanObjectiveCredit, topCacheDeliveries } = result;
        const member = result.match.members.find(entry => entry.slug === playerSlug);
        const callerContribution = result.callerContribution;
        const callerReward = result.callerReward;
        const reward = callerReward?.reward ?? member?.reward ?? null;
        const medallion = reward?.itemIds?.map(medallionName).find(Boolean);
        const rewardSummary = reward
            ? `+${reward.ryo.toLocaleString()} Ryo · +${reward.statPoints} stat points · +${reward.boneCharms} Bone Charms · Boss Core · rare material${medallion ? ' · ' + medallion : ''}${reward.gearDrop ? ' · weapon or armor' : ''}`
            : callerContribution?.active ? 'Your event reward was already claimed.' : 'Contribution recorded. Make a meaningful combat or support action in a future team to qualify for the event reward.';
        const response: Record<string, unknown> = {
            settled: true,
            runId,
            eventId,
            matchId,
            ...(clanObjectiveCredit ? { clanObjectiveCredit } : {}),
            bankedDamage,
            hpRemaining,
            contribution: callerContribution,
            reward,
            rewardSummary,
            gearDrop: reward?.gearDrop ? { itemId: reward.gearDrop } : undefined,
        };
        if (callerReward) {
            response.character = callerReward.character;
            response._saveVersion = callerReward.saveVersion;
        }
        const callerCache = topCacheDeliveries.find(entry => entry.slug === playerSlug);
        if (callerCache) {
            response.character = callerCache.character;
            response._saveVersion = callerCache.saveVersion;
            response.hollowBeastCache = { itemId: 'hollow-beast-cache', rank: callerCache.rank };
        }
        // Even a non-qualifying contribution can spend a potion or ammunition.
        const callerSave = await kv.get<Record<string, unknown>>(`save:${playerSlug}`);
        if (callerSave?.character) {
            response.character = callerSave.character;
            response._saveVersion = callerSave._saveVersion;
        }
        return res.status(200).json(response);
    } catch (error) {
        console.error('[world-boss-event/settle]', error);
        return res.status(503).json({ error: 'World boss settlement could not be confirmed. Try again.' });
    }
}
