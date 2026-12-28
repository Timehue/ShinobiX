// Low water uncovers arches (L), high water covers reefs (H). Arrows
// describe the ebb. A stroke into a current carries the boat to still water.
export const tideMoves = ['north', 'east', 'south', 'west', 'tide'] as const;
export type TideMove = typeof tideMoves[number];
export const flows = '^>v<';

const passages = [
    { name: 'The drowned stair', slack: 0, charts: [
        // Ride the low channel to the bell. Cross the reef at high water,
        // then stop in the far pool to lower the water for the last arch.
        ['DLP..', '##H#.', '##1H.', '##^##', 'SL.##'],
        ['..PLD', '...##', 'H####', '1<.##', '##.LS'],
    ] },
    { name: 'Undertow', slack: 3, charts: [
        // The first bell sits upstream on the return trip. Reverse the
        // current, row back, then find a low passage to the second basin.
        ['D.H2.', '..#..', '#L###', '.S>>1', '..###'],
        ['D#1..', 'H#^..', '.#^##', '2<..L', '###HS'],
    ] },
    { name: 'The answering bell', slack: 2, charts: [
        ['1<..S', 'H##L.', '.#2>.', '^#L##', '..D##'],
        ['S.#D.', '#L#L#', '.>.2.', '.##H#', '1.>>.'],
    ] },
    { name: 'Last crossing', slack: 1, charts: [
        ['3.H.2', '^##L.', '.<.>.', 'L#H#^', 'S.1.D'],
        ['D.>1.', 'L##H#', '3<..S', '.#L#.', '..>2.'],
    ] },
] as const;
export const shrineRounds = passages.length;
export type Boat = { tile: number; high: boolean; rung: number };
export type Shrine = {
    name: string; cells: string; start: Boat; bells: number; surge: boolean; limit: number;
};

export function currentAt(cell: string, high: boolean) {
    const flow = flows.indexOf(cell);
    return flow < 0 ? -1 : (flow + (high ? 2 : 0)) % 4;
}

export function reachedPier(chart: Shrine, boat: Boat) {
    return boat.rung === chart.bells && chart.cells[boat.tile] === 'D';
}

function neighbour(tile: number, direction: number) {
    if (direction === 1 && tile % 5 === 4 || direction === 3 && tile % 5 === 0) return -1;
    return tile + [-5, 1, 5, -1][direction]!;
}

type Block = 'moored' | 'shore' | 'rock' | 'return' | 'arch' | 'reef' | 'shallow' | 'loop';
export type Stroke = { next: Boat; blocked?: never } | { next: null; blocked: Block };

// The preview and the server replay must stop at exactly the same landing.
// Only the board needs to collect the intervening arrows.
export function traceStroke(chart: Shrine, boat: Boat, move: TideMove, drift?: number[]): Stroke {
    if (reachedPier(chart, boat)) return { next: null, blocked: 'moored' };
    if (move === 'tide') {
        return 'HL'.includes(chart.cells[boat.tile]!) ? { next: null, blocked: 'shallow' } : { next: { ...boat, high: !boat.high } };
    }
    let dir = tideMoves.indexOf(move);
    if (dir < 0) return { next: null, blocked: 'shore' };
    let tile = boat.tile;
    // Reject currents that run aground, return to the start or form a loop.
    for (let i = 0; i < chart.cells.length; i++) {
        tile = neighbour(tile, dir);
        const cell = chart.cells[tile];
        if (!cell) return { next: null, blocked: 'shore' };
        if (cell === '#') return { next: null, blocked: 'rock' };
        if (tile === boat.tile) return { next: null, blocked: 'return' };
        if (cell === (boat.high ? 'L' : 'H')) return { next: null, blocked: boat.high ? 'arch' : 'reef' };
        dir = currentAt(cell, boat.high);
        if (dir >= 0) { drift?.push(tile); continue; }
        const ring = cell === String(boat.rung + 1);
        return { next: { tile, high: ring && chart.surge ? !boat.high : boat.high, rung: boat.rung + Number(ring) } };
    }
    return { next: null, blocked: 'loop' };
}

export function rowBoat(chart: Shrine, boat: Boat, move: TideMove): Boat | null {
    return traceStroke(chart, boat, move).next;
}

// The shortest legal crossing sets the Heron's stroke budget. This also
// supports a hint from the current position, including off-route choices.
export function crossing(chart: Shrine, start = chart.start): TideMove[] | null {
    const queue = [{ boat: start, moves: [] as TideMove[] }];
    const seen = new Set<number>();
    for (const { boat, moves } of queue) {
        if (reachedPier(chart, boat)) return moves;
        const key = (boat.rung * 2 + Number(boat.high)) * 25 + boat.tile;
        if (seen.has(key)) continue;
        seen.add(key);
        for (const move of tideMoves) {
            const next = rowBoat(chart, boat, move);
            if (next) queue.push({ boat: next, moves: [...moves, move] });
        }
    }
    return null;
}

export function bellShrine(token: string, phase: number): Shrine {
    const round = passages[phase]!;
    let seed = 2166136261;
    for (const c of 'shrine-v1:' + token + ':' + phase) seed = Math.imul(seed ^ c.charCodeAt(0), 16777619);
    const turns = (seed >>> 8) % 4, mirror = !!(seed & 4);
    const initial = round.charts[seed & 1]!.join('');
    const tiles: string[] = [];
    [...initial].forEach((cell, i) => {
        let x = i % 5, y = Math.floor(i / 5);
        let dir = flows.indexOf(cell);
        if (mirror) {
            x = 4 - x;
            if (dir === 1 || dir === 3) dir = 4 - dir;
        }
        for (let j = 0; j < turns; j++) [x, y] = [4 - y, x];
        tiles[5 * y + x] = dir < 0 ? cell : flows[(dir + turns) % 4]!;
    });
    const cells = tiles.join('');
    const chart: Shrine = {
        name: round.name, cells, start: { tile: cells.indexOf('S'), high: false, rung: 0 },
        bells: cells.match(/[123]/g)!.length, surge: phase >= 2, limit: 0,
    };
    if (phase) chart.limit = crossing(chart)!.length + round.slack;
    return chart;
}

export function validCrossing(token: string, phase: number, moves: unknown) {
    if (!Number.isInteger(phase) || !passages[phase] || !Array.isArray(moves) || !moves.length || moves.length > 128) return false;
    const chart = bellShrine(token, phase);
    if (chart.limit && moves.length > chart.limit) return false;
    let boat = chart.start;
    for (const move of moves) {
        if (!tideMoves.includes(move)) return false;
        const next = rowBoat(chart, boat, move);
        if (!next) return false;
        boat = next;
    }
    return reachedPier(chart, boat);
}
