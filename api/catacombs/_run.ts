/**
 * The Catacombs run: one shared row for the party and one row per member.
 *
 *   catacombs-run:<id>            the party's row: the seed, the sealed floors,
 *                                 who is in it, the bosses, the mobs and `endsAt`.
 *                                 Written at start, at settle, and when a boss
 *                                 or a mob changes state.
 *   catacombs-member:<id>:<slug>  one member's floor, tile and the tiles they
 *                                 have stood on. A plain step locks and writes
 *                                 only this row. A step that a mob sees or
 *                                 catches also writes the party's row.
 *   catacombs-active:<slug>       the run a player is in, for /state.
 *   catacombs-days:<slug>:<day>   the runs a player started that UTC day.
 *   catacombs-week:<slug>:<week>  the Hollow Shards a player has been paid that
 *                                 ISO week, for the weekly cap (_payout.ts).
 *   catacombs:open-runs           the runs the sweep still has to close.
 *
 * The timer is `endsAt`, sealed at start. Every caller goes through
 * `loadLiveCatacombsRun`, which reports a run past its time as over; closing
 * it is api/catacombs/_settle.ts.
 */
import { randomUUID } from 'node:crypto';
import { kv as realKv, type KvLike } from '../_storage.js';
import { withKvLock as realWithKvLock } from '../_lock.js';
import { safeName } from '../_utils.js';
import type { TowerKv, TowerLock } from '../towers/_tower-store.js';
import type { PlayerModel, StarterWorldModel } from '../../shared/player-model-ref.js';
import {
    CATACOMBS_FLOOR_DEPTH,
    CATACOMBS_RUN_ID,
    CATACOMBS_RUN_MS,
    CATACOMBS_RUNS_PER_DAY,
    catacombsFloors,
    catacombsMarkVisited,
    catacombsMergeVisited,
    catacombsStairArrival,
    catacombsTileKey,
    catacombsUtcDay,
    type CatacombsFloor,
} from '../../shared/catacombs.js';
import {
    CATACOMBS_MOB_CHASE_MS, CATACOMBS_MOB_RESPAWN_MS, catacombsChestPoints, catacombsMobs, catacombsReturnTile, type CatacombsMobKind, type CatacombsMobSpec,
} from '../../shared/catacombs-mobs.js';

/** Rows outlive the run by a day, so a run nobody closed can still be settled. */
export const CATACOMBS_ROW_TTL_SEC = 24 * 60 * 60 + CATACOMBS_RUN_MS / 1_000;
const DAY_ROW_TTL_SEC = 49 * 60 * 60;
const RECENT_REQUESTS = 64;
const OPEN_RUNS_KEY = 'catacombs:open-runs';

/** A member as sealed at the start: who they are and the model teammates draw them with. */
export type CatacombsRunMember = { slug: string; displayName: string; starterWorldModel?: StarterWorldModel; playerModel?: PlayerModel };

export type CatacombsRun = {
    id: string;
    partyId: string;
    seed: string;
    floorDepth: number;
    members: CatacombsRunMember[];
    startedAt: number;
    /** The sealed end of the run. Nothing moves it. */
    endsAt: number;
    status: 'active' | 'settled';
    settledAt?: number;
    /** 'cleared': every boss of the run was dead, so it closed and paid early (owner ruling 2026-12-04: "Yes, pay early"). */
    settleReason?: 'time' | 'left' | 'cleared';
    floors: Record<string, CatacombsFloor>;
    /** The run's bosses (C-2), keyed "<floor>" for a floor's first and "<floor>b" for its second. Absent on a run started before bosses. */
    bosses?: Record<string, CatacombsBossState>;
    /**
     * The roaming mobs: each floor's mobs as the seed drew them, and what has
     * happened to the ones somebody met. A mob with no state is walking its road.
     */
    mobs?: { specs: Record<string, CatacombsMobSpec[]>; state: Record<string, CatacombsMobState> };
    /**
     * The chests the party has opened, keyed "<floor>:<tile>": who stepped on it
     * first, and when. A chest opens once for the whole party. Absent until the first.
     */
    chests?: Record<string, { by: string; at: number }>;
    /** The leader's clan when the run started, as named on their save. */
    clan?: string;
    /** The clan held a Catacombs pass when the run started (a third run a day), so its payout counts against the wider week. */
    pass?: true;
};

