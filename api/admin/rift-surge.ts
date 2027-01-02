/*
 * Admin controls for the rift surge: open a mouth, or call it off.
 *
 *   GET                                               the surge as it stands
 *   POST { action: 'start', sector?, openMs?, needed? }
 *        sector is drawn when left out, and must be open wild land. openMs is
 *        how long it stands, needed how much closing it takes.
 *   POST { action: 'stop' }                           pays nobody
 */
import type { ApiRequest, ApiResponse } from '../_vercel.js';
import { cors } from '../_utils.js';
import { isFullAdmin } from '../_auth.js';
import { enforceRateLimit } from '../_ratelimit.js';
import { currentSurge, startRiftSurge, stopRiftSurge } from '../world/_rift-surge.js';

export default async function handler(req: ApiRequest, res: ApiResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'GET' && req.method !== 'POST') return res.status(405).end();
    if (!isFullAdmin(req)) return res.status(403).json({ error: 'Full admin access required.' });
    if (!enforceRateLimit(req, res, 'admin-rift-surge', req.method === 'GET' ? 30 : 8, 60_000)) return;
    res.setHeader('Cache-Control', 'no-store');
    try {
        if (req.method === 'GET') return res.status(200).json({ surge: await currentSurge() });
        const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body ?? {});
        if (body.action === 'start') {
            const started = await startRiftSurge({ sector: body.sector, openMs: body.openMs, needed: body.needed });
            return started.ok ? res.status(200).json(started) : res.status(409).json({ error: started.error });
        }
        if (body.action === 'stop') return res.status(200).json({ ok: true, stopped: await stopRiftSurge(), surge: await currentSurge() });
        return res.status(400).json({ error: "action must be 'start' or 'stop'." });
    } catch (error) {
        console.error('[admin/rift-surge]', error);
        return res.status(503).json({ error: 'Surge controls are temporarily unavailable.' });
    }
}
