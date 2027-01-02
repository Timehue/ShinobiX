import { expect, test, type Locator, type Page, type TestInfo } from '@playwright/test';
import { journeyOptions, journeyTeam } from '../../api/first-pact/_journey-party';
import { createOwnedPet } from '../../api/pet/_owned-pet';
import { purchaseCatalogItem } from '../../api/shop/_purchase';
import { wildJourneyExperience } from '../../shared/first-pact-experience';
import { newJourney, type JourneyChoice, type JourneyProgress } from '../../shared/first-pact-journey';
import { journeyArea } from '../../shared/first-pact-journey-world';
import { canApproachWild, meadowSlot, tallGrass } from '../../shared/first-pact-meadows';
import { fieldInteraction } from '../src/screens/first-pact/journey-directions';
import { curtainSteps, PAD, paintedFights, takeStep, warmInk, watchArrivals } from './helpers/first-pact-arrivals';
import { fieldCanvas, findGround, installPad, openJourney, routeWildFight, standBy, strike, waitForRoad, type JourneyServer } from './helpers/first-pact-field';
import { giveOrders, interactButton } from './helpers/first-pact-talk';

type WildOptions = Parameters<typeof routeWildFight>[1];
type WildFight = Awaited<ReturnType<typeof routeWildFight>>;
type Stack = { itemId: string; count: number };
const ROAD = 'floodbell-road', TOKEN = 'field-wild-001', WORN = 'beast-seal-worn';
const PHONE = { width: 375, height: 667 };
const PACK = ['starter-lightning', 'standard-3', 'standard-1', 'standard-0', 'standard-4', 'rare-1'];
const FIELDS = ['chromium-desktop', 'chromium-mobile', 'webkit-mobile'];

const menu = (page: Page) => page.locator('.showdown-menu');
const order = (page: Page, name: RegExp) => menu(page).getByRole('button', { name });
const prompt = (page: Page) => page.locator('.pet-native-prompt');
const round = (page: Page, number: number) => expect(page.locator('.pta-kicker')).toHaveText('Round ' + number + ' / 25', { timeout: 45_000 });
const reserves = (page: Page) => page.locator('[aria-label="Reserve choices"] button');
const reserve = (page: Page, id: string) => page.locator('[aria-label="Reserve choices"] button[data-pet-target="' + id + '"]');
const ready = (page: Page) => expect(page.locator('.showdown-menu button:focus')).toHaveCount(1, { timeout: 60_000 });
const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);

type Device = 'mouse' | 'touch' | 'keyboard' | 'controller';
/** One way of playing. `use` gets to a control and presses it. */
async function hand(page: Page, device: Device) {
    const press = device === 'controller' ? await installPad(page) : undefined;
    async function reach(target: Locator) {
        // Straight for it first. Somewhere it has already been, it tries the next way, as a player would.
        const tried = new Map<string, string[]>(), path: string[] = [];
        for (let presses = 0; presses < 80; presses++) {
            if (await target.evaluate(node => node === document.activeElement)) return;
            if (!press) { await page.keyboard.press('Tab'); continue; }
            const { at, ways } = await target.evaluate(node => {
                const to = node.getBoundingClientRect(), from = document.activeElement?.getBoundingClientRect() ?? new DOMRect();
                const dx = to.x + to.width / 2 - from.x - from.width / 2, dy = to.y + to.height / 2 - from.y - from.height / 2;
                const best = to.top >= from.bottom - 4 ? 'down' : to.bottom <= from.top + 4 ? 'up' : Math.abs(dx) > 4 ? dx > 0 ? 'right' : 'left' : dy > 0 ? 'down' : 'up';
                const across = dx > 0 ? ['right', 'left'] : ['left', 'right'], along = dy > 0 ? ['down', 'up'] : ['up', 'down'];
                return { at: [from.x, from.y, from.width].map(Math.round).join(), ways: [...new Set([best, across[0], along[0], across[1], along[1]])] };
            });
            const been = tried.get(at) ?? [], way = (ways.find(row => !been.includes(row)) ?? ways[presses % 4]) as keyof typeof PAD;
            tried.set(at, [...been, way]);
            path.push(at + ' ' + way);
            await press(PAD[way]);
        }
        await expect(target, path.join(' > ')).toBeFocused();
    }
    return {
        reach, press,
        async use(target: Locator) {
            await expect(target).toBeVisible();
            if (device === 'mouse') return target.click();
            if (device === 'touch') return target.tap();
            await reach(target);
            return press ? press(0) : page.keyboard.press('Enter');
        },
    };
}
function onDevice(device: Device, info: TestInfo) {
    test.skip(device === 'touch' ? !['chromium-mobile', 'webkit-mobile'].includes(info.project.name) : info.project.name !== 'chromium-desktop',
        'Touch on phones, everything else on desktop');
}

