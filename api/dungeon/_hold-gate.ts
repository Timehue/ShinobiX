/*
 * A hold duel opens only while its Hold is raised (owner ruling 2026-12-04).
 *
 * The Card duel and the beast duel of an Elemental Relic Dungeon boss fight
 * (api/solo-pve/_boss-hold.ts) are the same matches before the boss fight as
 * during it, so without this gate a player could win both first and walk
 * through the Holds. The gate reads the player's live AI fight (the pointer
 * api/missions/ai-fight-start.ts writes) and allows a new duel only when that
 * fight is this run's boss and the Hold standing in it is raised and wants
 * this duel.
 */
import { kv } from '../_storage.js';
import { readSoloPveSession } from '../solo-pve/_store.js';
import type { BossHoldProof } from '../solo-pve/_boss-hold.js';
import type { SoloPveSession } from '../solo-pve/_session.js';

/** Same key as api/missions/ai-fight-start.ts and report-ai-fight.ts. */
const aiFightActiveKey = (playerName: string) => `ai-fight-active:${playerName}`;

export type HoldGateDeps = {
    readPointer?: (playerName: string) => Promise<unknown>;
    readSession?: (sessionId: string) => Promise<SoloPveSession | null>;
    now?: () => number;
};

/** True when the player's live boss fight for this run waits on this duel. */
export async function dungeonHoldDuelOpen(
    playerName: string,
    runToken: string,
    proof: BossHoldProof,
    deps: HoldGateDeps = {},
): Promise<boolean> {
    const pointer = await (deps.readPointer ?? ((name: string) => kv.get(aiFightActiveKey(name))))(playerName).catch(() => null);
    const sessionId = pointer && typeof pointer === 'object' ? (pointer as { sessionId?: unknown }).sessionId : undefined;
    if (typeof sessionId !== 'string' || !sessionId) return false;
    const session = await (deps.readSession ?? readSoloPveSession)(sessionId).catch(() => null);
    if (!session || session.status !== 'active' || session.expiresAt <= (deps.now ?? Date.now)()) return false;
    const hold = session.bossHold;
    return !!hold && !hold.broken && hold.raised === true && hold.proof === proof && hold.runToken === runToken;
}
