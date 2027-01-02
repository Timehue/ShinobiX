import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { CART_SPEED, cartDistance, cartRollOutMs, pointOnRoad, sharedRoad, tracedLine, type RoadLine } from './merchant-road';
import { MERCHANT_HOP_MS, MERCHANT_STARTS, MERCHANT_VILLAGES, merchantDistance, merchantNeighbours } from './merchant-run';
import { VILLAGE_OUTSKIRTS } from './sector-geo';
import { sectorExits } from './sector-links';

const file = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));
const CART = file('shinobij.client/public/world-figures/cart/');
const roadFiles = readdirSync(CART).filter((name) => /^roads-.*\.json$/.test(name));
const traced = JSON.parse(readFileSync(CART + roadFiles[0]!, 'utf8')) as { source: { paint: string; masks: string }; roads: Record<string, Record<string, number[]>> };
const roadOf = (sector: number, from: number, to: number): RoadLine | null => {
    const ahead = traced.roads[sector]?.[`${from}-${to}`], back = traced.roads[sector]?.[`${to}-${from}`];
    return ahead ? tracedLine(ahead) : back ? tracedLine(back, true) : null;
};
/** Every way through a sector a merchant can take to any village: [sector, came from, goes to]. */
const ways = (() => {
    const seen = new Map<string, [number, number, number]>();
    for (const village of MERCHANT_VILLAGES) {
        const home = VILLAGE_OUTSKIRTS[village]!, open: [number, number][] = MERCHANT_STARTS.map((start) => [start, -1]), done = new Set<string>();
        for (const [here, came] of open) for (const next of here === home ? [] : merchantNeighbours(here)) {
            const key = `${here}:${came}:${next}`;
            if (next === came || merchantDistance(next, home) > merchantDistance(here, home) || done.has(key)) continue;
            done.add(key);
            if (came >= 0) seen.set(key, [here, came, next]);
            open.push([next, here]);
        }
    }
    return [...seen.values()];
})();
const sha = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 16);

test('one road file ships, and the client asks for that one', () => {
    assert.equal(roadFiles.length, 1);
    assert.ok(readFileSync(file('shinobij.client/src/lib/merchant-cart-road.ts'), 'utf8').includes(`'${roadFiles[0]}'`));
});

test('the traced roads belong to the world art and walk masks in this tree', (t) => {
    // The lines are read off the painted world. When it is repainted or its roads move, the cart would roll over
    // grass: run art-source/merchant-cart-v1/trace_roads.py again and look at the proof sheets it draws.
    const canvas = file('shinobij.client/public/world-canvas/');
    if (!existsSync(`${canvas}canvas.json`)) return t.skip('the one-painting world is not in this tree yet');
    const paint = readdirSync(canvas).filter((name) => /^s-.*\.webp$/.test(name)).sort().map((name) => `${name}:${statSync(canvas + name).size}`).join('\n');
    const layouts = JSON.parse(readFileSync(file('shared/sector-floor-layout-data.json'), 'utf8')).layouts as Record<string, { mask: string[] }>;
    const masks = Object.keys(layouts).sort().map((key) => `${key}:${layouts[key]!.mask.join('/')}`).join('\n');
    assert.deepEqual(traced.source, { paint: sha(paint), masks: sha(masks) }, 'The world changed: trace the roads again.');
});

test('every traced road joins its two exits without a gap', () => {
    // A village's back exit is under its wall, so that line starts where the painted road meets the village.
    const gates = new Set(Object.values(VILLAGE_OUTSKIRTS).map(String));
    for (const [sector, roads] of Object.entries(traced.roads)) for (const [key, line] of Object.entries(roads)) {
        const [from, to] = key.split('-').map(Number) as [number, number];
        const ends: [number, number, number][] = [[line[0]!, line[1]!, from], [line.at(-2)!, line.at(-1)!, to]];
        for (const [col, row, tile] of ends) assert.ok(Math.hypot(col / 100 - tile % 12, row / 100 - Math.floor(tile / 12)) < (gates.has(sector) ? 3.2 : 2), `sector ${sector} road ${key} misses exit ${tile}`);
        for (let i = 2; i < line.length; i += 2) assert.ok(Math.hypot(line[i]! - line[i - 2]!, line[i + 1]! - line[i - 1]!) < 75, `sector ${sector} road ${key} has a gap`);
    }
});

test('the cart rolls through every sector on his routes without a jump or a step back', () => {
    assert.ok(ways.length > 60);
    for (const [sector, came, next] of ways) {
        const exits = sectorExits(sector), into = exits.find((exit) => exit.destinationSector === came)!, out = exits.find((exit) => exit.destinationSector === next)!;
        const where = `sector ${sector}, from ${came} to ${next}`, line = roadOf(sector, into.tile, out.tile);
        assert.ok(line && line.length > 3, `${where}: no traced road`);
        const others = exits.filter((exit) => exit !== into && exit !== out).map((exit) => roadOf(sector, into.tile, exit.tile)).filter((road) => road !== null);
        const fork = others.length ? sharedRoad([line, ...others]) : line.length / 2;
        let last = 0;
        for (let since = 0; since <= MERCHANT_HOP_MS; since += 100) {
            const at = cartDistance(line, fork, since, MERCHANT_HOP_MS - since);
            assert.ok(at >= last - 1e-6, `${where}: backs up at ${since}`);
            // Within the quickest walk the client gives him (CART_SPEED * 2.4), so he is never left behind.
            assert.ok(at - last <= CART_SPEED * .1 * 2.4 + 1e-6, `${where}: moves ${(at - last).toFixed(3)} tiles in a tenth of a second at ${since}`);
            last = at;
        }
        assert.ok(Math.abs(last - line.length) < 1e-6, `${where}: not at the edge when he leaves`);
    }
});

test('choosing another road before he sets off does not move him', () => {
    const exits = sectorExits(43), from = exits[0]!.tile, lines = exits.slice(1).map((exit) => roadOf(43, from, exit.tile)!), fork = sharedRoad(lines);
    const settled = MERCHANT_HOP_MS - cartRollOutMs(MERCHANT_HOP_MS);
    const spots = lines.map((line) => pointOnRoad(line, cartDistance(line, fork, settled, MERCHANT_HOP_MS - settled)));
    for (const spot of spots) assert.ok(Math.hypot(spot.col - spots[0]!.col, spot.row - spots[0]!.row) < .3);
});
