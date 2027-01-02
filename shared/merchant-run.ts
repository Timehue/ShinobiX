/*
 * The merchant run: a world event.
 *
 * A merchant walks the roads from a sector beside Central to a village's own
 * gate, stopping in each sector for a few minutes. That village is told to
 * guard him and a different village is told to rob him.
 *
 *   Guards   board his cart (owner ruling 2026-12-23: defenders ride in the
 *            cart). Riders choose his next road, send a scout ahead, push him
 *            on faster, and deal with bandits waiting on the road.
 *   Raiders  attack the cart. Each attack is matched, at random, with one
 *            defender who is free: a rider, or one of his two caravan guards.
 *            A beaten defender is off the cart and spills cargo. When no
 *            defender is left, the cart falls and the run is over.
 *
 * The cart waits while anyone aboard is fighting. Guards are paid by the cargo
 * that arrives, raiders for every fight they win. A player beaten in a sector
 * is out until the cart moves on. Every other day two merchants walk, one
 * after the other, and the villages take turns.
 *
 * This file is the rules: pure, no storage and no clock of its own, safe to
 * import on the client. api/_merchant-run.ts holds the row, checks who is
 * really standing where, and pays.
 */
import { cartRollOutMs } from './merchant-road';
import { schematicDropTier, schematicItemId } from './schematic-roll.js';
import { SECTOR_ROAD_PAIRS } from './sector-links.js';
import { CASTLE_SECTORS, CINDERHOLD_SECTORS, VILLAGE_OUTSKIRTS, isPlayableWildSector } from './sector-geo.js';

export const MERCHANT_HOP_MS = 4 * 60_000;
export const MERCHANT_MIN_HOP_MS = 20_000;
export const MERCHANT_MAX_HOP_MS = 15 * 60_000;
/** The most roads between where he sets out and the gate he is bound for. */
export const MERCHANT_ROUTE_HOPS = 6;
export const MERCHANT_START_CARGO = 100;
/** The most cargo raiders can take in one sector, however many of them come. */
export const MERCHANT_SECTOR_EXPOSED = 25;
export const MERCHANT_NPC_GUARDS = 2;
export const MERCHANT_GUARD_WIN_TAKE = 6;
export const MERCHANT_DUEL_TAKE = 10;
/** The most players who can ride the cart at once. */
export const MERCHANT_CART_SEATS = 6;
/**
 * How long a rider picked for an attack is held for it. The server renews the
 * hold while that rider is in a fight, and lets them go if no fight ever began.
 */
export const MERCHANT_MATCH_HOLD_MS = 100_000;
/** The longest fights aboard can keep the cart in one sector past its time to leave. */
export const MERCHANT_HALT_MAX_MS = 6 * 60_000;
export const MERCHANT_BANDIT_LOSS = 15;
export const MERCHANT_PAYOFF_COST = 6;
export const MERCHANT_PUSH_COST = 5;
export const MERCHANT_BANDIT_FUSE_MS = 90_000;
export const MERCHANT_SCOUT_AWAY_MS = 45_000;
/** How long a started fight counts as "tying someone up" if no result ever arrives. */
export const MERCHANT_ENGAGE_MS = 3 * 60_000;
export const MERCHANT_MAX_DETOURS = 2;
/** A guard who has not been seen beside the merchant for this long has left. */
export const MERCHANT_GUARD_SEEN_MS = 60_000;
/** Guard points needed to share in the delivery. A full stop on watch is one. */
export const MERCHANT_GUARD_MIN_SCORE = 2;

// The rewards (owner ruling 2026-12-23). Defenders are paid once, when he
// reaches the gate, by the share of the cargo that arrived: Ryō, Bone Charms, a
// random assortment of resources, and a basic schematic for their level.
// Attackers are paid for every fight they win, a smaller bundle each time:
// Ryō, a Bone Charm and resources. THE AMOUNTS BELOW ARE PLACEHOLDERS.
/** Bone Charms for a defender when every bit of cargo arrives. */
export const MERCHANT_GUARD_CHARMS = 4;
/** Resource draws for a defender when every bit of cargo arrives. */
export const MERCHANT_GUARD_RESOURCE_DRAWS = 8;
/** A defender's Ryō for a whole delivery, in daily-login purses for their level (owner ruling 2026-12-25). The sealed messenger pays from it too. */
export const MERCHANT_RYO_LOGIN_PURSES = 1.5;
/** An attacker's Ryō for one win, as a share of the defenders' full Ryō. */
export const MERCHANT_RAID_WIN_RYO_SHARE = 0.12;
export const MERCHANT_RAID_WIN_CHARMS = 1;
export const MERCHANT_RAID_WIN_RESOURCE_DRAWS = 2;
/**
 * A ceiling on the wins one attacker is paid for in a run, so a fault can never
 * pay without end. It is every caravan guard on the longest road, so in play
 * every win pays.
 */
export const MERCHANT_RAID_WIN_CAP = MERCHANT_ROUTE_HOPS * MERCHANT_NPC_GUARDS;
/**
 * What one resource draw can be: the everyday gathering goods, two at a time,
 * and now and then a single regional trace (about one draw in six, close to the
 * trace chance of a gathering find).
 */
export const MERCHANT_RESOURCE_POOL: ReadonlyArray<readonly [itemId: string, name: string, weight: number, units: number]> = [
    ['gather-field-herb', 'Field Herb', 6, 2], ['gather-binding-fiber', 'Binding Fiber', 6, 2], ['gather-iron-sand', 'Iron Sand', 6, 2], ['gather-river-fish', 'River Fish', 6, 2],
    ['gather-heartwood-bark', 'Heartwood Bark', 1, 1], ['gather-shadow-thread', 'Shadow Thread', 1, 1], ['gather-rime-crystal', 'Rime Crystal', 1, 1],
    ['gather-ember-ore', 'Ember Ore', 1, 1], ['gather-stormglass-shard', 'Stormglass Shard', 1, 1],
];

