import { inventoryGrowthBlock } from '../_inventory-capacity.js';
import { safeLogValue } from '../_safe-log.js';
import type { ApiRequest, ApiResponse } from '../_vercel.js';
import { cors, safeName } from '../_utils.js';
import { authedPlayerOrAdmin } from '../_auth.js';
import { enforceRateLimitKv } from '../_ratelimit.js';
import { mutatePlayerSave } from '../save/_mutate-player-save.js';
import { recordForgedItem } from '../_forged-item-registry.js';
import { creditClanObjective } from '../clan/_objective-credit.js';
import { legacyActivityCommit } from '../_legacy-activity-commit.js';
import { recordEconomyTxn } from '../_economy.js';
import { SCHEMATIC_BUILD_FEE } from '../../shared/schematic-recipes.js';
import { makeNamedForgeReceipt, resolveNamedForgeReplay } from './_named.js';
import { CREATOR_ITEM_CAP } from './named.js';
import { buildSchematicItem, debitSchematicBuild, readSchematicRequest, rollSchematicBuild, schematicCostError, withSchematicGearUnlock } from './_schematic.js';

/*
 * POST /api/craft/schematic: build one schematic into a piece of gear
 * (docs/plans/gear-schematics-plan.md B2). The schematic, the materials, the
 * ryo fee and the Stat Seal leave, and the rolled piece arrives, in one save
 * write. `requestId` makes a lost-response retry return the same piece instead
 * of charging again. Every roll is kept.
 */

const cleanToken = (value: unknown) => typeof value === 'string' && /^[A-Za-z0-9]{16,96}$/.test(value) ? value : '';
const REGISTRY_UNAVAILABLE = 'Forged gear storage is temporarily unavailable. Retry this build with the same request.';

async function registerItem(item: Record<string, unknown>): Promise<boolean> {
    try {
        await recordForgedItem(item, { required: true });
        return true;
    } catch (error) {
        console.error('[craft/schematic] registry write failed', safeLogValue(error));
        return false;
    }
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') return res.status(405).end();
    try {
        const body = (typeof req.body === 'string' ? JSON.parse(req.body) : (req.body ?? {})) as Record<string, unknown>;
        const playerName = safeName(String(body.playerName ?? ''));
        const requestId = cleanToken(body.requestId);
        if (!playerName || !requestId) return res.status(400).json({ error: 'Invalid schematic request. Refresh and try again.' });
        const identity = await authedPlayerOrAdmin(req, playerName);
        if (!identity) return res.status(401).json({ error: 'Authentication required.' });
        if (!identity.admin && identity.name !== playerName) return res.status(403).json({ error: 'Not your forge.' });
        if (!identity.admin && !(await enforceRateLimitKv(req, res, 'craft-schematic', 60, 60_000, identity.name))) return;
        const request = readSchematicRequest(body);
        if ('error' in request) return res.status(400).json({ error: request.error });

        const result = await mutatePlayerSave<{ replayed: boolean; item: Record<string, unknown> | null }>(playerName, async ({ character, record }) => {
            const receipts = Array.isArray(character.redeemedSchematicBuilds)
                ? character.redeemedSchematicBuilds.filter((value): value is string => typeof value === 'string')
                : [];
            const creatorItems = Array.isArray(record.creatorItems) ? record.creatorItems as Array<Record<string, unknown>> : [];
            const replay = resolveNamedForgeReplay(receipts, requestId, creatorItems);
            if (replay.matched) {
                if (replay.item && !(await registerItem(replay.item))) return { ok: false as const, status: 503, error: REGISTRY_UNAVAILABLE };
                return { ok: true as const, character, write: false, value: { replayed: true, item: replay.item } };
            }
            // The level, the schematic, the seal and every material are read
            // from the stored save. Nothing is spent unless all of it is there.
            const costError = schematicCostError(character, request);
            if (costError) return { ok: false as const, status: 409, error: costError };
            const paid = debitSchematicBuild(character, request);
            const roll = paid ? rollSchematicBuild(request) : null;
            if (!paid || !roll) return { ok: false as const, status: 409, error: 'You cannot afford this build.' };
            const item = buildSchematicItem(roll);
            const inventory = Array.isArray(paid.inventory) ? paid.inventory as string[] : [];
            const built = withSchematicGearUnlock({
                ...paid, inventory: [...inventory, String(item.id)],
                redeemedSchematicBuilds: [...receipts.slice(-49), makeNamedForgeReceipt(requestId, String(item.id))],
            }, roll);
            // Refused before anything commits, so a full inventory costs nothing.
            const grew = inventoryGrowthBlock(character, built);
            if (grew) return { ok: false as const, status: grew.status, error: grew.error };
            // The registry copy must exist before the paid save commits.
            if (!(await registerItem(item))) return { ok: false as const, status: 503, error: REGISTRY_UNAVAILABLE };
            return { ok: true as const, character: built, recordPatch: { creatorItems: [...creatorItems.slice(-(CREATOR_ITEM_CAP - 1)), item] }, value: { replayed: false, item },
                // Building replaced the fixed gear recipes, which counted toward Legacy crafts.
                ...await legacyActivityCommit(playerName, character, { craftsCompleted: 1 }) };
        });
        if (!result.ok) return res.status(result.status).json({ error: result.error });
        // The ryo fee is a sink, logged once: a replay moved nothing.
        if (!result.value.replayed) {
            const fee = SCHEMATIC_BUILD_FEE[request.schematic.tier];
            void recordEconomyTxn({ txnId: `schematic:${playerName}:${requestId}:ryo`, player: playerName, currency: 'ryo', delta: -fee, source: 'craft.schematic', balanceAfter: Math.max(0, Math.floor(Number(result.character.ryo) || 0)) });
        }
        // Clan objective bars: a committed build is a craft. The event id dedupes a replay.
        const clanObjectiveCredit = await creditClanObjective({ player: playerName, clan: String(result.character.clan ?? ''), activity: 'craft', eventId: `schematic-craft:${requestId}` });
        return res.status(200).json({ ok: true, ...result.value, character: result.character, _saveVersion: result._saveVersion,
            ...(clanObjectiveCredit ? { clanObjectiveCredit } : {}) });
    } catch (error) {
        console.error('[craft/schematic]', safeLogValue(error));
        return res.status(500).json({ error: 'Internal server error.' });
    }
}
