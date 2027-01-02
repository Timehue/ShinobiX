/*
 * Where the merchant's cart is on its road through one sector.
 *
 * The line is the middle of the painted road, traced from the world art, from
 * the edge he came in by to the edge he leaves by. Where he is on it comes only
 * from the run's own clock, so every player sees him in the same place. He
 * rolls in, rests the horse once, waits where the roads part, and rolls out in
 * time to be at the edge when the run moves him on.
 */
export type RoadPoint = { col: number; row: number };
export type RoadLine = { points: readonly RoadPoint[]; /** Tiles from the start to each point. */ at: readonly number[]; length: number };

/** A plodding draft horse, in tiles a second. */
export const CART_SPEED = .3;
/** The road is settled, and he cannot be hurried further, once he is this close to leaving. */
export const CART_ROLL_OUT_MS = 25_000;
export const cartRollOutMs = (hopMs: number): number => Math.min(CART_ROLL_OUT_MS, hopMs / 3);

/** A traced line (column, row, column, row, in hundredths of a tile), either way along. */
export function tracedLine(numbers: readonly number[], backwards = false): RoadLine {
    const points: RoadPoint[] = [], at: number[] = [];
    for (let i = 0; i < numbers.length; i += 2) points.push({ col: numbers[i]! / 100, row: numbers[i + 1]! / 100 });
    if (backwards) points.reverse();
    points.forEach((p, i) => at.push(i ? at[i - 1]! + Math.hypot(p.col - points[i - 1]!.col, p.row - points[i - 1]!.row) : 0));
    return { points, at, length: at[at.length - 1]! };
}

export function pointOnRoad(line: RoadLine, distance: number): RoadPoint {
    const d = Math.min(line.length, Math.max(0, distance));
    let i = 1;
    while (i < line.at.length - 1 && line.at[i]! < d) i++;
    const a = line.points[i - 1]!, b = line.points[i] ?? a, span = (line.at[i] ?? 0) - line.at[i - 1]!;
    const t = span > 0 ? (d - line.at[i - 1]!) / span : 0;
    return { col: a.col + (b.col - a.col) * t, row: a.row + (b.row - a.row) * t };
}

/** How far lines that start together stay together. */
export function sharedRoad(lines: readonly RoadLine[]): number {
    const [line, ...others] = lines;
    if (!line) return 0;
    for (let i = 0; i < line.points.length; i++) {
        const p = line.points[i]!;
        if (others.some((other) => { const q = pointOnRoad(other, line.at[i]!); return Math.hypot(p.col - q.col, p.row - q.row) > .12; })) return line.at[Math.max(0, i - 1)]!;
    }
    return line.length;
}

/**
 * How far along his road he is. `sinceMs` is how long he has been in the
 * sector and `leavesInMs` how long until he goes. `fork` is where the roads
 * part, which is as far as he goes before the choice is settled.
 */
export function cartDistance(line: RoadLine, fork: number, sinceMs: number, leavesInMs: number, speed = CART_SPEED): number {
    const hop = Math.max(1, sinceMs + leavesInMs), wait = Math.min(line.length, Math.max(.8, Math.min(fork, line.length * .6)));
    const leave = Math.min(cartRollOutMs(hop), (line.length - wait) / speed * 1000);
    if (leavesInMs <= leave) return line.length - (line.length - wait) * Math.max(0, leavesInMs) / Math.max(1, leave);
    const roll = Math.min(hop / 3, wait / speed * 1000), rest = (hop - leave - roll) * .3, half = roll / 2;
    if (sinceMs < half) return wait / 2 * Math.max(0, sinceMs) / half;
    if (sinceMs < half + rest) return wait / 2;
    return Math.min(wait, wait / 2 + wait / 2 * (sinceMs - half - rest) / half);
}