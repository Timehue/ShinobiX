/*
 * The Bandit Holdout, as a player sees and plays it (api/world/_bandit-holdout.ts).
 *
 *   GET  ?playerName=          `holdout`: the holdout as this player sees it,
 *                              or null when none is out.
 *   POST { playerName, action, defence?, dx?, dy? }
 *        accept (with `defence`: tower | powder | supply) | enter | step |
 *        throw | extract | abandon     the sabotage, in the cellars
 *        assault                       begin an assault on the gate
 *        A step with dx and dy both zero is a wait.
 *
 * No fight is started here: a cellar sentry and every assault fight is a world
 * fight (/api/missions/ai-fight-start, kind `holdout`).
 */
import type { ApiRequest, ApiResponse } from '../_vercel.js';
import { kv } from '../_storage.js';
import { enforceRateLimit } from '../_ratelimit.js';
import { catacombsCaller } from '../catacombs/_http.js';
import { startScheduledWorldEvent } from './_event-calendar.js';
import { HOLDOUT_ACTIONS, banditHoldoutAct, banditHoldoutFor, type BanditHoldoutState, type HoldoutAction } from './_bandit-holdout.js';

export default async function handler(req: ApiRequest, res: ApiResponse) {
    const caller = await catacombsCaller(req, res, ['GET', 'POST']);
    if (!caller) return;
    const reading = req.method === 'GET';
    // A step is one request, so walking the cellars needs a roomier allowance than a menu does.
    if (!enforceRateLimit(req, res, `world-bandit-holdout-${reading ? 'read' : 'act'}`, reading ? 60 : 300, 60_000, caller.slug)) return;
    try {
        const save = await kv.get<{ character?: Record<string, unknown> }>(`save:${caller.slug}`);
        if (!save?.character) return res.status(404).json({ error: 'No character.', errorCode: 'no-character' });
        const now = Date.now();
        let state: BanditHoldoutState | null;
        if (reading) {
            // Nothing ticks: the first player seen after an event's hour sets it off.
            await startScheduledWorldEvent(now);
            state = await banditHoldoutFor(caller.slug, save, now);
        } else {
            const action = String(caller.input.action ?? '') as HoldoutAction;
            if (!HOLDOUT_ACTIONS.includes(action)) return res.status(400).json({ error: 'Unknown action.', errorCode: 'invalid-action' });
            const result = await banditHoldoutAct(caller.slug, save, action, { defence: caller.input.defence, dx: caller.input.dx, dy: caller.input.dy }, now);
            if (!result.ok) return res.status(result.status).json({ error: result.error, errorCode: 'refused' });
            state = result.state;
        }
        const { payout, ...seen } = state ?? { holdout: null };
        // The call that pays a finished holdout also hands back the saved character, so the wallet shows it.
        return res.status(200).json({ ok: true, ...seen, serverNow: now, ...(payout?.character ? { character: payout.character, _saveVersion: payout._saveVersion } : {}) });
    } catch (error) {
        console.error('[world/bandit-holdout]', error);
        return res.status(503).json({ error: 'The holdout is temporarily unavailable.', errorCode: 'unavailable' });
    }
}
