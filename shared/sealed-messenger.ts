/*
 * The sealed messenger: a world event between two villages.
 *
 * A village has a message to send to a relay post beside Central. Three
 * couriers muster at its gate, each with a satchel, and only one satchel holds
 * the message. The village's own players vote for which courier carries it and
 * sign on as escorts; another village is told to stop it.
 *
 *   Defenders  vote during the muster, then walk with a courier. Where they
 *              put their escorts is seen by the other side, so escorting a
 *              decoy heavily is a bluff that costs the real courier its guard.
 *   Raiders    see a satchel's three marks (cord, wax, stamp) only by standing
 *              beside its courier. An informant off the roads tells each raider
 *              one true mark of the real satchel for nothing, and a second for
 *              a fight or for Ryō. One mark rules one courier out; two name the
 *              real one. A raider may waylay only two of the three couriers, so
 *              a guess made early is a guess that can be wrong.
 *
 * A waylaid courier answers with an escort (a duel between the two players) or,
 * when no escort is free, with its own guard (a world fight). A courier with no
 * escort and no guard left is caught and its satchel opened for everyone to
 * see. The real courier caught is the raiders' win; the real courier at the
 * relay post is the defenders'.
 *
 * This file is the rules: pure, no storage and no clock of its own, safe to
 * import on the client. api/world/_sealed-messenger.ts holds the row, checks
 * who is really standing where, and pays.
 */
import {
    MERCHANT_ENGAGE_MS, MERCHANT_GUARD_CHARMS, MERCHANT_GUARD_RESOURCE_DRAWS, MERCHANT_GUARD_SEEN_MS, MERCHANT_HALT_MAX_MS, MERCHANT_MATCH_HOLD_MS,
    MERCHANT_RAID_WIN_CHARMS, MERCHANT_RAID_WIN_RESOURCE_DRAWS, MERCHANT_RAID_WIN_RYO_SHARE, MERCHANT_VILLAGES,
    MERCHANT_STARTS, merchantDistance, merchantHash, merchantNeighbours, merchantResourceDraws, merchantWalks, planMerchantRoute, type MerchantPaid,
} from './merchant-run.js';
import { VILLAGE_OUTSKIRTS } from './sector-geo.js';

// ─── EVERY NUMBER BELOW IS A PLACEHOLDER, waiting on the owner's ruling. ─────
/** How long the couriers stand at the gate while the village votes and signs on. */
export const MESSENGER_MUSTER_MS = 8 * 60_000;
export const MESSENGER_MIN_MUSTER_MS = 10_000;
export const MESSENGER_MAX_MUSTER_MS = 30 * 60_000;
/** How long a courier stays in each sector on the road. */
export const MESSENGER_HOP_MS = 3 * 60_000;
export const MESSENGER_MIN_HOP_MS = 20_000;
export const MESSENGER_MAX_HOP_MS = 15 * 60_000;
/** The event is over this long after the couriers leave the gate, whatever has happened. */
export const MESSENGER_HARD_LIMIT_MS = 60 * 60_000;
export const MESSENGER_COURIERS = 3;
/** The most players who can escort one courier. */
export const MESSENGER_ESCORT_SEATS = 3;
/** The guards of its own each courier sets out with. */
export const MESSENGER_NPC_GUARDS = 1;
/** How many different couriers one raider may waylay in an event. */
export const MESSENGER_WAYLAY_LIMIT = 2;
/** How far past the shortest road a courier's route may run, in roads. */
export const MESSENGER_ROUTE_SLACK = 2;
/** The slack allowed only when no relay post has three roads within the usual slack. */
export const MESSENGER_ROUTE_SLACK_MAX = 4;
/** An escort not seen beside their courier for this long has left it. */
export const MESSENGER_ESCORT_SEEN_MS = MERCHANT_GUARD_SEEN_MS;
/** How long an escort picked to answer a waylay is held for the fight. */
export const MESSENGER_MATCH_HOLD_MS = MERCHANT_MATCH_HOLD_MS;
/** How long a started guard fight ties that guard up if no result ever arrives. */
export const MESSENGER_ENGAGE_MS = MERCHANT_ENGAGE_MS;
/** The longest fights can keep a courier in one sector past its time to leave. */
export const MESSENGER_HALT_MAX_MS = MERCHANT_HALT_MAX_MS;
/** The second mark's price, as a share of a daily-login purse of Ryō for the raider's level. */
export const MESSENGER_CLUE_RYO_SHARE = 0.25;
/** A defender's Ryō when the message arrives, as a share of the merchant run's full pay. */
export const MESSENGER_DEFEND_RYO_SHARE = 1;
/** A defender's share of the full reward when nobody of the other village took any part. */
export const MESSENGER_UNCONTESTED_SHARE = 0.5;
/** A defender's share of the full reward when the message is lost. */
export const MESSENGER_LOST_SHARE = 0.3;
/** A raider's pay for one win, as a multiple of the merchant run's pay for one win. */
export const MESSENGER_RAID_WIN_SCALE = 1;
/** The bonus for the raider who caught the real courier: Ryō as a share of the full pay, and Bone Charms. */
export const MESSENGER_CATCH_BONUS_RYO_SHARE = 0.5;
export const MESSENGER_CATCH_BONUS_CHARMS = 2;
export const MESSENGER_CATCH_BONUS_RESOURCE_DRAWS = 3;
/** A ceiling on the wins one raider is paid for, so a fault can never pay without end: every guard and every escort seat. */
export const MESSENGER_RAID_WIN_CAP = MESSENGER_COURIERS * (MESSENGER_NPC_GUARDS + MESSENGER_ESCORT_SEATS);
/** The stat bonus of a courier's guard and of the informant's minder in their world fights. */
export const MESSENGER_GUARD_STAT_BONUS = 4;
export const MESSENGER_MINDER_STAT_BONUS = 5;
// ─── end of placeholders ────────────────────────────────────────────────────

export const MESSENGER_VILLAGES = MERCHANT_VILLAGES;

export type MessengerMarkKind = 'cord' | 'wax' | 'stamp';
export const MESSENGER_MARK_KINDS: readonly MessengerMarkKind[] = ['cord', 'wax', 'stamp'];
export const MESSENGER_MARK_VALUES: Readonly<Record<MessengerMarkKind, readonly string[]>> = {
    cord: ['red', 'blue', 'green', 'black', 'white', 'yellow'],
    wax: ['crimson', 'amber', 'indigo', 'grey', 'ivory'],
    stamp: ['crane', 'pine', 'wave', 'mountain', 'moon', 'fox'],
};
export type MessengerMarks = Record<MessengerMarkKind, string>;
export type MessengerClue = { kind: MessengerMarkKind; value: string };

