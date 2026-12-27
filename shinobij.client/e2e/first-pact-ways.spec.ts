import { expect, test, type Page } from '@playwright/test';
import { JOURNEY_ROADS, newJourney, type JourneyProgress } from '../../shared/first-pact-journey';
import { journeyArea, siteAvailable } from '../../shared/first-pact-journey-world';
import { PAD, takeStep } from './helpers/first-pact-arrivals';
import { areaSite, BORROWED_PARTY, fieldCanvas, installPad, openJourney, shortWalkFrom, standBy, stepOut, waitForRoad } from './helpers/first-pact-field';
import { answer, hearOut, interactButton, pressToAnswers, settledPage, talkBox, talkChoices } from './helpers/first-pact-talk';
import { observeJourneyPaint, screenTile } from './helpers/journey-paint';

const FIELDS = ['chromium-desktop', 'chromium-mobile', 'webkit-mobile'];
const road: JourneyProgress = { ...newJourney(), scene: null, scenes: ['wake', 'doorstep'], party: BORROWED_PARTY,
    members: BORROWED_PARTY.map(key => ({ key, level: 10 })), rival: { firstBout: 'faced' },
    cleared: JOURNEY_ROADS.flatMap(each => [each.id + '-handler', each.id + '-keeper']) };
const WEED = areaSite('the-backwater', 'to-the-backwater'), ART = 'Use Gust';
const heading = (page: Page, area: string) => page.getByRole('heading', { level: 1, name: journeyArea(area)!.name, exact: true });
const reply = (page: Page) => page.locator('p.journey-field-reply');
/** The line over the road while the companion works. */
const working = (page: Page) => page.locator('.journey-field > strong.journey-field-reply');
/** What the server was asked to do, apart from walking. */
const deeds = (server: { acts(): string[] }) => server.acts().filter(action => action !== 'journey-walk');
const beforeWeed = (extra: Partial<JourneyProgress> = {}): JourneyProgress => ({ ...road, ...extra, position: standBy(road, 'the-backwater', WEED.id) });
async function onField(page: Page) {
    await waitForRoad(page);
    await expect(interactButton(page)).toBeEnabled();
}

