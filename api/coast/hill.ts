import type { ApiRequest, ApiResponse } from '../_vercel.js';
import { enforceRateLimit } from '../_ratelimit.js';
import { catacombsCaller } from '../catacombs/_http.js';
import { answerCoastHill, cancelCoastHill, challengeCoastHill, coastHillView, harvestCoastHillDeposit } from './_hill.js';

/*
 * GET|POST /api/coast/hill  { playerName }
 *
 *   -> { ok, hill }  the caller's clan's King of the Hill matches on The High Sill,
 *                    each moved forward to now (api/coast/_hill.ts).
 *
 *   POST { action: 'challenge', clan, roster: [4 names] }   a founder or leader challenges a clan
 *   POST { action: 'accept', id, roster: [4 names] }        the challenged clan's founder or leader
 *   POST { action: 'decline', id }
 *   POST { action: 'cancel', id }                           withdraw an unanswered challenge
 *   POST { action: 'harvest', id }  -> { ok, hill, itemId, count, character, _saveVersion }
 *                                    the deposit's first harvest, standing at the iron ledge
 *
 * The score comes only from the server's world presence; nothing the client
 * reports moves it.
 */
export default async function handler(req: ApiRequest, res: ApiResponse) {
    try {
        const caller = await catacombsCaller(req, res, ['GET', 'POST']);
        if (!caller) return;
        const action = String(caller.input.action ?? 'state');
        const reading = action === 'state';
        if (!enforceRateLimit(req, res, `coast-hill-${reading ? 'read' : 'act'}`, reading ? 120 : 20, 60_000, caller.slug)) return;
        const input = caller.input as Record<string, unknown>;
        let extra: Record<string, unknown> = {};
        let result: { ok: true } | { ok: false; status: number; code: string; error: string } = { ok: true };
        if (action === 'challenge') result = await challengeCoastHill(caller.slug, { clan: input.clan, roster: input.roster });
        else if (action === 'accept' || action === 'decline') result = await answerCoastHill(caller.slug, { id: input.id, accept: action === 'accept', roster: input.roster });
        else if (action === 'cancel') result = await cancelCoastHill(caller.slug, input.id);
        else if (action === 'harvest') {
            const harvested = await harvestCoastHillDeposit(caller.slug, input.id);
            result = harvested;
            if (harvested.ok) extra = { items: harvested.items, tideCoins: harvested.tideCoins, character: harvested.character, _saveVersion: harvested._saveVersion };
        } else if (!reading) return res.status(400).json({ error: 'Unknown action.', errorCode: 'invalid-action' });
        if (!result.ok) return res.status(result.status).json({ error: result.error, errorCode: result.code });
        return res.status(200).json({ ok: true, hill: await coastHillView(caller.slug), ...extra });
    } catch (error) {
        console.error('[coast/hill]', error instanceof Error ? error.message : String(error));
        return res.status(500).json({ error: 'The hill record could not be read.', errorCode: 'server-error' });
    }
}
