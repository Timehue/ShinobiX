/*
 * The infiltration: a Field assignment played alone.
 *
 * A bandit crew keeps its ledger in the cellars under an old storehouse. The
 * player slips in, takes the key from one room, opens the strongroom, lifts
 * the ledger and walks back out. Four sentries walk the cellars.
 *
 *   A step      The player moves one tile, or waits. Then every sentry moves.
 *   Sight       A sentry sees a band three tiles wide and three deep ahead of
 *               him, and nothing beside or behind. Seen once, he comes to
 *               look. Stay in a wary sentry's view for three steps running and
 *               the whole cellar hunts the intruder.
 *   A stone     Two stones to throw. Sentries near where one lands walk over to
 *               it and stand there a while.
 *   Contact     Sharing a tile with a sentry is a fight. Win and he is down,
 *               but the cellar has heard it. Lose and the job is over.
 *   The pay     Never seen pays best. Seen but never fought pays the base
 *               rate. A fight pays less. The crew's strongbox is extra.
 *
 * This file is the rules: pure, no storage and no clock of its own, safe to
 * import on the client. api/world/_infiltration.ts holds each player's row,
 * checks where they really are, and pays.
 */
import { ELEMENTAL_FLOOR_HEIGHT, ELEMENTAL_FLOOR_WIDTH, elementalDungeonFloor, elementalFloorTiles, type ElementalDungeonFloor } from './elemental-dungeon-floor.js';
import { planUndergroundFloorFeatures, undergroundFeatureBlocks, type UndergroundFloorFeature } from './underground-floor-features.js';
import { merchantHash, merchantNeighbours } from './merchant-run.js';
import { VILLAGE_OUTSKIRTS } from './sector-geo.js';

// EVERY NUMBER BELOW IS A PLACEHOLDER that needs the owner's ruling.
/** Tiles a sentry sees straight ahead. */
export const INFIL_SIGHT = 3;
/** Steps a sentry spends walking to, and looking at, where he saw something. */
export const INFIL_INVESTIGATE_STEPS = 6;
/** Steps the whole cellar hunts after a second sighting, renewed while anyone has the intruder in view. */
export const INFIL_HUNT_STEPS = 12;
/** A hunting sentry keeps the intruder in view this far along a clear line. */
export const INFIL_HUNT_SIGHT = 5;
/** Steps in a row a wary sentry must have the intruder in view before the cellar hunts them. */
export const INFIL_HEAT = 3;
/** Unseen steps before wary sentries settle. */
export const INFIL_CALM_STEPS = 10;
export const INFIL_STONES = 2;
/** How far a stone flies. */
export const INFIL_THROW = 5;
/** Sentries within this many tiles of where a stone lands go to it. */
export const INFIL_LURE_RANGE = 7;
export const INFIL_LURE_STEPS = 7;
/** The job is called off after this long. */
export const INFIL_TIME_MS = 30 * 60_000;
/** A started fight holds the job this long if no result ever arrives. */
export const INFIL_FIGHT_MS = 6 * 60_000;
/** Jobs a player can take in one day (UTC). */
export const INFIL_JOBS_PER_DAY = 1;
/** Ryō for a quiet job, as a share of the day's login purse for the player's level. */
export const INFIL_RYO_SHARE = 0.9; // raised by half, owner ruling 2026-12-25
export const INFIL_RESOURCE_DRAWS = 4;
export const INFIL_SENTRY_STAT_BONUS = 4;

export type InfilRating = 'ghost' | 'quiet' | 'loud';
/** What each way of doing the job pays, against a quiet one, and the strongbox on top. */
export const INFIL_RATINGS: Readonly<Record<InfilRating, { pay: number; text: string }>> = {
    ghost: { pay: 1.25, text: 'Nobody saw you.' },
    quiet: { pay: 1, text: 'You were seen, but it never came to a fight.' },
    loud: { pay: 0.75, text: 'It came to a fight.' },
};
export const INFIL_BOX_PAY = 0.15;