/** A mob a member has met: it stands still while they fight, and stays dead once beaten. */
export type CatacombsMobState = {
    /** Who it caught, the tile it stopped on, and when. */
    by?: string;
    tile?: number;
    engagedAt?: number;
    /** The fight, once the member has asked for it. `kind` can differ from the mob's own (see _mob-fight.ts). */
    fight?: { kind: CatacombsMobKind; id: string; seed: number; startedAt: number; level?: number; count?: number };
    /** Everyone in the fight: the member it caught, then teammates who joined (combat mobs only). */
    joined?: string[];
    /** Beaten: it is gone until CATACOMBS_MOB_RESPAWN_MS has passed, then it walks its road again. */
    defeatedAt?: number;
    defeatedBy?: string;
    /** Chasing a member it saw: where it set off from, and when (catacombsChaseTile). */
    chase?: { slug: string; tile: number; at: number };
    /** Walking back to its road after a chase it gave up on `tile` (catacombsReturnTile). */
    back?: { tile: number; at: number };
};

/** A beaten mob that has not come back yet. */
export const catacombsMobDead = (state: CatacombsMobState | undefined, now: number) =>
    !!state?.defeatedAt && now - state.defeatedAt < CATACOMBS_MOB_RESPAWN_MS;
/** A chase still running. */
export const catacombsMobChasing = (state: CatacombsMobState | undefined, now: number) =>
    !!state?.chase && !state.by && now - state.chase.at < CATACOMBS_MOB_CHASE_MS;

/** A call to fight a floor's boss: 20 seconds for teammates on that floor to join. */
export type CatacombsBossCall = {
    id: string;
    by: string;
    openedAt: number;
    closesAt: number;
    joined: string[];
    /** Set once the fight is reserved. Its Tower session has this id. */
    fightRunId?: string;
    fightSeed?: number;
    fightStartedAt?: number;
};

/** The floor a boss of the run stands on (a run from before two bosses a floor is keyed by floor alone). */
export const catacombsBossFloorOf = (key: string, boss: { floor?: number }) => boss.floor ?? Number.parseInt(key, 10);

/** Shared by the whole party: a dead boss is dead for everyone. */
export type CatacombsBossState = {
    bossId: string;
    /** The floor it stands on. A floor holds more than one boss, so the run keys them "1", "1b", "2", ... */
    floor?: number;
    /** The boss's name, sealed with the run so the browser needs no boss table. */
    name?: string;
    tile: number;
    defeatedAt?: number;
    defeatedBy?: string[];
    call?: CatacombsBossCall;
};

export type CatacombsMemberRow = {
    runId: string;
    slug: string;
    floor: number;
    x: number;
    y: number;
    stepVersion: number;
    recentRequestIds: string[];
    /** Tiles this member has stood on, one '0'/'1' mask per floor. */
    visited: Record<string, string>;
    /** Set when the member left the run early. */
    leftAt?: number;
    /** Health carried between boss fights. Absent until the first fight: full health. */
    hp?: number;
    /** The boss fight this member is in. They cannot walk until it is settled. */
    fightRunId?: string;
    /** Knocked out by a lost fight: no walking and no fighting until this time. */
    knockedOutUntil?: number;
    /** How many fights this member has lost in the run, for the summary. Each one took a quarter of their points as it happened. */
    knockouts?: number;
    /** The mob that has caught this member. They cannot walk until that fight is settled. */
    mobId?: string;
    /** How many mobs this member has beaten in the run. */
    mobKills?: number;
    /** Points earned in the run: bosses and mobs pay, a knockout takes a quarter. */
    points?: number;
    /** Set once the closed run has paid this member (see _payout.ts). `withheld` is what the weekly cap cut. */
    paid?: { shards: number; at: number; withheld?: number };
    /** The chests ("<floor>:<tile>") this member opened and has been given the points for. */
    chestsPaid?: string[];
    /** The Keepers ("<floor>:<tile>") that have healed this member. Each heals a member once in a run. */
    healed?: string[];
    /** Chakra this Healer has spent healing between fights. It does not come back during the run (_heal.ts). */
    healChakraSpent?: number;
    /** What this member's boss kills added to the clan's objective in the run, for the summary. */
    clanCredit?: { objective: string; points: number };
};

