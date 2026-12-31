/*
 * Admin controls for the Wandering Master: send one out, or call
 * him home.
 *
 *   GET                                         the master as he stands
 *   POST { action: 'start', who?, sector?, openMs?, moveMs? }
 *        who is genzo | rokuro | toma, and sector is where he sets out from
 *        (open wild land on a road, not a village gate and not Central). Both
 *        are drawn when left out. openMs is how long he walks (two days when
 *        left out) and moveMs how long he stays in one sector (half an hour).
 *   POST { action: 'stop' }
 *   POST { action: 'seat', player, settled? }
 *        put the named player's bout at the halt, or past a match won at the
 *        table named by settled (cards | pets). For the play-through test
 *        only, which would otherwise have to win a whole fight first.
 *
 * His secret is in no reply here either.
 */
import type { ApiRequest, ApiResponse } from '../_vercel.js';
import { cors } from '../_utils.js';
import { isFullAdmin } from '../_auth.js';
import { enforceRateLimit } from '../_ratelimit.js';
import { masterPublicRow, readMasterPublicRow, seatMasterBout, startWanderingMaster, stopWanderingMaster } from '../world/_wandering-master.js';

export default async function handler(req: ApiRequest, res: ApiResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'GET' && req.method !== 'POST') return res.status(405).end();
    if (!isFullAdmin(req)) return res.status(403).json({ error: 'Full admin access required.' });
    if (!enforceRateLimit(req, res, 'admin-wandering-master', req.method === 'GET' ? 30 : 12, 60_000)) return;
    res.setHeader('Cache-Control', 'no-store');
    try {
        if (req.method === 'GET') return res.status(200).json({ master: await readMasterPublicRow() });
        const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body ?? {});
        const action = String(body.action ?? '');
        if (action === 'start') {
            const started = await startWanderingMaster({ who: body.who, sector: body.sector, openMs: body.openMs, moveMs: body.moveMs });
            if (!started.ok) return res.status(409).json({ error: started.error });
            return res.status(200).json({ ok: true, master: masterPublicRow(started.master) });
        }
        if (action === 'stop') return res.status(200).json({ ok: true, stopped: await stopWanderingMaster(), master: await readMasterPublicRow() });
        if (action === 'seat') {
            const seated = await seatMasterBout(String(body.player ?? ''), body.settled);
            return seated.ok ? res.status(200).json({ ok: true }) : res.status(409).json({ error: seated.error });
        }
        return res.status(400).json({ error: "action must be 'start', 'stop' or 'seat'." });
    } catch (error) {
        console.error('[admin/wandering-master]', error);
        return res.status(503).json({ error: 'Wandering master controls are temporarily unavailable.' });
    }
}