test.describe('a way that a field art opens', () => {
    test.use({ contextOptions: { reducedMotion: 'no-preference' } });

    for (const device of ['touch', 'keyboard', 'controller'] as const) {
        test(`Gust clears the weed and the party crosses, by ${device}`, async ({ page }, info) => {
            test.skip(device === 'touch' ? !['chromium-mobile', 'webkit-mobile'].includes(info.project.name) : info.project.name !== 'chromium-desktop',
                'Touch on phones, keys and the controller on desktop');
            await observeJourneyPaint(page);
            const press = device === 'controller' ? await installPad(page) : undefined;
            const server = await openJourney(page, { journey: beforeWeed() });
            await onField(page);
            await screenTile(page, 'the-backwater', WEED.tile);
            const planks = () => page.evaluate(() => 'way-weed-planks' in window.journeyPaint.bounds);
            expect(await planks()).toBe(false);
            await page.screenshot({ path: info.outputPath('weed.png') });
            const accept = () => press ? press(0) : device === 'keyboard' ? page.keyboard.press('e') : page.locator('button:focus').tap();
            if (device === 'touch') await interactButton(page).tap();
            else { await fieldCanvas(page).focus(); await accept(); }
            await expect(talkBox(page).getByRole('heading', { name: WEED.obstacle!.name })).toBeVisible();
            await pressToAnswers(page, accept);
            await expect(talkChoices(page).filter({ hasText: ART })).toBeFocused();
            await accept();
            await expect(page.getByRole('dialog')).toHaveCount(0);
            await expect(working(page)).toHaveText(/^.+ uses Gust\.$/);
            // The keys and the finger cut the scene short. The controller run watches it to the end.
            if (device !== 'controller') {
                await page.waitForTimeout(350);
                if (device === 'keyboard') await page.keyboard.press('e');
                else await fieldCanvas(page).tap({ position: { x: 90, y: 200 } });
                await expect.poll(() => server.journey.position, { timeout: 1400 }).toEqual(WEED.target);
            } else await expect.poll(() => server.journey.position).toEqual(WEED.target);
            await expect(reply(page)).toHaveText(WEED.obstacle!.opened);
            await expect(working(page)).toHaveCount(0);
            await expect.poll(planks).toBe(true);
            await page.screenshot({ path: info.outputPath('planks.png') });
            expect(server.journey.frontier?.opened).toEqual([WEED.key]);
            expect(deeds(server)).toEqual(['journey-frontier-open', 'journey-interact']);
        });
    }

    test('a refused crossing leaves the party on the near side with the way open', async ({ page }, info) => {
        test.skip(!FIELDS.includes(info.project.name), 'Desktop and phone roads');
        let refused = false;
        const server = await openJourney(page, { journey: beforeWeed(), answer: body => {
            if (body.action !== 'journey-interact' || refused) return;
            refused = true;
            return { status: 409, json: { error: 'The boards are still settling.' } };
        } });
        const near = server.journey.position;
        await onField(page);
        await interactButton(page).click();
        await answer(page, ART);
        await expect(page.locator('.journey-error')).toContainText('The boards are still settling.');
        expect(server.journey.position).toEqual(near);
        expect(server.journey.frontier?.opened).toEqual([WEED.key]);
        // The next press simply crosses.
        await expect(interactButton(page)).toBeEnabled();
        await interactButton(page).click();
        await expect.poll(() => server.journey.position).toEqual(WEED.target);
        await expect(page.getByRole('dialog')).toHaveCount(0);
        expect(deeds(server)).toEqual(['journey-frontier-open', 'journey-interact', 'journey-interact']);
    });

    test('an opened way stays open after a reload and is crossed on foot from both ends', async ({ page }, info) => {
        test.skip(!FIELDS.includes(info.project.name), 'Desktop and phone roads');
        await observeJourneyPaint(page);
        const open = { ...road, frontier: { opened: [WEED.key!] } }, step = stepOut(open, 'the-backwater', WEED.id);
        const server = await openJourney(page, { journey: { ...open, position: step.from } });
        for (let visit = 0; visit < 2; visit++) {
            server.journey = { ...server.journey, position: step.from };
            await page.reload({ waitUntil: 'domcontentloaded' });
            await onField(page);
            await expect.poll(() => page.evaluate(() => 'way-weed-planks' in window.journeyPaint.bounds)).toBe(true);
            await takeStep(page, step.direction, info.project.use.isMobile);
            await expect.poll(() => server.journey.position).toEqual(WEED.target);
        }
        // From the far end, Interact alone brings the party back.
        await expect(interactButton(page)).toBeEnabled();
        await interactButton(page).click();
        await expect.poll(() => server.journey.position).toEqual(areaSite('the-backwater', 'to-the-backwater-2').target);
        await expect(page.getByRole('dialog')).toHaveCount(0);
        expect(deeds(server)).toEqual(['journey-interact', 'journey-interact', 'journey-interact']);
    });

    test('at 375 pixels the line over the road leaves the weed in sight', async ({ page }, info) => {
        test.skip(!FIELDS.includes(info.project.name), 'Chromium and WebKit layout');
        await page.setViewportSize({ width: 375, height: 667 });
        await observeJourneyPaint(page);
        await openJourney(page, { journey: beforeWeed() });
        await onField(page);
        await interactButton(page).click();
        await answer(page, ART);
        await expect(working(page)).toBeVisible();
        const [x, y] = WEED.tile;
        // The channel lies between the two banks, on the row the party crosses.
        const from = await screenTile(page, 'the-backwater', [x, y], 0), to = await screenTile(page, 'the-backwater', [x + 4, y], 1);
        const line = await working(page).boundingBox(), field = (await fieldCanvas(page).boundingBox())!;
        expect(line, 'the line is still up').not.toBeNull();
        expect(line!.x).toBeGreaterThanOrEqual(0);
        expect(line!.x + line!.width).toBeLessThanOrEqual(375);
        const covers = line!.x < field.x + to.x && line!.x + line!.width > field.x + from.x
            && line!.y < field.y + to.y && line!.y + line!.height > field.y + from.y;
        expect(covers).toBe(false);
        await page.screenshot({ path: info.outputPath('gust-at-375.png') });
    });

    test('tapping the weed walks up to it and asks', async ({ page, isMobile }, info) => {
        test.skip(!FIELDS.includes(info.project.name), 'Pointer and touch');
        await observeJourneyPaint(page);
        const server = await openJourney(page, { journey: { ...road, position: shortWalkFrom(road, 'the-backwater', WEED.id) } });
        await onField(page);
        const [x, y] = WEED.tile, position = await screenTile(page, 'the-backwater', [x + 2, y]);
        if (isMobile) await fieldCanvas(page).tap({ position });
        else await fieldCanvas(page).click({ position });
        await expect(talkBox(page).getByRole('heading', { name: WEED.obstacle!.name })).toBeVisible();
        expect(await hearOut(page)).toBe(WEED.obstacle!.text);
        await expect(talkChoices(page).filter({ hasText: ART })).toBeVisible();
        expect(deeds(server)).toEqual([]);
    });

    test('a way into another place opens and waits to be taken', async ({ page }, info) => {
        test.skip(!FIELDS.includes(info.project.name), 'Desktop and phone roads');
        const cut = areaSite('root-stair', 'to-root-stair-high');
        const server = await openJourney(page, { journey: { ...road, position: standBy(road, 'root-stair', cut.id) } });
        await onField(page);
        await interactButton(page).click();
        expect(await answer(page, ART)).toBe(cut.obstacle!.text);
        await expect(reply(page)).toHaveText(cut.obstacle!.opened);
        await expect(working(page)).toHaveCount(0);
        await page.waitForTimeout(500);
        await expect(heading(page, 'root-stair')).toBeVisible();
        expect(deeds(server)).toEqual(['journey-frontier-open']);
        await interactButton(page).click();
        await expect(heading(page, 'root-stair-high')).toBeVisible();
        expect(server.journey.position).toEqual(cut.target);
    });
});