// The calendar (owner ruling 2026-12-23): every other day two merchants walk,
// one after the other and never at once, so all four villages play that day.
// The hours are the owner's too (2026-12-24): 01:00 and 02:00 UTC.
export const MERCHANT_EVERY_DAYS = 2;
export const MERCHANT_RUNS_PER_DAY = 2;
export const MERCHANT_START_HOUR_UTC = 1;
/**
 * How long after the day's first merchant the second sets out. The longest road
 * (six roads and two detours at four minutes a stop) takes 32 minutes, so the
 * first is home well before the second leaves.
 */
export const MERCHANT_STAGGER_MS = 3_600_000;
/**
 * Nothing ticks, so the first player seen after the hour sets him off. If
 * nobody is seen this long after the hour, that run is skipped. Shorter than
 * the life of the run's row, which is what remembers a run already started.
 */
export const MERCHANT_START_WINDOW_MS = 4 * 3_600_000;

export const MERCHANT_VILLAGES: readonly string[] = Object.keys(VILLAGE_OUTSKIRTS);

export type MerchantSide = 'guard' | 'raid';
/** The two computer-run foes: his caravan guards (raiders fight them) and road bandits (guards fight them). */
export type MerchantFoe = 'guard' | 'bandits';
export type MerchantBandits = 'none' | 'waiting' | 'beaten' | 'paid' | 'struck';
export type MerchantStatus = 'travelling' | 'arrived' | 'robbed' | 'stopped';

/** What is true of the sector he is standing in now. Replaced at every hop. */
export type MerchantStop = {
    leaveAt: number;
    /** Fights aboard can hold the cart here no later than this. */
    haltBy: number;
    /** Caravan guards still standing. They are not replaced: this carries from stop to stop. */
    npcGuards: number;
    exposed: number;
    bandits: MerchantBandits;
    banditsUntil: number;
    engaged: Record<string, { foe: MerchantFoe; until: number }>;
    /** Riders picked to answer an attack, by rider: who attacked, and how long the pick holds. */
    duels: Record<string, { by: string; until: number }>;
    out: string[];
    pushed: boolean;
};

export type MerchantScout = { hop: number; by: string; roads: Array<{ sector: number; bandits: boolean; raiders: number }> };

export type MerchantRun = {
    version: 1;
    id: string;
    /** Server-only seed for everything the player must work out. Never in a view, a source id or a reply. */
    key?: string;
    status: MerchantStatus;
    guardVillage: string;
    raidVillage: string;
    destination: number;
    /** Sectors entered, oldest first; the last is where he is. `times` is when he entered each. */
    path: number[];
    times: number[];
    hopMs: number;
    next: number;
    nextBy: string | null;
    detours: number;
    cargo: number;
    stop: MerchantStop;
    guards: Record<string, { seenAt: number; awayUntil: number }>;
    score: Record<string, number>;
    taken: Record<string, number>;
    /** Fights each attacker has won: a caravan guard beaten, or a player beaten off the watch. */
    wins: Record<string, number>;
    /** The newest calendar run this row accounts for, so the calendar never starts one twice. Null before any. */
    slot: number | null;
    scout: MerchantScout | null;
    proofs: string[];
    log: Array<{ at: number; text: string }>;
    /** What each player was handed once the run was over (all zero for one who earned nothing). */
    paid: Record<string, MerchantPaid>;
    startedAt: number;
    endedAt: number | null;
};

export type MerchantResult = { ok: true; run: MerchantRun } | { ok: false; error: string };

// ─── the roads ──────────────────────────────────────────────────────────────

/** He keeps to open wild land: not Cinderhold's home, not the castle city, not a screen. */
export function merchantWalks(sector: number): boolean {
    return isPlayableWildSector(sector) && !CINDERHOLD_SECTORS.includes(sector) && !CASTLE_SECTORS.includes(sector);
}

const NEIGHBOURS: ReadonlyMap<number, readonly number[]> = (() => {
    const map = new Map<number, number[]>();
    for (const [a, b] of SECTOR_ROAD_PAIRS) {
        if (!merchantWalks(a) || !merchantWalks(b)) continue;
        map.set(a, [...(map.get(a) ?? []), b]);
        map.set(b, [...(map.get(b) ?? []), a]);
    }
    for (const [sector, list] of map) map.set(sector, [...new Set(list)].sort((x, y) => x - y));
    return map;
})();

export const merchantNeighbours = (sector: number): readonly number[] => NEIGHBOURS.get(sector) ?? [];

const DISTANCES = new Map<number, ReadonlyMap<number, number>>();
function distancesTo(target: number): ReadonlyMap<number, number> {
    const known = DISTANCES.get(target);
    if (known) return known;
    const found = new Map<number, number>([[target, 0]]);
    const queue = [target];
    for (let i = 0; i < queue.length; i += 1) {
        for (const next of merchantNeighbours(queue[i]!)) {
            if (found.has(next)) continue;
            found.set(next, found.get(queue[i]!)! + 1);
            queue.push(next);
        }
    }
    DISTANCES.set(target, found);
    return found;
}

/** Roads between two sectors, or Infinity when no road joins them. */
export const merchantDistance = (from: number, to: number): number => distancesTo(to).get(from) ?? Infinity;

export function merchantHash(text: string): number {
    let hash = 2166136261;
    for (let i = 0; i < text.length; i += 1) {
        hash ^= text.charCodeAt(i);
        hash = Math.imul(hash, 16777619);
    }
    return hash >>> 0;
}

/** The open sectors with a road into the castle city at the middle of the map: where a run sets out from. */
export const MERCHANT_STARTS: readonly number[] = (() => {
    const found = new Set<number>();
    for (const [a, b] of SECTOR_ROAD_PAIRS) {
        if (CASTLE_SECTORS.includes(a) && merchantWalks(b)) found.add(b);
        if (CASTLE_SECTORS.includes(b) && merchantWalks(a)) found.add(a);
    }
    return [...found].sort((x, y) => x - y);
})();

/**
 * Where a run starts and ends. He sets out from a sector beside Central and
 * walks to the guarding village's own gate. The start is one of the sectors
 * nearest that gate (or one road further), so a run is three to six roads.
 */
