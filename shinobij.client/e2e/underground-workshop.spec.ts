import { test, expect, type Page } from '@playwright/test';
import { ground } from '../src/components/underground/projection';
import { bellShrine, crossing, shrineRounds } from '../../shared/bell-shrine';
import { galeTrials, monastery, mountainRoute } from '../../shared/gale-monastery';
import { stoneVault, vaultRoute, vaultTrials } from '../../shared/stone-vault';
import { stormRoute, stormTemple, stormTrials } from '../../shared/storm-temple';
import { DUNGEON_ELEMENTS, type DungeonElement } from '../../shared/elemental-dungeons';
import { routeFurnace } from '../../shared/fox-furnace.test-helper';
import { relayAnswer, relayClue, SEAL_RING } from '../../shared/seal-relay';
import { elementalDungeonFloor } from '../../shared/elemental-dungeon-floor';
import { guardianIntent, guardianMoves } from '../../shared/party-guardian';

test('floor effects keep landmarks in reduced motion and never take input', async ({ page }, info) => {
    await page.goto('/e2e/fixtures/underground.html?seat=lights');
    const air = page.locator('.cavern-air');
    await expect(air).toHaveCount(10);
    await page.locator('.light-study img').evaluateAll(images => Promise.all(images.map(img => (img as HTMLImageElement).decode())));
    await expect(page.locator('.cavern-stair-flame')).toHaveCount(2);
    expect(await air.evaluateAll(layers => layers.every(layer => getComputedStyle(layer).pointerEvents === 'none'
        && !layer.getAnimations({ subtree: true }).length))).toBe(true);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await expect.poll(() => air.evaluateAll(layers => layers.every(layer => layer.getAnimations({ subtree: true }).length > 1))).toBe(true);
    await page.screenshot({ path: info.outputPath('floor-lights.png'), fullPage: true });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect.poll(() => air.evaluateAll(layers => layers.every(layer => !layer.getAnimations({ subtree: true }).length))).toBe(true);
});

test('Drowned Prison uses the visible wheel, shows the current and introduces the Ferryman', async ({ page }, info) => {
    // Three separate cold loads cover a generated room, an isolated move and the boss hall.
    test.setTimeout(180_000);
    await page.goto('/e2e/fixtures/hollow-gate-consumable.html?intake');
    const terrain = page.locator('canvas.prison-terrain');
    await expect(terrain).toHaveAttribute('data-rooms', '1');
    await expect(terrain).toHaveAttribute('data-doors', '2');
    await expect(terrain).toHaveAttribute('data-bars', '2');
    await expect(terrain).toHaveAttribute('data-material', 'slate');
    // A decoded atlas alone is insufficient. Check the actual terrain pixels.
    expect(await terrain.evaluate((el: HTMLCanvasElement) => {
        const context = el.getContext('2d')!;
        const pixels = context.getImageData(0, 0, el.width, el.height).data;
        let stone = 0, lamps = 0;
        for (let i = 0; i < pixels.length; i += 68) {
            if (pixels[i + 3] < 245) continue;
            if (pixels[i + 1] > pixels[i] + 24) stone++;
            if (pixels[i] > 180 && pixels[i + 2] < 110) lamps++;
        }
        return stone > 400 && lamps > 10;
    })).toBe(true);
    await expect(page.locator('.hg-flood-wheel')).toHaveCount(1);
    await expect(page.locator('.hg-flood-wheel')).toBeInViewport();
    await page.locator('.hg-viewport').screenshot({ path: info.outputPath('sluice.png') });
    await page.goto('/e2e/fixtures/hollow-gate-consumable.html?modelNpc=bandit&prison=1');
    const watch = page.locator('.hg-watch');
    await expect(watch).toContainText('The Drowned Prison');
    await expect(watch).toContainText('High water');
    await expect(watch.getByRole('status')).toContainText('Rush next');
    const forecast = watch.locator('.hg-forecast li');
    await expect(forecast).toHaveText(['High', 'High', 'Low', 'Low', 'Low', 'Low']);
    const icon = (i: number) => forecast.nth(i).evaluate(el => {
        const style = getComputedStyle(el, '::before');
        return style.backgroundImage + ' ' + style.backgroundPosition;
    });
    const highIcon = await icon(0);
    expect(highIcon).toContain('/trials/forecast-v1.webp');
    expect(await icon(2)).not.toBe(highIcon);
    await expect(page.locator('.hg-spirit')).toHaveAttribute('src', /escaped-spirit/);
    await expect(page.locator('[data-actor=escaped-spirit][data-ready]')).toBeVisible();
    await expect(page.locator('.hg-hound-standing')).toHaveCount(0);
    await watch.scrollIntoViewIfNeeded();
    await expect(page.locator('.hg-flood-wheel small')).toHaveCount(2);
    const player = await page.locator('.hg-avatar[data-runner] .expedition-actor[data-ready]').boundingBox();
    expect(player).toBeTruthy();
    const labels = await page.locator('.hg-flood-wheel small').evaluateAll(rows =>
        rows.map(row => row.getBoundingClientRect().toJSON()));
    for (const label of labels) {
        // Keep the solid centre of the pose free, including the face. The
        // painted square also includes transparent space on either side.
        expect(label.bottom <= player!.y || label.top >= player!.y + player!.height ||
            label.right <= player!.x + player!.width * .25 || label.left >= player!.x + player!.width * .75).toBe(true);
    }
    await page.screenshot({ path: info.outputPath('intake.png') });
    const wheel = page.getByRole('gridcell', { name: /Floodgate, step here.*row 4, column 4/ });
    await wheel.press('Enter');
    await expect(watch).toContainText('Current · 3 moves left · Gates 1/2');
    await expect(watch).toContainText('The current pushes nearby hunters away');
    await expect(forecast).toHaveText(['Push', 'Push', 'Push', 'Low', 'Low', 'High']);
    expect(await icon(0)).toContain('/underground/sluice-v1.webp');
    expect(await icon(5)).toBe(highIcon);
    const swept = page.locator('.hg-wanderer[data-intent=swept]');
    await expect(swept.locator('.hg-avatar-label small')).toBeVisible();
    await expect(swept).toHaveAccessibleName(/In the current/);
    await expect(page.locator('.hg-flood-wheel[data-spent=true]')).toHaveCount(1);
    await expect(page.locator('.hg-cell[aria-current="location"]')).toHaveCSS('outline-style', 'none');
    await expect(page.locator('.hg-flood-wheel[data-spent=true]')).toBeHidden();
    await expect(page.locator('.hg-flood-wheel[data-spent=false]')).toBeVisible();
    await page.locator('.hg-viewport').screenshot({ path: info.outputPath('current.png') });
    await page.goto('/e2e/fixtures/hollow-gate-consumable.html?landing');
    await expect(page.getByRole('heading', { name: 'The Ferryman', exact: true })).toBeVisible();
    await expect(page.locator('.hg-boss-cinematic img')).toHaveAttribute('src', /ferryman/);
    await page.screenshot({ path: info.outputPath('ferry.png') });
    await page.getByRole('button', { name: 'Approach the ferry' }).click();
    await expect(page.locator('.hg-spirit[data-foe=boss]')).toHaveAttribute('src', /ferryman/);
    await expect(terrain).toHaveAttribute('data-material', 'slate');
    await expect(terrain).toHaveAttribute('data-rooms', '1');
    await expect(page.locator('.hg-spirit[data-foe=boss]')).toBeInViewport({ ratio: .97 });
    await expect(page.locator('[data-actor=ferryman][data-ready]')).toBeInViewport({ ratio: .97 });
    await page.locator('.hg-viewport').screenshot({ path: info.outputPath('landing.png') });
    await expect(page.locator('.hg-watch')).toContainText('The Drowned Prison');
});

