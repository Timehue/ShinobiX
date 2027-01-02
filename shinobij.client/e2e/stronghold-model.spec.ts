import { worldStandingFigureUrl } from '../../shared/world-standing-figure';
import { test, expect, type Page } from '@playwright/test';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { advanceStronghold, STRONGHOLD_VAULT, type StrongholdVisit } from '../../shared/sector-stronghold';
import { isPlayerModel, type PlayerModel } from '../../shared/player-model-ref';
import { expectPaintedNpc, expectPaintedStarter } from './helpers/painted-npc';

const content = resolve(process.env.SECTOR_MODEL_TEST_CONTENT ?? '../.ci-evidence/sector-models');
const rosterFile = process.env.SECTOR_MODEL_TEST_ROSTER;

async function prepare(page: Page, custom: boolean, reduced: boolean, defender?: string) {
    test.skip(!rosterFile && custom, 'Mount the fitted player pair and local art objects');
    const model: PlayerModel | undefined = rosterFile ? JSON.parse(await readFile(rosterFile, 'utf8')).Zayah : undefined;
    if (rosterFile) expect(isPlayerModel(model)).toBe(true);
    const requests = new Set<string>();
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('response', response => {
        const { pathname, search } = new URL(response.url());
        if (response.ok()) requests.add(pathname + search);
    });
    await page.emulateMedia({ reducedMotion: reduced ? 'reduce' : 'no-preference' });
    await page.addInitScript(() => localStorage.setItem('worldSprintStyle.v1', 'C'));
    await page.route('**/fixture-art/**', async route => {
        if (!model) return route.abort();
        const path = new URL(route.request().url()).pathname.slice('/fixture-art/'.length);
        if (!/^(?:players\/[a-f0-9]{32}|[a-z0-9]+(?:-[a-z0-9]+)*)\/[a-f0-9]{64}\.(?:json|gz|264|webp)$/.test(path))
            return route.abort();
        return route.fulfill({ body: await readFile(resolve(content, path)) });
    });
    const startTile = defender ? STRONGHOLD_VAULT - 1 : 153;
    let visit: StrongholdVisit = { id: 'model-qa', layoutVersion: 1, sector: 12,
        tile: startTile, version: 0, steps: 0, threat: 0, visited: [startTile] };
    const state = { steps: [] as number[], peers: [{ name: 'Rival', level: 100, village: 'Ashen Leaf Village',
        character: { avatarImage: '/starter-avatar-one.webp', ...(custom ? {} : { playerModel: model }) },
        stronghold: { sector: 12, tile: defender ? startTile - 1 : 154 }, gaitPresentation: { gait: 'walk', style: 'B' }, inBattle: false }] };
    await page.route('**/api/**', async route => {
        if (new URL(route.request().url()).pathname === '/api/world/sector-layout') return route.fulfill({ json: {
            obstaclesEnabled: true, playerGaitsEnabled: true, modelArtBase: '/fixture-art',
        } });
        const body = route.request().method() === 'POST' ? route.request().postDataJSON() : {};
        if (body?.action === 'stronghold-step') {
            visit = advanceStronghold(visit, Number(body.tile));
            state.steps.push(visit.tile);
        }
        return route.fulfill({ json: { ok: true, visit, peers: state.peers } });
    });
    const query = new URLSearchParams({ starter: 'one', ...(custom && model ? model : {}), ...(defender ? { defender } : {}) });
    await page.goto('/e2e/fixtures/stronghold-model.html?' + query);
    await expect(page.locator('.stronghold-loading')).toBeHidden();
    const self = page.locator('.stronghold-player');
    const peer = page.locator('.stronghold-peer');
    await expect(self).toHaveClass(/has-sector-model/);
    await expect(peer).toHaveClass(/has-sector-model/);
    if (!custom) await expectPaintedStarter(self.locator('.sector-model-figure'), 'starter-one', requests);
    if (custom || !model) await expectPaintedStarter(peer.locator('.sector-model-figure'), 'starter-one', requests);
    if (model) {
        const folder = 'players/' + model.assetId;
        await expect.poll(() => requests.has('/fixture-art/' + folder + '/' + model.version + '.json')).toBe(true);
        const manifest = JSON.parse(await readFile(resolve(content, folder, model.version + '.json'), 'utf8'));
        const facing = manifest.styles[custom ? 'C' : 'B'][0];
        await expect.poll(() => requests.has('/fixture-art/' + folder + '/' + facing)).toBe(true);
    }
    return { self, peer, state, errors, requests };
}