export function planMerchantRoute(guardVillage: string, raidVillage: string, seed: number): { origin: number; destination: number } | null {
    const destination = VILLAGE_OUTSKIRTS[guardVillage];
    const raidGate = VILLAGE_OUTSKIRTS[raidVillage];
    if (!destination || !raidGate || destination === raidGate) return null;
    const starts = MERCHANT_STARTS.map((sector) => ({ sector, roads: merchantDistance(sector, destination) }))
        .filter((start) => start.roads >= 2 && start.roads <= MERCHANT_ROUTE_HOPS);
    if (!starts.length) return null;
    const nearest = Math.min(...starts.map((start) => start.roads));
    const close = starts.filter((start) => start.roads <= nearest + 1);
    return { origin: close[seed % close.length]!.sector, destination };
}

/** Whether bandits wait on the road from `from` to `to` on this hop. Fixed for the run, so a scout's word holds. */
export function merchantBanditsWait(id: string, hop: number, from: number, to: number): boolean {
    return merchantHash(`${id}:${hop}:${from}>${to}`) % 100 < 50;
}

export const merchantSector = (run: MerchantRun): number => run.path[run.path.length - 1]!;
export const merchantHop = (run: MerchantRun): number => run.path.length - 1;

export type MerchantRoad = { sector: number; kind: 'direct' | 'detour'; bandits: boolean };

/** The roads he can take next: every one that gets him closer, and a sideways one while detours remain. */
export function merchantRoads(run: MerchantRun): MerchantRoad[] {
    const here = merchantSector(run);
    const came = run.path[run.path.length - 2] ?? -1;
    const left = merchantDistance(here, run.destination);
    const roads: MerchantRoad[] = [];
    for (const sector of merchantNeighbours(here)) {
        if (sector === came) continue;
        const d = merchantDistance(sector, run.destination);
        const kind = d < left ? 'direct' : d === left && run.detours < MERCHANT_MAX_DETOURS ? 'detour' : null;
        if (kind) roads.push({ sector, kind, bandits: merchantBanditsWait(run.key ?? run.id, merchantHop(run) + 1, here, sector) });
    }
    return roads.sort((a, b) => (a.kind === b.kind ? a.sector - b.sector : a.kind === 'direct' ? -1 : 1));
}

// ─── the run ────────────────────────────────────────────────────────────────

const clampHop = (ms: unknown): number => {
    const value = Math.floor(Number(ms));
    return Number.isFinite(value) && value > 0 ? Math.min(MERCHANT_MAX_HOP_MS, Math.max(MERCHANT_MIN_HOP_MS, value)) : MERCHANT_HOP_MS;
};

function freshStop(enteredAt: number, hopMs: number, bandits: boolean, npcGuards: number): MerchantStop {
    return {
        leaveAt: enteredAt + hopMs, haltBy: enteredAt + hopMs + MERCHANT_HALT_MAX_MS, npcGuards, exposed: MERCHANT_SECTOR_EXPOSED,
        bandits: bandits ? 'waiting' : 'none', banditsUntil: enteredAt + Math.min(MERCHANT_BANDIT_FUSE_MS, Math.floor(hopMs / 2)),
        engaged: {}, duels: {}, out: [], pushed: false,
    };
}

const say = (run: MerchantRun, at: number, text: string): void => { run.log = [...run.log, { at, text }].slice(-12); };
const copy = (run: MerchantRun): MerchantRun => structuredClone(run);

export function newMerchantRun(input: { id: string; guardVillage: string; raidVillage: string; now: number; hopMs?: unknown; caravanGuards?: unknown; slot?: number | null; key?: string }): MerchantRun | null {
    const route = planMerchantRoute(input.guardVillage, input.raidVillage, merchantHash(input.id));
    if (!route) return null;
    const hopMs = clampHop(input.hopMs);
    const riding = Math.floor(Number(input.caravanGuards ?? MERCHANT_NPC_GUARDS));
    const npcGuards = Number.isFinite(riding) ? Math.min(MERCHANT_NPC_GUARDS, Math.max(0, riding)) : MERCHANT_NPC_GUARDS;
    const run: MerchantRun = {
        version: 1, id: input.id, ...(input.key ? { key: input.key } : {}), status: 'travelling', guardVillage: input.guardVillage, raidVillage: input.raidVillage,
        destination: route.destination, path: [route.origin], times: [input.now], hopMs, next: route.origin, nextBy: null, detours: 0,
        cargo: MERCHANT_START_CARGO, stop: freshStop(input.now, hopMs, false, npcGuards), guards: {}, score: {}, taken: {}, wins: {}, slot: input.slot ?? null, scout: null,
        proofs: [], log: [], paid: {}, startedAt: input.now, endedAt: null,
    };
    run.next = merchantRoads(run)[0]!.sector;
    say(run, input.now, `The merchant sets out for the gate of ${input.guardVillage}.`);
    return run;
}

function lose(run: MerchantRun, amount: number, at: number): number {
    const lost = Math.max(0, Math.min(amount, run.cargo));
    run.cargo -= lost;
    if (run.cargo <= 0 && run.status === 'travelling') {
        run.status = 'robbed';
        run.endedAt = at;
        say(run, at, 'The last of the cargo is gone. The merchant turns back.');
    }
    return lost;
}

function take(run: MerchantRun, slug: string, amount: number, at: number): number {
    const taken = lose(run, Math.min(amount, run.stop.exposed), at);
    run.stop.exposed -= taken;
    if (taken) run.taken[slug] = (run.taken[slug] ?? 0) + taken;
    return taken;
}

const fighting = (run: MerchantRun, foe: MerchantFoe, now: number, except = ''): number =>
    Object.entries(run.stop.engaged).filter(([slug, fight]) => slug !== except && fight.foe === foe && fight.until > now).length;

/** Caravan guards not beaten and not already in a fight. */
export const merchantFreeNpcGuards = (run: MerchantRun, now: number): number => Math.max(0, run.stop.npcGuards - fighting(run, 'guard', now));

/** When the last fight aboard is due to be over, or 0 when nobody aboard is fighting. */
const heldUntil = (run: MerchantRun): number =>
    Math.max(0, ...Object.values(run.stop.engaged).map((fight) => fight.until), ...Object.values(run.stop.duels).map((duel) => duel.until));

/** A fight aboard is over: a cart that was only waiting for it may leave from now. */
function released(run: MerchantRun, now: number): void {
    if (run.status === 'travelling' && now > run.stop.leaveAt) run.stop.leaveAt = Math.min(now, run.stop.haltBy);
}

