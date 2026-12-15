import { canonicalHollowGateDepth, type HollowGateHoundKind } from "./hollow-gate-contract.js";

import { riftArena } from './rift-arena.js';
import { riftCast, type RiftId } from './rift-guardians.js';
import { deepCast, deepSignatures, type DeepRegion } from "./deep-shrine.js";

export type HollowGateCombatTone = "ward" | "lantern" | "tide" | "hunt" | "alpha";
export type HollowGateMusicIntensity = "calm" | "pressure" | "climax";
export type HollowGateCombatDirective = {
    floor: number;
    phase: 1 | 2 | 3;
    phaseName: string;
    title: string;
    instruction: string;
    tone: HollowGateCombatTone;
    hazardTiles: readonly number[];
    safeTiles: readonly number[];
    hazardDamagePct: number;
    incomingDamageMultiplier: number;
    outgoingDamageMultiplier: number;
    musicIntensity: HollowGateMusicIntensity;
    signature: string;
};
export type HollowGateCombatDirectorInput = {
    enemyVisual?: string;
    riftCourt?: RiftId;
    floor: unknown;
    kind: HollowGateHoundKind;
    turn: number;
    enemyHp: number;
    enemyMaxHp: number;
    playerPos: number;
    enemyPos: number;
    gridWidth?: number;
    gridHeight?: number;
};

const EMPTY: readonly number[] = Object.freeze([]);
const tilesWhere = (width: number, height: number, predicate: (x: number, y: number) => boolean): number[] => {
    const tiles: number[] = [];
    for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) if (predicate(x, y)) tiles.push(y * width + x);
    return tiles;
};
const hpRatio = (hp: number, maxHp: number) => Math.max(0, Math.min(1, Number(hp) / Math.max(1, Number(maxHp) || 1)));
const distance = (a: number, b: number, width: number) => {
    const ax = a % width, ay = Math.floor(a / width), bx = b % width, by = Math.floor(b / width);
    const aq = ax, ar = ay - ((ax - (ax & 1)) / 2), bq = bx, br = by - ((bx - (bx & 1)) / 2);
    return (Math.abs(aq - bq) + Math.abs(aq + ar - bq - br) + Math.abs(ar - br)) / 2;
};

export function hollowGateAlphaPhase(enemyHp: number, enemyMaxHp: number): 1 | 2 | 3 {
    const ratio = hpRatio(enemyHp, enemyMaxHp);
    return ratio <= 0.35 ? 3 : ratio <= 0.7 ? 2 : 1;
}

function alpha(turn: number, phase: 1 | 2 | 3, width: number, height: number): HollowGateCombatDirective {
    if (phase === 1) {
        const charging = turn % 3 === 0, safeColumn = (turn * 2 + 1) % width;
        const safeTiles = charging ? tilesWhere(width, height, (x) => Math.abs(x - safeColumn) <= 1) : EMPTY;
        const safe = new Set(safeTiles);
        return { floor: 5, phase, phaseName: "Guardian", title: charging ? "Gate-Eater's Howl is charging" : "The Alpha tests the surviving wards", instruction: charging ? "Stand inside the violet ward column before the Alpha acts." : "Read the ward lines. The Alpha howls every third turn.", tone: "alpha", hazardTiles: charging ? tilesWhere(width, height, (x, y) => !safe.has(y * width + x)) : EMPTY, safeTiles, hazardDamagePct: charging ? 0.07 : 0, incomingDamageMultiplier: 1, outgoingDamageMultiplier: 1, musicIntensity: "pressure", signature: "Gate-Eater's Howl" };
    }
    if (phase === 2) {
        // Rifts open on even turns and inhale on odd ones, and each opening tears
        // the OTHER set of lanes: turns 2, 6, 10… mark the even columns, turns 4,
        // 8, 12… the odd ones — the reversal the inhale turn warns about. The
        // lane set used to read `turn % 2`, which is always 0 on an open turn, so
        // every pulse hit the same columns and one step made phase II inert.
        // Indexed off the absolute turn, never off when phase II began, so the
        // server and every client derive the same lanes from (round, HP) alone.
        const open = turn % 2 === 0, parity = (Math.floor(turn / 2) + 1) % 2;
        const hazardTiles = open ? tilesWhere(width, height, (x) => x % 2 === parity) : EMPTY;
        const hazard = new Set(hazardTiles);
        return { floor: 5, phase, phaseName: "Riftstalker", title: open ? "The Alpha tears open alternating rift lanes" : "The rifts inhale", instruction: open ? "Cross onto an unmarked lane before the Alpha pounces." : "Reposition now. The lane pattern reverses on the next turn.", tone: "alpha", hazardTiles, safeTiles: open ? tilesWhere(width, height, (x, y) => !hazard.has(y * width + x)) : EMPTY, hazardDamagePct: open ? 0.08 : 0, incomingDamageMultiplier: 1.1, outgoingDamageMultiplier: open ? 1.12 : 1.04, musicIntensity: "climax", signature: "Rift-Hunt Pounce" };
    }
    const parity = turn % 2, safeTiles = tilesWhere(width, height, (x, y) => (x + y) % 2 === parity), safe = new Set(safeTiles);
    return { floor: 5, phase, phaseName: "Gate-Eater", title: "The Alpha devours the arena one seal at a time", instruction: "Move onto a glowing seal. The safe pattern flips every turn, so finish the fight fast.", tone: "alpha", hazardTiles: tilesWhere(width, height, (x, y) => !safe.has(y * width + x)), safeTiles, hazardDamagePct: 0.09, incomingDamageMultiplier: 1.18, outgoingDamageMultiplier: 1.3, musicIntensity: "climax", signature: "Last Shrine Devourer" };
}

