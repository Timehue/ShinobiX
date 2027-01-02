import { safeLogValue } from '../_safe-log.js';
import type { ApiRequest, ApiResponse } from '../_vercel.js';
import { cors } from '../_utils.js';
import { authedPlayerOrAdmin } from '../_auth.js';
import { LockContendedError } from '../_lock.js';
import { enforceRateLimitKv } from '../_ratelimit.js';
import { SaveDebitRefusal } from '../_save-debit-saga.js';
import { isPlayerSaveVersionConflict } from '../save/_projected-write.js';
import { coastRematchViews, supplyCoastRematchDepot } from './_rematch.js';

/*
 * POST /api/coast/rematch (api/coast/_rematch.ts)
 *
 *   state                                -> { ok, rematches }   the rematches the player's clan is in
 *   supply { rematchId, depot, requestId } -> { ok, character, _saveVersion, rematches }
 *                                           a holder delivers binding fiber to a depot (retry-safe)
 *
 * Depot fights go through /api/missions/ai-fight-start as world fights of kind
 * 'coast-rematch', like a garrison fight; the server reads the rematch row to
 * decide who may fight and scores the depot when the fight settles.
 */
const ACTIONS = new Set(['state', 'supply']);

export default async function handler(req: ApiRequest, res: ApiResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') return res.status(405).end();
    try {
        const body = (typeof req.body === 'string' ? JSON.parse(req.body) : (req.body ?? {})) as Record<string, unknown>;
        const action = typeof body.action === 'string' ? body.action : '';
        if (!ACTIONS.has(action)) return res.status(400).json({ error: 'Unknown action.' });
        const identity = await authedPlayerOrAdmin(req);
        if (!identity || identity.admin) return res.status(401).json({ error: 'Player authentication required.' });
        if (!(await enforceRateLimitKv(req, res, `coast-rematch-${action}`, action === 'state' ? 30 : 12, 60_000, identity.name))) return;
        if (action === 'supply') {
            const settled = await supplyCoastRematchDepot({ playerName: identity.name, rematchId: body.rematchId, depot: body.depot, requestId: body.requestId });
            return res.status(200).json({ ok: true, ...settled, requestId: body.requestId, rematches: await coastRematchViews(identity.name) });
        }
        return res.status(200).json({ ok: true, rematches: await coastRematchViews(identity.name) });
    } catch (err) {
        if (err instanceof SaveDebitRefusal) return res.status(err.status).json({ error: err.message, ...err.details });
        if (err instanceof LockContendedError || isPlayerSaveVersionConflict(err)) return res.status(503).json({ error: 'The depot is busy. Please retry.' });
        console.error('[coast/rematch]', safeLogValue(err));
        return res.status(500).json({ error: 'Internal server error.' });
    }
}
