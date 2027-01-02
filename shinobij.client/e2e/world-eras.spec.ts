import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { ERA_CHAPTERS, eraChapterProgress } from '../../shared/era-chapters';
import type { EraJourney } from '../../shared/era-chapters';
import { PUBLIC_CAPABILITY_IDS } from '../../shared/public-capabilities';

test('Hall refreshes admission immediately after sealing the preceding campaign', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    const chapter = ERA_CHAPTERS[0];
    const stages = chapter.routes[0]!.stages!;
    let journey: EraJourney = { version: 2, routeId: 'field', startedAt: 1000, baselines: {}, stageIndex: stages.length,
        stageStartedAt: 2000, stageCounts: {}, completedStages: stages.map(stage => ({ id: stage.id, at: 2000 })), proofReceipts: [] };
    let reads = 0;
    await page.route('**/api/**', async route => {
        const url = new URL(route.request().url());
        let data: unknown;
        if (url.pathname === '/api/player/capabilities') data = { ok: true, capabilities: Object.fromEntries(PUBLIC_CAPABILITY_IDS.map(id => [id, { state: 'available', reason: 'available' }])) };
        else if (url.pathname === '/api/eras') data = { eras: [ERA_CHAPTERS[0], ERA_CHAPTERS[1], ERA_CHAPTERS[3]].map(era => ({ id: era.eraId, number: ERA_CHAPTERS.indexOf(era) + 1, name: era.name, description: '', lore: '', banner: '/badges/level-10.webp', status: 'unlocked', milestones: [], trigger: null, unlockedAt: 1000 })) };
        else if (url.pathname === '/api/hall-of-legends') data = { entries: [] };
        else if (url.pathname === '/api/eras/journey' && route.request().method() === 'POST') {
            expect(route.request().postDataJSON().action).toBe('complete');
            journey = { ...journey, completedAt: Date.now() };
            data = { ok: true, chapter: eraChapterProgress(chapter, journey, {}, true), _saveVersion: 2,
                character: { name: 'eraqa', eraJourneys: { [chapter.eraId]: journey }, serverTitles: [chapter.rewardTitle] } };
        } else if (url.pathname === '/api/eras/journey') {
            reads++;
            data = { chapters: ERA_CHAPTERS.map((era, index) => ({ ...eraChapterProgress(era, index === 0 ? journey : undefined, {}, index === 0 || (index === 1 && Boolean(journey.completedAt))),
                ...(index === 1 && !journey.completedAt ? { blockedReason: 'Complete the Era I campaign first.' } : {}),
                ...(index === 3 ? { available: false, ready: false, objectives: [], blockedReason: 'Complete the Era III campaign first.' } : {}) })) };
        } else data = {};
        await route.fulfill({ contentType: 'application/json', body: JSON.stringify(data) });
    });
    await page.goto('/e2e/fixtures/world-eras.html?hall=1');
    const first = page.getByRole('region', { name: chapter.name });
    const second = page.getByRole('region', { name: ERA_CHAPTERS[1].name });
    await expect(second).toContainText('Complete the Era I campaign first.', { timeout: 20000 });
    await expect(page.getByText('WORLD UNLOCKED', { exact: true })).toHaveCount(3);
    const unavailable = page.getByRole('region', { name: ERA_CHAPTERS[3].name });
    await expect(unavailable).toContainText('Complete the Era III campaign first.');
    await expect(unavailable).toContainText('YOUR ERA CAMPAIGN');
    await expect(unavailable).not.toContainText('WHEN THIS AGE OPENS');
    await expect(unavailable.getByRole('button')).toHaveCount(0);
    const before = reads;
    await first.getByRole('button', { name: 'Return your account and earn the title' }).click();
    await expect(first).toContainText('Account recorded');
    await expect(second.getByRole('button', { name: 'Take this commission' })).toHaveCount(2, { timeout: 5000 });
    expect(reads).toBeGreaterThan(before);
    expect(errors).toEqual([]);
});