/** A road party in front of a wild Snow Rabbit. The fight is open already unless it is `fresh`. */
async function inTheGrass(page: Page, { size = 4, fresh = false, stacks: packed = [], health, ...options }:
    Omit<Partial<WildOptions>, 'seals'> & { size?: number; fresh?: boolean; stacks?: Stack[]; health?: JourneyProgress['health'] } = {}) {
    const pets = PACK.slice(0, size).map((id, i) => createOwnedPet(id, { origin: 'wild', instanceId: 'pack-' + i }));
    pets.forEach((pet, i) => { pet.id = 'pack-' + i; });
    const keys = pets.map(pet => 'owned:' + pet.id), members = keys.map(key => ({ key, level: 6 }));
    const journey: JourneyProgress = { ...newJourney(), scene: null, scenes: ['wake', 'doorstep'], party: keys, members, ...(health && { health }),
        rival: { firstBout: 'faced' }, cleared: ['floodbell-handler'],
        wildVisit: { enteredAt: 1, slots: {}, templates: ['standard-1', 'rare-1', 'standard-0', 'standard-3', 'standard-4'], rareSlots: [1] } };
    // The territorial one comes for whoever stands in its grass.
    const place = journeyArea(ROAD)!, slot = [0, 1, 2, 3, 4].find(at => meadowSlot(ROAD, at)?.disposition === 'territorial')!, animal = meadowSlot(ROAD, slot)!;
    journey.position = findGround(journey, ROAD, (x, y) => canApproachWild(animal, x, y) && (!fresh || tallGrass(ROAD, x, y) && Math.hypot(x - animal.center[0], y - animal.center[1]) <= 3)
        && !fieldInteraction(place, { ...journey, position: { area: ROAD, x, y } }, [x, y]));
    const enemy = { ...createOwnedPet('standard-1', { origin: 'wild', instanceId: 'hare' }), level: 5 };
    const stacks = (server: JourneyServer) => (server.runtime.serverSave().character!.itemStacks ?? []) as Stack[];
    let fight!: WildFight, gone = false;
    const earned = () => fight.session.participationIds!.flatMap(id => {
        const key = 'owned:' + id, gain = wildJourneyExperience({ key, level: 6 }, 9, 5, false, fight.session.participationIds!.length);
        return gain ? [{ key, name: fight.session.player.find(pet => pet.id === id)!.name, gain }] : [];
    });
    const server = await openJourney(page, { journey, character: { pets, ryo: 18_000, activePetId: pets[0].id, itemStacks: packed },
        binding: fresh ? null : { pet: enemy, token: TOKEN },
        before: async road => {
            const { character } = road.runtime.serverSave();
            fight = await routeWildFight(page, { playerName: 'AuditNinja', area: ROAD, token: TOKEN, enemy,
                team: journeyTeam(journey, keys, character!).map((pet, i) => ({ ...pet, id: pets[i].id })),
                training: session => session.outcome === 'win' ? { wildLevel: 5, team: earned() } : undefined,
                seals: () => Object.fromEntries(stacks(road).map(row => [row.itemId, row.count])),
                // A thrown seal leaves the bag, and the reply carries the save that shows it.
                save: body => {
                    const left = stacks(road).map(row => row.itemId === body.sealId ? { ...row, count: row.count - 1 } : row).filter(row => row.count > 0);
                    road.runtime.commitServerCharacter({ ...road.runtime.serverSave().character!, itemStacks: left }, road.runtime.currentVersion() + 1);
                    return { character: road.runtime.serverSave().character, _saveVersion: road.runtime.currentVersion() };
                }, ...options,
                answer: body => {
                    const sent = options.answer?.(body);
                    if (body.action === 'forfeit' && !sent) gone = true;
                    return sent;
                } });
            await page.route('**/api/shop/purchase', async route => {
                const wanted = route.request().postDataJSON(), result = purchaseCatalogItem(road.runtime.serverSave().character!, wanted.itemId, wanted.qty);
                if (!result.ok) return route.fulfill({ status: 409, json: { error: result.reason } });
                road.runtime.commitServerCharacter(result.character, road.runtime.currentVersion() + 1);
                return route.fulfill({ json: { ok: true, replayed: false, purchase: result.item,
                    character: road.runtime.serverSave().character, _saveVersion: road.runtime.currentVersion() } });
            });
        },
        answer: (body, road) => {
            const j = road.journey;
            if (body.action === 'journey-wild') {
                road.binding = { pet: enemy, token: TOKEN };
                road.journey = { ...j, revision: j.revision + 1, wildVisit: { ...j.wildVisit!, slots: { [slot]: TOKEN } } };
                return { json: road.reply() };
            }
            // The server closes the encounter with the fight, and the next read says who learned from it.
            if (road.binding && (gone || fight.session.finished)) {
                road.binding = null;
                if (fight.session.outcome === 'win') road.journey = { ...j, lastWild: { token: TOKEN, team: earned() } as JourneyProgress['lastWild'] };
            }
        } });
    return { server, fight, names: pets.map(pet => String(pet.name)), animal: String(createOwnedPet('standard-1', { origin: 'wild', instanceId: 'hare' }).name) };
}
const weaken = (...ids: string[]): WildOptions['prepare'] => session =>
    session.player.filter(pet => ids.includes(pet.id)).forEach(pet => { pet.hp = 1; });
/** The animal can fall to one blow. */
const tired: WildOptions['prepare'] = session => { session.enemy[0].hp = 1; };

