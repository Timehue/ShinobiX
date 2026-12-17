/*
 * POST /api/village/open-war-crate — RETIRED 2026-12-17.
 *
 * This was a compatibility alias for bundles released before
 * /api/inventory/open-war-crate became the canonical route. Every current
 * client opens crates there, so the alias answers 410 instead of running the
 * same settlement through a second door. It stays registered (and on the NPC
 * guard list) so an old bundle gets a clear answer rather than a 404.
 */
import type { VercelRequest, VercelResponse } from '../_vercel.js';
import { cors } from '../_utils.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') return res.status(405).end();
    return res.status(410).json({ error: 'Open war crates from your Inventory.', retired: true });
}
