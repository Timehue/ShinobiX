/*
 * The infiltration, as a player sees and plays it (api/world/_infiltration.ts).
 *
 *   GET  ?playerName=          `run` (this player's job, or null) and `offer`
 *                              (null while a job is on).
 *   POST { playerName, action, dx?, dy? }
 *        accept | enter | step | throw | extract | abandon
 *        A step with dx and dy both zero is a wait.
 *
 * The fight with a sentry is not started here: it is a world fight
 * (/api/missions/ai-fight-start, kind `infiltration`).
 */
import type { ApiRequest, ApiResponse } from '../_vercel.js';
import { kv } from '../_storage.js';
import { enforceRateLimit } from '../_ratelimit.js';
import { catacombsCaller } from '../catacombs/_http.js';
import { INFIL_ACTIONS, infiltrationAct, infiltrationFor, type InfilAction, type InfiltrationState } from './_infiltration.js';

export default async function handler(req: ApiRequest, res: ApiResponse) {
    const caller = await catacombsCaller(req, res, ['GET', 'POST']);
    if (!caller) return;
    const reading = req.method === 'GET';
    // A step is one request, so walking the cellars needs a roomier allowance than a menu does.
    if (!enforceRateLimit(req, res, `world-infiltration-${reading ? 'read' : 'act'}`, reading ? 60 : 300, 60_000, caller.slug)) return;
    try {
        const save = await kv.get<{ character?: Record<string, unknown> }>(`save:${caller.slug}`);
        if (!save?.character) return res.status(404).json({ error: 'No character.', errorCode: 'no-character' });
        const now = Date.now();
        let state: InfiltrationState | null;
        if (reading) {
            state = await infiltrationFor(caller.slug, save, now);
        } else {
            const action = String(caller.input.action ?? '') as InfilAction;
            if (!INFIL_ACTIONS.includes(action)) return res.status(400).json({ error: 'Unknown action.', errorCode: 'invalid-action' });
            const result = await infiltrationAct(caller.slug, save, action, { dx: caller.input.dx, dy: caller.input.dy }, now);
            if (!result.ok) return res.status(result.status).json({ error: result.error, errorCode: 'refused' });
            state = result.state;
        }
        const { payout, ...seen } = state ?? { run: null, offer: null };
        // The call that pays a finished job also hands back the saved character, so the wallet shows it.
        return res.status(200).json({ ok: true, ...seen, serverNow: now, ...(payout?.character ? { character: payout.character, _saveVersion: payout._saveVersion } : {}) });
    } catch (error) {
        console.error('[world/infiltration]', error);
        return res.status(503).json({ error: 'The job is temporarily unavailable.', errorCode: 'unavailable' });
    }
}
