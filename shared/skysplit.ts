/**
 * Skysplit: the woodcutting minigame (docs/plans/gear-schematics-plan.md Part A).
 *
 * The player launches a log into the air and splits it along the grain before
 * it lands: one log, two halves, four quarters, eight billets. Each piece
 * tumbles on its own. A swipe that runs along a piece's grain splits it; a swipe
 * across the grain splinters it; a swipe over a knot glances off.
 *
 * Client preview and server settlement run this same pure module. The client
 * sends only raw input (when it launched, and each swipe), and the server
 * replays the flight from the sealed seed, so a client outcome is never trusted.
 *
 * Coordinates are field percent: x 0-100 left to right, y 0-100 top to bottom,
 * on a 3:2 field. Geometry runs in "height units" (x scaled by
 * SKYSPLIT_FIELD_ASPECT) so an angle looks the same as it is scored.
 */
export const SKYSPLIT_READY_MS = 600;
/** The launch ring keeps closing for this long. After it, the log goes up weakly on its own. */
export const SKYSPLIT_LAUNCH_LIMIT_MS = 5000;
/** A launch may not land this soon after the ring appears: no reflex tap on frame one. */
export const SKYSPLIT_LAUNCH_ARM_MS = 300;
export const SKYSPLIT_MAX_SWIPES = 14;
/** Minimum gap between two swipes: one blade, one cut at a time. */
export const SKYSPLIT_SWIPE_GAP_MS = 110;
export const SKYSPLIT_FIELD_ASPECT = 1.5;
/** Where the log leaves the stump and where the stack lands, field percent. */
export const SKYSPLIT_GROUND_Y = 88;
/** No piece rises above this, however hard its halves fly apart. */
export const SKYSPLIT_CEILING_Y = 8;
/** A swipe may be stamped this far past the server's elapsed time (see KAMA_CLOCK_SLACK_MS). */
export const SKYSPLIT_CLOCK_SLACK_MS = 100;
/** A finished run is submitted only after the stack has settled this long. */
export const SKYSPLIT_SETTLE_MS = 900;
/** The last generation: a billet cannot be split again. */
export const SKYSPLIT_BILLET_GEN = 3;
export const SKYSPLIT_BILLETS = 2 ** SKYSPLIT_BILLET_GEN;

export type SkysplitLevel = 1 | 4 | 7;
export type SkysplitLaunch = { kind: 'launch'; at: number };
export type SkysplitSwipe = { kind: 'swipe'; at: number; x1: number; y1: number; x2: number; y2: number };
export type SkysplitEvent = SkysplitLaunch | SkysplitSwipe;
export type SkysplitTally = { launch: 0 | 1 | 2; splits: number; billets: number; splinters: number; glances: number };
export type SkysplitPieceState = 'whole' | 'split' | 'splinter';
export type SkysplitKnot = {
    /** Offset along the grain from the centre, height units. */
    along: number;
    /** Offset across the grain, height units; its sign is the side the knot sits on. */
    across: number;
};
export type SkysplitPiece = {
    /** 1 is the log; a piece's two children are 2n and 2n + 1. */
    id: number;
    gen: number;
    bornAt: number;
    /** Centre at birth: x in field percent, y as an offset from the flight arc in height units. */
    x0: number; lift0: number;
    /** Drift per ms: x in field percent, lift in height units. */
    vx: number; vLift: number;
    /** Grain angle at birth, radians, and its turn per ms. */
    theta0: number; omega: number;
    knot?: SkysplitKnot;
    state: SkysplitPieceState;
    endedAt?: number;
};
export type SkysplitCut = { at: number; pieceId: number; result: 'split' | 'splinter' | 'glance' };
export type SkysplitFlight = { at: number; score: 0 | 1 | 2; airMs: number; landAt: number; apex: number; auto: boolean };

