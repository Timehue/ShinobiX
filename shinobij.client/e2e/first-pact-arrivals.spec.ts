import { expect, test, type Page, type Route } from '@playwright/test';
import { journeyEncounter, newJourney, type JourneyProgress } from '../../shared/first-pact-journey';
import { journeyArea } from '../../shared/first-pact-journey-world';
import { arrivals, curtainSteps, PAD, paintedFights, takeStep, warmInk, watchArrivals } from './helpers/first-pact-arrivals';
import { areaSite, BORROWED_PARTY, fieldCanvas, installPad, openJourney, routeTrainerFight, standBy, stepIntoLane, stepOut, strike, waitForRoad, type JourneyServer } from './helpers/first-pact-field';
import { giveOrders, interactButton, pressToAnswers, talkChoices } from './helpers/first-pact-talk';

// The curtain and the boards only move with motion on. The Reduce Motion cases turn it off themselves.
test.use({ contextOptions: { reducedMotion: 'no-preference' } });

const ARRIVES = ['chromium-desktop', 'chromium-mobile', 'webkit-mobile'];
const onArrivals = (project: string) => test.skip(!ARRIVES.includes(project), 'Desktop and phone arrivals');
const INK = ['ink covering', 'ink covered', 'ink lifting', 'up'], FADE = INK.map(step => step.replace('ink', 'fade'));
const traveler = (extra: Partial<JourneyProgress> = {}): JourneyProgress => ({ ...newJourney(), scene: null, scenes: ['wake', 'doorstep'],
    party: BORROWED_PARTY, members: BORROWED_PARTY.map(key => ({ key, level: 10 })), ...extra });
const faced = traveler({ rival: { firstBout: 'faced' } });
const card = (page: Page) => page.getByRole('region', { name: 'Opponent entrance' });
const orders = (page: Page) => page.locator('.showdown-menu button:focus');
const heading = (page: Page, area: string) => page.getByRole('heading', { level: 1, name: journeyArea(area)!.name, exact: true });
/** The opening title holds the first board back. */
const titleGone = (page: Page) => expect(page.locator('.pact-title')).toHaveCount(0, { timeout: 15_000 });
type Fight = Awaited<ReturnType<typeof routeTrainerFight>>;

/** One step from Tovin's lane on the bridge. */
async function nearTovin(page: Page, options: Parameters<typeof routeTrainerFight>[2] = {}) {
    const lane = stepIntoLane(traveler(), 'floodbell-road', 'stop-2');
    let fight!: Fight;
    const server = await openJourney(page, { journey: { position: lane.from },
        before: async road => { fight = await routeTrainerFight(page, road, options); } });
    await waitForRoad(page);
    await expect(interactButton(page)).toBeEnabled();
    return { server, lane, fight };
}

test('the ink lands before the road goes, holds every press, and is gone once the opponent stands there', async ({ page }, info) => {
    onArrivals(info.project.name);
    test.setTimeout(120_000);
    // Desktop loads the whole arena behind the ink. The phones use the painted sprites.
    if (info.project.use.isMobile) await paintedFights(page);
    await watchArrivals(page);
    const { lane, fight } = await nearTovin(page);
    await warmInk(page);
    await takeStep(page, lane.direction, info.project.use.isMobile);
    await expect(card(page)).toBeVisible({ timeout: 60_000 });
    await expect.poll(() => curtainSteps(page)).toEqual(INK);
    await expect(page.locator('.journey-curtain')).toBeHidden();
    await expect(card(page)).toBeVisible();
    await page.screenshot({ path: info.outputPath('tovin-steps-out.png') });
    const seen = await arrivals(page);
    expect(seen.leftUnder).toEqual(['covered']);
    expect(seen.bare).toBe(0);
    expect(seen.solid).toEqual([true]);
    expect(seen.stopped).toEqual([true, true, true, true]);
    expect(fight.starts()).toHaveLength(1);
    // The card moves on by itself once its line has had time to be read.
    await card(page).getByRole('button', { name: 'Give orders' }).press('Enter', { timeout: 2_000 }).catch(() => undefined);
    await expect(orders(page)).toHaveCount(1, { timeout: 45_000 });
    // Coming back to a fight that is already open is not an arrival.
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(orders(page)).toHaveCount(1, { timeout: 60_000 });
    await expect(card(page)).toHaveCount(0);
    expect(await curtainSteps(page)).toEqual([]);
    expect(fight.starts()).toHaveLength(1);
});