/** Why a member cannot act right now, or null. */
export function catacombsMemberHeld(member: CatacombsMemberRow, now: number): { code: string; error: string } | null {
    if (member.fightRunId) return { code: 'in-fight', error: 'Finish the boss fight first.' };
    if (member.mobId) return { code: 'mob-fight', error: 'A mob has caught you. Fight it first.' };
    if ((member.knockedOutUntil ?? 0) > now) return { code: 'knocked-out', error: 'You are knocked out. You wake at the stairs shortly.' };
    return null;
}

/** Every boss of the run is dead: nothing is left to earn that the party came for, so the run closes and pays. */
export const catacombsRunCleared = (run: CatacombsRun) => {
    const bosses = Object.values(run.bosses ?? {});
    return bosses.length > 0 && bosses.every((boss) => !!boss.defeatedAt);
};

/** Change one member's row under its own lock. `edit` returns null to leave it as it is. */
export async function editCatacombsMember(
    runId: string,
    slug: string,
    edit: (member: CatacombsMemberRow) => CatacombsMemberRow | null,
    deps: CatacombsDeps = {},
): Promise<CatacombsMemberRow | null> {
    const { kv, lock } = catacombsDepsOf(deps);
    const key = catacombsMemberKey(runId, slug);
    return lock(key, async () => {
        const member = await kv.get<CatacombsMemberRow>(key);
        if (!member) return null;
        const next = edit(member);
        if (!next) return member;
        await mustSet(kv, key, next, CATACOMBS_ROW_TTL_SEC);
        return next;
    }, { failClosed: true });
}

/** Change the run row under its lock. `edit` returns null to leave it as it is. */
export async function editCatacombsRun<T>(
    runId: string,
    edit: (run: CatacombsRun) => { run: CatacombsRun | null; value: T },
    deps: CatacombsDeps = {},
): Promise<T | null> {
    const { kv, lock } = catacombsDepsOf(deps);
    const key = catacombsRunKey(runId);
    return lock(key, async () => {
        const run = await kv.get<CatacombsRun>(key);
        if (!run) return null;
        const result = edit(run);
        if (result.run) await mustSet(kv, key, result.run, CATACOMBS_ROW_TTL_SEC);
        return result.value;
    }, { failClosed: true });
}

type CatacombsKv = TowerKv & Pick<KvLike, 'compareSetMany'>;
export type CatacombsDeps = { kv?: CatacombsKv; lock?: TowerLock; now?: () => number };

export const catacombsRunKey = (runId: string) => `catacombs-run:${runId}`;
export const catacombsMemberKey = (runId: string, slug: string) => `catacombs-member:${runId}:${slug}`;
export const catacombsActiveKey = (slug: string) => `catacombs-active:${slug}`;
export const catacombsDayKey = (slug: string, day: string) => `catacombs-days:${slug}:${day}`;

export function catacombsDepsOf(deps: CatacombsDeps = {}) {
    return {
        kv: deps.kv ?? (realKv as CatacombsKv),
        lock: deps.lock ?? (realWithKvLock as TowerLock),
        now: deps.now ?? Date.now,
    };
}

async function mustSet(kv: TowerKv, key: string, value: unknown, ex: number): Promise<void> {
    if ((await kv.set(key, value, { ex })) === null) throw new Error(`Catacombs write rejected: ${key}`);
}

// ─── the 2-a-day limit ──────────────────────────────────────────────────────

const dayList = (value: unknown): string[] => Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : [];

export async function catacombsRunsToday(slug: string, deps: CatacombsDeps = {}): Promise<number> {
    const { kv, now } = catacombsDepsOf(deps);
    return dayList(await kv.get(catacombsDayKey(safeName(slug), catacombsUtcDay(now())))).length;
}

/**
 * Count this run against a player's day. The row lists run ids, so a retried
 * start counts once and a start that fails can give the run back.
 */
export async function reserveCatacombsDay(slug: string, runId: string, deps: CatacombsDeps = {}, limit: number = CATACOMBS_RUNS_PER_DAY): Promise<boolean> {
    const { kv, lock, now } = catacombsDepsOf(deps);
    const key = catacombsDayKey(safeName(slug), catacombsUtcDay(now()));
    return lock(key, async () => {
        const runs = dayList(await kv.get(key));
        if (runs.includes(runId)) return true;
        if (runs.length >= limit) return false;
        await mustSet(kv, key, [...runs, runId], DAY_ROW_TTL_SEC);
        return true;
    }, { failClosed: true });
}