/** Per-level feel. Half turns are ms per 180 degrees for the log, a half and a quarter. */
const LEVELS: Readonly<Record<SkysplitLevel, { air: number; halfTurn: readonly [number, number, number]; tolerance: number; spread: number; knots: readonly number[] }>> = {
    1: { air: 5600, halfTurn: [1500, 1250, 1050], tolerance: 18, spread: 0.004, knots: [] },
    4: { air: 5200, halfTurn: [1250, 1050, 880], tolerance: 15, spread: 0.005, knots: [1] },
    7: { air: 4800, halfTurn: [1050, 880, 740], tolerance: 12, spread: 0.008, knots: [1, 2] },
};
/** Extra air per launch point: a clean launch buys a second. */
const AIR_PER_LAUNCH_POINT = 500;
/** Half thickness and half length by generation, height units. */
const RADIUS = [5.5, 4.2, 3.2, 2.6] as const;
const HALF_LENGTH = [17, 16, 15, 14] as const;
/** A swipe within this of a piece's edge still counts as through it. */
const HIT_GRACE = 1;
const LAUNCH_CLEAN_MS = 70;
const LAUNCH_ROUGH_MS = 170;

export const skysplitSeed = (attempt: { hookAt: number; template: number }) => attempt.hookAt + attempt.template * 997;
export const skysplitLevel = (difficulty: unknown): SkysplitLevel => difficulty === 7 ? 7 : difficulty === 4 ? 4 : 1;
export const skysplitTolerance = (level: SkysplitLevel) => LEVELS[level].tolerance;
export const skysplitRadius = (gen: number) => RADIUS[Math.min(gen, RADIUS.length - 1)];
export const skysplitHalfLength = (gen: number) => HALF_LENGTH[Math.min(gen, HALF_LENGTH.length - 1)];

