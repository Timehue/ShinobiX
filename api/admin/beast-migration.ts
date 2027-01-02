/*
 * Admin controls for the Beast migration: set a herd walking, or
 * call it off.
 *
 *   GET                                    the herd as it stands
 *   POST { action: 'start', hopMs?, sector? }
 *        hopMs is its stay in each sector. sector is where it sets out from
 *        (drawn from its id when left out; it must be open wild land).
 *   POST { action: 'stop' }
 *   POST { action: 'stalk', player }
 *        the named player's stalk under way as stored: its key, its temper and
 *        its signs, which no player is ever sent. The play-through test reads
 *        its answers from this.
 */
import type { ApiRequest, ApiResponse } from '../_vercel.js';
import { cors } from '../_utils.js';
import { isFullAdmin } from '../_auth.js';
import { enforceRateLimit } from '../_ratelimit.js';
import { readMigrationRow, readMigrationStalk, startMigration, stopMigration } from '../world/_beast-migration.js';

export default async function handler(req: ApiRequest, res: ApiResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'GET' && req.method !== 'POST') return res.status(405).end();
    if (!isFullAdmin(req)) return res.status(403).json({ error: 'Full admin access required.' });
    if (!enforceRateLimit(req, res, 'admin-beast-migration', req.method === 'GET' ? 30 : 8, 60_000)) return;
    res.setHeader('Cache-Control', 'no-store');
    try {
        if (req.method === 'GET') return res.status(200).json({ migration: await readMigrationRow() });
        const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body ?? {});
        const action = String(body.action ?? '');
        if (action === 'start') {
            const started = await startMigration({ hopMs: body.hopMs, sector: body.sector });
            if (!started.ok) return res.status(409).json({ error: started.error });
            return res.status(200).json({ ok: true, migration: started.migration });
        }
        if (action === 'stop') return res.status(200).json({ ok: true, stopped: await stopMigration(), migration: await readMigrationRow() });
        if (action === 'stalk') {
            const stalk = await readMigrationStalk(String(body.player ?? ''));
            if (!stalk) return res.status(404).json({ error: 'That player is not stalking a beast.' });
            return res.status(200).json({ ok: true, stalk });
        }
        return res.status(400).json({ error: "action must be 'start', 'stop' or 'stalk'." });
    } catch (error) {
        console.error('[admin/beast-migration]', error);
        return res.status(503).json({ error: 'Migration controls are temporarily unavailable.' });
    }
}
