/*
 * The smuggler's run: a Field assignment played alone.
 *
 * A player carries a load of goods on foot from their own village gate to a
 * buyer waiting beside Central. Pay follows the cargo that arrives.
 *
 *   The load     Chosen at the start. A bigger load pays more and is harder to
 *                slip past anyone with.
 *   The road     Chosen at every sector: a road that gets closer, or a longer
 *                way round. A lookout can be paid, in cargo, to say what waits
 *                on each road.
 *   A crossing   Most roads have bandits or a border patrol on them. The player
 *                fights them (a real fight, on their real health), pays them in
 *                cargo, or tries to slip past, which can fail and cost more.
 *
 * The player really walks it: every step is taken in the sector it happens in.
 * This file is the rules: pure, no storage and no clock of its own, safe to
 * import on the client. api/world/_smuggler-run.ts holds each player's row,
 * checks where they really are, and pays.
 */
import { VILLAGE_OUTSKIRTS } from './sector-geo.js';
import { MERCHANT_STARTS, merchantDistance, merchantHash, merchantNeighbours } from './merchant-run.js';

export type SmugglerLoad = 'light' | 'standard' | 'heavy';
export type SmugglerHazard = 'bandits' | 'patrol';
export type SmugglerStatus = 'moving' | 'choosing' | 'crossing' | 'delivered' | 'lost' | 'abandoned';

// EVERY NUMBER BELOW IS A PLACEHOLDER that needs the owner's ruling.
/** What each load carries (pay follows cargo, 100 being one full purse) and the chance, in 100, of slipping past a crossing with it. */
export const SMUGGLER_LOADS: Readonly<Record<SmugglerLoad, { name: string; cargo: number; slip: number }>> = {
    light: { name: 'Light pack', cargo: 60, slip: 75 },
    standard: { name: 'Full pack', cargo: 100, slip: 50 },
    heavy: { name: 'Handcart', cargo: 140, slip: 25 },
};
/** What each kind of crossing costs, in cargo, and how strong its fighters are. */
export const SMUGGLER_HAZARDS: Readonly<Record<SmugglerHazard, { name: string; bribe: number; caught: number; beaten: number; statBonus: number }>> = {
    bandits: { name: 'Road Bandits', bribe: 10, caught: 20, beaten: 30, statBonus: 3 },
    patrol: { name: 'Border Patrol', bribe: 15, caught: 25, beaten: 30, statBonus: 4 },
};
/** In 100: roads with bandits on them, and roads with a patrol. The rest are clear. */
export const SMUGGLER_BANDIT_ODDS = 35;
export const SMUGGLER_PATROL_ODDS = 30;
/** Cargo handed to a lookout to learn what waits on each road out of a sector. */
export const SMUGGLER_SCOUT_COST = 4;
export const SMUGGLER_MAX_DETOURS = 2;
/** Roads between the gate and the buyer. */
export const SMUGGLER_MIN_ROADS = 3;
export const SMUGGLER_MAX_ROADS = 6;
/** The buyer waits this long from the moment the load is taken. */
export const SMUGGLER_TIME_MS = 45 * 60_000;
/** Runs a player can start in one day (UTC). */
export const SMUGGLER_RUNS_PER_DAY = 2;
/** A started fight holds the crossing this long if no result ever arrives. */
export const SMUGGLER_FIGHT_MS = 6 * 60_000;
/** Ryō for 100 cargo delivered, as a share of the day's login purse for the player's level. */
export const SMUGGLER_RYO_SHARE = 0.75; // raised by half, owner ruling 2026-12-25
/** Resource draws for 100 cargo delivered. */
export const SMUGGLER_RESOURCE_DRAWS = 4;