function houndCombatDirective(input: HollowGateCombatDirectorInput): HollowGateCombatDirective {
    const floor = canonicalHollowGateDepth(input.floor), turn = Math.max(1, Math.floor(Number(input.turn) || 1));
    const width = Math.max(3, Math.floor(input.gridWidth ?? 12)), height = Math.max(3, Math.floor(input.gridHeight ?? 10));
    if (input.kind === "boss") return alpha(turn, hollowGateAlphaPhase(input.enemyHp, input.enemyMaxHp), width, height);
    if (floor === 1) {
        const active = turn % 3 === 0, lane = turn % 4;
        const hazardTiles = active ? tilesWhere(width, height, (x) => x % 4 === lane || x % 4 === (lane + 1) % 4) : EMPTY;
        return { floor, phase: 1, phaseName: "First Ward", title: active ? "Broken wards are collapsing" : "Cinders gather along the ward lines", instruction: active ? "Leave the orange fracture lanes before Ashfang takes its turn." : "Watch the floor. The fractured lanes ignite every third turn.", tone: "ward", hazardTiles, safeTiles: active ? tilesWhere(width, height, (x) => !hazardTiles.some((tile) => tile % width === x)) : EMPTY, hazardDamagePct: active ? 0.04 : 0, incomingDamageMultiplier: active ? 1.08 : 1, outgoingDamageMultiplier: active ? 1.12 : 1, musicIntensity: active ? "pressure" : "calm", signature: "Cinder Pounce" };
    }
    if (floor === 2) {
        const lit = turn % 3 === 1;
        return { floor, phase: 1, phaseName: lit ? "Lanternlight" : "Veil-Slip", title: lit ? "The memory lanterns expose Veilrunner" : "The lanterns go dark", instruction: lit ? "Strike now: the Hound takes 25% more damage while the names burn." : "Hold your guard. Veilrunner hunts harder between extinguished lanterns.", tone: "lantern", hazardTiles: EMPTY, safeTiles: EMPTY, hazardDamagePct: 0, incomingDamageMultiplier: lit ? 0.9 : 1.14, outgoingDamageMultiplier: lit ? 1.25 : 0.92, musicIntensity: lit ? "pressure" : "calm", signature: "Lantern-Slip Rend" };
    }
    if (floor === 3) {
        const high = turn % 2 === 0;
        return { floor, phase: 1, phaseName: high ? "Black Tide" : "Low Water", title: high ? "The reliquary floods from both edges" : "The black water recedes", instruction: high ? "Reach the blue-lit center before Shrineback acts." : "Use the opening to reposition before the next high tide.", tone: "tide", hazardTiles: high ? tilesWhere(width, height, (_x, y) => y <= 1 || y >= height - 2) : EMPTY, safeTiles: high ? tilesWhere(width, height, (_x, y) => y > 1 && y < height - 2) : EMPTY, hazardDamagePct: high ? 0.05 : 0, incomingDamageMultiplier: high ? 1.08 : 0.95, outgoingDamageMultiplier: high ? 0.96 : 1.1, musicIntensity: high ? "pressure" : "calm", signature: "Reliquary Breaker" };
    }
    if (floor === 4) {
        const gap = distance(input.playerPos, input.enemyPos, width), hunted = gap >= 4, pressuring = gap <= 1;
        return { floor, phase: 1, phaseName: hunted ? "Pack Pursuit" : pressuring ? "Broken Hunt" : "Circling Pack", title: hunted ? "Riftmaw has your scent" : pressuring ? "You turn the hunt against Riftmaw" : "Spectral paws circle just beyond sight", instruction: hunted ? "Close the distance. Riftmaw deals 22% more damage to isolated prey." : pressuring ? "Stay close: pressure breaks the phantom pack and boosts your damage." : "Do not let four hexes open between you and the Hound.", tone: "hunt", hazardTiles: EMPTY, safeTiles: EMPTY, hazardDamagePct: 0, incomingDamageMultiplier: hunted ? 1.22 : pressuring ? 0.9 : 1.05, outgoingDamageMultiplier: pressuring ? 1.18 : 1, musicIntensity: hunted ? "climax" : "pressure", signature: "Moonless Execution" };
    }
    return alpha(turn, 1, width, height);
}