const W = ELEMENTAL_FLOOR_WIDTH, H = ELEMENTAL_FLOOR_HEIGHT;
/** East, west, south, north. */
export const INFIL_DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
export type InfilFacing = 0 | 1 | 2 | 3;
export const INFIL_FACING_NAMES = ['east', 'west', 'south', 'north'] as const;
const cellAt = (cell: number, dx: number, dy: number): number => {
    const x = cell % W + dx, y = Math.floor(cell / W) + dy;
    return x < 0 || x >= W || y < 0 || y >= H ? -1 : y * W + x;
};
const apart = (a: number, b: number) => Math.abs(a % W - b % W) + Math.abs(Math.floor(a / W) - Math.floor(b / W));

export type InfilAlert = 'quiet' | 'suspicious' | 'hunted';
export type InfilGuardMode = 'patrol' | 'investigate' | 'lured' | 'hunt' | 'return';
export type InfilGuard = {
    id: number; pos: number; facing: InfilFacing;
    /** Where he is on his round. */
    step: number;
    mode: InfilGuardMode; target: number | null; left: number; down: boolean;
};
export type InfilStatus = 'briefed' | 'inside' | 'fight' | 'done' | 'failed' | 'abandoned';
export type Infiltration = {
    version: 1; id: string; status: InfilStatus; sector: number;
    /** Server-only seed for everything the player must work out. Never in a view, a source id or a reply. */
    key?: string;
    pos: number; steps: number; alert: InfilAlert;
    /** Steps since a sentry last had the intruder in view. */
    calm: number;
    /** Steps in a row a wary sentry has had the intruder in view. */
    heat: number;
    spotted: number; fights: number; fightsLost: number; stones: number;
    hasKey: boolean; hasLedger: boolean; hasBox: boolean;
    guards: InfilGuard[];
    /** Every tile the player has had in view. */
    seen: number[];
    fight: { guard: number; until: number } | null;
    rating: InfilRating | null;
    log: string[];
    startedAt: number; expiresAt: number; endedAt: number | null;
};
export type InfilResult = { ok: true; run: Infiltration } | { ok: false; error: string };

const refuse = (error: string): InfilResult => ({ ok: false, error });
const copy = (run: Infiltration): Infiltration => structuredClone(run);
const say = (run: Infiltration, text: string): void => { run.log = [...run.log, text].slice(-8); };

// ─── the cellars ────────────────────────────────────────────────────────────

export const INFIL_SENTRIES = ['the key-room sentry', 'the strongbox sentry', 'the strongroom sentry', 'the roving sentry'] as const;

export type InfilLayout = {
    floor: ElementalDungeonFloor;
    features: UndergroundFloorFeature[];
    /** The way in, and the way out. */
    exit: number;
    key: number; box: number; ledger: number;
    /** Each sentry's round, in INFIL_SENTRIES order. */
    lanes: number[][];
};

/** A round walked there and back, with a pause at each end facing the wall: the time to slip past behind him. */
const beat = (line: number[]): number[] => line.length > 1
    ? [line[0]!, line[0]!, ...line, line[line.length - 1]!, line[line.length - 1]!, ...line.slice(1, -1).reverse()] : line;

function round(floor: ElementalDungeonFloor, beside: number, horizontal: boolean): number[] {
    const room = floor.tiles[beside]?.roomId;
    const ok = (cell: number) => cell >= 0 && floor.tiles[cell]?.kind !== 'wall' && floor.tiles[cell]?.roomId === room && !floor.sanctumDoors.includes(cell);
    const [dx, dy] = horizontal ? [1, 0] : [0, 1];
    // He walks a line one tile off what he guards, so the thing itself is never under his feet.
    const centre = [cellAt(beside, dy, dx), cellAt(beside, -dy, -dx), beside].find(ok) ?? beside;
    const line = [centre];
    for (let n = 1; n <= 2; n += 1) { const cell = cellAt(centre, dx * n, dy * n); if (!ok(cell)) break; line.push(cell); }
    for (let n = 1; n <= 2; n += 1) { const cell = cellAt(centre, -dx * n, -dy * n); if (!ok(cell)) break; line.unshift(cell); }
    return beat(line);
}

