/**
 * Hollow Gate — the floor a seeded run draws.
 *
 * Every live run carries a server seed. The browser draws each floor from it
 * (shinobij.client/src/lib/hollow-gate-dungeon.ts), and api/hollow-gate/
 * floor-seal draws the same floor again and refuses a board that is not it,
 * so a client cannot seal a floor laid out to its own advantage.
 */
import { generateHollowGateFloor, type HollowGateFloorDims, type HollowGateFloorExtras, type HollowGateFloorLayout } from "./hollow-gate-generate.js";
import { sealHollowGateSecretPassage } from "./hollow-gate-secrets.js";
import type { HollowGateGeneratedFloor } from "./hollow-gate-board.js";

export function hollowGateSeededRandom(serverSeed: string, floor: number): () => number {
    const text = `${serverSeed}:floor:${Math.max(1, Math.floor(floor))}`;
    let state = 2166136261;
    for (let i = 0; i < text.length; i += 1) {
        state ^= text.charCodeAt(i);
        state = Math.imul(state, 16777619);
    }
    return () => {
        state += 0x6D2B79F5;
        let value = state;
        value = Math.imul(value ^ (value >>> 15), value | 1);
        value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
        return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
    };
}

/** Every way a sealed floor may have been drawn, newest first: recovery and a
 *  replayed descent try each until one matches the floor the server sealed.
 *  (Floors sealed before secret passages existed have none.) */
export const HOLLOW_GATE_BOARD_GENERATIONS: ReadonlyArray<{ secrets: boolean; layout: HollowGateFloorLayout }> = [
    { secrets: true, layout: "auto" }, { secrets: false, layout: "bsp" },
];

/**
 * The board a seeded floor draws: the generator, then its secret passage.
 * These are the same steps, in the same order, as the browser's
 * generateHollowGateShrineRun takes for a seeded run; the passes it adds after
 * them (the variant stamp and the boss arena's fissures) leave every tile's
 * kind and terrain alone. Throws when the generator cannot draw the floor.
 */
export function generateSeededHollowGateBoard(
    floor: number,
    isFinalFloor: boolean,
    dims: HollowGateFloorDims,
    serverSeed: string,
    legacyPacing: boolean,
    secrets: boolean,
    layout: HollowGateFloorLayout,
    extras: HollowGateFloorExtras = {},
): HollowGateGeneratedFloor {
    const board = generateHollowGateFloor(floor, isFinalFloor, dims, hollowGateSeededRandom(serverSeed, floor), legacyPacing, layout, extras);
    return secrets ? sealHollowGateSecretPassage(board) : board;
}
