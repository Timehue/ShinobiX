/*
 * POST /api/shop/sell — RETIRED 2026-12-17.
 *
 * A second door to NPC buy-back that no client called: every sale goes
 * through /api/inventory/sell, which prices through the same table
 * (api/inventory/_sale.ts). It answers 410 and points at the live route, and
 * stays registered so an old bundle gets a clear answer rather than a 404.
 * Its receipts (`redeemedShopSales`) are left on saves; nothing reads them.
 */
import type { VercelRequest, VercelResponse } from '../_vercel.js';
import { cors } from '../_utils.js';

export const SHOP_SELL_RETIRED_MESSAGE = 'Sell items from your Inventory.';

export default async function handler(req: VercelRequest, res: VercelResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') return res.status(405).end();
    return res.status(410).json({ error: SHOP_SELL_RETIRED_MESSAGE, retired: true });
}