export type MessengerSide = 'defend' | 'raid';
export type MessengerStatus = 'muster' | 'running' | 'delivered' | 'intercepted' | 'expired' | 'stopped';
export type MessengerCourierStatus = 'walking' | 'arrived' | 'caught';

/** What is true of the sector a courier is standing in now. Replaced at every hop. */
export type MessengerStop = {
    enteredAt: number;
    leaveAt: number;
    /** Fights can hold the courier here no later than this. */
    haltBy: number;
    /** Raiders fighting this courier's guard, and until when each fight ties the guard up. */
    engaged: Record<string, number>;
    /** Escorts picked to answer a waylay, by escort: who waylaid, and how long the pick holds. */
    duels: Record<string, { by: string; until: number }>;
    /** Raiders beaten here. They are out until this courier moves on. */
    out: string[];
};

export type MessengerCourier = {
    marks: MessengerMarks;
    /** Sectors from the gate to the relay post; `at` is the index of the one it stands in. */
    route: number[];
    at: number;
    status: MessengerCourierStatus;
    npcGuards: number;
    stop: MessengerStop;
    endedAt: number | null;
    /** Escorts who walked the last step in with it. */
    landed?: string[];
    caughtBy: string | null;
};

export type MessengerPaid = MerchantPaid;

export type MessengerRun = {
    version: 1;
    /** Public: it is in every view and in the fight source ids. Nothing hidden is drawn from it. */
    id: string;
    /**
     * The server's own random draw for this event. Everything a raider must not
     * be able to work out is drawn from it: the satchels' marks, the roads, the
     * informant's sector, the real courier when the vote is tied or empty, and
     * the order each raider is told the marks in. It is in no view and no source id.
     */
    secret: string;
    status: MessengerStatus;
    defendVillage: string;
    raidVillage: string;
    gate: number;
    relay: number;
    informantSector: number;
    hopMs: number;
    startedAt: number;
    musterEndsAt: number;
    hardEndsAt: number;
    endedAt: number | null;
    /** The courier with the real message. Null until the muster ends. */
    real: number | null;
    couriers: MessengerCourier[];
    votes: Record<string, number>;
    escorts: Record<string, { courier: number; seenAt: number }>;
    /** Defenders who voted or escorted: the ones the event pays. */
    defenders: string[];
    /** The couriers each raider has waylaid. */
    waylaid: Record<string, number[]>;
    /** Fights each raider has won: a courier's guard beaten, or an escort beaten in a duel. */
    wins: Record<string, number>;
    caughtRealBy: string | null;
    /** Whether anyone of the raiding village took any part. */
    contested: boolean;
    /** The mark kinds the informant has told each raider, in the order told. */
    clues: Record<string, MessengerMarkKind[]>;
    /** Raiders the informant's minder has beaten. They can only pay for the second mark. */
    minderLost: string[];
    proofs: string[];
    log: Array<{ at: number; text: string }>;
    paid: Record<string, MessengerPaid>;
};

export type MessengerResult = { ok: true; run: MessengerRun } | { ok: false; error: string };

export const MESSENGER_COURIER_NAMES: readonly string[] = ['First courier', 'Second courier', 'Third courier'];
export const MESSENGER_GUARD_NAME = 'Courier\'s Guard';
export const MESSENGER_MINDER_NAME = 'Informant\'s Minder';
export const MESSENGER_INFORMANT_NAME = 'Informant';

/** "a red cord, amber wax and a crane stamp". */
export const messengerMarksText = (marks: MessengerMarks): string => `a ${marks.cord} cord, ${marks.wax} wax and a ${marks.stamp} stamp`;
/** "the cord is red", "the wax is amber", "the stamp is a crane". */
export const messengerClueText = (clue: MessengerClue): string => clue.kind === 'stamp' ? `the stamp is a ${clue.value}` : `the ${clue.kind} is ${clue.value}`;

// ─── the satchels ───────────────────────────────────────────────────────────

/**
 * One hidden draw of an event, from its secret and a label. The secret is
 * hashed last and then again, so a draw a player can see (a satchel's marks)
 * says nothing useful about one they cannot (which courier is real).
 */
function drawn(secret: string, label: string): number {
    return merchantHash(`${merchantHash(`${label}|${secret}`)}|${secret}|${label}`);
}

/**
 * Three satchels. For each kind of mark two couriers share one value and the
 * third carries another, and each courier is the odd one out for exactly one
 * kind. So the three satchels look alike in shape (nothing marks one out), and
 * for whichever courier is real, the two kinds it shares each rule out a
 * different decoy.
 */
export function messengerMarks(seed: string): MessengerMarks[] {
    const order = [0, 1, 2];
    for (let i = order.length - 1; i > 0; i -= 1) {
        const j = drawn(seed, `odd:${i}`) % (i + 1);
        [order[i], order[j]] = [order[j]!, order[i]!];
    }
    const marks: MessengerMarks[] = [0, 1, 2].map(() => ({ cord: '', wax: '', stamp: '' }));
    MESSENGER_MARK_KINDS.forEach((kind, index) => {
        const pool = MESSENGER_MARK_VALUES[kind];
        const shared = drawn(seed, `${kind}:shared`) % pool.length;
        const other = (shared + 1 + drawn(seed, `${kind}:odd`) % (pool.length - 1)) % pool.length;
        for (let courier = 0; courier < MESSENGER_COURIERS; courier += 1) marks[courier]![kind] = pool[courier === order[index] ? other : shared]!;
    });
    return marks;
}

/** The courier whose mark of this kind differs from the other two. */
export function messengerOddCourier(marks: readonly MessengerMarks[], kind: MessengerMarkKind): number {
    return marks.findIndex((mine, index) => marks.every((other, at) => at === index || other[kind] !== mine[kind]));
}

/** The two kinds of mark the informant can speak of: the ones the real satchel shares with a decoy. */
export function messengerClueKinds(marks: readonly MessengerMarks[], real: number): MessengerMarkKind[] {
    return MESSENGER_MARK_KINDS.filter((kind) => messengerOddCourier(marks, kind) !== real);
}

/** The couriers whose satchels fit every clue. */
export function messengerCandidates(marks: readonly MessengerMarks[], clues: readonly MessengerClue[]): number[] {
    return marks.map((_, index) => index).filter((index) => clues.every((clue) => marks[index]![clue.kind] === clue.value));
}

/** The order the informant tells this raider the two marks in. Fixed by the run and the raider. */
function clueOrder(run: MessengerRun, slug: string): MessengerMarkKind[] {
    if (run.real === null) return [];
    const kinds = messengerClueKinds(run.couriers.map((courier) => courier.marks), run.real);
    return drawn(run.secret, `${slug}:clue`) % 2 ? [kinds[1]!, kinds[0]!] : kinds;
}

