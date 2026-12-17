/*
 * POST /api/player/stat-respec — RETIRED 2026-12-16.
 *
 * No client has called this since the Profile screen moved its paid stat reset
 * to /api/profile/settle (action `respec-stats`), which debits Fate Shards
 * through the ledger helper and refuses corrupt stats instead of quietly
 * normalising them. Keeping a second, weaker door to the same purchase open
 * served no one, so it answers 410 and points at the live one. It stays
 * registered so an old bundle gets a clear answer rather than a 404.
 */
import type { VercelRequest, VercelResponse } from '../_vercel.js';
import { cors } from '../_utils.js';

export const STAT_RESPEC_RETIRED_MESSAGE = 'Stat resets now happen on the Profile screen.';

export default async function handler(req: VercelRequest, res: VercelResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') return res.status(405).end();
    return res.status(410).json({ error: STAT_RESPEC_RETIRED_MESSAGE, retired: true });
}