test('Drowned Prison projects walking, zoom, explored passages and live floor targets together', async ({ page }, info) => {
    test.setTimeout(180_000);
    // A remote keydown/keyup pair can exceed the game's held-walk interval
    // on a busy worker. Pause only for that pair so this is exactly one step.
    await page.clock.install();
    const tapKey = async (key: string) => {
        await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
        await page.keyboard.press(key);
        await page.clock.resume();
    };
    await page.goto('/e2e/fixtures/hollow-gate-consumable.html?intake');
    const viewport = page.locator('.hg-viewport'), board = page.locator('.hg-board');
    const terrain = viewport.locator('.prison-terrain');
    const pin = viewport.locator('.hg-avatar:not(.hg-wanderer)').last();
    const cell = (x: number, y: number) => board.locator(`[aria-colindex="${x + 1}"][aria-rowindex="${y + 1}"]`);
    const aligned = async (x: number, y: number) => {
        const tile = cell(x, y);
        await expect(tile).toHaveAttribute('aria-current', 'location');
        await expect.poll(async () => {
            const target = await tile.boundingBox(), actor = await pin.boundingBox();
            if (!actor || !target) return Infinity;
            return Math.hypot(actor.x + actor.width / 2 - target.x - target.width / 2, actor.y + actor.height - target.y - target.height / 2);
        }).toBeLessThan(2);
        await expect(pin).toBeInViewport({ ratio: .98 });
    };
    await expect(terrain).toHaveAttribute('data-material', 'slate');
    await viewport.scrollIntoViewIfNeeded();
    await aligned(20, 17);
    const start = (await cell(20, 17).boundingBox())!;
    const east = (await cell(21, 17).boundingBox())!;
    const north = (await cell(20, 16).boundingBox())!;
    expect(east.x).toBeGreaterThan(start.x);
    expect(east.y).toBeGreaterThan(start.y);
    expect(north.x).toBeGreaterThan(start.x);
    expect(north.y).toBeLessThan(start.y);
    // Click on the upright wheel itself, above the receding floor plane.
    const wheel = (await page.locator('.hg-flood-wheel img').boundingBox())!;
    const tap = (x: number, y: number) => info.project.use.hasTouch ? page.touchscreen.tap(x, y) : page.mouse.click(x, y);
    await tap(wheel.x + wheel.width / 2, wheel.y + wheel.height / 2);
    await aligned(20, 16);
    await expect(board).toHaveAttribute('data-water', 'current');
    await tapKey('ArrowDown');
    await aligned(20, 17);
    await expect(page.locator('.hg-flood-wheel[data-spent=true]')).toBeVisible();
    await viewport.screenshot({ path: info.outputPath('release.png') });
    const before = Number(await board.getAttribute('data-tile-size'));
    await page.getByRole('button', { name: 'Zoom out to explored rooms' }).click();
    await expect.poll(async () => Number(await board.getAttribute('data-tile-size'))).toBeLessThan(before);
    await aligned(20, 17);
    await expect(cell(23, 17)).toHaveCount(0);
    await cell(22, 17).click();
    await aligned(22, 17);
    await expect(cell(23, 17)).toBeVisible();
    await expect(terrain).toHaveAttribute('data-rooms', '1');
    await tapKey('d');
    await aligned(23, 17);
    await expect(terrain).toHaveAttribute('data-rooms', '1');
    await expect(cell(26, 17)).toHaveCount(0);
    await cell(25, 17).click();
    await aligned(25, 17);
    await expect(terrain).toHaveAttribute('data-rooms', '2');
    await expect(cell(26, 17)).toBeVisible();
    await expect(cell(20, 17)).toHaveClass(/hg-dim/);
    await viewport.screenshot({ path: info.outputPath('passage.png') });
    await page.getByRole('button', { name: 'Zoom in on chamber' }).click();
    await aligned(25, 17);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await tapKey('d');
    await aligned(26, 17);
    await tapKey('ArrowLeft');
    await aligned(25, 17);
    await page.getByRole('button', { name: 'Zoom out to explored rooms' }).click();
    await aligned(25, 17);
});

test('Three-quarter a party gathering on one tile keeps both partners and their calls visible', async ({ page }, info) => {
    const code = 'a01728534efb';
    await page.addInitScript(invite => {
        sessionStorage.setItem('seal-relay.v1.hollow.RelicDiver', invite);
        localStorage.setItem('worldAvatarMode.v1', '2d');
    }, code);
    let apart = false;
    await page.route('**/api/dungeon/step', async route => {
        await route.fulfill({ json: { relay: { code, activity: 'hollow', round: 0, expires: Date.now() + 60_000, members: [
            { self: true, name: 'RelicDiver', trail: { floor: 1, tile: 23 } },
            { self: false, name: 'Reed', trail: { floor: 1, tile: apart ? 17 : 23, call: 'help', model: 'starter-two' } },
            { self: false, name: 'Flint', trail: { floor: apart ? 2 : 1, tile: 23, call: 'regroup' } },
        ] } } });
    });
    await page.goto('/e2e/fixtures/hollow-gate-consumable.html?modelNpc=bandit');
    const left = page.locator('.hg-avatar[data-flank=left]');
    const right = page.locator('.hg-avatar[data-flank=right]');
    await expect(left).toContainText('Reed');
    await expect(right).toContainText('Flint');
    await expect(left.getByText('Needs help')).toBeVisible();
    await expect(right.getByText('Regroup')).toBeVisible();
    const names = page.locator('.hg-avatar-label[data-party-side]');
    await expect(names).toHaveCount(2);
    const bounds = await names.evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().toJSON()));
    expect(bounds[0].right).toBeLessThan(bounds[1].left);
    await page.locator('.hg-viewport').screenshot({ path: info.outputPath('regroup.png') });
    apart = true;
    await expect(names).toHaveCount(1, { timeout: 12_000 });
    await expect(names).toContainText('Reed');
    await expect(page.locator('.hg-avatar[data-flank]')).toHaveCount(0);

    // The projected tile two rows down and one column across puts the
    // Wayfarer's name exactly where a companion's call used to be drawn.
    apart = false;
    await page.goto('/e2e/fixtures/hollow-gate-consumable.html?modelNpc=wayfarer&regroup');
    await expect(names).toHaveCount(2);
    await expect(page.locator('.hg-wanderer .hg-avatar-label')).toContainText('Relic Wayfarer');
    await expect(page.locator('.hg-avatar[data-runner]')).toHaveCount(3);
    await expect.poll(async () => page.locator('.hg-avatar-label').evaluateAll(nodes => {
        const bounds = nodes.map(node => node.getBoundingClientRect());
        return bounds.every((a, i) => bounds.slice(i + 1).every(b =>
            a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom));
    })).toBe(true);
    const view = page.locator('.hg-viewport');
    await view.screenshot({ path: info.outputPath('wayfarer-party.png') });
    const centres = await page.locator('.hg-avatar[data-runner]').evaluateAll(nodes => nodes.map(n => {
        const box = n.getBoundingClientRect();
        return { mid: box.x + box.width / 2, size: box.width };
    }).sort((a, b) => a.mid - b.mid));
    for (let i = 1; i < centres.length; i++)
        expect(centres[i]!.mid - centres[i-1]!.mid).toBeGreaterThan(centres[i]!.size * .75);
});