/** What the informant has told this raider. */
export function messengerCluesOf(run: MessengerRun, slug: string): MessengerClue[] {
    if (run.real === null) return [];
    const real = run.couriers[run.real]!;
    return (run.clues[slug] ?? []).map((kind) => ({ kind, value: real.marks[kind] }));
}

// ─── the roads ──────────────────────────────────────────────────────────────

const PATHS = new Map<string, number[][]>();
/** Every road from one sector to another that never doubles back and is no more than `slack` roads past the shortest. */
function pathsBetween(from: number, to: number, slack: number): number[][] {
    const key = `${from}>${to}+${slack}`;
    const known = PATHS.get(key);
    if (known) return known;
    const longest = merchantDistance(from, to) + slack;
    const found: number[][] = [];
    const walk = (path: number[]): void => {
        if (found.length >= 600) return;
        const here = path[path.length - 1]!;
        if (here === to) { found.push([...path]); return; }
        for (const next of merchantNeighbours(here)) {
            // Only roads that can still reach the post in the roads left.
            if (path.includes(next) || path.length + merchantDistance(next, to) > longest) continue;
            path.push(next);
            walk(path);
            path.pop();
        }
    };
    if (Number.isFinite(longest)) walk([from]);
    PATHS.set(key, found);
    return found;
}

export type MessengerPlan = { gate: number; relay: number; routes: number[][]; informant: number };

/**
 * The event's map: the defending village's gate, a relay post beside Central
 * (chosen as the merchant's start is), three different roads between them that
 * share as few sectors as the map allows, and a sector off all three for the
 * informant. Null when the map cannot give three roads.
 */
export function planMessengerRoutes(defendVillage: string, raidVillage: string, secret: string): MessengerPlan | null {
    const plan = planMerchantRoute(defendVillage, raidVillage, drawn(secret, 'relay'));
    if (!plan) return null;
    const gate = plan.destination;
    // The merchant's own start when three roads reach it; otherwise the nearest post beside Central that
    // three roads do reach; and only then a longer way round.
    const posts = [plan.origin, ...MERCHANT_STARTS.filter((sector) => sector !== plan.origin && Number.isFinite(merchantDistance(gate, sector)) && merchantDistance(gate, sector) >= 2)
        .sort((a, b) => merchantDistance(gate, a) - merchantDistance(gate, b) || a - b)];
    let relay = -1, all: number[][] = [];
    for (const slack of [MESSENGER_ROUTE_SLACK, MESSENGER_ROUTE_SLACK_MAX]) {
        for (const post of posts) {
            if (relay >= 0) break;
            const found = pathsBetween(gate, post, slack);
            if (found.length >= MESSENGER_COURIERS) { relay = post; all = found; }
        }
    }
    if (relay < 0) return null;
    const routes: number[][] = [];
    const shortest = Math.min(...all.map((path) => path.length));
    const order = (path: number[]) => drawn(secret, `road:${path.join('>')}`);
    const firsts = all.filter((path) => path.length === shortest).sort((a, b) => order(a) - order(b));
    routes.push(firsts[0]!);
    while (routes.length < MESSENGER_COURIERS) {
        const used = new Set(routes.flatMap((path) => path.slice(1, -1)));
        const overlap = (path: number[]) => path.slice(1, -1).filter((sector) => used.has(sector)).length;
        const rest = all.filter((path) => !routes.includes(path))
            .sort((a, b) => overlap(a) - overlap(b) || a.length - b.length || order(a) - order(b));
        if (!rest.length) return null;
        routes.push(rest[0]!);
    }
    // Which courier walks which road is drawn too, so the first courier is not always on the shortest.
    const turn = drawn(secret, 'turn') % MESSENGER_COURIERS;
    const dealt = routes.map((_, index) => routes[(index + turn) % MESSENGER_COURIERS]!);
    const onRoad = new Set(dealt.flat());
    const gates = new Set(Object.values(VILLAGE_OUTSKIRTS));
    const near = (sector: number) => Math.min(...[...onRoad].map((road) => merchantDistance(sector, road)));
    const open: number[] = [];
    for (let sector = 1; sector <= 120; sector += 1) {
        if (merchantWalks(sector) && !onRoad.has(sector) && !gates.has(sector) && merchantNeighbours(sector).length > 0 && Number.isFinite(near(sector))) open.push(sector);
    }
    if (!open.length) return null;
    const closest = Math.min(...open.map(near));
    const spots = open.filter((sector) => near(sector) <= Math.max(2, closest));
    return { gate, relay, routes: dealt, informant: spots[drawn(secret, 'informant') % spots.length]! };
}

// ─── the event ──────────────────────────────────────────────────────────────

const clamp = (ms: unknown, least: number, most: number, usual: number): number => {
    const value = Math.floor(Number(ms));
    return Number.isFinite(value) && value > 0 ? Math.min(most, Math.max(least, value)) : usual;
};
const freshStop = (enteredAt: number, leaveAt: number): MessengerStop => ({ enteredAt, leaveAt, haltBy: leaveAt + MESSENGER_HALT_MAX_MS, engaged: {}, duels: {}, out: [] });
const say = (run: MessengerRun, at: number, text: string): void => { run.log = [...run.log, { at, text }].slice(-14); };
const copy = (run: MessengerRun): MessengerRun => structuredClone(run);
const refuse = (error: string): MessengerResult => ({ ok: false, error });

export const messengerLive = (run: MessengerRun): boolean => run.status === 'muster' || run.status === 'running';
export const messengerOver = (run: MessengerRun): boolean => run.status === 'delivered' || run.status === 'intercepted' || run.status === 'expired';
export const messengerCourierSector = (courier: MessengerCourier): number => courier.route[courier.at]!;

export function newMessengerRun(input: { id: string; secret: string; defendVillage: string; raidVillage: string; now: number; hopMs?: unknown; musterMs?: unknown; npcGuards?: unknown }): MessengerRun | null {
    if (!input.secret) return null;
    const plan = planMessengerRoutes(input.defendVillage, input.raidVillage, input.secret);
    if (!plan) return null;
    const hopMs = clamp(input.hopMs, MESSENGER_MIN_HOP_MS, MESSENGER_MAX_HOP_MS, MESSENGER_HOP_MS);
    const musterEndsAt = input.now + clamp(input.musterMs, MESSENGER_MIN_MUSTER_MS, MESSENGER_MAX_MUSTER_MS, MESSENGER_MUSTER_MS);
    const riding = Math.floor(Number(input.npcGuards ?? MESSENGER_NPC_GUARDS));
    const npcGuards = Number.isFinite(riding) ? Math.min(MESSENGER_NPC_GUARDS, Math.max(0, riding)) : MESSENGER_NPC_GUARDS;
    const marks = messengerMarks(input.secret);
    const run: MessengerRun = {
        version: 1, id: input.id, secret: input.secret, status: 'muster', defendVillage: input.defendVillage, raidVillage: input.raidVillage,
        gate: plan.gate, relay: plan.relay, informantSector: plan.informant, hopMs, startedAt: input.now, musterEndsAt,
        hardEndsAt: musterEndsAt + MESSENGER_HARD_LIMIT_MS, endedAt: null, real: null,
        couriers: plan.routes.map((route, index) => ({ marks: marks[index]!, route, at: 0, status: 'walking', npcGuards, stop: freshStop(input.now, musterEndsAt), endedAt: null, caughtBy: null })),
        votes: {}, escorts: {}, defenders: [], waylaid: {}, wins: {}, caughtRealBy: null, contested: false, clues: {}, minderLost: [],
        proofs: [], log: [], paid: {},
    };
    say(run, input.now, `Three couriers muster at the gate of ${input.defendVillage}.`);
    return run;
}

