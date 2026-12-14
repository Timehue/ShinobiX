// A turn rotates a stone clockwise. A live joint needs reciprocal openings.
// Only the indices of turns travel over the wire. No client-supplied heat or wins.
export const NORTH = 1, EAST = 2, SOUTH = 4, WEST = 8;
export const rotateStone = (ports: number) => ((ports << 1) & 15) | (ports >> 3);
export const forgePhases = [
    { name: 'Twin flues', target: 3, limit: 0 },
    { name: 'Rising smoke', target: 1, limit: 4 },
    { name: 'Falling ash', target: 2, limit: 5 },
    { name: 'Heart of the kiln', target: 3, limit: 6 },
] as const;

export function furnaceHeat(stones: readonly number[]) {
    const hot = new Set<number>();
    if (stones[4]! & WEST) hot.add(4);
    for (const i of hot) {
        const piece = stones[i]!;
        if (i >= 4 && piece & NORTH && stones[i - 4]! & SOUTH) hot.add(i - 4);
        if (i < 8 && piece & SOUTH && stones[i + 4]! & NORTH) hot.add(i + 4);
        if (i % 4 !== 3 && piece & EAST && stones[i + 1]! & WEST) hot.add(i + 1);
        if (i % 4 !== 0 && piece & WEST && stones[i - 1]! & EAST) hot.add(i - 1);
    }
    const lit = (hot.has(3) && stones[3]! & EAST ? 1 : 0) | (hot.has(11) && stones[11]! & EAST ? 2 : 0);
    return { hot, lit };
}

export function furnaceBoard(token: string, phase: number) {
    let seed = 2166136261;
    for (const c of 'kiln-v1:' + token + ':' + phase) seed = Math.imul(seed ^ c.charCodeAt(0), 16777619);
    const roll = (n: number) => {
        seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
        return Math.floor(seed / 4294967296 * n);
    };
    const { limit, target } = forgePhases[phase]!;
    const split = roll(3);
    const stones = Array.from({ length: 12 }, () => [3, 6, 9, 12, 5, 10][roll(6)]!);
    const route: number[] = [];
    function lay(i: number, ports: number) {
        route.push(i);
        stones[i] = ports;
    }
    for (let x = 0; x < split; x++) lay(x + 4, EAST | WEST);
    lay(split + 4, WEST | NORTH | SOUTH);
    for (const [row, corner] of [[0, SOUTH], [8, NORTH]] as const) {
        const feed = target & (row ? 2 : 1);
        // A closed branch faces away from the fork. Its elbow is part of
        // the challenge too, so blindly opening both flues costs a beat.
        lay(row + split, feed ? corner | EAST : rotateStone(corner | EAST));
        for (let x = split + 1; x < 4; x++) lay(row + x, WEST | EAST);
    }
    // Each disruption is one reverse turn from a constructive solution.
    // Always disturb the fork. In rounds 1 and 2 also open the forbidden branch.
    const faults = new Set([split + 4, target === 2 ? 11 : 3]);
    if (target === 3) faults.add(11);
    if (target !== 3) faults.add(split + (target === 1 ? 8 : 0));
    const count = limit || route.length - 1;
    while (faults.size < count) faults.add(route[roll(route.length)]!);
    for (const i of faults) stones[i] = rotateStone(rotateStone(rotateStone(stones[i]!)));
    return stones;
}

export function validFurnaceTurns(token: string, phase: number, turns: unknown) {
    const round = forgePhases[phase];
    if (!round || !Array.isArray(turns) || turns.length > (round.limit || 36)) return false;
    const stones = furnaceBoard(token, phase);
    for (const i of turns) {
        if (!Number.isInteger(i) || i < 0 || i >= stones.length) return false;
        stones[i] = rotateStone(stones[i]!);
    }
    return furnaceHeat(stones).lit === round.target;
}
