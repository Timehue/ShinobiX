export const HOLLOW_GATE_ATTUNEMENT_NODES = {
    'seasoned-delver': { baseCost: 30, maxRank: 2 },
    'reiki-reserves': { baseCost: 30, maxRank: 2 },
    cartographer: { baseCost: 40, maxRank: 1 },
    'greedy-hands': { baseCost: 45, maxRank: 3 },
    'extra-dive': { baseCost: 120, maxRank: 1 },
    'key-forge': { baseCost: 150, maxRank: 1 },
} as const;

export type HollowGateAttunementId = keyof typeof HOLLOW_GATE_ATTUNEMENT_NODES;

function whole(value: unknown): number {
    const amount = Number(value);
    return Number.isFinite(amount) ? Math.max(0, Math.floor(amount)) : 0;
}

export function buyHollowGateAttunement(character: Record<string, unknown>, idRaw: unknown, intendedRank?: unknown) {
    const id = String(idRaw ?? '') as HollowGateAttunementId;
    if (!Object.hasOwn(HOLLOW_GATE_ATTUNEMENT_NODES, id)) return { ok: false as const, status: 400, error: 'Unknown Hollow Gate attunement.' };
    const node = HOLLOW_GATE_ATTUNEMENT_NODES[id];
    const ranks = character.hollowGateAttunement && typeof character.hollowGateAttunement === 'object'
        ? character.hollowGateAttunement as Record<string, unknown>
        : {};
    const rank = Math.min(node.maxRank, whole(ranks[id]));
    // A retry must never buy the following, more expensive rank. Older
    // clients don't specify a target and still purchase the next rank.
    if (intendedRank !== undefined) {
        if (typeof intendedRank !== 'number' || !Number.isInteger(intendedRank) || intendedRank < 1 || intendedRank > node.maxRank) {
            return { ok: false as const, status: 400, error: 'Invalid attunement rank.' };
        }
        if (intendedRank <= rank) return { ok: true as const, character, rank, cost: 0, replayed: true as const };
        if (intendedRank !== rank + 1) return { ok: false as const, status: 409, error: 'Refresh your shrine to check the current rank.' };
    }
    if (rank >= node.maxRank) return { ok: false as const, status: 409, error: 'Already at maximum rank.' };
    const cost = node.baseCost * (rank + 1);
    const shards = whole(character.hollowShards);
    if (shards < cost) return { ok: false as const, status: 409, error: 'Not enough Hollow Shards.' };
    return {
        ok: true as const,
        character: {
            ...character,
            hollowShards: shards - cost,
            hollowGateAttunement: { ...ranks, [id]: rank + 1 },
        },
        cost,
        rank: rank + 1,
    };
}
