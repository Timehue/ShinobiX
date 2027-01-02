/*
 * Admin controls for the merchant run: put a merchant on the road
 * or call him back, outside the calendar's own run every other day.
 *
 *   GET                                    the run as it stands, and the next calendar run
 *   POST { action: 'start', guardVillage?, raidVillage?, hopMs?, caravanGuards? }
 *        Villages left out are drawn at random. hopMs is how long he stays in
 *        each sector (bounded by the rules; four minutes when left out).
 *        caravanGuards is how many computer-run guards ride the cart (0 to 2,
 *        2 when left out).
 *   POST { action: 'stop' }
 */
import type { ApiRequest, ApiResponse } from '../_vercel.js';
import { cors } from '../_utils.js';
import { isFullAdmin } from '../_auth.js';
import { enforceRateLimit } from '../_ratelimit.js';
import { merchantNextRun } from '../../shared/merchant-run.js';
import { readMerchantRun, startMerchantRun, stopMerchantRun } from '../world/_merchant-run.js';

export default async function handler(req: ApiRequest, res: ApiResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'GET' && req.method !== 'POST') return res.status(405).end();
    if (!isFullAdmin(req)) return res.status(403).json({ error: 'Full admin access required.' });
    if (!enforceRateLimit(req, res, 'admin-merchant-run', req.method === 'GET' ? 30 : 8, 60_000)) return;
    res.setHeader('Cache-Control', 'no-store');
    try {
        if (req.method === 'GET') return res.status(200).json({ run: await readMerchantRun(), next: merchantNextRun(Date.now()) });
        const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body ?? {});
        const action = String(body.action ?? '');
        if (action === 'start') {
            const started = await startMerchantRun({ guardVillage: body.guardVillage, raidVillage: body.raidVillage, hopMs: body.hopMs, caravanGuards: body.caravanGuards });
            if (!started.ok) return res.status(409).json({ error: started.error });
            return res.status(200).json({ ok: true, run: started.run });
        }
        if (action === 'stop') return res.status(200).json({ ok: true, stopped: await stopMerchantRun(), run: await readMerchantRun() });
        return res.status(400).json({ error: "action must be 'start' or 'stop'." });
    } catch (error) {
        console.error('[admin/merchant-run]', error);
        return res.status(503).json({ error: 'Merchant run controls are temporarily unavailable.' });
    }
}
