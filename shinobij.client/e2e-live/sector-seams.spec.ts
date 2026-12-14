// Opt-in, resumable walking evidence. Run against the isolated live Express fixture.
// From the client set SEAM_STAGE and a comma-separated SEAM_IDS list, then run
// npm run test:e2e:live -- sector-seams.spec.ts --workers=1
// Keep a separate evidence directory per art revision. A receipt resumes its own run.
// Set SEAM_REVISION to a new lowercase tag to collect fresh evidence.
// SEAM_STAGE=shipped walks back across the build without any art overrides.
// Set SEAM_FROM_B=0 for a separate forward run. For individual phone retries,
// SEAM_ZOOM sets the saved map zoom and SEAM_SWIPE_END=1 allows a final swipe
// when a label covers the destination. Keep the original interruption evidence.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, type Locator, type Page } from '@playwright/test';
import { test } from './helpers/reconnecting-request';
import { openWorld, seedWorldActor } from './helpers/world-actor';
import { takeCoastTrail } from './helpers/coast-walk';
import { uiAuditSave } from '../e2e/helpers/ui-audit-runtime';
import { CONTINUOUS_WORLD_SPACE } from '../../shared/continuous-world-layout';
import { coastWalkSpace, sectorPositionModel } from '../../api/_coast-walk-space';
import { coastExitById } from '../../shared/coast-world';
import { arrivalStandTile } from '../../shared/sector-links';
import { sectorName } from '../../shared/sector-geo';
import { lifeSceneView, parseLifeState, LIFE_WINDOW_MS } from '../../shared/sector-life';
import { DOCK_SHIPMENT_SCENARIO } from '../../shared/sector-dock-shipment';
import { COAST_JOBS } from '../../shared/coast-work';

const root = resolve('../.ci-evidence/seams');
const stage = process.env.SEAM_STAGE;
const patrolCheck = process.env.SEAM_PATROLS === '1';
const forceOverlap = process.env.SEAM_PATROLS === 'overlap';
const taskCheck = process.env.SEAM_TASKS === '1';

// SEAM_TASKS=1 uses actual work scenes from active windows so even a late-night walk exercises
// the courier, tracker, shrine and dock. Movement and arrival still use Express.
async function activeTasks(page: Page) {
    await page.route('**/api/sector/life?*', async route => {
        const sector = Number(new URL(route.request().url()).searchParams.get('sector'));
        const now = (667000 + Number([15, 20, 56].includes(sector))) * LIFE_WINDOW_MS + 60_000;
        const state = parseLifeState(null, now);
        if (sector === 2) state.scenario = DOCK_SHIPMENT_SCENARIO;
        const view = lifeSceneView(sector, state, now, 'clear');
        await route.fulfill({ json: { ok: true, view, serverNow: Date.now() } });
    });
}