for (const failure of ['refused', 'lost'] as const) {
    test(`a ${failure} start leaves the road clear with the team sheet open`, async ({ page }, info) => {
        onArrivals(info.project.name);
        await watchArrivals(page);
        const { server, lane, fight } = await nearTovin(page, { answer: body => body.action === 'first-pact'
            ? failure === 'refused' ? { status: 409, json: { error: 'Tovin is helping someone over the bridge.' } } : { status: 503, json: {} } : undefined });
        await warmInk(page);
        await takeStep(page, lane.direction, info.project.use.isMobile);
        const sheet = page.getByRole('dialog', { name: 'Formation' });
        await expect(sheet).toBeVisible({ timeout: 30_000 });
        await expect(sheet.getByRole('alert')).toBeVisible();
        if (failure === 'refused') await expect(sheet.getByRole('alert')).toContainText('Tovin is helping someone over the bridge.');
        await expect(page.locator('.journey-curtain')).toBeHidden();
        await expect(sheet.getByRole('button', { name: 'Begin battle' })).toBeEnabled();
        expect((await arrivals(page)).bare).toBe(0);
        expect(fight.starts().length).toBeGreaterThan(0);
        expect(server.journey.fight ?? null).toBeNull();
        expect(server.journey.position).toEqual(lane.lands);
    });
}

test('a door dims the view, brings the new road up, and hangs its name once', async ({ page }, info) => {
    onArrivals(info.project.name);
    await watchArrivals(page);
    const touch = info.project.use.isMobile, gate = stepOut(faced, 'home-bank', 'to-floodbell-road');
    await openJourney(page, { journey: { ...faced, position: gate.from } });
    await waitForRoad(page);
    await titleGone(page);
    expect((await arrivals(page)).signs).toEqual([]);
    await takeStep(page, gate.direction, touch);
    await expect(heading(page, 'floodbell-road')).toBeVisible();
    await expect.poll(async () => (await arrivals(page)).signs).toEqual([{ name: 'Slipway Road', region: 'Lowbank', through: true }]);
    await expect.poll(() => curtainSteps(page)).toEqual(FADE);
    await page.screenshot({ path: info.outputPath('slipway-road-board.png') });
    await expect(page.locator('.pact-sign')).toHaveCount(0, { timeout: 8_000 });
    const seen = await arrivals(page);
    expect(seen.bare).toBe(0);
    expect(seen.signs).toHaveLength(1);
});

test('a refused door lifts the dim and says why on the near side', async ({ page }, info) => {
    onArrivals(info.project.name);
    await watchArrivals(page);
    const gate = stepOut(faced, 'home-bank', 'to-floodbell-road'), reason = 'The road gate is being mended.';
    const server = await openJourney(page, { journey: { ...faced, position: gate.from },
        answer: body => body.action === 'journey-interact' ? { status: 409, json: { error: reason } } : undefined });
    await waitForRoad(page);
    await takeStep(page, gate.direction, info.project.use.isMobile);
    await expect(page.locator('.journey-error')).toContainText(reason);
    await expect(page.locator('.journey-curtain')).toBeHidden();
    await expect(heading(page, 'home-bank')).toBeVisible();
    const steps = await curtainSteps(page);
    expect(steps[0]).toBe('fade covering');
    expect(steps.at(-1)).toBe('up');
    expect((await arrivals(page)).signs).toEqual([]);
    expect(server.journey.position.area).toBe('home-bank');
});