for (const index of [2, 3]) test(`Hall opens Era ${index + 2} immediately after sealing Era ${index + 1}`, async ({ page }) => {
    const chapter = ERA_CHAPTERS[index]!;
    const next = ERA_CHAPTERS[index + 1]!;
    const stages = chapter.routes[0]!.stages!;
    let journey: EraJourney = { version: 2, routeId: chapter.routes[0]!.id, startedAt: 1000, baselines: {},
        stageIndex: stages.length, stageStartedAt: 2000, stageCounts: {},
        completedStages: stages.map(stage => ({ id: stage.id, at: 2000 })), proofReceipts: [] };
    let reads = 0;
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/api/**', async route => {
        const url = new URL(route.request().url());
        let data: unknown;
        if (url.pathname === '/api/player/capabilities') data = { ok: true, capabilities: Object.fromEntries(PUBLIC_CAPABILITY_IDS.map(id => [id, { state: 'available', reason: 'available' }])) };
        else if (url.pathname === '/api/eras') data = { eras: [chapter, next].map(era => ({ id: era.eraId, number: ERA_CHAPTERS.indexOf(era) + 1, name: era.name, description: '', lore: '', banner: '/badges/level-10.webp', status: 'unlocked', milestones: [], trigger: null, unlockedAt: 1000 })) };
        else if (url.pathname === '/api/hall-of-legends') data = { entries: [] };
        else if (url.pathname === '/api/eras/journey' && route.request().method() === 'POST') {
            expect(route.request().postDataJSON()).toMatchObject({ action: 'complete', eraId: chapter.eraId });
            journey = { ...journey, completedAt: Date.now() };
            data = { ok: true, chapter: eraChapterProgress(chapter, journey, {}, true), _saveVersion: 2,
                character: { name: 'eraqa', eraJourneys: { [chapter.eraId]: journey }, serverTitles: [chapter.rewardTitle] } };
        } else if (url.pathname === '/api/eras/journey') {
            reads++;
            data = { chapters: [eraChapterProgress(chapter, journey, {}, true),
                { ...eraChapterProgress(next, undefined, {}, Boolean(journey.completedAt)),
                    ...(!journey.completedAt ? { blockedReason: `Complete the Era ${index === 2 ? 'III' : 'IV'} campaign first.` } : {}) }] };
        } else data = {};
        await route.fulfill({ contentType: 'application/json', body: JSON.stringify(data) });
    });
    await page.goto('/e2e/fixtures/world-eras.html?hall=1');
    const currentRegion = page.getByRole('region', { name: chapter.name });
    const nextRegion = page.getByRole('region', { name: next.name });
    await expect(nextRegion).toContainText(`Complete the Era ${index === 2 ? 'III' : 'IV'} campaign first.`, { timeout: 20000 });
    await expect(nextRegion.getByRole('button')).toHaveCount(0);
    const before = reads;
    await currentRegion.getByRole('button', { name: 'Return your account and earn the title' }).click();
    await expect(currentRegion).toContainText('Account recorded');
    await expect(nextRegion.getByRole('button', { name: 'Take this commission' })).toHaveCount(2, { timeout: 5000 });
    expect(reads).toBeGreaterThan(before);
    expect(errors).toEqual([]);
});

for (const index of [3, 4]) test(`Era ${index + 1} shows the complete endgame campaign and seals its second perspective`, async ({ page }, testInfo) => {
    const chapter = ERA_CHAPTERS[index];
    const stages = chapter.routes[0]!.stages!;
    const routeId = chapter.routes[1]!.id;
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/api/eras/journey', async route => {
        const action = route.request().postDataJSON();
        const now = Date.now();
        const journey: EraJourney = { version: 2, routeId, startedAt: 1000, baselines: {}, stageIndex: action.action === 'complete' ? stages.length : 0,
            stageStartedAt: now, stageCounts: {}, completedStages: action.action === 'complete' ? stages.map(stage => ({ id: stage.id, at: now })) : [], proofReceipts: [],
            ...(action.action === 'complete' ? { completedAt: now } : {}) };
        await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, _saveVersion: action.action === 'complete' ? 2 : 1,
            chapter: eraChapterProgress(chapter, journey, {}, true), character: { name: 'eraqa', eraJourneys: { [chapter.eraId]: journey }, serverTitles: action.action === 'complete' ? [chapter.rewardTitle] : [] } }) });
    });
    await page.goto(`/e2e/fixtures/world-eras.html?era=${index}`);
    const personal = page.getByRole('region', { name: chapter.name });
    await expect(personal).toContainText('four live players');
    await expect(personal).toContainText(index === 3 ? 'Stage IV (Proven)' : 'Stage V (summit)');
    await expect(personal).toContainText('Any rarity qualifies');
    await expect(personal.getByLabel('Campaign stages').getByText(/Pass the Endless Spire tier/)).toHaveCount(3);
    await expect(personal.getByRole('button', { name: 'Take this commission' })).toHaveCount(2);
    await personal.getByRole('button', { name: 'Take this commission' }).last().click();
    await expect(personal).toContainText(`0 / ${index === 3 ? 225 : 450}`);
    await expect(personal.getByRole('button', { name: 'Gather the remaining evidence' })).toBeDisabled();
    await personal.getByRole('button', { name: 'Go investigate' }).last().click();
    await expect(page.getByLabel('Destination')).toHaveText('hollowGateShrine');
    for (let stage = 0; stage < stages.length; stage++) {
        if (stage >= 2) {
            await expect(personal.getByRole('button', { name: 'Gather the remaining evidence' })).toBeDisabled();
            await expect(personal).toContainText('All conditions must happen in the same run.');
            await personal.getByRole('button', { name: 'Go investigate' }).click();
            await expect(page.getByLabel('Destination')).toHaveText('battleTowers');
        }
        await page.getByRole('button', { name: 'QA: complete current stage' }).click();
    }
    await personal.getByRole('button', { name: 'Return your account and earn the title' }).click();
    await expect(personal).toContainText('Account recorded');
    await expect(personal).toContainText(chapter.routes[1]!.conclusion);
    await personal.getByRole('button', { name: 'Wear your title' }).click();
    await expect(page.getByLabel('Destination')).toHaveText('profile');
    expect((await new AxeBuilder({ page }).include('.era-chapter').analyze()).violations).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(errors).toEqual([]);
    await page.screenshot({ path: testInfo.outputPath(`era-${index + 1}-recorded.png`), fullPage: true });
});

test('historical completion preserves its title and offers only the server-accepted perspective', async ({ page }) => {
    await page.goto('/e2e/fixtures/world-eras.html?historical=1');
    const personal = page.getByRole('region', { name: ERA_CHAPTERS[0].name });
    await expect(personal).toContainText('Your earlier chapter title is preserved.');
    await expect(personal).toContainText('Continue with your recorded perspective.');
    await expect(personal.getByRole('button', { name: 'Take this commission' })).toHaveCount(1);
    await page.route('**/api/eras/journey', async route => {
        expect(route.request().postDataJSON().routeId).toBe('duel');
        const journey: EraJourney = { version: 2, routeId: 'duel', startedAt: Date.now(), baselines: {}, stageIndex: 0,
            stageStartedAt: Date.now(), stageCounts: {}, completedStages: [], proofReceipts: [], legacyCompletedAt: 1100 };
        await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, _saveVersion: 2,
            chapter: eraChapterProgress(ERA_CHAPTERS[0], journey, {}, true), character: { name: 'eraqa', eraJourneys: { 'shinobi-awakening': journey }, serverTitles: [ERA_CHAPTERS[0].rewardTitle] } }) });
    });
    await personal.getByRole('button', { name: 'Take this commission' }).click();
    await expect(personal).toContainText('0 / 30');
    await expect(personal).toContainText('Your earlier chapter title is preserved.');
    await expect(personal.getByRole('button', { name: 'Gather the remaining evidence' })).toBeDisabled();
});