test('with Reduce Motion the weed is gone in one still picture, and the party crosses', async ({ page }, info) => {
    test.skip(!FIELDS.includes(info.project.name), 'Desktop and phone roads');
    const server = await openJourney(page, { journey: beforeWeed() });
    await onField(page);
    await interactButton(page).click();
    await answer(page, ART);
    await expect.poll(() => server.journey.position).toEqual(WEED.target);
    await expect(reply(page)).toHaveText(WEED.obstacle!.opened);
    expect(deeds(server)).toEqual(['journey-frontier-open', 'journey-interact']);
});

// The six main roads were drawn again, so every end and side path is walked once.
const EXITS: Record<string, string[]> = {
    'floodbell-road': ['to-floodbell-town', 'to-home-bank', 'to-ropewalk', 'to-the-backwater'],
    'lanternwood-road': ['to-lanternwood-town', 'to-wick-hollow', 'to-siv-kitchen', 'to-moth-orchard', 'to-charcoal-track', 'to-root-stair'],
    'reedglass-road': ['to-reedglass-town', 'to-fry-pools', 'to-lanternwood-town', 'to-floodbell-town', 'to-reed-maze'],
    'embervault-road': ['to-embervault-town', 'to-west-shaft', 'to-tile-yard', 'to-reedglass-town', 'to-kiln-line'],
    'saltwake-road': ['to-saltwake-town', 'to-salt-pans', 'to-embervault-town'],
    'skyweir-road': ['to-skyweir-town', 'to-signal-notch', 'to-saltwake-town', 'to-cornice-walk'],
};
for (const [area, exits] of Object.entries(EXITS)) {
    test(`every way off ${journeyArea(area)!.name} is one step through`, async ({ page }, info) => {
        test.skip(!['chromium-desktop', 'chromium-mobile'].includes(info.project.name), 'Keys and the pad on the screen');
        test.setTimeout(120_000);
        // A new side path has to be added here too. Boats and ways that need an art are covered on their own.
        const onFoot = journeyArea(area)!.sites.filter(s => s.kind === 'door' && !s.obstacle && siteAvailable(s, road)
            && !(s.target!.area === 'floodbell-town' && ['lanternwood-road', 'saltwake-road'].includes(area)));
        expect(onFoot.map(s => s.id).sort()).toEqual([...exits].sort());
        const server = await openJourney(page, { journey: { ...road, position: stepOut(road, area, exits[0]).from } });
        for (const [index, id] of exits.entries()) {
            const step = stepOut(road, area, id), { target } = areaSite(area, id);
            if (index) {
                server.journey = { ...server.journey, position: step.from };
                await page.reload({ waitUntil: 'domcontentloaded' });
            }
            await onField(page);
            await expect(heading(page, area)).toBeVisible();
            await takeStep(page, step.direction, info.project.use.isMobile);
            await expect(heading(page, target!.area), id).toBeVisible();
            expect(server.journey.position).toEqual(target);
            await expect(page.getByRole('dialog')).toHaveCount(0);
        }
    });
}

