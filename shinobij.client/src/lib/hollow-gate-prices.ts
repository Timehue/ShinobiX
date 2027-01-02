/** One module lifetime for the configurable client price display. Server endpoints still validate charges. */

export let HOLLOW_GATE_KEY_DUNGEON_KEY_COST = 5;

// Default mirrors api/hollow-gate/_forge-key.ts KEY_FORGE_COSTS.fateShards (parity-tested).
export let HOLLOW_GATE_KEY_FATE_SHARD_COST = 15;

export function setHollowGateKeyDungeonKeyCost(v: number) { HOLLOW_GATE_KEY_DUNGEON_KEY_COST = v; }

export function setHollowGateKeyFateShardCost(v: number) { HOLLOW_GATE_KEY_FATE_SHARD_COST = v; }

export let HOLLOW_GATE_UNLOCK_COST = 10_000;

/** Preserve the original amounts for the staff preview even after edits. */
export const HOLLOW_GATE_STANDARD_PRICES = {
    unlock: HOLLOW_GATE_UNLOCK_COST,
    dungeonKeys: HOLLOW_GATE_KEY_DUNGEON_KEY_COST,
    fateShards: HOLLOW_GATE_KEY_FATE_SHARD_COST,
} as const;

export function setHollowGateUnlockCost(v: number) { HOLLOW_GATE_UNLOCK_COST = v; }