for (const device of ['mouse', 'touch', 'keyboard', 'controller'] as const) {
    test(`a fallen companion is replaced by ${device} at 375 pixels`, async ({ page }, info) => {
        onDevice(device, info);
        test.setTimeout(120_000);
        await page.setViewportSize(PHONE);
        await paintedFights(page);
        const play = await hand(page, device);
        const { fight, names } = await inTheGrass(page, { prepare: weaken('pack-0'), enemyOrders: strike, stacks: [{ itemId: WORN, count: 2 }] });
        await ready(page);
        await expect(page.locator('.wild-binding-toggle')).toBeVisible();
        await play.use(order(page, /^Tackle/));
        await expect(prompt(page)).toHaveText(names[0] + " can't go on.", { timeout: 45_000 });
        await expect(page.getByText('Choose who goes in next.', { exact: true }).first()).toBeVisible();
        await expect(reserves(page)).toHaveCount(3);
        await expect(reserves(page).first()).toBeFocused();
        await expect(reserves(page).first()).toBeInViewport({ ratio: .95 });
        await expect(reserve(page, 'pack-0')).toHaveCount(0);
        // There is no way back out of this choice, and nothing decides it for the player.
        const console_ = page.getByRole('region', { name: 'Battle commands' });
        await expect(console_.getByRole('button', { name: /^Back/ })).toHaveCount(0);
        await expect(page.locator('.wild-binding-overlay')).toHaveCount(0);
        if (play.press) await play.press(1);
        else await page.keyboard.press('Escape');
        await page.waitForTimeout(2000);
        await expect(reserves(page)).toHaveCount(3);
        expect(fight.orders()).toHaveLength(1);
        await round(page, 2);
        expect(await sideways(page)).toBeLessThanOrEqual(0);
        await page.screenshot({ path: info.outputPath('who-goes-in.png') });
        const fresh = fight.session.player.find(pet => pet.id === 'pack-2')!, hp = fresh.hp;
        await play.use(reserve(page, 'pack-2'));
        await expect(prompt(page)).toHaveText(names[2] + ' · Choose an order', { timeout: 45_000 });
        await ready(page);
        expect(fight.orders()).toHaveLength(2);
        expect(fight.orders()[1].commands).toEqual([expect.objectContaining({ kind: 'switch', benchPetId: 'pack-2' })]);
        // Stepping in costs no round, and the animal does not get a free blow.
        await round(page, 2);
        expect(fresh.hp).toBe(hp);
        await expect(page.locator('[data-fighter="pack-2"][data-side="ally"]')).toBeVisible();
        await expect(page.locator('.wild-binding-toggle')).toBeVisible();
        await play.use(order(page, /^Guard\b/));
        await expect.poll(() => fight.orders().length).toBe(3);
        await round(page, 3);
    });
}

for (const width of [375, 1366]) {
    test(`a willing switch brings in the reserve’s own moves at ${width} pixels`, async ({ page }, info) => {
        test.skip(width === 375 ? !['chromium-mobile', 'webkit-mobile'].includes(info.project.name) : info.project.name !== 'chromium-desktop', 'One phone width and one desktop width');
        if (width === 375) await page.setViewportSize(PHONE);
        await paintedFights(page);
        const { fight, names } = await inTheGrass(page);
        await ready(page);
        const before = await menu(page).innerText();
        await order(page, /^Switch\b/).click();
        await expect(page.getByText('Send in…', { exact: true })).toBeVisible();
        await expect(reserves(page).first().locator('.pact-reserve-xp')).toContainText('on win');
        await page.getByRole('button', { name: /^Back/ }).first().click();
        await expect(order(page, /^Tackle/)).toBeVisible();
        expect(fight.orders()).toEqual([]);
        await order(page, /^Switch\b/).click();
        await reserve(page, 'pack-1').click();
        await round(page, 2);
        await expect(prompt(page)).toHaveText(names[1] + ' · Choose an order');
        expect(await menu(page).innerText()).not.toBe(before);
        expect(await sideways(page)).toBeLessThanOrEqual(0);
        // The one who left can be called back.
        await order(page, /^Switch\b/).click();
        await expect(reserve(page, 'pack-0')).toBeVisible();
        await expect(reserve(page, 'pack-1')).toHaveCount(0);
    });
}

test('a refused reserve can be chosen again or sent again', async ({ page }, info) => {
    test.skip(!FIELDS.includes(info.project.name), 'Desktop and phone fights');
    test.setTimeout(100_000);
    await page.setViewportSize(PHONE);
    await paintedFights(page);
    let refusals = 0;
    const { fight, names } = await inTheGrass(page, { prepare: weaken('pack-0'), enemyOrders: strike, answer: body => {
        const [sent] = (body.commands ?? []) as { kind: string }[];
        if (body.action === 'turn' && sent?.kind === 'switch' && refusals < 2) {
            refusals++;
            return { status: 503, json: { error: 'The trail is busy. Try again.' } };
        }
    } });
    await ready(page);
    await order(page, /^Tackle/).click();
    await expect(reserves(page)).toHaveCount(3, { timeout: 45_000 });
    await reserve(page, 'pack-1').click();
    const stalled = page.locator('.showdown-stalled[role="alert"]');
    await expect(stalled).toContainText('Orders not sent');
    await stalled.getByRole('button', { name: 'Change the last order' }).click();
    await expect(stalled).toHaveCount(0);
    await expect(reserves(page)).toHaveCount(3);
    await reserve(page, 'pack-3').click();
    await expect(stalled).toContainText(names[3]);
    await expect(stalled.getByRole('button', { name: 'Send again' })).toBeFocused();
    await stalled.getByRole('button', { name: 'Send again' }).press('Enter');
    await expect(prompt(page)).toHaveText(names[3] + ' · Choose an order', { timeout: 45_000 });
    await ready(page);
    expect(fight.session.player.filter(pet => !pet.benched).map(pet => pet.id)).toEqual(['pack-3']);
    expect(fight.session.round).toBe(1);
    expect(refusals).toBe(2);
});

