import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { newJourney, type JourneyProgress } from '../../shared/first-pact-journey';
import { journeyArea } from '../../shared/first-pact-journey-world';
import { areaSite, BORROWED_PARTY, fieldCanvas, installPad, openJourney, siteSpot, standBy, waitForRoad } from './helpers/first-pact-field';
import { hearOut, interactButton, keyThrough, pressToAnswers, settledPage, talkBox, talkChoices } from './helpers/first-pact-talk';
import { observeJourneyPaint, screenTile } from './helpers/journey-paint';

// Typing, settling and the page marker are what these cover, so the text is not put up all at once.
test.use({ contextOptions: { reducedMotion: 'no-preference' } });

const DESKS = ['chromium-desktop', 'chromium-mobile', 'webkit-mobile'];
const road: JourneyProgress = { ...newJourney(), scene: null, scenes: ['wake', 'doorstep'], party: BORROWED_PARTY,
    members: BORROWED_PARTY.map(key => ({ key, level: 10 })) };
const TAG = { area: 'wick-hollow', id: 'lamp-tag' }, BOY = { area: 'the-backwater', id: 'boy' };
const OFFER = 'Take this on';
const flat = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim();
const words = (page: Page) => talkBox(page).locator('.pact-say-words');
const shown = async (page: Page) => flat(await words(page).textContent());
const unwritten = (page: Page) => talkBox(page).locator('.pact-say-unwritten');

async function beside(page: Page, spot: { area: string; id: string }) {
    const server = await openJourney(page, { journey: { position: standBy(road, spot.area, spot.id) } });
    await waitForRoad(page);
    await expect(interactButton(page)).toBeEnabled();
    return server;
}
/** The field takes the keys once it has the focus. */
async function openWithKey(page: Page) {
    await fieldCanvas(page).press('e');
    await expect(talkBox(page)).toBeVisible();
}
async function noOverflow(page: Page) {
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    expect(await talkBox(page).locator('.pact-say-paper').evaluate(paper => paper.scrollWidth - paper.clientWidth)).toBeLessThanOrEqual(0);
}

test('a press finishes the line, the next turns the page, and the last gives the road back', async ({ page }, info) => {
    test.skip(!DESKS.includes(info.project.name), 'Desktop and phone reading');
    // Narrow enough that the lamp tag needs more than one page.
    await page.setViewportSize({ width: 375, height: 667 });
    const server = await beside(page, TAG);
    await openWithKey(page);
    await expect(unwritten(page)).not.toBeEmpty();
    const first = await shown(page);
    await page.keyboard.press('e');
    await expect(unwritten(page)).toBeEmpty();
    expect(await shown(page)).toBe(first);
    const text = await settledPage(page);
    await expect(text).not.toHaveAttribute('data-last-page', 'true');
    expect(await shown(page)).toBe(first);
    await page.keyboard.press('e');
    await expect.poll(() => shown(page)).not.toBe(first);
    await keyThrough(page, 'e');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(fieldCanvas(page)).toBeFocused();
    expect(server.acts()).toEqual([]);
});

test('six fast presses on a request stop at the answers and send nothing', async ({ page }, info) => {
    test.skip(!DESKS.includes(info.project.name), 'Desktop and phone reading');
    const server = await beside(page, BOY);
    await fieldCanvas(page).focus();
    for (let press = 0; press < 6; press++) await page.keyboard.press('e');
    await hearOut(page);
    await expect(talkChoices(page)).toHaveText([OFFER, 'Not right now']);
    await expect(talkChoices(page).first()).toBeFocused();
    await page.waitForTimeout(400);
    await expect(talkBox(page)).toBeVisible();
    expect(server.acts()).toEqual([]);
});

