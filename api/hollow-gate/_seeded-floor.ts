import { generateSeededHollowGateBoard, HOLLOW_GATE_BOARD_GENERATIONS } from '../../shared/hollow-gate-seeded-floor.js';
import type { HollowGateGeneratedFloor } from '../../shared/hollow-gate-board.js';
import { hollowGateAffixFloorExtras } from '../../shared/hollow-gate-depth.js';
import type { HollowGateRunToken } from './_run-token.js';

/** What floor-seal reads of a client's board: the spawn and each tile's kind and terrain. */
export type HollowGateClaimedBoard = { width: unknown; height: unknown; playerX: unknown; playerY: unknown; tiles: unknown };

const walkable = (kind: unknown, terrain: unknown) => kind !== 'wall' && terrain !== 'wall';

/** True when `claimed` is `board` as far as the floor manifest can tell:
 *  the same shape and spawn, and every tile the same kind and walkability. */
function sameFloor(board: HollowGateGeneratedFloor, claimed: HollowGateClaimedBoard): boolean {
    if (Number(claimed.width) !== board.width || Number(claimed.height) !== board.height) return false;
    if (Number(claimed.playerX) !== board.playerX || Number(claimed.playerY) !== board.playerY) return false;
    if (!Array.isArray(claimed.tiles) || claimed.tiles.length !== board.tiles.length) return false;
    return board.tiles.every((tile, index) => {
        const other = claimed.tiles as unknown[];
        const raw = other[index] && typeof other[index] === 'object' ? other[index] as Record<string, unknown> : {};
        return raw.kind === tile.kind && walkable(raw.kind, raw.terrain) === walkable(tile.kind, tile.terrain);
    });
}

/**
 * The floor this run's seed draws, when the client's board is that floor;
 * otherwise null. A new floor is sealed only from here, never from the board
 * the client posted, so a forged layout (stairs beside the spawn, chests on
 * the path) is refused.
 *
 * The client draws a new floor with today's generator and pacing, but a run
 * that spans a deploy may still be drawn by an older one, so every past
 * generation and the legacy battle count are tried, newest first. Each is
 * still drawn from the run's own seed. The board size is the one the run
 * sealed at its start; runs minted before that was recorded use the posted
 * size, which the generator only accepts within the shrine's bounds.
 */
export function hollowGateSeededFloor(
    run: Pick<HollowGateRunToken, 'seed' | 'floorDepth' | 'floorWidth' | 'floorHeight'> & Partial<Pick<HollowGateRunToken, 'weeklyAffixId'>>,
    floor: number,
    claimed: HollowGateClaimedBoard,
): HollowGateGeneratedFloor | null {
    const width = run.floorWidth ?? Math.floor(Number(claimed.width));
    const height = run.floorHeight ?? Math.floor(Number(claimed.height));
    if (typeof run.seed !== 'string' || !run.seed || !Number.isInteger(width) || width < 15 || width > 31
        || !Number.isInteger(height) || height < 11 || height > 21) return null;
    const isFinalFloor = floor >= run.floorDepth;
    // The weekly affix sealed at the run's start adds its traps and elites.
    const extras = hollowGateAffixFloorExtras(run.weeklyAffixId);
    for (const { secrets, layout } of HOLLOW_GATE_BOARD_GENERATIONS) {
        for (const legacyPacing of [false, true]) {
            let board: HollowGateGeneratedFloor;
            try {
                board = generateSeededHollowGateBoard(floor, isFinalFloor, { width, height }, run.seed, legacyPacing, secrets, layout, extras);
            } catch {
                continue;
            }
            if (sameFloor(board, claimed)) return board;
        }
    }
    return null;
}
