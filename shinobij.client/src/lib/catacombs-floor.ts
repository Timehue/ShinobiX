/**
 * The Catacombs floor as the browser draws it: the board the run's seed makes
 * (shared/catacombs.ts, the same draw the server checks steps against), with
 * Hollow Gate's own tiles read as plain floor and only the stairs, the kept
 * chests and the Keeper left standing.
 */
import { catacombsBoard, catacombsFloorFromBoard } from "../../../shared/catacombs";
import { computeHollowGateVisible } from "./hollow-gate-visibility";
import type { CryptArtTheme } from "./hollow-gate-presentation";
import type { HollowGateShrineRun, HollowGateTile } from "../types/character";

/**
 * The Catacombs room set (docs/catacombs-art-brief.md): its own paintings,
 * in three palettes over the five floors.
 */
export const CATACOMBS_ART_THEME: CryptArtTheme = {
    set: "catacombs", depths: ["gallery", "gallery", "charnel", "charnel", "deep"],
};

/** A floor with nobody on it yet. Drawing it costs a few milliseconds, so callers memoise per floor. */
export function catacombsFloorRun(seed: string, floor: number, depth: number): HollowGateShrineRun {
    const board = catacombsBoard(seed, floor, depth);
    // The chests and the Keeper the server keeps (the same pick it checks a step against).
    const { chests = [], keepers = [] } = catacombsFloorFromBoard(board, floor);
    const tiles: HollowGateTile[] = board.tiles.map((tile, index) => ({
        ...tile,
        kind: tile.kind === "wall" || tile.kind === "descend" || tile.kind === "exit" ? tile.kind
            : chests.includes(index) ? "chest" : keepers.includes(index) ? "npc" : "empty",
        revealed: false,
        resolved: true,
    }));
    return { ...board, tiles, floor };
}

/** What a member standing at (x, y) lights: their room, or the passage around them. */
export function catacombsSight(run: HollowGateShrineRun, x: number, y: number): Set<number> {
    return computeHollowGateVisible({ ...run, playerX: x, playerY: y });
}

/**
 * The tiles out of the fog: every room the party has stood in, each passage
 * tile they have walked, and the ring of wall around both.
 */
export function catacombsKnown(run: HollowGateShrineRun, visited: string | undefined): Set<number> {
    const known = new Set<number>();
    if (!visited) return known;
    const rooms = new Set<number>();
    for (let index = 0; index < visited.length; index += 1) {
        if (visited[index] !== "1") continue;
        known.add(index);
        const room = run.tiles[index]?.roomId;
        if (room != null && room >= 0) rooms.add(room);
    }
    run.tiles.forEach((tile, index) => { if (tile.roomId != null && rooms.has(tile.roomId)) known.add(index); });
    for (const index of [...known]) {
        const x = index % run.width, y = Math.floor(index / run.width);
        for (let dy = -1; dy <= 1; dy += 1) for (let dx = -1; dx <= 1; dx += 1) {
            const nx = x + dx, ny = y + dy;
            if (nx >= 0 && ny >= 0 && nx < run.width && ny < run.height) known.add(ny * run.width + nx);
        }
    }
    return known;
}