test('a press that lands as the answers appear gives none of them', async ({ page }, info) => {
    test.skip(!DESKS.includes(info.project.name), 'Desktop and phone reading');
    await page.addInitScript(() => new MutationObserver((_, observer) => {
        const answer = document.querySelector<HTMLElement>('[data-talk-choice]');
        if (!answer) return;
        observer.disconnect();
        answer.click();
        document.documentElement.dataset.earlyPress = 'made';
    }).observe(document, { childList: true, subtree: true }));
    const server = await beside(page, BOY);
    await openWithKey(page);
    await hearOut(page);
    await expect(page.locator('html')).toHaveAttribute('data-early-press', 'made');
    await expect(talkChoices(page)).toHaveText([OFFER, 'Not right now']);
    expect(server.acts()).toEqual([]);
    await page.keyboard.press('e');
    await expect.poll(() => server.journey.frontier?.requests).toEqual({ 'backwater-jar': 0 });
    expect(server.acts()).toEqual(['journey-interact']);
});

test('one long press on a person opens the talk, and letting go does not turn the page', async ({ page }, info) => {
    test.skip(!DESKS.includes(info.project.name), 'Desktop pointer and phone layout');
    const area = 'floodbell-town', fen = areaSite(area, 'witness'), at = siteSpot(area, 'witness');
    await observeJourneyPaint(page);
    const server = await openJourney(page, { journey: { cleared: ['floodbell-keeper'], position: at } });
    await waitForRoad(page);
    await expect(interactButton(page)).toBeEnabled();
    // Her upper body stands in the tile above her feet.
    const spot = await screenTile(page, area, fen.paint ?? fen.tile, -.5), box = (await fieldCanvas(page).boundingBox())!;
    await page.mouse.move(box.x + spot.x, box.y + spot.y);
    await page.mouse.down();
    await expect(talkBox(page)).toBeVisible();
    await settledPage(page);
    const before = await shown(page);
    await page.mouse.up();
    await page.waitForTimeout(400);
    await expect(talkBox(page)).toBeVisible();
    expect(await shown(page)).toBe(before);
    expect(server.acts()).toEqual([]);
});

test('a tap reads on, and a tap on an answer gives it', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'Touch reading');
    await page.setViewportSize({ width: 375, height: 667 });
    const server = await beside(page, BOY);
    await interactButton(page).tap();
    await pressToAnswers(page, () => talkBox(page).locator('.pact-say-text').tap());
    expect(server.acts()).toEqual([]);
    await talkChoices(page).filter({ hasText: OFFER }).tap();
    await expect.poll(() => server.journey.frontier?.requests).toEqual({ 'backwater-jar': 0 });
    expect(server.acts()).toEqual(['journey-interact']);
});

for (const way of ['Escape', 'x', 'close button', 'B button'] as const) {
    test(`${way} closes an unanswered request and sends nothing`, async ({ page }, info) => {
        test.skip(info.project.name !== 'chromium-desktop' && (way === 'B button' || !DESKS.includes(info.project.name)), 'One controller mapping');
        const press = way === 'B button' ? await installPad(page) : undefined;
        const server = await beside(page, BOY);
        for (const heard of [false, true]) {
            await openWithKey(page);
            if (heard) await hearOut(page);
            if (press) await press(1);
            else if (way === 'close button') await talkBox(page).getByRole('button', { name: 'Back to the road' }).click();
            else await page.keyboard.press(way);
            await expect(page.getByRole('dialog')).toHaveCount(0);
            await expect(fieldCanvas(page)).toBeFocused();
        }
        expect(server.acts()).toEqual([]);
    });
}

test('the controller reads a request out and takes it once', async ({ page }, info) => {
    test.skip(info.project.name !== 'chromium-desktop', 'One controller mapping');
    const press = await installPad(page), server = await beside(page, BOY);
    await fieldCanvas(page).focus();
    await press(0);
    await pressToAnswers(page, () => press(0));
    await expect(talkChoices(page).filter({ hasText: OFFER })).toBeFocused();
    // The answers wrap, so down twice comes back to the first.
    await press(13);
    await expect(talkChoices(page).filter({ hasText: 'Not right now' })).toBeFocused();
    await press(13);
    await expect(talkChoices(page).filter({ hasText: OFFER })).toBeFocused();
    await press(0);
    await expect.poll(() => server.journey.frontier?.requests).toEqual({ 'backwater-jar': 0 });
    expect(server.acts()).toEqual(['journey-interact']);
});

