import { expect, test, type Page } from '@playwright/test';
import { createOwnedPet } from '../../api/pet/_owned-pet';
import { campAction } from '../../api/first-pact/_journey-camp';
import { journeyOptions } from '../../api/first-pact/_journey-party';
import { regionRecords, techniqueRecords } from '../../api/first-pact/_journey-records';
import { createFirstPactProgress } from '../../shared/first-pact-contract';
import { applyBarter } from '../../shared/first-pact-barter';
import { JOURNEY_ROADS, newJourney, weeklySitting, type JourneyProgress } from '../../shared/first-pact-journey';
import { journeyArea } from '../../shared/first-pact-journey-world';
import { nearGrass } from './helpers/first-pact-field';
import { answer } from './helpers/first-pact-talk';
import { installUiAuditRuntime, uiAuditSave } from './helpers/ui-audit-runtime';

const at = Date.UTC(2026, 11, 20, 13);

async function traveling(page: Page, place: Partial<JourneyProgress>) {
    const save = uiAuditSave();
    const pets = ['starter-lightning', 'standard-3', 'standard-1', 'standard-0'].map((id, i) =>
        createOwnedPet(id, { origin: 'wild', instanceId: 'walk-' + i }));
    save.character = { ...save.character, pets, level: 50, activePetId: pets[0].id };
    await installUiAuditRuntime(page, save);
    await page.addInitScript(() => localStorage.setItem('lastScreen.v1', 'firstPact'));
    const progress = createFirstPactProgress(), party = pets.map(pet => 'owned:' + pet.id);
    let journey = progress.journey = { ...newJourney(), scene: null, party, members: party.map(key => ({ key, level: 40, xp: 0 })),
        clock: { at, ms: 7_860_000 }, ...place } as JourneyProgress;
    const actions: string[] = [];
    await page.route('**/api/first-pact/state', async route => {
        const body = route.request().postDataJSON();
        actions.push(body.action);
        if (body.action === 'journey-records')
            return route.fulfill({ json: { regions: regionRecords(journey), techniques: techniqueRecords(journey, save.character) } });
        const next = body.action === 'journey-camp' ? campAction(journey, save.character, body, at)
            : body.action === 'journey-barter' ? applyBarter(journey, journey.position.area, body.site, body.offer) : journey;
        if (typeof next === 'string') return route.fulfill({ status: 409, json: { error: next } });
        if (next !== journey) journey = progress.journey = { ...next, revision: journey.revision + 1 };
        return route.fulfill({ json: { ok: true, progress, journeyChoices: journeyOptions(save.character, journey) } });
    });
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('.journey-field > canvas')).toBeVisible({ timeout: 30_000 });
    return { actions, now: () => journey };
}
const roadside = nearGrass(newJourney(), 'floodbell-road');
const stand = (area: string, site: string) => {
    const [x, y] = journeyArea(area)!.sites.find(s => s.id === site)!.tile;
    return { area, x, y };
};
/** Nothing on a sheet may run past its own side. */
async function fits(page: Page) {
    const spill = await page.locator('dialog[open]').last().evaluate(sheet => {
        const edge = sheet.getBoundingClientRect().right + 1;
        return [...sheet.querySelectorAll('button,p,li,dl,h3,summary,select')].filter(el => el.getBoundingClientRect().right > edge).map(el => el.textContent?.slice(0, 40));
    });
    expect(spill).toEqual([]);
}

