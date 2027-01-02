export const STAIR_SIGNS = ['Heron', 'Bell', 'Cedar', 'Rain'] as const;
export type StairSign = typeof STAIR_SIGNS[number];
type TabletOrder = [StairSign, StairSign, StairSign, StairSign];
type Rule = { left: StairSign; right: StairSign; relation: 'next' | 'before' | 'between' };

export function stairRuleFits({ left, right, relation }: Rule, tablets: readonly StairSign[]) {
    const a = tablets.indexOf(left), b = tablets.indexOf(right);
    if (a < 0 || b < 0) return false;
    return relation === 'next' ? b === a + 1 : relation === 'before' ? a < b : Math.abs(a - b) === 2;
}

export function stairRuleText({ left, right, relation }: Rule) {
    if (relation === 'between') return 'One tablet sits between ' + left + ' and ' + right + '.';
    if (relation === 'next') return right + ' follows ' + left + ' immediately.';
    return left + ' comes before ' + right + '.';
}

// Each pair of inscriptions admits exactly one of the 24 permutations.
// Deeper floors trade explicit neighbors for relative positions and spacing.
function inscriptions(floor: number, [a, b, c, d]: TabletOrder): [Rule[], Rule[]] {
    const next = (left: StairSign, right: StairSign): Rule => ({ left, right, relation: 'next' });
    const before = (left: StairSign, right: StairSign): Rule => ({ left, right, relation: 'before' });
    const between = (left: StairSign, right: StairSign): Rule => ({ left, right, relation: 'between' });
    switch (floor) {
        case 1: return [[next(c, d)], [next(a, b), before(b, c)]];
        case 2: return [[before(b, d), before(a, c)], [next(b, c)]];
        case 3: return [[between(c, a)], [before(a, d), next(b, c)]];
        case 4: return [[before(c, d), before(a, b)], [between(d, b), before(a, d)]];
        default: return [[between(a, c), before(c, d)], [before(b, c), before(a, d)]];
    }
}

export function stairCipher(seed: string, floor: number, stairTiles: number[]) {
    if (stairTiles.length < 2) return null;
    let hash = 2166136261;
    for (const ch of seed + '/' + floor) hash = Math.imul(hash ^ ch.charCodeAt(0), 16777619) >>> 0;
    const pick = (n: number) => {
        hash = (Math.imul(hash, 1664525) + 1013904223) >>> 0;
        return Math.floor(hash * n / 4294967296);
    };
    const signs = [...STAIR_SIGNS];
    const draw = () => signs.splice(pick(signs.length), 1)[0]!;
    const order: TabletOrder = [draw(), draw(), draw(), draw()];
    const stairs = stairTiles.map((tile, i) => ({ tile, number: i + 1 }));
    const first = stairs.splice(pick(stairs.length), 1)[0]!;
    const second = stairs[pick(stairs.length)]!;
    const rules = inscriptions(floor, order);
    const clues = [first, second].map((stair, i) => ({
        ...stair, rules: rules[i]!, text: rules[i]!.map(stairRuleText).join(' '),
    }));
    return { order, clues };
}

// Return a single turn at a time. A rubbing is a bearing, never a map reveal or a move.
export function stairLeg(mask: string, width: number, start: number, goal: number) {
    if (!Number.isInteger(width) || width <= 0 || mask[start] !== '1' || mask[goal] !== '1') return null;
    if (start === goal) return { delta: 0, count: 0, direction: '', total: 0, text: 'Here' };
    const queue = [goal];
    const distance = new Int32Array(mask.length).fill(-1);
    distance[goal] = 0;
    const dirs = width === 1 ? [[-1, 'north'], [1, 'south']] as const : [[-width, 'north'], [1, 'east'], [width, 'south'], [-1, 'west']] as const;
    const adjacent = (a: number, b: number) => Math.abs(a % width - b % width) + Math.abs(Math.floor(a / width) - Math.floor(b / width)) === 1;
    for (let i = 0; i < queue.length; i++) {
        const tile = queue[i]!;
        if (tile === start) break;
        for (const [delta] of dirs) {
            const next = tile + delta;
            if (mask[next] !== '1' || distance[next] !== -1 || !adjacent(tile, next)) continue;
            distance[next] = distance[tile]! + 1;
            queue.push(next);
        }
    }
    if (distance[start]! < 0) return null;
    const [delta, name] = dirs.find(([d]) => adjacent(start, start + d) && distance[start + d] === distance[start]! - 1)!;
    let turn = start;
    while (adjacent(turn, turn + delta) && distance[turn + delta] === distance[turn]! - 1 && turn !== goal) turn += delta;
    const count = Math.abs((turn - start) / delta), total = distance[start]!;
    const text = count + ' ' + name + ' · ' + total + (total === 1 ? ' step away' : ' steps away');
    return { delta, count, direction: name, total, text };
}

export function stairBearing(mask: string, width: number, start: number, goal: number) {
    return stairLeg(mask, width, start, goal)?.text ?? '';
}