for (const [motion, stage] of [['reduce', 'sprites'], ['no-preference', 'sprites'], ['no-preference', 'models']] as const) {
    test(`a second faint asks again, with ${stage} and motion set to ${motion}`, async ({ page }, info) => {
        test.skip(stage === 'models' ? info.project.name !== 'chromium-desktop' : !FIELDS.includes(info.project.name), 'Models need the desktop renderer');
        test.setTimeout(180_000);
        await page.emulateMedia({ reducedMotion: motion });
        if (stage === 'sprites') await paintedFights(page);
        const { fight, names } = await inTheGrass(page, { prepare: weaken('pack-0', 'pack-1'), enemyOrders: strike });
        await ready(page);
        if (stage === 'models') await expect(page.locator('.showdown-scene-viewport canvas')).toBeVisible();
        else await expect(page.locator('.pact-sprite-battle')).toBeVisible();
        for (const [fallen, next, left] of [[0, 1, 3], [1, 2, 2]] as const) {
            await order(page, /^Tackle/).click();
            await expect(prompt(page)).toHaveText(names[fallen] + " can't go on.", { timeout: 60_000 });
            await expect(reserves(page)).toHaveCount(left);
            await expect(reserves(page).first()).toBeFocused();
            await page.screenshot({ path: info.outputPath('faint-' + (fallen + 1) + '.png') });
            await reserve(page, 'pack-' + next).click();
            await expect(prompt(page)).toHaveText(names[next] + ' · Choose an order', { timeout: 60_000 });
            await ready(page);
            if (stage === 'sprites') {
                await expect(page.locator('[data-fighter="pack-' + next + '"]')).toBeVisible();
                await expect(page.locator('[data-side="ally"]')).toHaveCount(1);
            }
        }
        await round(page, 3);
        expect(fight.session.player.filter(pet => pet.ko).map(pet => pet.id)).toEqual(['pack-0', 'pack-1']);
        expect(fight.session.participationIds).toEqual(['pack-0', 'pack-1', 'pack-2']);
    });
}

test('a reload during the choice comes back to the same choice', async ({ page }, info) => {
    test.skip(!FIELDS.includes(info.project.name), 'Desktop and phone fights');
    test.setTimeout(100_000);
    await page.setViewportSize(PHONE);
    await paintedFights(page);
    const { fight, names } = await inTheGrass(page, { prepare: weaken('pack-0'), enemyOrders: strike });
    await ready(page);
    await order(page, /^Tackle/).click();
    await expect(reserves(page)).toHaveCount(3, { timeout: 45_000 });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(prompt(page)).toHaveText(names[0] + " can't go on.", { timeout: 60_000 });
    await expect(reserves(page).first()).toBeFocused();
    await expect(page.getByRole('region', { name: 'Opponent entrance' })).toHaveCount(0);
    await expect(page.locator('.wild-binding-overlay')).toHaveCount(0);
    await round(page, 2);
    await reserve(page, 'pack-1').click();
    await expect(prompt(page)).toHaveText(names[1] + ' · Choose an order', { timeout: 45_000 });
    expect(fight.orders()).toHaveLength(2);
    expect(fight.session.round).toBe(1);
});

test('after round 25 the animal slips away and nobody wins', async ({ page }, info) => {
    test.skip(!FIELDS.includes(info.project.name), 'Desktop and phone fights');
    test.setTimeout(100_000);
    await page.setViewportSize(PHONE);
    await paintedFights(page);
    const { server, animal } = await inTheGrass(page, { prepare: session => { session.round = 24; } });
    await ready(page);
    await round(page, 25);
    await order(page, /^Guard\b/).click();
    const result = page.getByRole('dialog', { name: 'It slipped away' });
    await expect(result).toBeVisible({ timeout: 45_000 });
    await expect(result.locator('.showdown-result-note')).toHaveText([animal + ' was still standing after round 25, so it got away and nobody won.']);
    await expect(result).not.toContainText(/Encounter lost|Wild pet defeated/i);
    const back = result.getByRole('button', { name: 'Return to the trail' });
    await expect(back).toBeInViewport({ ratio: .95 });
    await page.screenshot({ path: info.outputPath('slipped-away.png') });
    await back.click();
    await waitForRoad(page);
    await expect(interactButton(page)).toBeEnabled();
    await expect(page.locator('.journey-field-reply')).toHaveCount(0);
    expect(server.binding).toBeNull();
});

test('a seal thrown after a switch leaves the same companion on the field', async ({ page }, info) => {
    test.skip(!FIELDS.includes(info.project.name), 'Desktop and phone fights');
    test.setTimeout(100_000);
    await paintedFights(page);
    const { fight, names, animal } = await inTheGrass(page, { stacks: [{ itemId: WORN, count: 2 }],
        capture: body => ({ success: false, chance: 20, sealId: body.sealId, replayed: false, pet: null, destination: null }) });
    await ready(page);
    await order(page, /^Switch\b/).click();
    await reserve(page, 'pack-1').click();
    await round(page, 2);
    await ready(page);
    await page.locator('.wild-binding-toggle').click();
    await page.getByRole('button', { name: 'Bind with Worn Beast Seal' }).click();
    const result = page.getByRole('dialog', { name: 'Binding result' });
    await expect(result).toContainText(animal + ' broke free. The fight continues.', { timeout: 20_000 });
    expect(fight.requests.at(-1)).toMatchObject({ action: 'capture', sealId: WORN });
    await result.getByRole('button', { name: 'Keep fighting' }).click();
    await expect(prompt(page)).toHaveText(names[1] + ' · Choose an order');
    await expect(page.locator('[data-fighter="pack-1"]')).toBeVisible();
    await expect(page.locator('[data-fighter="pack-0"]')).toHaveCount(0);
    await ready(page);
});

