/**
 * Hollow Gate — the board shapes the floor generator works in.
 *
 * The generator (shared/hollow-gate-generate.ts) runs in the browser, which
 * draws the floor, and on the server, which regenerates the same floor from
 * the run's seed at api/hollow-gate/floor-seal and refuses a board that is not
 * that floor. These types are the part of the client's run state the
 * generator reads and writes; the client's own types re-export them.
 */

export type HollowGateTileKind =
    | "empty"
    | "wall"       // impassable stone — gives the dungeon real geometry
    | "battle"
    | "elite"
    | "trap"
    | "chest"
    | "pet_event"
    | "pet_battle" // LEGACY: dedicated Hollow Hound walk-on tile — no longer placed (ambush
                   // still spawns these); kind kept for saved-run compatibility.
    | "tile_game"  // LEGACY: Card Clash walk-on tile — no longer placed (ambush
                   // still spawns these); kind kept for saved-run compatibility.
    | "shard_vein" // Findable Hollow Shard cache (depth-scaled payout).
    | "shrine"
    | "story"
    | "boss"
    | "exit"
    | "locked"
    | "npc"        // Shrine Keeper — once-per-floor blessing
    | "descend";   // Staircase to next floor (Floors 1-4 only)

// Geometry layer — how a cell is *drawn*. Independent of `kind` (the event/
// content on the cell). The BSP generator labels every walkable cell as one
// of room_floor / corridor_floor / door; non-walkable cells get terrain:"wall".
//
// Old saved runs from the blob-wall generator don't have this field. The
// renderer falls back to deriving terrain from `kind === "wall"` when
// `terrain` is undefined, so saved-run resume still works.
export type HollowGateTerrain = "wall" | "room_floor" | "corridor_floor" | "door";

/** The fields of a board tile the generator and the secret-passage pass use. */
export type HollowGateBoardTile = {
    solid?: boolean;
    kind: HollowGateTileKind;
    terrain?: HollowGateTerrain;
    roomId?: number | null;
    decoration?: number;
    wing?: number;
    revealed: boolean;
    resolved: boolean;
    secret?: boolean;
    flavor?: string;
};

/** A generated floor, before the client adds its run state. */
export type HollowGateGeneratedFloor = {
    width: number;
    height: number;
    playerX: number;
    playerY: number;
    tiles: HollowGateBoardTile[];
    floor: number;
    threat: number;
    torch: number;
    keys: number;
    completed: boolean;
    roomThemes?: Record<number, string>;
    roomPrefabs?: Record<number, string>;
    seed?: number;
};

/** The standard shrine board (the 31 x 21 crypt board since 2026-11-04). */
export const HOLLOW_GATE_SHRINE_W = 31;
export const HOLLOW_GATE_SHRINE_H = 21;

// ── Room themes ────────────────────────────────────────────────────────

export const HOLLOW_GATE_THEMES: Array<{ id: string; label: string }> = [
    { id: "crypt",   label: "Crypt"   },   // grey stone + bone + skull
    { id: "ember",   label: "Ember"   },   // orange brick + brazier
    { id: "sanctum", label: "Sanctum" },   // gold + violet rune
    { id: "ruins",   label: "Ruins"   },   // mossy + cracked + plant
];

// Deterministic theme pick for a given roomId on a given floor. Same room
// keeps the same theme within a run; new runs reshuffle.
export function pickRoomTheme(roomId: number, floor: number, runSeed: number): string {
    if (roomId < 0) return "";
    const hash = ((roomId + 1) * 2654435761 + floor * 16777619 + runSeed) >>> 0;
    return HOLLOW_GATE_THEMES[hash % HOLLOW_GATE_THEMES.length].id;
}
