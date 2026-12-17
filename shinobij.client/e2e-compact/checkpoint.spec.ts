import { writeFileSync } from 'node:fs';
import { expect, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { test } from '../e2e-live/helpers/reconnecting-request';
import { openWorld, seedWorldActor } from '../e2e-live/helpers/world-actor';
import { dismissStartupNotices } from '../e2e-live/helpers/mission-hall-entry';
import { CONTINUOUS_WORLD_SPACE } from '../../shared/continuous-world-layout';
import { arrivalStandTile } from '../../shared/sector-links';
import { sectorPositionModel } from '../../api/_coast-walk-space';
import { compactCycleOf } from '../../shared/compact-world';
import { emptyCompactCampaign, type CompactCampaign } from '../../shared/compact-case';
import { COMPACT_CHAPTERS } from '../../shared/compact-story';

const api = '/api/story/compact';
const road = CONTINUOUS_WORLD_SPACE.roads.find(entry => entry.a.sector === 58 && entry.b.sector === 59)!;
const chunks = CONTINUOUS_WORLD_SPACE.chunks.map(({ sector, x, y }) => ({ sector, x, y }));
type Point = { x: number; y: number };

async function cross(page: Page, canvas: Locator, from: number) {
    const reverse = from === 59;
    const dst = reverse ? road.a : road.b, src = reverse ? road.b : road.a;
    const chunk = chunks.find(c => c.sector === dst.sector)!;
    const stand = arrivalStandTile(dst.sector, src.destinationTile);
    const end = { x: chunk.x + stand % 12 + .5, y: chunk.y + Math.floor(stand / 12) + .5 };
    const corners = (reverse ? [...road.points].reverse() : [...road.points]).concat(end);
    const path: Point[] = [corners[0]];
    for (const point of corners.slice(1)) {
        const a = path.at(-1)!;
        const n = Math.ceil(Math.hypot(point.x - a.x, point.y - a.y));
        for (let i = 1; i <= n; i++) path.push({ x: a.x + (point.x - a.x) * i / n, y: a.y + (point.y - a.y) * i / n });
    }
    const position = () => canvas.evaluate(el => ({
        x: Number(el.dataset.worldX), y: Number(el.dataset.worldY), sector: Number(el.dataset.worldSector),
    }));
    await canvas.scrollIntoViewIfNeeded();
    await expect(canvas).toHaveAttribute('data-world-sector', String(from));
    for (let index = 1; index < path.length;) {
        const before = await position();
        if (before.sector === dst.sector && Math.hypot(before.x - end.x, before.y - end.y) < .36) break;
        const target = await canvas.evaluate((terrain, { path, chunks, index }) => {
            const map = terrain.getBoundingClientRect();
            const floor = terrain.parentElement!.querySelector<HTMLElement>('[data-world-chunk]')!;
            const origin = chunks.find(c => c.sector === Number(floor.dataset.worldChunk))!;
            const rect = floor.getBoundingClientRect(), cell = rect.width / 12;
            for (let i = path.length - 1; i >= index; --i) {
                for (const [dx, dy] of [[0, 0], [.3, .3], [-.3, .3], [.3, -.3], [-.3, -.3]]) {
                    const x = rect.left + (path[i].x - origin.x + dx) * cell;
                    const y = rect.top + (path[i].y - origin.y + dy) * cell;
                    if (x < map.left + 9 || x > map.right - 9 || y < map.top + 9 || y > map.bottom - 9) continue;
                    if (document.elementFromPoint(x, y) === terrain) return { x, y, i };
                }
            }
            return null;
        }, { path, chunks, index });
        expect(target, 'the painted terrain, not a modal or checkpoint actor, takes the road tap').toBeTruthy();
        await page.touchscreen.tap(target!.x, target!.y);
        await expect.poll(async () => {
            const p = await position();
            return Math.hypot(p.x - before.x, p.y - before.y);
        }, { timeout: 2_500, message: 'the first touch must move the actor' }).toBeGreaterThan(.08);
        await expect.poll(async () => {
            const p = await position();
            return Math.hypot(p.x - path[target!.i].x, p.y - path[target!.i].y);
        }, { timeout: 25_000 }).toBeLessThan(.57);
        await expect(page.getByRole('dialog').filter({ visible: true })).toHaveCount(0);
        index = target!.i + 1;
    }
    await expect(canvas).toHaveAttribute('data-world-sector', String(dst.sector), { timeout: 15_000 });
}

const persistedSector = async (request: APIRequestContext, headers: Record<string, string>) =>
    (await (await request.get('/api/player/world-move', { headers })).json()).sector as number;

// COMPACT_ENABLED=false in shared/compact-entry.ts removes the client chunks at
// build time, so a browser test cannot switch it. This covers the server's
// optional kill switch instead: the API is gone and the map shows no post.
test('server kill switch hides the checkpoint even with the Compact client built in', async ({ page, context, request }, info) => {
    test.skip(process.env.COMPACT_FLAG_OFF !== '1', 'requires COMPACT_FLAG_OFF=1 (server kill switch)');
    expect(new URL(String(info.project.use.baseURL)).hostname).toBe('127.0.0.1');
    const model = sectorPositionModel(59), position = model.fallback(59, 61)!;
    const visitor = await seedWorldActor(request, context, position, model.location(position), { character: { level: 15 } });
    await openWorld(page);
    await dismissStartupNotices(page);
    await expect(page.locator('.continuous-world-map > canvas[tabindex]')).toHaveAttribute('data-world-sector', '59');
    await expect(page.locator('.compact-duty-post, .compact-road-marker')).toHaveCount(0);
    const result = await request.get(api + '?playerName=' + visitor.name + '&view=checkpoint', { headers: visitor.headers });
    expect(result.status()).toBe(404);
});

test('painted checkpoint handover keeps both touch crossings clear and old operations pinned', async ({ browser, page, context, request }, info) => {
    const control = process.env.COMPACT_CHECKPOINT_CONTROL;
    test.skip(!control || info.project.name !== 'compact-mobile', 'opt-in isolated clock and touch layout');
    test.setTimeout(240_000);
    expect(new URL(String(info.project.use.baseURL)).hostname).toBe('127.0.0.1');
    const model = sectorPositionModel(58);
    const position = model.fallback(58, road.b.destinationTile)!;
    const week = compactCycleOf(Date.now());
    const seeded: CompactCampaign = { ...emptyCompactCampaign(), phase: 'complete', revision: 9, started: true,
        story: { chapter: 100, completed: [...COMPACT_CHAPTERS], ending: 'ally', dossier: [] },
        extracted: { runId: 'finale', route: 'front', at: 1 },
        world: { cycle: week, ruler: 'caldera', clues: { who: 'caldera-orders', where: 'caldera-wagons', access: 'caldera-front' }, rivalTip: 'ally' } };
    const actor = await seedWorldActor(request, context, position, model.location(position), {
        character: { level: 100, storyProgress: 9, storyVillage: 'Ashen Leaf Village', compactCase: seeded },
        triggeredEvents: ['builtin-awakening-lv2', 'builtin-aura-sphere-lv9', 'builtin-hidden-dungeon',
            ...[20, 30, 42, 58, 70, 80, 88, 92].map(level => 'story-interlude-ashen-leaf-village-' + level)],
    });
    const query = '?playerName=' + encodeURIComponent(actor.name);
    const readCase = async () => {
        const response = await request.get(api + query, { headers: actor.headers });
        expect(response.status(), await response.text()).toBe(200);
        return (await response.json()).case as CompactCampaign;
    };
    const act = async (command: object) => {
        const response = await request.post(api, { headers: actor.headers,
            data: { playerName: actor.name, revision: (await readCase()).revision, command } });
        expect(response.status(), await response.text()).toBe(200);
        return (await response.json()).case as CompactCampaign;
    };
    const ruler = async () => (await (await request.get(api + query + '&view=checkpoint', { headers: actor.headers })).json()).ruler;
    await openWorld(page);
    await dismissStartupNotices(page);
    const canvas = page.locator('.continuous-world-map > canvas[tabindex]');
    expect(await ruler()).toBe('caldera');
    const old = (await act({ type: 'world-breach', route: 'service' })).operation!;
    expect(old).toMatchObject({ clan: 'caldera', commander: 'kuroto', route: 'service', cycle: week });
    // An early solo contact must not replace or hide the shared watch.
    const observer = await browser.newContext({ baseURL: String(info.project.use.baseURL), isMobile: true, hasTouch: true,
        viewport: { width: 390, height: 844 } });
    try {
        const near = sectorPositionModel(59);
        const arrival = near.fallback(59, 61)!;
        await seedWorldActor(request, observer, arrival, near.location(arrival), {
            character: { level: 15, storyProgress: 9, storyVillage: 'Ashen Leaf Village',
                compactCase: { ...emptyCompactCampaign(), phase: 'rival', revision: 9, started: true,
                    story: { chapter: 15, completed: [], dossier: [] } } },
        });
        const other = await observer.newPage();
        await other.clock.install({ time: Date.now() });
        await openWorld(other);
        await dismissStartupNotices(other);
        const solo = other.getByRole('button', { name: 'The Compact: Ritsu', exact: true });
        const sign = other.locator('.compact-duty-post');
        const confirmBoth = async (clan: string) => {
            await expect(solo).toHaveCount(1);
            await expect(other.locator('.compact-road-marker')).toHaveCount(1);
            await expect(sign).toHaveAttribute('data-watch', clan);
            await expect(sign).toHaveAttribute('aria-hidden', 'true');
            await expect(sign).toHaveCSS('pointer-events', 'none');
            await expect(sign).toBeInViewport();
        };
        await confirmBoth('caldera');
        writeFileSync(control!, 'review-census', { flag: 'wx', mode: 0o600 });
        await expect.poll(ruler).toBe('census');
        // Fail the first cutoff read, then leave the retry unanswered.
        // No page reload, manual interaction or second control may be needed.
        let attempts = 0;
        await other.route('**/api/story/compact?*', route => {
            const req = route.request();
            if (new URL(req.url()).searchParams.get('view') !== 'checkpoint') return route.continue();
            expect(req.method()).toBe('GET');
            attempts++;
            if (attempts === 1) return route.fulfill({ status: 503, body: 'Unavailable' });
            if (attempts === 2) return; // the client must abort its own stalled GET
            return route.continue();
        });
        await other.clock.fastForward(241_000);
        await expect.poll(() => attempts).toBe(1);
        await expect(sign).toHaveCount(0);
        await expect(solo).toHaveCount(1);
        await expect.poll(() => attempts).toBe(2);
        await expect(sign).toHaveCount(0);
        await expect(other.getByRole('dialog').filter({ visible: true })).toHaveCount(0);
        await other.clock.fastForward(8_100);
        await expect(sign).toHaveCount(0);
        await expect.poll(() => attempts).toBe(3);
        await confirmBoth('census');
    } finally { await observer.close(); }
    await page.bringToFront();
    await cross(page, canvas, 58);
    await expect.poll(() => persistedSector(request, actor.headers)).toBe(59);
    const post = page.getByRole('button', { name: 'The Compact: Witness register', exact: true });
    await expect(post).toHaveAttribute('data-watch', 'census');
    await expect(post).toBeInViewport();
    await expect(page.getByRole('dialog').filter({ visible: true })).toHaveCount(0);
    await page.screenshot({ path: info.outputPath('census-watch.png') });
    await cross(page, canvas, 59);
    await expect.poll(() => persistedSector(request, actor.headers)).toBe(58);
    await page.reload({ waitUntil: 'domcontentloaded' });
    expect((await readCase()).operation).toEqual(old);
    await act({ type: 'leave' });
    expect((await act({ type: 'world-brief' })).world).toMatchObject({ ruler: 'census', cycle: week + 1 });
    let at = 58;
    for (const [sector, leadId] of [[57, 'census-witness'], [57, 'census-ash'], [64, 'census-front']] as const) {
        if (at !== sector) {
            const trip = await request.post('/api/player/travel', { headers: actor.headers, data: { destinationSector: sector, mode: 'map' } });
            expect(trip.status(), await trip.text()).toBe(200);
            await expect.poll(() => persistedSector(request, actor.headers), { timeout: 15_000 }).toBe(sector);
            at = sector;
        }
        await act({ type: 'world-inspect', leadId });
    }
    expect((await act({ type: 'world-breach', route: 'front' })).operation).toMatchObject({
        clan: 'census', commander: 'virath', route: 'front', cycle: week + 1,
    });
});
