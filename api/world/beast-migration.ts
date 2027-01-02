/*
 * The Beast migration, as a player sees and plays it (api/world/_beast-migration.ts).
 *
 *   GET  ?playerName=          `migration`: the herd as this player sees it, or
 *                              null when none is out.
 *   POST { playerName, action, kind?, move?, beat? }
 *        stalk (with `kind`: straggler | grown | leader)
 *        beat  (with `move`: creep | freeze | circle | bait, and `beat`)
 *        throw (with `beat`)
 *        leave
 *        `beat` is the beat the player was looking at. A stale one is refused.
 *
 * The capture is not started here: a throw leaves a request id, and the beast is
 * met through /api/pet/encounter-start with it, like any wild pet.
 */
import type { ApiRequest, ApiResponse } from '../_vercel.js';
import { kv } from '../_storage.js';
import { enforceRateLimit } from '../_ratelimit.js';
import { catacombsCaller } from '../catacombs/_http.js';
import { startScheduledWorldEvent } from './_event-calendar.js';
import { MIGRATION_ACTIONS, beastMigrationAct, beastMigrationFor, type BeastMigrationState, type MigrationAction } from './_beast-migration.js';

export default async function handler(req: ApiRequest, res: ApiResponse) {
    const caller = await catacombsCaller(req, res, ['GET', 'POST']);
    if (!caller) return;
    const reading = req.method === 'GET';
    if (!enforceRateLimit(req, res, `world-beast-migration-${reading ? 'read' : 'act'}`, reading ? 60 : 90, 60_000, caller.slug)) return;
    try {
        const save = await kv.get<{ character?: Record<string, unknown> }>(`save:${caller.slug}`);
        if (!save?.character) return res.status(404).json({ error: 'No character.', errorCode: 'no-character' });
        const now = Date.now();
        let state: BeastMigrationState | null;
        if (reading) {
            // Nothing ticks: the first player seen after an event's hour sets it off.
            await startScheduledWorldEvent(now);
            state = await beastMigrationFor(caller.slug, save, now);
        } else {
            const action = String(caller.input.action ?? '') as MigrationAction;
            if (!MIGRATION_ACTIONS.includes(action)) return res.status(400).json({ error: 'Unknown action.', errorCode: 'invalid-action' });
            const result = await beastMigrationAct(caller.slug, save, action, { kind: caller.input.kind, move: caller.input.move, beat: caller.input.beat }, now);
            if (!result.ok) return res.status(result.status).json({ error: result.error, errorCode: 'refused' });
            state = result.state;
        }
        return res.status(200).json({ ok: true, ...(state ?? { migration: null }), serverNow: now });
    } catch (error) {
        console.error('[world/beast-migration]', error);
        return res.status(503).json({ error: 'The herd is temporarily out of sight.', errorCode: 'unavailable' });
    }
}
