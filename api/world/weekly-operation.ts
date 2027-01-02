/*
 * The weekly Operation, as a player sees it (api/world/_weekly-operation.ts).
 *
 *   GET  ?playerName=          `op`: this week's crew, the three parts and
 *                              where the player has got to.
 *   POST { playerName, action }
 *        claim                 Collect the week's pay once the captain is beaten.
 *
 * Parts 1 and 2 are not done here: they are the daily infiltration and manhunt
 * (/api/world/infiltration, /api/world/manhunt). The fights at the captain's
 * camp are not started here either: they are world fights
 * (/api/missions/ai-fight-start, kind `weekly-op`).
 */
import type { ApiRequest, ApiResponse } from '../_vercel.js';
import { kv } from '../_storage.js';
import { enforceRateLimit } from '../_ratelimit.js';
import { catacombsCaller } from '../catacombs/_http.js';
import { WKOP_ACTIONS, weeklyOperationAct, weeklyOperationFor, type WeeklyOpAction, type WeeklyOperationState } from './_weekly-operation.js';

export default async function handler(req: ApiRequest, res: ApiResponse) {
    const caller = await catacombsCaller(req, res, ['GET', 'POST']);
    if (!caller) return;
    const reading = req.method === 'GET';
    if (!enforceRateLimit(req, res, `world-weekly-op-${reading ? 'read' : 'act'}`, reading ? 60 : 20, 60_000, caller.slug)) return;
    try {
        const save = await kv.get<{ character?: Record<string, unknown>; _saveVersion?: number }>(`save:${caller.slug}`);
        if (!save?.character) return res.status(404).json({ error: 'No character.', errorCode: 'no-character' });
        const now = Date.now();
        let state: WeeklyOperationState | null;
        if (reading) {
            state = await weeklyOperationFor(caller.slug, save, now);
        } else {
            const action = String(caller.input.action ?? '') as WeeklyOpAction;
            if (!WKOP_ACTIONS.includes(action)) return res.status(400).json({ error: 'Unknown action.', errorCode: 'invalid-action' });
            const result = await weeklyOperationAct(caller.slug, save, action, now);
            if (!result.ok) return res.status(result.status).json({ error: result.error, errorCode: 'refused' });
            state = result.state;
        }
        if (!state) return res.status(404).json({ error: 'No character.', errorCode: 'no-character' });
        const { saved, op } = state;
        // The call that hands over a writ or pays the week also hands back the saved character, so the pack and wallet show it.
        return res.status(200).json({ ok: true, op, serverNow: now, ...(saved ? { character: saved.character, _saveVersion: saved._saveVersion } : {}) });
    } catch (error) {
        console.error('[world/weekly-operation]', error);
        return res.status(503).json({ error: 'The operation is temporarily unavailable.', errorCode: 'unavailable' });
    }
}
