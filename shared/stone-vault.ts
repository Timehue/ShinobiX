export const vaultTrials = ['The sunken seal', 'Twin foundations', 'The counterweight', 'Three houses'];
export type MasonState = { at: number; stones: number[] };
export type StoneVault = { walls: number[]; plates: number[]; gate: number; marked: boolean; start: MasonState };

// @ traveler, # masonry, | portcullis, A–C weights, a–c pressure plates.
// In the last chamber each carved weight belongs to its own house.
const plans = [
    [
        '.a.#. ..@A. ..... #.#.. .....',
        '..... @.A.# ...#. ..... .a..#',
        '..... .@... .##.. ##.A. ..a..',
        '.#... ..... .@..a ...A# ....#',
        '.@... .A... ..... #.a.. .##..',
        '#..a. ....# ....# .#A.# @....',
    ], [
        '@...# .a.A. #..B. b.... .#...',
        '.#..a ...A# .#... .B.b. #...@',
        '.##.. .A@.. ..... #bBa. .....',
        '#..@. #A... ..... ba.B. .....',
        '...## .A..a ....# ..B#. b...@',
        '.b..# #..a. @A.B. .#..# .....',
    ], [
        '.a#.. .A|.. ..#.. .B#.b @.#..',
        '..#.. .B#.. @.|.. .A#.b .a#..',
        '..#.. .B#.b .@|.. .A#.. .a#..',
        '.a#.. .A|.. ..#.b .B#.. @.#..',
        '.a#.. .A#.. ..|.. .B#.. @.#.b',
        '.a#.. @B#.. ..|b. .A#.. ..#..',
    ], [
        '..#.b .C#.c .@#.. .A|B. .a#..',
        '.a#c. @A|b. ..#.. .B#C. ..#..',
        '..#.. .C#.c ..|B. @A#.. .a#.b',
        '.a#.b .A|.. ..#c. .B#C. @.#..',
        '..#.b .C#.. ..|Bc @A#.. .a#..',
        '..#.b .B|C. .@#.. .A#.c .a#..',
    ],
];

export function vaultPlan(phase: number, layout: number, turn: number): StoneVault {
    const cells = plans[phase]![layout]!.replaceAll(' ', '');
    function rotate(tile: number) {
        if (tile < 0) return -1;
        for (let i = 0; i < turn; i++) tile = tile % 5 * 5 + 4 - Math.floor(tile / 5);
        return tile;
    }
    const find = (glyph: string) => rotate(cells.indexOf(glyph));
    return {
        walls: [...cells].flatMap((cell, i) => cell === '#' ? [rotate(i)] : []),
        plates: [...'abc'].map(find).filter(p => p !== -1),
        gate: find('|'), marked: phase === 3,
        start: { at: find('@'), stones: [...'ABC'].map(find).filter(p => p !== -1) },
    };
}

export function stoneVault(token: string, phase: number) {
    let seed = 2166136261;
    for (const c of 'mason-v1:' + token + ':' + phase) seed = Math.imul(seed ^ c.charCodeAt(0), 16777619);
    return vaultPlan(phase, (seed >>> 6) % 6, (seed >>> 2) % 4);
}

export function pressed(v: StoneVault, state: MasonState, i: number) {
    return v.marked ? state.stones[i] === v.plates[i] : state.stones.includes(v.plates[i]!);
}

export function vaultSolved(v: StoneVault, state: MasonState) {
    return v.plates.every((_, i) => pressed(v, state, i));
}

export function shiftStone(v: StoneVault, state: MasonState, to: number): MasonState | null {
    function open(a: number, b: number) {
        const d = Math.abs(b - a);
        return b >= 0 && b < 25 && (d === 5 || (d === 1 && Math.floor(a / 5) === Math.floor(b / 5)))
            && !v.walls.includes(b) && (b !== v.gate || pressed(v, state, 0));
    }
    if (!Number.isInteger(to) || !open(state.at, to) || vaultSolved(v, state)) return null;
    const index = state.stones.indexOf(to);
    if (index === -1) return { at: to, stones: state.stones };
    const beyond = to + (to - state.at);
    if (!open(to, beyond) || state.stones.includes(beyond)) return null;
    const stones = state.stones.slice();
    stones[index] = beyond;
    return { at: to, stones };
}

// Shortest remaining walk, retaining the identity of each carved weight.
// A trapped weight may make a position impossible even when the traveler can move.
export function vaultRoute(v: StoneVault, start = v.start): number[] | null {
    const key = (s: MasonState) => s.stones.reduce((n, p) => n * 25 + p, s.at);
    const seen = new Set([key(start)]);
    const queue = [{ state: start, path: [] as number[] }];
    for (const { state, path } of queue) {
        if (vaultSolved(v, state)) return path;
        for (const delta of [-5, 1, 5, -1]) {
            const to = state.at + delta;
            const next = shiftStone(v, state, to);
            if (!next || seen.has(key(next))) continue;
            seen.add(key(next));
            queue.push({ state: next, path: [...path, to] });
        }
    }
    return null;
}

export function validVault(token: string, phase: number, steps: unknown) {
    if (!Number.isInteger(phase) || !vaultTrials[phase] || !Array.isArray(steps) || !steps.length || steps.length > 256) return false;
    const vault = stoneVault(token, phase);
    let state = vault.start;
    for (const to of steps) {
        const next = shiftStone(vault, state, to);
        if (!next) return false;
        state = next;
    }
    return vaultSolved(vault, state);
}