/** The shortest walk between two tiles, both ends included. Empty when there is none. */
function walk(from: number, to: number, open: (cell: number) => boolean): number[] {
    if (from === to) return [from];
    const before = new Map<number, number>([[from, from]]);
    let edge = [from];
    while (edge.length && !before.has(to)) {
        const next: number[] = [];
        for (const cell of edge) for (const [dx, dy] of INFIL_DIRS) {
            const step = cellAt(cell, dx, dy);
            if (step < 0 || before.has(step) || (step !== to && !open(step))) continue;
            before.set(step, cell);
            next.push(step);
        }
        edge = next;
    }
    if (!before.has(to)) return [];
    const path = [to];
    while (path[0] !== from) path.unshift(before.get(path[0]!)!);
    return path;
}

const layouts = new Map<string, InfilLayout>();
/** The cellars of one job. The walls come from the job's id, so the browser can draw them. Which room holds
 * the key comes from the job's key, which only the server has; without one it falls back to the id. */
export function infilLayout(id: string, secret: string = id): InfilLayout {
    const cached = `${id}|${secret}`;
    const known = layouts.get(cached);
    if (known) return known;
    // Twenty-four plans: the way in to the north or the south, the side room at three depths on either side,
    // and, in half of them, a passage straight between the two guarded rooms.
    const floor = elementalDungeonFloor(`infiltration:${id}`, 2, (merchantHash(`${id}:passage`) >>> 7) % 2 === 1);
    const exit = floor.rooms.gate.anchor, ledger = floor.rooms.sanctum.anchor;
    const rooms = [floor.rooms.card.anchor, floor.rooms.beast.anchor];
    const stone = (cell: number) => floor.tiles[cell]?.kind !== 'wall' && !floor.sanctumDoors.includes(cell) && cell !== exit && !rooms.includes(cell) && cell !== ledger;
    const plan = (swap: boolean, turned: boolean) => {
        const key = swap ? rooms[1]! : rooms[0]!, box = swap ? rooms[0]! : rooms[1]!;
        const rounds = [round(floor, key, !turned), round(floor, box, turned), round(floor, ledger, true)];
        // The rover walks between the side room and whichever guarded room is nearer, and turns back at its door.
        const ways = [rounds[0]![0]!, rounds[1]![0]!].map((to) => walk(floor.rooms.side.anchor, to, stone)).filter((way) => way.length > 2);
        const way = ways.sort((a, b) => a.length - b.length)[0] ?? [];
        const rove = way.filter((cell) => floor.tiles[cell]?.roomId !== floor.tiles[way[way.length - 1]!]?.roomId);
        return { key, box, rove, lanes: [...rounds, rove.length > 1 ? beat(rove) : [floor.rooms.side.anchor]] };
    };
    const dealt = merchantHash(`${secret}:rooms`) >>> 9;
    const { key, box, lanes } = plan(dealt % 2 === 1, (dealt >>> 1) % 2 === 1);
    // The clutter is kept clear of every way the rooms and rounds could be dealt, so the browser, which does
    // not know which room holds the key, draws exactly the cellar the server walks.
    const clear = [plan(false, false), plan(true, false), plan(false, true), plan(true, true)].flatMap((way) => [...way.lanes.flat(), ...way.rove]);
    const tiles = elementalFloorTiles(floor, true).map((tile) => ({ ...tile, kind: tile.kind === 'wall' ? 'wall' : 'empty' }));
    const features = planUndergroundFloorFeatures(tiles, W, false, false, exit, [exit, ...rooms, ledger, ...floor.sanctumDoors, ...clear]);
    const layout = { floor, features, exit, key, box, ledger, lanes };
    if (layouts.size > 200) layouts.clear();
    layouts.set(cached, layout);
    return layout;
}

/** Whether a tile can be stood on. The strongroom's doors open once the key is taken. */
export function infilOpen(layout: InfilLayout, cell: number, hasKey: boolean): boolean {
    if (cell < 0 || cell >= layout.floor.tiles.length) return false;
    if (layout.floor.sanctumDoors.includes(cell)) return hasKey;
    return layout.floor.tiles[cell]!.kind !== 'wall' && !undergroundFeatureBlocks(layout.features, cell);
}

/** The tiles the player has in view: their own room, and anything within four tiles. */
export function infilSight(layout: InfilLayout, pos: number, hasKey: boolean): number[] {
    const room = layout.floor.tiles[pos]?.roomId;
    const out: number[] = [];
    for (let cell = 0; cell < layout.floor.tiles.length; cell += 1) {
        const tile = layout.floor.tiles[cell]!;
        const open = layout.floor.sanctumDoors.includes(cell) ? hasKey : tile.kind !== 'wall';
        if (open && ((room != null && room === tile.roomId) || apart(cell, pos) <= 4)) out.push(cell);
    }
    return out;
}