test('the lightweight stronghold shows standing players and a village defender', async ({ page }) => {
    const tile = STRONGHOLD_VAULT - 1;
    const visit: StrongholdVisit = { id: 'standing-qa', layoutVersion: 1, sector: 12, tile,
        version: 0, steps: 0, threat: 0, visited: [tile] };
    const peers = [{ name: 'Rival', level: 100, village: 'Ashen Leaf Village', stronghold: { sector: 12, tile: tile - 1 },
        character: { avatarImage: '/starter-avatar-one.webp' } }];
    await page.route('**/api/**', route => route.fulfill({ json: new URL(route.request().url()).pathname === '/api/world/sector-layout'
        ? { obstaclesEnabled: false, playerGaitsEnabled: false, modelArtBase: null } : { ok: true, visit, peers } }));
    await page.goto('/e2e/fixtures/stronghold-model.html?starter=two&defender=Moonshadow%20Village');
    for (const [selector, kind] of [['.stronghold-player', 'starter-two'], ['.stronghold-peer', 'starter-one'],
        ['.stronghold-hush-station', 'moonshadow-defender']]) {
        const image = page.locator(selector + ' .world-standing-figure');
        await expect(image).toHaveAttribute('src', worldStandingFigureUrl(kind));
        await expect.poll(() => image.evaluate(node => (node as HTMLImageElement).naturalHeight)).toBeGreaterThan(0);
    }
    await expect(page.locator('.sector-model-figure')).toHaveCount(0);
    await page.getByRole('button', { name: 'Dungeon intel' }).click();
    const intel = page.getByRole('dialog', { name: 'Dungeon intel' });
    const warning = intel.getByText('Each step adds 4% threat.', { exact: false });
    await expect(warning).toContainText('current HP, chakra and stamina');
    await expect(warning).toContainText('cancels any active field order');
    await warning.scrollIntoViewIfNeeded();
    await expect(warning).toBeInViewport({ ratio: 0.95 });
    await intel.getByRole('button', { name: 'Close dialog' }).click();
    await expect(intel).toBeHidden();
    await page.locator('.stronghold-players-toggle').click();
    const roster = page.getByRole('dialog', { name: 'Shinobi in the stronghold' });
    await roster.getByRole('button', { name: 'Attack Rival', exact: true }).click();
    await expect(roster).toBeHidden();
    await expect(page.locator('body')).toHaveAttribute('data-attack', 'Rival');
    await expect(page.locator('body')).toHaveAttribute('data-attack-count', '1');
    await page.getByRole('button', { name: /^Anbu vault, row/ }).click();
    await expect.poll(() => page.evaluate(() => document.body.dataset.challenge)).toBe('true');
});

for (const [village, kind] of [
    ['Moonshadow Village', 'moonshadow-defender'], ['Stormveil Village', 'stormveil-defender'],
    ['Ashen Leaf Village', 'ashenleaf-defender'], ['Frostfang Village', 'frostfang-defender'],
]) test(`${village} defender uses its fitted body at the vault and retains the challenge action`, async ({ page }, info) => {
    const { state, errors, requests } = await prepare(page, false, false, village);
    const defender = page.locator('.stronghold-hush-station');
    await expect(defender).toHaveClass(/has-sector-model/);
    const sprite = defender.locator('.sector-model-figure');
    await expect(sprite).toHaveAttribute('data-clip', 'idle');
    const revision = await expectPaintedNpc(sprite, kind, requests);
    await expect(defender.locator('.stronghold-hush')).toHaveCSS('opacity', '0');
    const painted = await sprite.evaluate(element => {
        const frame = element.querySelector<HTMLCanvasElement>('.sector-model-frame')!;
        const rect = frame.getBoundingClientRect();
        const tile = element.closest<HTMLElement>('.stronghold-tile')!.getBoundingClientRect();
        const tileSize = Number(element.closest<HTMLElement>('.stronghold-map')!.dataset.tileSize);
        const canvas = document.createElement('canvas');
        canvas.width = Math.ceil(rect.width); canvas.height = Math.ceil(rect.height);
        const context = canvas.getContext('2d')!;
        context.drawImage(frame, 0, 0, rect.width, rect.height);
        const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
        let top = canvas.height, bottom = -1, visible = 0;
        for (let y = 0; y < canvas.height; y++) for (let x = 0; x < canvas.width; x++) {
            if (pixels[(y * canvas.width + x) * 4 + 3] < 64) continue;
            visible++; top = Math.min(top, y); bottom = Math.max(bottom, y);
        }
        return { tileSize, paintedHeight: bottom - top + 1, visiblePixels: visible,
            footY: rect.top + bottom, groundY: tile.top + tile.height / 2 };
    });
    expect(painted.paintedHeight).toBeGreaterThan(painted.tileSize * .55);
    expect(painted.paintedHeight).toBeLessThan(painted.tileSize * 1.2);
    expect(painted.visiblePixels).toBeGreaterThan(painted.paintedHeight * 2);
    expect(Math.abs(painted.footY - painted.groundY)).toBeLessThan(painted.tileSize * .15 + 2);
    await writeFile(info.outputPath('defender-paint.json'), JSON.stringify({ village, kind, revision, ...painted }));
    await page.screenshot({ path: info.outputPath('defender-vault.png') });
    await page.getByRole('button', { name: /^Anbu vault, row/ }).click();
    await expect.poll(() => page.evaluate(() => document.body.dataset.challenge)).toBe('true');
    expect(state.steps).toEqual([]);
    expect(errors).toEqual([]);
});

