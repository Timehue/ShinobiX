import { ARENA_ACTION_BEAT_MS, ARENA_IMPACT_LAG_MS, type CombatActorReactionKind } from './combat-presentation';

export type CastFlight = { range: number; release: number; impact: number };

/** Count board hexes, independent of zoom, art size and facing. A ranged
 * attack spends time on the seal, then crosses the intervening tiles. */
export function castFlight(range: number, key?: string): CastFlight | undefined {
    if (!Number.isInteger(range) || range < 2 || /^(move|guard|shield|absorb|reflect|buff|heal|cleanse|burn|wound)$/.test(key ?? "")) return;
    const steps = Math.min(range, 6);
    const release = key === "throwable" ? 110 : 120 + 30 * steps;
    return { range, release, impact: release + 64 + 40 * steps };
}

/** A long reply chain shares the arena replay limit. Compress the seal
 * and the flight together so contact never trails the following action. */
export function fitCast(flight: CastFlight, slotMs: number): CastFlight {
    const fraction = Math.min(1, slotMs / castBeatMs(flight));
    return {
        range: flight.range,
        release: Math.max(1, Math.round(flight.release * fraction)),
        impact: Math.max(2, Math.round(flight.impact * fraction)),
    };
}

export function castBeatMs(flight: CastFlight) {
    return flight.impact + ARENA_ACTION_BEAT_MS - ARENA_IMPACT_LAG_MS;
}

export type StrikeContext = {
    /** The authored effect attached to the same action or phase. */
    key?: string;
    target?: Element | null;
    /** Board-space aim for a ground cast or an actor removed at impact. */
    point?: { x: number; y: number };
    burst?: boolean;
    flight?: CastFlight;
    /** A defeat in the model viewer must release the fighter for the next action. */
    preview?: boolean;
};

export type BattleCue = StrikeContext & {
    kind: CombatActorReactionKind | 'move' | 'transform';
    dir?: { x: number; y: number };
    at: number;
};

type Listener = (cue: BattleCue) => void;
const listeners = new WeakMap<Element, Listener>();
const pending = new WeakMap<Element, BattleCue>();

/** A tower KO replaces a target button with a non-interactive span. Keep a
 * cue issued during that mount until the new anchor has its renderer. */
export function cueBattlefieldActor(anchor: Element, cue: BattleCue) {
    const play = listeners.get(anchor);
    if (play) play(cue);
    else pending.set(anchor, cue);
}

export function watchBattlefieldActor(anchor: Element, play: Listener) {
    listeners.set(anchor, play);
    const cue = pending.get(anchor);
    pending.delete(anchor);
    if (cue) play(cue);
    return () => { listeners.delete(anchor); };
}

export function physicalStrike(key?: string) {
    return !!key && /^(impact|slash|weapon|namedWeapon|heavy|pierce|throwable)$/.test(key);
}

/** Ground effects may name either fighter. The player whose turn was just
 * resolved launched the cast, even if the action also ended that turn. */
export function pvpCastSource(anchor: string, target: "p1" | "p2", turn?: "p1" | "p2") {
    if (anchor === "caster") return target;
    if (turn && (anchor === "tile" || anchor === "area")) return turn;
    return target === "p1" ? "p2" : "p1";
}

/** An empty-ground action has no body to aim at. Use the same footprint
 * as the painted effect so a cast cannot jump to a corner of the arena. */
export function castPoint(tiles: readonly number[] | undefined, capacity: number,
    center: (tile: number) => { x: number; y: number }, limit = capacity) {
    if (!tiles?.length) return;
    let x = 0, y = 0, n = 0;
    for (const tile of tiles) {
        if (!Number.isInteger(tile) || tile < 0 || tile >= capacity) continue;
        const point = center(tile);
        x += point.x;
        y += point.y;
        if (++n >= limit) break;
    }
    return n ? { x: x / n, y: y / n } : undefined;
}

/** For a ground cast, measure to the hex nearest the center of the
 * visible footprint. The effect itself lands exactly at that center. */
export function aimCast(options: {
    key?: string; from: number; to?: number; ground?: readonly number[]; limit?: number;
    capacity: number; center: (tile: number) => { x: number; y: number };
    distance: (a: number, b: number) => number;
}) {
    const { from, capacity, center, key } = options;
    const valid = (tile: number) => Number.isInteger(tile) && tile >= 0 && tile < capacity;
    const tiles = options.ground?.filter(valid).slice(0, options.limit);
    const point = castPoint(tiles, capacity, center);
    let to = options.to;
    if (point && tiles) {
        let best = Infinity;
        for (const tile of tiles) {
            const p = center(tile);
            const gap = Math.hypot(p.x - point.x, p.y - point.y);
            if (gap < best) {
                best = gap;
                to = tile;
            }
        }
    }
    const flight = valid(from) && to != null && valid(to) ? castFlight(options.distance(from, to), key) : undefined;
    return { point, flight };
}
