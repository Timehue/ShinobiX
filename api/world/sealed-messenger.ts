/*
 * The sealed messenger, as a player sees and plays it (api/world/_sealed-messenger.ts).
 *
 *   GET  ?playerName=          the event as this player sees it, or `run: null`
 *   POST { playerName, action, courier? }
 *        vote | escort | leave      (the defending village; `courier` is 0 to 2)
 *        waylay | ask | buy         (the raiding village; `waylay` takes `courier`)
 *
 * `waylay` answers with `match`: the defender the server picked. Fights are not
 * started here: a courier's guard and the informant's minder are world fights
 * (/api/missions/ai-fight-start, kind `messenger`), and a fight with an escort
 * is an ordinary world attack on the escort named. `buy` takes the second
 * mark's price from the raider's save and answers with the saved character.
 */
import type { ApiRequest, ApiResponse } from '../_vercel.js';
import { kv } from '../_storage.js';
import { enforceRateLimit } from '../_ratelimit.js';
import { catacombsCaller } from '../catacombs/_http.js';
import { startScheduledWorldEvent } from './_event-calendar.js';
import { MESSENGER_ACTIONS, messengerAct, messengerFor, type MessengerAction } from './_sealed-messenger.js';

export default async function handler(req: ApiRequest, res: ApiResponse) {
    const caller = await catacombsCaller(req, res, ['GET', 'POST']);
    if (!caller) return;
    const reading = req.method === 'GET';
    if (!enforceRateLimit(req, res, `world-sealed-messenger-${reading ? 'read' : 'act'}`, reading ? 90 : 30, 60_000, caller.slug)) return;
    try {
        const save = await kv.get<{ character?: Record<string, unknown> }>(`save:${caller.slug}`);
        if (!save?.character) return res.status(404).json({ error: 'No character.', errorCode: 'no-character' });
        const now = Date.now();
        if (reading) {
            // Nothing ticks: the first player seen after an event's hour sets it off.
            await startScheduledWorldEvent(now);
            const seen = await messengerFor(caller.slug, save, now);
            const { payout, ...run } = seen ?? {};
            // The read that pays a finished event also hands back the saved character, so the wallet shows it.
            return res.status(200).json({ ok: true, run: seen ? run : null, serverNow: now, ...(payout?.character ? { character: payout.character, _saveVersion: payout._saveVersion } : {}) });
        }
        const action = String(caller.input.action ?? '') as MessengerAction;
        if (!MESSENGER_ACTIONS.includes(action)) return res.status(400).json({ error: 'Unknown action.', errorCode: 'invalid-action' });
        const result = await messengerAct(caller.slug, save, action, { courier: caller.input.courier }, now);
        if (!result.ok) return res.status(result.status).json({ error: result.error, errorCode: 'refused' });
        return res.status(200).json({
            ok: true, run: result.view, serverNow: now, ...(result.match ? { match: result.match } : {}),
            ...(result.character ? { character: result.character, _saveVersion: result._saveVersion } : {}),
        });
    } catch (error) {
        console.error('[world/sealed-messenger]', error);
        return res.status(503).json({ error: 'The sealed messenger is temporarily unavailable.', errorCode: 'unavailable' });
    }
}