test('choose a route, follow objectives, and seal a permanent chapter on desktop and mobile', async ({ page }, testInfo) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    const chapter = ERA_CHAPTERS[0];
    const stages = chapter.routes[0]!.stages!;
    let journey: EraJourney = { version: 2, routeId: 'field', startedAt: Date.now(), baselines: {}, stageIndex: 0, stageStartedAt: Date.now(), stageCounts: {}, completedStages: [], proofReceipts: [] };
    await page.route('**/api/eras/journey', async route => {
        const body = route.request().postDataJSON();
        if (body.action === 'complete') journey = { ...journey, stageIndex: stages.length, completedStages: stages.map(stage => ({ id: stage.id, at: Date.now() })), completedAt: Date.now() };
        const progress = eraChapterProgress(chapter, journey, {}, true);
        await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, _saveVersion: body.action === 'complete' ? 2 : 1, chapter: progress, character: { name: 'eraqa', eraJourneys: { [chapter.eraId]: journey }, serverTitles: body.action === 'complete' ? [chapter.rewardTitle] : [] } }) });
    });
    await page.goto('/e2e/fixtures/world-eras.html', { waitUntil: 'domcontentloaded' });
    const personal = page.getByRole('region', { name: chapter.name });
    await expect(personal.getByRole('button', { name: 'Take this commission' })).toHaveCount(2);
    await expect(personal.getByLabel('Campaign stages').getByRole('listitem').first()).toContainText('30');
    await expect(page.getByRole('region', { name: 'Corrections to the Deep Map' })).toContainText('Complete the Era I campaign first.');
    await expect(page.getByRole('region', { name: 'The First Mythic Survey' })).toContainText('The community must open this age');
    await expect(page.getByRole('region', { name: 'The First Mythic Survey' }).getByRole('button')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath('routes.png'), fullPage: true });
    await personal.getByRole('button', { name: 'Take this commission' }).first().click();
    await expect(personal).toContainText('0 / 30');
    await expect(personal.getByRole('button', { name: 'Gather the remaining evidence' })).toBeDisabled();
    await personal.getByRole('button', { name: 'Go investigate' }).click();
    await expect(page.getByLabel('Destination')).toHaveText('missions');
    await page.getByRole('button', { name: 'QA: complete current stage' }).click();
    await expect(personal).toContainText('The assignments others declined');
    await expect(personal.getByRole('button', { name: 'Gather the remaining evidence' })).toBeDisabled();
    await page.getByRole('button', { name: 'QA: complete current stage' }).click();
    await expect(personal).toContainText('0 / 1');
    await expect(personal).toContainText('All conditions must happen in the same run.');
    await personal.getByRole('button', { name: 'Go investigate' }).click();
    await expect(page.getByLabel('Destination')).toHaveText('battleTowers');
    await page.screenshot({ path: testInfo.outputPath('examination.png'), fullPage: true });
    await page.getByRole('button', { name: 'QA: complete current stage' }).click();
    await personal.getByRole('button', { name: 'Return your account and earn the title' }).click();
    await expect(personal).toContainText('Account recorded');
    await expect(personal).toContainText('The names you carried back remain visible beneath your own.');
    await personal.getByRole('button', { name: 'Wear your title' }).click();
    await expect(page.getByLabel('Destination')).toHaveText('profile');
    const accessibility = await new AxeBuilder({ page }).include('.era-chapter').analyze();
    expect(accessibility.violations).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(errors).toEqual([]);
    await page.screenshot({ path: testInfo.outputPath('recorded.png'), fullPage: true });
});

