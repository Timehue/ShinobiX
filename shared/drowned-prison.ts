import { isHollowHoundEncounterId, type HollowGateHoundKind } from './hollow-gate-contract.js';

export const prisonSpirits = ['Chainbound', 'Lantern Thief', 'Undertow', 'Iron Bailiff', 'Toll Collector'] as const;
export const ferryman = 'The Ferryman';
export const prisonArt = (boss: boolean) => boss ? '/underground/ferryman-v1.webp' : '/underground/escaped-spirit-v1.webp';
export function prisonName(floor: number, kind: HollowGateHoundKind) {
    if (kind === 'boss') return ferryman;
    return (kind === 'elite' ? 'Elite ' : kind === 'ambush' ? 'Ambushing ' : '') + prisonSpirits[floor - 1];
}

export function prisonDuelArt(id: string, name: string) {
    if (!isHollowHoundEncounterId(id)) return;
    if (name === ferryman) return prisonArt(true);
    if (prisonSpirits.some(spirit => name.includes(spirit))) return prisonArt(false);
}

export type Sluices = { wheels: number[]; opened: number[]; current: number };
type Board = { width: number; walkable: string; spawn: { x: number; y: number }; nodes: Record<string, string> };

/** Put the wheels near different thirds of the actual stair route. Prefer an
 * alcove one pace off the route, so the party can save the water for later. */
export function placeRouteSites(board: Board, reserved: ReadonlySet<number>): number[] {
    const { width, walkable, spawn, nodes } = board;
    const start = spawn.y * width + spawn.x;
    const adjacent = (n: number) => [n - width, n + width, ...(n % width ? [n - 1] : []), ...(n % width < width - 1 ? [n + 1] : [])]
        .filter(t => walkable[t] === '1');
    const queue = [start], parent = new Map([[start, -1]]);
    for (let i = 0; i < queue.length; i++) {
        const n = queue[i]!;
        for (const t of adjacent(n)) if (!parent.has(t)) { parent.set(t, n); queue.push(t); }
    }
    const end = queue.find(t => nodes[t] === 'boss' || nodes[t] === 'descend') ?? queue[queue.length - 1]!;
    const route: number[] = [];
    for (let n = end; n >= 0; n = parent.get(n)!) route.push(n);
    route.reverse();
    const wheels: number[] = [];
    const clear = (t: number) => !reserved.has(t) && !nodes[t] && t !== start && !adjacent(start).includes(t)
        && !wheels.includes(t) && !wheels.some(w => adjacent(w).includes(t));
    for (const part of [0.28, 0.72]) {
        const goal = Math.floor(route.length * part);
        const ordered = route.map((t, i) => ({ t, d: Math.abs(i - goal) })).sort((a, b) => a.d - b.d);
        const wheel = ordered.filter(o => o.d <= 4).flatMap(o => adjacent(o.t)).find(t => !route.includes(t) && clear(t))
            ?? ordered.find(o => clear(o.t))?.t ?? queue.find(clear);
        if (wheel !== undefined) wheels.push(wheel);
    }
    return wheels;
}

export function placeSluices(board: Board, reserved: ReadonlySet<number>): Sluices {
    return { wheels: placeRouteSites(board, reserved), opened: [], current: 0 };
}

export function turnSluices(state: Sluices, tile: number): Sluices {
    if (state.wheels.includes(tile) && !state.opened.includes(tile)) {
        return { ...state, opened: [...state.opened, tile], current: state.current + 3 };
    }
    return state.current ? { ...state, current: state.current - 1 } : state;
}