/** The courier the village's votes name. A tie, or no votes at all, is settled by the event's own draw. */
export function messengerVoteResult(run: MessengerRun): number {
    const counts = run.couriers.map((_, index) => Object.values(run.votes).filter((vote) => vote === index).length);
    const most = Math.max(...counts);
    const tied = counts.map((count, index) => ({ count, index })).filter((entry) => entry.count === most).map((entry) => entry.index);
    return tied[drawn(run.secret, 'real') % tied.length]!;
}

/** The players escorting a courier: signed on and seen beside it lately. */
export function messengerEscortsOf(run: MessengerRun, courier: number, now: number): string[] {
    return Object.entries(run.escorts).filter(([, seat]) => seat.courier === courier && seat.seenAt >= now - MESSENGER_ESCORT_SEEN_MS).map(([slug]) => slug);
}

const fightingGuard = (stop: MessengerStop, now: number, except = ''): number =>
    Object.entries(stop.engaged).filter(([slug, until]) => slug !== except && until > now).length;

/** A courier's guards not beaten and not already in a fight. */
export const messengerFreeGuards = (courier: MessengerCourier, now: number): number => Math.max(0, courier.npcGuards - fightingGuard(courier.stop, now));

/** Whether a courier has any defender left: a guard standing, or an escort. */
export const messengerDefended = (run: MessengerRun, courier: number, now: number): boolean =>
    run.couriers[courier]!.npcGuards > 0 || messengerEscortsOf(run, courier, now).length > 0;

const heldUntil = (stop: MessengerStop): number => Math.max(0, ...Object.values(stop.engaged), ...Object.values(stop.duels).map((duel) => duel.until));
/** A fight is over: a courier that was only waiting for it may leave from now. */
function released(run: MessengerRun, stop: MessengerStop, now: number): void {
    if (run.status === 'running' && now > stop.leaveAt) stop.leaveAt = Math.min(now, stop.haltBy);
}

function dropEscorts(run: MessengerRun, courier: number): void {
    for (const [slug, seat] of Object.entries(run.escorts)) if (seat.courier === courier) delete run.escorts[slug];
}

/** A courier with no defender left is caught and its satchel opened. */
function catchCourier(run: MessengerRun, index: number, by: string, now: number): void {
    const courier = run.couriers[index]!;
    courier.status = 'caught';
    courier.caughtBy = by;
    courier.endedAt = now;
    dropEscorts(run, index);
    const where = messengerCourierSector(courier);
    if (index === run.real) {
        run.status = 'intercepted';
        run.endedAt = now;
        run.caughtRealBy = by;
        say(run, now, `A courier is caught in sector ${where} and its satchel opened. It held the real message.`);
    } else say(run, now, `A courier is caught in sector ${where} and its satchel opened. It was a decoy.`);
}

function beginRun(run: MessengerRun, at: number): void {
    run.real = messengerVoteResult(run);
    run.status = 'running';
    say(run, at, `The couriers leave the gate for the relay post in sector ${run.relay}.`);
}

function hop(run: MessengerRun, index: number, at: number): void {
    const courier = run.couriers[index]!;
    // Escorts still beside the courier walk on with it (their own game moves them when it sees the
    // courier go), so each has a full minute from this moment to be seen in the next sector.
    for (const [slug, seat] of Object.entries(run.escorts)) {
        if (seat.courier !== index) continue;
        // Carried here and never seen since is the same as not being here.
        const unseen = courier.at > 0 && seat.seenAt <= courier.stop.enteredAt;
        if (unseen || seat.seenAt < at - MESSENGER_ESCORT_SEEN_MS) delete run.escorts[slug];
        else run.escorts[slug] = { courier: index, seenAt: at };
    }
    courier.at += 1;
    const sector = messengerCourierSector(courier);
    if (sector !== run.relay) {
        courier.stop = freshStop(at, at + run.hopMs);
        return;
    }
    courier.status = 'arrived';
    courier.endedAt = at;
    courier.landed = Object.entries(run.escorts).filter(([, seat]) => seat.courier === index).map(([slug]) => slug);
    dropEscorts(run, index);
    if (index === run.real) {
        run.status = 'delivered';
        run.endedAt = at;
        say(run, at, 'The real message reaches the relay post.');
    } else say(run, at, 'A courier reaches the relay post. Its satchel was a decoy.');
}

/** Bring the event up to `now`: the end of the muster, every hop that came due, and the hard limit. */
export function advanceMessenger(input: MessengerRun, now: number): { run: MessengerRun; changed: boolean } {
    if (!messengerLive(input)) return { run: input, changed: false };
    if (input.status === 'muster' && now < input.musterEndsAt) return { run: input, changed: false };
    const run = copy(input);
    const before = JSON.stringify(input);
    if (run.status === 'muster') beginRun(run, run.musterEndsAt);
    const limit = Math.min(now, run.hardEndsAt);
    for (let guard = 0; guard < 96 && run.status === 'running'; guard += 1) {
        let next = -1, nextAt = Infinity;
        run.couriers.forEach((courier, index) => {
            if (courier.status !== 'walking') return;
            // A courier waits while anyone is fighting over it, up to the stop's limit.
            const leave = Math.max(courier.stop.leaveAt, Math.min(heldUntil(courier.stop), courier.stop.haltBy));
            if (leave < nextAt) { next = index; nextAt = leave; }
        });
        if (next < 0 || nextAt > limit) break;
        hop(run, next, nextAt);
    }
    if (run.status === 'running' && now >= run.hardEndsAt) {
        run.status = 'expired';
        run.endedAt = run.hardEndsAt;
        say(run, run.hardEndsAt, 'The relay post closes for the night. The message did not arrive.');
    }
    return JSON.stringify(run) === before ? { run: input, changed: false } : { run, changed: true };
}

