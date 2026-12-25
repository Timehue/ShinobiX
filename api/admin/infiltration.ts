/*
 * Read-only support view of one player's infiltration job, with the parts the
 * player is never sent: which room holds the key, and where every sentry is.
 * The browser play-through uses it to plan an unseen route.
 *
 *   GET ?playerName=<name>    the stored job, or null
 */
import type { ApiRequest, ApiResponse } from '../_vercel.js';
import { cors, safeName } from '../_utils.js';
import { isFullAdmin } from '../_auth.js';
import { enforceRateLimit } from '../_ratelimit.js';
import { readInfiltrationRow } from '../world/_infiltration.js';

export default async function handler(req: ApiRequest, res: ApiResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'GET') return res.status(405).end();
    if (!isFullAdmin(req)) return res.status(403).json({ error: 'Full admin access required.' });
    if (!enforceRateLimit(req, res, 'admin-infiltration', 30, 60_000)) return;
    res.setHeader('Cache-Control', 'no-store');
    const slug = safeName(String(req.query.playerName ?? ''));
    if (!slug) return res.status(400).json({ error: 'playerName is required.' });
    try {
        return res.status(200).json({ run: (await readInfiltrationRow(slug)).run });
    } catch (error) {
        console.error('[admin/infiltration]', error);
        return res.status(503).json({ error: 'The job could not be read.' });
    }
}