export type SmugglerRun = {
    version: 1;
    id: string;
    /** Server-only seed for everything the player must work out. Never in a view, a source id or a reply. */
    key?: string;
    status: SmugglerStatus;
    load: SmugglerLoad;
    cargo: number;
    origin: number;
    destination: number;
    /** Sectors reached, oldest first. Empty until the load is picked up at the gate. */
    path: number[];
    /** The sector being walked to while `moving`. */
    next: number;
    detours: number;
    /** What is blocking the road in the sector just reached. */
    crossing: { hazard: SmugglerHazard; fightUntil: number } | null;
    /** The hop whose roads a lookout has been paid for, or -1. */
    scoutedHop: number;
    log: string[];
    startedAt: number;
    expiresAt: number;
    endedAt: number | null;
};

export type SmugglerResult = { ok: true; run: SmugglerRun } | { ok: false; error: string };

const refuse = (error: string): SmugglerResult => ({ ok: false, error });
const copy = (run: SmugglerRun): SmugglerRun => structuredClone(run);
const say = (run: SmugglerRun, text: string): void => { run.log = [...run.log, text].slice(-8); };

export const isSmugglerLoad = (value: unknown): value is SmugglerLoad => typeof value === 'string' && Object.hasOwn(SMUGGLER_LOADS, value);
export const smugglerSector = (run: SmugglerRun): number => run.path[run.path.length - 1] ?? run.origin;
export const smugglerHop = (run: SmugglerRun): number => Math.max(0, run.path.length - 1);
export const smugglerLive = (run: SmugglerRun): boolean => run.status === 'moving' || run.status === 'choosing' || run.status === 'crossing';

/** Where a village's run starts and ends: its own gate, and one of the sectors beside Central. */
export function planSmugglerRoute(village: string, seed: number): { origin: number; destination: number } | null {
    const origin = VILLAGE_OUTSKIRTS[village];
    if (!origin) return null;
    const ends = MERCHANT_STARTS.filter((sector) => {
        const roads = merchantDistance(origin, sector);
        return roads >= SMUGGLER_MIN_ROADS && roads <= SMUGGLER_MAX_ROADS;
    });
    return ends.length ? { origin, destination: ends[seed % ends.length]! } : null;
}

/** What waits on the road from `from` to `to` on this hop. Fixed for the run, so a lookout's word holds. */
export function smugglerHazardOn(id: string, hop: number, from: number, to: number): SmugglerHazard | null {
    const roll = merchantHash(`${id}:${hop}:${from}>${to}`) % 100;
    return roll < SMUGGLER_BANDIT_ODDS ? 'bandits' : roll < SMUGGLER_BANDIT_ODDS + SMUGGLER_PATROL_ODDS ? 'patrol' : null;
}

export type SmugglerRoad = { sector: number; kind: 'direct' | 'detour'; hazard: SmugglerHazard | null };

/** The roads out of where the run stands: every one that gets closer, and a sideways one while detours remain. */
export function smugglerRoads(run: SmugglerRun): SmugglerRoad[] {
    const here = smugglerSector(run);
    const came = run.path[run.path.length - 2] ?? -1;
    const left = merchantDistance(here, run.destination);
    const roads: SmugglerRoad[] = [];
    for (const sector of merchantNeighbours(here)) {
        if (sector === came) continue;
        const d = merchantDistance(sector, run.destination);
        const kind = d < left ? 'direct' : d === left && run.detours < SMUGGLER_MAX_DETOURS ? 'detour' : null;
        if (kind) roads.push({ sector, kind, hazard: smugglerHazardOn(run.key ?? run.id, smugglerHop(run) + 1, here, sector) });
    }
    return roads.sort((a, b) => (a.kind === b.kind ? a.sector - b.sector : a.kind === 'direct' ? -1 : 1));
}

export function newSmugglerRun(input: { id: string; village: string; load: SmugglerLoad; now: number; key?: string }): SmugglerRun | null {
    const route = planSmugglerRoute(input.village, merchantHash(input.id));
    if (!route) return null;
    return {
        version: 1, id: input.id, ...(input.key ? { key: input.key } : {}), status: 'moving', load: input.load, cargo: SMUGGLER_LOADS[input.load].cargo,
        origin: route.origin, destination: route.destination, path: [], next: route.origin, detours: 0, crossing: null, scoutedHop: -1,
        log: [`The load is waiting at your gate in sector ${route.origin}. The buyer is in sector ${route.destination}.`],
        startedAt: input.now, expiresAt: input.now + SMUGGLER_TIME_MS, endedAt: null,
    };
}