/** The players riding the cart: boarded, seen lately, and not beaten here. */
export function merchantAboard(run: MerchantRun, now: number): string[] {
    return Object.entries(run.guards).filter(([slug, guard]) => guard.seenAt >= now - MERCHANT_GUARD_SEEN_MS && !run.stop.out.includes(slug)).map(([slug]) => slug);
}

/** Whether any defender is left: a caravan guard standing, or a rider. */
export const merchantDefended = (run: MerchantRun, now: number): boolean => run.stop.npcGuards > 0 || merchantAboard(run, now).length > 0;

/** With no defender left the cart falls: the raiders take what is on it and the run is over. */
function fallIfEmpty(run: MerchantRun, now: number): void {
    if (run.status !== 'travelling' || merchantDefended(run, now)) return;
    run.cargo = 0;
    run.status = 'robbed';
    run.endedAt = now;
    say(run, now, 'No defender is left on the cart. The raiders take it.');
}

function settleBandits(run: MerchantRun, at: number): void {
    if (run.status !== 'travelling' || run.stop.bandits !== 'waiting') return;
    const held = Math.max(0, ...Object.values(run.stop.engaged).filter((fight) => fight.foe === 'bandits').map((fight) => fight.until));
    if (at < Math.max(run.stop.banditsUntil, held)) return;
    run.stop.bandits = 'struck';
    const lost = lose(run, MERCHANT_BANDIT_LOSS, at);
    if (lost && run.status === 'travelling') say(run, at, `Bandits hit the wagon and took ${lost} cargo.`);
}

function hop(run: MerchantRun, at: number): void {
    // Bandits nobody dealt with strike as he leaves.
    if (run.stop.bandits === 'waiting') {
        run.stop.bandits = 'struck';
        const lost = lose(run, MERCHANT_BANDIT_LOSS, at);
        if (lost && run.status === 'travelling') say(run, at, `Bandits hit the wagon and took ${lost} cargo.`);
        if (run.status !== 'travelling') return;
    }
    // Riders still aboard are credited for the stop and ride on with the cart; the rest have left.
    // The cart carries them (their own game moves them to the next sector when it sees the cart
    // go), so each has a full minute from this moment to be seen there.
    const kept: MerchantRun['guards'] = {};
    for (const [slug, guard] of Object.entries(run.guards)) {
        if (guard.seenAt < at - MERCHANT_GUARD_SEEN_MS) continue;
        kept[slug] = { seenAt: at, awayUntil: 0 };
        run.score[slug] = (run.score[slug] ?? 0) + 1;
    }
    run.guards = kept;
    const road = merchantRoads(run).find((entry) => entry.sector === run.next) ?? merchantRoads(run)[0]!;
    if (road.kind === 'detour') run.detours += 1;
    run.path.push(road.sector);
    run.times.push(at);
    run.scout = null;
    run.nextBy = null;
    if (road.sector === run.destination) {
        run.status = 'arrived';
        run.endedAt = at;
        run.next = road.sector;
        say(run, at, `The merchant reaches the gate with ${run.cargo} cargo.`);
        return;
    }
    run.stop = freshStop(at, run.hopMs, road.bandits, run.stop.npcGuards);
    run.next = merchantRoads(run)[0]!.sector;
    say(run, at, road.bandits ? `The merchant enters sector ${road.sector}. Bandits are waiting on the road.` : `The merchant enters sector ${road.sector}.`);
}

/** Bring a run up to `now`: bandit strikes that came due and every hop that should have happened. */
export function advanceMerchantRun(input: MerchantRun, now: number): { run: MerchantRun; changed: boolean } {
    if (input.status !== 'travelling') return { run: input, changed: false };
    const run = copy(input);
    const before = JSON.stringify(input);
    for (let guard = 0; guard < 64 && run.status === 'travelling'; guard += 1) {
        settleBandits(run, Math.min(now, run.stop.leaveAt));
        if (run.status !== 'travelling') break;
        // The cart waits while anyone aboard is fighting, up to the stop's limit.
        const leave = Math.max(run.stop.leaveAt, Math.min(heldUntil(run), run.stop.haltBy));
        if (now < leave) break;
        hop(run, leave);
    }
    return JSON.stringify(run) === before ? { run: input, changed: false } : { run, changed: true };
}

// ─── what players do ────────────────────────────────────────────────────────

const refuse = (error: string): MerchantResult => ({ ok: false, error });
const moving = (run: MerchantRun): string | null => (run.status === 'travelling' ? null : 'This merchant run is over.');
const beaten = (run: MerchantRun, slug: string): boolean => run.stop.out.includes(slug);
const OUT = 'You were beaten here. You are out until the merchant moves on.';

/** Whether this guard is on watch right now: standing, seen lately, and not away scouting. */
export function merchantOnWatch(run: MerchantRun, slug: string, now: number): boolean {
    const guard = run.guards[slug];
    return !!guard && guard.awayUntil <= now && guard.seenAt >= now - MERCHANT_GUARD_SEEN_MS && !beaten(run, slug);
}

export function merchantStandGuard(input: MerchantRun, slug: string, now: number): MerchantResult {
    const over = moving(input);
    if (over) return refuse(over);
    if (beaten(input, slug)) return refuse(OUT);
    if (!input.guards[slug] && merchantAboard(input, now).length >= MERCHANT_CART_SEATS) return refuse('The cart is full.');
    const run = copy(input);
    run.guards[slug] = { seenAt: now, awayUntil: run.guards[slug]?.awayUntil ?? 0 };
    return { ok: true, run };
}

export function merchantLeaveGuard(input: MerchantRun, slug: string): MerchantResult {
    if (!input.guards[slug]) return { ok: true, run: input };
    const run = copy(input);
    delete run.guards[slug];
    return { ok: true, run };
}

/** A guard's client was seen beside the merchant. Returns the same run when nothing needs writing. */
export function merchantSeen(input: MerchantRun, slug: string, now: number): MerchantRun {
    const guard = input.guards[slug];
    if (!guard || input.status !== 'travelling' || now - guard.seenAt < 15_000) return input;
    const run = copy(input);
    run.guards[slug] = { ...guard, seenAt: now };
    return run;
}

