/*
 * Admin controls for the Bandit Holdout: raise one, or call it off.
 *
 *   GET                                    the holdout as it stands
 *   POST { action: 'start', openMs?, sector? }
 *        openMs is how long it stands (a day when left out). sector is where it
 *        stands (drawn from its id when left out; it must be open wild land,
 *        not a village gate and not Central).
 *   POST { action: 'stop' }
 *   POST { action: 'sneak-seed', player }
 *        the named player's sabotage job under way as { id, key, defence,
 *        attempt, sector, run }. The key, and the run as stored, are what no
 *        player is ever sent; the play-through test plans its route from them.
 *
 * The holdout's own secret is in no reply here either.
 */
import type { ApiRequest, ApiResponse } from '../_vercel.js';
import { cors } from '../_utils.js';
import { isFullAdmin } from '../_auth.js';
import { enforceRateLimit } from '../_ratelimit.js';
import { holdoutPublicRow, readHoldoutPublicRow, readHoldoutSneakSeed, startHoldout, stopHoldout } from '../world/_bandit-holdout.js';

export default async function handler(req: ApiRequest, res: ApiResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'GET' && req.method !== 'POST') return res.status(405).end();
    if (!isFullAdmin(req)) return res.status(403).json({ error: 'Full admin access required.' });
    if (!enforceRateLimit(req, res, 'admin-bandit-holdout', req.method === 'GET' ? 30 : 8, 60_000)) return;
    res.setHeader('Cache-Control', 'no-store');
    try {
        if (req.method === 'GET') return res.status(200).json({ holdout: await readHoldoutPublicRow() });
        const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body ?? {});
        const action = String(body.action ?? '');
        if (action === 'start') {
            const started = await startHoldout({ openMs: body.openMs, sector: body.sector });
            if (!started.ok) return res.status(409).json({ error: started.error });
            return res.status(200).json({ ok: true, holdout: holdoutPublicRow(started.holdout) });
        }
        if (action === 'stop') return res.status(200).json({ ok: true, stopped: await stopHoldout(), holdout: await readHoldoutPublicRow() });
        if (action === 'sneak-seed') {
            const job = await readHoldoutSneakSeed(String(body.player ?? ''));
            if (!job) return res.status(404).json({ error: 'That player has no sabotage under way.' });
            return res.status(200).json({ ok: true, ...job });
        }
        return res.status(400).json({ error: "action must be 'start', 'stop' or 'sneak-seed'." });
    } catch (error) {
        console.error('[admin/bandit-holdout]', error);
        return res.status(503).json({ error: 'Holdout controls are temporarily unavailable.' });
    }
}