test('arrows never wander from the words onto the atlas mark', async ({ page }, info) => {
    test.skip(!DESKS.includes(info.project.name), 'Keyboard reading');
    const server = await beside(page, TAG);
    await openWithKey(page);
    const mark = talkBox(page).getByRole('button', { name: 'Mark in atlas' }), text = talkBox(page).locator('.pact-say-text');
    await expect(mark).toHaveAttribute('aria-pressed', 'false');
    for (const written of [false, true]) {
        if (written) await settledPage(page);
        for (const key of ['ArrowRight', 'ArrowDown', 'ArrowUp', 'ArrowLeft', 'd', 's']) {
            await page.keyboard.press(key);
            await expect(text).toBeFocused();
        }
    }
    await keyThrough(page, 'Enter');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.locator('.pact-route')).toHaveCount(0);
    expect(server.acts()).toEqual([]);
});

for (const [width, height] of [[1280, 720], [375, 812], [812, 375], [320, 568]] as const) {
    test(`at ${width} by ${height} the talk leaves the traveler in view and every answer fits`, async ({ page }, info) => {
        test.skip(!DESKS.includes(info.project.name), 'Chromium and WebKit layout');
        await page.setViewportSize({ width, height });
        await observeJourneyPaint(page);
        await beside(page, BOY);
        await openWithKey(page);
        await hearOut(page);
        await expect(talkBox(page)).toHaveCount(1);
        await page.locator('dialog.journey-say').evaluate(dialog => Promise.all(dialog.getAnimations().map(a => a.finished)));
        for (const answer of await talkChoices(page).all()) await expect(answer).toBeInViewport({ ratio: 1 });
        await expect(talkBox(page).getByRole('button', { name: 'Back to the road' })).toBeInViewport({ ratio: 1 });
        await expect(talkBox(page).locator('.pact-say-paper')).toBeInViewport({ ratio: .99 });
        await noOverflow(page);
        // The words keep to the lines they were measured for.
        expect(await words(page).evaluate(node => node.scrollHeight - node.clientHeight)).toBeLessThanOrEqual(1);
        const { x, y } = standBy(road, BOY.area, BOY.id);
        const paper = (await talkBox(page).locator('.pact-say-paper').boundingBox())!, field = (await fieldCanvas(page).boundingBox())!;
        // The road slides up behind the box, so ask where the traveler's feet are until they are clear of it.
        await expect.poll(async () => {
            const feet = await screenTile(page, BOY.area, [x, y], .85);
            // The boots end a few pixels above the point the ground gives.
            return field.x + feet.x > 0 && field.x + feet.x < width && field.y + feet.y > 0 && Math.round(field.y + feet.y - paper.y);
        }).toBeLessThanOrEqual(6);
        await page.screenshot({ path: info.outputPath('answers.png') });
    });
}

test('turning the phone in the middle of a talk keeps the place', async ({ page }, info) => {
    test.skip(!DESKS.includes(info.project.name), 'Chromium and WebKit layout');
    const full = flat(areaSite(TAG.area, TAG.id).text);
    await page.setViewportSize({ width: 320, height: 568 });
    await beside(page, TAG);
    await openWithKey(page);
    const first = await shown(page);
    await (await settledPage(page)).press('Enter');
    await expect.poll(() => shown(page)).not.toBe(first);
    const second = await shown(page), place = full.indexOf(second);
    expect(place).toBeGreaterThan(0);
    for (const [width, height] of [[568, 320], [812, 375], [375, 812]] as const) {
        await page.setViewportSize({ width, height });
        // Whatever the new page holds, the first word being read is on it.
        await expect.poll(async () => {
            const now = await shown(page), from = full.indexOf(now);
            return from >= 0 && from <= place && place < from + now.length;
        }).toBe(true);
        await noOverflow(page);
    }
    await expect(talkBox(page).locator('.pact-say-text')).toBeFocused();
});