// Each deep court teaches its first pattern in ordinary encounters. The
// pulse tempo and penalties are the sealed floor's. Only the shape changes.
// The bell's origin stays fixed, even if either fighter moves during a turn.
function deepCourt(region: DeepRegion, input: HollowGateCombatDirectorInput, base: HollowGateCombatDirective) {
    const { phase } = base;
    const width = Math.max(3, Math.floor(input.gridWidth ?? 12)), height = Math.max(3, Math.floor(input.gridHeight ?? 10));
    const turn = Math.max(1, Math.floor(Number(input.turn) || 1));
    const period = 4 - phase, pulse = Math.floor(turn / period);
    const middle = Math.floor(width / 2) + Math.floor(height / 2) * width;
    const hit = (x: number, y: number) => {
        if (region === 'vault') {
            // Column pairs weigh against one another, then a single column.
            return phase === 1 ? (x + pulse) % 3 === 0 : phase === 2 ? (Math.floor(x / 2) + pulse) % 2 === 0 : (x + turn) % 2 === 0;
        }
        if (region === 'sound') {
            const ring = distance(middle, y * width + x, width);
            return phase === 3 ? (x + y + turn) % 2 === 0 : (ring + pulse) % (phase === 1 ? 3 : 2) === 0;
        }
        // Water crosses the chamber in rows, then splits diagonally in two.
        return phase === 1 ? (y + pulse) % 3 === 0 : phase === 2 ? (y + pulse) % 2 === 0 : (y - Math.floor(x / 2) + turn) % 2 === 0;
    };
    const phaseName = deepSignatures[region][phase - 1]!;
    const title = region === 'vault'
        ? ['The scales tilt across the columns', 'The scales trade columns in pairs', 'The balance flips every turn'][phase - 1]!
        : region === 'sound'
        ? ['A bell sends rings from the center', 'The echo strikes alternate rings', 'The bells break into a staggered rhythm'][phase - 1]!
        : ['Black water sweeps the rows', 'The tide swaps rows on each pulse', 'Ink floods the diagonal channels'][phase - 1]!;
    const active = base.hazardDamagePct > 0;
    const remaining = period - (turn % period);
    return { ...base, floor: Number(input.floor), phaseName, title, signature: phaseName,
        instruction: active ? 'Reach a marked safe tile before the strike.' : remaining === 1 ? 'Pulse next round. Leave room to move.' : 'Two rounds until the pulse.',
        hazardTiles: active ? tilesWhere(width, height, hit) : EMPTY,
        safeTiles: active ? tilesWhere(width, height, (x, y) => !hit(x, y)) : EMPTY,
    };
}

/** A guard can occupy the only route out of a corner. Check the two
 * walkable steps before sealing a new boss pattern, while both positions
 * are fixed. If every route is cut off, spare one adjacent hex. */
function leaveAnExit(input: HollowGateCombatDirectorInput, cue: HollowGateCombatDirective) {
    const { enemyPos, playerPos } = input;
    if (input.kind !== 'boss' || !cue.hazardTiles.includes(playerPos)) return cue;
    const width = Math.max(3, Math.floor(input.gridWidth ?? 12));
    const near = (i: number) => distance(i, playerPos, width) === 1 && i !== enemyPos;
    if (cue.safeTiles.some(near)) return cue;
    const steps = cue.hazardTiles.filter(near);
    if (!steps.length || cue.safeTiles.some(i => i !== enemyPos && steps.some(t => distance(t, i, width) === 1))) return cue;
    const exit = steps[0]!;
    return { ...cue, safeTiles: [...cue.safeTiles, exit].sort((a, b) => a - b),
        hazardTiles: cue.hazardTiles.filter(i => i !== exit) };
}

/** Original sessions retain the rule they were shown. Custom court geometry
 * requires both the quest from the session and the matching guardian. */