// ─── what defenders do ──────────────────────────────────────────────────────

const validCourier = (run: MessengerRun, courier: number): boolean => Number.isInteger(courier) && courier >= 0 && courier < run.couriers.length;
const OVER = 'This event is over.';
const OUT = 'You were beaten here. You are out until this courier moves on.';

function tookPart(run: MessengerRun, slug: string): void {
    if (!run.defenders.includes(slug)) run.defenders.push(slug);
}

/** A defender at the gate names the courier who should carry the real message. May be changed until the muster ends. */
export function messengerVote(input: MessengerRun, slug: string, courier: number): MessengerResult {
    if (input.status !== 'muster') return refuse(messengerLive(input) ? 'The couriers have left the gate. The vote is closed.' : OVER);
    if (!validCourier(input, courier)) return refuse('There is no such courier.');
    if (input.votes[slug] === courier) return { ok: true, run: input };
    const run = copy(input);
    run.votes[slug] = courier;
    tookPart(run, slug);
    return { ok: true, run };
}

/** A defender beside a courier signs on as its escort. One courier at a time. */
export function messengerEscort(input: MessengerRun, slug: string, courier: number, now: number): MessengerResult {
    if (!messengerLive(input)) return refuse(OVER);
    if (!validCourier(input, courier)) return refuse('There is no such courier.');
    if (input.couriers[courier]!.status !== 'walking') return refuse('That courier is no longer on the road.');
    const mine = input.escorts[slug];
    if (mine && input.couriers[mine.courier]!.stop.duels[slug]) return refuse('You were picked to answer a raider. Fight them first.');
    if (mine?.courier !== courier && messengerEscortsOf(input, courier, now).length >= MESSENGER_ESCORT_SEATS) return refuse('That courier has all the escorts it can take.');
    const run = copy(input);
    run.escorts[slug] = { courier, seenAt: now };
    tookPart(run, slug);
    return { ok: true, run };
}

export function messengerLeaveEscort(input: MessengerRun, slug: string): MessengerResult {
    if (!input.escorts[slug]) return { ok: true, run: input };
    const run = copy(input);
    delete run.escorts[slug];
    return { ok: true, run };
}

// ─── what raiders do ────────────────────────────────────────────────────────

const beaten = (courier: MessengerCourier, slug: string): boolean => courier.stop.out.includes(slug);
const waylaysOf = (run: MessengerRun, slug: string): number[] => run.waylaid[slug] ?? [];

/** Why this raider may not waylay this courier now, or null when they may. */
export function messengerWaylayCheck(run: MessengerRun, slug: string, courier: number, now: number): string | null {
    if (run.status !== 'running') return run.status === 'muster' ? 'The couriers have not left the gate yet.' : OVER;
    if (!validCourier(run, courier)) return 'There is no such courier.';
    const target = run.couriers[courier]!;
    if (target.status !== 'walking') return 'That courier is no longer on the road.';
    if (beaten(target, slug)) return OUT;
    if (!waylaysOf(run, slug).includes(courier) && waylaysOf(run, slug).length >= MESSENGER_WAYLAY_LIMIT) return `You have already waylaid ${MESSENGER_WAYLAY_LIMIT} couriers. You cannot stop another.`;
    if (run.couriers.some((other) => Object.values(other.stop.duels).some((duel) => duel.by === slug && duel.until > now))) return 'You are already matched with an escort. Fight them first.';
    return null;
}

/**
 * A raider waylays a courier and the server has picked who answers: an escort
 * (`defender`), or the courier's guard (null, fought as a world fight that
 * messengerGuardFightStarted records). With no defender left at all the courier
 * is caught. Waylaying a courier for the first time uses one of the raider's
 * waylays whoever answers.
 */
export function messengerWaylay(input: MessengerRun, slug: string, courier: number, defender: string | null, now: number): MessengerResult {
    const blocked = messengerWaylayCheck(input, slug, courier, now);
    if (blocked) return refuse(blocked);
    const run = copy(input);
    const target = run.couriers[courier]!;
    const note = () => {
        if (!waylaysOf(run, slug).includes(courier)) run.waylaid[slug] = [...waylaysOf(run, slug), courier];
        run.contested = true;
    };
    if (!messengerDefended(run, courier, now)) {
        note();
        catchCourier(run, courier, slug, now);
        return { ok: true, run };
    }
    if (defender === null) {
        if (target.npcGuards - fightingGuard(target.stop, now, slug) <= 0) return refuse('Every defender with this courier is already fighting. Wait for one to be free.');
        note();
        return { ok: true, run };
    }
    const seat = run.escorts[defender];
    if (!seat || seat.courier !== courier || seat.seenAt < now - MESSENGER_ESCORT_SEEN_MS || target.stop.duels[defender]) return refuse('That escort is not free to fight.');
    note();
    target.stop.duels[defender] = { by: slug, until: now + MESSENGER_MATCH_HOLD_MS };
    return { ok: true, run };
}

export type MessengerFightSource = { id: string; foe: 'guard'; courier: number; hop: number } | { id: string; foe: 'minder' };
export const messengerGuardSource = (id: string, courier: number, hopIndex: number): string => `msgr-${id}:c${courier}:${hopIndex}`;
export const messengerMinderSource = (id: string): string => `msgr-${id}:minder`;

export function parseMessengerFightSource(sourceId: string): MessengerFightSource | null {
    const guard = /^msgr-([a-z0-9]{6,32}):c([0-2]):(\d{1,2})$/.exec(sourceId);
    if (guard) return { id: guard[1]!, foe: 'guard', courier: Number(guard[2]), hop: Number(guard[3]) };
    const minder = /^msgr-([a-z0-9]{6,32}):minder$/.exec(sourceId);
    return minder ? { id: minder[1]!, foe: 'minder' } : null;
}

/** Whether this raider may start a fight with this courier's guard now, and the reason when not. */
export function messengerGuardFightCheck(run: MessengerRun, slug: string, courier: number, hopIndex: number, now: number): string | null {
    if (run.status !== 'running') return OVER;
    if (!validCourier(run, courier)) return 'There is no such courier.';
    const target = run.couriers[courier]!;
    if (target.status !== 'walking' || target.at !== hopIndex) return 'The courier has moved on.';
    if (beaten(target, slug)) return OUT;
    if (!waylaysOf(run, slug).includes(courier)) return 'Waylay the courier first.';
    // A fighter resuming their own fight is not blocked by it.
    return target.npcGuards - fightingGuard(target.stop, now, slug) > 0 ? null : 'The courier\'s guard is already fighting or beaten.';
}