export async function releaseCatacombsDay(slug: string, runId: string, startedAt: number, deps: CatacombsDeps = {}): Promise<void> {
    const { kv, lock } = catacombsDepsOf(deps);
    const key = catacombsDayKey(safeName(slug), catacombsUtcDay(startedAt));
    await lock(key, async () => {
        const runs = dayList(await kv.get(key));
        if (!runs.includes(runId)) return;
        const next = runs.filter((id) => id !== runId);
        if (next.length) await mustSet(kv, key, next, DAY_ROW_TTL_SEC);
        else await kv.del(key);
    }, { failClosed: true });
}

// ─── the run row ────────────────────────────────────────────────────────────

export async function loadCatacombsRun(runId: string, deps: CatacombsDeps = {}): Promise<CatacombsRun | null> {
    if (!CATACOMBS_RUN_ID.test(runId)) return null;
    return catacombsDepsOf(deps).kv.get<CatacombsRun>(catacombsRunKey(runId));
}

/** True while the run can still be played: not settled, and inside its 30 minutes. */
export function catacombsRunLive(run: CatacombsRun, now: number): boolean {
    return run.status === 'active' && now < run.endsAt;
}

export function catacombsRunHasMember(run: CatacombsRun, slug: string): boolean {
    return run.members.some((member) => member.slug === slug);
}

type OpenRun = { id: string; endsAt: number };
const openRuns = (value: unknown): OpenRun[] => Array.isArray(value)
    ? value.filter((entry): entry is OpenRun => !!entry && typeof entry.id === 'string' && Number.isFinite(entry.endsAt))
    : [];

export async function listOpenCatacombsRuns(deps: CatacombsDeps = {}): Promise<OpenRun[]> {
    return openRuns(await catacombsDepsOf(deps).kv.get(OPEN_RUNS_KEY));
}

export async function editOpenCatacombsRuns(edit: (runs: OpenRun[]) => OpenRun[], deps: CatacombsDeps = {}): Promise<void> {
    const { kv, lock } = catacombsDepsOf(deps);
    await lock(OPEN_RUNS_KEY, async () => {
        const before = openRuns(await kv.get(OPEN_RUNS_KEY));
        const after = edit(before);
        if (after.length) await mustSet(kv, OPEN_RUNS_KEY, after, CATACOMBS_ROW_TTL_SEC);
        else if (before.length) await kv.del(OPEN_RUNS_KEY);
    }, { failClosed: true });
}

/**
 * Publish a run: every member's row first, then the party's row, which is what
 * makes the run exist. A retry with the same id returns the run already there.
 */
export async function createCatacombsRun(input: {
    runId: string;
    partyId: string;
    members: CatacombsRunMember[];
    seed?: string;
    /** The run's bosses, drawn from its seed (catacombsBossesFor in _boss-fight.ts). */
    bosses?: (seed: string, depth: number) => Record<string, CatacombsBossState>;
    /** The leader's clan, as named on their save. */
    clan?: string;
    /** The clan holds a Catacombs pass (api/catacombs/_clan-pass.ts). */
    pass?: boolean;
}, deps: CatacombsDeps = {}): Promise<CatacombsRun> {
    const { kv, lock, now: clock } = catacombsDepsOf(deps);
    if (!CATACOMBS_RUN_ID.test(input.runId)) throw new Error('Invalid Catacombs run id.');
    const run = await lock(catacombsRunKey(input.runId), async () => {
        const existing = await kv.get<CatacombsRun>(catacombsRunKey(input.runId));
        if (existing) return existing;
        const now = clock();
        const seed = input.seed ?? randomUUID();
        const floors = catacombsFloors(seed, CATACOMBS_FLOOR_DEPTH);
        const first = floors['1'];
        const size = first.width * first.height;
        const spawnIndex = first.spawn.y * first.width + first.spawn.x;
        const created: CatacombsRun = {
            id: input.runId,
            partyId: input.partyId,
            seed,
            floorDepth: CATACOMBS_FLOOR_DEPTH,
            members: input.members.map((member) => ({
                slug: member.slug, displayName: member.displayName,
                ...(member.starterWorldModel ? { starterWorldModel: member.starterWorldModel } : {}),
                ...(member.playerModel ? { playerModel: member.playerModel } : {}),
            })),
            startedAt: now,
            endsAt: now + CATACOMBS_RUN_MS,
            status: 'active',
            floors,
            ...(input.bosses ? { bosses: input.bosses(seed, CATACOMBS_FLOOR_DEPTH) } : {}),
            mobs: {
                specs: Object.fromEntries(Object.keys(floors).map((key) => [key, catacombsMobs(seed, Number(key), CATACOMBS_FLOOR_DEPTH)])),
                state: {},
            },
            ...(input.clan ? { clan: input.clan } : {}),
            ...(input.pass ? { pass: true as const } : {}),
        };
        for (const member of created.members) {
            const row: CatacombsMemberRow = {
                runId: created.id,
                slug: member.slug,
                floor: 1,
                x: first.spawn.x,
                y: first.spawn.y,
                stepVersion: 0,
                recentRequestIds: [],
                visited: { '1': catacombsMarkVisited(undefined, size, spawnIndex) },
            };
            await mustSet(kv, catacombsMemberKey(created.id, member.slug), row, CATACOMBS_ROW_TTL_SEC);
        }
        await mustSet(kv, catacombsRunKey(created.id), created, CATACOMBS_ROW_TTL_SEC);
        return created;
    }, { failClosed: true });
    for (const member of run.members) {
        await mustSet(kv, catacombsActiveKey(member.slug), run.id, CATACOMBS_ROW_TTL_SEC);
    }
    await editOpenCatacombsRuns((runs) => runs.some((entry) => entry.id === run.id) ? runs : [...runs, { id: run.id, endsAt: run.endsAt }], deps);
    return run;
}

