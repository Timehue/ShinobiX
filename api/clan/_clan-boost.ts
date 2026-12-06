import { kv } from '../_storage.js';
import { withKvLock } from '../_lock.js';
import { clanBareSlug } from '../_utils.js';

/*
 * Clan-only boosts (docs/clan-objectives-plan.md): a won objective raises stat
 * growth or stat training for one clan's members for a while. They apply at
 * the same two points as the game's boost events, and the combined multiplier
 * is capped at the event maximum (×2). Training's worst case therefore stays
 * 2,145 under MAX_SEALED_STAT_GAIN 2,500: a clan boost can never stack past
 * the training cap.
 *
 *   clan-boost:<clanSlug> → { growth?: ClanBoost, training?: ClanBoost }
 */

export type ClanBoostTarget = 'growth' | 'training';
export type ClanBoost = { runId: string; target: ClanBoostTarget; multiplier: number; until: number };
export const MAX_COMBINED_BOOST = 2;
export const clanBoostKey = (clan: string) => `clan-boost:${clanBareSlug(clan)}`;

/** Write the boost for a won run. A later boost of the same target replaces an earlier one. */
export async function grantClanBoost(clan: string, boost: ClanBoost, fresh: boolean): Promise<void> {
    const key = clanBoostKey(clan);
    if (!clanBareSlug(clan)) return;
    await withKvLock(key, async () => {
        const current = (await kv.get<Record<string, ClanBoost>>(key)) ?? {};
        const prior = current[boost.target];
        // A retry of the same run never extends the window it already set.
        if (!fresh && prior?.runId === boost.runId) return;
        const next = { ...current, [boost.target]: prior?.runId === boost.runId ? prior : boost };
        const ttl = Math.max(60, Math.ceil((Math.max(...Object.values(next).map((b) => b.until)) - Date.now()) / 1000));
        await kv.set(key, next, { ex: ttl });
    }, { failClosed: true });
    cache.delete(clanBareSlug(clan));
}

const CACHE_MS = 10_000;
const cache = new Map<string, { at: number; value: Record<string, ClanBoost> | null }>();

/** The clan's live multiplier for `target` (1 when none). Fails neutral. */
export async function clanBoostMultiplier(clan: unknown, target: ClanBoostTarget, atMs: number = Date.now()): Promise<number> {
    const slug = clanBareSlug(String(clan ?? ''));
    if (!slug) return 1;
    try {
        const cached = cache.get(slug);
        let value = cached && Date.now() - cached.at < CACHE_MS ? cached.value : undefined;
        if (value === undefined) {
            value = await kv.get<Record<string, ClanBoost>>(clanBoostKey(slug));
            cache.set(slug, { at: Date.now(), value });
        }
        const boost = value?.[target];
        if (!boost || !(boost.until > atMs)) return 1;
        const multiplier = Number(boost.multiplier);
        return Number.isFinite(multiplier) && multiplier > 1 ? Math.min(MAX_COMBINED_BOOST, multiplier) : 1;
    } catch {
        return 1;
    }
}

/** The event boost and the clan boost together, never past the event maximum. */
export function combineBoosts(eventBoost: number, clanBoost: number): number {
    return Math.min(MAX_COMBINED_BOOST, Math.max(1, eventBoost) * Math.max(1, clanBoost));
}

export function clearClanBoostCache(): void { cache.clear(); }
