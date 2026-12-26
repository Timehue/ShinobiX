import { crossing, reachedPier, tideMoves, traceStroke, type Boat, type Shrine, type TideMove } from '../../../shared/bell-shrine';

export const tideArrows = ['↑', '→', '↓', '←'];
const landmarks: Record<string, string> = { L: 'the arch', H: 'the reef', D: 'the pier', S: 'the launch' };
export const tideAction = (boat: Boat) => boat.high ? 'Lower tide' : 'Raise tide';
const landing = (chart: Shrine, tile: number) => {
    const cell = chart.cells[tile]!;
    return landmarks[cell] ?? (Number(cell) ? 'bell ' + cell : 'row ' + (1 + Math.floor(tile / 5)) + ', column ' + (1 + tile % 5));
};

export function readStroke(chart: Shrine, boat: Boat, move: TideMove) {
    const drift: number[] = [];
    const { next, blocked } = traceStroke(chart, boat, move, drift);
    const against = drift.length ? 'The current runs into ' : 'That way leads to ';
    const obstacle = blocked && ({
        moored: 'Already at the pier.',
        shore: against + 'the shore.',
        rock: against + 'a rock.',
        return: 'The current pushes you back to this spot. Approach from another side or reverse the tide.',
        arch: 'The water is too high to fit under the arch. Lower the tide first.',
        reef: 'The reef is exposed. Raise the tide to float over it.',
        shallow: 'Move clear of ' + landing(chart, boat.tile) + ' before changing the tide.',
        loop: 'The current circles back on itself.',
    })[blocked];
    const ride = next && drift.length ? 'Current carries you to ' + landing(chart, next.tile) + '.' : '';
    return { next, drift, obstacle, ride };
}

export function landingNote(chart: Shrine, boat: Boat, next: Boat, ride: string) {
    if (reachedPier(chart, next)) return 'All bells rung. The boat is moored at the pier.';
    if (boat.tile === next.tile) return next.high
        ? 'Reefs are covered. Arches close and currents reverse.'
        : 'Arches are clear. Reefs close and currents reverse.';
    const cell = chart.cells[next.tile]!;
    if (next.rung > boat.rung) return 'Bell ' + next.rung + ' rings.' + (chart.surge ? ' The tide turns ' + (next.high ? 'high.' : 'low.') : '')
        + (next.rung === chart.bells ? ' Head for the pier.' : '');
    if (cell === 'D') return 'The pier is still sealed. Ring bell ' + (next.rung + 1) + ' before coming back.';
    if (Number(cell) > boat.rung) return 'Bell ' + cell + ' stays silent. Ring bell ' + (boat.rung + 1) + ' first.';
    if (cell === 'L' || cell === 'H') return 'You’re ' + (next.high ? 'over the reef' : 'under the arch') + '. Row clear to change the tide.';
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
                return { move: undefined, text: 'Too few strokes left. Undo ' + amount + ' to get back within the limit.' };
            }
        }
        return { move: undefined, text: 'No crossing left in time. Undo a stroke or reset.' };
    }
    const move = path[0]!;
    const row = move === 'tide' ? path[1]! : move;
    const start = move === 'tide' ? { ...boat, high: !boat.high } : boat;
    const { next, drift } = readStroke(chart, start, row);
    const goal = landing(chart, next!.tile);
    const direction = row + ' ' + tideArrows[tideMoves.indexOf(row)];
    if (move === 'tide') {
        const reason = drift.length ? 'reverse the current' : start.high ? 'cover the reef' : 'clear the arch';
        return { move, text: tideAction(boat) + ' to ' + reason + ', then row ' + direction + ' to ' + goal + '.' };
    }
    return { move, text: 'Row ' + direction + (drift.length ? ' and ride the current to ' : ' to ') + goal + '.' };
}