/** A guard fight has started: its fighter ties the guard up until a result arrives or the hold runs out. */
export function messengerGuardFightStarted(input: MessengerRun, slug: string, courier: number, hopIndex: number, now: number): MessengerResult {
    const blocked = messengerGuardFightCheck(input, slug, courier, hopIndex, now);
    if (blocked) return refuse(blocked);
    const run = copy(input);
    run.couriers[courier]!.stop.engaged[slug] = now + MESSENGER_ENGAGE_MS;
    return { ok: true, run };
}

/** A guard fight the server settled. A result from an earlier stop changes nothing. */
export function messengerGuardFightSettled(input: MessengerRun, slug: string, courier: number, hopIndex: number, won: boolean, now: number): MessengerRun {
    if (input.status !== 'running' || !validCourier(input, courier)) return input;
    if (input.couriers[courier]!.status !== 'walking' || input.couriers[courier]!.at !== hopIndex) return input;
    const run = copy(input);
    const target = run.couriers[courier]!;
    delete target.stop.engaged[slug];
    if (!won) {
        if (!beaten(target, slug)) target.stop.out.push(slug);
        say(run, now, 'A courier\'s guard beats a raider back.');
        released(run, target.stop, now);
        return run;
    }
    target.npcGuards = Math.max(0, target.npcGuards - 1);
    run.wins[slug] = (run.wins[slug] ?? 0) + 1;
    say(run, now, 'A raider beats a courier\'s guard.');
    if (!messengerDefended(run, courier, now)) catchCourier(run, courier, slug, now);
    else released(run, target.stop, now);
    return run;
}

/** Keep a matched escort's hold alive while they are still in their fight. Returns the same run when nothing needs writing. */
export function messengerDuelGoing(input: MessengerRun, courier: number, defender: string, now: number): MessengerRun {
    const duel = input.couriers[courier]?.stop.duels[defender];
    if (!duel || input.status !== 'running' || duel.until - now > MESSENGER_MATCH_HOLD_MS / 2) return input;
    const run = copy(input);
    run.couriers[courier]!.stop.duels[defender] = { ...duel, until: now + MESSENGER_MATCH_HOLD_MS };
    return run;
}

/** The hold ran out and no fight ever began, so the raider never came: the escort is free again and keeps their place. */
export function messengerMatchLapsed(input: MessengerRun, courier: number, defender: string, now: number): MessengerRun {
    const duel = input.couriers[courier]?.stop.duels[defender];
    if (!duel || input.status !== 'running' || duel.until > now) return input;
    const run = copy(input);
    const target = run.couriers[courier]!;
    delete target.stop.duels[defender];
    released(run, target.stop, now);
    return run;
}

/** A real duel began and the escort never joined it: they lose their place. No win is paid for it. */
export function messengerNoShow(input: MessengerRun, defender: string, now: number): MessengerRun {
    const seat = input.escorts[defender];
    if (input.status !== 'running' || !seat || input.couriers[seat.courier]!.status !== 'walking') return input;
    const run = copy(input);
    const target = run.couriers[seat.courier]!;
    delete target.stop.duels[defender];
    delete run.escorts[defender];
    say(run, now, 'An escort did not answer a raider and lost their place.');
    released(run, target.stop, now);
    return run;
}

/**
 * A real duel between the two villages, fought beside a courier one of them was
 * escorting. A raider is paid only for beating an escort, and beating a
 * courier's last defender catches it. Returns the same run when the duel had
 * nothing to do with a courier, or would take a raider past their waylays.
 */
export function messengerDuelSettled(input: MessengerRun, winner: string, loser: string, winnerSide: MessengerSide, now: number): MessengerRun {
    if (input.status !== 'running') return input;
    const escort = winnerSide === 'defend' ? winner : loser, raider = winnerSide === 'defend' ? loser : winner;
    const seat = input.escorts[escort];
    if (!seat || input.couriers[seat.courier]!.status !== 'walking') return input;
    const first = !waylaysOf(input, raider).includes(seat.courier);
    if (winnerSide === 'raid' && first && waylaysOf(input, raider).length >= MESSENGER_WAYLAY_LIMIT) return input;
    const run = copy(input);
    const target = run.couriers[seat.courier]!;
    delete target.stop.duels[escort];
    run.contested = true;
    if (winnerSide === 'defend') {
        if (!beaten(target, raider)) target.stop.out.push(raider);
        delete target.stop.engaged[raider];
        say(run, now, 'An escort beats a raider back.');
        released(run, target.stop, now);
        return run;
    }
    if (first) run.waylaid[raider] = [...waylaysOf(run, raider), seat.courier];
    delete run.escorts[escort];
    run.wins[raider] = (run.wins[raider] ?? 0) + 1;
    say(run, now, 'A raider beats an escort off a courier.');
    if (!messengerDefended(run, seat.courier, now)) catchCourier(run, seat.courier, raider, now);
    else released(run, target.stop, now);
    return run;
}

// ─── the informant ──────────────────────────────────────────────────────────

const informantOpen = (run: MessengerRun): string | null =>
    run.status === 'running' ? null : run.status === 'muster' ? 'The informant knows nothing yet. Come back when the couriers have left the gate.' : OVER;

/** The informant tells a raider their first mark, for nothing. Asking again changes nothing. */
export function messengerAskInformant(input: MessengerRun, slug: string): MessengerResult {
    const closed = informantOpen(input);
    if (closed) return refuse(closed);
    if ((input.clues[slug] ?? []).length > 0) return { ok: true, run: input };
    const run = copy(input);
    run.clues[slug] = [clueOrder(run, slug)[0]!];
    run.contested = true;
    return { ok: true, run };
}

/** Why this raider cannot be sold the second mark now, or null when they can. */
export function messengerSecondClueCheck(run: MessengerRun, slug: string): string | null {
    const told = (run.clues[slug] ?? []).length;
    return informantOpen(run) ?? (told === 0 ? 'Ask him what he knows first.' : told >= 2 ? 'He has told you all he knows.' : null);
}

/** The second mark, once the server has taken the price or seen the minder beaten. */
export function messengerSecondClue(input: MessengerRun, slug: string): MessengerResult {
    const blocked = messengerSecondClueCheck(input, slug);
    if (blocked) return refuse(blocked);
    const run = copy(input);
    run.clues[slug] = clueOrder(run, slug);
    return { ok: true, run };
}

/** Why this raider cannot fight the informant's minder now, or null when they can. */
export function messengerMinderCheck(run: MessengerRun, slug: string): string | null {
    return messengerSecondClueCheck(run, slug) ?? (run.minderLost.includes(slug) ? 'His minder has already beaten you. He will only take Ryō from you now.' : null);
}