test('a shared patrol updates a stationary player and ignores delayed positions', async ({ page }, info) => {
    const code = 'acccbbb12345';
    await page.addInitScript(invite => {
        sessionStorage.setItem('seal-relay.v1.hollow.RelicDiver', invite);
        localStorage.setItem('worldAvatarMode.v1', '2d');
    }, code);
    let polls = 0;
    await page.route('**/api/dungeon/step', async route => {
        const latest = ++polls === 1;
        const node = 'floor:1:tile:25';
        await route.fulfill({ json: { relay: { code, activity: 'hollow', round: 0, expires: Date.now() + 60_000, members: [
            { self: true, name: 'RelicDiver', trail: { floor: 1, tile: 23 } },
            { self: false, name: 'Reed', trail: { floor: 1, tile: 17, call: 'help', foe: { node, name: 'Cavern Bandit' } } },
        ], patrol: [{ nodeId: node, origin: 25, role: 'bandit', patrolAt: latest ? 2 : 1, tile: latest ? 24 : 25 }] } } });
    });
    await page.goto('/e2e/fixtures/hollow-gate-consumable.html?modelNpc=bandit');
    await expect(page.locator('.trail-party')).toContainText('Shared patrol');
    const hunter = page.getByRole('button', { name: /Cavern Bandit, Fighting Reed/ });
    await expect(hunter).toBeVisible();
    await expect(hunter).toHaveAttribute('data-intent', 'engaged');
    await expect(hunter.locator('small')).toHaveText('Fighting Reed');
    const nameplate = page.locator('.hg-avatar-label[data-party-side]');
    await expect(nameplate.getByText('Needs help')).toBeVisible();
    const tag = await nameplate.boundingBox();
    expect(tag!.y + tag!.height).toBeLessThan((await hunter.boundingBox())!.y);
    await expect.poll(() => polls).toBeGreaterThan(1);
    await hunter.focus();
    await hunter.press('Enter');
    await expect(page.locator('body')).toHaveAttribute('data-npc-picked', '24');
    await page.locator('.hg-viewport').screenshot({ path: info.outputPath('hunter.png') });
});

test('shared relic floor restores the party after reload and signals at server positions', async ({ page }, info) => {
    process.env.NODE_ENV = 'test';
    process.env.SHINOBIX_QA_MEMORY_KV = '1';
    const { kv, saveStoreKind } = await import('../../api/_storage');
    if (saveStoreKind !== 'memory-qa') throw new Error('This fixture needs isolated storage');
    const { sealRelay, prepareTrailSeat } = await import('../../api/dungeon/_seal-relay');
    const { dungeonMapKey } = await import('../../api/dungeon/_ward');
    const token = '1'.repeat(32), runToken = '2'.repeat(32);
    const activity = 'dungeon';
    const paid = { entry: 'key', token, element: 'Fire', spentKeyId: 'key', floorVersion: 2 };
    await kv.set('save:guide', { character: { activeDungeonRun: paid } });
    const host = await sealRelay('guide', token, { activity, op: 'host' });
    if (!('relay' in host && host.relay)) throw new Error('Missing host');
    const code = host.relay.code;
    await kv.set('save:scout', { character: { name: 'scout' } });
    await sealRelay('guide', token, { activity, op: 'invite', code, target: 'scout' });
    const seat = await prepareTrailSeat('scout', runToken, code, { activity, element: 'Fire' });
    if (seat?.activity !== 'dungeon') throw new Error('No shared room');
    await kv.set('save:scout', { character: { redeemedDungeonRuns: ['first'], activeDungeonRun: { ...paid, partyPattern: seat.pattern, token: runToken } } });
    await kv.set(seat.atomicProof.key, seat.atomicProof.value);
    const floor = elementalDungeonFloor(token, 2);
    await kv.set(dungeonMapKey('guide'), { token, position: floor.spawn + 2 });
    await page.addInitScript(invite => sessionStorage.setItem('seal-relay.v1.dungeon.scout', invite), code);
    await page.route('**/api/dungeon/step', async route => {
        const input = route.request().postDataJSON();
        const result = input.action === 'resume' ? { ok: true, pattern: seat.pattern, position: floor.spawn, floorVersion: 2 }
            : await sealRelay('scout', runToken, input);
        await route.fulfill({ status: 'error' in result ? 409 : 200, json: result });
    });
    await page.goto('/e2e/fixtures/underground.html?seat=trail');
    await expect(page.locator('.trail-party')).toContainText('2 east');
    await expect(page.locator('.hg-avatar-label')).toContainText('guide');
    await page.locator('.underground-journal summary').click();
    await page.getByRole('button', { name:'Equip', exact:true }).click();
    await page.getByRole('button', { name: 'Regroup' }).click();
    await expect(page.getByText('Signal sent')).toBeVisible();
    const received = await sealRelay('guide', token, { activity, op: 'poll', code });
    expect('relay' in received && received.relay?.members[1]?.trail?.call).toBe('regroup');
    expect('relay' in received && received.relay?.members[1]?.title).toBe('Relic bearer');
    await page.reload();
    await expect(page.locator('.underground-journal summary')).toContainText('Relic bearer');
    await expect(page.locator('.trail-party')).toContainText('2 east');
    await sealRelay('guide', token, { activity, op: 'help', code });
    await expect(page.locator('.trail-party')).toContainText('Needs help');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath('shared-trail.png'), fullPage: true });
    // Two moves between polls must play west then south, even on a slow display.
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    const guide = page.locator('.hg-avatar').filter({ hasText: 'guide' });
    const motion = await guide.evaluateHandle(figure => {
        const frames: number[][] = [];
        const sample = () => {
            const match = figure.style.transform.match(/^translate\(([-\d.]+)px, ([-\d.]+)px\)/);
            if (match) frames.push([Number(match[1]), Number(match[2])]);
        };
        sample();
        const observer = new MutationObserver(sample);
        observer.observe(figure, { attributes: true, attributeFilter: ['style'] });
        return { frames, observer };
    });
    const start = floor.spawn + 2, corner = start - 1, end = corner + floor.width;
    await kv.set(dungeonMapKey('guide'), { token, position: end,
        partyPath: { floor: 1, width: floor.width, sequence: 2, tiles: [start, corner, end] } });
    await expect(page.locator('.trail-party')).toContainText('1 south · 1 east');
    await expect(guide).not.toHaveClass(/is-walking/);
    const frames = await motion.evaluate(({ frames, observer }) => { observer.disconnect(); return frames; });
    const [x, y] = frames[0]!;
    const [a, b, c, d] = ground;
    const px = Number(await page.locator('.hg-board').getAttribute('data-tile-size'));
    expect(px).toBeGreaterThan(0);
    // Undo the ground projection before checking the two straight legs.
    // A direct diagonal glide must still fail this check.
    const route = frames.map(([fx, fy]) => {
        const u = fx! - x!, v = fy! - y!, det = (a * d - b * c) * px;
        return [(d * u - c * v) / det, (a * v - b * u) / det];
    });
    expect(route.at(-1)![0]).toBeCloseTo(-1, 4);
    expect(route.at(-1)![1]).toBeCloseTo(1, 4);
    expect(route.some(([u, v]) => Math.abs(u! + 1) < .0001 && Math.abs(v!) < .0001)).toBe(true);
    expect(route.every(([u, v]) => Math.abs(v!) < .0001 || Math.abs(u! + 1) < .0001)).toBe(true);
    await motion.dispose();
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await kv.set(dungeonMapKey('guide'), { token, position: floor.spawn,
        partyPath: { floor: 1, width: floor.width, sequence: 4, tiles: [start, corner, end, corner, floor.spawn] } });
    await expect(guide).toHaveAttribute('data-flank', 'left', { timeout: 12_000 });
    await expect(guide.locator('.hg-avatar-label b')).toHaveText('guide');
    await page.locator('.seal-relay summary').click();
    let challenge = await sealRelay('guide', token, { activity, op: 'summon', code });
    while ('relay' in challenge && challenge.relay?.battle) {
        const battle = challenge.relay.battle;
        const { kind, target } = guardianIntent(battle);
        const choices = battle.chakra.map<number>(c => c ? 0 : 3);
        if (kind === 'rush') choices[1 - target] = 2;
        if (kind === 'mirror') choices[target] = 3;
        if (kind === 'chant' && battle.chakra[1 - target]! >= 2) choices[1 - target] = 1;
        await sealRelay('guide', token, { activity, code, op: 'move', battleId: battle.id, turn: battle.turn, sign: choices[0] });
        const panel = page.locator('.party-guardian');
        await expect(panel).toContainText('Turn ' + battle.turn + ' of 8');
        if (battle.turn === 1) {
            const actor = panel.locator('.expedition-actor[data-ready]');
            await expect(actor).toHaveAttribute('data-actor', 'catacombs-ash-palm-shinobi');
            await expect(actor).toBeVisible();
            await expect(panel.locator('.guardian-portrait')).toHaveAttribute('data-intent', kind);
            await panel.screenshot({ path: info.outputPath('guardian.png') });
        }
        await panel.getByRole('button', { name: new RegExp('^' + guardianMoves[choices[1]!]![0]) }).click();
        await expect(page.locator('.seal-relay')).not.toContainText('Turn ' + battle.turn + ' of 8');
        challenge = await sealRelay('guide', token, { activity, op: 'poll', code });
    }
    await expect(page.getByText(/Cinder Vow defeated/)).toBeVisible();
    await page.getByRole('button', { name:'Open passage' }).click();
    await expect(page.getByText('Seal restored.', { exact:false })).toBeVisible();
    await expect(page.locator('.trail-party')).toBeVisible();
});