for (const earners of [2, 6]) {
    test(`${earners} companions who fought are all named, and the way out stays in view`, async ({ page }, info) => {
        test.skip(!FIELDS.includes(info.project.name), 'Desktop and phone fights');
        test.setTimeout(100_000);
        await page.setViewportSize(PHONE);
        await paintedFights(page);
        const { fight, names, server } = await inTheGrass(page, { size: 6, prepare: session => {
            tired(session);
            // The other four had their turn before this page was opened.
            if (earners === 6) session.participationIds = session.player.map(pet => pet.id);
        } });
        await ready(page);
        if (earners === 2) {
            await order(page, /^Switch\b/).click();
            await reserve(page, 'pack-1').click();
            await round(page, 2);
            await ready(page);
        }
        await order(page, /^Tackle/).click();
        const result = page.getByRole('dialog', { name: 'Wild pet defeated' });
        await expect(result).toBeVisible({ timeout: 45_000 });
        const rows = result.getByRole('region', { name: 'Companion growth' }).getByRole('listitem');
        await expect(rows).toHaveCount(earners);
        for (let i = 0; i < earners; i++) {
            await expect(rows.nth(i)).toContainText(names[i]);
            await expect(rows.nth(i)).toContainText(/\+[\d,]+ XP/);
        }
        const back = result.getByRole('button', { name: 'Return to the trail' });
        await expect(back).toBeInViewport({ ratio: .95 });
        await rows.last().scrollIntoViewIfNeeded();
        await expect(back).toBeInViewport({ ratio: .95 });
        expect(await sideways(page)).toBeLessThanOrEqual(0);
        // Light words on the dark strip.
        for (const words of await page.locator('.showdown-result .journey-battle-growth :is(strong, b, .pact-xp span)').all())
            expect(await words.evaluate(node => Math.max(...getComputedStyle(node).color.match(/\d+/g)!.slice(0, 3).map(Number)))).toBeGreaterThan(200);
        await page.screenshot({ path: info.outputPath('earned.png') });
        await back.click();
        await waitForRoad(page);
        await expect(page.locator('.journey-field-reply')).toContainText(
            names[0] + ' and ' + (earners === 2 ? names[1] : '5 others') + ' earned XP.');
        expect(fight.session.outcome).toBe('win');
        expect(server.binding).toBeNull();
    });
}

test('a run that is refused says so and can be tried again', async ({ page }, info) => {
    test.skip(!FIELDS.includes(info.project.name), 'Desktop and phone fights');
    await page.setViewportSize(PHONE);
    await paintedFights(page);
    let tries = 0;
    const { fight, server } = await inTheGrass(page, { answer: body => {
        if (body.action === 'forfeit' && ++tries === 1) return { status: 503, json: { error: 'The trail is busy. Try again.' } };
    } });
    await ready(page);
    await page.getByRole('button', { name: 'Run from the wild pet' }).click();
    const ask = page.getByRole('alertdialog', { name: 'Run from this animal?' });
    await expect(ask.getByRole('button', { name: 'Keep fighting' })).toBeFocused();
    await ask.getByRole('button', { name: 'Run', exact: true }).click();
    await expect(ask.getByRole('alert')).toHaveText('The trail is busy. Try again.');
    await expect(ask).toBeVisible();
    await ask.getByRole('button', { name: 'Run', exact: true }).click();
    await waitForRoad(page);
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    expect(tries).toBe(2);
    expect(fight.orders()).toEqual([]);
    expect(server.binding).toBeNull();
});

for (const device of ['touch', 'keyboard', 'controller'] as const) {
    test(`seals bought before the first order arrive in the tray, by ${device}`, async ({ page }, info) => {
        onDevice(device, info);
        test.setTimeout(100_000);
        await page.setViewportSize(PHONE);
        await paintedFights(page);
        const play = await hand(page, device), { fight } = await inTheGrass(page);
        await ready(page);
        if (device === 'touch') await page.locator('.wild-binding-toggle').tap();
        else if (play.press) await play.press(2);
        else await page.keyboard.press('b');
        const tray = page.getByRole('dialog', { name: 'Choose a Beast Seal' });
        await expect(tray).toContainText('NO BEAST SEALS');
        await expect(tray.getByRole('button', { name: 'Buy seals' })).toBeFocused();
        await play.use(tray.getByRole('button', { name: 'Buy seals' }));
        const shop = page.getByRole('dialog', { name: 'Beast Seal shop' });
        await play.use(shop.getByRole('button', { name: /^Worn Beast Seal/ }));
        await play.use(shop.getByRole('button', { name: /^Buy ×1 for / }));
        await expect(shop.getByRole('status')).toContainText('Packed Worn Beast Seal');
        const back = shop.getByRole('button', { name: 'Back to encounter' });
        if (device !== 'touch') {
            // The way out is one press above the first seal. A controller may already be on it after buying.
            await play.reach(shop.getByRole('button', { name: /^Worn Beast Seal/ }));
            await (play.press ? play.press(PAD.up) : page.keyboard.press('ArrowUp'));
            await expect(back).toBeFocused();
        }
        await play.use(back);
        await expect(shop).toHaveCount(0);
        await expect(tray.getByRole('button', { name: /^Worn/ })).toContainText('×1');
        await expect(tray.getByRole('button', { name: 'Bind with Worn Beast Seal' })).toBeEnabled();
        await expect.poll(() => tray.evaluate(node => node.contains(document.activeElement))).toBe(true);
        // The pack was read again. The fight was neither started twice nor moved on.
        expect(fight.requests.filter(r => r.action === 'start')).toHaveLength(1);
        expect(fight.requests.filter(r => r.action === 'state').length).toBeGreaterThan(0);
        expect(fight.orders()).toEqual([]);
        await page.screenshot({ path: info.outputPath('seal-packed.png') });
    });
}