// ─── a member's row ─────────────────────────────────────────────────────────

export async function loadCatacombsMember(runId: string, slug: string, deps: CatacombsDeps = {}): Promise<CatacombsMemberRow | null> {
    return catacombsDepsOf(deps).kv.get<CatacombsMemberRow>(catacombsMemberKey(runId, slug));
}

export type CatacombsMoveResult =
    /** `healed`: this move put the member on a Keeper, who restored them. Not set on a replay. */
    | { ok: true; replayed: boolean; member: CatacombsMemberRow; healed?: boolean }
    | { ok: false; status: number; code: string; error: string; member?: CatacombsMemberRow };

async function mutateMember(
    run: CatacombsRun,
    slug: string,
    requestId: string,
    move: (member: CatacombsMemberRow) => CatacombsMoveResult,
    deps: CatacombsDeps,
): Promise<CatacombsMoveResult> {
    const { kv, lock, now } = catacombsDepsOf(deps);
    const key = catacombsMemberKey(run.id, slug);
    return lock(key, async () => {
        const member = await kv.get<CatacombsMemberRow>(key);
        if (!member) return { ok: false as const, status: 409, code: 'run-ended', error: 'That Catacombs run is over.' };
        if (member.leftAt) return { ok: false as const, status: 409, code: 'left-run', error: 'You have left that run.', member };
        if (member.recentRequestIds.includes(requestId)) return { ok: true as const, replayed: true, member };
        const held = catacombsMemberHeld(member, now());
        if (held) return { ok: false as const, status: 409, ...held, member };
        const result = move(member);
        if (!result.ok) return result;
        const next: CatacombsMemberRow = {
            ...result.member,
            stepVersion: member.stepVersion + 1,
            recentRequestIds: [...member.recentRequestIds, requestId].slice(-RECENT_REQUESTS),
        };
        await mustSet(kv, key, next, CATACOMBS_ROW_TTL_SEC);
        return { ok: true as const, replayed: false, member: next, ...(result.healed ? { healed: true } : {}) };
    }, { failClosed: true });
}

/**
 * A member who has just arrived on a tile, healed if the floor's Shrine Keeper
 * stands there. The Keeper restores a wounded member to full health once per
 * floor in a run. Full health is an absent `hp`, so healing removes it. A
 * member who arrives unhurt keeps the Keeper's help for later.
 */
function catacombsKeeperHeal(member: CatacombsMemberRow, floor: CatacombsFloor): { member: CatacombsMemberRow; healed: boolean } {
    const tile = member.y * floor.width + member.x;
    const key = catacombsTileKey(floor.floor, tile);
    if (member.hp === undefined || !floor.keepers?.includes(tile) || member.healed?.includes(key)) return { member, healed: false };
    const { hp: _hp, ...whole } = member;
    return { member: { ...whole, healed: [...(member.healed ?? []), key] }, healed: true };
}

