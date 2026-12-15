import { furnaceBoard, forgePhases, rotateStone } from './fox-furnace.js';

// Trace from the brass fork using only the openings visible on the stones.
export function routeFurnace(token: string, phase: number) {
    const stones = furnaceBoard(token, phase);
    const split = stones.findIndex(mask => [7,11,13,14].includes(mask)) - 4;
    const turns: number[] = [];
    function point(i: number, ports: number) {
        if (stones[i] === ports) return;
        if (rotateStone(stones[i]!) !== ports) throw new Error('No one-turn route at ' + i);
        turns.push(i);
    }
    const target = forgePhases[phase]!.target;
    for (let x = 0; x < split; x++) point(x + 4, 10);
    point(split + 4, 13);
    point(split, target & 1 ? 6 : 12);
    point(split + 8, target & 2 ? 3 : 6);
    for (let x = split + 1; x < 4; x++) { point(x, 10); point(x + 8, 10); }
    return turns;
}