test('a slow painting does not keep the traveler in the dark', async ({ page }, info) => {
    onArrivals(info.project.name);
    await watchArrivals(page);
    const held: Route[] = [];
    await page.route(/\/(plates\/floodbell-road\/|first-pact-plates\/floodbell-road)/, route => { held.push(route); });
    const gate = stepOut(faced, 'home-bank', 'to-floodbell-road');
    await openJourney(page, { journey: { ...faced, position: gate.from } });
    await waitForRoad(page);
    await takeStep(page, gate.direction, info.project.use.isMobile);
    await expect(heading(page, 'floodbell-road')).toBeVisible();
    await expect.poll(() => curtainSteps(page)).toEqual(FADE);
    expect(held.length).toBeGreaterThan(0);
    const { curtain } = await arrivals(page), at = (step: string) => curtain.find(row => row.step === step)!.at;
    // It waits 600 ms for the painting. The rest is room for a busy machine.
    expect(at('lifting') - at('covered')).toBeLessThan(2500);
    await Promise.all(held.map(route => route.continue().catch(() => undefined)));
});

test('stepping into a healer house and back out names nothing', async ({ page }, info) => {
    onArrivals(info.project.name);
    await watchArrivals(page);
    const touch = info.project.use.isMobile, door = stepOut(faced, 'floodbell-town', 'to-floodbell-rest');
    const server = await openJourney(page, { journey: { ...faced, position: door.from } });
    await waitForRoad(page);
    await titleGone(page);
    await takeStep(page, door.direction, touch);
    await expect(heading(page, 'floodbell-rest')).toBeVisible();
    await expect(page.locator('.journey-curtain')).toBeHidden();
    // The traveler stands on the mat, and the doorway is one step down.
    await takeStep(page, 'down', touch);
    await expect(heading(page, 'floodbell-town')).toBeVisible();
    await expect(page.locator('.journey-curtain')).toBeHidden();
    expect(server.journey.position.area).toBe('floodbell-town');
    await page.waitForTimeout(1500);
    expect((await arrivals(page)).signs).toEqual([]);
});

test('a board waits until the scene that plays on arrival is over', async ({ page }, info) => {
    onArrivals(info.project.name);
    await watchArrivals(page);
    const place = journeyArea('ropewalk')!, gate = stepOut(faced, 'floodbell-road', 'to-ropewalk');
    const inside = areaSite('floodbell-road', 'to-ropewalk').target!;
    await openJourney(page, { journey: { ...faced, position: gate.from }, answer: (body, server) => {
        const j = server.journey;
        if (body.action === 'journey-interact') server.journey = { ...j, revision: j.revision + 1,
            position: { ...inside }, scene: { id: place.arrivalScene!, page: 0 } };
        else if (body.action === 'journey-page') server.journey = { ...j, revision: j.revision + 1, scene: null, scenes: [...j.scenes, place.arrivalScene!] };
        else return;
        return { json: server.reply() };
    } });
    await waitForRoad(page);
    await titleGone(page);
    await takeStep(page, gate.direction, info.project.use.isMobile);
    const skip = page.getByRole('button', { name: /^Skip/ }).first();
    await expect(skip).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('.journey-curtain')).toBeHidden();
    await page.waitForTimeout(800);
    expect((await arrivals(page)).signs).toEqual([]);
    await skip.click();
    await expect.poll(async () => (await arrivals(page)).signs).toEqual([{ name: 'The Ropewalk', region: 'Lowbank', through: true }]);
});

