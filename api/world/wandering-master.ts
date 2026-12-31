/*
 * The Wandering Master, as a player meets him (api/world/_wandering-master.ts).
 *
 *   GET  ?playerName=          `master`: the master and this player's bout, or
 *                              null when none is on the road. Reading also
 *                              counts a match that has ended and pays a win.
 *   POST { playerName, action, table? }
 *        sit (with `table`: cards | pets)   sit down at his table, or back
 *                                           down at the match already begun
 *        concede                            give the match up; it counts as lost
 *
 * No fight is started here: both of his fights are world fights
 * (/api/missions/ai-fight-start, kind `master`). A card or companion match is
 * opened here and then played on its own game's endpoints; its end is read by
 * the server from that game's session, never from the browser.
 */
import type { ApiRequest, ApiResponse } from '../_vercel.js';
import { kv } from '../_storage.js';
import { enforceRateLimit } from '../_ratelimit.js';
import { catacombsCaller } from '../catacombs/_http.js';
import { startScheduledWorldEvent } from './_event-calendar.js';
import { MASTER_ACTIONS, wanderingMasterAct, wanderingMasterFor, type MasterAction, type WanderingMasterState } from './_wandering-master.js';

export default async function handler(req: ApiRequest, res: ApiResponse) {
    const caller = await catacombsCaller(req, res, ['GET', 'POST']);
    if (!caller) return;
    const reading = req.method === 'GET';
    if (!enforceRateLimit(req, res, `world-wandering-master-${reading ? 'read' : 'act'}`, reading ? 60 : 30, 60_000, caller.slug)) return;
    try {
        const save = await kv.get<{ character?: Record<string, unknown> }>(`save:${caller.slug}`);
        if (!save?.character) return res.status(404).json({ error: 'No character.', errorCode: 'no-character' });
        const now = Date.now();
        let state: WanderingMasterState | null;
        if (reading) {
            // Nothing ticks: the first player seen after an event's hour sets it off.
            await startScheduledWorldEvent(now);
            state = await wanderingMasterFor(caller.slug, save, now);
        } else {
            const action = String(caller.input.action ?? '') as MasterAction;
            if (!MASTER_ACTIONS.includes(action)) return res.status(400).json({ error: 'Unknown action.', errorCode: 'invalid-action' });
            const result = await wanderingMasterAct(caller.slug, save, action, { table: caller.input.table }, now);
            if (!result.ok) return res.status(result.status).json({ error: result.error, errorCode: 'refused' });
            state = result.state;
        }
        const { payout, ...seen } = state ?? { master: null };
        // The call that pays a win also hands back the saved character, so the wallet shows it.
        return res.status(200).json({ ok: true, ...seen, serverNow: now, ...(payout?.character ? { character: payout.character, _saveVersion: payout._saveVersion } : {}) });
    } catch (error) {
        console.error('[world/wandering-master]', error);
        return res.status(503).json({ error: 'The wandering master cannot be reached right now.', errorCode: 'unavailable' });
    }
}