test('the field guide shows each district, a first meeting and supplies for species bound', async ({ page }, info) => {
    const visit = await traveling(page, { position: roadside, sightings: {
        'standard-0': { name: 'Red Fox', seen: 6, bound: 1, defeated: 2, elders: 1, first: { at, area: 'floodbell-road' } },
        'standard-3': { name: 'Field Mouse', seen: 2, bound: 0, defeated: 1 } } });
    await page.getByRole('button', { name: 'Menu', exact: true }).click();
    await page.getByRole('button', { name: /^Field guide/ }).click();
    await page.getByText(/^Field records/).click();
    const page_ = page.locator('.pact-sightings').first();
    await page_.getByLabel('Recorded species').selectOption('standard-0');
    await expect(page_.getByText(/^First bound at .+ on Dec 20, 2026\.$/)).toBeVisible();
    await expect(page_.getByText('You have met an elder once.')).toBeVisible();
    await expect(page_.locator('.pact-regions li')).toHaveCount(JOURNEY_ROADS.length);
    await expect(page_.getByText(/^Techniques learned · [1-9]/)).toBeVisible();
    await fits(page);
    await page_.locator('.pact-species').scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath('records.png') });
    await page_.locator('.pact-regions').scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath('regions.png') });
    await page_.getByRole('button', { name: 'Collect supplies' }).click();
    await expect(page_.getByRole('button', { name: 'Collect supplies' })).toHaveCount(0);
    expect(visit.now().camp?.marks).toEqual([1]);
});

test('the journal opens on the traveler’s card and the options hold the sound', async ({ page }, info) => {
    await traveling(page, { position: roadside, cleared: ['floodbell-handler', 'floodbell-keeper'] });
    await page.getByRole('button', { name: 'Menu', exact: true }).click();
    await page.getByRole('dialog', { name: 'Menu', exact: true }).getByRole('button', { name: /^Journal/ }).click();
    const card = page.getByRole('region', { name: 'Traveler’s card' });
    await expect(card).toContainText('2:11');
    await expect(card).toContainText('1 / 6');
    await fits(page);
    await page.screenshot({ path: info.outputPath('card.png') });
    await page.getByText('Back to menu').click();
    await page.getByRole('button', { name: /^Options/ }).click();
    const sound = page.getByRole('button', { name: /^Music and sound/ });
    const before = await sound.getAttribute('aria-pressed');
    await sound.click();
    await expect(sound).toHaveAttribute('aria-pressed', before === 'true' ? 'false' : 'true');
    await fits(page);
    await page.screenshot({ path: info.outputPath('options.png') });
});

test('a pedlar trades a keepsake once for camp supplies', async ({ page }, info) => {
    const visit = await traveling(page, { position: stand('stilt-row', 'stall'), camp: { gifts: { meals: 6, charms: 3 } },
        cleared: JOURNEY_ROADS.flatMap(r => [r.id + '-handler', r.id + '-keeper']) });
    await page.locator('.journey-field').press('Enter');
    await answer(page, 'Trade camp supplies');
    const trade = page.getByRole('button', { name: /Eel-skin purse/ });
    await fits(page);
    await page.screenshot({ path: info.outputPath('trade.png') });
    await trade.click();
    await expect(trade).toHaveCount(0);
    expect(visit.now().frontier?.keepsakes).toEqual(['Eel-skin purse']);
});

test('the registrar keeps the weekly sitting and the Hall record', async ({ page }, info) => {
    const draw = weeklySitting(Date.now());
    const cleared = [...JOURNEY_ROADS.flatMap(r => [r.id + '-handler', r.id + '-keeper']), 'sitting-1', 'sitting-2', 'sitting-3', 'sitting-4'];
    await traveling(page, { position: stand('tournament', 'desk'), cleared, closed: true, finalists: ['owned:walk-0'],
        scenes: ['wake', 'doorstep', 'homecoming', 'tower-return', 'credits', 'postgame'], weekly: { week: draw.week, rounds: 14, fallen: 1, weeks: 3 },
        hall: [{ kind: 'champion', at, team: ['Reed', 'Pip'] }, { kind: 'unbroken', at, team: ['Reed'], difficulty: 2, rounds: 61, fallen: 0 }] });
    await page.locator('.journey-field').press('Enter');
    await page.getByRole('button', { name: 'Weekly sitting', exact: true }).click();
    await expect(page.getByText('Won this week · 14 rounds · 1 fallen · 3 weeks won')).toBeVisible();
    await fits(page);
    await page.screenshot({ path: info.outputPath('weekly.png') });
    await page.getByRole('button', { name: 'Keeper replays' }).click();
    await expect(page.getByText('Tournament champion')).toBeVisible();
    await page.getByText('Hall record').scrollIntoViewIfNeeded();
    await fits(page);
    await page.screenshot({ path: info.outputPath('hall.png') });
});
