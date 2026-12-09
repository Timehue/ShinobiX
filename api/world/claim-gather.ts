import type { VercelRequest, VercelResponse } from '../_vercel.js';
import { cors, safeName } from '../_utils.js';
import { authedPlayerOrAdmin } from '../_auth.js';
import { endJourneyForWorldAction } from '../first-pact/_journey-presence.js';
import { enforceRateLimitKv } from '../_ratelimit.js';
import { mutatePlayerSave } from '../save/_mutate-player-save.js';
import { safeLogValue } from '../_safe-log.js';
import { isCommonGatherId } from '../../shared/gathering.js';
import { applyGatherClaim } from './_gather.js';
import { rememberHarvestGround } from './_harvest-ground.js';
import { legacyActivityCommit } from '../_legacy-activity-commit.js';
import { creditClanObjective } from '../clan/_objective-credit.js';
import { noteCoastJobActivity } from '../coast/_faction-jobs.js';
import { isCoastSector } from '../../shared/world-maps.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') return res.status(405).end();
    try {
        const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body ?? {};
        const playerName = safeName(String(body.playerName ?? ''));
        const id = typeof body.findId === 'string' ? body.findId : '';
        const sector = Number(body.sector);
        if (!playerName || !/^[A-Za-z0-9_-]{8,96}$/.test(id) || !Number.isInteger(sector)
            || !isCommonGatherId(body.common) || typeof body.takeTrace !== 'boolean')
            return res.status(400).json({ error: 'Invalid gathering choice.' });
        const identity = await authedPlayerOrAdmin(req, playerName);
        if (!identity) return res.status(401).json({ error: 'Authentication required.' });
        if (!identity.admin && identity.name !== playerName) return res.status(403).json({ error: 'Not your find.' });
        endJourneyForWorldAction(playerName);
        if (!identity.admin && !(await enforceRateLimitKv(req, res, 'world-claim-gather', 60, 60_000, identity.name))) return;
        const result = await mutatePlayerSave(playerName, async ({ character }) => {
            const claimed = applyGatherClaim(character, id, sector, { common: body.common, takeTrace: body.takeTrace });
            if (!claimed.ok) return { ok: false as const, status: 409, error: claimed.error };
            return { ok: true as const, character: claimed.character, write: !claimed.replayed,
                value: { rewards: claimed.rewards, replayed: claimed.replayed,ground:claimed.ground },
                ...(!claimed.replayed ? await legacyActivityCommit(playerName, character, { gatheringClaims: 1 }) : {}) };
        });
        if (!result.ok) return res.status(result.status).json({ error: result.error });
        await rememberHarvestGround(playerName,id,sector,result.value.ground);
        // Clan objective bars: a collected find counts once. Never throws. A
        // replay is a find collected earlier, so it credits too; the event id
        // keeps it to once.
        const clanObjectiveCredit = await creditClanObjective({ player: playerName, clan: String(result.character.clan ?? ''), activity: 'gather', eventId: `gather:${id}` });
        // Coast faction jobs: a find collected on the coast counts once. Never throws.
        if (isCoastSector(sector)) await noteCoastJobActivity(playerName, 'gather', `gather:${id}`);
        return res.status(200).json({ ok: true, rewards:result.value.rewards,replayed:result.value.replayed, ...(clanObjectiveCredit ? { clanObjectiveCredit } : {}), character: result.character, _saveVersion: result._saveVersion });
    } catch (error) {
        console.error('[world/claim-gather]', safeLogValue(error));
        return res.status(500).json({ error: 'Your find remains saved. Try collecting it again.' });
    }
}
