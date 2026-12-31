/*
 * The merchant run, as a player sees and plays it (api/world/_merchant-run.ts).
 *
 *   GET  ?playerName=          the run as this player sees it, or `run: null`,
 *                              and `next`: the next calendar run and who plays it
 *   POST { playerName, action, sector? }
 *        stand | leave | road | scout | push | payoff   (the guarding village;
 *                                                        `stand` boards the cart)
 *        attack                                         (the raiding village)
 *
 * `attack` answers with `match`: the defender the server picked. Fights are
 * not started here: a caravan guard and the bandits are world fights
 * (/api/missions/ai-fight-start, kind `merchant-run`), and a fight with a rider
 * is an ordinary world attack on the rider named.
 */
import type { ApiRequest, ApiResponse } from '../_vercel.js';
import { kv } from '../_storage.js';
import { enforceRateLimit } from '../_ratelimit.js';
import { catacombsCaller } from '../catacombs/_http.js';
import { merchantNextRun } from '../../shared/merchant-run.js';
import { MERCHANT_ACTIONS, merchantRunAct, merchantRunFor, startScheduledMerchantRun, type MerchantAction } from './_merchant-run.js';

export default async function handler(req: ApiRequest, res: ApiResponse) {
    const caller = await catacombsCaller(req, res, ['GET', 'POST']);
    if (!caller) return;
    const reading = req.method === 'GET';
    if (!enforceRateLimit(req, res, `world-merchant-run-${reading ? 'read' : 'act'}`, reading ? 90 : 30, 60_000, caller.slug)) return;
    try {
        const save = await kv.get<{ character?: Record<string, unknown> }>(`save:${caller.slug}`);
        if (!save?.character) return res.status(404).json({ error: 'No character.', errorCode: 'no-character' });
        const now = Date.now();
        if (reading) {
            // Nothing ticks: the first player seen after a calendar run's hour sets him off.
            await startScheduledMerchantRun(now);
            const seen = await merchantRunFor(caller.slug, save, now);
            const { payout, ...run } = seen ?? {};
            // The next run this player's own village plays in.
            const { at, guardVillage, raidVillage } = merchantNextRun(now, typeof save.character.village === 'string' ? save.character.village : undefined);
            // The read that pays a finished run also hands back the saved character, so the wallet shows it.
            return res.status(200).json({ ok: true, run: seen ? run : null, next: { inMs: at - now, guardVillage, raidVillage }, serverNow: now, ...(payout?.character ? { character: payout.character, _saveVersion: payout._saveVersion } : {}) });
        }
        const action = String(caller.input.action ?? '') as MerchantAction;
        if (!MERCHANT_ACTIONS.includes(action)) return res.status(400).json({ error: 'Unknown action.', errorCode: 'invalid-action' });
        const result = await merchantRunAct(caller.slug, save, action, { sector: caller.input.sector }, now);
        if (!result.ok) return res.status(result.status).json({ error: result.error, errorCode: 'refused' });
        return res.status(200).json({ ok: true, run: result.view, serverNow: now, ...(result.match ? { match: result.match } : {}) });
    } catch (error) {
        console.error('[world/merchant-run]', error);
        return res.status(503).json({ error: 'The merchant run is temporarily unavailable.', errorCode: 'unavailable' });
    }
}
