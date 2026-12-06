/**
 * The Catacombs' roaming mobs (owner rulings of 2026-12-03).
 *
 * Mobs walk the floors so the maze is not empty between bosses. Half of them
 * fight as a normal combat, a quarter play a card battle and a quarter fight a
 * pet battle. Each floor's mobs, and the road each one walks, are drawn from
 * the run's seed, and where a mob stands is a rule of the clock alone: the
 * server and every browser work out the same tile from the same time, so
 * nothing is stored or sent while a mob only walks.
 */
import { CATACOMBS_FLOOR_DEPTH, catacombsBoard } from "./catacombs.js";
import { CATACOMBS_BOSSES_PER_FLOOR, catacombsBossTiles } from "./catacombs-boss.js";

export type CatacombsMobKind = "combat" | "card" | "pet";

export type CatacombsMobSpec = {
    /** Unique in the run: `m<floor>-<n>`. */
    id: string;
    floor: number;
    kind: CatacombsMobKind;
    /** A key of CATACOMBS_MOB_LOOKS. */
    look: string;
    /** The tiles it walks, there and back. One tile when it only stands. */
    path: number[];
    /** Where on its road it starts, in steps. */
    phase: number;
};

/** Owner ruling 2026-12-04: "4 a floor". */
export const CATACOMBS_MOBS_PER_FLOOR = 4;
/** DRAFT, not owner-approved: how long a mob takes to walk a tile of its road. */
export const CATACOMBS_MOB_STEP_MS = 1_200;
/** Owner ruling 2026-12-04: a beaten mob "returns after 5 min". */
export const CATACOMBS_MOB_RESPAWN_MS = 5 * 60_000;
/**
 * Owner ruling 2026-12-04: mobs "chase on sight". A mob sees a member who is in
 * the room it is in. DRAFT numbers: a chasing mob covers a tile in this long
 * (a member walks one in 200 ms, so running away works), and one chase lasts this long.
 */
export const CATACOMBS_MOB_CHASE_STEP_MS = 400;
export const CATACOMBS_MOB_CHASE_MS = 20_000;
/** Owner rulings 2026-12-04: a boss pays "50xfloor", a mob "5% of a boss", a knockout takes "25%". */
export const catacombsBossPoints = (floor: number) => 50 * Math.max(1, Math.floor(floor));
/** 2.5 a floor, rounded to a whole point (3, 5, 8, 10, 13). The rounding is mine, not the owner's. */
export const catacombsMobPoints = (floor: number) => Math.round(catacombsBossPoints(floor) * 0.05);
/** Owner ruling 2026-12-04 ("Keep the draft"): a chest pays its first opener 10% of that floor's boss (5, 10, 15, 20, 25). */
export const catacombsChestPoints = (floor: number) => Math.round(catacombsBossPoints(floor) * 0.1);
export const CATACOMBS_KNOCKOUT_POINT_LOSS = 0.25;
/** Owner ruling: 50% combat, 25% card battle, 25% pet battle. Each four mobs hold exactly that mix. */
const KIND_CYCLE: readonly CatacombsMobKind[] = ["combat", "card", "combat", "pet"];

/** Owner ruling: mobs use models that already exist. `model` is a sector model, `visual` the fight sprite. */
export const CATACOMBS_MOB_LOOKS: Record<string, { kind: CatacombsMobKind; name: string; model: string; visual: string }> = {
    robber: { kind: "combat", name: "Grave Robber", model: "underground-bandit", visual: "bandit" },
    stalker: { kind: "combat", name: "Crypt Stalker", model: "underground-night-ninja", visual: "nightblade" },
    wraith: { kind: "combat", name: "Bell Wraith", model: "bell-wraith", visual: "catacombs-bell-wraith" },
    gambler: { kind: "card", name: "Bone Gambler", model: "hollow-warden", visual: "revenant" },
    hounds: { kind: "pet", name: "Hollow Hound Pack", model: "hollow-hound", visual: "hollow-hound" },
};

function seededRandom(text: string): () => number {
    let state = 2166136261;
    for (let index = 0; index < text.length; index += 1) state = Math.imul(state ^ text.charCodeAt(index), 16777619);
    return () => {
        state = (state + 0x6d2b79f5) | 0;
        let value = Math.imul(state ^ (state >>> 15), 1 | state);
        value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
        return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
    };
}