/** The fight with the minder, settled by the server: a win is the second mark, a loss leaves only the price. */
export function messengerMinderSettled(input: MessengerRun, slug: string, won: boolean): MessengerRun {
    if (messengerMinderCheck(input, slug)) return input;
    if (won) {
        const told = messengerSecondClue(input, slug);
        return told.ok ? told.run : input;
    }
    const run = copy(input);
    run.minderLost.push(slug);
    return run;
}

/** The second mark's price in Ryō. `loginRyo` is the server's daily-login Ryō for the raider's level. */
export const messengerClueCost = (loginRyo: number): number => Math.max(1, Math.round(Math.max(0, loginRyo) * MESSENGER_CLUE_RYO_SHARE));

// ─── pay ────────────────────────────────────────────────────────────────────

/** A defender's share of the full reward, 0 to 1, for one who voted or escorted. */
export function messengerDefendShare(run: MessengerRun, slug: string): number {
    if (!messengerOver(run) || !run.defenders.includes(slug)) return 0;
    if (run.status !== 'delivered') return MESSENGER_LOST_SHARE;
    return run.contested ? 1 : MESSENGER_UNCONTESTED_SHARE;
}

/** The wins a raider is paid for. */
export const messengerPaidWins = (run: MessengerRun, slug: string): number => Math.min(MESSENGER_RAID_WIN_CAP, Math.max(0, Math.floor(run.wins[slug] ?? 0)));

export type MessengerReward = MessengerPaid & { wins: number; caughtReal: boolean; share: number };

/** Whether the event owes this player anything to work out. */
export function messengerOwed(run: MessengerRun, slug: string): boolean {
    return messengerOver(run) && (run.defenders.includes(slug) || (run.wins[slug] ?? 0) > 0 || run.caughtRealBy === slug);
}

/**
 * What a finished event pays this player. `fullRyo` is the server's Ryō for a
 * merchant-run defender who brings everything home at this level; the amounts
 * here are that reward's, scaled by the constants at the top of this file.
 */
export function messengerReward(run: MessengerRun, slug: string, side: MessengerSide, fullRyo: number): MessengerReward {
    const nothing: MessengerReward = { ryo: 0, boneCharms: 0, items: [], wins: 0, caughtReal: false, share: 0 };
    if (!messengerOver(run)) return nothing;
    if (side === 'defend') {
        const share = messengerDefendShare(run, slug);
        if (share <= 0) return nothing;
        return {
            ryo: Math.max(0, Math.round(fullRyo * MESSENGER_DEFEND_RYO_SHARE * share)),
            boneCharms: Math.max(1, Math.round(MERCHANT_GUARD_CHARMS * share)),
            items: merchantResourceDraws(run.id, slug, Math.max(1, Math.round(MERCHANT_GUARD_RESOURCE_DRAWS * share))),
            wins: 0, caughtReal: false, share,
        };
    }
    const wins = messengerPaidWins(run, slug);
    const caughtReal = run.caughtRealBy === slug;
    if (!wins && !caughtReal) return nothing;
    const draws = MERCHANT_RAID_WIN_RESOURCE_DRAWS * wins + (caughtReal ? MESSENGER_CATCH_BONUS_RESOURCE_DRAWS : 0);
    return {
        ryo: Math.max(0, Math.round(fullRyo * (MERCHANT_RAID_WIN_RYO_SHARE * MESSENGER_RAID_WIN_SCALE * wins + (caughtReal ? MESSENGER_CATCH_BONUS_RYO_SHARE : 0)))),
        boneCharms: MERCHANT_RAID_WIN_CHARMS * wins + (caughtReal ? MESSENGER_CATCH_BONUS_CHARMS : 0),
        items: draws > 0 ? merchantResourceDraws(run.id, slug, draws) : [],
        wins, caughtReal, share: 0,
    };
}

// ─── what the villages are told ─────────────────────────────────────────────

export type MessengerNews = { key: string; to: MessengerSide | 'both'; title: string; text: string };

/** The heralds a change to the event calls for. Each has a key of its own, so the server posts it once. */
export function messengerNews(before: MessengerRun, after: MessengerRun): MessengerNews[] {
    const news: MessengerNews[] = [];
    if (before.status === 'muster' && after.status !== 'muster' && after.status !== 'stopped') {
        news.push({ key: 'left:defend', to: 'defend', title: 'The couriers have left the gate', text: `They are bound for the relay post in sector ${after.relay}. Speak to any courier to see which one carries the real message, and keep it safe.` });
        news.push({ key: 'left:raid', to: 'raid', title: 'The couriers have left the gate', text: `Three couriers have left the gate of ${after.defendVillage} for sector ${after.relay}. An informant in sector ${after.informantSector} knows a mark of the real satchel.` });
    }
    after.couriers.forEach((courier, index) => {
        if (courier.status !== 'caught' || before.couriers[index]?.status === 'caught') return;
        news.push({
            key: `caught:${index}`, to: 'both', title: 'A courier has been caught',
            text: `A courier was caught in sector ${messengerCourierSector(courier)} and its satchel opened. ${index === after.real ? 'It held the real message.' : 'It was a decoy.'}`,
        });
    });
    if (before.status !== after.status && after.status === 'delivered') news.push({ key: 'delivered', to: 'both', title: 'The message has arrived', text: `The real message of ${after.defendVillage} reached the relay post in sector ${after.relay}.` });
    if (before.status !== after.status && after.status === 'expired') news.push({ key: 'expired', to: 'both', title: 'The message did not arrive', text: `The relay post in sector ${after.relay} closed before the real message of ${after.defendVillage} reached it.` });
    return news;
}

// ─── the view ───────────────────────────────────────────────────────────────

export type MessengerCourierView = {
    index: number;
    name: string;
    status: MessengerCourierStatus;
    sector: number;
    previous: number | null;
    next: number | null;
    /** How long it has been in this sector. */
    hereMs: number;
    hopInMs: number;
    /** Its time to leave has come and it is waiting for a fight to end. */
    halted: boolean;
    /** Whether this player is standing beside it. */
    here: boolean;
    /** Its satchel's marks: for a defender, for anyone beside it, and for everyone once it is opened or the event is over. */
    marks: MessengerMarks | null;
    /** Escorts and free guards, for whoever can see its marks while it walks. */
    escorts: number | null;
    npcGuards: number | null;
    /** Whether it carries the real message. Null for anyone who is not to know yet. */
    real: boolean | null;
    /** Defenders only: its whole road, and the votes it has. */
    route: number[] | null;
    votes: number | null;
    /** Raiders only, where the marks show: whether the satchel fits what the informant told them. */
    fitsClues: boolean | null;
    canWaylay: boolean;
    canEscort: boolean;
    /** This player was beaten here and is out until it moves on. */
    out: boolean;
};