function standing(run: MerchantRun, slug: string): string | null {
    return moving(run) ?? (beaten(run, slug) ? OUT : run.guards[slug] ? null : 'Board the cart first.');
}

export function merchantChooseRoad(input: MerchantRun, slug: string, sector: number, now: number): MerchantResult {
    const blocked = standing(input, slug);
    if (blocked) return refuse(blocked);
    if (!merchantRoads(input).some((road) => road.sector === sector)) return refuse('The merchant cannot take that road from here.');
    if (now > input.stop.leaveAt - cartRollOutMs(input.hopMs)) return refuse('The cart is already rolling down its road.');
    const run = copy(input);
    run.next = sector;
    run.nextBy = slug;
    return { ok: true, run };
}

/** Send this guard down the roads ahead. They are off watch while they are gone. `raiders` counts the other village's players per sector. */
export function merchantScoutAhead(input: MerchantRun, slug: string, now: number, raiders: Readonly<Record<number, number>>): MerchantResult {
    const blocked = standing(input, slug);
    if (blocked) return refuse(blocked);
    if (input.scout?.hop === merchantHop(input)) return refuse('The roads ahead have already been scouted from here.');
    const run = copy(input);
    run.scout = { hop: merchantHop(run), by: slug, roads: merchantRoads(run).map((road) => ({ sector: road.sector, bandits: road.bandits, raiders: Math.max(0, Math.floor(raiders[road.sector] ?? 0)) })) };
    run.guards[slug] = { seenAt: now, awayUntil: now + MERCHANT_SCOUT_AWAY_MS };
    return { ok: true, run };
}

/** Hurry him on: the rest of this stop is halved, and the rough pace costs cargo. Once a stop. */
export function merchantPushOn(input: MerchantRun, slug: string, now: number): MerchantResult {
    const blocked = standing(input, slug);
    if (blocked) return refuse(blocked);
    if (input.stop.pushed) return refuse('The merchant is already hurrying.');
    // Too late to gain anything: no cargo is taken for it.
    if (input.stop.leaveAt - now <= cartRollOutMs(input.hopMs)) return refuse('The cart is already leaving.');
    if (input.cargo <= MERCHANT_PUSH_COST) return refuse('There is too little cargo left to risk a rough pace.');
    const run = copy(input);
    run.stop.pushed = true;
    // Never so soon that he could not roll to the edge of the sector first.
    run.stop.leaveAt = Math.min(run.stop.leaveAt, Math.ceil(now + Math.max(cartRollOutMs(run.hopMs), (run.stop.leaveAt - now) / 2)));
    lose(run, MERCHANT_PUSH_COST, now);
    say(run, now, `The guards hurry the merchant on. ${MERCHANT_PUSH_COST} cargo is shaken loose.`);
    return { ok: true, run };
}

export function merchantPayOff(input: MerchantRun, slug: string, now: number): MerchantResult {
    const blocked = standing(input, slug);
    if (blocked) return refuse(blocked);
    if (input.stop.bandits !== 'waiting') return refuse('No bandits are waiting here.');
    if (fighting(input, 'bandits', now)) return refuse('A guard is already fighting the bandits.');
    const run = copy(input);
    run.stop.bandits = 'paid';
    const lost = lose(run, MERCHANT_PAYOFF_COST, now);
    if (run.status === 'travelling') say(run, now, `The guards pay the bandits ${lost} cargo to stand aside.`);
    return { ok: true, run };
}

export const merchantFightSource = (id: string, hop: number, foe: MerchantFoe): string => `mrun-${id}:${hop}:${foe}`;

export function parseMerchantFightSource(sourceId: string): { id: string; hop: number; foe: MerchantFoe } | null {
    const match = /^mrun-([a-z0-9]{6,32}):(\d{1,2}):(guard|bandits)$/.exec(sourceId);
    return match ? { id: match[1]!, hop: Number(match[2]), foe: match[3] as MerchantFoe } : null;
}

/** Whether `side` may start a fight with this foe now, and the reason when not. */
export function merchantFightCheck(run: MerchantRun, slug: string, side: MerchantSide, foe: MerchantFoe, now: number): string | null {
    const over = moving(run);
    if (over) return over;
    if (beaten(run, slug)) return OUT;
    if (foe === 'guard') {
        if (side !== 'raid') return 'Those are your own caravan guards.';
        // A fighter resuming their own fight is not blocked by it.
        return run.stop.npcGuards - fighting(run, 'guard', now, slug) > 0 ? null : 'Both caravan guards are already fighting or beaten.';
    }
    if (side !== 'guard') return 'The bandits are not your fight.';
    if (!run.guards[slug]) return 'Board the cart first.';
    if (run.stop.bandits !== 'waiting') return 'No bandits are waiting here.';
    return fighting(run, 'bandits', now, slug) ? 'A guard is already fighting the bandits.' : null;
}

/** A fight has started: its fighter ties up the foe until a result arrives or the hold runs out. */
export function merchantFightStarted(input: MerchantRun, slug: string, side: MerchantSide, foe: MerchantFoe, now: number): MerchantResult {
    const blocked = merchantFightCheck(input, slug, side, foe, now);
    if (blocked) return refuse(blocked);
    const run = copy(input);
    run.stop.engaged[slug] = { foe, until: now + MERCHANT_ENGAGE_MS };
    return { ok: true, run };
}

/** A fight the server settled. A result from an earlier stop changes nothing. */
export function merchantFightSettled(input: MerchantRun, slug: string, hopIndex: number, foe: MerchantFoe, won: boolean, now: number): MerchantRun {
    if (input.status !== 'travelling' || hopIndex !== merchantHop(input)) return input;
    const run = copy(input);
    delete run.stop.engaged[slug];
    if (!won) {
        if (!beaten(run, slug)) run.stop.out.push(slug);
        delete run.guards[slug];
        say(run, now, foe === 'guard' ? 'A caravan guard beats a raider back.' : 'The bandits beat a rider down.');
        released(run, now);
        return run;
    }
    if (foe === 'guard') {
        run.stop.npcGuards = Math.max(0, run.stop.npcGuards - 1);
        run.wins[slug] = (run.wins[slug] ?? 0) + 1;
        const got = take(run, slug, MERCHANT_GUARD_WIN_TAKE, now);
        if (run.status === 'travelling') say(run, now, `A raider beats a caravan guard off the cart. ${got} cargo spills.`);
        fallIfEmpty(run, now);
    } else if (run.stop.bandits === 'waiting') {
        run.stop.bandits = 'beaten';
        run.score[slug] = (run.score[slug] ?? 0) + 3;
        say(run, now, 'A rider drives the bandits off.');
    }
    released(run, now);
    return run;
}

