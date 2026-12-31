/*
 * Admin controls for the sealed messenger: muster the couriers or
 * call the event off. The calendar (api/world/_event-calendar.ts) starts them otherwise.
 *
 *   GET                                    the event as it stands (the whole row, the real courier included)
 *   POST { action: 'start', defendVillage?, raidVillage?, hopMs?, musterMs?, npcGuards? }
 *        Villages left out are drawn at random. musterMs is how long the
 *        couriers stand at the gate (eight minutes when left out), hopMs how
 *        long each stays in a sector on the road (three minutes when left out);
 *        both are bounded by the rules. npcGuards is how many guards of its own
 *        each courier has (0 or 1, 1 when left out).
 *   POST { action: 'stop' }
 */
import type { ApiRequest, ApiResponse } from '../_vercel.js';
import { cors } from '../_utils.js';
import { isFullAdmin } from '../_auth.js';
import { enforceRateLimit } from '../_ratelimit.js';
import { readMessengerRun, startMessengerRun, stopMessengerRun } from '../world/_sealed-messenger.js';

export default async function handler(req: ApiRequest, res: ApiResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'GET' && req.method !== 'POST') return res.status(405).end();
    if (!isFullAdmin(req)) return res.status(403).json({ error: 'Full admin access required.' });
    if (!enforceRateLimit(req, res, 'admin-sealed-messenger', req.method === 'GET' ? 30 : 8, 60_000)) return;
    res.setHeader('Cache-Control', 'no-store');
    try {
        if (req.method === 'GET') return res.status(200).json({ run: await readMessengerRun() });
        const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body ?? {});
        const action = String(body.action ?? '');
        if (action === 'start') {
            const started = await startMessengerRun({ defendVillage: body.defendVillage, raidVillage: body.raidVillage, hopMs: body.hopMs, musterMs: body.musterMs, npcGuards: body.npcGuards });
            if (!started.ok) return res.status(409).json({ error: started.error });
            return res.status(200).json({ ok: true, run: started.run });
        }
        if (action === 'stop') return res.status(200).json({ ok: true, stopped: await stopMessengerRun(), run: await readMessengerRun() });
        return res.status(400).json({ error: "action must be 'start' or 'stop'." });
    } catch (error) {
        console.error('[admin/sealed-messenger]', error);
        return res.status(503).json({ error: 'Sealed messenger controls are temporarily unavailable.' });
    }
}