/** The tiles a sentry is watching: a band three tiles wide ahead of him, up to `reach` deep. Each of
 * its three lines stops at the first thing that blocks it. Beside him and behind him he sees nothing. */
export function infilWatched(layout: InfilLayout, guard: Pick<InfilGuard, 'pos' | 'facing'>, hasKey: boolean, reach = INFIL_SIGHT): number[] {
    const [dx, dy] = INFIL_DIRS[guard.facing];
    const out: number[] = [];
    for (const side of [0, -1, 1]) {
        // The flanking lines start one tile ahead of his shoulder, so a wall beside him does not hide them.
        const from = cellAt(guard.pos, dy * side, dx * side);
        if (from < 0) continue;
        for (let n = 1; n <= reach; n += 1) {
            const cell = cellAt(from, dx * n, dy * n);
            if (!infilOpen(layout, cell, hasKey)) break;
            out.push(cell);
        }
    }
    return out;
}

// ─── the job ────────────────────────────────────────────────────────────────

/** The sector the storehouse stands in: two roads out from the village gate. */
export function infilSector(village: string, seed: number): number | null {
    const gate = VILLAGE_OUTSKIRTS[village];
    if (!gate) return null;
    const near = merchantNeighbours(gate);
    const two = [...new Set(near.flatMap((sector) => merchantNeighbours(sector)))].filter((sector) => sector !== gate && !near.includes(sector)).sort((a, b) => a - b);
    return two.length ? two[seed % two.length]! : null;
}

const facingOf = (from: number, to: number, fallback: InfilFacing): InfilFacing => {
    const dx = to % W - from % W, dy = Math.floor(to / W) - Math.floor(from / W);
    return dx > 0 ? 0 : dx < 0 ? 1 : dy > 0 ? 2 : dy < 0 ? 3 : fallback;
};

export function newInfiltration(input: { id: string; village: string; now: number; key?: string }): Infiltration | null {
    const sector = infilSector(input.village, merchantHash(`${input.id}:sector`));
    if (sector === null) return null;
    const layout = infilLayout(input.id, input.key);
    // With a key, each sentry starts somewhere along his round that only the server knows.
    const startOf = (lane: number[], guard: number) => input.key ? merchantHash(`${input.key}:sentry:${guard}`) % lane.length : 0;
    const cameFrom = (lane: number[], step: number) => {
        for (let n = 1; n < lane.length; n += 1) { const at = lane[(step + lane.length - n) % lane.length]!; if (at !== lane[step]) return at; }
        return lane[step]!;
    };
    return {
        version: 1, id: input.id, ...(input.key ? { key: input.key } : {}), status: 'briefed', sector, pos: layout.exit, steps: 0, alert: 'quiet', calm: 0, heat: 0,
        spotted: 0, fights: 0, fightsLost: 0, stones: INFIL_STONES, hasKey: false, hasLedger: false, hasBox: false,
        guards: layout.lanes.map((lane, id) => ({ id, pos: lane[startOf(lane, id)]!, facing: facingOf(cameFrom(lane, startOf(lane, id)), lane[startOf(lane, id)]!, 0), step: startOf(lane, id), mode: 'patrol' as const, target: null, left: 0, down: false })),
        seen: [], fight: null, rating: null,
        log: [`The crew's storehouse is in sector ${sector}. The ledger is in the strongroom, and the key to it hangs in another room.`],
        startedAt: input.now, expiresAt: input.now + INFIL_TIME_MS, endedAt: null,
    };
}

/** Called off when the time runs out, or lost when a fight never reported back. Returns the same job when nothing changed. */
export function infilTimedOut(input: Infiltration, now: number): Infiltration {
    if (input.status === 'fight' && input.fight && input.fight.until <= now) {
        const run = copy(input);
        run.status = 'failed'; run.fight = null; run.endedAt = now;
        say(run, 'The sentries threw you out. Nothing was paid.');
        return run;
    }
    if ((input.status !== 'briefed' && input.status !== 'inside') || now < input.expiresAt) return input;
    const run = copy(input);
    run.status = 'failed'; run.endedAt = now;
    say(run, 'The crew moved the ledger before you got to it. Nothing was paid.');
    return run;
}