/** The buyer does not wait for ever: a run past its time is lost. Returns the same run when nothing changed. */
export function smugglerTimedOut(input: SmugglerRun, now: number): SmugglerRun {
    if (!smugglerLive(input) || now < input.expiresAt) return input;
    // A fight still being fought is allowed to finish.
    if (input.crossing && input.crossing.fightUntil > now) return input;
    const run = copy(input);
    run.status = 'lost';
    run.cargo = 0;
    run.crossing = null;
    run.endedAt = now;
    say(run, 'The buyer gave up waiting and left.');
    return run;
}

/** The crossing is dealt with: on to the next road, the buyer, or nothing left to sell. */
function settle(run: SmugglerRun, now: number): void {
    run.crossing = null;
    if (run.cargo <= 0) {
        run.cargo = 0;
        run.status = 'lost';
        run.endedAt = now;
        say(run, 'Nothing is left to sell. The run is over.');
    } else if (smugglerSector(run) === run.destination) {
        run.status = 'delivered';
        run.endedAt = now;
        say(run, `You reach the buyer with ${run.cargo} cargo.`);
    } else {
        run.status = 'choosing';
    }
}

/** The player has walked into the sector they were heading for. */
export function smugglerArrive(input: SmugglerRun, sector: number, now: number): SmugglerResult {
    if (input.status !== 'moving') return refuse('You are not on the road.');
    if (sector !== input.next) return refuse(`You are heading for sector ${input.next}.`);
    const run = copy(input);
    const from = run.path.length ? smugglerSector(run) : null;
    run.path.push(sector);
    if (from === null) {
        say(run, 'You pick up the load at the gate.');
        settle(run, now);
        return { ok: true, run };
    }
    const hazard = smugglerHazardOn(run.key ?? run.id, smugglerHop(run), from, sector);
    if (!hazard) {
        say(run, `The road to sector ${sector} was clear.`);
        settle(run, now);
        return { ok: true, run };
    }
    run.status = 'crossing';
    run.crossing = { hazard, fightUntil: 0 };
    say(run, hazard === 'bandits' ? `Bandits hold the road into sector ${sector}.` : `A border patrol stops you in sector ${sector}.`);
    return { ok: true, run };
}

export function smugglerChooseRoad(input: SmugglerRun, sector: number): SmugglerResult {
    if (input.status !== 'choosing') return refuse('There is no road to choose now.');
    const road = smugglerRoads(input).find((entry) => entry.sector === sector);
    if (!road) return refuse('That road does not lead to the buyer.');
    const run = copy(input);
    run.status = 'moving';
    run.next = sector;
    if (road.kind === 'detour') run.detours += 1;
    say(run, `You set out for sector ${sector}${road.kind === 'detour' ? ', the long way round' : ''}.`);
    return { ok: true, run };
}

/** Pay a lookout, in cargo, to say what waits on each road out of here. */
export function smugglerScout(input: SmugglerRun): SmugglerResult {
    if (input.status !== 'choosing') return refuse('There is no road to scout now.');
    if (input.scoutedHop === smugglerHop(input)) return refuse('You already know these roads.');
    if (input.cargo <= SMUGGLER_SCOUT_COST) return refuse('You cannot spare the cargo for a lookout.');
    const run = copy(input);
    run.cargo -= SMUGGLER_SCOUT_COST;
    run.scoutedHop = smugglerHop(run);
    say(run, `A lookout tells you the roads ahead for ${SMUGGLER_SCOUT_COST} cargo.`);
    return { ok: true, run };
}

const blocked = (run: SmugglerRun, now: number): string | null =>
    run.status !== 'crossing' || !run.crossing ? 'Nobody is blocking your road.' : run.crossing.fightUntil > now ? 'Finish your fight first.' : null;

