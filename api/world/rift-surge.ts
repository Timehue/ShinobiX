/*
 * The rift surge, as a player sees it (api/world/_rift-surge.ts).
 *
 *   GET ?playerName=   `surge`: the open mouth, the rifts this player could
 *                      take there and what each would close, or null.
 *
 * A rift is taken with /api/sector/rift-quest { action: 'accept', surge: true }.
 */
import type { ApiRequest, ApiResponse } from '../_vercel.js';
import { kv } from '../_storage.js';
import { enforceRateLimit } from '../_ratelimit.js';
import { catacombsCaller } from '../catacombs/_http.js';
import { startScheduledWorldEvent } from './_event-calendar.js';
import { riftSurgeFor } from './_rift-surge.js';

export default async function handler(req: ApiRequest, res: ApiResponse) {
    const caller = await catacombsCaller(req, res, ['GET']);
    if (!caller) return;
    if (!enforceRateLimit(req, res, 'world-rift-surge', 60, 60_000, caller.slug)) return;
    try {
        const save = await kv.get<{ character?: Record<string, unknown> }>(`save:${caller.slug}`);
        if (!save?.character) return res.status(404).json({ error: 'No character.', errorCode: 'no-character' });
        const now = Date.now();
        // Nothing ticks: the first player seen after an event's hour sets it off.
        await startScheduledWorldEvent(now);
        const { payout, surge } = await riftSurgeFor(caller.slug, save, now) ?? { surge: null };
        // The read that pays a finished surge also hands back the saved character, so the wallet shows it.
        return res.status(200).json({ ok: true, surge, serverNow: now, ...(payout?.character ? { character: payout.character, _saveVersion: payout._saveVersion } : {}) });
    } catch (error) {
        console.error('[world/rift-surge]', error);
        return res.status(503).json({ error: 'The rift surge is temporarily unavailable.', errorCode: 'unavailable' });
    }
}