async function loadDungeon(page: Page, element: DungeonElement) {
    test.setTimeout(120_000);
    process.env.NODE_ENV = 'test';
    process.env.SHINOBIX_QA_MEMORY_KV = '1';
    process.env.SESSION_SECRET = 'isolated-forge-workshop-test';
    const { kv, saveStoreKind } = await import('../../api/_storage');
    if (saveStoreKind !== 'memory-qa') throw new Error('This fixture needs isolated storage');
    const { issuePlayerToken } = await import('../../api/_auth');
    const { default: module, dungeonMapKey } = await import('../../api/dungeon/step');
    const step = typeof module === 'function' ? module : (module as { default: typeof module }).default;
    const token = '2'.repeat(32);
    await kv.del(dungeonMapKey('scout'));
    const partyPattern = ['Wind', 'Earth', 'Lightning'].includes(element) ? (page.viewportSize()!.width < 500 ? 20 : 2) : undefined;
    await kv.set('save:scout', { character: { activeDungeonRun: { token, element, floorVersion: 2, entry: 'key', partyPattern } } });
    await page.route('**/api/dungeon/step', async route => {
        let status = 200, json = {};
        const response = { status: (code: number) => { status = code; return response; },
            json: (value: object) => { json = value; return response; }, setHeader: () => response, end: () => response };
        await step({ method: 'POST', headers: { 'x-player-token': issuePlayerToken('scout') },
            socket: { remoteAddress: '127.0.0.1' }, body: route.request().postDataJSON() } as never, response as never);
        await route.fulfill({ status, json });
    });
    await page.goto('/e2e/fixtures/underground.html?seat=' + (element === 'Fire' ? 'trail' : element.toLowerCase()));
    return token;
}

async function climbPass(page: Page, token: string, phase: number) {
    const board = monastery(token, phase);
    let at = board.start.at;
    await expect(page.getByText(galeTrials[phase]!)).toBeVisible();
    for (const tile of mountainRoute(board)!) {
        if (tile === at) await page.getByRole('button', { name: 'Wait', exact: true }).click();
        else if (phase === 2) await page.locator('.gale-range').press(tile - at === 4 ? 'ArrowDown' : tile - at === -4 ? 'ArrowUp' : tile > at ? 'ArrowRight' : 'ArrowLeft');
        else await page.locator('[data-landing="' + tile + '"]').click();
        at = tile;
    }
}

async function wireDrums(page: Page, token: string, phase: number, capture?: string) {
    const board = stormTemple(token, phase), path = stormRoute(board)!;
    const socket = (i: number) => page.locator('[data-socket="' + path[i] + '"]');
    const click = (name: string) => page.getByRole('button', { name, exact: true }).click();
    await expect(page.getByText(stormTrials[phase]!)).toBeVisible();
    await expect(page.locator('.storm-panel header')).toHaveCSS('background-image', /trial-lightning-v1/);
    if (!phase) {
        await click('Hint');
        await expect(socket(0)).toHaveAttribute('data-hint', 'true');
        await socket(0).press('Enter');
        await expect(socket(1)).toHaveAttribute('data-next', 'true');
        await expect(page.locator('.storm-grid [data-match=true]')).toHaveCount(1);
        const delta = path[1]! - path[0]!;
        await socket(0).press(['ArrowUp', 'ArrowRight', 'ArrowDown', 'ArrowLeft'][[-board.width, 1, board.width, -1].indexOf(delta)]!);
        await expect(socket(1)).toBeFocused();
        await socket(1).press('Space');
        await click('Undo');
        await expect(socket(0)).toHaveAttribute('data-head', 'true');
        await click('Lift line');
        await expect(socket(0)).toHaveAttribute('data-used', 'false');
    }
    if (phase === 1) {
        const a = await socket(0).boundingBox(), b = await socket(1).boundingBox();
        await page.mouse.move(a!.x + a!.width / 2, a!.y + a!.height / 2);
        await page.mouse.down();
        await page.mouse.move(b!.x + b!.width / 2, b!.y + b!.height / 2, { steps: 6 });
        await page.mouse.up();
        await expect(socket(1)).toHaveAttribute('data-used', 'true');
        await click('Reset');
    }
    if (phase === 2) {
        // With this seed the opening row spans a rail. Cross it in a single pointer event.
        const from = await socket(0).boundingBox(), to = await socket(4).boundingBox();
        await page.mouse.move(from!.x + from!.width / 2, from!.y + from!.height / 2);
        await page.mouse.down();
        await page.mouse.move(to!.x + to!.width / 2, to!.y + to!.height / 2);
        await page.mouse.up();
        await expect(socket(4)).toHaveAttribute('data-head', 'true');
        await expect(socket(2)).toHaveAttribute('data-used', 'true');
        await click('Reset');
    }
    for (let i = 0; i < path.length; i++) {
        if (i === 0 && page.viewportSize()!.width < 500) await socket(i).tap();
        else await socket(i).click();
        if (capture && i === 14) {
            await page.locator('.storm-panel header img').evaluate(el => (el as HTMLImageElement).decode());
            expect(await socket(0).evaluate(el => el.getBoundingClientRect().width)).toBeGreaterThanOrEqual(44);
            expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
            const grid = page.locator('.storm-grid');
            expect(await grid.evaluate(el => el.getAnimations({ subtree:true }).length)).toBe(0);
            await page.emulateMedia({ reducedMotion: 'no-preference' });
            await expect.poll(() => grid.evaluate(el => el.getAnimations({ subtree:true }).length)).toBeGreaterThan(0);
            await page.screenshot({ path: capture, fullPage: true });
            await page.emulateMedia({ reducedMotion: 'reduce' });
        }
    }
    await expect(page.getByText('Temple charged')).toBeVisible();
}