/** Hand over cargo and walk on. */
export function smugglerBribe(input: SmugglerRun, now: number): SmugglerResult {
    const no = blocked(input, now);
    if (no) return refuse(no);
    const run = copy(input);
    const cost = Math.min(run.cargo, SMUGGLER_HAZARDS[run.crossing!.hazard].bribe);
    run.cargo -= cost;
    say(run, `You hand over ${cost} cargo and they let you pass.`);
    settle(run, now);
    return { ok: true, run };
}

/** Whether a slip past this crossing works. Fixed by the run and the hop, so asking again cannot change it. */
export function smugglerSlips(run: SmugglerRun): boolean {
    return merchantHash(`${run.key ?? run.id}:${smugglerHop(run)}:slip`) % 100 < SMUGGLER_LOADS[run.load].slip;
}

/** Try to get past unseen. Works more often with a small load; caught, it costs more than paying would have. */
export function smugglerSlip(input: SmugglerRun, now: number): SmugglerResult {
    const no = blocked(input, now);
    if (no) return refuse(no);
    const run = copy(input);
    if (smugglerSlips(run)) {
        say(run, 'You slip past unseen.');
    } else {
        const cost = Math.min(run.cargo, SMUGGLER_HAZARDS[run.crossing!.hazard].caught);
        run.cargo -= cost;
        say(run, `They catch you and take ${cost} cargo.`);
    }
    settle(run, now);
    return { ok: true, run };
}

/** The fight ids the server seals: `smug-<run id>:<hop>`. */
export const smugglerFightSource = (run: SmugglerRun): string => `smug-${run.id}:${smugglerHop(run)}`;
export function parseSmugglerFightSource(sourceId: string): { id: string; hop: number } | null {
    const match = /^smug-([A-Za-z0-9]{6,40}):(\d{1,2})$/.exec(sourceId);
    return match ? { id: match[1]!, hop: Number(match[2]) } : null;
}

/** The player starts the fight for the road. */
export function smugglerFightStarted(input: SmugglerRun, hop: number, now: number): SmugglerResult {
    const no = blocked(input, now);
    if (no) return refuse(no);
    if (hop !== smugglerHop(input)) return refuse('That crossing is behind you.');
    const run = copy(input);
    run.crossing!.fightUntil = now + SMUGGLER_FIGHT_MS;
    return { ok: true, run };
}

/** A fight the server has settled. Returns the same run when it is not this crossing's fight. */
export function smugglerFightSettled(input: SmugglerRun, hop: number, won: boolean, now: number): SmugglerRun {
    if (input.status !== 'crossing' || !input.crossing || hop !== smugglerHop(input) || !input.crossing.fightUntil) return input;
    const run = copy(input);
    if (won) {
        say(run, 'You beat them and keep every bit of the load.');
    } else {
        const cost = Math.min(run.cargo, SMUGGLER_HAZARDS[run.crossing!.hazard].beaten);
        run.cargo -= cost;
        say(run, `You are beaten and they take ${cost} cargo.`);
    }
    settle(run, now);
    return run;
}

export function smugglerAbandon(input: SmugglerRun, now: number): SmugglerResult {
    if (!smugglerLive(input)) return refuse('This run is already over.');
    if (input.crossing && input.crossing.fightUntil > now) return refuse('Finish your fight first.');
    const run = copy(input);
    run.status = 'abandoned';
    run.cargo = 0;
    run.crossing = null;
    run.endedAt = now;
    say(run, 'You dropped the load and walked away.');
    return { ok: true, run };
}

// ─── pay and the view ───────────────────────────────────────────────────────

/** Ryō for this much cargo. `fullRyo` is the server's Ryō for 100 cargo at the player's level. */
export const smugglerRyo = (cargo: number, fullRyo: number): number => Math.max(0, Math.round(fullRyo * Math.max(0, cargo) / 100));
/** Resource draws for this much cargo. */
export const smugglerDraws = (cargo: number): number => (cargo > 0 ? Math.max(1, Math.round(SMUGGLER_RESOURCE_DRAWS * cargo / 100)) : 0);