async function watchTasks(page: Page, coast: boolean) {
    const boards = (coast ? coastWalkSpace : CONTINUOUS_WORLD_SPACE).chunks.map(({sector,x,y}) => ({sector,x,y}));
    return page.evaluateHandle(boards => {
        const map = document.querySelector('.continuous-world-map')!;
        const canvas = map.querySelector('canvas[tabindex]') as HTMLElement;
        const selector = '.sector-life-point,[data-life-resident],.coast-work-point,.coast-patrol:has(.coast-work-prop)';
        const seen = new Set<string>(), blocked = new Set<string>(), dialogs = new Set<string>();
        let samples = 0;
        const observe = () => {
            for (const dialog of document.querySelectorAll('[aria-modal=true],dialog[open]')) dialogs.add(dialog.textContent?.slice(0,100) ?? '');
            const sector = Number(canvas.dataset.worldSector), board = boards.find(b => b.sector === sector);
            if (!board) return;
            const x = Number(canvas.dataset.worldX) - board.x, y = Number(canvas.dataset.worldY) - board.y;
            if (x >= -1 && x <= 13 && y >= -1 && y <= 13) return;
            samples++;
            for (const control of map.querySelectorAll<HTMLElement>(selector)) {
                const label = sector + ' ' + (control.title || control.dataset.lifeResident || control.ariaLabel);
                seen.add(label);
                if (!control.inert) blocked.add(label);
            }
        };
        const timer = window.setInterval(observe, 50);
        const mutations = new MutationObserver(observe);
        mutations.observe(document.body, { childList: true, subtree: true });
        return () => {
            observe(); mutations.disconnect(); window.clearInterval(timer);
            return { samples, seen: [...seen], blocked: [...blocked], dialogs: [...dialogs] };
        };
    }, boards);
}
function readOptionalJson(path: string) {
    try {
        return JSON.parse(readFileSync(path, 'utf8'));
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
        throw error;
    }
}
const reference = stage ? readOptionalJson(join(root, 'reference.json')) ?? {} : {};
const questLines = { v: 1, active: {}, done: {
    'shuttered-boat': { at: 1, marks: 1, opensRegion: 1, unlocks: ['boat'] },
    ...Object.fromEntries([1, 2, 3, 4, 5].map(n => ['crossing-war-' + n, { at: n + 2, marks: n,
        ...(n < 5 ? { opensRegion: n + 1 } : {}), ...(n === 1 ? { unlocks: ['contest-land'] } : n === 5 ? { unlocks: ['last-garrison'] } : {}) }])),
} };
test.use({ contextOptions: { reducedMotion: 'no-preference' }, video: 'off', trace: 'off' });
test.describe.configure({ mode: 'parallel' });
type Point = { x: number; y: number };

// Expand the road's corners to cell centres so every tap lands inside the current viewport.
function roadCells(points: readonly Point[]) {
    const cells: Point[] = [points[0]];
    for (const point of points.slice(1)) {
        const a = cells.at(-1)!;
        const dx = point.x - a.x, dy = point.y - a.y;
        const steps = Math.ceil(Math.hypot(dx, dy));
        for (let i = 1; i <= steps; i++) cells.push({ x: a.x + dx * i / steps, y: a.y + dy * i / steps });
    }
    return cells;
}

// If a label covers the arrival tile, swipe from clear ground instead of
// sending a click through the label. The same arrival assertion still applies.
async function swipeStep(page: Page, canvas: Locator, goal: Point) {
    const gesture = await canvas.evaluate((terrain, goal) => {
        const { worldX, worldY } = (terrain as HTMLElement).dataset;
        const dx = goal.x - Number(worldX), dy = goal.y - Number(worldY);
        const distance = Math.hypot(dx, dy);
        if (distance < .5 || distance > 2.1) throw Error('Unexpected swipe distance ' + JSON.stringify({worldX, worldY, goal}));
        const box = terrain.getBoundingClientRect();
        for (const offset of [.68, .33, .52, .82, .24]) for (const col of [.5, .65, .35]) {
            const x = box.left + box.width * col, y = box.top + box.height * offset;
            if (document.elementFromPoint(x, y) === terrain) return { x, y, dx: dx / distance, dy: dy / distance };
        }
        return null;
    }, goal);
    if (!gesture) throw Error('No clear ground beside the arrival tile');
    const { x, y, dx, dy } = gesture;
    const session = await page.context().newCDPSession(page);
    try {
        await session.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [{x,y}]});
        await session.send('Input.dispatchTouchEvent', {type: 'touchMove', touchPoints: [{x: x + 45*dx, y: y + 45*dy}]});
        await page.waitForTimeout(60);
        await session.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
    } finally {
        await session.detach();
    }
}