async function expectTrialPieces(page: Page) {
    // Verify the sheet actually decodes and every visible piece addresses one complete frame.
    const images = page.locator('.trial-panel image');
    await images.first().waitFor({ state: 'attached' });
    expect(await images.evaluateAll(async elements => {
        const sheets = new Map<string, HTMLImageElement>();
        for (const image of elements as SVGImageElement[]) {
            const url = image.href.baseVal;
            const strip = image.ownerSVGElement!;
            const frame = strip.viewBox.baseVal;
            if (!sheets.has(url)) {
                const asset = new Image();
                asset.src = url;
                await asset.decode();
                sheets.set(url, asset);
            }
            const asset = sheets.get(url)!;
            if (asset.naturalHeight < 128 || asset.naturalWidth !== asset.naturalHeight * image.width.baseVal.value
                || frame.width !== 1 || frame.height !== 1 || frame.x < 0 || frame.x >= image.width.baseVal.value
                || strip.getBoundingClientRect().width < 1 || strip.getBoundingClientRect().height < 1) return false;
        }
        return sheets.size === 1;
    })).toBe(true);
}

test('Lightning hall, copper path, three circuits, reload and Lynx record', async ({ page }, info) => {
    const token = await loadDungeon(page, 'Lightning');
    test.setTimeout(240_000);
    const click = (name: string) => page.getByRole('button', { name, exact: true }).click();
    await expect(page.getByRole('button', { name: 'Inspect Lightning seals' })).toBeVisible({ timeout: 45000 });
    await page.screenshot({ path: info.outputPath('gate.png'), fullPage: true });
    await click('Inspect the silent drums');
    await expectTrialPieces(page);
    await wireDrums(page, token, 0);
    await click('Open passage');
    await expect(page.getByRole('button', { name: 'Charged drums' })).toBeDisabled();
    await click('Follow the copper path');
    await expect(page.getByText('Challenge the Thunder Lynx')).toBeVisible({ timeout: 45000 });
    await expect(page.locator('.temple-wire').first()).toBeAttached();
    await page.locator('.lynx-marker > img').evaluate(el => (el as HTMLImageElement).decode());
    await expect(page.locator('.lynx-marker [data-actor=thunder-lynx][data-ready]')).toBeVisible();
    const room = page.locator('.cavern-chamber-floor image[href$="storm-temple-v1.webp"]').first();
    await expect(room).toBeAttached();
    if (page.viewportSize()!.width >= 500) await expect(room).toHaveAttribute('transform', /^rotate\(180 /);
    else expect(await room.getAttribute('transform')).toBeNull();
    await room.evaluate(async el => {
        const img = new Image();
        img.src = el.getAttribute('href')!;
        await img.decode();
    });
    await page.screenshot({ path: info.outputPath('temple.png'), fullPage: true });
    await click('Inspect the thunder drums');
    for (let phase = 1; phase < stormTrials.length; phase++) {
        await expect(page.getByText(stormTrials[phase]!)).toBeVisible();
        if (phase === 2) {
            await page.reload();
            await click('Challenge the Thunder Lynx');
        }
        await wireDrums(page, token, phase, phase === 3 ? info.outputPath('storm.png') : undefined);
        await click('Seal circuit');
    }
    await click('Return to temple');
    await click('Walk to Gate Hall');
    await expect(page.getByText('Follow the copper path')).toBeVisible({ timeout: 45000 });
    await page.locator('.underground-journal summary').click();
    await expect(page.locator('.underground-journal .lynx-record')).toBeVisible();
    await page.screenshot({ path: info.outputPath('record.png'), fullPage: true });
});

async function solveVault(page: Page, token: string, phase: number) {
    const vault = stoneVault(token, phase);
    const route = vaultRoute(vault)!;
    const grid = page.locator('.mason-grid');
    await expect(page.getByText(vaultTrials[phase]!)).toBeVisible();
    if (!phase) {
        const key = ['ArrowUp', 'ArrowRight', 'ArrowDown', 'ArrowLeft'][[-5, 1, 5, -1].indexOf(route[0]! - vault.start.at)]!;
        await grid.press(key);
        await expect(page.getByText('Moves 1', { exact: true })).toBeVisible();
        await page.getByRole('button', { name: 'Undo' }).click();
        await page.getByRole('button', { name: 'Hint' }).click();
        await expect(page.locator('.mason-panel [role=status]')).toContainText(/Walk|Push/);
        await expect(grid.locator('[data-hint=true]')).toHaveAttribute('data-slab', String(route[0]));
    }
    for (const tile of route) await grid.locator('[data-slab="' + tile + '"]').click();
    await expect(page.getByText('All plates held')).toBeVisible();
}

test('Earth hall, fortress ramp, pressure plates, reload and Mason record', async ({ page }, info) => {
    const token = await loadDungeon(page, 'Earth');
    test.setTimeout(240_000);
    const click = (name: string) => page.getByRole('button', { name, exact: true }).click();
    await expect(page.getByRole('button', { name: 'Inspect Earth seals' })).toBeVisible();
    const plate = page.locator('.mason-grooves');
    const bounds = await plate.boundingBox();
    expect(bounds && bounds.x >= 0 && bounds.height >= 44 && bounds.x + bounds.width < page.viewportSize()!.width / 2).toBe(true);
    expect(await plate.evaluate(el => el.getAnimations({ subtree: true }).length)).toBe(0);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await expect.poll(() => plate.evaluate(el => el.getAnimations({ subtree: true }).length)).toBeGreaterThan(0);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.screenshot({ path: info.outputPath('gate.png'), fullPage: true });
    await click('Inspect the bronze plate');
    await expectTrialPieces(page);
    await solveVault(page, token, 0);
    await click('Open passage');
    await expect(page.getByRole('button', { name: 'Sunken plate' })).toBeDisabled();
    await click('Descend the stone ramp');
    await expect(page.getByText('Challenge the Vault Mason')).toBeVisible({ timeout: 30000 });
    await page.locator('.mason-marker > img').evaluate(el => (el as HTMLImageElement).decode());
    await expect(page.locator('.mason-marker [data-actor=vault-mason][data-ready]')).toBeVisible();
    const vault = page.locator('.cavern-chamber-floor image[href$="earth-vault-v1.webp"]').first();
    await expect(vault).toBeAttached();
    if (page.viewportSize()!.width >= 500) await expect(vault).toHaveAttribute('transform', /^rotate\(180 /);
    else expect(await vault.getAttribute('transform')).toBeNull();
    await vault.evaluate(async el => {
        const img = new Image();
        img.src = el.getAttribute('href')!;
        await img.decode();
    });
    await page.screenshot({ path: info.outputPath('fortress.png'), fullPage: true });
    await click('Inspect the stone tortoise');
    for (let phase = 1; phase < vaultTrials.length; phase++) {
        await expect(page.getByText(vaultTrials[phase]!)).toBeVisible();
        if (phase === 2) {
            await page.reload();
            await click('Challenge the Vault Mason');
            await expect(page.getByText('Gate closed', { exact: true })).toBeVisible();
            await page.locator('[data-open=true][data-slab]').first().click();
            await click('Reset');
        }
        if (phase === 3) {
            await page.locator('.mason-panel header img').evaluate(el => (el as HTMLImageElement).decode());
            expect(await page.locator('[data-slab]').first().evaluate(el => el.getBoundingClientRect().width)).toBeGreaterThanOrEqual(44);
            expect(await page.locator('.mason-grid').evaluate(el => el.getAnimations({ subtree:true }).length)).toBe(0);
            expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
            await page.screenshot({ path: info.outputPath('houses.png'), fullPage: true });
        }
        await solveVault(page, token, phase);
        await click('Seal chamber');
    }
    await expect(page.getByText(/The Mason’s warning/)).toBeVisible();
    await click('Return to fortress');
    await click('Walk to Gate Hall');
    await expect(page.getByText('Descend the stone ramp')).toBeVisible({ timeout: 30000 });
    await page.locator('.underground-journal summary').click();
    await expect(page.locator('.underground-journal .mason-record')).toBeVisible();
    await page.screenshot({ path: info.outputPath('record.png'), fullPage: true });
});

test('Wind hall, sky bridge, three climbs, reload and Abbot record', async ({ page }, info) => {
    const token = await loadDungeon(page, 'Wind');
    test.setTimeout(180_000);
    const click = (name: string) => page.getByRole('button', { name, exact: true }).click();
    await click('Inspect Wind seals');
    await expectTrialPieces(page);
    await click('Wait');
    await click('Undo');
    await click('Hint');
    await expect(page.locator('.gale-panel [role=status]')).toContainText(/Cross|Wait/);
    await expect(page.locator('.gale-panel button[data-hint=true]')).toHaveCount(1);
    await expect(page.locator('.gale-reader')).toContainText('Open crossings');
    expect(await page.locator('.gale-range').evaluate(el => el.getAnimations({ subtree: true }).length)).toBe(0);
    await climbPass(page, token, 0);
    await click('Open passage');
    await click('Cross the sky bridge');
    await expect(page.getByText('Challenge the Gale Abbot')).toBeVisible();
    await page.locator('.abbot-marker > img').evaluate(el => (el as HTMLImageElement).decode());
    await expect(page.locator('.abbot-marker [data-actor=gale-abbot][data-ready]')).toBeVisible();
    const terrace = page.locator('.cavern-chamber-floor image[href$="gale-terrace-v1.webp"]').first();
    await expect(terrace).toBeAttached();
    if (page.viewportSize()!.width >= 500) await expect(terrace).toHaveAttribute('transform', /^rotate\(180 /);
    else expect(await terrace.getAttribute('transform')).toBeNull();
    await terrace.evaluate(async el => {
        const img = new Image();
        img.src = el.getAttribute('href')!;
        await img.decode();
    });
    await page.screenshot({ path: info.outputPath('monastery.png'), fullPage: true });
    await click('Inspect the feather fan');
    for (let phase = 1; phase < galeTrials.length; phase++) {
        await expect(page.getByText(galeTrials[phase]!)).toBeVisible();
        if (phase === 1) {
            for (let i = 0; i < monastery(token, phase).limit; i++) await click('Wait');
            await expect(page.getByText(/gale closes in/)).toBeVisible();
            await click('Reset');
        }
        if (phase === 2) {
            await page.reload();
            await click('Challenge the Gale Abbot');
            await expect(page.getByText('Crimson ropes')).toBeVisible();
            expect(await page.locator('.gale-range').evaluate(el => el.getAnimations({ subtree: true }).length)).toBe(0);
            await page.emulateMedia({ reducedMotion: 'no-preference' });
            await expect.poll(() => page.locator('.gale-range').evaluate(el => el.getAnimations({ subtree: true }).length)).toBeGreaterThan(0);
            await page.emulateMedia({ reducedMotion: 'reduce' });
            await page.locator('.gale-panel header img').evaluate(el => (el as HTMLImageElement).decode());
            expect(await page.locator('[data-landing]').first().evaluate(el => el.getBoundingClientRect().width)).toBeGreaterThanOrEqual(44);
            expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
            await page.screenshot({ path: info.outputPath('climb.png'), fullPage: true });
        }
        await climbPass(page, token, phase);
        await click('Seal climb');
    }
    await click('Return to monastery');
    await click('Walk to Gate Hall');
    await expect(page.getByText('Cross the sky bridge')).toBeVisible();
    await page.locator('.underground-journal summary').click();
    const record = page.locator('.underground-journal').getByRole('figure', { name: /The Gale Abbot/ });
    await expect(record).toBeVisible();
    await record.screenshot({ path: info.outputPath('record.png') });
});

async function navigateShrine(page: Page, token: string, phase: number) {
    const panel = page.locator('.tide-panel');
    const chart = bellShrine(token, phase);
    await expect(panel.getByText(chart.name)).toBeVisible();
    let captured = false;
    for (const move of crossing(chart)!) {
        if (move === 'tide') {
            await panel.locator('.tide-main').click();
            if (phase === 1 && !captured) {
                await expect(panel.locator('.tide-pool')).toHaveAttribute('data-high', 'true');
                await panel.screenshot({ path: test.info().outputPath('undertow.png') });
                captured = true;
            }
        } else if (phase === 2) await panel.locator('.tide-pool').press(({ north: 'ArrowUp', south: 'ArrowDown', west: 'ArrowLeft', east: 'ArrowRight' })[move]);
        else await panel.locator('[data-step="' + move + '"]').click();
    }
}

test('Water hall, drowned stair, tides, reload and Heron discovery', async ({ page }, info) => {
    const token = await loadDungeon(page, 'Water');
    test.setTimeout(180_000);
    const click = (name: string) => page.getByRole('button', { name, exact: true }).click();
    await click('Inspect Water seals');
    await expectTrialPieces(page);
    const pool = page.locator('.tide-pool');
    const tideButton = page.locator('.tide-main');
    await expect(tideButton.locator('kbd')).toHaveText('T');
    await expect(tideButton).toHaveAccessibleName('Raise tide');
    await expect(tideButton).toHaveAttribute('aria-keyshortcuts', 'T');
    expect(await tideButton.evaluate(el => el.getBoundingClientRect().bottom
        <= document.querySelector('.tide-pool')!.getBoundingClientRect().top)).toBe(true);
    await expect(page.locator('.tide-reader')).toContainText('Available moves');
    await expect(page.locator('.tide-key')).toHaveText('Low tideArches openReefs closed');
    await expect(pool.locator('[aria-label*="Arch"] .tide-ford svg').first()).toHaveAttribute('viewBox', '3 0 1 1');
    await expect(pool.locator('[aria-label*="Reef"] .tide-ford svg').first()).toHaveAttribute('viewBox', '5 0 1 1');
    expect(await pool.evaluate(el => el.getAnimations({ subtree: true }).length)).toBe(0);
    await page.locator('.tide-panel').screenshot({ path: info.outputPath('gate-pool.png') });
    await click('Raise tide');
    await expect(pool).toHaveAttribute('data-high', 'true');
    await expect(page.locator('.tide-key')).toHaveText('High tideArches closedReefs open');
    await expect(pool.locator('[aria-label*="Arch"] .tide-ford svg').first()).toHaveAttribute('viewBox', '4 0 1 1');
    await expect(pool.locator('[aria-label*="Reef"] .tide-ford svg').first()).toHaveAttribute('viewBox', '6 0 1 1');
    await page.locator('.tide-panel').screenshot({ path: info.outputPath('high-water.png') });
    await expect(page.locator('.tide-key [data-active=true]')).toContainText('Reefs open');
    await expect(page.locator('.tide-panel [role=status]')).toContainText('Lower tide');
    await click('Undo');
    await expect(pool).toHaveAttribute('data-high', 'false');
    await click('Hint');
    await expect(page.locator('.tide-panel [role=status]')).toContainText('Row');
    await pool.locator('[data-hint=true]').click();
    await expect(page.getByRole('button', { name: 'Raise tide' })).toBeDisabled();
    await pool.press('t');
    await expect(pool).toHaveAttribute('data-high', 'false');
    await expect(page.locator('.tide-panel [role=status]')).toContainText('arch');
    await pool.press('ArrowDown');
    await expect(pool.locator('[data-drift=true]')).toHaveAttribute('data-available', 'true');
    const landing = pool.locator('[data-landing=true]');
    await expect(landing).toHaveAccessibleName(/Bell 1.*current landing/);
    await page.locator('.tide-panel').screenshot({ path: info.outputPath('current-preview.png') });
    await landing.click();
    await expect(page.locator('.tide-panel [role=status]')).toContainText('Bell 1 rings');
    await pool.press('ArrowLeft');
    await expect(page.locator('.tide-panel [role=status]')).toContainText('reef');
    await click('Hint');
    await expect(page.locator('.tide-main')).toHaveAttribute('data-hint', 'true');
    await expect(page.locator('.tide-panel [role=status]')).toContainText('cover the reef');
    await pool.press('t');
    await expect(pool).toHaveAttribute('data-high', 'true');
    await click('Reset');
    // Follow the visible landmarks using only the board. Tapping the
    // exposed reef in the trapped position changes the water, not the boat.
    const goal = pool.locator('[data-goal=true][data-sail=true]');
    await expect(goal).toHaveAccessibleName(/Bell 1/);
    await goal.click();
    await expect(tideButton).toHaveAttribute('data-hint', 'true');
    await expect(pool.locator('[data-sail=true]')).toHaveCount(0);
    await expect(pool.locator('.tide-wake')).toBeVisible();
    await page.locator('.tide-panel').screenshot({ path: info.outputPath('raise-at-bell.png') });
    await pool.locator('[aria-label*="Reef"]').first().click();
    await expect(pool).toHaveAttribute('data-high', 'true');
    await expect(pool.locator('[aria-label^="Paper boat"]')).toHaveAccessibleName(/Bell 1/);
    await expect(goal).toHaveAccessibleName(/Lotus/);
    await page.locator('.tide-panel').screenshot({ path: info.outputPath('lotus-pool.png') });
    await goal.click();
    await expect(tideButton).toHaveAccessibleName('Lower tide');
    await expect(tideButton).toHaveAttribute('data-hint', 'true');
    await page.keyboard.press('t');
    await expect(goal).toHaveAccessibleName(/Pier/);
    await goal.click();
    await expect(page.getByRole('button', { name: 'Open passage' })).toBeEnabled();
    await click('Undo');
    await expect(page.getByRole('button', { name: 'Open passage' })).toHaveCount(0);
    await click('Reset');
    await navigateShrine(page, token, 0);
    await click('Open passage');
    await click('Descend the drowned stair');
    await expect(page.getByText('Challenge the Bell Heron')).toBeVisible();
    await page.locator('.heron-marker > img').evaluate(el => (el as HTMLImageElement).decode());
    await expect(page.locator('.heron-marker [data-actor=bell-heron][data-ready]')).toBeVisible();
    await page.screenshot({ path: info.outputPath('shrine.png'), fullPage: true });
    await click('Inspect the bronze bell');
    for (let phase = 1; phase < shrineRounds; phase++) {
        await expect(page.getByText(bellShrine(token, phase).name)).toBeVisible();
        if (phase === 1) {
            const tide = page.locator('.tide-main');
            for (let i = 0; i < bellShrine(token, phase).limit - 1; i++) await tide.click();
            await click('Hint');
            await expect(page.locator('.tide-panel [role=status]')).toContainText(/Undo \d+ strokes/);
            await expect(page.getByRole('button', { name: 'Undo' })).toHaveAttribute('data-hint', 'true');
            await tide.click();
            await expect(page.locator('.tide-panel [role=status]')).toContainText('water stills');
            await click('Reset');
        }
        if (phase === 2) {
            await page.reload();
            await click('Challenge the Bell Heron');
            await expect(page.getByText('The answering bell')).toBeVisible();
            await page.locator('.tide-panel header img').evaluate(el => (el as HTMLImageElement).decode());
            expect(await pool.locator('button').first().evaluate(el => el.getBoundingClientRect().width)).toBeGreaterThanOrEqual(44);
            expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
            await page.screenshot({ path: info.outputPath('crossing.png'), fullPage: true });
        }
        await navigateShrine(page, token, phase);
        await click('Land at pier');
    }
    await click('Return to shrine');
    await click('Walk to Gate Hall');
    await expect(page.getByText('Descend the drowned stair')).toBeVisible();
    await page.locator('.underground-journal summary').click();
    await expect(page.locator('.underground-journal .heron-record')).toBeVisible();
    await page.locator('.heron-record').screenshot({ path: info.outputPath('record.png') });
});

test('Fire hall, hidden forge, retry, reload, journal and return walk', async ({ page }, info) => {
    const token = await loadDungeon(page, 'Fire');
    const click = (name: string) => page.getByRole('button', { name, exact: true }).click();
    const solve = async (phase: number) => {
        if (phase === 1) {
            // Follow only the player's in-room clues, including an early finish.
            for (let i = 0; i < 4 && !await page.getByRole('button', { name: 'Break seal' }).count(); i++) {
                await click('Hint');
                await page.locator('.kiln-stone[data-hint=true]').click();
            }
            await expect(page.locator('.kiln-stone:enabled')).toHaveCount(0);
        } else for (const n of routeFurnace(token, phase)) await page.locator('.kiln-stone').nth(n).click();
        const flues = page.locator('.kiln-flue');
        await expect(flues).toHaveText([phase === 2 ? 'Dark' : 'Lit', phase === 1 ? 'Dark' : 'Lit']);
        await expect(flues.first()).toHaveAccessibleName(phase === 2 ? /Upper flue, dark, keep/ : /Upper flue, lit/);
        await expect(flues.last()).toHaveAccessibleName(phase === 1 ? /Lower flue, dark, keep/ : /Lower flue, lit/);
        await expect(page.locator('.kiln-stone[data-turn] > svg')).toHaveCSS('animation-name', 'none');
        if (phase === 1) await page.locator('.kiln-panel').screenshot({ path: info.outputPath('flues.png') });
        await click(phase ? 'Break seal' : 'Open passage');
    };
    await click('Inspect Fire seals');
    await expectTrialPieces(page);
    await solve(0);
    await click('Walk to the forge');
    await expect(page.getByText('Challenge the Kiln Keeper')).toBeVisible();
    await page.locator('.kiln-marker > img').evaluate(el => (el as HTMLImageElement).decode());
    await expect(page.locator('.kiln-marker [data-actor=kiln-sentinel][data-ready]')).toBeVisible();
    await page.screenshot({ path: info.outputPath('forge-room.png'), fullPage: true });
    await click('Inspect the fox shrine');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    for (let n = 0; n < 4; n++) await page.locator('.kiln-stone').first().click();
    await expect(page.locator('.kiln-stone[data-turn] > svg')).toHaveCSS('animation-name', 'kilnTurn');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect(page.getByText(/smothers the fire/)).toBeVisible();
    await click('Undo');
    await expect(page.getByText(/1 turn left/)).toBeVisible();
    await click('Hint');
    await expect(page.getByText(/Too few turns/)).toBeVisible();
    await click('Reset');
    await expect(page.locator('.kiln-stone[data-turn]')).toHaveCount(0);
    await solve(1);
    await expect(page.getByText('Falling ash')).toBeVisible();
    await page.reload();
    await click('Challenge the Kiln Keeper');
    await expect(page.getByText('Falling ash')).toBeVisible();
    await page.locator('.kiln-banner img').evaluate(el => (el as HTMLImageElement).decode());
    expect(await page.locator('.kiln-stone').first().evaluate(el => el.getBoundingClientRect().width)).toBeGreaterThanOrEqual(44);
    for (const n of routeFurnace(token, 2).slice(0, -1)) await page.locator('.kiln-stone').nth(n).click();
    await expect(page.getByText(/1 turn left/)).toBeVisible();
    await page.screenshot({ path: info.outputPath('keeper.png'), fullPage: true });
    await click('Reset');
    await solve(2);
    await expect(page.getByText('Heart of the kiln')).toBeVisible();
    await solve(3);
    await expect(page.locator('.kiln-record')).toBeVisible();
    await click('Return to forge');
    await click('Walk to Gate Hall');
    await expect(page.getByText('Walk to the forge')).toBeVisible();
    await page.locator('.underground-journal summary').click();
    await expect(page.locator('.underground-journal .kiln-record')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('edit, reset and solve all five gate trials', async ({ page }, info) => {
    await page.goto('/e2e/fixtures/underground.html');
    await expect(page.locator('output')).toContainText('Routes valid');
    await page.getByRole('button', {name: 'Tile 0', exact:true}).click();
    await expect(page.locator('.board button').first()).toHaveAttribute('data-open', 'true');
    await page.getByText('Restore seed').click();
    await expect(page.locator('.board button').first()).toHaveAttribute('data-open', 'false');
    for (const element of DUNGEON_ELEMENTS) {
        await page.getByLabel('Nature').selectOption(element);
        if (element === 'Fire') await page.locator('.kiln-banner img').evaluate(image => (image as HTMLImageElement).decode());
        await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        if (element === 'Fire') {
            await page.screenshot({path: info.outputPath('fire.png'),fullPage:true});
            for (const i of routeFurnace('ember-pass', 0)) await page.locator('.kiln-stone').nth(i).click();
        } else if (element === 'Water') {
            await navigateShrine(page, 'ember-pass', 0);
        } else if (element === 'Wind') {
            await climbPass(page, 'ember-pass', 0);
        } else if (element === 'Earth') {
            await solveVault(page, 'ember-pass', 0);
        } else {
            await wireDrums(page, 'ember-pass', 0);
        }
        await page.getByRole('button', {name:'Open passage'}).click();
        await expect(page.getByText('Passage open')).toBeVisible();
        await expect(page.locator('output')).toContainText('Routes valid');
        await page.getByText('Try again').click();
    }
});

test('two independently paid seats pass clues and restore their own passages', async ({ page, context }, info) => {
    test.setTimeout(150_000);
    process.env.NODE_ENV = 'test';
    process.env.SHINOBIX_QA_MEMORY_KV = '1';
    const { kv, saveStoreKind } = await import('../../api/_storage');
    if (saveStoreKind !== 'memory-qa') throw new Error('This fixture needs isolated storage');
    const { sealRelay } = await import('../../api/dungeon/_seal-relay');
    const pages = [page, await context.newPage()];
    for (const [index, actor] of pages.entries()) {
        const seat = String(index + 1);
        const name = 'reader' + seat;
        const token = seat.repeat(32);
        await kv.set('save:' + name, { character: { activeDungeonRun: { entry: 'key', token, element: 'Fire', spentKeyId: 'key', floorVersion: 2 } } });
        await actor.route('**/api/dungeon/step', async route => {
            const input = route.request().postDataJSON();
            expect(input.playerName).toBe(name);
            expect(input.runToken).toBe(token);
            const result = await sealRelay(name, token, input);
            await route.fulfill({ status: 'error' in result ? 409 : 200, json: result });
        });
        await actor.goto('/e2e/fixtures/underground.html?seat=' + seat);
        await actor.locator('.seal-relay summary').click();
    }
    await page.getByRole('button', { name:'Create relay' }).click();
    await page.getByLabel('Invite a player').fill('reader2');
    await page.getByRole('button', { name: 'Send invite' }).click();
    await expect(pages[1]!.locator('.seal-relay')).toContainText('reader1', { timeout: 15_000 });
    await pages[1]!.getByRole('button', { name: 'Accept', exact: true }).click();
    await page.getByRole('button', { name:'Begin relay' }).click();
    for (const round of [1, 2, 3]) {
        const marks: number[] = [];
        for (const actor of pages) {
            await expect(actor.getByText('Seal ' + round + ' of 3')).toBeVisible();
            const line = await actor.getByText('Send to reader').innerText();
            const mark = SEAL_RING.findIndex((_, i) => line.includes(relayClue(i, round)));
            expect(mark).toBeGreaterThanOrEqual(0);
            marks.push(mark);
            await actor.getByRole('button', { name:'Send ' + SEAL_RING[mark] }).click();
            await expect(actor.getByText('Sent ' + SEAL_RING[mark] + ' to reader')).toBeVisible();
            expect(await actor.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        }
        if (round === 2) await page.screenshot({path: info.outputPath('relay.png')});
        for (const [index, actor] of pages.entries()) {
            await expect(actor.locator('.seal-relay-signs [data-received=true]')).toHaveAccessibleName('Choose ' + SEAL_RING[marks[1 - index]!]);
            await actor.getByRole('button', { name:'Choose ' + SEAL_RING[relayAnswer(marks[1 - index]!, round - 1)] }).click();
        }
    }
    for (const actor of pages) {
        await actor.getByRole('button', { name:'Open passage' }).click();
        await expect(actor.getByText('Seal restored.', { exact:false })).toBeVisible();
    }
});