function look(run: Infiltration, layout: InfilLayout): void {
    const seen = new Set(run.seen);
    for (const cell of infilSight(layout, run.pos, run.hasKey)) seen.add(cell);
    run.seen = [...seen].sort((a, b) => a - b);
}

/** Slip inside: the player is at the storehouse. */
export function infilEnter(input: Infiltration, now: number): InfilResult {
    if (input.status !== 'briefed') return refuse(input.status === 'inside' || input.status === 'fight' ? 'You are already inside.' : 'This job is over.');
    const run = copy(input);
    run.status = 'inside';
    look(run, infilLayout(run.id, run.key));
    say(run, 'You are in the cellars. The way out is behind you.');
    void now;
    return { ok: true, run };
}

type Tick = 'clear' | 'seen' | 'caught';

/** Every sentry takes his step, then looks. `from` is where the player stood before theirs. Returns what came of it and which sentry. */
function tick(run: Infiltration, layout: InfilLayout, from: number): { outcome: Tick; guard: number } {
    const open = (cell: number) => infilOpen(layout, cell, run.hasKey);
    const active = run.guards.filter((guard) => !guard.down);
    const standing = active.find((guard) => guard.pos === run.pos);
    if (standing) return { outcome: 'caught', guard: standing.id };
    for (const guard of active) {
        const lane = layout.lanes[guard.id]!;
        const was = guard.pos;
        if (guard.mode === 'patrol') {
            guard.step = (guard.step + 1) % lane.length;
            const next = lane[guard.step]!;
            // A round can be cut by a closed strongroom door or a comrade's body: he waits a step.
            if (open(next) || next === was) guard.pos = next; else guard.step = (guard.step + lane.length - 1) % lane.length;
        } else {
            const goal = guard.mode === 'hunt' ? run.pos : guard.mode === 'return' ? lane[guard.step]! : guard.target ?? was;
            const path = walk(was, goal, open);
            if (path.length > 1) guard.pos = path[1]!;
            guard.left -= 1;
            if (guard.mode === 'return') { if (guard.pos === goal || path.length === 0) { guard.mode = 'patrol'; guard.target = null; } }
            else if (guard.left <= 0) { guard.mode = 'return'; guard.target = null; }
        }
        guard.facing = facingOf(was, guard.pos, guard.facing);
        // Walking into the player, or straight through them, is contact.
        if (guard.pos === run.pos || (was === run.pos && guard.pos === from)) return { outcome: 'caught', guard: guard.id };
    }
    let seenBy = -1;
    for (const guard of active) {
        const reach = guard.mode === 'hunt' ? INFIL_HUNT_SIGHT : INFIL_SIGHT;
        if (infilWatched(layout, guard, run.hasKey, reach).includes(run.pos)) { seenBy = guard.id; break; }
    }
    if (seenBy < 0) {
        run.calm += 1;
        if (run.alert === 'suspicious') run.heat = 1;
        if (run.alert === 'hunted' && active.every((guard) => guard.mode !== 'hunt')) run.alert = 'suspicious';
        if (run.alert === 'suspicious' && run.calm >= INFIL_CALM_STEPS && active.every((guard) => guard.mode === 'patrol')) { run.alert = 'quiet'; say(run, 'The cellar has settled.'); }
        return { outcome: 'clear', guard: -1 };
    }
    run.calm = 0;
    const who = run.guards[seenBy]!;
    if (run.alert === 'hunted') {
        for (const guard of active) { guard.mode = 'hunt'; guard.left = INFIL_HUNT_STEPS; }
        return { outcome: 'seen', guard: seenBy };
    }
    if (run.alert === 'quiet') {
        run.spotted += 1;
        run.alert = 'suspicious'; run.heat = 1;
        who.mode = 'investigate'; who.target = run.pos; who.left = INFIL_INVESTIGATE_STEPS;
        say(run, `${cap(INFIL_SENTRIES[seenBy]!)} saw something and is coming to look. Get out of his sight.`);
    } else if (run.heat + 1 < INFIL_HEAT) {
        // Still in view of a wary sentry: he keeps coming, and the next look settles it.
        run.heat += 1;
        who.mode = 'investigate'; who.target = run.pos; who.left = INFIL_INVESTIGATE_STEPS;
        say(run, `${cap(INFIL_SENTRIES[seenBy]!)} still has you in view.`);
    } else {
        run.spotted += 1;
        run.alert = 'hunted';
        for (const guard of active) { guard.mode = 'hunt'; guard.target = null; guard.left = INFIL_HUNT_STEPS; }
        say(run, `${cap(INFIL_SENTRIES[seenBy]!)} saw you again. The whole cellar is hunting you.`);
    }
    return { outcome: 'seen', guard: seenBy };
}
const cap = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