/**
 * A raider attacks the cart and the server has picked who answers: a rider
 * (`defender`), or one of the caravan guards (null, fought as a world fight
 * that merchantFightStarted records). With no defender left at all, the cart
 * falls. `defender` must be a rider who is free; the server checks who is
 * really there and able.
 */
export function merchantAttack(input: MerchantRun, attacker: string, defender: string | null, now: number): MerchantResult {
    const over = moving(input);
    if (over) return refuse(over);
    if (beaten(input, attacker)) return refuse(OUT);
    if (Object.values(input.stop.duels).some((duel) => duel.by === attacker && duel.until > now)) return refuse('You are already matched with a rider. Fight them first.');
    const run = copy(input);
    if (!merchantDefended(run, now)) {
        fallIfEmpty(run, now);
        return { ok: true, run };
    }
    if (defender === null) {
        const blocked = merchantFightCheck(run, attacker, 'raid', 'guard', now);
        return blocked ? refuse(blocked) : { ok: true, run: input };
    }
    if (!merchantOnWatch(run, defender, now) || run.stop.duels[defender] || run.stop.engaged[defender]) return refuse('That rider is not free to fight.');
    run.stop.duels[defender] = { by: attacker, until: now + MERCHANT_MATCH_HOLD_MS };
    return { ok: true, run };
}

/** Keep a matched rider's hold alive while they are still in their fight. Returns the same run when nothing needs writing. */
export function merchantDuelGoing(input: MerchantRun, defender: string, now: number): MerchantRun {
    const duel = input.stop.duels[defender];
    if (!duel || input.status !== 'travelling' || duel.until - now > MERCHANT_MATCH_HOLD_MS / 2) return input;
    const run = copy(input);
    run.stop.duels[defender] = { ...duel, until: now + MERCHANT_MATCH_HOLD_MS };
    return run;
}

/** The hold ran out and no fight ever began, so the attacker never came: the rider is free again and keeps their seat. */
export function merchantMatchLapsed(input: MerchantRun, defender: string, now: number): MerchantRun {
    const duel = input.stop.duels[defender];
    if (!duel || input.status !== 'travelling' || duel.until > now) return input;
    const run = copy(input);
    delete run.stop.duels[defender];
    released(run, now);
    return run;
}

/** A real duel began and the rider never joined it: they fall off the cart. No win is paid for it. */
export function merchantNoShow(input: MerchantRun, defender: string, now: number): MerchantRun {
    if (input.status !== 'travelling' || !input.guards[defender]) return input;
    const run = copy(input);
    delete run.stop.duels[defender];
    delete run.guards[defender];
    if (!beaten(run, defender)) run.stop.out.push(defender);
    say(run, now, 'A rider did not answer an attack and fell off the cart.');
    released(run, now);
    return run;
}

/** A real duel between the two villages, fought in his sector. A raider is paid, and cargo spills, only for beating a rider. */
export function merchantDuelSettled(input: MerchantRun, winner: string, loser: string, winnerSide: MerchantSide, now: number): MerchantRun {
    if (input.status !== 'travelling') return input;
    const run = copy(input);
    if (!beaten(run, loser)) run.stop.out.push(loser);
    delete run.stop.engaged[loser];
    delete run.stop.duels[winner];
    delete run.stop.duels[loser];
    if (winnerSide === 'guard') {
        run.score[winner] = (run.score[winner] ?? 0) + 3;
        say(run, now, 'A rider beats a raider back.');
        released(run, now);
        return run;
    }
    const aboard = !!run.guards[loser];
    delete run.guards[loser];
    // Only a defender counts: beating a villager who was just passing through pays nothing.
    if (aboard) run.wins[winner] = (run.wins[winner] ?? 0) + 1;
    const got = aboard ? take(run, winner, MERCHANT_DUEL_TAKE, now) : 0;
    if (run.status === 'travelling') say(run, now, aboard ? `A raider beats a rider off the cart. ${got} cargo spills.` : 'A raider beats a villager in a duel.');
    if (aboard) fallIfEmpty(run, now);
    released(run, now);
    return run;
}

// ─── pay and the view ───────────────────────────────────────────────────────

/** A defender's share of the full reward, 0 to 1: the cargo that arrived, for one who took part. */
export function merchantGuardShare(run: MerchantRun, slug: string): number {
    if (run.status !== 'arrived' && run.status !== 'robbed') return 0;
    return (run.score[slug] ?? 0) >= MERCHANT_GUARD_MIN_SCORE ? Math.max(0, run.cargo) / MERCHANT_START_CARGO : 0;
}

/** The wins an attacker is paid for. */
export const merchantPaidWins = (run: MerchantRun, slug: string): number => Math.min(MERCHANT_RAID_WIN_CAP, Math.max(0, Math.floor(run.wins[slug] ?? 0)));

/** What a player was handed for a run. Kept on the run so every later read can show it. */
export type MerchantPaid = { ryo: number; boneCharms: number; items: Array<{ itemId: string; name: string; count: number }> };

export type MerchantReward = MerchantPaid & {
    /** Attackers only: the wins this pays for. */
    wins: number;
};

const POOL_WEIGHT = MERCHANT_RESOURCE_POOL.reduce((sum, [, , weight]) => sum + weight, 0);