export type MessengerView = {
    id: string;
    status: MessengerStatus;
    defendVillage: string;
    raidVillage: string;
    side: MessengerSide | null;
    gate: number;
    relay: number;
    /** Raiders only, until the event is over. */
    informantSector: number | null;
    musterInMs: number;
    endsInMs: number;
    seats: number;
    couriers: MessengerCourierView[];
    me: {
        vote: number | null;
        escort: number | null;
        /** The courier this escort is stepping into the relay post with, for a minute after it arrives. */
        landing: number | null;
        /** An escort picked to answer a raider: the fight is on its way to them. */
        matched: boolean;
        waylaid: number[];
        waylaysLeft: number;
        wins: number;
        clues: MessengerClue[];
        atInformant: boolean;
        canAsk: boolean;
        canBuy: boolean;
        clueCost: number;
        /** The fight with the informant's minder, while it can still be fought. */
        minder: { sourceId: string; name: string } | null;
    };
    log: string[];
    /** What this player stands to earn: a defender's pay when the message arrives, or a raider's one win and the catch bonus. Null for a bystander. */
    stake: { ryo: number; boneCharms: number; bonus: { ryo: number; boneCharms: number } | null } | null;
    /** Set once the event is over and this player has been paid (all zero when they earned nothing). */
    paid: MessengerPaid | null;
    now: number;
};

/**
 * The event as one player sees it. A raider's view never says which courier is
 * real before its satchel is opened or the event ends, never shows a satchel
 * they are not standing beside, and never shows another raider's clues, the
 * village's votes or the couriers' roads. `sector` is where the server has the
 * viewer standing, or null.
 */
export function messengerView(run: MessengerRun, viewer: { slug: string; side: MessengerSide | null; sector: number | null; fullRyo?: number; loginRyo?: number }, now: number): MessengerView {
    const { slug, side, sector } = viewer;
    const over = !messengerLive(run), running = run.status === 'running', defend = side === 'defend', raid = side === 'raid';
    const clues = raid || over ? messengerCluesOf(run, slug) : [];
    const told = (run.clues[slug] ?? []).length;
    const atInformant = raid && running && sector === run.informantSector;
    const fullRyo = Math.max(0, viewer.fullRyo ?? 0);
    const couriers = run.couriers.map((courier, index): MessengerCourierView => {
        const walking = courier.status === 'walking' && !over;
        const at = messengerCourierSector(courier);
        const here = walking && sector === at;
        const seen = defend || here || over || courier.status === 'caught';
        return {
            index, name: MESSENGER_COURIER_NAMES[index]!, status: courier.status, sector: at,
            previous: courier.at > 0 ? courier.route[courier.at - 1]! : null, next: walking ? courier.route[courier.at + 1] ?? null : null,
            hereMs: Math.max(0, now - courier.stop.enteredAt),
            hopInMs: walking ? Math.max(0, courier.stop.leaveAt - now) : 0, halted: walking && running && now >= courier.stop.leaveAt,
            here, marks: seen ? courier.marks : null,
            escorts: seen && walking ? messengerEscortsOf(run, index, now).length : null,
            npcGuards: seen && walking ? messengerFreeGuards(courier, now) : null,
            real: run.real === null ? null : defend || over || courier.status === 'caught' ? index === run.real : null,
            route: defend || over ? courier.route : null,
            votes: defend ? Object.values(run.votes).filter((vote) => vote === index).length : null,
            fitsClues: raid && seen && clues.length > 0 ? clues.every((clue) => courier.marks[clue.kind] === clue.value) : null,
            canWaylay: raid && here && !messengerWaylayCheck(run, slug, index, now),
            canEscort: defend && here && run.escorts[slug]?.courier !== index && messengerEscortsOf(run, index, now).length < MESSENGER_ESCORT_SEATS,
            out: walking && beaten(courier, slug),
        };
    });
    const waylaid = raid ? waylaysOf(run, slug) : [];
    const landing = defend ? run.couriers.findIndex((courier) => courier.status === 'arrived' && !!courier.landed?.includes(slug) && now - (courier.endedAt ?? 0) < MESSENGER_ESCORT_SEEN_MS) : -1;
    return {
        id: run.id, status: run.status, defendVillage: run.defendVillage, raidVillage: run.raidVillage, side,
        gate: run.gate, relay: run.relay, informantSector: raid || over ? run.informantSector : null,
        musterInMs: run.status === 'muster' ? Math.max(0, run.musterEndsAt - now) : 0,
        endsInMs: running ? Math.max(0, run.hardEndsAt - now) : 0,
        seats: MESSENGER_ESCORT_SEATS, couriers,
        me: {
            vote: defend ? run.votes[slug] ?? null : null,
            escort: defend ? run.escorts[slug]?.courier ?? null : null,
            landing: landing < 0 ? null : landing,
            matched: running && run.couriers.some((courier) => (courier.stop.duels[slug]?.until ?? 0) > now),
            waylaid, waylaysLeft: raid ? Math.max(0, MESSENGER_WAYLAY_LIMIT - waylaid.length) : 0,
            wins: raid ? run.wins[slug] ?? 0 : 0, clues, atInformant,
            canAsk: atInformant && told === 0, canBuy: atInformant && told === 1,
            clueCost: raid ? messengerClueCost(viewer.loginRyo ?? 0) : 0,
            minder: atInformant && !messengerMinderCheck(run, slug) ? { sourceId: messengerMinderSource(run.id), name: MESSENGER_MINDER_NAME } : null,
        },
        log: run.log.slice(-6).map((line) => line.text),
        stake: over || !side ? null : defend
            ? { ryo: Math.round(fullRyo * MESSENGER_DEFEND_RYO_SHARE), boneCharms: MERCHANT_GUARD_CHARMS, bonus: null }
            : {
                ryo: Math.round(fullRyo * MERCHANT_RAID_WIN_RYO_SHARE * MESSENGER_RAID_WIN_SCALE), boneCharms: MERCHANT_RAID_WIN_CHARMS,
                bonus: { ryo: Math.round(fullRyo * MESSENGER_CATCH_BONUS_RYO_SHARE), boneCharms: MESSENGER_CATCH_BONUS_CHARMS },
            },
        paid: run.paid[slug] ?? null,
        now,
    };
}

/**
 * Where an escort's courier carries them: the sector it has just moved to, when
 * they are still standing in the one it left. Null otherwise, so an escort who
 * walked off somewhere else is not dragged back.
 */
export function messengerEscortRide(view: MessengerView | null, sector: number | null): number | null {
    if (!view || sector === null) return null;
    const landing = typeof view.me.landing === 'number';
    const index = landing ? view.me.landing : view.status === 'running' ? view.me.escort : null;
    const courier = index === null ? null : view.couriers[index];
    if (!courier || (!landing && courier.status !== 'walking')) return null;
    return courier.previous === sector && courier.sector !== sector ? courier.sector : null;
}
