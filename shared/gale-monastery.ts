// Each row is a mountain ridge. Columns in a pass are the only places
// where the ridge joins the one above it. Platform 0 is the top left.
const passes = [
    [[0, 2], [1, 3], [0, 2]],
    [[1, 3], [0, 2], [1, 2]],
    [[0, 3], [1, 2], [0, 3]],
    [[0, 1], [2, 3], [0, 2]],
    [[1, 2], [0, 3], [1, 3]],
    [[2, 3], [0, 1], [1, 3]],
] as const;

export const galeTrials = ['Pilgrim’s path', 'The two pennants', 'Crimson ropes', 'The turning fan'] as const;
export const compass = ['north', 'east', 'south', 'west'] as const;
export type Crossing = { a: number; b: number; silk: boolean };
export type Climber = { at: number; flags: number; beat: number };
export type Monastery = {
    start: Climber; summit: number; banners: number[]; shelters: number[]; bridges: Crossing[];
    gusts: number[]; reverse: boolean; limit: number; layout: number;
};

export function atSummit(board: Monastery, state: Climber) {
    return state.at === board.summit && state.flags === (1 << board.banners.length) - 1;
}

// Odd parity among the three pennants reverses the forecast.
function direction(board: Monastery, flags: number) {
    return board.reverse && [1, 2, 4, 7].includes(flags) ? -1 : 1;
}

export function gustAt(board: Monastery, state: Climber, ahead = 0) {
    return board.gusts[(state.beat + direction(board, state.flags) * ahead + 4) % 4]!;
}

export function bridgeDirection(from: number, to: number) {
    return [-4, 1, 4, -1].indexOf(to - from);
}

// Waiting on the same tile spends a beat and requires a roof. Plain
// bridges hold in a crosswind. Red silk requires a following wind.
export function climb(board: Monastery, state: Climber, to: number): Climber | null {
    if (atSummit(board, state)) return null;
    if (state.at === to) {
        if (!board.shelters.includes(to)) return null;
    } else {
        const edge = board.bridges.find(({ a, b }) => a === state.at && b === to || b === state.at && a === to);
        if (!edge) return null;
        const dir = bridgeDirection(state.at, to);
        const gust = gustAt(board, state);
        if (edge.silk ? gust !== dir : gust === (dir + 2) % 4) return null;
    }
    const index = board.banners.indexOf(to);
    const flags = state.flags | (index < 0 ? 0 : 1 << index);
    return { at: to, flags, beat: (state.beat + direction(board, flags) + 4) % 4 };
}

// Includes forecast position and captured flags in the visited key.
// Revisiting the same roof at a new beat can be the only route upward.
export function mountainRoute(board: Monastery, start = board.start): number[] | null {
    const queue = [{ state: start, path: [] as number[] }];
    const seen = new Set<number>();
    for (const { state, path } of queue) {
        if (atSummit(board, state)) return path;
        const key = (state.flags * 4 + state.beat) * 16 + state.at;
        if (seen.has(key)) continue;
        seen.add(key);
        for (const delta of [-4, -1, 1, 4, 0]) {
            const to = state.at + delta;
            const next = climb(board, state, to);
            if (next) queue.push({ state: next, path: [...path, to] });
        }
    }
    return null;
}

export function monasteryChart(layout: number, mirror: boolean, weather: number, phase: number): Monastery {
    const flip = (i: number) => mirror ? i ^ 3 : i;
    const bridges: Crossing[] = [];
    const shelters = new Set([13, 1, 4, 7, 8, 11]);
    for (let i = 0; i < 16; i++) {
        if (i % 4 !== 3) bridges.push({ a: flip(i), b: flip(i + 1), silk: false });
    }
    for (const [row, cols] of passes[layout]!.entries()) {
        for (const col of cols) {
            const top = 4 * row + col;
            const silk = phase >= 2 && row === 1;
            bridges.push({ a: flip(top), b: flip(top + 4), silk });
            if (silk) { shelters.add(top); shelters.add(top + 4); }
        }
    }
    const banners = phase === 0 ? [7] : phase === 3 ? [11, 4, 3] : [8, 7];
    const gusts = [[2, 1, 0, 3], [3, 2, 0, 1], [1, 0, 2, 3], [2, 3, 1, 0]][weather]!;
    const board: Monastery = {
        layout, start: { at: flip(13), beat: 0, flags: 0 }, summit: flip(1),
        banners: banners.map(flip), shelters: [...shelters].map(flip), bridges, gusts,
        reverse: phase === 3, limit: 0,
    };
    if (phase) board.limit = mountainRoute(board)!.length + (4 - phase);
    return board;
}

export function monastery(token: string, phase: number) {
    let seed = 2166136261;
    for (const c of 'abbot-v1:' + token + ':' + phase) seed = Math.imul(seed ^ c.charCodeAt(0), 16777619);
    return monasteryChart((seed >>> 5) % passes.length, !!(seed & 1), (seed >>> 1) % 4, phase);
}

export function validAscent(token: string, phase: number, steps: unknown) {
    if (!Number.isInteger(phase) || !galeTrials[phase] || !Array.isArray(steps) || !steps.length || steps.length > 128) return false;
    const board = monastery(token, phase);
    if (board.limit && steps.length > board.limit) return false;
    let state = board.start;
    for (const tile of steps) {
        if (!Number.isInteger(tile) || tile < 0 || tile > 15) return false;
        const next = climb(board, state, tile);
        if (!next) return false;
        state = next;
    }
    return atSummit(board, state);
}