/** A Bone Charm for a load that arrives whole (owner ruling 2026-12-25). */
export const SMUGGLER_WHOLE_CHARMS = 1;
export const smugglerCharms = (run: Pick<SmugglerRun, 'load' | 'cargo'>): number => (run.cargo >= SMUGGLER_LOADS[run.load].cargo ? SMUGGLER_WHOLE_CHARMS : 0);

export type SmugglerPaid = { ryo: number; boneCharms: number; items: Array<{ itemId: string; name: string; count: number }> };

export type SmugglerRunView = {
    id: string;
    status: SmugglerStatus;
    load: SmugglerLoad;
    cargo: number;
    startCargo: number;
    origin: number;
    destination: number;
    /** Where the run stands (the gate, before the load is picked up). */
    sector: number;
    /** While moving: the sector to walk to. */
    next: number | null;
    roadsLeft: number;
    leftMs: number;
    /** While choosing. `hazard` is undefined until a lookout has been paid. */
    roads: Array<{ sector: number; kind: 'direct' | 'detour'; hazard?: SmugglerHazard | null }>;
    canScout: boolean;
    crossing: { hazard: SmugglerHazard; name: string; bribe: number; caught: number; beaten: number; slip: number; fighting: boolean; sourceId: string } | null;
    /** Ryō the cargo is worth as it stands. */
    worth: number;
    log: string[];
    paid: SmugglerPaid | null;
};

export function smugglerRunView(run: SmugglerRun, fullRyo: number, now: number, paid: SmugglerPaid | null = null): SmugglerRunView {
    const here = smugglerSector(run);
    const scouted = run.scoutedHop === smugglerHop(run);
    const hazard = run.status === 'crossing' ? run.crossing : null;
    return {
        id: run.id, status: run.status, load: run.load, cargo: run.cargo, startCargo: SMUGGLER_LOADS[run.load].cargo,
        origin: run.origin, destination: run.destination, sector: here, next: run.status === 'moving' ? run.next : null,
        roadsLeft: merchantDistance(run.status === 'moving' ? run.next : here, run.destination) + (run.status === 'moving' ? 1 : 0),
        leftMs: Math.max(0, run.expiresAt - now),
        roads: run.status === 'choosing' ? smugglerRoads(run).map((road) => ({ sector: road.sector, kind: road.kind, ...(scouted ? { hazard: road.hazard } : {}) })) : [],
        canScout: run.status === 'choosing' && !scouted && run.cargo > SMUGGLER_SCOUT_COST,
        crossing: hazard ? {
            hazard: hazard.hazard, name: SMUGGLER_HAZARDS[hazard.hazard].name, bribe: SMUGGLER_HAZARDS[hazard.hazard].bribe, caught: SMUGGLER_HAZARDS[hazard.hazard].caught,
            beaten: SMUGGLER_HAZARDS[hazard.hazard].beaten, slip: SMUGGLER_LOADS[run.load].slip, fighting: hazard.fightUntil > now, sourceId: smugglerFightSource(run),
        } : null,
        worth: smugglerRyo(run.cargo, fullRyo), log: run.log.slice(-4), paid,
    };
}

/** What the Mission Hall shows before a run is taken. */
export type SmugglerOffer = { origin: number; destination: number; roads: number; runsLeft: number; loads: Array<{ load: SmugglerLoad; name: string; cargo: number; slip: number; ryo: number }> };

export function smugglerOffer(village: string, seed: number, fullRyo: number, runsLeft: number): SmugglerOffer | null {
    const route = planSmugglerRoute(village, seed);
    if (!route) return null;
    return {
        ...route, roads: merchantDistance(route.origin, route.destination), runsLeft,
        loads: (Object.keys(SMUGGLER_LOADS) as SmugglerLoad[]).map((load) => ({ load, name: SMUGGLER_LOADS[load].name, cargo: SMUGGLER_LOADS[load].cargo, slip: SMUGGLER_LOADS[load].slip, ryo: smugglerRyo(SMUGGLER_LOADS[load].cargo, fullRyo) })),
    };
}
