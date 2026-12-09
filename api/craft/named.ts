import { inventoryGrowthBlock } from '../_inventory-capacity.js';
import { safeLogValue } from '../_safe-log.js';
import type { VercelRequest, VercelResponse } from '../_vercel.js';
import { kv } from '../_storage.js';
import { cors, safeName } from '../_utils.js';
import { authedPlayerOrAdmin } from '../_auth.js';
import { enforceRateLimitKv } from '../_ratelimit.js';
import { mutatePlayerSave } from '../save/_mutate-player-save.js';
import { sanitizeUserText } from '../_text-moderation.js';
import { getActiveSilence } from '../admin/moderation.js';
import { buildNamedItem, debitNamedForge, makeNamedForgeReceipt, namedForgeCostError, resolveNamedForgeReplay, rollNamedForge, type NamedRoll } from './_named.js';
import { recordForgedItem } from '../_forged-item-registry.js';
import { NAMED_ITEM_LEVEL_REQ } from '../../shared/item-level-gate.js';
import { creditClanObjective } from '../clan/_objective-credit.js';
import { cleanCoastGoods } from '../../shared/coast-broker-catalog.js';

/**
 * The save sanitizer keeps up to 500 creatorItems (_sanitize-creator-items.ts,
 * pinned by named-creator-cap.test.ts). A roll used to keep only the newest 200,
 * so a large record silently lost its oldest forged-item definitions.
 */
export const CREATOR_ITEM_CAP = 500;

const cleanToken = (v: unknown) => typeof v === 'string' && /^[A-Za-z0-9]{16,96}$/.test(v) ? v : '';
const REGISTRY_UNAVAILABLE = 'Named gear storage is temporarily unavailable. Retry this forge with the same roll.';

async function registerNamedItem(item: Record<string, unknown>): Promise<boolean> {
    try {
        await recordForgedItem(item, { required: true });
        return true;
    } catch (error) {
        console.error('[craft/named] registry write failed', safeLogValue(error));
        return false;
    }
}

/**
 * Named gear is the level-90 tier (shared/item-level-gate.ts), so the FORGE
 * itself is gated, not just wearing the result. Rolling is gated too: letting a
 * level-20 player roll, name and pay for a piece they cannot equip for 70 levels
 * is a trap, and the roll is the step the player thinks of as "rolling for" one.
 * Reads the stored save — never a client-supplied level.
 */