test('an animal that comes for the traveler goes under the ink and straight to its entrance', async ({ page }, info) => {
    test.skip(!FIELDS.includes(info.project.name), 'Desktop and phone fights');
    test.setTimeout(120_000);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await paintedFights(page);
    await watchArrivals(page);
    const { server, fight, names, animal } = await inTheGrass(page, { fresh: true });
    await waitForRoad(page);
    await warmInk(page);
    // Animals leave a new arrival alone for a moment. Then this one walks over, and nothing has to be pressed.
    await expect.poll(() => server.acts().includes('journey-wild'), { timeout: 30_000 }).toBe(true);
    const card = page.getByRole('region', { name: 'Opponent entrance' });
    await expect(card).toBeVisible({ timeout: 45_000 });
    await expect(page.locator('.wild-binding-intro')).toHaveCount(0);
    await expect(page.locator('.wild-binding-overlay')).toHaveCount(0);
    const said = await giveOrders(page);
    expect(said).toContain(animal + ' appears!');
    expect(said).toContain(names[0]);
    await expect.poll(() => curtainSteps(page)).toEqual(['ink covering', 'ink covered', 'ink lifting', 'up']);
    await ready(page);
    await expect(page.locator('.wild-binding-toggle')).toBeVisible();
    expect(fight.requests.filter(r => r.action === 'start')).toHaveLength(1);
});

test('a hurt lead is named on the strip and gives way before a wild fight', async ({ page }, info) => {
    test.skip(!FIELDS.includes(info.project.name), 'Desktop and phone fights');
    test.setTimeout(120_000);
    await page.setViewportSize(PHONE);
    await paintedFights(page);
    const { fight, names } = await inTheGrass(page, { fresh: true, size: 3, health: { 'owned:pack-0': 400 } });
    await waitForRoad(page);
    const strip = page.getByRole('button', { name: 'Your companions · ' + names[0] + ' 40% health', exact: true });
    await expect(strip).toBeVisible();
    await expect(strip.locator('img[data-hurt="40"]')).toHaveCount(1);
    await strip.screenshot({ path: info.outputPath('hurt-strip.png') });
    // The animal walks over by itself. The page waits here because the lead has changed.
    const chooser = page.locator('.wild-binding-intro select');
    await expect(chooser).toBeVisible({ timeout: 45_000 });
    await expect(chooser).toHaveValue('pack-1');
    await expect(chooser.locator('option').first()).toContainText('40% health');
    await expect(page.getByText(names[0] + ' is hurt, so ' + names[1] + ' goes first. You can choose someone else.')).toBeVisible();
    expect(await sideways(page)).toBeLessThanOrEqual(0);
    await page.screenshot({ path: info.outputPath('hurt-lead.png') });
    expect(fight.requests).toEqual([]);
    // The player has the last word.
    await chooser.selectOption('pack-0');
    const face = page.getByRole('button', { name: 'Face the wild pet' });
    await face.scrollIntoViewIfNeeded();
    await face.click();
    await expect.poll(() => fight.requests.find(r => r.action === 'start')?.petId).toBe('pack-0');
});

test('the move card gives the chance of a critical hit, and the hit is named', async ({ page }, info) => {
    test.skip(!FIELDS.includes(info.project.name), 'Desktop and phone fights');
    test.setTimeout(120_000);
    if (info.project.name !== 'chromium-desktop') await page.setViewportSize(PHONE);
    await paintedFights(page);
    // Left without an order the rabbit guards, and a guard stops critical hits.
    const { fight } = await inTheGrass(page, { size: 3, prepare: session => { session.journeyCrit = { rng: 1, chance: { 'pack-0': 1 } }; },
        enemyOrders: session => [{ kind: 'rest', petId: session.enemy[0].id }] });
    await ready(page);
    const card = page.locator('.showdown-inspector'), crit = card.locator('.showdown-inspector-stats span').filter({ hasText: 'CRIT' });
    const attack = order(page, /^Tackle/), details = card.getByRole('button', { name: 'Details' });
    await attack.focus();
    if (await details.isVisible()) await details.click();
    await expect(crit).toHaveText('CRIT100%');
    await expect(crit).toBeVisible();
    expect(await sideways(page)).toBeLessThanOrEqual(0);
    await page.screenshot({ path: info.outputPath('crit-card.png') });
    await attack.click();
    const called = page.getByText('Critical', { exact: true }).first();
    await expect(called).toBeVisible({ timeout: 30_000 });
    await page.screenshot({ path: info.outputPath('crit-hit.png') });
    expect(fight.orders()).toHaveLength(1);
});