/** The mobs of one floor of a run. The same seed always draws the same mobs. */
export function catacombsMobs(seed: string, floor: number, depth = CATACOMBS_FLOOR_DEPTH): CatacombsMobSpec[] {
    const board = catacombsBoard(seed, floor, depth);
    const { width, tiles } = board;
    const open = (index: number) => tiles[index] && tiles[index].kind !== "wall" && tiles[index].terrain !== "wall";
    const keep = new Set([board.playerY * width + board.playerX, ...catacombsBossTiles(board, CATACOMBS_BOSSES_PER_FLOOR)]);
    const rooms = new Map<number, number[]>();
    tiles.forEach((tile, index) => {
        if (tile.kind === "descend" || tile.kind === "exit") keep.add(index);
        if (tile.roomId != null && tile.roomId >= 0 && open(index)) rooms.set(tile.roomId, [...(rooms.get(tile.roomId) ?? []), index]);
    });
    // A mob's road runs between the middles of two rooms that hold no stair, no arrival point and no boss.
    let middles = [...rooms.values()].filter((cells) => !cells.some((index) => keep.has(index))).map((cells) => cells[cells.length >> 1]!);
    if (middles.length < 2) {
        // A small floor has no room to spare: the roads end on open tiles well clear of stairs, arrival and boss.
        const clear = tiles.map((_, index) => index).filter((index) => open(index)
            && ![...keep].some((kept) => kept >= 0 && Math.abs(kept % width - index % width) + Math.abs(Math.floor(kept / width) - Math.floor(index / width)) < 3));
        middles = Array.from({ length: Math.min(CATACOMBS_MOBS_PER_FLOOR, clear.length) }, (_, index) => clear[Math.floor((index + 0.5) * clear.length / Math.min(CATACOMBS_MOBS_PER_FLOOR, clear.length))]!);
    }
    if (!middles.length) return [];
    const random = seededRandom(`${seed}:mobs:${floor}`);
    const road = (from: number, to: number): number[] => {
        const before = new Map<number, number>([[from, from]]);
        const queue = [from];
        for (let head = 0; head < queue.length && !before.has(to); head += 1) {
            const here = queue[head]!;
            const x = here % width;
            for (const next of [here - width, here + width, x > 0 ? here - 1 : -1, x < width - 1 ? here + 1 : -1]) {
                if (next >= 0 && next < tiles.length && open(next) && !before.has(next)) { before.set(next, here); queue.push(next); }
            }
        }
        if (!before.has(to)) return [from];
        const path = [to];
        while (path[0] !== from) path.unshift(before.get(path[0]!)!);
        return path;
    };
    const looks = Object.entries(CATACOMBS_MOB_LOOKS);
    const mobs: CatacombsMobSpec[] = [];
    for (let index = 0; index < CATACOMBS_MOBS_PER_FLOOR; index += 1) {
        const kind = KIND_CYCLE[index % KIND_CYCLE.length]!;
        const fitting = looks.filter(([, look]) => look.kind === kind);
        const home = middles[index % middles.length]!;
        const away = middles[(index + 1 + Math.floor(random() * Math.max(1, middles.length - 1))) % middles.length]!;
        const path = road(home, away);
        mobs.push({
            id: `m${floor}-${index + 1}`, floor, kind, look: fitting[Math.floor(random() * fitting.length)]![0],
            path, phase: Math.floor(random() * Math.max(1, 2 * (path.length - 1))),
        });
    }
    return mobs;
}

/** The tile a walking mob stands on, this long after the run began. */
export function catacombsMobTile(mob: Pick<CatacombsMobSpec, "path" | "phase">, elapsedMs: number): number {
    const last = mob.path.length - 1;
    if (last < 1) return mob.path[0]!;
    const step = (Math.floor(Math.max(0, elapsedMs) / CATACOMBS_MOB_STEP_MS) + mob.phase) % (2 * last);
    return mob.path[step <= last ? step : 2 * last - step]!;
}

/** Whether two tiles of a floor touch (the same tile, or side by side). */
export function catacombsTilesTouch(a: number, b: number, width: number): boolean {
    return Math.abs(a % width - b % width) + Math.abs(Math.floor(a / width) - Math.floor(b / width)) <= 1;
}

/**
 * Where a mob is on its walk back to its road after a chase it gave up at
 * `back.tile`, or null once it is home (beside its road tile, or out of time).
 */
export function catacombsReturnTile(mob: Pick<CatacombsMobSpec, "path" | "phase">, walkable: string, width: number,
    back: { tile: number; at: number }, startedAt: number, now: number): number | null {
    if (now - back.at >= CATACOMBS_MOB_CHASE_MS) return null;
    const road = catacombsMobTile(mob, now - startedAt);
    const tile = catacombsChaseTile(walkable, width, back.tile, road, now - back.at);
    return catacombsTilesTouch(tile, road, width) ? null : tile;
}

/**
 * The tile a chasing mob stands on. It set off from `from` and runs the
 * shortest way toward `to`, stopping beside it. This is a rule of the clock
 * and of where its target stands now, so nothing is stored while it runs.
 */
export function catacombsChaseTile(walkable: string, width: number, from: number, to: number, elapsedMs: number): number {
    if (from === to) return from;
    const before = new Map<number, number>([[from, from]]);
    const queue = [from];
    for (let head = 0; head < queue.length && !before.has(to); head += 1) {
        const here = queue[head]!;
        const x = here % width;
        for (const next of [here - width, here + width, x > 0 ? here - 1 : -1, x < width - 1 ? here + 1 : -1]) {
            if (next >= 0 && walkable[next] === "1" && !before.has(next)) { before.set(next, here); queue.push(next); }
        }
    }
    if (!before.has(to)) return from;
    const path = [to];
    while (path[0] !== from) path.unshift(before.get(path[0]!)!);
    const steps = Math.floor(Math.max(0, Math.min(elapsedMs, CATACOMBS_MOB_CHASE_MS)) / CATACOMBS_MOB_CHASE_STEP_MS);
    return path[Math.min(steps, Math.max(0, path.length - 2))]!;
}

/** The room each tile of a floor belongs to (-1 for corridors and walls). A mob sees whoever shares its room. */
export function catacombsRoomIds(seed: string, floor: number, depth = CATACOMBS_FLOOR_DEPTH): number[] {
    return catacombsBoard(seed, floor, depth).tiles.map((tile) => tile.roomId != null && tile.roomId >= 0 && tile.kind !== "wall" && tile.terrain !== "wall" ? tile.roomId : -1);
}
