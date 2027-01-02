/*
 * The manhunt, as a hunter sees and plays it (api/world/_manhunt.ts).
 *
 *   GET  ?playerName=          `hunt` (this player's hunt, or null) and `offer`
 *                              (null while a hunt is on). The read is also the
 *                              hunter's look around the sector they are in.
 *   POST { playerName, action }
 *        accept | search | study | watch | abandon
 *
 * The fight with him is not started here: it is a world fight
 * (/api/missions/ai-fight-start, kind `manhunt`).
 */
import type { ApiRequest, ApiResponse } from '../_vercel.js';
import { kv } from '../_storage.js';
import { enforceRateLimit } from '../_ratelimit.js';
import { catacombsCaller } from '../catacombs/_http.js';
import { MANHUNT_ACTIONS, manhuntAct, manhuntFor, type ManhuntAction, type ManhuntState } from './_manhunt.js';

export default async function handler(req: ApiRequest, res: ApiResponse) {
    const caller = await catacombsCaller(req, res, ['GET', 'POST']);
    if (!caller) return;
    const reading = req.method === 'GET';
    if (!enforceRateLimit(req, res, `world-manhunt-${reading ? 'read' : 'act'}`, reading ? 60 : 30, 60_000, caller.slug)) return;
    try {
        const save = await kv.get<{ character?: Record<string, unknown> }>(`save:${caller.slug}`);
        if (!save?.character) return res.status(404).json({ error: 'No character.', errorCode: 'no-character' });
        const now = Date.now();
        let state: ManhuntState | null;
        if (reading) {
            state = await manhuntFor(caller.slug, save, now);
        } else {
            const action = String(caller.input.action ?? '') as ManhuntAction;
            if (!MANHUNT_ACTIONS.includes(action)) return res.status(400).json({ error: 'Unknown action.', errorCode: 'invalid-action' });
            const result = await manhuntAct(caller.slug, save, action, now);
            if (!result.ok) return res.status(result.status).json({ error: result.error, errorCode: 'refused' });
            state = result.state;
        }
        const { payout, ...seen } = state ?? { hunt: null, offer: null };
        // The call that pays a catch also hands back the saved character, so the wallet shows it.
        return res.status(200).json({ ok: true, ...seen, serverNow: now, ...(payout?.character ? { character: payout.character, _saveVersion: payout._saveVersion } : {}) });
    } catch (error) {
        console.error('[world/manhunt]', error);
        return res.status(503).json({ error: 'The manhunt is temporarily unavailable.', errorCode: 'unavailable' });
    }
}