for (const [width, height] of [[375, 667], [320, 568], [568, 320]] as const) {
    test(`the longest introduction and its closing line fit ${width} by ${height}`, async ({ page }, info) => {
        onArrivals(info.project.name);
        test.setTimeout(100_000);
        await page.setViewportSize({ width, height });
        await paintedFights(page);
        const encounter = journeyEncounter('the-long-stair-kesh')!;
        const j = traveler({ rival: { firstBout: 'faced' }, cleared: ['the-long-stair-garran',
            ...['floodbell', 'lanternwood', 'reedglass', 'embervault', 'saltwake', 'skyweir'].map(place => place + '-keeper')] });
        const lane = stepIntoLane(j, 'the-long-stair', 'kesh');
        await openJourney(page, { journey: { ...j, position: lane.from }, before: async road => {
            // One order settles it, so the closing line comes up too.
            await routeTrainerFight(page, road, { prepare: session => session.enemy.forEach(pet => {
                pet.hp = pet.benched ? 0 : 1;
                pet.ko = !!pet.benched;
            }) });
        } });
        await waitForRoad(page);
        await expect(interactButton(page)).toBeEnabled();
        await takeStep(page, lane.direction);
        await expect(card(page).locator('.pact-entry-line')).toHaveText(encounter.intro, { timeout: 60_000 });
        // Everything has to be readable at once: nothing cut off, nothing on top of anything else.
        await expect.poll(() => card(page).evaluate(section => {
            const parts = [...section.querySelectorAll<HTMLElement>('.pact-entry-line, .pact-entry-call, button')], wrong: string[] = [];
            const boxes = parts.map(part => part.getBoundingClientRect());
            for (const [i, box] of boxes.entries()) {
                const name = parts[i].textContent!.slice(0, 20);
                if (box.left < -.5 || box.top < -.5 || box.right > innerWidth + .5 || box.bottom > innerHeight + .5) wrong.push(name + ' is cut off');
                for (const [other, next] of boxes.entries()) if (other > i && box.left < next.right - 1 && next.left < box.right - 1
                    && box.top < next.bottom - 1 && next.top < box.bottom - 1) wrong.push(name + ' is covered by ' + parts[other].textContent!.slice(0, 20));
            }
            if (document.documentElement.scrollWidth > innerWidth) wrong.push('the page scrolls sideways');
            return wrong;
        }), { timeout: 5_000 }).toEqual([]);
        await expect(card(page).getByRole('button', { name: 'Give orders' })).toBeFocused();
        await page.screenshot({ path: info.outputPath('kesh-opening.png') });
        await giveOrders(page);
        await expect(orders(page)).toHaveCount(1, { timeout: 45_000 });
        await page.locator('.showdown-menu').getByRole('button', { name: /^(?!Guard|Rest|Switch)/ }).first().click();
        const result = page.locator('.showdown-result');
        await expect(result.locator('.showdown-result-note')).toContainText(encounter.win, { timeout: 45_000 });
        const back = result.getByRole('button', { name: 'Return to the road' });
        await expect(back).toBeFocused();
        await expect(back).toBeInViewport({ ratio: .95 });
        await result.locator('.showdown-result-note').scrollIntoViewIfNeeded();
        await expect(result.locator('.showdown-result-note')).toBeInViewport({ ratio: .95 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
        await page.screenshot({ path: info.outputPath('kesh-closing.png') });
    });
}

for (const device of ['keyboard', 'controller'] as const) {
    test(`from the lane to the first order with the ${device} alone`, async ({ page }, info) => {
        test.skip(info.project.name !== 'chromium-desktop', 'One keyboard and one controller mapping');
        test.setTimeout(120_000);
        await paintedFights(page);
        await watchArrivals(page);
        const press = device === 'controller' ? await installPad(page) : undefined;
        const { lane, fight } = await nearTovin(page);
        await warmInk(page);
        if (press) await press(PAD[lane.direction]);
        else await takeStep(page, lane.direction);
        // An A button during the sweep must not wave the card away before anyone has read it.
        await expect(card(page)).toBeVisible({ timeout: 60_000 });
        expect((await arrivals(page)).stopped).toEqual([true, true, true, true]);
        await expect(card(page).getByRole('button', { name: 'Give orders' })).toBeFocused();
        const accept = () => press ? press(0) : page.keyboard.press('Enter');
        await accept();
        await expect(card(page)).toHaveCount(0);
        // Two lead in a doubles fight, so each gets an order, and an attack names its target.
        const focused = page.locator('.pet-native-console :is(.showdown-menu, .pet-native-targets) button:focus');
        const sent = () => fight.requests.some(r => r.action === 'turn');
        for (let turn = 0; turn < 6 && !sent(); turn++) {
            await expect.poll(async () => sent() || await focused.count() > 0, { timeout: 45_000 }).toBe(true);
            if (!sent()) await accept();
            await page.waitForTimeout(250);
        }
        await expect.poll(() => fight.requests.filter(r => r.action === 'turn').length).toBe(1);
        expect(fight.starts()).toHaveLength(1);
    });
}

test('opening orders from the focused battle dialog hands focus to a command without choosing it', async ({ page }, info) => {
    onArrivals(info.project.name);
    test.setTimeout(120_000);
    await paintedFights(page);
    const { lane, fight } = await nearTovin(page);
    await takeStep(page, lane.direction, info.project.use.isMobile);
    const give = card(page).getByRole('button', { name: 'Give orders' });
    await expect(give).toBeFocused({ timeout: 60_000 });
    const dialog = page.getByTestId('pet-showdown-root');
    await dialog.focus();
    await expect(dialog).toBeFocused();
    // Leave the entrance to finish on its own while the dialog holds focus.
    await expect(orders(page)).toHaveCount(1, { timeout: 45_000 });
    await expect(orders(page)).toBeInViewport();
    expect(fight.requests.filter(request => request.action === 'turn')).toHaveLength(0);
});

test('with Reduce Motion nothing sweeps or dims, and every line is still there', async ({ page }, info) => {
    onArrivals(info.project.name);
    test.setTimeout(120_000);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await paintedFights(page);
    await watchArrivals(page);
    const touch = info.project.use.isMobile, { server, lane } = await nearTovin(page);
    await takeStep(page, lane.direction, touch);
    const said = await giveOrders(page), tovin = journeyEncounter('floodbell-handler')!;
    expect(said).toContain(tovin.intro);
    expect(said).toContain('Go, ');
    expect(await curtainSteps(page)).toEqual([]);
    // The same at a door, where the board simply hangs there.
    const gate = stepOut(faced, 'home-bank', 'to-floodbell-road');
    server.journey = { ...faced, position: gate.from, revision: 40 };
    await page.reload({ waitUntil: 'domcontentloaded' });
    await waitForRoad(page);
    await expect(heading(page, 'home-bank')).toBeVisible();
    await takeStep(page, gate.direction, touch);
    await expect(heading(page, 'floodbell-road')).toBeVisible();
    await expect.poll(async () => (await arrivals(page)).signs.map(sign => sign.name)).toEqual(['Slipway Road']);
    expect(await curtainSteps(page)).toEqual([]);
});

/** Fen's first bout, from the talk to his gift. `accept` presses whatever has the focus. `down` moves it, and a finger needs neither. */
async function boutWithFen(page: Page, server: JourneyServer, fight: Fight, open: () => Promise<unknown>, accept: () => Promise<unknown>, down?: () => Promise<unknown>) {
    const encounter = journeyEncounter('fen-first')!, bout = talkChoices(page).filter({ hasText: 'Have a bout with Fen' });
    await open();
    await pressToAnswers(page, accept);
    await expect(bout).toBeVisible();
    if (down) {
        for (let row = 0; row < 3 && !await bout.evaluate(button => button === document.activeElement); row++) await down();
        await expect(bout).toBeFocused();
        await accept();
    } else await bout.tap();
    // One companion is ready, so nobody has to be chosen.
    await expect(card(page)).toContainText('Fen', { timeout: 60_000 });
    await expect(page.getByRole('dialog', { name: 'Formation' })).toHaveCount(0);
    await accept();
    await expect(orders(page)).toHaveCount(1, { timeout: 45_000 });
    await accept();
    const back = page.getByRole('button', { name: 'Return to the road' });
    await expect(page.locator('.showdown-result-note')).toContainText(encounter.loss, { timeout: 45_000 });
    await expect(back).toBeFocused();
    await expect(back).toBeInViewport({ ratio: .95 });
    await accept();
    const recap = page.getByRole('dialog', { name: 'Battle result' });
    await expect(recap).toContainText('Bout finished');
    await expect(recap.getByRole('button', { name: 'Continue' })).toBeFocused();
    await accept();
    await expect(recap).toHaveCount(0);
    await expect(page.locator('.journey-field-reply')).toHaveText('Fen gave you 3 Worn Beast Seals.');
    await expect(heading(page, 'home-bank')).toBeVisible();
    expect(fight.starts()).toHaveLength(1);
    expect(server.journey.rival?.firstBout).toBe('faced');
}

for (const device of ['touch', 'keyboard', 'controller'] as const) {
    test(`losing Fen’s first bout by ${device} keeps the traveler on Home Bank, and the road opens`, async ({ page }, info) => {
        test.skip(device === 'touch' ? !['chromium-mobile', 'webkit-mobile'].includes(info.project.name) : info.project.name !== 'chromium-desktop',
            'Touch on phones, keys and the controller on desktop');
        test.setTimeout(120_000);
        // The controller run is the one with motion turned down.
        if (device === 'controller') await page.emulateMedia({ reducedMotion: 'reduce' });
        if (device === 'touch') await page.setViewportSize({ width: 375, height: 667 });
        await paintedFights(page);
        const press = device === 'controller' ? await installPad(page) : undefined;
        const party = [BORROWED_PARTY[0]], start = traveler({ party, members: [{ key: party[0], level: 10 }] });
        const position = standBy(start, 'home-bank', 'fen');
        let fight!: Fight, granted = false;
        const server = await openJourney(page, { journey: { ...start, position }, before: async road => {
            fight = await routeTrainerFight(page, road, { prepare: session => { session.player[0].hp = 1; }, enemyOrders: strike });
        }, answer: (body, road) => {
            // The seals come once, with the first read after the bout.
            if (body.action !== 'journey-state' || granted || road.journey.lastResult?.encounter !== 'fen-first') return;
            granted = true;
            return { json: road.reply({ grantedSeals: 3 }) };
        } });
        await waitForRoad(page);
        await expect(interactButton(page)).toBeEnabled();
        const accept = async () => {
            if (press) return press(0);
            if (device === 'keyboard') return page.keyboard.press('Enter');
            return page.locator('button:focus').tap();
        };
        await boutWithFen(page, server, fight, async () => {
            if (device === 'touch') return interactButton(page).tap();
            await fieldCanvas(page).focus();
            return press ? press(0) : page.keyboard.press('e');
        }, accept, device === 'touch' ? undefined : () => press ? press(PAD.down) : page.keyboard.press('ArrowDown'));
        expect(server.journey.position).toEqual(position);
        await page.screenshot({ path: info.outputPath('fen-gift.png') });
        const gate = stepOut(server.journey, 'home-bank', 'to-floodbell-road');
        server.journey = { ...server.journey, position: gate.from };
        await page.reload({ waitUntil: 'domcontentloaded' });
        await waitForRoad(page);
        await expect(heading(page, 'home-bank')).toBeVisible();
        if (press) await press(PAD[gate.direction.toLowerCase() as keyof typeof PAD]);
        else await takeStep(page, gate.direction, device === 'touch');
        await expect(heading(page, 'floodbell-road')).toBeVisible();
    });
}