test('weekly boss ranks follow the reward cutoff and exclude unranked damage', async ({ page }) => {
    const damageByPlayer = { admin: 9000, idle: 0, Eraqa: 500,
        ...Object.fromEntries(Array.from({ length: 25 }, (_, i) => ['Player' + (i + 2), 400 - i])) };
    const boss = { weekKey: 'test-week', bossName: 'Summit Guardian', aiId: 'summit', damageByPlayer,
        startedAt: Date.now() - 48 * 3600000, hpMax: null, hpRemaining: null };
    await page.route('**/api/**', route => {
        const url = new URL(route.request().url());
        let json: unknown = {};
        if (url.pathname === '/api/player/capabilities') json = { ok: true, capabilities: Object.fromEntries(
            PUBLIC_CAPABILITY_IDS.map(id => [id, { state: 'available', reason: 'available' }])) };
        if (url.pathname === '/api/eras') json = { eras: [] };
        if (url.pathname === '/api/eras/journey') json = { chapters: [] };
        if (url.pathname === '/api/weekly-boss') json = { boss };
        return route.fulfill({ json });
    });
    await page.goto('/e2e/fixtures/world-eras.html?hall=1');
    await page.getByRole('button', { name: 'Weekly Boss', exact: true }).click();
    const board = page.locator('.hol-board');
    const ranks = board.locator('.hol-row');
    await expect(ranks).toHaveCount(25);
    await expect(ranks.first()).toContainText('MVP');
    await expect(ranks.first()).toContainText('500');
    await expect(ranks.first()).toHaveClass(/hol-row-me/);
    await expect(ranks.nth(9)).toContainText('core');
    await expect(ranks.nth(10)).not.toContainText('core');
    await expect(ranks.last()).toContainText('Player25');
    await expect(board).toContainText('Staff damage');
    await expect(board).toContainText('9,000');
    await expect(board).toContainText('to despawn');
    await expect(board).not.toContainText('idle');
    await expect(board).not.toContainText('Player26');
});