function settle(run: Infiltration, layout: InfilLayout, from: number, now: number): void {
    run.steps += 1;
    const result = tick(run, layout, from);
    if (result.outcome === 'caught') {
        run.status = 'fight';
        run.fight = { guard: result.guard, until: now + INFIL_FIGHT_MS };
        say(run, `${cap(INFIL_SENTRIES[result.guard]!)} has you. Fight your way clear.`);
    }
    look(run, layout);
}

const inside = (run: Infiltration): string | null => run.status === 'inside' ? null : run.status === 'fight' ? 'Finish your fight first.' : run.status === 'briefed' ? 'You are not inside yet.' : 'This job is over.';

/** One step, or a wait when both are zero. */
export function infilStep(input: Infiltration, dx: number, dy: number, now: number): InfilResult {
    const no = inside(input);
    if (no) return refuse(no);
    if (!Number.isInteger(dx) || !Number.isInteger(dy) || Math.abs(dx) + Math.abs(dy) > 1) return refuse('One tile at a time.');
    const layout = infilLayout(input.id, input.key);
    const to = cellAt(input.pos, dx, dy);
    if ((dx || dy) && !infilOpen(layout, to, input.hasKey)) return refuse(layout.floor.sanctumDoors.includes(to) ? 'The strongroom is locked. The key hangs in another room.' : 'The way is blocked.');
    const run = copy(input);
    const from = run.pos;
    run.pos = dx || dy ? to : from;
    if (run.pos === layout.key && !run.hasKey) { run.hasKey = true; say(run, 'You lift the key off its hook. The strongroom will open now.'); }
    if (run.pos === layout.ledger && !run.hasLedger) { run.hasLedger = true; say(run, 'You have the ledger. Get out the way you came in.'); }
    if (run.pos === layout.box && !run.hasBox) { run.hasBox = true; say(run, 'You empty the crew\'s strongbox.'); }
    settle(run, layout, from, now);
    return { ok: true, run };
}

/** Where a stone thrown this way would land: the last open tile along the line. */
export function infilThrowLanding(layout: InfilLayout, pos: number, dx: number, dy: number, hasKey: boolean): number {
    let landing = pos;
    for (let n = 1; n <= INFIL_THROW; n += 1) {
        const cell = cellAt(pos, dx * n, dy * n);
        if (!infilOpen(layout, cell, hasKey)) break;
        landing = cell;
    }
    return landing;
}

/** Throw a stone. Sentries near where it lands go to look at it. Costs a step. */
export function infilThrow(input: Infiltration, dx: number, dy: number, now: number): InfilResult {
    const no = inside(input);
    if (no) return refuse(no);
    if (!Number.isInteger(dx) || !Number.isInteger(dy) || Math.abs(dx) + Math.abs(dy) !== 1) return refuse('Throw it along a straight line.');
    if (input.stones <= 0) return refuse('You have no stones left.');
    const layout = infilLayout(input.id, input.key);
    const landing = infilThrowLanding(layout, input.pos, dx, dy, input.hasKey);
    if (landing === input.pos) return refuse('There is a wall in the way.');
    const run = copy(input);
    run.stones -= 1;
    let drawn = 0;
    for (const guard of run.guards) {
        if (guard.down || guard.mode === 'hunt' || apart(guard.pos, landing) > INFIL_LURE_RANGE) continue;
        if (walk(guard.pos, landing, (cell) => infilOpen(layout, cell, run.hasKey)).length === 0) continue;
        guard.mode = 'lured'; guard.target = landing; guard.left = INFIL_LURE_STEPS;
        drawn += 1;
    }
    say(run, drawn ? `The stone clatters. ${drawn === 1 ? 'A sentry goes' : `${drawn} sentries go`} to look.` : 'The stone clatters. Nobody is near enough to hear it.');
    settle(run, layout, run.pos, now);
    return { ok: true, run };
}