test('the strip and the party sheet show how hurt a companion is', async ({ page }, info) => {
    test.skip(!FIELDS.includes(info.project.name), 'Desktop and phone sheets');
    test.setTimeout(120_000);
    if (info.project.name !== 'chromium-desktop') await page.setViewportSize(PHONE);
    const pets = PACK.slice(0, 3).map((id, i) => createOwnedPet(id, { origin: 'wild', instanceId: 'pack-' + i }));
    pets.forEach((pet, i) => { pet.id = 'pack-' + i; });
    const party = pets.map(pet => 'owned:' + pet.id);
    const base: JourneyProgress = { ...newJourney(), scene: null, scenes: ['wake', 'doorstep'], party, rival: { firstBout: 'faced' }, cleared: ['floodbell-handler'],
        members: party.map(key => ({ key, level: 6 })), health: { [party[0]]: 400, [party[2]]: 750 } };
    const bowls = journeyArea('home-bank')!.sites.find(site => site.kind === 'party')!;
    await openJourney(page, { journey: { ...base, position: standBy(base, 'home-bank', bowls.id) }, character: { pets, activePetId: pets[0].id } });
    await waitForRoad(page);
    const strip = page.getByRole('button', { name: /^Your companions/ });
    await expect(strip.locator('img[data-hurt="40"]')).toHaveCount(1);
    await expect(strip.locator('img[data-hurt="75"]')).toHaveCount(1);
    await expect.poll(() => strip.locator('img').evaluateAll(all => all.every(img => (img as HTMLImageElement).naturalWidth > 0)), { timeout: 30_000 }).toBe(true);
    await page.screenshot({ path: info.outputPath('health-strip.png') });
    await strip.click();
    const sheet = page.getByRole('dialog');
    await expect(sheet.getByText('A bed restores everyone. A trail meal restores the companion who eats it.')).toBeVisible();
    expect(await sideways(page)).toBeLessThanOrEqual(0);
    await page.screenshot({ path: info.outputPath('health-sheet.png') });
});

test('a reload before the fight has begun brings the choice back', async ({ page }, info) => {
    test.skip(info.project.name !== 'chromium-desktop', 'One browser is enough for the request order');
    test.setTimeout(120_000);
    await paintedFights(page);
    let begun = false;
    const { fight, names } = await inTheGrass(page, { size: 3, health: { 'owned:pack-0': 400 }, answer: body => {
        if (body.action === 'start') begun = true;
        return body.action === 'state' && !begun ? { status: 404, json: { error: 'No wild battle found.' } } : undefined;
    } });
    const chooser = page.locator('.wild-binding-intro select');
    await expect(chooser).toBeVisible({ timeout: 45_000 });
    await expect(chooser).toHaveValue('pack-1');
    await expect(page.getByText(names[0] + ' is hurt, so ' + names[1] + ' goes first. You can choose someone else.')).toBeVisible();
    expect(fight.requests.filter(r => r.action === 'start')).toEqual([]);
    await page.getByRole('button', { name: 'Face the wild pet' }).click();
    await expect.poll(() => fight.requests.find(r => r.action === 'start')?.petId).toBe('pack-1');
});

// Thirty companions are asleep in the Sanctuary. Every fifth one is a defender.
const SHELF: JourneyChoice[] = Array.from({ length: 30 }, (_, i) => {
    const id = 'shelf-' + i, templateId = PACK[1 + i % 4], name = 'Sleeper ' + (i + 1);
    return { key: 'owned:' + id, species: templateId, name, owned: true, stored: true, rarity: 'standard', realLevel: 10 + i,
        battleStyle: i % 5 ? 'Water · Tracker' : 'Earth · Defender', image: '', look: { id, templateId, name, rarity: 'standard', element: 'Water' } } as JourneyChoice;
});
const search = (text = '') => SHELF.filter(row => (row.name + ' ' + row.battleStyle).toLowerCase().includes(text.toLowerCase()));

/** At the bowls with three companions along and thirty more at rest. */
async function atTheBowls(page: Page, fails: (body: Record<string, unknown>) => boolean = () => false) {
    const pets = PACK.slice(0, 5).map((id, i) => createOwnedPet(id, { origin: 'wild', instanceId: 'pack-' + i }));
    pets.forEach((pet, i) => { pet.id = 'pack-' + i; });
    const party = pets.slice(0, 3).map(pet => 'owned:' + pet.id);
    const base: JourneyProgress = { ...newJourney(), scene: null, scenes: ['wake', 'doorstep'], party, rival: { firstBout: 'faced' },
        members: party.map(key => ({ key, level: 6 })) };
    const bowls = journeyArea('home-bank')!.sites.find(site => site.kind === 'party')!;
    let walking = false, server!: JourneyServer;
    server = await openJourney(page, { journey: { ...base, position: standBy(base, 'home-bank', bowls.id) }, character: { pets, activePetId: pets[0].id },
        before: road => { server = road; },
        choices: j => {
            const along = [...journeyOptions(server.runtime.serverSave().character!, { ...j, party: j.party.filter(key => !SHELF.some(row => row.key === key)) }),
                ...SHELF.filter(row => j.party.includes(row.key))];
            // A step is answered with the traveling party alone.
            return walking ? along.filter(row => j.party.includes(row.key)) : along;
        },
        answer: body => {
            walking = body.action === 'journey-walk';
            if (body.action !== 'journey-storage') return;
            if (fails(body)) return { status: 503, json: { error: 'busy' } };
            const found = search(body.search as string | undefined), from = Number(body.cursor ?? 0);
            return { json: { stored: found.slice(from, from + 24), total: SHELF.length, nextCursor: found.length > from + 24 ? String(from + 24) : null } };
        } });
    await waitForRoad(page);
    await expect(interactButton(page)).toBeEnabled();
    return server;
}
const partySheet = (page: Page) => page.getByRole('dialog', { name: 'Party', exact: true });
const stored = (page: Page) => partySheet(page).locator('[data-stored]');
async function openRoster(page: Page) {
    await interactButton(page).click();
    await partySheet(page).getByText('Change companions', { exact: true }).click();
    await expect(partySheet(page).getByRole('button', { name: 'Sanctuary (30)' })).toBeVisible();
}