for (const [area, id, reach] of [
    ['lanternwood-road', 'to-wick-hollow', [0, -1]], ['lanternwood-road', 'to-siv-kitchen', [0, -1]],
    ['embervault-road', 'to-west-shaft', [0, -1]], ['saltwake-road', 'to-floodbell-town', [3, -1]],
] as const) {
    test(`tapping the painting reaches ${areaSite(area, id).name.toLowerCase()}`, async ({ page, isMobile }, info) => {
        test.skip(!FIELDS.includes(info.project.name), 'Pointer and touch');
        await observeJourneyPaint(page);
        const site = areaSite(area, id), server = await openJourney(page, { journey: { ...road, position: shortWalkFrom(road, area, id) } });
        await onField(page);
        const [x, y] = site.tile, position = await screenTile(page, area, [x + reach[0], y + reach[1]]);
        await page.screenshot({ path: info.outputPath('before.png') });
        if (isMobile) await fieldCanvas(page).tap({ position });
        else await fieldCanvas(page).click({ position });
        if (site.style === 'packet-berth') {
            // Nobody boards by accident. The crew asks first.
            await expect(talkBox(page).getByRole('heading', { name: site.name })).toBeVisible();
            await hearOut(page);
            expect(server.journey.position.area).toBe(area);
            await talkChoices(page).first().click();
        }
        await expect(heading(page, site.target!.area)).toBeVisible();
        expect(server.journey.position).toEqual(site.target);
    });
}

test('the controller walks off a road and on again', async ({ page }, info) => {
    test.skip(info.project.name !== 'chromium-desktop', 'One controller mapping');
    const press = await installPad(page), out = stepOut(road, 'floodbell-road', 'to-home-bank');
    const server = await openJourney(page, { journey: { ...road, position: out.from } });
    const way = (direction: string) => PAD[direction.toLowerCase() as keyof typeof PAD];
    await onField(page);
    await press(way(out.direction));
    await expect(heading(page, 'home-bank')).toBeVisible();
    const back = stepOut(road, 'home-bank', 'to-floodbell-road');
    server.journey = { ...server.journey, position: back.from };
    await page.reload({ waitUntil: 'domcontentloaded' });
    await onField(page);
    await expect(heading(page, 'home-bank')).toBeVisible();
    await press(way(back.direction));
    await expect(heading(page, 'floodbell-road')).toBeVisible();
});

test('the ferry on Lamp Walk still asks before it leaves', async ({ page }, info) => {
    test.skip(!FIELDS.includes(info.project.name), 'Desktop and phone roads');
    const server = await openJourney(page, { journey: { ...road, position: standBy(road, 'lanternwood-road', 'to-floodbell-town') } });
    await onField(page);
    await interactButton(page).click();
    await settledPage(page);
    expect(server.journey.position.area).toBe('lanternwood-road');
    await hearOut(page);
    await talkChoices(page).first().click();
    await expect(heading(page, 'floodbell-town')).toBeVisible();
});