/** mulberry32: small, fast and identical in every JS engine (integer math only). */
function random(seed: number) {
    let state = seed >>> 0;
    return () => {
        state = (state + 0x6D2B79F5) >>> 0;
        let t = state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
/** A piece's own stream, fixed by the seed and its id, so the order of cuts never changes a tumble. */
const pieceRandom = (seed: number, id: number) => random((seed ^ Math.imul(id, 0x9E3779B1)) >>> 0);

/** How long the launch ring takes to close once, ms. It closes again and again until the launch. */
export function skysplitRingPeriod(seed: number): number {
    return Math.round(1150 + 350 * random(seed ^ 0x51ED270B)());
}
/** 1 when the ring is widest, falling to 0 as it meets the mark. */
export function skysplitRingPhase(seed: number, at: number): number {
    const period = skysplitRingPeriod(seed), since = Math.max(0, at - SKYSPLIT_READY_MS);
    return 1 - (since % period) / period;
}
/** How far `at` is from the nearest moment the ring meets the mark, ms. */
export function skysplitLaunchError(seed: number, at: number): number {
    const period = skysplitRingPeriod(seed), since = at - SKYSPLIT_READY_MS;
    // The ring first meets the mark one full period in; a tap before that is early, not on time.
    if (since < period) return period - since;
    const into = since % period;
    return Math.min(into, period - into);
}
export function skysplitLaunchScore(seed: number, at: number): 0 | 1 | 2 {
    const error = skysplitLaunchError(seed, at);
    return error <= LAUNCH_CLEAN_MS ? 2 : error <= LAUNCH_ROUGH_MS ? 1 : 0;
}

function flight(seed: number, level: SkysplitLevel, at: number, auto: boolean): SkysplitFlight {
    const score = auto ? 0 : skysplitLaunchScore(seed, at);
    const airMs = LEVELS[level].air + AIR_PER_LAUNCH_POINT * score;
    return { at, score, airMs, landAt: at + airMs, apex: 60 + 4 * score, auto };
}
/** Height of the flight arc above the ground at `at`, height units. */
export function skysplitArc(launch: SkysplitFlight, at: number): number {
    const u = Math.min(1, Math.max(0, (at - launch.at) / launch.airMs));
    return launch.apex * 4 * u * (1 - u);
}

function rootPiece(seed: number, level: SkysplitLevel, launch: SkysplitFlight): SkysplitPiece {
    const next = pieceRandom(seed, 1), rules = LEVELS[level];
    const turn = Math.PI / (rules.halfTurn[0] * (0.92 + 0.16 * next()));
    return { id: 1, gen: 0, bornAt: launch.at, x0: 50, lift0: 0, vx: (next() - 0.5) * 0.0012, vLift: 0,
        theta0: next() * Math.PI, omega: next() < 0.5 ? turn : -turn,
        ...(rules.knots.includes(1) ? { knot: knotFor(next, 0) } : {}), state: 'whole' };
}
function knotFor(next: () => number, gen: number): SkysplitKnot {
    const along = (next() - 0.5) * 0.9 * HALF_LENGTH[gen];
    return { along, across: (next() < 0.5 ? -1 : 1) * 0.6 * RADIUS[gen] };
}

/** Centre and grain angle of a piece at `at`. x and y are field percent. */
export function skysplitPose(piece: SkysplitPiece, launch: SkysplitFlight, at: number) {
    const dt = Math.max(0, Math.min(at, launch.landAt) - piece.bornAt);
    const x = Math.min(94, Math.max(6, piece.x0 + piece.vx * dt));
    const lift = piece.lift0 + piece.vLift * dt;
    // Held inside the field: never under the ground, never off the top.
    const height = Math.min(SKYSPLIT_GROUND_Y - SKYSPLIT_CEILING_Y, Math.max(0, skysplitArc(launch, Math.min(at, launch.landAt)) + lift));
    return { x, y: SKYSPLIT_GROUND_Y - height, angle: piece.theta0 + piece.omega * dt };
}
/** The two ends of a piece's grain line at `at`, field percent. */
export function skysplitGrain(piece: SkysplitPiece, launch: SkysplitFlight, at: number) {
    const pose = skysplitPose(piece, launch, at), half = HALF_LENGTH[piece.gen];
    const dx = Math.cos(pose.angle) * half / SKYSPLIT_FIELD_ASPECT, dy = Math.sin(pose.angle) * half;
    return { x1: pose.x - dx, y1: pose.y - dy, x2: pose.x + dx, y2: pose.y + dy, ...pose };
}
/** Where a piece's knot sits at `at`, field percent, or undefined. */
export function skysplitKnotPoint(piece: SkysplitPiece, launch: SkysplitFlight, at: number) {
    if (!piece.knot) return undefined;
    const pose = skysplitPose(piece, launch, at), cos = Math.cos(pose.angle), sin = Math.sin(pose.angle);
    return { x: pose.x + (cos * piece.knot.along - sin * piece.knot.across) / SKYSPLIT_FIELD_ASPECT,
        y: pose.y + sin * piece.knot.along + cos * piece.knot.across };
}

type Point = { x: number; y: number };
const scaled = (x: number, y: number): Point => ({ x: x * SKYSPLIT_FIELD_ASPECT, y });
function pointToSegment(p: Point, a: Point, b: Point): number {
    const abx = b.x - a.x, aby = b.y - a.y, lengthSq = abx * abx + aby * aby;
    const t = lengthSq === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * abx + (p.y - a.y) * aby) / lengthSq));
    return Math.hypot(p.x - (a.x + abx * t), p.y - (a.y + aby * t));
}
const cross = (o: Point, a: Point, b: Point) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
function segmentDistance(a: Point, b: Point, c: Point, d: Point): number {
    const d1 = cross(c, d, a), d2 = cross(c, d, b), d3 = cross(a, b, c), d4 = cross(a, b, d);
    if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return 0;
    return Math.min(pointToSegment(a, c, d), pointToSegment(b, c, d), pointToSegment(c, a, b), pointToSegment(d, a, b));
}

