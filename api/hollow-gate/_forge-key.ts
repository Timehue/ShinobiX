import { creditItemStack, itemStackRoom, spendStoredItems } from '../../shared/stacked-materials.js';
import { planDungeonKeySpend } from '../../shared/elemental-dungeons.js';

export type KeyForgeSource ='hollowShards' | 'dungeonKeys' | 'fateShards';
/** Per key (2026-10 rebalance #27). A full run pays ~6.5 Fate Shards and ~160
 *  Hollow Shards before its augment, so 15 FS keeps the FS loop well below one
 *  key per key (~0.43) and 120 HSh holds the shard loop near 1.33, bounded by
 *  the daily dive cap. Client mirrors: lib/hollow-gate-prices.ts (FS) and
 *  lib/hollow-gate-attunement.ts (shards). */
export const KEY_FORGE_COSTS = { hollowShards: 120, dungeonKeys: 5, fateShards: 15 } as const;

export function forgeHollowGateKey(character: Record<string, unknown>, source: KeyForgeSource):
    | { ok: true; character: Record<string, unknown> }
    | { ok: false; reason: 'invalid-source' | 'forge-locked' | 'insufficient-materials' | 'stack-full' } {
    if (!Object.hasOwn(KEY_FORGE_COSTS, source)) return { ok: false as const, reason: 'invalid-source' as const };
    let next = { ...character };
    if (source === 'hollowShards') {
        const att = character.hollowGateAttunement as Record<string, unknown> | undefined;
        if (Math.floor(Number(att?.['key-forge']) || 0) < 1) return { ok: false as const, reason: 'forge-locked' as const };
    }
    if (source === 'hollowShards' || source === 'fateShards') {
        const balance = Number(character[source]);
        if (!Number.isFinite(balance) || balance < KEY_FORGE_COSTS[source]) {
            return { ok: false as const, reason: 'insufficient-materials' as const };
        }
        next[source] = balance - KEY_FORGE_COSTS[source];
    } else {
        // Any mix of wildcard and elemental Relic Dungeon keys counts.
        const plan = planDungeonKeySpend(character, KEY_FORGE_COSTS.dungeonKeys);
        if (!plan) return { ok: false as const, reason: 'insufficient-materials' as const };
        for (const step of plan) {
            const spent = spendStoredItems(next, step.itemId, step.count);
            if (!spent) return { ok: false as const, reason: 'insufficient-materials' as const };
            next = { ...next, ...spent };
        }
    }
    // A key takes no equipment slot, even in a full bag. Only its stack has to fit.
    if (itemStackRoom(next.itemStacks, 'hollow-gate-key') < 1) return { ok: false, reason: 'stack-full' };
    return {
        ok: true as const,
        character: {
            ...next,
            itemStacks: creditItemStack(next.itemStacks, 'hollow-gate-key', 1),
        },
    };
}
