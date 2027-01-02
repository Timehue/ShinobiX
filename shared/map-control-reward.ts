/** Daily territory income for the Town Hall preview and server settlement.
 * The server counts held war sectors and reads the saved profession.
 * Only Vanguards receive seals. Every profession earns shards. */
function vanguardOnlyHonorSeals(isVanguard: boolean, amount: number): number {
    if (!isVanguard) return 0;
    return Math.max(0, Math.floor(amount));
}

function bonusFateShardsForHonor(honorSealAmount: number): number {
    const n = Math.max(0, Math.floor(honorSealAmount));
    if (n === 0) return 0;
    return Math.floor(n / 25);
}

export type MapControlReward = {
    ryo: number;
    honorSeals: number;
    boneCharms: number;
    fateShards: number;
};

/**
 * Compute the map-control daily reward for a player whose village controls
 * `sectors` world sectors. `isVanguard` is read server-side from the player's
 * own save (profession === 'vanguard'). Sectors is clamped to a non-negative
 * integer first (a count can never be fractional or negative).
 */
export function computeMapControlReward(sectors: number, isVanguard: boolean): MapControlReward {
    const s = Math.max(0, Math.floor(Number(sectors) || 0));
    const mapControlHonor = s * 2;
    return {
        ryo: s * 100,
        honorSeals: vanguardOnlyHonorSeals(isVanguard, mapControlHonor),
        boneCharms: Math.floor(s / 3),
        fateShards: bonusFateShardsForHonor(mapControlHonor),
    };
}