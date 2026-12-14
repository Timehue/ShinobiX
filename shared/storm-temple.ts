// Each letter marks a pair of drums. Copper rails carry current straight,
// and the insulated crossing takes one line on each axis.
export const stormTrials = ['The silent drums', 'Four echoes', 'Copper channels', 'Eye of the storm'];
export const drumNames = ['Sun', 'Crescent', 'Mountain', 'Star'];
export type StormBoard = { cells: string; width: number; pairs: string; length: number };
export type Circuits = number[][];

const patterns = [
    [
        'AC...AB.B...C...',
        '...BC.....A.CA.B',
        'AB.B.A....C.C...',
        '..B....BCA..A.C.',
        '...BB.ACA.C.....',
        '.CB....B.A....AC',
    ],
    [
        '.......DA...A..CB.B...CD.',
        '..C.C......A..B..D..DAB..',
        '..C.C.D.BA.B.......A..D..',
        '....D....BC..B......CDA.A',
        '.DC.B.C.BA...D..........A',
        '......D.B.A.BD.CA....C...',
    ],
    [
        '.-...|C.....C..ADB.D..A.B',
        '..-.D.C.BA...A..CBD....-.',
        'C.C.......|...D|.A.BDB..A',
        '...-.DB.B..CA..CA...D-...',
        '.....D..B....|.CACB.A.D-.',
        '.-...DB|A......B...AD.C.C',
    ],
    [
        'DC-.C.B....-+...A..D..A.B',
        '..C-C...AD.A+.|.....D.B.B',
        '..C.D|B.....+....C..BDA-A',
        'D.....B.C.B.+..D.C||A.A..',
        '..B.A...|..B+.A.D.C..-.DC',
        '....D.A...|C+.B.DAC|..B..',
    ],
];

export function stormChart(phase: number, layout: number, turns: number): StormBoard {
    const width = phase === 0 ? 4 : 5;
    let cells = patterns[phase]![layout]!;
    for (let t = 0; t < turns; t++) {
        cells = Array.from(cells, (_, i) => {
            const c = cells[(width - 1 - i % width) * width + Math.floor(i / width)]!;
            return c === '-' ? '|' : c === '|' ? '-' : c;
        }).join('');
    }
    return { cells, width, pairs: phase ? 'ABCD' : 'ABC', length: cells.length + Number(cells.includes('+')) };
}

export function stormTemple(token: string, phase: number) {
    let seed = 2166136261;
    for (const c of 'lynx-v1:' + token + ':' + phase) seed = Math.imul(seed ^ c.charCodeAt(0), 16777619);
    return stormChart(phase, (seed >>> 4) % 6, (seed >>> 1) % 4);
}

export function openLine(board: StormBoard, lines: Circuits) {
    const line = lines.at(-1);
    return line && (line.length === 1 || board.cells[line[0]!] !== board.cells[line.at(-1)!]) ? line : undefined;
}

export function charged(board: StormBoard, lines: Circuits) {
    return lines.length === board.pairs.length && !openLine(board, lines)
        && lines.reduce((n, line) => n + line.length, 0) === board.length;
}

export function conduct(board: StormBoard, lines: Circuits, tile: number): Circuits | null {
    const { width, cells, pairs } = board;
    if (!Number.isInteger(tile) || tile < 0 || tile >= cells.length) return null;
    const mark = cells[tile]!;
    const line = openLine(board, lines);
    if (mark !== '+' && lines.some(path => path.includes(tile))) return null;
    if (!line) return pairs.includes(mark) ? [...lines, [tile]] : null;
    const prev = line.at(-1)!;
    const delta = tile - prev;
    const horizontal = Math.abs(delta) === 1;
    if (horizontal ? Math.floor(tile / width) !== Math.floor(prev / width) : Math.abs(delta) !== width) return null;
    if (pairs.includes(mark) && mark !== cells[line[0]!]) return null;
    if ((mark === '-' && !horizontal) || (mark === '|' && horizontal)) return null;
    // Each passage through the crossing consumes both neighboring tiles.
    // They cannot be used a second time, even from the opposite end.
    if (mark === '+' && line.includes(tile)) return null;
    if ('+-|'.includes(cells[prev]!) && delta !== prev - line.at(-2)!) return null;
    return [...lines.slice(0, -1), [...line, tile]];
}

// Hints search from the player's actual wiring. At an idle drum we can
// fix the next pair and its direction without losing any valid solutions.
export function stormRoute(board: StormBoard, lines: Circuits = []): number[] | null {
    const route: number[] = [];
    function visit(current: Circuits): boolean {
        if (charged(board, current)) return true;
        const head = openLine(board, current)?.at(-1);
        const options = head == null
            ? [Array.from(board.cells).findIndex((m, i) => board.pairs.includes(m) && !current.some(line => line.includes(i)))]
            : [head - board.width, head + 1, head + board.width, head - 1];
        for (const tile of options) {
            const next = conduct(board, current, tile);
            if (!next) continue;
            route.push(tile);
            if (visit(next)) return true;
            route.pop();
        }
        return false;
    }
    return visit(lines) ? route : null;
}

export function validStorm(token: string, phase: number, steps: unknown) {
    if (!Number.isInteger(phase) || !stormTrials[phase] || !Array.isArray(steps)) return false;
    const board = stormTemple(token, phase);
    if (steps.length !== board.length) return false;
    let lines: Circuits = [];
    for (const tile of steps) {
        const next = conduct(board, lines, tile);
        if (!next) return false;
        lines = next;
    }
    return charged(board, lines);
}