/** The fight ids the server seals: `infil-<job id>:<fights so far>`. */
export const infilFightSource = (run: Infiltration): string => `infil-${run.id}:${run.fights + run.fightsLost}`;
export function parseInfilFightSource(sourceId: string): { id: string; attempt: number } | null {
    const match = /^infil-([A-Za-z0-9]{6,40}):(\d{1,2})$/.exec(sourceId);
    return match ? { id: match[1]!, attempt: Number(match[2]) } : null;
}

/** A fight the server has settled. Returns the same job when it is not this job's fight. */
export function infilFightSettled(input: Infiltration, attempt: number, won: boolean, now: number): Infiltration {
    if (input.status !== 'fight' || !input.fight || attempt !== input.fights + input.fightsLost) return input;
    const run = copy(input);
    const guard = run.guards[run.fight!.guard]!;
    run.fight = null;
    if (!won) {
        run.fightsLost += 1; run.status = 'failed'; run.endedAt = now;
        say(run, 'The sentry beat you and threw you out. Nothing was paid.');
        return run;
    }
    guard.down = true;
    run.fights += 1; run.status = 'inside'; run.alert = 'hunted'; run.calm = 0;
    for (const other of run.guards) if (!other.down) { other.mode = 'hunt'; other.target = null; other.left = INFIL_HUNT_STEPS; }
    say(run, `${cap(INFIL_SENTRIES[guard.id]!)} is down, but the cellar heard it.`);
    return run;
}

export const infilRating = (run: Pick<Infiltration, 'spotted' | 'fights'>): InfilRating => run.fights > 0 ? 'loud' : run.spotted > 0 ? 'quiet' : 'ghost';

/** Walk out with the ledger. */
export function infilExtract(input: Infiltration, now: number): InfilResult {
    const no = inside(input);
    if (no) return refuse(no);
    if (input.pos !== infilLayout(input.id, input.key).exit) return refuse('The way out is where you came in.');
    if (!input.hasLedger) return refuse('You have not got the ledger yet.');
    const run = copy(input);
    run.status = 'done'; run.endedAt = now; run.rating = infilRating(run);
    say(run, `You are out with the ledger. ${INFIL_RATINGS[run.rating].text}`);
    return { ok: true, run };
}

export function infilAbandon(input: Infiltration, now: number): InfilResult {
    if (input.status !== 'briefed' && input.status !== 'inside') return refuse(input.status === 'fight' ? 'Finish your fight first.' : 'This job is over.');
    const run = copy(input);
    run.status = 'abandoned'; run.endedAt = now;
    say(run, 'You walked away from the job.');
    return { ok: true, run };
}

// ─── pay and the view ───────────────────────────────────────────────────────

/** Ryō for a finished job. `fullRyo` is the server's Ryō for a quiet job at the player's level. */
export const infilRyo = (rating: InfilRating, hasBox: boolean, fullRyo: number): number => Math.max(0, Math.round(fullRyo * (INFIL_RATINGS[rating].pay + (hasBox ? INFIL_BOX_PAY : 0))));

/** A Bone Charm for a job nobody saw (owner ruling 2026-12-25). */
export const INFIL_GHOST_CHARMS = 1;
export const infilCharms = (rating: InfilRating): number => (rating === 'ghost' ? INFIL_GHOST_CHARMS : 0);

export type InfilPaid = { ryo: number; boneCharms: number; items: Array<{ itemId: string; name: string; count: number }> };
export type InfilMove = 'blocked' | 'safe' | 'seen' | 'caught';
export type InfilMoveKey = 'east' | 'west' | 'south' | 'north' | 'wait';