async function tapAhead(page: Page, canvas: Locator, path: Point[], index: number, retries = 6): Promise<number> {
    const target = await canvas.evaluate((terrain, { path, chunks, index }) => {
        const map = terrain.getBoundingClientRect();
        const floor = terrain.parentElement!.querySelector<HTMLElement>('[data-world-chunk]')!;
        const origin = chunks.find(c => c.sector === Number(floor.dataset.worldChunk))!;
        const rect = floor.getBoundingClientRect(), cell = rect.width / 12;
        for (let i = path.length - 1; i >= index; --i) {
            for (const [dx,dy] of [[0,0],[.34,.34],[-.34,.34],[.34,-.34],[-.34,-.34]]) {
                const x = rect.left + (path[i].x - origin.x + dx) * cell;
                const y = rect.top + (path[i].y - origin.y + dy) * cell;
                if (x < map.left + 10 || x > map.right - 10 || y < map.top + 10 || y > map.bottom - 10) continue;
                if ([[0,0],[-8,-8],[8,8],[-8,8],[8,-8]].every(([a,b]) => document.elementFromPoint(x+a,y+b) === terrain)) {
                    return {x, y, i};
                }
            }
        }
        return null;
    }, {path, chunks: CONTINUOUS_WORLD_SPACE.chunks.map(({sector,x,y}) => ({sector,x,y})), index});
    // A sector change can replace the active chunk one frame after the camera moves.
    if (!target && retries) {
        await page.waitForTimeout(200);
        return tapAhead(page, canvas, path, index, retries - 1);
    }
    if (!target && index === path.length - 1 && process.env.SEAM_SWIPE_END === '1') {
        await swipeStep(page, canvas, path[index]);
        return index;
    }
    if (!target) throw Error('No unobstructed road cell in view after ' + index);
    await page.touchscreen.tap(target.x, target.y);
    return target.i;
}

if (!stage) test('a road tap at the courier diamond walks before it offers work', async ({ page, context, request }, info) => {
    const model = sectorPositionModel(52);
    const id = 'road:52-56:1';
    const position = { ...model.fallback(52,5)!, from: id, to: id, progress: 0 };
    const location = model.location(position);
    expect(location.sector).toBe(52);
    await seedWorldActor(request, context, position, location, {
        character: { level: 100, starterWorldModel: 'starter-two' },
        triggeredEvents: [...uiAuditSave().triggeredEvents as string[], 'story-interlude-ashen-leaf-village-88',
            'story-interlude-ashen-leaf-village-92'],
    });
    await activeTasks(page);
    await context.addInitScript(() => localStorage.setItem('dayCycle.v1', 'off'));
    await openWorld(page);
    const canvas = page.locator('.continuous-world-map > canvas[tabindex]');
    await canvas.scrollIntoViewIfNeeded();
    const marker = page.locator('.sector-life-point');
    await expect(marker).toHaveAttribute('title','A missing road courier');
    await expect.poll(async () => Number(await canvas.getAttribute('data-decoded-maps'))).toBeGreaterThan(0);
    await page.waitForTimeout(1000);
    const start = Number(await canvas.getAttribute('data-world-y'));
    const board = CONTINUOUS_WORLD_SPACE.chunks.find(c => c.sector === 52)!;
    expect(start).toBeLessThan(board.y);
    const press = async () => {
        const rect = (await marker.boundingBox())!;
        const x = rect.x + rect.width / 2, y = rect.y + rect.height / 2;
        expect(await canvas.evaluate((el, { x, y }) => {
            const box = el.getBoundingClientRect();
            return x >= box.left && x < box.right && y >= box.top && y < box.bottom;
        }, {x,y})).toBe(true);
        if (info.project.use.hasTouch) await page.touchscreen.tap(x,y);
        else await page.mouse.click(x,y);
    };
    await page.screenshot({ path: info.outputPath('approach.png') });
    await press();
    await expect.poll(async () => Number(await canvas.getAttribute('data-world-y'))).toBeGreaterThan(start);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(marker).toHaveJSProperty('inert', false);
    expect(Number(await canvas.getAttribute('data-world-y'))).toBeGreaterThanOrEqual(board.y);
    await page.screenshot({ path: info.outputPath('arrived.png') });
    await press();
    await expect(page.getByRole('dialog')).toContainText('A missing road courier');
    await page.screenshot({ path: info.outputPath('chosen.png'), animations: 'disabled' });
});

