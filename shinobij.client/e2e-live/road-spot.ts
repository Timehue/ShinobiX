import { expect, type Page } from '@playwright/test';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { cartDistance, pointOnRoad } from '../../shared/merchant-road';
import { nearestWalkableTile } from '../../shared/sector-walk-mask';
import { cartRoad, type Traced } from '../src/lib/merchant-cart-road';
import { courierPost } from '../src/lib/road-travel';

/*
 * Where a traveller on the road (the merchant's cart, a courier, the herd) is,
 * worked out as the game does it. A phone shows only the ground near the
 * player, so a test has to put its player beside the road he rests on.
 */
const CART = fileURLToPath(new URL('../public/world-figures/cart/', import.meta.url));
const traced = (JSON.parse(readFileSync(CART + readdirSync(CART).find((name) => name.startsWith('roads-'))!, 'utf8')) as { roads: Traced }).roads;

/** A tile `steps` below where a courier stands before it sets out from its village gate. */
export function gateSpot(gate: number, next: number, index: number, steps = 0): number {
    const { line } = cartRoad(traced, gate, null, next), spot = pointOnRoad(line, courierPost(index));
    return nearestWalkableTile(gate, Math.min(11, Math.round(spot.row) + steps) * 12 + Math.round(spot.col));
}

/** The walkable tile nearest to a traveller a minute into its stop, or `steps` tiles towards the middle of the board from there. */
export function roadSpot(sector: number, previous: number | null, next: number | null, hopMs: number, steps = 0, speed?: number): number {
    const { line, fork } = cartRoad(traced, sector, previous, next);
    const since = Math.min(60_000, hopMs / 2), spot = pointOnRoad(line, cartDistance(line, fork, since, hopMs - since, speed));
    const col = Math.min(11, Math.max(0, Math.round(spot.col))), row = Math.min(11, Math.max(0, Math.round(spot.row)));
    return nearestWalkableTile(sector, row * 12 + col + (col >= 6 ? -steps : steps));
}

/**
 * Watch one figure walk, on every frame until it leaves or `ms` is up, and
 * check that it never jumps: no step longer than a hurried walk covers.
 * Returns how many tiles it covered.
 */
export async function watchWalk(page: Page, name: string, ms: number, speed: number, picture: (index: number) => Promise<unknown>): Promise<number> {
    const broken: string[] = [];
    page.on('pageerror', (error) => broken.push(String(error)));
    const watching = page.evaluate(({ name, ms }) => new Promise<{ t: number; x: number; y: number }[]>((done) => {
        const seen: { t: number; x: number; y: number }[] = [], end = performance.now() + ms;
        const figure = document.querySelector<HTMLElement>(`.sector-wanderer-figure[aria-label="${name}"]`);
        const look = () => {
            // The clock as this frame is drawn: a frame's own timestamp can be much older on a busy machine.
            const t = performance.now(), tile = (figure?.parentElement?.offsetWidth ?? 0) / 12, at = /translate\(([-\d.]+)px, ([-\d.]+)px\)/.exec(figure?.style.transform ?? '');
            if (tile && at) seen.push({ t, x: Number(at[1]) / tile, y: Number(at[2]) / tile });
            if (figure?.isConnected && t < end) requestAnimationFrame(look); else done(seen);
        };
        requestAnimationFrame(look);
    }), { name, ms });
    for (let i = 0; i < 6; i += 1) { await page.waitForTimeout(ms / 7); await picture(i); }
    const seen = await watching;
    let covered = 0;
    for (let i = 1; i < seen.length; i += 1) {
        const a = seen[i - 1]!, b = seen[i]!, step = Math.hypot(b.x - a.x, b.y - a.y);
        covered += step;
        if (b.t - a.t < 1200) expect(step, `${name}, frame ${i} at ${Math.round(b.t - seen[0]!.t)} ms: ${JSON.stringify(seen.slice(Math.max(0, i - 5), i + 4).map((s) => [Math.round(s.t - seen[0]!.t), +s.x.toFixed(3), +s.y.toFixed(3)]))}`).toBeLessThan(.06 + (b.t - a.t) / 1000 * speed * 2.6);
    }
    expect(broken).toEqual([]);
    return covered;
}