/** `member` moved to a tile of `floor`, with that tile marked as stood on. */
export function catacombsStandOn(member: CatacombsMemberRow, floor: CatacombsFloor, index: number): CatacombsMemberRow {
    const key = String(floor.floor);
    return {
        ...member,
        floor: floor.floor,
        x: index % floor.width,
        y: Math.floor(index / floor.width),
        visited: { ...member.visited, [key]: catacombsMarkVisited(member.visited[key], floor.width * floor.height, index) },
    };
}

/** One tile, checked against the sealed floor. The caller has checked the run is live. */
export function stepCatacombsMember(run: CatacombsRun, slug: string, input: {
    requestId: string;
    floor: number;
    from: { x: number; y: number };
    to: { x: number; y: number };
}, deps: CatacombsDeps = {}): Promise<CatacombsMoveResult> {
    return mutateMember(run, slug, input.requestId, (member) => {
        const floor = run.floors[String(member.floor)];
        if (!floor || input.floor !== member.floor) {
            return { ok: false, status: 409, code: 'wrong-floor', error: 'That step belongs to another floor.', member };
        }
        if (member.x !== input.from.x || member.y !== input.from.y) {
            return { ok: false, status: 409, code: 'stale-origin', error: 'The step origin is stale.', member };
        }
        const { x, y } = input.to;
        const inside = Number.isInteger(x) && Number.isInteger(y) && x >= 0 && x < floor.width && y >= 0 && y < floor.height;
        if (!inside || Math.abs(x - member.x) + Math.abs(y - member.y) !== 1 || floor.walkable[y * floor.width + x] !== '1') {
            return { ok: false, status: 409, code: 'blocked', error: 'You cannot walk there.', member };
        }
        return { ok: true, replayed: false, ...catacombsKeeperHeal(catacombsStandOn(member, floor, y * floor.width + x), floor) };
    }, deps);
}

/**
 * Take the stair the member is standing on. It arrives on the matching stair
 * of the next floor, so a stair taken down leads back up to where it began.
 */
export function takeCatacombsStairs(run: CatacombsRun, slug: string, input: {
    requestId: string;
    direction: 'down' | 'up';
}, deps: CatacombsDeps = {}): Promise<CatacombsMoveResult> {
    return mutateMember(run, slug, input.requestId, (member) => {
        const floor = run.floors[String(member.floor)];
        const here = floor ? member.y * floor.width + member.x : -1;
        const target = run.floors[String(member.floor + (input.direction === 'down' ? 1 : -1))];
        if (!floor || !(input.direction === 'down' ? floor.downs : floor.ups).includes(here)) {
            return { ok: false, status: 409, code: 'no-stairs', error: 'Stand on the stairs first.', member };
        }
        if (!target) {
            return { ok: false, status: 409, code: 'no-floor', error: 'These stairs lead out of the Catacombs.', member };
        }
        const arrival = catacombsStairArrival(floor, target, here, input.direction);
        if (arrival == null) return { ok: false, status: 409, code: 'no-floor', error: 'These stairs lead nowhere.', member };
        return { ok: true, replayed: false, ...catacombsKeeperHeal(catacombsStandOn(member, target, arrival), target) };
    }, deps);
}

/**
 * Open the chest a member stands on, after a step or a stair has put them
 * there. A chest opens once for the whole party and pays only the member who
 * reached it first. The party row's `chests` entry is the receipt, written
 * under that row's lock, so the first writer wins. The points are then added
 * to the winner's own row, which lists the chest in `chestsPaid`, so a step
 * sent twice, or a call that died between the two writes, pays once.
 *
 * `run` is the row the caller read, which may be a moment old: it is trusted
 * only to say "somebody else has it" (that never changes back). A step onto
 * plain floor returns before any lock is taken.
 *
 * Returns the chest and its points when this call paid them, otherwise null.
 */