if (stage && /^(before|after|reverse|pilot|touch|repeat|built|final|shipped)$/.test(stage)) {
    const production = stage === 'built' || stage === 'final';
    for (const road of [...CONTINUOUS_WORLD_SPACE.roads, ...coastWalkSpace.roads]) {
        if (stage === 'touch' && road.a.sector >= 101) continue;
        const id = [road.a.sector, road.b.sector].sort((a, b) => a - b).join('-');
        const reverse = stage === 'reverse' || (stage === 'shipped' && process.env.SEAM_FROM_B !== '0') || process.env.SEAM_FROM_B === '1';
        const [a, b] = reverse ? [road.b, road.a] : [road.a, road.b];
        if (process.env.SEAM_IDS && !process.env.SEAM_IDS.split(',').includes(id)) continue;
        test('seam ' + id, async ({ page, context, request }, info) => {
            test.setTimeout(240_000);
            const touch = !!info.project.use.hasTouch;
            test.skip(stage === 'touch' && !touch, 'Touch-only rerun');
            const run = stage === 'shipped' && !reverse ? 'shipped-forward' : stage;
            const revision = process.env.SEAM_REVISION;
            if (revision && !/^[a-z0-9-]+$/.test(revision)) throw Error('Invalid seam revision');
            const dir = join(root, revision ? run + '-' + revision : run, id, touch ? 'phone' : 'desktop');
            const receipt = join(dir, 'walk.json');
            const previous = readOptionalJson(receipt);
            if (previous !== undefined) {
                expect(previous).toMatchObject({ id, from: a.sector, to: b.sector, touch });
                test.skip(true, 'Already walked');
            }
            mkdirSync(dir, { recursive: true });
            const loaded = new Set<string>();
            const missing = new Set<string>();
            if (stage === 'shipped') {
                page.on('request', req => {
                    const path = new URL(req.url()).pathname;
                    if (/^\/(sector-map|sector-life|coast-map)\//.test(path)) loaded.add(decodeURIComponent(path.slice(1)));
                });
            } else await page.route(/\/(sector-map|sector-life|coast-map)\//, async route => {
                const file = decodeURIComponent(new URL(route.request().url()).pathname.slice(1));
                const candidate = join(root, 'candidate', file);
                const original = join(root, 'original', file);
                loaded.add(file);
                if (production && existsSync(candidate)) return route.continue();
                if (stage === 'after' || stage === 'reverse') {
                    if (existsSync(candidate)) return route.fulfill({ path: candidate });
                } else if (!production && existsSync(original)) return route.fulfill({ path: original });
                if (reference[file]) return route.fulfill({ path: join(root, 'reference', file) });
                await route.continue();
            });
            page.on('response', res => {
                if (res.status() >= 400 && /\/(sector-map|sector-life|coast-map)\//.test(res.url())) missing.add(res.url());
            });
            try {
                const model = sectorPositionModel(a.sector);
                const position = model.fallback(a.sector, b.destinationTile)!;
                const coast = a.sector >= 101;
                const actor = await seedWorldActor(request, context, position, model.location(position), {
                    character: { level: 100, starterWorldModel: 'starter-two' },
                    triggeredEvents: [...uiAuditSave().triggeredEvents as string[], 'story-interlude-ashen-leaf-village-88',
                    'story-interlude-ashen-leaf-village-92'], ...(coast ? { questLines: taskCheck ? { ...questLines,
                        coastWork: Object.fromEntries(COAST_JOBS.map(job => [job.id, 1])) } : questLines } : {}),
                });
                const zoom = process.env.SEAM_ZOOM;
                await context.addInitScript(zoom => {
                    localStorage.setItem('dayCycle.v1', 'off');
                    if (zoom) localStorage.setItem('sj:world-zoom', zoom);
                }, zoom);
                if (taskCheck && !coast) await activeTasks(page);
                await openWorld(page);
                const canvas = page.locator('.continuous-world-map > canvas[tabindex]');
                await expect(canvas).toHaveAttribute('data-world-sector', String(a.sector), { timeout: 20_000 });
                await canvas.scrollIntoViewIfNeeded();
                await page.waitForTimeout(2200);
                const sample = () => canvas.evaluate(el => {
                    const {worldX, worldY, worldSector} = (el as HTMLElement).dataset;
                    const box = el.getBoundingClientRect();
                    return { x: Number(worldX), y: Number(worldY), sector: Number(worldSector),
                        left: box.left, top: box.top, width: box.width, height: box.height, at: Date.now() };
                });
                const frames: Array<Awaited<ReturnType<typeof sample>> & { file: string }> = [];
                async function capture(point: Awaited<ReturnType<typeof sample>>) {
                    const file = String(frames.length).padStart(3, '0') + '.jpg';
                    await page.screenshot({ path: join(dir, file), quality: patrolCheck ? 65 : 95, type: 'jpeg' });
                    frames.push({ ...point, file });
                }
                await capture(await sample());
                const tasks = taskCheck ? await watchTasks(page, coast) : undefined;
                // Observe the displayed position between screenshots, including while
                // Playwright is encoding a frame or waiting for a coastal exit.
                const trace = await canvas.evaluateHandle((el, exit) => {
                    const path: { x: number; y: number; sector: number; at: number }[] = [];
                    const inputs: { kind: string; at: number }[] = [];
                    // Record actual trail hit targets separately from the driver's
                    // added clearance around moving patrols. Never dispatch input here.
                    const targets: { at: number; centre: boolean; clear: number; patrol: number }[] = [];
                    const measure = () => {
                        if (!exit || inputs.length) return;
                        const floor = el.closest('.continuous-world-map')?.querySelector('.continuous-world-chunk');
                        if (!floor) return;
                        const rect = floor.getBoundingClientRect(), cell = rect.width / 12;
                        const left = rect.left + exit.tile % 12 * cell;
                        const top = rect.top + Math.floor(exit.tile / 12) * cell;
                        const probe = (x: number, y: number) => document.elementFromPoint(x, y)?.closest('button');
                        const trail = (x: number, y: number) => !!probe(x,y)?.title.startsWith('Follow the ' + exit.direction + ' trail to ');
                        let clear = 0, patrol = 0;
                        for (const dx of [.28, .5, .72]) for (const dy of [.32, .5, .68]) {
                            const x = left + dx * cell, y = top + dy * cell;
                            if (probe(x,y)?.matches('.coast-patrol')) patrol++;
                            if ([[0,0],[-9,-9],[9,-9],[-9,9],[9,9]].every(([a,b]) => trail(x+a,y+b))) clear++;
                        }
                        targets.push({ at: Date.now(), centre: trail(left + cell/2, top + cell/2), clear, patrol });
                    };
                    measure();
                    const timer = exit ? window.setInterval(measure, 100) : undefined;
                    const read = () => {
                        const data = (el as HTMLElement).dataset;
                        const x = Number(data.worldX), y = Number(data.worldY), sector = Number(data.worldSector);
                        const last = path.at(-1);
                        if (last && last.x === x && last.y === y && last.sector === sector) return;
                        path.push({ x, y, sector, at: Date.now() });
                    };
                    const input = (e: PointerEvent) => inputs.push({ kind: e.pointerType, at: Date.now() });
                    window.addEventListener('pointerdown', input, true);
                    const observer = new MutationObserver(read);
                    observer.observe(el, { attributeFilter: ['data-world-x', 'data-world-y', 'data-world-sector'] });
                    read();
                    return () => {
                        observer.disconnect();
                        window.clearInterval(timer);
                        window.removeEventListener('pointerdown', input, true);
                        return { path, inputs, targets };
                    };
                }, coast ? { tile: coastExitById(a.id)!.tile, direction: coastExitById(a.id)!.direction } : null);
                const steer = touch && !coast;
                if (coast && forceOverlap) {
                    // Exercise the fallback hit order independently of the route mask.
                    // Pin a real moving button over this exact exit until the input lands.
                    const chunk = page.locator('.continuous-world-chunk');
                    const patrol = chunk.locator('.coast-patrol[aria-label^="Inspect "]').first();
                    await expect(patrol).toBeVisible();
                    const exit = coastExitById(a.id)!;
                    const target = await chunk.locator('.coast-trail').evaluateAll((buttons, tile) => {
                        const floor = buttons[0].parentElement!.getBoundingClientRect(), cell = floor.width / 12;
                        const x = floor.left + (tile % 12 + .5) * cell, y = floor.top + (Math.floor(tile / 12) + .5) * cell;
                        const button = buttons.find(el => {
                            const r = el.getBoundingClientRect();
                            return r.left < x && r.right > x && r.top < y && r.bottom > y;
                        });
                        if (!button) throw Error('Missing trail control');
                        return { x, y, title: button.title };
                    }, exit.tile);
                    await patrol.evaluate(el => el.setAttribute('data-pressure-test', ''));
                    const rule = await page.addStyleTag({content: '[data-pressure-test] { left:' +
                        (exit.tile % 12 + .5) / 12 * 100 + '% !important; top:' +
                        (Math.floor(exit.tile / 12) + .5) / 12 * 100 +
                        '% !important; }'});
                    try {
                        // On depth-sorted ground the position anchors the figure's
                        // feet. Centre its actual button over the trail for this test.
                        await patrol.evaluate((el, point) => {
                            const r = el.getBoundingClientRect();
                            el.style.translate = (point.x - r.left - r.width / 2) + 'px ' +
                                (point.y - r.top - r.height / 2) + 'px';
                        }, target);
                        const hit = await patrol.evaluate((el, { x, y, title }) => {
                            const elements = document.elementsFromPoint(x, y);
                            const trail = elements.map(node => node.closest('button')).find(n => n?.title === title);
                            return { covered: elements.includes(el), priority: elements[0]?.closest('button')?.title === title,
                                x,y, rect: el.getBoundingClientRect().toJSON(), patrolZ: getComputedStyle(el).zIndex,
                                trailZ: trail && getComputedStyle(trail).zIndex, parent: trail?.parentElement?.className,
                                stack: elements.map(e => e.className) };
                        }, target);
                        writeFileSync(join(dir, 'overlap.json'), JSON.stringify(hit));
                        await page.screenshot({path: join(dir, 'overlap.png')});
                        expect(hit).toMatchObject({ covered: true, priority: true });
                        if (touch) await page.touchscreen.tap(target.x, target.y);
                        else await page.mouse.click(target.x, target.y);
                    } finally {
                        await page.locator('[data-pressure-test]').evaluateAll(actors => actors.forEach(el => {
                            (el as HTMLElement).style.removeProperty('translate');
                            el.removeAttribute('data-pressure-test');
                        }));
                        await rule.evaluate(el => el.remove());
                    }
                } else if (coast) await takeCoastTrail(page, b.destinationTile, coastExitById(a.id)!, touch);
                else if (!touch) {
                    const exit = page.getByRole('button', { name: 'Cross to ' + sectorName(b.sector), exact: true });
                    await exit.press('Enter', {timeout: 6000});
                }
                const chunk = (coast ? coastWalkSpace : CONTINUOUS_WORLD_SPACE).chunks.find(c => c.sector === b.sector)!;
                const tile = coast ? a.destinationTile : arrivalStandTile(b.sector, a.destinationTile);
                const end = { x: chunk.x + tile % 12 + .5, y: chunk.y + Math.floor(tile / 12) + .5 };
                const path = roadCells(reverse ? [...road.points].reverse() : road.points);
                path.push(end);
                const taps: number[] = [];
                const retries: (Point & { goal: Point; file: string })[] = [];
                if (steer) taps.push(await tapAhead(page, canvas, path, 1));
                let moved = Date.now();
                let previous: Point = frames[0], lastProgress = Date.now();
                while (true) {
                    await page.waitForTimeout(100);
                    const pt = await sample(), last = frames.at(-1)!;
                    const arrived = pt.sector === b.sector && Math.hypot(pt.x - end.x, pt.y - end.y) <= .25;
                    if (Math.hypot(pt.x - last.x, pt.y - last.y) >= 2.4 || arrived) {
                        await capture(pt);
                        moved = Date.now();
                    }
                    if (arrived) break;
                    if (steer) {
                        const goal = path[taps.at(-1)!];
                        if (Math.hypot(pt.x - previous.x, pt.y - previous.y) > .01) lastProgress = Date.now();
                        const reached = Math.hypot(pt.x - goal.x, pt.y - goal.y) < .1;
                        if (reached || Date.now() - lastProgress > 900) {
                            if (!reached) {
                                const file = 'retry-' + retries.length + '.jpg';
                                await page.screenshot({ path: join(dir, file), type: 'jpeg', quality: 95 });
                                retries.push({ ...pt, goal, file });
                            }
                            const next = Math.min(path.length - 1, taps.at(-1)! + Number(reached));
                            taps.push(await tapAhead(page, canvas, path, next));
                            lastProgress = Date.now();
                        }
                        previous = pt;
                    }
                    if (Date.now() - moved > 13_000) throw Error('Movement stopped at ' + JSON.stringify(pt));
                }
                await expect.poll(async () => (await (await request.get('/api/player/world-move',
                    { headers: actor.headers })).json()).sector, { timeout: 25_000 }).toBe(b.sector);
                await page.waitForTimeout(750);
                await capture(await sample());
                expect(missing.size, [...missing].join(', ')).toBe(0);
                expect(frames.length).toBeGreaterThan(3);
                const motion = await trace.evaluate(stop => stop());
                await trace.dispose();
                if (tasks) {
                    const observation = await tasks.evaluate(stop => stop());
                    await tasks.dispose();
                    writeFileSync(join(dir, 'tasks.json'), JSON.stringify(observation, null, 1));
                    expect(observation.samples).toBeGreaterThan(0);
                    expect(observation.dialogs).toEqual([]);
                    expect(observation.blocked).toEqual([]);
                    const marker = page.locator('.sector-life-point');
                    if (!coast) {
                        await expect(marker).toBeVisible();
                        await expect(marker).toHaveJSProperty('inert', false);
                    }
                    if (a.sector === 56 && b.sector === 52) {
                        expect(observation.seen).toContain('52 A missing road courier');
                        await expect(marker).toHaveAttribute('title', 'A missing road courier');
                        if (touch) await marker.tap(); else await marker.click();
                        await expect(page.getByRole('dialog')).toContainText('A missing road courier');
                        await page.screenshot({path: join(dir, 'intentional.png')});
                    }
                }
                if (coast && (patrolCheck || forceOverlap)) {
                    expect(motion.targets.length).toBeGreaterThan(0);
                    expect(motion.targets.every(t => t.centre && t.clear > 0 && !t.patrol)).toBe(true);
                    expect(motion.inputs.map(event => event.kind)).toEqual([touch ? 'touch' : 'mouse']);
                }
                // A concurrent walk may have finished since resume. Never replace its receipt.
                writeFileSync(receipt, JSON.stringify({ id, from: a.sector, to: b.sector, touch, frames,
                    taps, retries, motion, loaded: [...loaded], length: road.length, zoom,
                    swipeEndAllowed: steer && process.env.SEAM_SWIPE_END === '1' }, null, 1), { flag: 'wx' });
            } catch (error) {
                const name = existsSync(join(dir, 'interrupted.txt')) ? 'interrupted-' + Date.now() : 'interrupted';
                await page.screenshot({ path: join(dir, name + '.png') }).catch(() => {});
                writeFileSync(join(dir, name + '.txt'), String(error));
                throw error;
            }
        });
    }
}