test('the bowls list the Sanctuary, search it and keep the draft', async ({ page }, info) => {
    test.skip(!FIELDS.includes(info.project.name), 'Desktop and phone sheets');
    await page.setViewportSize(PHONE);
    const server = await atTheBowls(page);
    await openRoster(page);
    const sheet = partySheet(page), all = sheet.getByRole('button', { name: /^All \(/ });
    await expect(all).toHaveText(/\(\d+\)/);
    const count = await all.innerText();
    await sheet.getByRole('button', { name: 'Sanctuary (30)' }).click();
    await expect(stored(page)).toHaveCount(24);
    await expect(sheet.getByRole('group', { name: 'Available companions' }).getByRole('button')).toHaveCount(24);
    await expect(stored(page).first()).toContainText('From your Sanctuary · Real-world Lv 10');
    expect(await sideways(page)).toBeLessThanOrEqual(0);
    expect(await sheet.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
    await page.screenshot({ path: info.outputPath('sanctuary.png') });
    await sheet.getByRole('button', { name: 'Show more companions' }).click();
    await expect(stored(page)).toHaveCount(30);
    await expect(stored(page).nth(24)).toBeFocused();
    await expect(sheet.getByRole('button', { name: 'Show more companions' })).toHaveCount(0);
    await stored(page).nth(29).click();
    // A role is searched on the server too, and the choice made before it is kept.
    const box = sheet.getByRole('searchbox', { name: 'Search companions' });
    await box.fill('defender');
    await expect(stored(page)).toHaveCount(6);
    expect(server.requests.filter(r => r.action === 'journey-storage').at(-1)).toMatchObject({ search: 'defender' });
    await stored(page).first().click();
    await expect(sheet.getByRole('list', { name: 'Your formation' })).toContainText('Sleeper 30');
    await box.fill('nobody at all');
    await expect(stored(page)).toHaveCount(0);
    await expect(sheet.getByText('No companions match this view.')).toBeVisible();
    await box.fill('');
    await expect(stored(page)).toHaveCount(24);
    // Six travel at most. The sixth choice closes every other row.
    await stored(page).nth(1).click();
    await expect(stored(page).nth(2)).toBeDisabled();
    await expect(sheet).toContainText('6 of 6 selected');
    await stored(page).nth(1).click();
    await expect(stored(page).nth(2)).toBeEnabled();
    await sheet.getByRole('button', { name: 'Confirm companions' }).click();
    await expect.poll(() => server.journey.party).toEqual(['owned:pack-0', 'owned:pack-1', 'owned:pack-2', 'owned:shelf-29', 'owned:shelf-0']);
    // A step brings back only the travelers. The others must still be on the list.
    await expect(sheet).toHaveCount(0);
    const { x, y } = server.journey.position;
    const [way, back] = ([['Up', 0, -1, 'Down'], ['Down', 0, 1, 'Up'], ['Left', -1, 0, 'Right'], ['Right', 1, 0, 'Left']] as const).flatMap(([to, dx, dy, from]) => {
        try { findGround(server.journey, 'home-bank', (tx, ty) => tx === x + dx && ty === y + dy); return [[to, from]]; } catch { return []; }
    })[0];
    for (const direction of [way, back]) {
        const at = JSON.stringify(server.journey.position);
        await takeStep(page, direction, info.project.use.isMobile);
        await expect.poll(() => JSON.stringify(server.journey.position)).not.toBe(at);
    }
    await expect(interactButton(page)).toBeEnabled();
    await openRoster(page);
    await expect(sheet.getByRole('list', { name: 'Your formation' })).toContainText('Sleeper 30');
    await expect(sheet.getByRole('button', { name: count })).toBeVisible();
    await sheet.getByRole('button', { name: /^Resting \(/ }).click();
    await expect(sheet.getByRole('group', { name: 'Available companions' })).toContainText(String(createOwnedPet(PACK[4], { origin: 'wild', instanceId: 'name' }).name));
});

test('a Sanctuary page that does not arrive can be asked for again', async ({ page }, info) => {
    test.skip(!FIELDS.includes(info.project.name), 'Desktop and phone sheets');
    await page.setViewportSize(PHONE);
    let failed = false;
    await atTheBowls(page, body => {
        if (!body.cursor || failed) return false;
        return failed = true;
    });
    await openRoster(page);
    const sheet = partySheet(page);
    await sheet.getByRole('button', { name: 'Sanctuary (30)' }).click();
    await sheet.getByRole('button', { name: 'Show more companions' }).click();
    const alert = sheet.getByRole('alert').filter({ hasText: 'Your Sanctuary companions did not load.' });
    await expect(alert).toBeVisible();
    await expect(stored(page)).toHaveCount(24);
    await alert.getByRole('button', { name: 'Try again' }).click();
    await expect(stored(page)).toHaveCount(30);
    await expect(alert).toHaveCount(0);
});

for (const device of ['keyboard', 'controller'] as const) {
    test(`a Sanctuary companion joins with the ${device} alone`, async ({ page }, info) => {
        onDevice(device, info);
        test.setTimeout(90_000);
        const play = await hand(page, device), server = await atTheBowls(page), sheet = partySheet(page);
        await fieldCanvas(page).focus();
        if (play.press) await play.press(0);
        else await page.keyboard.press('e');
        await play.use(sheet.locator('summary').filter({ hasText: 'Change companions' }));
        await play.use(sheet.getByRole('button', { name: 'Sanctuary (30)' }));
        await expect(stored(page)).toHaveCount(24);
        await play.use(stored(page).nth(2));
        await expect(stored(page).nth(2)).toHaveAttribute('aria-pressed', 'true');
        await play.use(sheet.getByRole('button', { name: 'Confirm companions' }));
        await expect.poll(() => server.journey.party.at(-1)).toBe('owned:shelf-2');
        expect(server.journey.party).toHaveLength(4);
    });
}