export async function openCatacombsChest(run: CatacombsRun, member: CatacombsMemberRow, deps: CatacombsDeps = {}): Promise<{ key: string; points: number } | null> {
    const { now } = catacombsDepsOf(deps);
    const floor = run.floors[String(member.floor)];
    const tile = floor ? member.y * floor.width + member.x : -1;
    if (!floor?.chests?.includes(tile) || member.leftAt) return null;
    const key = catacombsTileKey(floor.floor, tile);
    const slug = member.slug;
    if (member.chestsPaid?.includes(key)) return null;
    const seen = run.chests?.[key];
    if (seen && seen.by !== slug) return null;
    const opener = seen?.by ?? await editCatacombsRun<string | null>(run.id, (current) => {
        const taken = current.chests?.[key];
        if (taken) return { run: null, value: taken.by };
        // A run that has closed pays nothing more: its members may already be paid.
        if (!catacombsRunLive(current, now())) return { run: null, value: null };
        return { run: { ...current, chests: { ...current.chests, [key]: { by: slug, at: now() } } }, value: slug };
    }, deps);
    if (opener !== slug) return null;
    const points = catacombsChestPoints(floor.floor);
    let paid = false;
    await editCatacombsMember(run.id, slug, (row) => {
        if (row.chestsPaid?.includes(key) || row.paid) return null;
        paid = true;
        return { ...row, points: (row.points ?? 0) + points, chestsPaid: [...(row.chestsPaid ?? []), key] };
    }, deps);
    return paid ? { key, points } : null;
}

/** Mark a member as gone. Returns true when every member has now left. */
export async function leaveCatacombsRun(run: CatacombsRun, slug: string, deps: CatacombsDeps = {}): Promise<boolean> {
    const { kv, lock, now } = catacombsDepsOf(deps);
    const key = catacombsMemberKey(run.id, slug);
    await lock(key, async () => {
        const member = await kv.get<CatacombsMemberRow>(key);
        if (member && !member.leftAt) await mustSet(kv, key, { ...member, leftAt: now() }, CATACOMBS_ROW_TTL_SEC);
    }, { failClosed: true });
    if (kv.delIfEqual) await kv.delIfEqual(catacombsActiveKey(slug), run.id);
    else if ((await kv.get<string>(catacombsActiveKey(slug))) === run.id) await kv.del(catacombsActiveKey(slug));
    const rows = await Promise.all(run.members.map((member) => kv.get<CatacombsMemberRow>(catacombsMemberKey(run.id, member.slug))));
    return rows.every((row) => !row || !!row.leftAt);
}

// ─── what a member is shown ─────────────────────────────────────────────────

export type CatacombsRunView = {
    id: string;
    seed: string;
    floorDepth: number;
    startedAt: number;
    endsAt: number;
    /** The server's clock, so the browser can correct its own for the timer. */
    now: number;
    status: 'active' | 'settled';
    /** The run closed early because every boss was dead. */
    cleared: boolean;
    /** `hp` is the health a member carries between fights; null at full health. A Healer's screen offers to heal the wounded. */
    members: Array<CatacombsRunMember & { floor: number; x: number; y: number; left: boolean; points: number; hp: number | null }>;
    /** Tiles any member has stood on, one mask per floor. The fog is drawn from it. */
    visited: Record<string, string>;
    /** The chests the party has opened, each "<floor>:<tile>". Every member's map shows them open. */
    chests: string[];
    you: {
        slug: string; floor: number; x: number; y: number; stepVersion: number;
        /** Health carried between boss fights; null until the first fight (full health). */
        hp: number | null;
        fightRunId: string | null;
        knockedOutUntil: number | null;
        /** The mob that has caught this member, and its fight once started. */
        mobId: string | null;
        mobFight: { kind: CatacombsMobKind; id: string } | null;
        mobKills: number;
        points: number;
        /** Hollow Shards the closed run paid this member; null until it has. */
        paid: number | null;
        /** Hollow Shards the weekly cap kept back from that payout; 0 when it cut nothing. */
        withheld: number;
        /** The Keepers ("<floor>:<tile>") that have healed this member, so each is drawn as spent. */
        healed: string[];
        /** Chakra this member has spent healing between fights (a Healer only). */
        healChakraSpent: number;
        /** What this member's boss kills added to the clan's objective in the run; null when nothing. */
        clanCredit: { objective: string; points: number } | null;
    } | null;
    /**
     * The mobs still alive. One with a `tile` has caught somebody and stands
     * there; the others walk `path` by the clock (catacombsMobTile, from `startedAt`).
     */
    mobs: Array<CatacombsMobSpec & {
        tile: number | null; by: string | null; joined: string[]; fighting: boolean;
        /** Set while it chases a member on its floor: it runs from `tile` (left at `at`) toward them. */
        chase: { slug: string; tile: number; at: number } | null;
        /** Set while it walks back to its road after a chase: from `tile`, since `at`. */
        back: { tile: number; at: number } | null;
    }>;
    /** Every boss of the run, for the whole party: its floor, where it stands, whether it is dead, and any call or fight. */
    bosses: Record<string, {
        bossId: string; name: string; floor: number; tile: number; defeated: boolean;
        call: { by: string; closesAt: number; joined: string[]; fightRunId: string | null } | null;
    }>;
};

