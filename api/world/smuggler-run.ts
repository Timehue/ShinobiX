/*
 * The smuggler's run, as a player sees and plays it (api/world/_smuggler-run.ts).
 *
 *   GET  ?playerName=          `run` (this player's run, or null) and `offer`
 *                              (the next run they can take, or null while one
 *                              is being walked)
 *   POST { playerName, action, load?, sector? }
 *        accept (with `load`) | arrive | road (with `sector`) | scout | bribe |
 *        slip | abandon
 *
 * A fight for the road is not started here: it is a world fight
 * (/api/missions/ai-fight-start, kind `smuggler-run`).
 */
import type { ApiRequest, ApiResponse } from '../_vercel.js';
import { kv } from '../_storage.js';
import { enforceRateLimit } from '../_ratelimit.js';
import { catacombsCaller } from '../catacombs/_http.js';
import { SMUGGLER_ACTIONS, smugglerRunAct, smugglerRunFor, type SmugglerAction, type SmugglerState } from './_smuggler-run.js';

export default async function handler(req: ApiRequest, res: ApiResponse) {
    const caller = await catacombsCaller(req, res, ['GET', 'POST']);
    if (!caller) return;
    const reading = req.method === 'GET';
    if (!enforceRateLimit(req, res, `world-smuggler-run-${reading ? 'read' : 'act'}`, reading ? 60 : 30, 60_000, caller.slug)) return;
    try {
        const save = await kv.get<{ character?: Record<string, unknown> }>(`save:${caller.slug}`);
        if (!save?.character) return res.status(404).json({ error: 'No character.', errorCode: 'no-character' });
        const now = Date.now();
        let state: SmugglerState | null;
        if (reading) {
            state = await smugglerRunFor(caller.slug, save, now);
        } else {
            const action = String(caller.input.action ?? '') as SmugglerAction;
            if (!SMUGGLER_ACTIONS.includes(action)) return res.status(400).json({ error: 'Unknown action.', errorCode: 'invalid-action' });
            const result = await smugglerRunAct(caller.slug, save, action, { load: caller.input.load, sector: caller.input.sector }, now);
            if (!result.ok) return res.status(result.status).json({ error: result.error, errorCode: 'refused' });
            state = result.state;
        }
        const { payout, ...seen } = state ?? { run: null, offer: null };
        // The call that pays a delivery also hands back the saved character, so the wallet shows it.
        return res.status(200).json({ ok: true, ...seen, serverNow: now, ...(payout?.character ? { character: payout.character, _saveVersion: payout._saveVersion } : {}) });
    } catch (error) {
        console.error('[world/smuggler-run]', error);
        return res.status(503).json({ error: 'The smuggler run is temporarily unavailable.', errorCode: 'unavailable' });
    }
}