async function forgeLevelBlocked(playerName: string): Promise<boolean> {
    const record = await kv.get<{ character?: { level?: unknown } }>(`save:${playerName}`);
    const level = Math.max(1, Math.floor(Number(record?.character?.level) || 1));
    return level < NAMED_ITEM_LEVEL_REQ;
}
export default async function handler(req: VercelRequest, res: VercelResponse) {
    cors(res, req); if (req.method === 'OPTIONS') return res.status(200).end(); if (req.method !== 'POST') return res.status(405).end();
    try {
        const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body ?? {});
        const playerName = safeName(String(body.playerName ?? '')); const action = String(body.action ?? '');
        if (!playerName || !['roll', 'forge'].includes(action)) return res.status(400).json({ error: 'Invalid named-forge request.' });
        const identity = await authedPlayerOrAdmin(req, playerName);
        if (!identity) return res.status(401).json({ error: 'Authentication required.' });
        if (!identity.admin && identity.name !== playerName) return res.status(403).json({ error: 'Not your forge.' });
        if (!identity.admin && !(await enforceRateLimitKv(req, res, 'craft-named', 60, 60_000, identity.name))) return;
        if (!identity.admin && await forgeLevelBlocked(playerName)) {
            return res.status(403).json({ error: `Named forging unlocks at level ${NAMED_ITEM_LEVEL_REQ}.`, requiredLevel: NAMED_ITEM_LEVEL_REQ });
        }
        // A named weapon's NAME is echoed into the public PvP battle log, so it is
        // a broadcast surface and a silence has to reach it. But the item itself
        // is stat gear, not a message: refusing the roll outright would take the
        // player's progression for the length of a silence. Instead the roll
        // proceeds and the AUTHORED TEXT is dropped; buildNamedItem falls back to
        // "Named Weapon" / a generated description. Silence costs speech.
        const silenced = identity.admin ? null : await getActiveSilence(identity.name);

        if (action === 'roll') {
            // Owner ruling 2026-10-15: the price is paid to ROLL and every roll
            // is kept — no discard, no re-roll. Charging, rolling and granting
            // the item are one save write. `requestId` makes a lost-response
            // retry return the same item instead of charging again.
            const requestId = cleanToken(body.requestId);
            if (!requestId) return res.status(400).json({ error: 'Invalid roll request. Refresh and try again.' });
            const kind = body.kind === 'armor' ? 'armor' : 'weapon';
            const name = silenced ? '' : sanitizeUserText(body.name, 60);
            const flavorText = silenced ? '' : sanitizeUserText(body.flavorText, 300);
            const result = await mutatePlayerSave<{ replayed: boolean; item: Record<string, unknown> | null; roll: NamedRoll | null }>(playerName, async ({ character, record }) => {
                const receipts = Array.isArray(character.redeemedNamedForges)
                    ? character.redeemedNamedForges.filter((value): value is string => typeof value === 'string')
                    : [];
                const creatorItems = Array.isArray(record.creatorItems) ? record.creatorItems as Array<Record<string, unknown>> : [];
                const replay = resolveNamedForgeReplay(receipts, requestId, creatorItems);
                if (replay.matched) {
                    if (replay.item && !(await registerNamedItem(replay.item))) {
                        return { ok: false as const, status: 503, error: REGISTRY_UNAVAILABLE };
                    }
                    return { ok: true as const, character, write: false, value: { replayed: true, item: replay.item, roll: null } };
                }
                const costError = namedForgeCostError(character, kind);
                if (costError) return { ok: false as const, status: 409, error: costError };
                // The Fate Cord (coast Iron Sovereigns good): the player picks 1 or 2 tags,
                // and one cord leaves the save in this same write as the roll.
                const fateCord = kind === 'weapon' && (body.fateCord === 1 || body.fateCord === 2) ? body.fateCord as 1 | 2 : null;
                if (body.fateCord !== undefined && body.fateCord !== null && !fateCord) {
                    return { ok: false as const, status: 400, error: 'A Fate Cord sets a named weapon to 1 or 2 tags.' };
                }
                const kept = cleanCoastGoods(character.coastGoods);
                if (fateCord && !kept['fate-cord']) return { ok: false as const, status: 409, error: 'You do not have a Fate Cord.' };
                const debited = debitNamedForge(character, kind);
                // Written as 0, never deleted: the save writer merges object keys.
                const paid = debited && fateCord ? { ...debited, coastGoods: { ...kept, 'fate-cord': kept['fate-cord']! - 1 } } : debited;
                if (!paid) return { ok: false as const, status: 409, error: `You can't afford a named ${kind} roll.` };
                const roll = rollNamedForge(kind, body.slot, fateCord ? { tagCount: fateCord } : {});
                const item = buildNamedItem(roll, name, flavorText);
                const inventory = Array.isArray(paid.inventory) ? paid.inventory as string[] : [];
                const forgedCharacter = { ...paid, inventory: [...inventory, item.id], redeemedNamedForges: [...receipts.slice(-49), makeNamedForgeReceipt(requestId, item.id)] };
                // Refused before anything commits, so a full inventory costs nothing.
                const grew = inventoryGrowthBlock(character, forgedCharacter);
                if (grew) return { ok: false as const, status: grew.status, error: grew.error };
                // The registry copy must exist before the paid save commits.
                if (!(await registerNamedItem(item))) {
                    return { ok: false as const, status: 503, error: REGISTRY_UNAVAILABLE };
                }
                return { ok: true as const, character: forgedCharacter, recordPatch: { creatorItems: [...creatorItems.slice(-(CREATOR_ITEM_CAP - 1)), item] }, value: { replayed: false, item, roll } };
            });
            if (!result.ok) return res.status(result.status).json({ error: result.error });
            // Clan objective bars: a committed named roll is a craft, like the forge.
            // A replay is a roll that committed earlier; the event id dedupes it.
            const clanObjectiveCredit = await creditClanObjective({ player: playerName, clan: String(result.character.clan ?? ''), activity: 'craft', eventId: `named-craft:${requestId}` });
            return res.status(200).json({ ok: true, ...result.value, character: result.character, _saveVersion: result._saveVersion,
                ...(clanObjectiveCredit ? { clanObjectiveCredit } : {}) });
        }

        // `forge` only finishes a roll token minted before rolls became paid
        // (tokens live 20 minutes); no new tokens are issued.
        const token = cleanToken(body.token); if (!token) return res.status(400).json({ error: 'Invalid forge token.' });
        const result = await mutatePlayerSave<{ replayed: boolean; item: Record<string, unknown> | null }>(playerName, async ({ character, record }) => {
            const receipts = Array.isArray(character.redeemedNamedForges)
                ? character.redeemedNamedForges.filter((value): value is string => typeof value === 'string')
                : [];
            const creatorItems = Array.isArray(record.creatorItems) ? record.creatorItems as Array<Record<string, unknown>> : [];
            const replay = resolveNamedForgeReplay(receipts, token, creatorItems);
            if (replay.matched) {
                if (replay.item && !(await registerNamedItem(replay.item))) {
                    return { ok: false as const, status: 503, error: REGISTRY_UNAVAILABLE };
                }
                return { ok: true as const, character, write: false, value: { replayed: true, item: replay.item } };
            }
            const sealed = await kv.get<{ playerName: string; roll: NamedRoll }>(`named-forge:${playerName}:${token}`);
            if (!sealed || sealed.playerName !== playerName) return { ok: false as const, status: 409, error: 'invalid-or-spent-roll' };
            const costError = namedForgeCostError(character, sealed.roll.kind);
            const paid = costError ? null : debitNamedForge(character, sealed.roll.kind);
            if (!paid) return { ok: false as const, status: 409, error: costError ?? `You can't afford this named ${sealed.roll.kind}.` };
            const item = buildNamedItem(
                sealed.roll,
                silenced ? '' : sanitizeUserText(body.name, 60),
                silenced ? '' : sanitizeUserText(body.flavorText, 300),
            );
            const inventory = Array.isArray(paid.inventory) ? paid.inventory as string[] : [];
            const forgedCharacter = { ...paid, inventory: [...inventory, item.id], redeemedNamedForges: [...receipts.slice(-49), makeNamedForgeReceipt(token, item.id)] };
            // Refused before anything commits: `paid` and the receipt are local
            // until this returns, so the forge cost and the single-use roll token
            // both survive a refusal and the player can retry with room.
            const grew = inventoryGrowthBlock(character, forgedCharacter);
            if (grew) return { ok: false as const, status: grew.status, error: grew.error };
            // The registry copy must exist before the paid save commits. A
            // failed write leaves the roll and materials available for retry.
            if (!(await registerNamedItem(item))) {
                return { ok: false as const, status: 503, error: REGISTRY_UNAVAILABLE };
            }
            return { ok: true as const, character: forgedCharacter, recordPatch: { creatorItems: [...creatorItems.slice(-(CREATOR_ITEM_CAP - 1)), item] }, value: { replayed: false, item } };
        });
        if (!result.ok) return res.status(result.status).json({ error: result.error });
        await kv.del(`named-forge:${playerName}:${token}`).catch(() => undefined);
        const clanObjectiveCredit = await creditClanObjective({ player: playerName, clan: String(result.character.clan ?? ''), activity: 'craft', eventId: `named-craft:${token}` });
        return res.status(200).json({ ok: true, ...result.value, character: result.character, _saveVersion: result._saveVersion,
            ...(clanObjectiveCredit ? { clanObjectiveCredit } : {}) });
    } catch (error) { console.error('[craft/named]', safeLogValue(error)); return res.status(500).json({ error: 'Internal server error.' }); }
}