export async function catacombsRunView(run: CatacombsRun, viewer: string, deps: CatacombsDeps = {}): Promise<CatacombsRunView> {
    const { kv, now } = catacombsDepsOf(deps);
    const rows = await Promise.all(run.members.map((member) => kv.get<CatacombsMemberRow>(catacombsMemberKey(run.id, member.slug))));
    const visited: Record<string, string> = {};
    for (const [key, floor] of Object.entries(run.floors)) {
        const merged = catacombsMergeVisited(rows.map((row) => row?.visited[key]), floor.width * floor.height);
        if (merged.includes('1')) visited[key] = merged;
    }
    const mine = rows.find((row) => row?.slug === viewer) ?? null;
    const time = now();
    /** A mob still on its walk home after a chase (null once it is back on its road). */
    const backOf = (mob: CatacombsMobSpec, state: CatacombsMobState | undefined) => {
        const floor = run.floors[String(mob.floor)];
        if (!state?.back || state.by || !floor) return null;
        return catacombsReturnTile(mob, floor.walkable, floor.width, state.back, run.startedAt, time) === null ? null : state.back;
    };
    return {
        id: run.id,
        seed: run.seed,
        floorDepth: run.floorDepth,
        startedAt: run.startedAt,
        endsAt: run.endsAt,
        now: time,
        status: catacombsRunLive(run, time) ? 'active' : 'settled',
        cleared: run.settleReason === 'cleared',
        members: run.members.map((member, index) => {
            const row = rows[index];
            return { ...member, floor: row?.floor ?? 1, x: row?.x ?? 0, y: row?.y ?? 0, left: !row || !!row.leftAt, points: row?.points ?? 0, hp: row?.hp ?? null };
        }),
        visited,
        chests: Object.keys(run.chests ?? {}),
        you: mine ? {
            slug: mine.slug, floor: mine.floor, x: mine.x, y: mine.y, stepVersion: mine.stepVersion,
            hp: mine.hp ?? null, fightRunId: mine.fightRunId ?? null,
            knockedOutUntil: (mine.knockedOutUntil ?? 0) > time ? mine.knockedOutUntil! : null,
            mobId: mine.mobId ?? null,
            mobFight: mine.mobId && run.mobs?.state[mine.mobId]?.fight
                ? { kind: run.mobs.state[mine.mobId]!.fight!.kind, id: run.mobs.state[mine.mobId]!.fight!.id } : null,
            mobKills: mine.mobKills ?? 0,
            points: mine.points ?? 0,
            paid: mine.paid ? mine.paid.shards : null,
            withheld: mine.paid?.withheld ?? 0,
            healed: mine.healed ?? [],
            healChakraSpent: mine.healChakraSpent ?? 0,
            clanCredit: mine.clanCredit ?? null,
        } : null,
        mobs: !run.mobs ? [] : Object.values(run.mobs.specs).flat().filter((mob) => !catacombsMobDead(run.mobs!.state[mob.id], time)).map((mob) => {
            const state = run.mobs!.state[mob.id];
            const target = catacombsMobChasing(state, time) ? rows.find((row) => row?.slug === state!.chase!.slug) : null;
            // A chase ends when its target leaves the floor, is caught by something else or is knocked out.
            const chase = target && target.floor === mob.floor && !target.leftAt && !catacombsMemberHeld(target, time) ? state!.chase! : null;
            return { ...mob, tile: state?.by ? state.tile ?? null : null, by: state?.by ?? null, joined: state?.by ? state.joined ?? [state.by] : [],
                fighting: !!state?.by && !!state.fight, chase, back: backOf(mob, state) };
        }),
        bosses: Object.fromEntries(Object.entries(run.bosses ?? {}).map(([key, boss]) => [key, {
            bossId: boss.bossId, name: boss.name ?? 'The boss', floor: catacombsBossFloorOf(key, boss), tile: boss.tile, defeated: !!boss.defeatedAt,
            call: boss.call ? { by: boss.call.by, closesAt: boss.call.closesAt, joined: boss.call.joined, fightRunId: boss.call.fightRunId ?? null } : null,
        }])),
    };
}