test('Hall rankings keep the last complete table and clear each warning on recovery', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    let stage = 'initial';
    await page.route('**/api/**', route => {
        const path = new URL(route.request().url()).pathname;
        let json: unknown = {};
        if (path === '/api/player/capabilities') json = { ok: true, capabilities: Object.fromEntries(
            PUBLIC_CAPABILITY_IDS.map(id => [id, { state: 'available', reason: 'available' }])) };
        if (path === '/api/eras') json = { eras: [] };
        if (path === '/api/eras/journey') json = { chapters: [] };
        if (path === '/api/ranked-season') json = stage === 'season outage' ? { current: null, lastSeason: {} } : {
            current: { id: stage === 'recovered' ? 5 : 4, startedAt: Date.now() - 60000, endsAt: Date.now() + 3600000 }, lastSeason: null,
        };
        if (path === '/api/pet-ladder') json = stage === 'ladder outage' ? { ladder: [{}] } :
            { ladder: [{ rank: 1, name: 'Brook', record: { wins: stage === 'recovered' ? 8 : 7, losses: 3 } }] };
        return route.fulfill({ json });
    });
    await page.goto('/e2e/fixtures/world-eras.html?hall=1');
    const ranked = page.getByRole('button', { name: 'Ranked', exact: true });
    const kills = page.getByRole('button', { name: 'PvP kills', exact: true });
    const board = page.locator('.hol-board');
    const warning = board.getByRole('alert');
    await ranked.click();
    await expect(board).toContainText('7W 3L');
    await expect(board).toContainText('Ranked Season 4');
    stage = 'ladder outage';
    await kills.click();
    await ranked.click();
    await expect(warning).toContainText('pet ladders');
    await expect(board).toContainText('7W 3L');
    stage = 'season outage';
    await warning.getByRole('button', { name: 'Retry' }).click();
    await expect(warning).toContainText('season details');
    await expect(board).toContainText('Ranked Season 4');
    stage = 'recovered';
    await kills.click();
    await ranked.click();
    await expect(board).toContainText('8W 3L');
    await expect(board).toContainText('Ranked Season 5');
    await expect(warning).toHaveCount(0);
    expect(errors).toEqual([]);
});

test('a Gauntlet outage keeps the confirmed score until the server confirms a new week', async ({ page }) => {
    let stage = 'confirmed';
    await page.route('**/api/**', route => {
        const path = new URL(route.request().url()).pathname;
        if (path === '/api/player/capabilities') return route.fulfill({ json: { ok: true,
            capabilities: Object.fromEntries(PUBLIC_CAPABILITY_IDS.map(id => [id, { state: 'available', reason: 'available' }])) } });
        if (path === '/api/pet/gauntlet') {
            if (stage === 'offline') return route.fulfill({ status: 503, json: {} });
            if (stage === 'empty') return route.fulfill({ json: { weekKey: 'w49', total: 0, leaderboard: [] } });
            return route.fulfill({ json: { weekKey: 'w48', total: 1, leaderboard: stage === 'partial' ? []
                : [{ rank: 1, name: 'Aster', roundsCleared: 7, heartsLeft: 1, score: 7100 }] } });
        }
        return route.fulfill({ json: { eras: [], entries: [], chapters: [] } });
    });
    await page.goto('/e2e/fixtures/world-eras.html?hall=1');
    const board = page.locator('.hol-board');
    const open = page.getByRole('button', { name: 'Gauntlet', exact: true });
    const warning = board.getByRole('alert');
    await open.click();
    await expect(board).toContainText('7/10 rounds');
    stage = 'offline';
    await page.getByRole('button', { name: 'PvP kills', exact: true }).click();
    await open.click();
    await expect(warning).toContainText('gauntlet leaderboard');
    await expect(board).toContainText('Aster');
    await expect(board).not.toContainText('No runs submitted');
    stage = 'partial';
    const partial = page.waitForResponse(response => response.url().includes('/api/pet/gauntlet?'));
    await warning.getByRole('button', { name: 'Retry' }).click();
    await partial;
    await expect(warning).toBeVisible();
    await expect(board).toContainText('7/10 rounds');
    stage = 'empty';
    await warning.getByRole('button', { name: 'Retry' }).click();
    await expect(board).toContainText('No runs submitted yet this week.');
    await expect(board).toContainText('w49');
    await expect(board).not.toContainText('Aster');
    await expect(warning).toHaveCount(0);
});
