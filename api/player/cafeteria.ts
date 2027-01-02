import { safeLogValue } from '../_safe-log.js';
import type { VercelRequest, VercelResponse } from '../_vercel.js';
import { kv } from '../_storage.js';
import { authedPlayerOrAdmin } from '../_auth.js';
import { enforceRateLimitKv } from '../_ratelimit.js';
import { cors, safeName } from '../_utils.js';
import { onlineStore } from '../_realtime/online-store.js';
import { mutatePlayerSave } from '../save/_mutate-player-save.js';
import { applyCafeteriaMeal, cafeteriaMeal, cookRecipe, applyCookRecipe } from './_cafeteria.js';
import { villageStoresEnabled } from '../_release-flags.js';
import { parseSettlementRequestId, inspectSettlementReceipt, appendSettlementReceipt, ownReceiptValue } from '../_settlement-receipts.js';
import { recordEconomyTxn } from '../_economy.js';

/*
 * /api/player/cafeteria - POST
 *
 * Server-side cafeteria meals. The client no longer edits ryo/vitals directly;
 * the server checks balance, blocks active battles, applies the meal under the
 * save lock, and returns the updated character snapshot.
 *
 * Village Stores COOK path — body { playerName, recipeId } (instead of mealId):
 * consumes ryo + 1 hunt material, mints ration-pack stacks (40 rations/day per
 * player), response { ok, cooked, dailyCooked, dailyCap, character, _saveVersion }.
 * 404 when the stores kill switch is set.
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') return res.status(405).end();

    try {
        const body = (typeof req.body === 'string' ? JSON.parse(req.body) : (req.body ?? {})) as Record<string, unknown>;
        const playerName = safeName(String(body.playerName ?? ''));
        const cooking = body.recipeId !== undefined;
        const recipe = cooking ? cookRecipe(body.recipeId) : null;
        const meal = cooking ? null : cafeteriaMeal(body.mealId);
        if (!playerName) return res.status(400).json({ error: 'Missing playerName.' });
        if (cooking && !villageStoresEnabled() && !String(recipe?.id ?? '').startsWith('fish-rations-')) return res.status(404).json({ error: 'Not found.' });
        if (cooking && !recipe) return res.status(400).json({ error: 'Unknown cook recipe.' });
        if (!cooking && !meal) return res.status(400).json({ error: 'Unknown Noodle Den meal.' });

        const identity = await authedPlayerOrAdmin(req, playerName);
        if (!identity) return res.status(401).json({ error: 'Authentication required.' });
        if (!identity.admin && identity.name !== playerName) return res.status(403).json({ error: 'You can only buy meals for your own account.' });
        if (!identity.admin && !(await enforceRateLimitKv(req, res, 'player-cafeteria', 30, 60_000, identity.name))) return;

        if (!identity.admin && onlineStore.get(playerName)?.inBattle) {
            return res.status(409).json({ error: 'Cannot eat while in an active battle.' });
        }
        if (!identity.admin && await kv.get(`battle-lock:${playerName}`)) {
            return res.status(409).json({ error: 'Resolve your active battle before eating.' });
        }

        const requestId = parseSettlementRequestId(body.requestId);
        if (body.requestId != null && !requestId) return res.status(400).json({ error: 'Invalid kitchen request ID.' });
        if (recipe) {
            if (recipe.id.startsWith('fish-rations-') && !requestId) return res.status(400).json({ error: 'A cooking request ID is required.' });
            // Set only on the fresh branch, so a receipt replay logs nothing.
            // mutatePlayerSave runs the callback once and throws on a lost
            // compare-and-set, so a true flag means the debit committed.
            let freshCook = false;
            const cooked = await mutatePlayerSave(playerName, ({ character }) => {
                const fingerprint = `cook:${recipe.id}`;
                const prior = requestId ? inspectSettlementReceipt(character, requestId, fingerprint) : null;
                if (prior?.status === 'replay') return { ok: true, character, write: false, value: ownReceiptValue(prior.receipt.value, ['cooked', 'dailyCooked', 'dailyCap']) };
                if (prior && prior.status !== 'fresh') return { ok: false, status: 409, error: 'This cooking request ID belongs to another action.' };
                const applied = applyCookRecipe(character, recipe);
                if (!applied.ok) return { ok: false, status: 400, error: applied.error };
                const value = { cooked: applied.cooked, dailyCooked: applied.dailyCooked, dailyCap: applied.dailyCap };
                const next = requestId && prior?.status === 'fresh' ? appendSettlementReceipt(applied.character, prior.receipts,
                    { requestId, fingerprint, value, settledAt: Date.now() }) : applied.character;
                freshCook = true;
                return { ok: true, character: next, value };
            });
            if (!cooked.ok) return res.status(cooked.status).json({ error: cooked.error });
            // Economy telemetry (I-19): the ryo the recipe burned, after the commit.
            if (freshCook && recipe.ryo > 0) {
                void recordEconomyTxn({
                    txnId: `cafeteria-cook:${playerName}:${requestId ?? cooked._saveVersion}`,
                    player: playerName,
                    currency: 'ryo',
                    delta: -recipe.ryo,
                    source: 'cafeteria.cook',
                    balanceAfter: Number(cooked.character.ryo ?? 0),
                });
            }
            return res.status(200).json({ ok: true, recipe: recipe.id, ...cooked.value, character: cooked.character, _saveVersion: cooked._saveVersion });
        }

        const out = await mutatePlayerSave(playerName, ({ character }) => {
            // A lost response can arrive after the last ryo was spent or a
            // later fight. A retry confirms the order without healing again.
            const fingerprint = `meal:${meal!.id}`;
            const prior = requestId ? inspectSettlementReceipt(character, requestId, fingerprint) : null;
            if (prior?.status === 'replay') return { ok: true, character, write: false, value: { replayed: true } };
            if (prior && prior.status !== 'fresh') return { ok: false, status: 409, error: 'This order ID belongs to another purchase.' };
            const applied = applyCafeteriaMeal(character, meal!);
            if (!applied.ok) return { ok: false, status: 400, error: applied.error };
            const next = requestId && prior?.status === 'fresh' ? appendSettlementReceipt(applied.character, prior.receipts,
                { requestId, fingerprint, value: { mealId: meal!.id }, settledAt: Date.now() }) : applied.character;
            return { ok: true, character: next, value: { replayed: false } };
        });

        if (!out.ok) return res.status(out.status).json({ error: out.error });
        // Economy telemetry (I-19): the meal's ryo sink, after the commit.
        if (!out.value.replayed && meal!.cost > 0) {
            void recordEconomyTxn({
                txnId: `cafeteria-meal:${playerName}:${out._saveVersion}`,
                player: playerName,
                currency: 'ryo',
                delta: -meal!.cost,
                source: 'cafeteria.meal',
                balanceAfter: Number(out.character.ryo ?? 0),
            });
        }
        return res.status(200).json({ ok: true, meal, character: out.character, _saveVersion: out._saveVersion, ...(out.value.replayed ? { replayed: true } : {}) });
    } catch (err) {
        console.error('[player/cafeteria]', safeLogValue(err));
        return res.status(500).json({ error: 'Internal server error.' });
    }
}