/** `draws` resources for this player and run. Fixed by the run and the player, so a retried payout hands over the same goods. */
export function merchantResourceDraws(runId: string, slug: string, draws: number): MerchantPaid['items'] {
    const counts = new Map<string, number>();
    for (let draw = 0; draw < draws; draw += 1) {
        let roll = merchantHash(`${runId}:${slug}:goods:${draw}`) % POOL_WEIGHT;
        const [itemId, , , units] = MERCHANT_RESOURCE_POOL.find(([, , weight]) => (roll -= weight) < 0)!;
        counts.set(itemId, (counts.get(itemId) ?? 0) + units);
    }
    return MERCHANT_RESOURCE_POOL.filter(([itemId]) => counts.has(itemId)).map(([itemId, name]) => ({ itemId, name, count: counts.get(itemId)! }));
}

/**
 * The one basic schematic a defender of this level is due: weapon or armor,
 * fixed by the run and the player so a retried payout hands over the same one.
 * The tier follows the rule every schematic drop uses, so it is null under
 * level 30, and armor stops at legendary.
 */
export function merchantSchematic(runId: string, slug: string, level: number): MerchantPaid['items'][number] | null {
    const kind = (merchantHash(`${runId}:${slug}:schematic`) >>> 16) % 2 ? 'armor' : 'weapon';
    const tier = schematicDropTier(level, kind);
    if (!tier) return null;
    const word = (text: string) => text[0].toUpperCase() + text.slice(1);
    return { itemId: schematicItemId(tier, kind), name: `${word(tier)} ${word(kind)} Schematic`, count: 1 };
}

/**
 * What this player stands to earn, for the screen: a defender's delivery as the
 * cargo stands now, or an attacker's pay for one win. Resources come with both,
 * and a defender's schematic is named.
 */
export function merchantStake(run: MerchantRun, side: MerchantSide, fullRyo: number, slug = '', level = 0): { ryo: number; boneCharms: number; items?: MerchantPaid['items'] } {
    if (side === 'raid') return { ryo: Math.max(0, Math.round(fullRyo * MERCHANT_RAID_WIN_RYO_SHARE)), boneCharms: MERCHANT_RAID_WIN_CHARMS };
    const share = Math.max(0, run.cargo) / MERCHANT_START_CARGO;
    const schematic = share > 0 ? merchantSchematic(run.id, slug, level) : null;
    return { ryo: Math.max(0, Math.round(fullRyo * share)), boneCharms: share > 0 ? Math.max(1, Math.round(MERCHANT_GUARD_CHARMS * share)) : 0, ...(schematic ? { items: [schematic] } : {}) };
}

/**
 * What a finished run pays this player. `fullRyo` is the server's Ryō for a
 * defender who brings every bit of cargo home at this level.
 */
export function merchantReward(run: MerchantRun, slug: string, side: MerchantSide, level: number, fullRyo: number): MerchantReward {
    const nothing: MerchantReward = { ryo: 0, boneCharms: 0, items: [], wins: 0 };
    if (run.status !== 'arrived' && run.status !== 'robbed') return nothing;
    if (side === 'guard') {
        const share = merchantGuardShare(run, slug);
        if (share <= 0) return nothing;
        const schematic = merchantSchematic(run.id, slug, level);
        return {
            ryo: Math.max(0, Math.round(fullRyo * share)),
            boneCharms: Math.max(1, Math.round(MERCHANT_GUARD_CHARMS * share)),
            items: [...merchantResourceDraws(run.id, slug, Math.max(1, Math.round(MERCHANT_GUARD_RESOURCE_DRAWS * share))), ...(schematic ? [schematic] : [])],
            wins: 0,
        };
    }
    const wins = merchantPaidWins(run, slug);
    if (!wins) return nothing;
    return {
        ryo: Math.max(0, Math.round(fullRyo * MERCHANT_RAID_WIN_RYO_SHARE * wins)),
        boneCharms: MERCHANT_RAID_WIN_CHARMS * wins,
        items: merchantResourceDraws(run.id, slug, MERCHANT_RAID_WIN_RESOURCE_DRAWS * wins),
        wins,
    };
}

// ─── the calendar ───────────────────────────────────────────────────────────

const DAY_MS = 86_400_000;
const EVENT_MS = MERCHANT_EVERY_DAYS * DAY_MS;
const START_MS = MERCHANT_START_HOUR_UTC * 3_600_000;

/**
 * The order the villages take their turns, as [guards, raids] positions in
 * MERCHANT_VILLAGES, two runs to a merchant day. Each day's two runs use all
 * four villages, so every village plays every merchant day. Over six merchant
 * days all twelve pairings happen once: every village guards three times and
 * raids three times, meets each other village once on each side, is in the
 * earlier run three times and the later run three times, and never guards or
 * raids more than twice running. (Strictly swapping sides every time cannot be
 * done with all twelve pairings: two of the six match-ups would never happen.)
 */
export const MERCHANT_ROTATION: ReadonlyArray<readonly [guards: number, raids: number]> = [
    [0, 1], [2, 3], [1, 3], [2, 0], [3, 0], [1, 2],
    [2, 1], [0, 3], [3, 2], [1, 0], [0, 2], [3, 1],
];

export type MerchantSchedule = { slot: number; at: number; guardVillage: string; raidVillage: string };

/**
 * The run that fills a calendar slot. Slots count up from the epoch,
 * MERCHANT_RUNS_PER_DAY to a merchant day: the day's first at the start hour
 * and each one after it MERCHANT_STAGGER_MS later, so two are never out at once.
 */
export function merchantScheduleFor(slot: number): MerchantSchedule {
    const [guards, raids] = MERCHANT_ROTATION[((slot % MERCHANT_ROTATION.length) + MERCHANT_ROTATION.length) % MERCHANT_ROTATION.length]!;
    const day = Math.floor(slot / MERCHANT_RUNS_PER_DAY);
    const at = day * EVENT_MS + START_MS + (slot - day * MERCHANT_RUNS_PER_DAY) * MERCHANT_STAGGER_MS;
    return { slot, at, guardVillage: MERCHANT_VILLAGES[guards]!, raidVillage: MERCHANT_VILLAGES[raids]! };
}

/** The first slot of the merchant day `now` falls in. */
const daySlot = (now: number) => Math.floor((now - START_MS) / EVENT_MS) * MERCHANT_RUNS_PER_DAY;

/** The calendar runs that may start now, earliest first: their hour has come and their window is still open. */
export function merchantDueRuns(now: number): MerchantSchedule[] {
    const first = daySlot(now);
    return Array.from({ length: MERCHANT_RUNS_PER_DAY }, (_, index) => merchantScheduleFor(first + index)).filter((run) => run.at <= now && now - run.at < MERCHANT_START_WINDOW_MS);
}