export type InfiltrationView = {
    id: string; status: InfilStatus; sector: number;
    pos: number; steps: number; alert: InfilAlert; spotted: number; fights: number; stones: number;
    hasKey: boolean; hasLedger: boolean; hasBox: boolean;
    seen: number[];
    /** The sentries the player can see now. */
    guards: Array<{ id: number; name: string; pos: number; facing: InfilFacing; mode: InfilGuardMode }>;
    /** The things worth finding, once the player has seen where they are. */
    sites: Array<{ kind: 'key' | 'ledger' | 'box' | 'exit'; cell: number; taken: boolean }>;
    /** What each step would lead to, as far as the sentries in view go. */
    moves: Record<InfilMoveKey, InfilMove>;
    /** Where a stone thrown each way would land; the player's own tile when it cannot be thrown. */
    throws: Record<Exclude<InfilMoveKey, 'wait'>, number>;
    canExtract: boolean;
    fight: { sourceId: string; guard: string } | null;
    /** Ryō for each way of finishing, with what is carried now. */
    pay: Record<InfilRating, number>;
    leftMs: number;
    rating: InfilRating | null;
    paid: InfilPaid | null;
    log: string[];
};

const MOVE_KEYS: readonly Exclude<InfilMoveKey, 'wait'>[] = ['east', 'west', 'south', 'north'];

/** The job as the player sees it. Sentries out of view are left out, and the step forecasts do not know about them. */
export function infiltrationView(run: Infiltration, fullRyo: number, now: number, paid: InfilPaid | null = null): InfiltrationView {
    const layout = infilLayout(run.id, run.key);
    const live = run.status === 'inside' || run.status === 'fight';
    const sight = new Set(live ? infilSight(layout, run.pos, run.hasKey) : []);
    const inView = run.guards.filter((guard) => !guard.down && sight.has(guard.pos));
    const forecast = (dx: number, dy: number): InfilMove => {
        if (run.status !== 'inside') return 'blocked';
        const to = cellAt(run.pos, dx, dy);
        if ((dx || dy) && !infilOpen(layout, to, run.hasKey)) return 'blocked';
        // Only the sentries in view are played forward: a forecast must not give away the ones that are not.
        const trial = copy(run);
        trial.guards = trial.guards.map((guard) => inView.some((seen) => seen.id === guard.id) ? guard : { ...guard, down: true });
        const from = trial.pos;
        trial.pos = dx || dy ? to : from;
        const result = tick(trial, layout, from);
        return result.outcome === 'clear' ? 'safe' : result.outcome;
    };
    const seen = new Set(run.seen);
    const sites = ([['key', layout.key, run.hasKey], ['ledger', layout.ledger, run.hasLedger], ['box', layout.box, run.hasBox], ['exit', layout.exit, false]] as const)
        .filter(([, cell]) => seen.has(cell)).map(([kind, cell, taken]) => ({ kind, cell, taken }));
    return {
        id: run.id, status: run.status, sector: run.sector, pos: run.pos, steps: run.steps, alert: run.alert, spotted: run.spotted, fights: run.fights, stones: run.stones,
        hasKey: run.hasKey, hasLedger: run.hasLedger, hasBox: run.hasBox, seen: run.seen,
        guards: inView.map((guard) => ({ id: guard.id, name: INFIL_SENTRIES[guard.id]!, pos: guard.pos, facing: guard.facing, mode: guard.mode })),
        sites,
        moves: { east: forecast(1, 0), west: forecast(-1, 0), south: forecast(0, 1), north: forecast(0, -1), wait: forecast(0, 0) },
        throws: Object.fromEntries(MOVE_KEYS.map((key, index) => [key, run.status === 'inside' && run.stones > 0 ? infilThrowLanding(layout, run.pos, INFIL_DIRS[index]![0], INFIL_DIRS[index]![1], run.hasKey) : run.pos])) as InfiltrationView['throws'],
        canExtract: run.status === 'inside' && run.pos === layout.exit && run.hasLedger,
        fight: run.status === 'fight' && run.fight ? { sourceId: infilFightSource(run), guard: INFIL_SENTRIES[run.fight.guard]! } : null,
        pay: { ghost: infilRyo('ghost', run.hasBox, fullRyo), quiet: infilRyo('quiet', run.hasBox, fullRyo), loud: infilRyo('loud', run.hasBox, fullRyo) },
        leftMs: Math.max(0, run.expiresAt - now), rating: run.rating, paid, log: run.log.slice(-4),
    };
}
