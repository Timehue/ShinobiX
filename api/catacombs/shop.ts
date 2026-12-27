import type { ApiRequest, ApiResponse } from '../_vercel.js';
import { LockContendedError } from '../_lock.js';
import { enforceRateLimit } from '../_ratelimit.js';
import { isPlayerSaveVersionConflict, SAVE_VERSION_CONFLICT_REPLY } from '../save/_projected-write.js';
import { CATACOMBS_REQUEST_ID } from '../../shared/catacombs.js';
import { catacombsCaller } from './_http.js';
import { buyCatacombsShopItem, listCatacombsShop } from './_shop.js';

/**
 * The Hollow Shard shop. GET lists the shelves with the caller's counts for
 * this week and month; POST buys one of a shelf. The browser names the shelf
 * and nothing else: the price, the reward and the limit are the server's.
 */
export default async function handler(req: ApiRequest, res: ApiResponse) {
    try {
        const caller = await catacombsCaller(req, res, ['GET', 'POST']);
        if (!caller) return;
        const { slug, admin, input } = caller;
        if (req.method === 'GET') {
            if (!enforceRateLimit(req, res, 'catacombs-shop-list', 60, 60_000, slug)) return;
            const shop = await listCatacombsShop(slug);
            if (!shop) return res.status(404).json({ error: 'Player save not found.', errorCode: 'save-not-found' });
            return res.status(200).json({ ok: true, ...shop });
        }
        if (!enforceRateLimit(req, res, 'catacombs-shop', 20, 60_000, slug)) return;
        const requestId = String(input.requestId ?? '');
        if (!CATACOMBS_REQUEST_ID.test(requestId)) return res.status(400).json({ error: 'That purchase could not be read.', errorCode: 'invalid-request' });
        const bought = await buyCatacombsShopItem({ slug, admin, itemId: input.itemId, requestId, name: input.name, flavorText: input.flavorText, slot: input.slot, choice: input.choice });
        if (!bought.ok) return res.status(bought.status).json({ error: bought.error, errorCode: bought.errorCode });
        return res.status(200).json({
            ok: true, item: bought.item, bought: bought.bought, remaining: bought.remaining, shards: bought.shards,
            // The character and version of the exact record this purchase committed (or, on a replay, the save as it stands).
            character: bought.character, _saveVersion: bought._saveVersion, reveal: bought.reveal, replayed: bought.replayed,
        });
    } catch (error) {
        // Another write reached the save first, or the shop's lock was busy. Nothing was spent,
        // and the same requestId can be sent again.
        if (isPlayerSaveVersionConflict(error)) return res.status(503).json(SAVE_VERSION_CONFLICT_REPLY);
        if (error instanceof LockContendedError) return res.status(503).json({ error: 'The shop is busy. Try again.', errorCode: 'busy', retryable: true });
        console.error('[catacombs/shop]', error);
        return res.status(500).json({ error: 'The Hollow Shard shop could not be reached.' });
    }
}