/** What one swipe does to one piece at the swipe's instant, or undefined when it misses. */
export function skysplitSwipeResult(piece: SkysplitPiece, launch: SkysplitFlight, level: SkysplitLevel, swipe: SkysplitSwipe): SkysplitCut['result'] | undefined {
    const grain = skysplitGrain(piece, launch, swipe.at);
    const a = scaled(swipe.x1, swipe.y1), b = scaled(swipe.x2, swipe.y2);
    if (segmentDistance(a, b, scaled(grain.x1, grain.y1), scaled(grain.x2, grain.y2)) > RADIUS[piece.gen] + HIT_GRACE) return undefined;
    const knot = skysplitKnotPoint(piece, launch, swipe.at);
    if (knot && pointToSegment(scaled(knot.x, knot.y), a, b) <= 0.45 * RADIUS[piece.gen] + 0.6) return 'glance';
    // Fold the angle between the swipe and the grain into 0-90 degrees: a blade has no front or back.
    const raw = Math.abs(Math.atan2(b.y - a.y, b.x - a.x) - grain.angle) % Math.PI;
    const off = Math.min(raw, Math.PI - raw) * 180 / Math.PI;
    return off <= LEVELS[level].tolerance ? 'split' : 'splinter';
}

function children(seed: number, level: SkysplitLevel, parent: SkysplitPiece, launch: SkysplitFlight, at: number): SkysplitPiece[] {
    const pose = skysplitPose(parent, launch, at), gen = parent.gen + 1, rules = LEVELS[level];
    // The halves part across the grain: along its normal, one each way.
    const nx = -Math.sin(pose.angle), ny = Math.cos(pose.angle);
    const parentLift = SKYSPLIT_GROUND_Y - pose.y - skysplitArc(launch, at);
    return [-1, 1].map((side, index): SkysplitPiece => {
        const id = parent.id * 2 + index, next = pieceRandom(seed, id), gap = RADIUS[gen] * 1.1 * side;
        const piece: SkysplitPiece = { id, gen, bornAt: at,
            x0: pose.x + (nx * gap) / SKYSPLIT_FIELD_ASPECT, lift0: parentLift - ny * gap,
            vx: parent.vx + (nx * side * rules.spread) / SKYSPLIT_FIELD_ASPECT, vLift: parent.vLift - ny * side * rules.spread,
            theta0: pose.angle, omega: 0, state: 'whole' };
        if (gen < SKYSPLIT_BILLET_GEN) {
            const turn = Math.PI / (rules.halfTurn[gen] * (0.92 + 0.16 * next()));
            // The two halves spin opposite ways, so they never stay lined up with each other for free.
            piece.omega = side * Math.sign(parent.omega || 1) * turn;
            if (rules.knots.includes(id)) piece.knot = knotFor(next, gen);
        } else {
            // A billet just keeps a little of its parent's turn as it falls.
            piece.omega = parent.omega * 0.35 * side;
        }
        return piece;
    });
}

const inField = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 100;
/** Validate and copy the client's input. Any malformed entry rejects the whole list. */
export function readSkysplitEvents(events: unknown, elapsed: number): { launch?: SkysplitLaunch; swipes: SkysplitSwipe[] } | null {
    if (!Array.isArray(events) || events.length > SKYSPLIT_MAX_SWIPES + 1) return null;
    let launch: SkysplitLaunch | undefined;
    const swipes: SkysplitSwipe[] = [];
    for (const [index, raw] of events.entries()) {
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
        const event = raw as Record<string, unknown>;
        if (typeof event.at !== 'number' || !Number.isFinite(event.at) || event.at > elapsed + SKYSPLIT_CLOCK_SLACK_MS) return null;
        if (index === 0) {
            if (event.kind !== 'launch') return null;
            if (event.at < SKYSPLIT_READY_MS + SKYSPLIT_LAUNCH_ARM_MS || event.at > SKYSPLIT_READY_MS + SKYSPLIT_LAUNCH_LIMIT_MS) return null;
            launch = { kind: 'launch', at: event.at };
            continue;
        }
        if (event.kind !== 'swipe' || !inField(event.x1) || !inField(event.y1) || !inField(event.x2) || !inField(event.y2)) return null;
        const previous = swipes.at(-1)?.at ?? launch!.at;
        if (event.at - previous < SKYSPLIT_SWIPE_GAP_MS) return null;
        if (Math.hypot((event.x2 - event.x1) * SKYSPLIT_FIELD_ASPECT, event.y2 - event.y1) < 3) return null;
        swipes.push({ kind: 'swipe', at: event.at, x1: event.x1, y1: event.y1, x2: event.x2, y2: event.y2 });
    }
    return { launch, swipes };
}