/** The next calendar run whose hour has not come yet. With a village, the next one that village plays in. */
export function merchantNextRun(now: number, village?: string): MerchantSchedule {
    const first = daySlot(now);
    const plays = village !== undefined && MERCHANT_VILLAGES.includes(village);
    // Every village plays every merchant day, so the answer is in this day or the next.
    for (let slot = first; slot < first + 2 * MERCHANT_RUNS_PER_DAY; slot += 1) {
        const run = merchantScheduleFor(slot);
        if (run.at > now && (!plays || run.guardVillage === village || run.raidVillage === village)) return run;
    }
    return merchantScheduleFor(first + MERCHANT_RUNS_PER_DAY);
}

export type MerchantRunView = {
    id: string;
    status: MerchantStatus;
    guardVillage: string;
    raidVillage: string;
    side: MerchantSide | null;
    sector: number;
    previous: number | null;
    next: number | null;
    /** Only the guards know where he is going. */
    destination: number | null;
    hopInMs: number;
    /** How long he has been in this sector. */
    hereMs: number;
    cargo: number;
    /** `riders` is the players aboard, of `seats`. `halted`: his time to leave has come and he is waiting for a fight aboard. */
    stop: { npcGuards: number; exposed: number; bandits: MerchantBandits; banditsInMs: number; riders: number; seats: number; halted: boolean };
    /** Guards only: the roads he can take. `bandits` and `raiders` are null until someone scouts. */
    roads: Array<{ sector: number; kind: 'direct' | 'detour'; chosen: boolean; bandits: boolean | null; raiders: number | null }>;
    me: {
        here: boolean; aboard: boolean; /** The cart has just come home and this rider is still to step in with it. */ landing: boolean; out: boolean; awayMs: number; score: number; taken: number; wins: number;
        /** A raider beside the cart who may attack it now. */
        canAttack: boolean;
        /** A rider picked to answer an attack: the fight is on its way to them. */
        matched: boolean;
        /** Riders only: the bandit fight, while bandits wait. */
        fights: Array<{ sourceId: string; foe: MerchantFoe; name: string }>;
    };
    log: string[];
    /** What this player stands to earn (a defender's delivery as the cargo stands, an attacker's one win). Null for a bystander. */
    stake: { ryo: number; boneCharms: number; items?: MerchantPaid['items'] } | null;
    /** Set once the run is over and this player has been paid (all zero when they earned nothing). */
    paid: MerchantPaid | null;
    /** A robbed cart stands where it fell: how far through the sector it was, on which road, and how long ago. */
    wreck: { hereMs: number; hopInMs: number; next: number; agoMs: number } | null;
    now: number;
};

export const MERCHANT_FOE_NAMES: Readonly<Record<MerchantFoe, string>> = { guard: 'Caravan Guard', bandits: 'Road Bandit' };

export function merchantRunView(run: MerchantRun, viewer: { slug: string; side: MerchantSide | null; here: boolean; riders: number; fullRyo?: number; level?: number }, now: number): MerchantRunView {
    const { slug, side } = viewer;
    const live = run.status === 'travelling';
    const scouted = run.scout?.hop === merchantHop(run) ? run.scout : null;
    const fights: MerchantRunView['me']['fights'] = [];
    if (live && side === 'guard' && viewer.here && !merchantFightCheck(run, slug, side, 'bandits', now)) {
        fights.push({ sourceId: merchantFightSource(run.id, merchantHop(run), 'bandits'), foe: 'bandits', name: MERCHANT_FOE_NAMES.bandits });
    }
    return {
        id: run.id, status: run.status, guardVillage: run.guardVillage, raidVillage: run.raidVillage, side,
        sector: merchantSector(run), previous: run.path[run.path.length - 2] ?? null, next: live ? run.next : null,
        destination: side === 'guard' || !live ? run.destination : null,
        hopInMs: live ? Math.max(0, run.stop.leaveAt - now) : 0, hereMs: Math.max(0, now - run.times[run.times.length - 1]!), cargo: run.cargo,
        stop: {
            npcGuards: live ? merchantFreeNpcGuards(run, now) : 0, exposed: live ? run.stop.exposed : 0, bandits: run.stop.bandits,
            banditsInMs: live && run.stop.bandits === 'waiting' ? Math.max(0, run.stop.banditsUntil - now) : 0,
            riders: viewer.riders, seats: MERCHANT_CART_SEATS, halted: live && now >= run.stop.leaveAt,
        },
        roads: live && side === 'guard'
            ? merchantRoads(run).map((road) => {
                const seen = scouted?.roads.find((entry) => entry.sector === road.sector);
                return { sector: road.sector, kind: road.kind, chosen: road.sector === run.next, bandits: seen ? seen.bandits : null, raiders: seen ? seen.raiders : null };
            })
            : [],
        me: {
            here: viewer.here, aboard: !!run.guards[slug], landing: run.status === 'arrived' && !!run.guards[slug] && now - (run.endedAt ?? 0) < MERCHANT_GUARD_SEEN_MS, out: live && beaten(run, slug), awayMs: Math.max(0, (run.guards[slug]?.awayUntil ?? 0) - now),
            score: run.score[slug] ?? 0, taken: run.taken[slug] ?? 0, wins: run.wins[slug] ?? 0,
            canAttack: live && side === 'raid' && viewer.here && !beaten(run, slug),
            matched: live && !!run.stop.duels[slug] && run.stop.duels[slug]!.until > now,
            fights,
        },
        log: run.log.slice(-6).map((line) => line.text),
        stake: live && side ? merchantStake(run, side, viewer.fullRyo ?? 0, slug, viewer.level) : null,
        paid: run.paid[slug] ?? null,
        wreck: run.status === 'robbed' && run.endedAt !== null ? { hereMs: Math.max(0, run.endedAt - run.times[run.times.length - 1]!), hopInMs: Math.max(0, run.stop.leaveAt - run.endedAt), next: run.next, agoMs: Math.max(0, now - run.endedAt) } : null,
        now,
    };
}