for (const custom of [false, true]) test(`${custom ? 'equipped' : 'starter'} stronghold players animate and retain inspection controls`, async ({ page }, info) => {
    const { self, peer, state, errors } = await prepare(page, custom, false);
    await self.locator('.sector-model-figure').evaluate(element => {
        const samples: Array<{ gait?: string; frame?: string; facing?: string }> = [];
        const record = () => {
            const d = (element as HTMLElement).dataset;
            if (element.parentElement?.classList.contains('has-sector-model')) samples.push({ gait: d.gait, frame: d.frame, facing: d.facing });
            element.setAttribute('data-observed', JSON.stringify(samples));
        };
        new MutationObserver(record).observe(element, { attributeFilter: ['data-frame', 'data-gait', 'data-facing'] });
    });
    const right = page.getByRole('button', { name: 'Move right', exact: true });
    const left = page.getByRole('button', { name: 'Move left', exact: true });
    // Repeat after the cold-facing request, so visible authored poses must
    // advance as well as the logical tile and the portrait fallback.
    for (let step = 0; step < 12; step++) {
        await (step % 4 < 2 ? right : left).click();
        await expect.poll(() => state.steps.length).toBe(step + 1);
        await page.waitForTimeout(200);
    }
    const sprite = self.locator('.sector-model-figure');
    await expect(sprite).toHaveAttribute('data-clip', 'idle');
    const observations = JSON.parse(await sprite.getAttribute('data-observed') || '[]');
    // The stronghold paces at the sector run speed, so a step plays the run clip.
    const walking = observations.filter((s: { gait: string }) => s.gait === 'run');
    expect(new Set(walking.map((s: { frame: string }) => s.frame)).size).toBeGreaterThanOrEqual(3);
    expect(new Set(walking.map((s: { facing: string }) => s.facing))).toEqual(new Set(['2', '6']));
    await writeFile(info.outputPath('visible-walk-samples.json'), JSON.stringify({ steps: state.steps, observations }));
    await info.attach('visible-walk-samples', { path: info.outputPath('visible-walk-samples.json'), contentType: 'application/json' });
    await peer.click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByRole('dialog').getByRole('button', { name: 'Attack', exact: true })).toBeVisible();
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click();
    const anchors = await page.locator('.stronghold-motion-avatar').evaluateAll(nodes => nodes.map(node => {
        const root = node as HTMLElement;
        const sprite = root.querySelector<HTMLElement>('.sector-model-figure')!;
        const pseudo = getComputedStyle(root, '::before');
        return { name: root.getAttribute('aria-label'), root: root.getBoundingClientRect().toJSON(),
            sprite: sprite.getBoundingClientRect().toJSON(), spriteStyle: sprite.getAttribute('style'),
            ring: { top: pseudo.top, left: pseudo.left, width: pseudo.width, height: pseudo.height,
                transform: pseudo.transform, border: pseudo.border, boxSizing: pseudo.boxSizing,
                minWidth: pseudo.minWidth, minHeight: pseudo.minHeight } };
    }));
    await writeFile(info.outputPath('figure-anchors.json'), JSON.stringify(anchors));
    await info.attach('figure-anchors', { path: info.outputPath('figure-anchors.json'), contentType: 'application/json' });
    await page.screenshot({ path: info.outputPath('stronghold-models.png') });
    expect(errors).toEqual([]);
});

test('reduced motion snaps stronghold figures and retains mobile peer targets', async ({ page }) => {
    const { self, peer, state, errors } = await prepare(page, false, true);
    const before = await self.evaluate(el => ({ left: (el as HTMLElement).style.left, top: (el as HTMLElement).style.top }));
    await page.getByRole('button', { name: 'Move right', exact: true }).click();
    await expect.poll(() => state.steps.length).toBe(1);
    await expect.poll(() => self.evaluate(el => (el as HTMLElement).style.left)).not.toBe(before.left);
    await expect(self.locator('.sector-model-figure')).toHaveAttribute('data-clip', 'idle');
    const box = await peer.boundingBox();
    expect(box!.width).toBeGreaterThanOrEqual(44);
    expect(box!.height).toBeGreaterThanOrEqual(44);
    await peer.click();
    await expect(page.getByRole('dialog')).toBeVisible();
    expect(errors).toEqual([]);
});