/**
 * Replay a run. Returns null while it is still playable or when the input is
 * malformed; the resolve route reports that as an unfinished run. With
 * `preview` the renderer gets the state so far instead.
 */
export function scoreSkysplit(seed: number, levelRaw: unknown, events: unknown, elapsed: number, preview = false) {
    const level = skysplitLevel(levelRaw);
    const input = readSkysplitEvents(events, preview ? Number.POSITIVE_INFINITY : elapsed);
    if (!input) return null;
    const deadline = SKYSPLIT_READY_MS + SKYSPLIT_LAUNCH_LIMIT_MS;
    const tally: SkysplitTally = { launch: 0, splits: 0, billets: 0, splinters: 0, glances: 0 };
    // Nobody launched: once the ring times out the log goes up on its own, weakly.
    const launch = input.launch ? flight(seed, level, input.launch.at, false) : elapsed >= deadline ? flight(seed, level, deadline, true) : undefined;
    if (!launch) return preview ? { level, launch: undefined, pieces: [] as SkysplitPiece[], cuts: [] as SkysplitCut[], tally, performance: 0, failed: false, finished: false } : null;
    tally.launch = launch.score;
    const pieces: SkysplitPiece[] = [rootPiece(seed, level, launch)];
    const cuts: SkysplitCut[] = [];
    for (const swipe of input.swipes) {
        // A cut after the stack has landed is not a cut.
        if (swipe.at >= launch.landAt) { if (preview) break; return null; }
        // Only pieces that existed before this swipe: a child is never cut by the swipe that made it.
        const a = scaled(swipe.x1, swipe.y1), b = scaled(swipe.x2, swipe.y2);
        const hits = pieces.filter(candidate => candidate.state === 'whole' && candidate.gen < SKYSPLIT_BILLET_GEN && candidate.bornAt < swipe.at)
            .map(piece => { const pose = skysplitPose(piece, launch, swipe.at); return { piece, result: skysplitSwipeResult(piece, launch, level, swipe), far: pointToSegment(scaled(pose.x, pose.y), a, b) }; })
            .filter(hit => hit.result);
        // The stroke is aimed at one piece: the one whose centre it passes closest to.
        // Only that piece can splinter or turn the blade. Any other piece it crosses
        // splits when it happens to be lined up (a chain) and is otherwise spared,
        // so two halves tumbling side by side never ruin each other.
        const aimed = hits.reduce<typeof hits[number] | undefined>((best, hit) => !best || hit.far < best.far ? hit : best, undefined)?.piece;
        for (const { piece, result } of hits) {
            if (!result || (piece !== aimed && result !== 'split')) continue;
            cuts.push({ at: swipe.at, pieceId: piece.id, result });
            if (result === 'glance') { tally.glances++; continue; }
            piece.state = result; piece.endedAt = swipe.at;
            if (result === 'splinter') { tally.splinters++; continue; }
            tally.splits++;
            pieces.push(...children(seed, level, piece, launch, swipe.at));
        }
    }
    tally.billets = pieces.filter(piece => piece.gen === SKYSPLIT_BILLET_GEN).length;
    const nothingLeft = !pieces.some(piece => piece.state === 'whole' && piece.gen < SKYSPLIT_BILLET_GEN);
    const finished = nothingLeft || elapsed >= launch.landAt;
    if (!finished && !preview) return null;
    return { level, launch, pieces, cuts, tally, performance: Math.min(10, tally.launch + tally.billets),
        // The log came down whole, or every piece of it was ruined.
        failed: tally.splits === 0, finished };
}