export function hollowGateCombatDirective(input: HollowGateCombatDirectorInput): HollowGateCombatDirective {
    const directive = houndCombatDirective(input);
    if (!input.enemyVisual || input.enemyVisual === 'hollow-hound') return directive;
    if (input.kind === 'boss' && input.riftCourt && riftCast[input.riftCourt]?.[2] === input.enemyVisual) {
        return leaveAnExit(input, riftArena(input.riftCourt, input, directive));
    }
    if (Number(input.floor) > 5) {
        const region = (Object.keys(deepCast) as DeepRegion[]).find(key => deepCast[key].some(([id]) => id === input.enemyVisual));
        if (region) return leaveAnExit(input, deepCourt(region, input, directive));
    }
    if (input.enemyVisual === 'ferryman' || input.enemyVisual === 'escaped-spirit') {
        const active = directive.hazardDamagePct > 0;
        const [phaseName, title, instruction] = directive.floor === 1
            ? ['Broken Chains', active ? 'The cell drains burst' : 'Chains rattle beneath the grates', 'Every third round, leave the orange lanes before the surge.']
            : directive.floor === 2
            ? ['Borrowed Light', directive.phaseName === 'Lanternlight' ? 'The lantern exposes the thief' : 'The thief slips under the surface', directive.phaseName === 'Lanternlight' ? 'Strike now for 25% more damage.' : 'Guard in darkness. Incoming damage rises 14% and your attacks lose 8%.']
            : directive.floor === 3
            ? ['Undertow', active ? 'The walls spill black water' : 'The current recedes', 'On high water, reach the blue center before the flood hits.']
            : directive.floor === 4
            ? ['Iron Tether', 'The bailiff draws the chain taut', 'Stay adjacent for 18% more damage. At four or more hexes the bailiff hits 22% harder.']
            : directive.phase === 1
            ? ['First Toll', active ? 'The ferry bell sounds' : 'A lantern marks the crossing', 'Every third round, shelter inside the violet column.']
            : directive.phase === 2
            ? ['Crosscurrent', active ? 'The locks spill into alternating lanes' : 'The current reverses', 'Move onto an unmarked lane. Flooded lanes swap with each pulse.']
            : ['Last Crossing', 'The landing breaks apart', 'Stand on a glowing seal. Safe tiles flip every round.'];
        return { ...directive, phaseName, title, instruction, signature: phaseName };
    }
    if (input.kind === 'boss' || directive.floor === 5) {
        const phase = directive.phase;
        return { ...directive,
            phaseName: phase === 1 ? 'Shrine Wards' : phase === 2 ? 'Rift Lanes' : 'Seal Collapse',
            title: phase === 1 ? 'The shrine wards gather power' : phase === 2 ? 'The shrine opens alternating rift lanes' : 'The shrine floor erupts along the seal lines',
            instruction: phase === 1 ? 'Ward pulses strike every third round. On those rounds, stand inside the violet ward column before the enemy acts.' : phase === 2 ? 'Move onto an unmarked lane before the enemy acts. The lane pattern reverses on the next pulse.' : 'Move onto a glowing seal. The safe pattern flips every round.',
            signature: phase === 1 ? 'Shrine Ward Pulse' : phase === 2 ? 'Rift Lane Pulse' : 'Seal Collapse',
        };
    }
    const copy = directive.floor === 1 ? {
        title: directive.hazardDamagePct ? 'Broken wards are collapsing' : 'Cinders gather along the ward lines',
        instruction: 'The fractured lanes ignite every third round. Leave the orange lanes before the enemy acts.', signature: 'Fractured Ward',
    } : directive.floor === 2 ? {
        title: directive.phaseName === 'Lanternlight' ? 'The memory lanterns expose the enemy' : 'The lanterns go dark',
        instruction: directive.phaseName === 'Lanternlight' ? 'While the lanterns burn, you deal 25% more damage.' : 'While the lanterns are dark, the enemy deals 14% more damage and you deal 8% less.', signature: 'Lantern Surge',
    } : directive.floor === 3 ? {
        title: directive.title, instruction: 'When the black water rises, reach the blue-lit center before the enemy acts.', signature: 'Black Water Surge',
    } : {
        title: 'Shrine pressure follows the distance between you', instruction: 'At four or more hexes, the enemy deals 22% more damage. Stay adjacent to deal 18% more damage.', signature: 'Shrine Pressure',
    };
    return { ...directive, ...copy };
}

export function hollowGateHazardDamage(directive: HollowGateCombatDirective, playerPos: number, playerMaxHp: number): number {
    return directive.hazardDamagePct > 0 && directive.hazardTiles.includes(playerPos)
        ? Math.max(1, Math.floor(Math.max(1, playerMaxHp) * directive.hazardDamagePct))
        : 0;
}

export function hollowGatePhaseTransitionText(previous: number, next: number): string | null {
    if (next <= previous || next < 2) return null;
    return next === 2
        ? "PHASE II, RIFTSTALKER: the Alpha shatters the first ward and begins hunting through the lanes."
        : "PHASE III, GATE-EATER: the last guardian stops holding back and starts devouring the arena.";
}
