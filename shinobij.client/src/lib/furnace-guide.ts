import { EAST, WEST, furnaceHeat, rotateStone } from '../../../shared/fox-furnace';

// Rotations on separate stones commute. Test each distinct orientation once,
// starting at the inlet, and stop exploring branches that cannot beat the best.
export function furnaceRoute(stones: readonly number[], target: number, left: number) {
    const order = [4, 5, 6, 7, 0, 8, 1, 9, 2, 10, 3, 11];
    const trial = stones.slice();
    const turns: number[] = [];
    let best: number[] | null = null;
    function visit(slot: number) {
        if (turns.length > left || (best && turns.length >= best.length)) return;
        if (slot === order.length) {
            if (furnaceHeat(trial).lit === target) best = turns.slice();
            return;
        }
        const i = order[slot]!;
        const required = i === 4 ? WEST : (i === 3 && (target & 1)) || (i === 11 && (target & 2)) ? EAST : 0;
        const start = turns.length;
        do {
            if (!required || (trial[i]! & required)) visit(slot + 1);
            trial[i] = rotateStone(trial[i]!);
            turns.push(i);
        } while (trial[i] !== stones[i]);
        turns.length = start;
    }
    visit(0);
    return best as number[] | null;
}

// Keep a real undo history during practice. Four turns on the same tile
// cancel, so the submitted replay always fits the 36-turn proof limit.
export function practiceTurns(turns: readonly number[]) {
    const counts = Array<number>(12).fill(0);
    for (const tile of turns) counts[tile] = (counts[tile]! + 1) % 4;
    return counts.flatMap((n, i) => Array<number>(n).fill(i));
}