/** The swipe that splits `piece` cleanly at `at`: along the grain, on the side away from any knot. */
export function skysplitCleanSwipe(piece: SkysplitPiece, launch: SkysplitFlight, at: number): SkysplitSwipe {
    const pose = skysplitPose(piece, launch, at), half = HALF_LENGTH[piece.gen] + 2;
    const cos = Math.cos(pose.angle), sin = Math.sin(pose.angle);
    const away = piece.knot ? -Math.sign(piece.knot.across) * RADIUS[piece.gen] * 0.45 : 0;
    const cx = pose.x - (sin * away) / SKYSPLIT_FIELD_ASPECT, cy = pose.y + cos * away;
    const clamp = (value: number) => Math.round(Math.max(0, Math.min(100, value)) * 100) / 100;
    return { kind: 'swipe', at, x1: clamp(cx - (cos * half) / SKYSPLIT_FIELD_ASPECT), y1: clamp(cy - sin * half),
        x2: clamp(cx + (cos * half) / SKYSPLIT_FIELD_ASPECT), y2: clamp(cy + sin * half) };
}

/**
 * The button and keyboard cut: a level stroke through `piece`. It splits only
 * while the grain itself lies level, so it is a matter of timing where a swipe
 * is a matter of aim. It passes on the side away from any knot.
 */
export function skysplitLevelSwipe(piece: SkysplitPiece, launch: SkysplitFlight, at: number): SkysplitSwipe {
    const pose = skysplitPose(piece, launch, at), half = (HALF_LENGTH[piece.gen] + 2) / SKYSPLIT_FIELD_ASPECT;
    // The knot's height against the centre decides which side the stroke takes.
    const knot = skysplitKnotPoint(piece, launch, at), away = knot ? -Math.sign(knot.y - pose.y || 1) * RADIUS[piece.gen] * 0.3 : 0;
    const clamp = (value: number) => Math.round(Math.max(0, Math.min(100, value)) * 100) / 100, y = clamp(pose.y + away);
    return { kind: 'swipe', at, x1: clamp(pose.x - half), y1: y, x2: clamp(pose.x + half), y2: y };
}
/** How far a piece's grain is from level at `at`, in degrees (0 to 90). */
export function skysplitOffLevel(piece: SkysplitPiece, launch: SkysplitFlight, at: number): number {
    const raw = Math.abs(skysplitPose(piece, launch, at).angle) % Math.PI;
    return Math.min(raw, Math.PI - raw) * 180 / Math.PI;
}

/**
 * A full clean run: launch on the mark, then split every piece in turn. It is
 * the relaxed-mode animation, and the tests use it to prove a perfect run is
 * always reachable. Visual only in play: relaxed mode never submits events.
 */
export function skysplitDemoEvents(seed: number, levelRaw: unknown): SkysplitEvent[] {
    const level = skysplitLevel(levelRaw), period = skysplitRingPeriod(seed);
    const events: SkysplitEvent[] = [{ kind: 'launch', at: SKYSPLIT_READY_MS + period }];
    for (let guard = 0; guard < SKYSPLIT_MAX_SWIPES; guard++) {
        const state = scoreSkysplit(seed, level, events, Number.POSITIVE_INFINITY, true);
        if (!state?.launch) break;
        const open = state.pieces.filter(piece => piece.state === 'whole' && piece.gen < SKYSPLIT_BILLET_GEN);
        if (!open.length) break;
        const from = Math.max(events.at(-1)!.at + SKYSPLIT_SWIPE_GAP_MS, ...open.map(piece => piece.bornAt + 1));
        let next: SkysplitSwipe | undefined;
        // Step forward until a cut on one piece harms no other piece.
        for (let at = Math.ceil(from); at < state.launch.landAt - 1 && !next; at += 8) {
            for (const piece of open) {
                if (piece.bornAt >= at) continue;
                const swipe = skysplitCleanSwipe(piece, state.launch, at);
                const results = open.filter(other => other.bornAt < at).map(other => skysplitSwipeResult(other, state.launch!, level, swipe));
                if (results.includes('split') && !results.includes('splinter') && !results.includes('glance')) { next = swipe; break; }
            }
        }
        if (!next) break;
        events.push(next);
    }
    return events;
}
