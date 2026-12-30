import { crossing, reachedPier, tideMoves, traceStroke, type Boat, type Shrine, type TideMove } from '../../../shared/bell-shrine';

import { arrows, tilePosition } from './trial-grid';

const landmarks: Record<string, string> = { L: 'the arch', H: 'the reef', D: 'the pier', S: 'the launch', P: 'the lotus' };
export const tideAction = (boat: Boat) => boat.high ? 'Lower tide' : 'Raise tide';
const rows = tideMoves.slice(0, 4);

// Plot only the water connected to the boat right now. A current and its
// landing share a stroke. Every new bell ends a leg, even before a surge.
export function sailingRoutes(chart: Shrine, boat: Boat, left: number) {
    const routes = new Map<number, TideMove[]>();
    const queue = [{ at: boat, moves: [] as TideMove[] }];
    for (const { at, moves } of queue) {
        if (moves.length >= left || at.rung !== boat.rung) continue;
        for (const move of rows) {
            const drift: number[] = [];
            const { next } = traceStroke(chart, at, move, drift);
            if (!next || next.tile === boat.tile) continue;
            const path = [...moves, move];
            for (const tile of drift) if (!routes.has(tile)) routes.set(tile, path);
            if (!routes.has(next.tile)) {
                routes.set(next.tile, path);
                queue.push({ at: next, moves: path });
            }
        }
    }
    return routes;
}

// The lotus marks a safe stop. Any clear water in that basin also works.
export function stairLesson(chart: Shrine, boat: Boat, routes: Map<number, TideMove[]>): [string, string] {
    const cell = chart.cells[boat.tile];
    if (routes.has(chart.cells.indexOf('D'))) return ['D', 'Tap the pier to land.'];
    if (boat.high) return cell === '1' || cell === 'H' ? ['P', 'Tap the lotus across the reef.']
        : ['tide', 'Lower tide to open the arch.'];
    if (cell === '1') return ['tide', 'Bell 1 rings. Tap Raise tide to cover the reef.'];
    return ['1', boat.rung ? 'Return to the bell.' : 'Tap the bell to ride the current.'];
}

const landing = (chart: Shrine, tile: number) => {
    const cell = chart.cells[tile]!;
    return landmarks[cell] ?? (Number(cell) ? 'bell ' + cell : tilePosition(tile));
};

export function readStroke(chart: Shrine, boat: Boat, move: TideMove) {
    const drift: number[] = [];
    const { next, blocked } = traceStroke(chart, boat, move, drift);
    const against = drift.length ? 'Current hits ' : 'Blocked by ';
    const obstacle = blocked && ({
        moored: 'Moored.',
        shore: against + 'the shore.',
        rock: against + 'a rock.',
        return: 'The current pushes you back. Reverse the tide.',
        arch: 'Lower tide to clear the arch.',
        reef: 'Raise tide to cover the reef.',
        shallow: 'Leave ' + landing(chart, boat.tile) + ' to change tide.',
        loop: 'Circular current.',
    })[blocked];
    const ride = next && drift.length ? 'Current carries you to ' + landing(chart, next.tile) + '.' : '';
    return { next, drift, obstacle, ride };
}

export function landingNote(chart: Shrine, boat: Boat, next: Boat, ride: string) {
    if (reachedPier(chart, next)) return 'Moored at the pier.';
    if (boat.tile === next.tile) return (next.high ? 'Reefs open.' : 'Arches open.') + ' Currents reverse.';
    const cell = chart.cells[next.tile]!;
    if (next.rung > boat.rung) return 'Bell ' + next.rung + ' rings.' + (chart.surge ? ' The tide turns ' + (next.high ? 'high.' : 'low.') : '')
        + (next.rung === chart.bells ? ' Head for the pier.' : '');
    if (cell === 'D' || Number(cell) > boat.rung) return (cell === 'D' ? 'Pier sealed.' : 'Bell ' + cell + ' stays silent.')
        + ' Ring bell ' + (boat.rung + 1) + ' first.';
    return ride;
}

export function crossingHint(chart: Shrine, boat: Boat, left: number, history: readonly Boat[] = []) {
    const path = crossing(chart, boat);
    if (!path?.length || path.length > left) {
        // Find the most recent position that can still make the pier.
        for (let undo = 1; undo < history.length; undo++) {
            const route = crossing(chart, history[history.length - 1 - undo]!);
            if (route && route.length <= left + undo) {
                const amount = undo === 1 ? 'one stroke' : undo + ' strokes';
                return { move: undefined, text: 'Undo ' + amount + ' to finish in time.' };
            }
        }
        return { move: undefined, text: 'Undo or reset.' };
    }
    const move = path[0]!;
    const row = move === 'tide' ? path[1]! : move;
    const start = move === 'tide' ? { ...boat, high: !boat.high } : boat;
    const { next, drift } = readStroke(chart, start, row);
    const goal = landing(chart, next!.tile);
    const direction = row + ' ' + arrows[tideMoves.indexOf(row)];
    if (move === 'tide') {
        const reason = drift.length ? 'reverse the current' : start.high ? 'cover the reef' : 'clear the arch';
        return { move, text: tideAction(boat) + ' to ' + reason + ', then row ' + direction + ' to ' + goal + '.' };
    }
    return { move, text: 'Row ' + direction + (drift.length ? ' and ride the current to ' : ' to ') + goal + '.' };
}
