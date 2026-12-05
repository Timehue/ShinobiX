/**
 * The Hold on a server boss fight, as the session reply carries it
 * (api/solo-pve/_boss-hold.ts). A quest Hold breaks on its quest tool. A proof
 * Hold (an Elemental Relic Dungeon boss) stands at a share of the boss's
 * health and, once reached (`raised`), pauses the fight until the run's Card
 * or beast duel is won.
 */
export type SoloPveBossHoldView = {
    breakerItemId: string;
    name: string;
    broken: boolean;
    thresholdPct?: number;
    proof?: 'card' | 'pet';
    runToken?: string;
    raised?: boolean;
};

/** The duel a paused boss fight waits on, or null when it waits on nothing. */
export function raisedBossHold(hold: SoloPveBossHoldView | undefined): { name: string; proof: 'card' | 'pet'; runToken: string } | null {
    if (!hold || hold.broken || !hold.raised || !hold.proof || !hold.runToken) return null;
    return { name: hold.name, proof: hold.proof, runToken: hold.runToken };
}