test('a keeper and a neighbor bring their own picture, and a sign has none', async ({ page }, info) => {
    test.skip(!DESKS.includes(info.project.name), 'Desktop and phone portraits');
    const server = await openJourney(page, { journey: { scenes: ['wake', 'doorstep', 'floodbell-entry', 'floodbell-challenge'],
        cleared: ['floodbell-handler', 'floodbell-acolyte-a', 'floodbell-acolyte-b'], position: { area: 'floodbell-shrine', x: 8, y: 5 } } });
    const face = talkBox(page).locator('.pact-face');
    for (const [position, name, picture] of [
        [{ area: 'floodbell-shrine', x: 8, y: 5 }, 'Eda', /kage-hoshina-enju-hollow-canon\.webp/],
        [standBy(road, BOY.area, BOY.id), areaSite(BOY.area, BOY.id).name, /\/world-figures\/.*toma-reed/],
        [standBy(road, TAG.area, TAG.id), areaSite(TAG.area, TAG.id).name, undefined],
    ] as const) {
        server.journey = { ...server.journey, position };
        await page.reload({ waitUntil: 'domcontentloaded' });
        await waitForRoad(page);
        await expect(interactButton(page)).toBeEnabled();
        await interactButton(page).click();
        await expect(talkBox(page).getByRole('heading', { name, exact: true })).toBeVisible();
        await expect(talkBox(page).locator('header small')).toHaveText(journeyArea(position.area)!.name);
        if (!picture) await expect(face).toHaveCount(0);
        else {
            await expect(face.locator('img')).toHaveAttribute('src', picture);
            await expect(face).toBeInViewport({ ratio: .9 });
            expect(await face.locator('img').evaluate(async (image: HTMLImageElement) => { await image.decode(); return image.naturalWidth; })).toBeGreaterThan(0);
        }
        await page.screenshot({ path: info.outputPath(position.area + '.png') });
    }
});

test('with Reduce Motion the whole page is there at once, and pages still turn', async ({ page }, info) => {
    test.skip(!DESKS.includes(info.project.name), 'Desktop and phone reading');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 375, height: 667 });
    // Note any page that was only partly written once it had been measured.
    await page.addInitScript(() => {
        const partial: string[] = [];
        Object.assign(window, { partialPages: partial });
        new MutationObserver(() => {
            const rest = document.querySelector('.pact-say-unwritten'), all = document.querySelector('.pact-say-words');
            if (rest?.textContent && rest.textContent !== all?.textContent) partial.push(rest.textContent);
        }).observe(document, { childList: true, characterData: true, subtree: true });
    });
    const server = await beside(page, TAG);
    await openWithKey(page);
    const text = await settledPage(page), first = await shown(page);
    await expect(text).not.toHaveAttribute('data-last-page', 'true');
    await expect(talkBox(page).locator('.pact-say-next')).toHaveCSS('animation-name', 'none');
    await expect(page.locator('dialog.journey-say')).toHaveCSS('animation-name', 'none');
    await page.keyboard.press('Enter');
    await expect.poll(() => shown(page)).not.toBe(first);
    await keyThrough(page, 'Enter');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(await page.evaluate(() => (window as unknown as { partialPages: string[] }).partialPages)).toEqual([]);
    expect(server.acts()).toEqual([]);
});

test('the open talk passes the accessibility audit, with words and with answers', async ({ page }, info) => {
    test.skip(!DESKS.includes(info.project.name), 'Desktop and phone markup');
    await beside(page, BOY);
    await openWithKey(page);
    const audit = async () => (await new AxeBuilder({ page }).include('dialog.journey-say').analyze()).violations.map(v => v.id + ': ' + v.help);
    // The opening fade would be read as faint text.
    await page.locator('dialog.journey-say').evaluate(dialog => Promise.all(dialog.getAnimations().map(a => a.finished)));
    expect(await audit()).toEqual([]);
    await hearOut(page);
    await expect(talkChoices(page).first()).toBeVisible();
    expect(await audit()).toEqual([]);
});
