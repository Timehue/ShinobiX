import { readFileSync } from 'node:fs';
import { previewRootFor, smokeE2ePort } from '../e2e-ports';
import { expect, test, type Page } from '@playwright/test';
import { createOwnedPet } from '../../api/pet/_owned-pet';
import { campAction } from '../../api/first-pact/_journey-camp';
import { allocateJourneyGrowth, journeyOptions, journeyTeam } from '../../api/first-pact/_journey-party';
import { createJourneyShowdown, journeyCompanionRecords, journeyOrderPlan, journeyTrainingNews, journeyLevelNews } from '../../api/first-pact/_journey-battle';
import { EMPTY_SANCTUARY, installPad, nearGrass, routeWildFight } from './helpers/first-pact-field';
import { answer, faceTrainer, giveOrders, keyThrough } from './helpers/first-pact-talk';
import { createShowdownSession, showdownStateView, resolveShowdownRound } from '../../api/_pet-showdown/engine';
import { journeyTrainingLimit, wildJourneyExperience, wildLevelForecast } from '../../shared/first-pact-experience';
import { wildSlotLevel } from '../../shared/first-pact-wild-levels';
import { purchaseCatalogItem } from '../../api/shop/_purchase';
import { createFirstPactProgress } from '../../shared/first-pact-contract';
import { PET_FOOD_DAILY_XP, PET_FOOD_XP } from '../../shared/pet-food';
import { earnedJourneyLevel, JOURNEY_LOANS, journeyEncounter, newJourney, recordJourneyResult, type JourneyProgress } from '../../shared/first-pact-journey';
import type { Pet } from '../../api/_pet-sim/pet-types';
import { WILD_BINDING_SEALS } from '../../shared/wild-binding';
import { journeyArea, journeyDistance, journeyWalkMask, type Tile } from '../../shared/first-pact-journey-world';
import { installUiAuditRuntime, uiAuditSave } from './helpers/ui-audit-runtime';

const worn = 'beast-seal-worn';
const reinforced = 'beast-seal-reinforced';

// The field and the encounter are both lazy-loaded after the app restores the save.
const waitForField = (page: Page) =>
    expect(page.locator('.journey-field > canvas')).toBeVisible({ timeout: 30_000 });
// A wild fight opens by itself. The page with the companion list is there only when it cannot.
const waitForWild = (page: Page) =>
    expect(page.getByTestId('pet-showdown-root').or(page.locator('.wild-binding-intro')).first()).toBeVisible({ timeout: 45_000 });
const stacksOf = (character?: Record<string, unknown>) => (character?.itemStacks ?? []) as { itemId: string; count: number }[];
type WildFight = Awaited<ReturnType<typeof routeWildFight>>;
type Road = {
    runtime: Awaited<ReturnType<typeof installUiAuditRuntime>>;
    pets: Pet[];
    journey: JourneyProgress;
};

async function capture(page: Page, path: string) {
    await page.evaluate(async () => {
        const scope = document.querySelector('dialog[open]') ?? document.querySelector('.journey-screen');
        const icons = [...(scope?.querySelectorAll('img') ?? [])].filter(image => {
            const rect = image.getBoundingClientRect();
            return rect.width && rect.height && rect.top < innerHeight && rect.bottom > 0;
        });
        await Promise.all([document.fonts.ready, ...icons.map(image => image.decode())]);
    });
    await page.screenshot({ path });
}

async function onRoad(page: Page, wild: boolean | 'master' = false, treats = 0, leadLevel = 6, readNote = false,
    /** Answers the encounter instead of the usual fight. */
    encounter?: (road: Road) => Promise<void>) {
    const save = uiAuditSave();
    const pets = ['starter-lightning', 'standard-3', 'standard-1', 'standard-0'].map((id, i) =>
        createOwnedPet(id, { origin: 'wild', instanceId: 'walk-' + i }) as unknown as Pet);
    save.character = { ...save.character, pets, level: 50, ryo: 18_000, activePetId: pets[1].id,
        itemStacks: wild === 'master' ? [{itemId:'beast-seal-master',count:1}] : wild ? [] : [{ itemId: worn, count: 97 }, { itemId: 'beast-seal-master', count: 1 },
            ...(treats ? [{ itemId:'pet-treat', count:treats }] : [])] };
    const runtime = await installUiAuditRuntime(page, save);
    await page.addInitScript(() => localStorage.setItem('lastScreen.v1', 'firstPact'));
    const progress = createFirstPactProgress();
    // The journey leader can differ from the active companion on the world map.
    const party = pets.map(pet => 'owned:' + pet.id);
    const area = journeyArea('floodbell-road')!;
    const mask = journeyWalkMask(area, false);
    const cleared = ['floodbell-handler'], start = nearGrass({ ...newJourney(), cleared }, area.id);
    const j = progress.journey = { ...newJourney(), scene: null, position: start,
        party, notes:readNote?['floodbell']:[], cleared, members: party.map((key, index) => ({
            key, level: index === 0 ? leadLevel : wild && index === 1 ? 3 : 6, xp: 230 - 40 * index,
        })),
        wildVisit: { enteredAt: 1, slots: {}, templates: ['standard-1', 'rare-1', 'standard-0', 'standard-3', 'standard-4'], rareSlots: [1] } };
    let binding = wild ? { pet: createOwnedPet('standard-1', { origin: 'wild', instanceId: 'hare' }), token: 'field-wild-001' } : null;
    const walked: Tile[] = [];
    const orders: { requestId: string; itemId: string; qty: number }[] = [];
    const receipts = new Map<string, unknown>();
    const road = { runtime, pets, journey: j };
    let fight: WildFight | undefined;
    const meet = async (enemy: ReturnType<typeof createOwnedPet>, token: string, level = 5) => {
        fight = await routeWildFight(page, { playerName: String(save.character.name), area: area.id, token,
            team: journeyTeam(j, party, save.character).map((pet, i) => ({ ...pet, id: pets[i].id })), enemy: { ...enemy, level },
            seals: () => Object.fromEntries(stacksOf(runtime.serverSave().character).map(row => [row.itemId, row.count])) });
    };
    await page.route('**/api/first-pact/state', async route => {
        const body = route.request().postDataJSON();
        const character = runtime.serverSave().character!;
        if (body.action === 'journey-storage') return route.fulfill({ json: EMPTY_SANCTUARY });
        if (body.action === 'journey-walk') {
            expect(body.revision).toBe(j.revision);
            for (const tile of body.tiles as Tile[]) {
                const [x,y] = tile;
                expect(journeyDistance(tile, [j.position.x, j.position.y])).toBe(1);
                expect(mask[y * area.width + x]).toBe(1);
                j.position = { ...j.position, x, y };
                walked.push(tile);
            }
            j.revision++;
        } else if (body.action === 'journey-wild') {
            binding = { pet: createOwnedPet(j.wildVisit.templates[body.slot], { origin: 'wild', instanceId: 'trail' }), token: 'field-wild-002' };
            j.wildVisit.slots = { ...j.wildVisit.slots, [body.slot]: binding.token };
            j.revision++;
            await meet(binding.pet, binding.token, wildSlotLevel(area.id, body.slot, j.wildVisit));
        } else if (body.action === 'journey-swap') {
            expect(body.revision).toBe(j.revision);
            const first = j.party.indexOf(body.first), second = j.party.indexOf(body.second);
            expect(Math.min(first, second)).toBeGreaterThanOrEqual(0);
            [j.party[first], j.party[second]] = [j.party[second], j.party[first]];
            j.revision++;
        } else if (body.action === 'journey-camp') {
            Object.assign(j,campAction(j,character,body,Date.now()),{revision:j.revision+1});
        } else if (body.action === 'journey-companions') {
            return route.fulfill({ json: { companions: journeyCompanionRecords(j, character) } });
        }
        return route.fulfill({ json: { ok: true, progress, binding, journeyChoices: journeyOptions(character, j) } });
    });
    await page.route('**/api/shop/purchase', async route => {
        const order = route.request().postDataJSON();
        expect(Object.keys(order).sort()).toEqual(['itemId', 'playerName', 'qty', 'requestId']);
        orders.push(order);
        const replayed = receipts.has(order.requestId);
        if (!replayed) {
            const result = purchaseCatalogItem(runtime.serverSave().character!, order.itemId, order.qty);
            if (!result.ok) return route.fulfill({ status: 409, json: { error: result.reason } });
            receipts.set(order.requestId, result.item);
            runtime.commitServerCharacter(result.character, runtime.currentVersion() + 1);
        }
        // Drop the acknowledgement only. The debit and stack have already settled.
        if (!wild && orders.length === 1) return route.fulfill({ status: 503, json: { error: 'Connection interrupted' } });
        return route.fulfill({ json: { ok: true, replayed, purchase: receipts.get(order.requestId),
            character: runtime.serverSave().character, _saveVersion: runtime.currentVersion() } });
    });
    if (encounter) await encounter(road);
    else if (binding) await meet(binding.pet, binding.token);
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    if (wild) await waitForWild(page);
    else await waitForField(page);
    return { ...road, walked, orders, start, fight: () => fight! };
}

test('camp rubbing crafts a charm and learned art order survives reopening the party',async({page},info)=>{
    await onRoad(page,false,0,6,true);
    await page.getByRole('button',{name:'Menu',exact:true}).click();
    await page.getByRole('button',{name:/^Camp/}).click();
    const camp=page.getByRole('dialog',{name:'Camp',exact:true});
    for(const art of ['Excavate','Undertow','Gust','Kindle','Spark']){
        await camp.getByRole('button',{name:new RegExp('^'+art)}).click();
    }
    await camp.getByText('Press the paper').click();
    await camp.getByRole('button',{name:/Fold a training charm/}).click();
    await expect(camp.getByText('One training charm ready.')).toBeVisible();
    await capture(page,info.outputPath('charm.png'));
    await camp.getByText('Back to menu').click();
    await page.getByRole('button',{name:/^Party/}).click();
    const party=page.getByRole('dialog',{name:'Companions'});
    const arts=party.locator('.journey-companion-arts .journey-directions:not(:has(.pact-set)) > summary');
    const second=await arts.nth(1).innerText();
    await arts.nth(1).click();
    await party.locator('.journey-companion-arts details[open]').getByRole('button',{name:'Move to front in battle'}).click();
    await expect(arts.first()).toHaveText(second);
    await party.getByText('Back to menu').click();
    await page.getByRole('button',{name:/^Party/}).click();
    await expect(arts.first()).toHaveText(second);
    await party.getByText('Restore battle order').click();
    await expect(arts.nth(1)).toHaveText(second);
});

test('camp visits the real pet facilities and player market then resumes the road',async({page})=>{
    const {runtime}=await onRoad(page);
    const snapshot=()=>({ok:true,character:runtime.serverSave().character,_saveVersion:runtime.currentVersion()});
    await page.route('**/api/pet/sanctuary/list**',route=>route.fulfill({json:{
        ok:true,items:[],total:0,nextCursor:null,carriedCount:4,carriedCapacity:5}}));
    await page.route('**/api/pet/breeding/status**',route=>route.fulfill({json:{...snapshot(),serverTime:Date.now()}}));
    let query:{category:string;currency:string}|undefined;
    await page.route('**/api/festival/exchange',route=>{
        query=route.request().postDataJSON().market;
        return route.fulfill({json:{...snapshot(),activity:[],inventory:[],creatorItems:[],recoveryErrors:[],
            market:{v:2,query,page:1,pages:1,total:0,pageSize:20,listings:[]}}});
    });
    for(const [name,selector] of [['Hatchery','.pet-home-screen[data-section="breeding"] .pet-home-back'],
        ['Sanctuary','.pet-home-screen[data-section="sanctuary"] .pet-home-back'],
        ['Collection','.pet-home-screen[data-section="collection"] .pet-home-back'],
        ['Pet Yard','.pet-yard-return'],['Pet Exchange','.sx-back']] as const){
        await page.getByRole('button',{name:'Menu',exact:true}).click();
        await page.getByRole('button',{name:/^Camp/}).click();
        const camp=page.getByRole('dialog',{name:'Camp',exact:true});
        await camp.getByText('Home, Pet Yard, nursery & trading').click();
        await camp.getByRole('button',{name:new RegExp('^'+name)}).click();
        await expect(page.locator(selector).first()).toContainText('First Pact',{timeout:20000});
        if(name==='Pet Exchange')await expect.poll(()=>query).toMatchObject({category:'pets',currency:'ryo'});
        await page.locator(selector).first().click();
        await waitForField(page);
        await expect(page.locator('.journey-field > canvas')).toHaveAttribute('data-ground','floodbell-road');
    }
});

test('road camp opens the fishing pond and returns to the menu',async({page},info)=>{
    await onRoad(page);
    await page.getByRole('button',{name:'Menu',exact:true}).click();
    await page.getByRole('button',{name:/^Camp/}).click();
    const camp=page.getByRole('dialog',{name:'Camp',exact:true});
    await expect(camp.getByText('Road ledger')).toBeVisible();
    await capture(page,info.outputPath('camp.png'));
    await camp.getByRole('button',{name:'Cast the tether'}).click();
    await expect(camp.locator('.kunai-pond canvas')).toBeVisible();
    await camp.getByText('Put away the line').click();
    await camp.getByText('Back to menu').click();
    await expect(page.getByRole('button',{name:/^Camp/})).toBeFocused();
});

test('the Tower command stays visible when returning to a short travel menu', async ({page}, info) => {
    test.skip(info.project.name !== 'chromium-compact', 'Full-size text on a small phone');
    await page.addInitScript(() => localStorage.setItem('menuSize.v1', 'full'));
    await page.setViewportSize({width:320,height:568});
    await onRoad(page);
    await page.getByRole('button', { name: 'Menu', exact: true }).tap();
    const menu = page.getByRole('dialog', { name: 'Menu', exact: true });
    const tower = menu.getByRole('button', { name: 'Tower', exact: true });
    await expect(tower).toBeInViewport({ratio:0.99});
    expect(await tower.evaluate(b => b.getBoundingClientRect().height)).toBeGreaterThanOrEqual(48);
    // Leave too little room for the whole sheet, then test the return path.
    await page.setViewportSize({width:320,height:470});
    await tower.tap();
    await page.getByRole('button', {name:'Back to menu'}).tap();
    await expect(tower).toBeFocused();
    await expect(tower).toBeInViewport({ratio:0.99});
});

test('field commands stop movement and a bulk order survives a lost receipt without a second debit', async ({page, isMobile}, info) => {
    const { runtime, walked, orders } = await onRoad(page);
    await expect(page.locator('.journey-field > canvas')).toHaveAttribute('data-wild-count', /[1-5]/);
    await expect(page.locator('.journey-field > canvas')).toHaveAttribute('data-companion', 'starter-lightning');
    await expect(page.locator('.journey-field > canvas')).toHaveAttribute('data-ground','floodbell-road',{timeout:30_000});
    const seal=page.locator('.journey-header .pact-stamp');
    if (await seal.isVisible()) {
        await expect.poll(() => seal.locator('use').evaluate(node => (node as SVGUseElement).getBBox().width)).toBeGreaterThan(0);
    }
    await capture(page, info.outputPath('field.png'));
    if (isMobile) await page.getByRole('button', { name: 'Menu', exact: true }).tap();
    else await page.keyboard.press('m');
    const menu = page.getByRole('dialog', { name: 'Menu', exact: true });
    await expect(menu.getByRole('button', {name: /^Party/})).toBeFocused();
    await expect(menu.getByRole('button', { name: 'Back to the road' })).toHaveCSS('border-image-source','none');
    await expect(menu.locator('.pact-lead img')).toHaveJSProperty('complete', true);
    await expect(menu.getByRole('button', {name: 'Tower'})).toBeInViewport({ratio:0.95});
    await expect.poll(() => menu.getByRole('group',{name:'Shrine seals'}).locator('use').evaluateAll(marks =>
        marks.filter(mark => (mark as SVGUseElement).getBBox().width > 0).length)).toBe(6);
    await capture(page, info.outputPath('menu.png'));
    if (info.project.name === 'chromium-compact') {
        const initial=page.viewportSize()!;
        await page.setViewportSize({width:568,height:320});
        await expect(menu.getByRole('button',{name:/^Party/})).toBeInViewport({ratio:0.95});
        await expect(menu.getByRole('button',{name:'Tower'})).toBeInViewport({ratio:0.95});
        await page.setViewportSize(initial);
    }
    if (isMobile) await menu.getByRole('button', {name: 'Road shop'}).tap();
    else {
        await page.keyboard.press('ArrowDown');
        await page.keyboard.press('ArrowDown');
        await expect(menu.getByRole('button', { name: 'Road shop' })).toBeFocused();
        await page.keyboard.press('z');
    }
    const shop = page.getByRole('dialog', { name: 'Shop', exact: true });
    await expect(shop.getByRole('button', { name: /Worn Beast Seal/ })).toBeVisible();
    await expect(shop.getByRole('button', { name: /Master Beast Seal/ })).toHaveCount(0);
    await expect(shop.getByRole('button', { name: /Rejuvenation Potion/ })).toBeVisible();
    // The small ledger still needs to fit each item without breaking a word.
    await expect(shop.getByRole('button',{name:'Buy one fewer'})).toHaveCSS('border-image-source','none');
    expect(await shop.locator('.pact-lines strong').evaluateAll(labels => labels.every(label => {
        const text = label.firstChild!;
        const range = document.createRange();
        for (const word of text.textContent!.matchAll(/\S+/g)) {
            range.setStart(text,word.index);
            range.setEnd(text,word.index+word[0].length);
            if (range.getClientRects().length > 1 || label.scrollWidth > label.clientWidth + 1) return false;
        }
        return true;
    }))).toBe(true);
    await shop.getByRole('button', { name: 'Max', exact: true }).click();
    await expect(shop.getByRole('spinbutton')).toHaveValue('2');
    expect(walked).toEqual([]);
    await capture(page, info.outputPath('shop.png'));
    await shop.getByRole('button', { name: 'Buy ×2 for 2,400 ryo' }).click();
    await expect(shop.getByRole('button', { name: 'Retry same order' })).toBeVisible();
    await shop.getByRole('button', { name: 'Back to menu' }).click();
    await menu.getByRole('button', { name: 'Road shop' }).click();
    await expect(shop.getByRole('button', { name: 'Buy one more' })).toHaveCount(0);
    await shop.getByRole('button', { name: 'Retry same order' }).click();
    await expect(shop.getByRole('status')).toContainText('Packed Worn Beast Seal ×2');
    expect(orders).toHaveLength(2);
    expect(orders[0]).toEqual(orders[1]);
    await expect(shop.getByText('Bag full', {exact: true})).toBeVisible();
    expect(runtime.serverSave().character.ryo).toBe(15600);
    await shop.getByRole('button', { name: /Reinforced Beast Seal/ }).click();
    await shop.getByRole('button', { name: 'Buy ×1 for 3,600 ryo' }).click();
    await expect(shop.getByRole('status')).toContainText('Packed Reinforced Beast Seal ×1');
    await shop.getByRole('button', { name: 'Check bag' }).click();
    const bag = page.getByRole('dialog', { name: 'Bag', exact: true });
    await expect(bag.getByRole('button', { name: /Master Beast Seal/ })).toBeVisible();
    await expect(bag).toContainText('12,000 ryo');
    await capture(page, info.outputPath('bag.png'));
    await page.keyboard.press('x');
    await expect(menu.getByRole('button', { name: 'Road shop' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Bag · 101 Beast Seals' })).toBeVisible();
    await page.reload({waitUntil: 'domcontentloaded'});
    await waitForField(page);
    await expect(page.getByRole('button', { name: 'Bag · 101 Beast Seals' })).toBeVisible();
    expect(orders).toHaveLength(3);
});

test('sliding across the walking pad turns, pauses at the center and releases', async ({page,isMobile}) => {
    test.skip(!isMobile, 'The pad is part of the touch layout');
    const {walked, start} = await onRoad(page);
    const pad = page.locator('.journey-pad');
    const right = pad.getByRole('button',{name:'Walk right'});
    await expect(right).toBeVisible();
    const rect = (await pad.boundingBox())!;
    const x = rect.x + rect.width / 2, y = rect.y + rect.height / 2;
    await page.mouse.move(x + rect.width / 3, y);
    await page.mouse.down();
    try {
        await expect(pad).toHaveAttribute('data-direction','right');
        await page.mouse.move(x, y + rect.height / 3);
        await expect(pad).toHaveAttribute('data-direction','down');
        await expect.poll(() => walked.some(tile => tile[1] > start.y)).toBe(true);
        await page.mouse.move(x, y);
        await expect(pad).not.toHaveAttribute('data-direction');
        await page.mouse.move(x, y - rect.height / 3);
        await expect(pad).toHaveAttribute('data-direction','up');
    } finally {
        await page.mouse.up();
    }
    await expect(pad).not.toHaveAttribute('data-direction');
    expect(walked[0]).toEqual([start.x+1,start.y]);
    await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('a field guide route takes real steps and waits for the player before starting a wild search', async ({page}, info) => {
    test.setTimeout(120_000);
    const { walked, fight } = await onRoad(page);
    await page.getByRole('button', { name: 'Run', exact: true }).click();
    await page.keyboard.press('g');
    const guide = page.getByRole('dialog', {name: 'Guide'});
    await expect(guide).toContainText('Wild tracks · 5 left');
    await guide.locator('.pact-lines').first().locator('img').evaluateAll(images=>Promise.all(images.map(image=>(image as HTMLImageElement).decode())));
    await capture(page, info.outputPath('guide.png'));
    await guide.getByRole('button', { name: /Frost Hare/ }).first().click();
    const track = page.locator('.pact-route button').first();
    await expect(track).toContainText('Follow route');
    await track.click();
    await expect(track).toContainText('Approach');
    expect(walked.length).toBeGreaterThan(0);
    await expect(page.locator('.wild-binding-intro, .pact-wild-arrival')).toHaveCount(0);
    expect(fight()).toBeUndefined();
    await capture(page, info.outputPath('trail.png'));
    await track.click();
    expect(await giveOrders(page)).toContain('A wild Frost Hare appears!');
    // Nobody was marked for this trail, so the server picks the companion.
    expect(fight().requests).toEqual([expect.objectContaining({ action: 'start', petId: '', token: 'field-wild-002' })]);
});

test('when a wild fight cannot open, a seal can be bought without losing the selected companion', async ({page}, info) => {
    const starts: string[] = [];
    let wildLevel = 0;
    const { orders, pets, journey: road } = await onRoad(page, true, 0, 6, false, async ({ runtime, pets: mine, journey }) => {
        // The rabbit comes from the first clearing, so its level is that ground's.
        journey.wildVisit = { ...journey.wildVisit!, slots: { 0: 'field-wild-001' } };
        wildLevel = wildSlotLevel(journey.position.area, 0, journey.wildVisit)!;
        await routeWildFight(page, { playerName: String(runtime.serverSave().character!.name), area: journey.position.area, token: 'field-wild-001',
            team: journeyTeam(journey, journey.party, runtime.serverSave().character!).map((pet, i) => ({ ...pet, id: mine[i].id })),
            enemy: createOwnedPet('standard-1', { origin: 'wild', instanceId: 'hare' }),
            answer: body => {
                if (body.action === 'start') starts.push(String(body.petId));
                if (starts.length === 1) return { status: 503, json: { error: 'The trail is busy. Try again.' } };
            } });
    });
    const intro = page.getByRole('region', { name: 'Wild companion encounter' });
    await expect(intro.getByRole('alert')).toHaveText('The trail is busy. Try again.');
    await expect(intro).toContainText('No Beast Seals in your bag');
    await expect(intro).toHaveCSS('background-image',/\/creator\/parchment\.webp/);
    await page.evaluate(async () => {
        const image = new Image();
        image.src = '/creator/parchment.webp';
        await image.decode();
    });
    await expect(intro.getByRole('heading')).toHaveCSS('color','rgb(33, 28, 26)');
    const chooser = intro.getByLabel('Your companion');
    await expect(chooser).toHaveValue(pets[0].id);
    const forecast = (index: number) => wildLevelForecast(road.members[index], journeyTrainingLimit(earnedJourneyLevel(road), false), false, wildLevel);
    expect(forecast(1).xp).toBeGreaterThan(0);
    await expect(intro).toContainText('Wild Lv ' + wildLevel + '+' + forecast(0).xp + ' XP on a win');
    await chooser.selectOption(pets[1].id);
    await expect(intro).toContainText('Wild Lv ' + wildLevel + '+' + forecast(1).xp + ' XP on a win');
    await intro.getByRole('button', {name: 'Buy seals'}).click();
    const counter = page.getByRole('dialog', {name:'Beast Seal shop'});
    await expect(counter.getByRole('button',{name:/Treats/})).toHaveCount(0);
    await counter.getByRole('button', {name:/Reinforced Beast Seal/}).click();
    await counter.getByRole('button', {name:'Buy ×1 for 3,600 ryo'}).click();
    await expect(counter.getByRole('status')).toContainText('Packed Reinforced Beast Seal');
    await counter.getByRole('button', {name:'Back to encounter'}).click();
    await expect(chooser).toHaveValue(pets[1].id);
    await expect(intro).toContainText('1 Beast Seal');
    await expect(intro.getByRole('button', {name: 'Face the wild pet'})).toBeInViewport({ratio:0.95});
    expect(orders.map(order=>order.itemId)).toEqual([reinforced]);
    await capture(page, info.outputPath('wild.png'));
    await intro.getByRole('button', {name: 'Face the wild pet'}).click();
    await expect(page.locator('.showdown-menu button:focus')).toHaveCount(1,{timeout:45_000});
    expect(starts).toEqual(['', pets[1].id]);
});

test('a wild victory without a seal shows the new art, stat changes and carried XP', async ({page}, info) => {
    let news!: ReturnType<typeof journeyLevelNews>;
    await onRoad(page, true, 0, 4, false, async ({runtime, pets, journey}) => {
        const member = journey.members[0], character = runtime.serverSave().character!;
        const hero = { ...journeyTeam(journey, journey.party, character)[0], id:pets[0].id };
        const enemy = { ...createOwnedPet('standard-1', { origin:'wild', instanceId:'hare' }), level:4 } as unknown as Pet;
        const session = createShowdownSession({
            sessionId:'field-wild-001', playerName:String(character.name), format:'1v1', tier:'warrior',
            seed:124, playerPets:[hero], enemyPets:[enemy], enemyTeamName:enemy.name,
            rewardEligible:false, rulesetVersion:'progression-v3',
        });
        session.enemy[0].hp = 1;
        const gain = wildJourneyExperience(member,7,enemy.level,false)!;
        news = journeyLevelNews(hero,gain.from,gain.to);
        await page.route('**/api/pet/wild-binding', route => {
            const request = route.request().postDataJSON();
            const events = request.action === 'turn' ? resolveShowdownRound(session,request.commands,[]) : [];
            const state = { ...showdownStateView(session), journeyWildPlace:{area:journey.position.area,habitat:'meadow'} };
            const training = session.outcome === 'win' ? { name:hero.name, gain, ...news } : undefined;
            // The server lists every seal, owned or not. The screen refuses a reply without the list.
            const seals = WILD_BINDING_SEALS.map(seal => ({ ...seal, count:0, chance:0, available:false, opportunity:'No seal owned' }));
            return route.fulfill({ json:{ ok:true, state, events,
                wild:{ name:enemy.name, rarity:'standard', hpPercent:1, resolvePercent:80, tutorial:false, seals, training },
            } });
        });
    });
    const tackle = page.locator('.showdown-menu').getByRole('button',{name:/^Tackle/});
    await expect(tackle).toBeVisible({timeout:45_000});
    await expect(page.locator('.showdown-plate.enemy .showdown-plate-bar.hp .sd-num')).toHaveText('1%');
    await tackle.click();
    const result = page.getByRole('dialog',{name:'Wild pet defeated'});
    await expect(result).toBeVisible({timeout:45_000});
    await expect(result).toContainText('+240 XP');
    await expect(result).toContainText('Lv 4 → 5 · +3 Growth Points');
    await expect(result).toContainText('HP +');
    await expect(result).toContainText('Learned ' + news.learned![0].name);
    await expect(result.getByRole('meter')).toHaveAttribute('aria-valuenow','70');
    await expect(result.getByRole('meter')).toHaveAttribute('aria-valuemax','500');
    await expect(result.getByRole('img',{name:'Level up'})).toBeVisible();
    const leave = result.getByRole('button',{name:'Return to the trail'});
    await expect(leave).toBeFocused();
    await expect(leave).toBeInViewport({ratio:.95});
    await capture(page, info.outputPath('wild-level.png'));
    await result.locator('.journey-new-art summary').first().click();
    await expect(result.getByText(news.learned![0].effect, { exact:true })).toBeVisible();
});

test('a rare seal needs a deliberate selection and a failed last seal returns control to the fight', async ({page}, info) => {
    test.skip(!['chromium-desktop','chromium-compact'].includes(info.project.name), 'Check the capture controls on keyboard and touch');
    test.setTimeout(100_000);
    const spent:string[] = [];
    const attempts:string[] = [];
    await onRoad(page, 'master', 0, 6, false, async ({ runtime, pets }) => {
        const enemy = createOwnedPet('standard-1', { origin:'wild', instanceId:'hare' }) as unknown as Pet;
        const state = showdownStateView(createShowdownSession({
            sessionId:'field-wild-001', playerName:String(runtime.serverSave().character!.name), format:'1v1', tier:'warrior',
            seed:124, playerPets:[pets[0]], enemyPets:[enemy], enemyTeamName:enemy.name,
            rewardEligible:false, rulesetVersion:'progression-v3',
        }));
        await page.route('**/api/pet/wild-binding', route=>{
            const body = route.request().postDataJSON();
            if (body.action === 'capture') {
                attempts.push(body.attemptId);
                if (attempts.length === 1) return route.fulfill({ status:409, json:{error:'The battle is busy. Try again.'} });
                spent.push(body.sealId);
                // A thrown seal leaves the bag, and the reply carries the save that shows it.
                runtime.commitServerCharacter({ ...runtime.serverSave().character!, itemStacks:[] }, runtime.currentVersion() + 1);
            }
            const seals = WILD_BINDING_SEALS.map(seal=>{
                const available = !spent.length && seal.id === 'beast-seal-master';
                return { ...seal, available, count:available?1:0, chance:27, opportunity:'Difficult' };
            });
            return route.fulfill({ json:{ ok:true, state,
                wild:{ name:enemy.name, rarity:'standard', hpPercent:100, resolvePercent:100, tutorial:false, seals },
                ...(body.action === 'capture' && { capture:{ success:false, chance:27, sealId:spent[0], replayed:false, pet:null, destination:null },
                    character:runtime.serverSave().character, _saveVersion:runtime.currentVersion() }),
            } });
        });
    });
    const menu = page.locator('.showdown-menu button:focus');
    await expect(menu).toHaveCount(1,{timeout:45_000});
    await page.getByRole('button',{name:/Bind · best 27%/}).click();
    const master = page.getByRole('group',{name:'Beast seals'}).getByRole('button',{name:/Master/});
    await expect(master).toBeFocused();
    await expect(master).toHaveAttribute('aria-pressed','false');
    await expect(page.locator('.wild-binding-capture')).toBeDisabled();
    await master.click();
    expect(spent).toEqual([]);
    const bind = page.getByRole('button',{name:'Bind with Master Beast Seal'});
    await bind.click();
    await expect(page.locator('.wild-binding-error')).toContainText('The battle is busy.');
    await expect(master).toBeEnabled();
    await expect(bind).toBeEnabled();
    expect(spent).toEqual([]);
    await bind.click();
    await page.getByRole('button',{name:'Keep fighting'}).click();
    expect(new Set(attempts).size).toBe(2);
    await expect(page.getByTestId('pet-showdown-root')).not.toHaveAttribute('inert','');
    await expect(menu).toHaveCount(1);
    await expect(page.locator('.wild-binding-panel')).toHaveCount(0);
    await page.keyboard.press('b');
    await expect(page.locator('.wild-binding-panel')).toContainText('refill your bag');
    await expect(page.locator('.wild-binding-capture')).toHaveCount(0);
    await page.keyboard.press('x');
    await expect(menu).toHaveCount(1);
    expect(spent).toEqual(['beast-seal-master']);
});

test('keyboard controls preview the cost, adjust quantity and leave without spending', async ({page}) => {
    const { orders, walked } = await onRoad(page);
    await page.keyboard.press('b');
    await page.getByRole('button', {name:'Visit road shop'}).click();
    const stock = page.getByRole('dialog', {name:'Shop'});
    await expect(stock.getByRole('button', {name:/Worn Beast Seal/})).toBeFocused();
    await page.keyboard.press('z');
    await expect(stock.getByRole('button', {name:'Buy ×1 for 1,200 ryo'})).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(stock.getByRole('spinbutton')).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('Enter');
    await expect(stock.getByRole('button', {name:'Buy ×2 for 2,400 ryo'})).toBeFocused();
    await page.keyboard.press('ArrowLeft');
    await expect(stock.getByRole('button', {name:/Worn Beast Seal/})).toBeFocused();
    await page.keyboard.press('x');
    await expect(stock).toHaveCount(0);
    expect(orders).toEqual([]);
    expect(walked).toEqual([]);
});

async function atFloodbellGate(page: Page) {
    const save = uiAuditSave();
    save.character = { ...save.character, level:50 };
    await installUiAuditRuntime(page,save);
    await page.addInitScript(()=>localStorage.setItem('lastScreen.v1','firstPact'));
    const party = JOURNEY_LOANS.map(species=>'loan:'+species);
    const progress = createFirstPactProgress();
    const j = progress.journey = { ...newJourney(), scene:null, scenes:['floodbell-challenge'], party,
        members:party.map(key=>({key,level:10})), position:{area:'floodbell-shrine',x:8,y:5},
        cleared:['floodbell-handler','floodbell-acolyte-a','floodbell-acolyte-b'] };
    const session = createJourneyShowdown(journeyEncounter('floodbell-keeper')!,journeyTeam(j,party,{}),
        String(save.character.name),'order-keys',103);
    const state = () => ({ ...showdownStateView(session),journeyEncounterId:session.journeyEncounterId,journeyTell:journeyOrderPlan(session)?.tell,
        journeyGuardId:session.enemy[0].id, journeyThreats:[session.player[0].id] });
    const actions:string[] = [];
    await page.route('**/api/first-pact/state',route=>route.fulfill({json:{ok:true,progress,journeyChoices:journeyOptions({},j)}}));
    await page.route('**/api/pet/showdown',route=>{
        const { action, commands } = route.request().postDataJSON();
        actions.push(action);
        const events = action==='turn' ? resolveShowdownRound(session,commands,[]) : [];
        return route.fulfill({json:{ok:true,state:state(),events}});
    });
    await page.goto('/',{waitUntil:'domcontentloaded'});
    await waitForField(page);
    await expect(page.getByRole('button',{name:/Interact E/})).toBeEnabled();
    return { actions, party, session };
}

// Check the visible pose, not the transparent square around it. A smaller
// animal can have very different padding even in the same row of a pair.
async function checkFormation(page: Page) {
    const actors = page.locator('.pact-fighter');
    await expect(actors).toHaveCount(4);
    await expect.poll(()=>actors.evaluateAll(nodes=>{
        const sample = document.createElement('canvas');
        const ctx = sample.getContext('2d', { willReadFrequently:true })!;
        const feet = nodes.map(node=>{
            const frame = node.getBoundingClientRect();
            const image = node.querySelector('img')!;
            const sheet = image.getBoundingClientRect();
            const cell = image.parentElement!.getBoundingClientRect();
            if (!image.naturalWidth || !cell.height) return false;
            const size = image.naturalWidth / (image.naturalHeight > image.naturalWidth ? 8 : 4);
            const column = Math.round((cell.left-sheet.left)/cell.width);
            const row = Math.round((cell.top-sheet.top)/cell.height);
            sample.width = sample.height = size;
            ctx.drawImage(image,column*size,row*size,size,size,0,0,size,size);
            const data = ctx.getImageData(0,0,size,size).data;
            for (let y=size-1; y>=0; y--) {
                let pixels = 0;
                for (let x=0; x<size; x++) {
                    if (data[(y*size+x)*4+3] > 110 && ++pixels === 2) {
                        const contact = cell.top + (y+1)*cell.height/size;
                        return contact > frame.bottom-frame.height*.065 && contact <= frame.bottom+1;
                    }
                }
            }
            return false;
        });
        const rank = (side:string) => nodes.filter(n=>n.getAttribute('data-side')===side)
            .map(n=>n.getBoundingClientRect());
        const near = rank('ally'), far = rank('rival');
        const x = (rect:DOMRect) => rect.x + rect.width/2;
        const rows = nodes.map(n=>n.querySelector<HTMLElement>('.pact-cel')!.style.getPropertyValue('--row'));
        // Square sheets are the older four-direction art: front row 0, rear row 1. Tall sheets hold 24 rows.
        const tall = nodes.every(n=>{ const i=n.querySelector('img')!; return i.naturalHeight > i.naturalWidth; });
        return feet.every(Boolean) && rows.join() === (tall ? '0,0,12,12' : '0,0,1,1') &&
            [near,far].every(([a,b])=> Math.abs(a.bottom-b.bottom)<1 && b.left-a.left > .85*a.width) &&
            x(near[1])-x(near[0]) <= nodes[0].parentElement!.clientWidth*.36 &&
            Math.abs(x(near[0])+x(near[1])-x(far[0])-x(far[1])) < 1 &&
            near[0].bottom-far[0].bottom > .52*near[0].height;
    })).toBe(true);
}

test('sprite battles allow choosing a rival on the field and bringing in a reserve', async ({page},info) => {
    test.skip(!['chromium-desktop','chromium-compact','webkit-mobile'].includes(info.project.name),'Sprite settings and renderer fallback');
    test.setTimeout(180_000);
    const fallback=info.project.name==='webkit-mobile';
    if(fallback) await page.addInitScript(()=>{
        const getContext = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function(this:HTMLCanvasElement,id:string,...args:unknown[]) {
            return id==='webgl2' ? null : Reflect.apply(getContext,this,[id,...args]);
        } as typeof getContext;
    });
    const { actions, party, session }=await atFloodbellGate(page);
    if (!fallback) {
        await page.getByRole('button',{name:'Menu',exact:true}).click();
        await page.getByRole('button',{name:'Options',exact:true}).click();
        const toggle=page.getByRole('button',{name:/Battle view/});
        await expect(toggle).toContainText('3D models');
        await toggle.click();
        await expect(toggle).toContainText('2D sprites');
        await page.reload({waitUntil:'domcontentloaded'});
        await waitForField(page);
    }
    await faceTrainer(page);
    await page.getByRole('button',{name:'Begin battle'}).click();
    expect(await giveOrders(page)).toContain('Eda sends out Tide Otter and Glacier Marten.');
    const stage=page.locator('.pact-sprite-battle');
    const challenge=page.locator('.pet-native-console');
    await expect(stage).toBeVisible({timeout:60_000});
    await expect(page.locator('.showdown-scene-viewport canvas')).toHaveCount(0);
    const actors=stage.locator('.pact-cel img');
    await expect(actors).toHaveCount(4);
    await actors.evaluateAll(elements=>Promise.all(elements.map(e=>(e as HTMLImageElement).decode())));
    await checkFormation(page);
    await expect(challenge.getByRole('button',{name:/^Tackle/})).toBeInViewport();
    await capture(page,info.outputPath('sprites.png'));
    await challenge.getByRole('button',{name:/^Tackle/}).click();
    const rivals=stage.locator('[data-side="rival"] button');
    await expect(rivals).toHaveCount(2);
    // Check the upper half as well as the center. A short screen can put
    // a portrait or the retreat button over a rival's head during targeting.
    if (info.project.name === 'chromium-compact') {
        const initial = page.viewportSize()!;
        for (const size of [{width:320,height:568}, {width:568,height:320}, initial]) {
            await page.setViewportSize(size);
            await expect.poll(()=>rivals.evaluateAll(nodes=>nodes.every(node=>{
                const box = node.getBoundingClientRect();
                return [.25,.5].every(fraction=>node.contains(document.elementFromPoint(
                    box.x + box.width / 2, box.y + fraction * box.height)));
            }))).toBe(true);
            await checkFormation(page);
            await expect.poll(()=>stage.locator('.pact-fighter').evaluateAll(nodes=>{
                const edge = document.querySelector('.journey-battle-tell')!.getBoundingClientRect().top;
                return Math.max(...nodes.map(node=>node.getBoundingClientRect().bottom)) - edge;
            })).toBeLessThanOrEqual(0);
        }
    }
    if(info.project.use.isMobile) await rivals.last().tap();
    else await rivals.last().click();
    await expect(challenge.getByRole('button',{name:'Undo last order'})).toBeVisible();
    await challenge.getByRole('button',{name:/^Switch\b/}).click();
    await challenge.locator('.pet-native-targets button').first().click();
    await expect(challenge.locator('.pta-kicker')).toContainText('Round 2',{timeout:60_000});
    await expect(stage.locator('[data-fighter="'+party[2]+'"]')).toBeVisible();
    expect(session.enemy[1].hp).toBeLessThan(session.enemy[1].maxHp);
    expect(actions).toEqual(['first-pact','turn']);
});

test('the interaction key enters formation, then directional orders can be chosen and undone', async ({page}, info) => {
    test.skip(!['chromium-desktop','chromium-compact'].includes(info.project.name), 'Keyboard and short-screen orders');
    // Eight screen sizes and six pictures of a live 3D stage take over 100 seconds on a CI machine.
    test.setTimeout(240_000);
    const { actions }=await atFloodbellGate(page);
    await page.keyboard.press('z');
    await keyThrough(page,'z');
    await expect(page.getByRole('button',{name:'Begin battle'})).toBeFocused();
    await expect.poll(()=>page.locator('.journey-team img').evaluateAll(images=>
        images.filter(image=>image instanceof HTMLImageElement && image.naturalWidth>0).length)).toBe(4);
    const lastSwap = page.locator('.journey-team li').last().getByRole('button',{name:/earlier/});
    await expect(lastSwap).toBeInViewport({ratio:.99});
    expect(await lastSwap.evaluate(button => {
        const box=button.getBoundingClientRect();
        return box.bottom<=document.querySelector('.pact-match-actions')!.getBoundingClientRect().top;
    })).toBe(true);
    await capture(page, info.outputPath('formation.png'));
    await page.keyboard.press('z');
    // The entrance card closes by itself. A bare key press that lands after it would choose the first move.
    await giveOrders(page,'z');
    const menu =page.locator('.pet-native-console .showdown-menu');
    await expect(menu.locator('button:focus')).toHaveCount(1,{timeout:45_000});
    for (const stance of [/^Guard\b/, /^Rest\b/, /^Switch\b/]) {
        await expect(menu.getByRole('button',{name:stance})).toBeInViewport({ratio:0.95});
    }
    await expect(page.getByText('Will guard',{exact:true})).toBeInViewport();
    await expect(page.getByText('Targeted',{exact:true})).toBeInViewport();
    await capture(page, info.outputPath('first-order.png'));
    if (info.project.name === 'chromium-compact') {
        const initial=page.viewportSize()!;
        // Both pairs and the reserve marks have to fit, including on a portrait tablet.
        for (const [width,height] of [[320,568],[568,320],[667,375],[844,390],[651,925],[768,1024],[800,960]]) {
            await page.setViewportSize({width,height});
            await expect(menu.getByRole('button',{name:/^Switch\b/})).toBeInViewport({ratio:0.95});
            for (const side of ['enemy','player']) {
                const team = page.locator('.showdown-team-panel.'+side+':visible');
                await expect(team.locator('.showdown-plate:visible')).toHaveCount(2);
                await expect.poll(()=>team.evaluate(row=>row.scrollWidth-row.clientWidth)).toBeLessThanOrEqual(1);
                const tags=page.locator('.showdown-plate.'+side+':visible .showdown-plate-tags').first();
                await expect(tags).toBeInViewport({ratio:0.95});
                await expect.poll(()=>tags.evaluate(node=>node.scrollWidth-node.clientWidth)).toBeLessThanOrEqual(1);
            }
        }
        await page.setViewportSize(initial);
    }
    const first = await menu.locator('button:focus').textContent();
    await page.keyboard.press('d');
    await expect(menu.locator('button:focus')).not.toHaveText(first!);
    await page.keyboard.press('a');
    await expect(menu.locator('button:focus')).toHaveText(first!);
    const guard = menu.getByRole('button',{name:/^Guard\b/});
    for (let i=0;i<8 && !await guard.evaluate(element=>element===document.activeElement);i++) await page.keyboard.press('d');
    await expect(guard).toBeFocused();
    await page.keyboard.press('e');
    const undo = page.getByRole('button',{name:'Undo last order'});
    await expect(undo).toBeEnabled();
    await capture(page, info.outputPath('orders.png'));
    await page.keyboard.press('x');
    await expect(undo).toHaveCount(0);
    const tackle = menu.getByRole('button',{name:/^Tackle/});
    if (info.project.use.isMobile) await tackle.tap();
    else {
        await tackle.focus();
        await page.keyboard.press('z');
    }
    const targets = page.locator('.pet-native-targets button');
    await expect(targets).toHaveCount(2);
    await expect(targets.first()).toBeFocused();
    for (const target of await targets.all()) {
        await expect(target).toBeInViewport({ratio:0.95});
        await expect(target.locator('.pact-target-hp')).toBeVisible();
    }
    await capture(page, info.outputPath('targets.png'));
    if (info.project.use.isMobile) await menu.getByRole('button',{name:'Back',exact:true}).tap();
    else await page.keyboard.press('x');
    await expect(targets).toHaveCount(0);
    const swap = menu.getByRole('button',{name:/^Switch\b/});
    await swap.click();
    await expect(targets).toHaveCount(2);
    const rewards = page.locator('.pet-native-targets .pact-reserve-xp');
    await expect(rewards).toHaveCount(2);
    await expect(rewards.first()).toContainText(/^Lv 10 → \d+ on win/);
    await expect(rewards.last()).toBeInViewport({ratio:.95});
    await capture(page, info.outputPath('reserves.png'));
    await page.keyboard.press('x');
    await expect(targets).toHaveCount(0);
    expect(actions).toEqual(['first-pact']);
});

test('the traveling lead can be inspected and changed without swapping the world pet', async ({page}, info) => {
    const { runtime, pets } = await onRoad(page);
    const field = page.locator('.journey-field > canvas');
    await expect(field).toHaveAttribute('data-companion','starter-lightning');
    await page.keyboard.press('p');
    const sheet = page.getByRole('dialog', {name:'Companions'});
    await expect(sheet.getByText('Attack', {exact:true}).first()).toBeVisible();
    await expect(sheet.getByRole('button',{name:/Practice with Tovin/})).toBeVisible();
    const experience = sheet.getByRole('meter',{name:'Journey experience'});
    await expect(experience).toHaveAttribute('aria-valuenow','230');
    await expect(experience).toHaveAttribute('aria-valuemax','600');
    await expect(sheet.locator('.pact-portrait img').first()).toBeVisible();
    await expect.poll(()=>sheet.locator('.pact-portrait img, .journey-companion-stats img')
        .evaluateAll(images=>images.filter(node=>node instanceof HTMLImageElement && node.naturalWidth>0).length)).toBe(5);
    await capture(page, info.outputPath('party.png'));
    if (info.project.name === 'chromium-desktop' || info.project.name === 'chromium-compact') {
        await sheet.getByRole('button',{name:'View in 3D'}).click();
        const greet = sheet.getByRole('button',{name:'Greet'});
        const unavailable = sheet.getByText('The 3D view is unavailable on this device.');
        await expect(greet.or(unavailable)).toBeVisible({timeout:25000});
        if (await greet.isVisible()) {
            await expect(greet).toBeInViewport({ratio:0.95});
            await expect(sheet.getByRole('button',{name:'Turn left'})).toHaveCSS('border-image-source','none');
            await sheet.getByRole('button',{name:'Turn left'}).click();
            await greet.click();
            await expect(sheet.locator('.pact-stage canvas')).toBeVisible();
            await sheet.getByRole('button',{name:'Pause',exact:true}).click();
            await expect(sheet.getByRole('button',{name:'Play',exact:true})).toBeVisible();
            await capture(page, info.outputPath('model.png'));
            await sheet.getByRole('button',{name:'Close 3D view'}).click();
        }
    }
    await sheet.getByRole('group',{name:'Traveling companions'}).getByRole('button',{name:pets[2].name}).click();
    await expect(experience).toHaveAttribute('aria-valuenow','150');
    await sheet.getByRole('button',{name:'Make lead'}).click();
    await expect(sheet.getByRole('status')).toContainText('now leads on the road');
    await page.keyboard.press('Escape');
    await expect(field).toHaveAttribute('data-companion','standard-1');
    expect(runtime.serverSave().character!.activePetId).toBe(pets[1].id);
});

test('a Treat for a party member can recover a lost reply without spending a second item', async ({page}, info) => {
    const {runtime,pets} = await onRoad(page,false,2);
    const recipient = pets[2];
    const requests: string[] = [];
    await page.route('**/api/pet/progress',async route=>{
        const body = route.request().postDataJSON();
        expect(body.petId).toBe(recipient.id);
        expect(body.itemId).toBe('pet-treat');
        expect(body.action).toBe('feed');
        expect(body.requestId).toBeTruthy();
        requests.push(body.requestId);
        const character = runtime.serverSave().character!;
        if (requests.length === 1) {
            const party = (character.pets as Pet[]).map(pet=>pet.id===recipient.id
                ? {...pet,foodXpDay:Math.floor(Date.now()/86400000),foodXpUsed:PET_FOOD_DAILY_XP} : pet);
            const stacks = stacksOf(character).map(row=>row.itemId==='pet-treat'?{...row,count:row.count-1}:row);
            runtime.commitServerCharacter({...character,pets:party,itemStacks:stacks},runtime.currentVersion()+1);
            return route.fulfill({status:503,json:{error:'No receipt'}});
        }
        return route.fulfill({json:{ok:true,pet:(character.pets as Pet[]).find(p=>p.id===recipient.id),character,_saveVersion:runtime.currentVersion()}});
    });
    await page.keyboard.press('b');
    const bag = page.getByRole('dialog',{name:'Bag'});
    await bag.getByRole('button',{name:/^Treats/}).click();
    await bag.getByLabel('Give a Treat to').selectOption(recipient.id);
    await capture(page, info.outputPath('treats.png'));
    await bag.getByRole('button',{name:/Give 1 Treat/}).click();
    await bag.getByRole('button',{name:'Check Treat'}).click();
    await expect(bag.getByRole('status')).toContainText(recipient.name+' ate a Treat and gained '+PET_FOOD_XP['pet-treat']+' real-world XP.');
    await expect(bag.getByRole('button',{name:/Food XP resets/})).toBeDisabled();
    await expect(bag).toContainText('In bag 1 /');
    expect(requests).toHaveLength(2);
    expect(requests[0]).toBe(requests[1]);
});

test('controller starts the menu, browses and cancels, then takes a single step', async ({page}, info) => {
    test.skip(info.project.name !== 'chromium-desktop', 'One standard controller mapping');
    const press = await installPad(page);
    const { walked, start } = await onRoad(page);
    await expect(page.locator('html')).toHaveAttribute('data-gamepad-connected','true');
    await press(9);
    await expect(page.getByRole('button',{name:/^Party/})).toBeFocused();
    await press(13);
    await expect(page.getByRole('dialog').getByRole('button',{name:/^Bag/})).toBeFocused();
    await press(0);
    await expect(page.getByRole('dialog',{name:'Bag'})).toBeVisible();
    await press(1);
    await expect(page.getByRole('dialog',{name:'Menu'})).toBeVisible();
    await press(1);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(walked).toEqual([]);
    await press(15);
    await expect.poll(() => walked).toEqual([[start.x+1,start.y]]);
});

test('field preferences persist locally, and tapping the minimap opens the atlas without walking', async ({page}, info)=>{
    const {walked}=await onRoad(page);
    await page.getByRole('button',{name:'Menu',exact:true}).click();
    await page.getByRole('button',{name:'Options',exact:true}).click();
    const options=page.getByRole('dialog',{name:'Options'});
    await options.getByRole('button',{name:/Travel speed/}).click();
    await options.getByRole('button',{name:/Walking companion/}).click();
    await options.getByRole('button',{name:/Camera/}).click();
    await capture(page, info.outputPath('options.png'));
    await page.reload({waitUntil:'domcontentloaded'});
    await waitForField(page);
    const field=page.locator('.journey-field > canvas');
    await expect(field).toHaveAttribute('data-companion','');
    await expect(page.getByRole('button',{name:'Run',exact:true})).toHaveAttribute('aria-pressed','true');
    await expect(page.getByRole('button',{name:'Show a wider view of the road'})).toBeVisible();
    const rect=await field.boundingBox();
    await field.click({position:{x:rect!.width-36,y:32}});
    await expect(page.getByRole('dialog',{name:'Atlas'})).toBeVisible();
    await page.locator('.journey-atlas-map img').evaluate(image=>(image as HTMLImageElement).decode());
    await capture(page, info.outputPath('atlas.png'));
    expect(walked).toEqual([]);
});

test('a practice win fills the XP bar and unlocks a new art for a switched-in reserve', async ({page}, info) => {
    const save = uiAuditSave();
    save.character = { ...save.character, level: 50 };
    await installUiAuditRuntime(page,save);
    await page.addInitScript(()=>localStorage.setItem('lastScreen.v1','firstPact'));
    const progress = createFirstPactProgress();
    const party = JOURNEY_LOANS.map(id=>'loan:'+id);
    const training = journeyEncounter('floodbell-handler')!;
    const route = { ...newJourney(), scene:null, party, cleared:[training.id],
        position: nearGrass({ ...newJourney(), cleared:[training.id] },'floodbell-road'),
        members:party.map((key,i)=>({key,level:4,xp:i===2 ? 240 : 0})) };
    const team = journeyTeam(route,party,{});
    const sessionId = 'training-return';
    const fight = { sessionId, party, encounter:training.id,
        arts:journeyTrainingNews(route, training, team),
        activeArts:journeyTrainingNews(route, training, team, true) };
    const won = recordJourneyResult({...route, fight},sessionId,true,undefined,[party[0],party[2]]);
    progress.journey = won;
    await page.route('**/api/first-pact/state',async request=>{
        const data = request.request().postDataJSON();
        if (data.action === 'journey-ack-result' && data.sessionId === sessionId) {
            progress.journey = {...won,lastResult:null};
        }
        if (data.action === 'journey-companions') {
            return request.fulfill({json:{companions:journeyCompanionRecords(won,{})}});
        }
        return request.fulfill({json:{ok:true,progress,journeyChoices:journeyOptions({},won)}});
    });
    await page.goto('/',{waitUntil:'domcontentloaded'});
    const report = page.getByRole('dialog',{name:'Battle result'});
    await expect(report).toBeVisible({timeout:30_000});
    const rows = report.getByRole('listitem');
    await expect(rows).toHaveCount(2);
    await expect(rows.first().getByRole('meter')).toHaveAttribute('aria-valuenow','260');
    await expect(rows.nth(1)).toContainText('Lv 4 → 5 · +3 Growth Points');
    await expect(rows.nth(1)).toContainText('Learned');
    await expect(rows.nth(1).getByRole('meter')).toHaveAttribute('aria-valuenow','100');
    const learned = rows.nth(1).locator('summary').first();
    await learned.click();
    await expect(learned.locator('..').locator('small')).toBeVisible();
    await capture(page, info.outputPath('level-up.png'));
    await report.getByRole('button',{name:'Find training'}).click();
    await waitForField(page);
    await expect(page.locator('.pact-route button').first()).toContainText('Follow route');
    await expect(report).toHaveCount(0);
    await page.keyboard.press('p');
    const partySheet = page.getByRole('dialog',{name:'Companions'});
    await partySheet.getByRole('group',{name:'Traveling companions'}).getByRole('button').nth(2).click();
    await expect(partySheet.getByRole('meter')).toHaveAttribute('aria-valuenow','100');
    await expect(partySheet.getByRole('meter')).toHaveAttribute('aria-valuemax','500');
    await expect(partySheet).toContainText(won.lastResult!.levels[0].learned![0].name);
});

test('a healer previews training without spending any points until the player saves', async ({page}, info) => {
    const save = uiAuditSave();
    const pets = ['starter-lightning','standard-3'].map((id,index) =>
        createOwnedPet(id,{origin:'wild',instanceId:'coach-'+index}));
    save.character = { ...save.character, level:50, pets };
    await installUiAuditRuntime(page,save);
    await page.addInitScript(()=>localStorage.setItem('lastScreen.v1','firstPact'));
    const progress = createFirstPactProgress();
    const party = pets.map(p=>'owned:'+p.id);
    progress.journey = { ...newJourney(), scene:null, scenes:['wake','doorstep'], party, cleared:['floodbell-handler'],
        members:party.map(key=>({key,level:6,xp:120,allocation:{power:3}})),
        position:{area:'floodbell-rest',x:4,y:5} };
    const writes:string[] = [];
    await page.route('**/api/first-pact/state', async route => {
        const request = route.request().postDataJSON();
        if (request.action === 'journey-growth') {
            const updated = allocateJourneyGrowth(progress.journey!,request.key,request.allocation,save.character);
            progress.journey = {...updated,revision:updated.revision+1};
            writes.push(request.key);
        }
        return route.fulfill({json:{ok:true,progress,journeyChoices:journeyOptions(save.character,progress.journey)}});
    });
    await page.goto('/',{waitUntil:'domcontentloaded'});
    await waitForField(page);
    await page.getByRole('button',{name:/Interact E/}).click();
    await answer(page,'Something else');
    await page.getByRole('button',{name:'Spend Growth Points'}).click();
    const training = page.getByRole('dialog',{name:'Growth'});
    const plans=training.getByRole('group',{name:'Preview a training plan'});
    const selector=training.getByRole('combobox',{name:'Companion'});
    const power=training.getByRole('spinbutton',{name:'Power'});
    const confirm=training.getByRole('button',{name:'Save training'});
    await expect(confirm).toBeDisabled();
    await expect(training.getByRole('status')).toHaveText('12 points available');
    await plans.getByRole('button',{name:'Strike'}).click();
    const attackDraft=await power.inputValue();
    expect(Number(attackDraft)).toBeGreaterThan(3);
    await selector.selectOption(party[1]);
    await expect(power).toHaveValue('3');
    await plans.getByRole('button',{name:'Swift'}).click();
    await training.getByRole('button',{name:'Undo edits'}).click();
    await expect(confirm).toBeDisabled();
    await selector.selectOption(party[0]);
    await expect(power).toHaveValue(attackDraft);
    await expect(training.getByRole('button',{name:'Add one Guard point'})).toBeDisabled();
    await training.getByRole('button',{name:'Remove one Power point'}).click();
    await training.getByRole('button',{name:'Add one Guard point'}).click();
    await expect(training.getByRole('status')).toHaveText('0 points available');
    await capture(page, info.outputPath('training.png'));
    expect(writes).toEqual([]);
    await confirm.click();
    await expect(training.getByRole('status')).toContainText('Training saved for');
    expect(writes).toEqual([party[0]]);
    expect(progress.journey.members[0].allocation?.power).toBe(Number(attackDraft)-1);
    expect(progress.journey.members[1].allocation).toEqual({power:3});
    await expect(confirm).toBeDisabled();
    const nextPet = training.getByRole('button',{name:/^Next pet, /});
    await expect(nextPet).toBeEnabled();
    await nextPet.click();
    await expect(selector).toHaveValue(party[1]);
    await expect(training.getByRole('status')).toHaveText('12 points available');
    await expect(selector).toBeFocused();
    await expect(confirm).toBeDisabled();
    expect(writes).toEqual([party[0]]);
});

test('field records remember species across a reload and mark an available trail without spending a search', async ({page},info) => {
    const { journey, walked } = await onRoad(page);
    Object.assign(journey, { sightings: {
        'standard-0':{name:'Red Fox', seen:2, bound:1, defeated:1},
        'standard-1':{name:'Snow Rabbit', seen:1, bound:0, defeated:1},
    } });
    await page.reload({waitUntil:'domcontentloaded'});
    await waitForField(page);
    await page.keyboard.press('g');
    const guide = page.getByRole('dialog',{name:'Guide'});
    await guide.locator('summary').filter({hasText:'Field records · 2 seen · 1 bound'}).click();
    const record = guide.getByRole('article');
    await expect(record).toHaveAccessibleName('Red Fox');
    await expect(record).toContainText('arts hit it harder');
    // This stand-in server sends no district pages. The guide says so and stays open.
    await expect(guide.getByText(/regional pages could not be loaded/)).toBeVisible();
    const pageTurn = guide.getByRole('button',{name:'Next species'});
    await pageTurn.click();
    await expect(record).toHaveAccessibleName('Snow Rabbit');
    await expect(record.getByText('Defeated',{exact:true})).toBeVisible();
    await pageTurn.click();
    await expect(record).toHaveAccessibleName('Red Fox');
    await guide.getByRole('combobox',{name:'Recorded species'}).selectOption('standard-1');
    await expect(record).toHaveAccessibleName('Snow Rabbit');
    await record.locator('img').evaluateAll(nodes=>Promise.all(nodes.map(node => (node as HTMLImageElement).decode())));
    await capture(page, info.outputPath('records.png'));
    await record.getByRole('button',{name:'Track on Slipway Road'}).click();
    await expect(page.locator('.pact-route')).toContainText('Snow Rabbit');
    await expect(page.getByRole('region',{name:'Wild companion encounter'})).toHaveCount(0);
    expect(walked).toEqual([]);
});

test('the training trail waits for a deliberate approach and proposes the chosen reserve for that encounter', async ({page}, info) => {
    test.skip(!['chromium-desktop','chromium-compact'].includes(info.project.name),'Check the party shortcut with keys and touch');
    test.setTimeout(120_000);
    const { pets, journey, walked, fight } = await onRoad(page);
    const party=[...journey.party];
    await page.getByRole('button', {name:'Run',exact:true}).click();
    await page.keyboard.press('p');
    const sheet=page.getByRole('dialog',{name:'Companions'});
    await sheet.getByRole('group',{name:'Traveling companions'}).getByRole('button',{name:pets[2].name}).click();
    const guide=sheet.locator('.pact-lesson');
    await guide.getByText('Training · 450 XP to Lv 7').click();
    const forecast=guide.locator('.pact-wild-forecast');
    await expect(forecast).toContainText(/Wild Lv [1-9]/);
    const promised=Number((await forecast.locator('strong').innerText()).match(/\d+/)![0]);
    const mark=guide.getByRole('button',{name:/^Track /});
    await mark.scrollIntoViewIfNeeded();
    await capture(page, info.outputPath('training-trail.png'));
    await mark.click();
    expect(walked).toEqual([]);
    const route=page.locator('.pact-route button').first();
    await expect(route).toContainText(/Follow route|Approach/);
    if ((await route.innerText()).includes('Follow route')) await route.click();
    await expect(route).toContainText('Approach',{timeout:30_000});
    await expect(page.locator('.wild-binding-intro, .pact-wild-arrival')).toHaveCount(0);
    await route.click();
    expect(await giveOrders(page)).toContain('Go, '+pets[2].name+'!');
    // The companion being trained goes in first. The road party keeps its own order.
    expect(fight().requests).toEqual([expect.objectContaining({action:'start',petId:pets[2].id})]);
    const award=page.locator('.pact-win-xp b').first();
    await expect(award).toBeVisible({timeout:45_000});
    const earned=Number((await award.innerText()).replace(',','').match(/\d+/)![0]);
    expect(earned).toBe(promised);
    await expect(page.locator('.showdown-plate.player:visible')).toContainText(pets[2].name);
    expect(journey.party).toEqual(party);
});

test('tracking a local companion prepares its screen without spending a search', async ({ page }, info) => {
    test.skip(!['chromium-desktop', 'chromium-compact', 'webkit-mobile'].includes(info.project.name));
    test.setTimeout(150_000);
    const preview = previewRootFor(smokeE2ePort());
    const manifest = JSON.parse(readFileSync(new URL(`../${preview}/.vite/manifest.json`, import.meta.url), 'utf8')) as Record<string, { file: string }>;
    const chunk = '/' + manifest['src/components/WildPetBinding.tsx'].file;
    let requests = 0;
    page.on('request', request => {
        if (new URL(request.url()).pathname === chunk) requests++;
    });
    const { journey } = await onRoad(page);
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    // Hold only the encounter code. Walking, portrait art and the search should still work.
    await page.route('**' + chunk, async route => {
        await gate;
        await route.continue();
    });
    try {
        await page.getByRole('button', { name: 'Run', exact: true }).click();
        await page.keyboard.press('g');
        const guide = page.getByRole('dialog', { name: 'Guide' });
        await expect(guide).toContainText('Wild tracks · 5 left');
        expect(requests).toBe(0);
        await guide.getByRole('button', { name: /Frost Hare/ }).first().click();
        await expect.poll(() => requests, { timeout: 30_000 }).toBe(1);
        const track = page.locator('.pact-route button').first();
        await track.click();
        await expect(track).toContainText('Approach', { timeout: 30_000 });
        expect(Object.keys(journey.wildVisit.slots)).toEqual([]);
        await track.click();
        const arrival = page.locator('.pact-wild-arrival');
        await expect(arrival).toContainText('Frost Hare');
        await expect(arrival).toContainText('Slipway Road');
        await expect(arrival).toContainText('Preparing the encounter…');
        await expect(arrival.locator('img')).toBeInViewport({ ratio: 0.95 });
        await capture(page, info.outputPath('arrival.png'));
    } finally {
        release();
    }
    expect(await giveOrders(page)).toContain('Frost Hare');
    expect(Object.keys(journey.wildVisit.slots)).toEqual(['1']);
    expect(requests).toBe(1);
});

test('a delayed 3D team stays playable and takes the field between choices', async ({ page }, info) => {
    test.skip(!['chromium-desktop', 'chromium-compact'].includes(info.project.name));
    test.setTimeout(200_000);
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const requests = new Set<string>();
    await page.route(/\/pet-models\/roster\/[^/?]+\.glb(?:\?.*)?$/, async route => {
        requests.add(new URL(route.request().url()).pathname);
        await gate;
        await route.continue();
    });
    const { session, actions } = await atFloodbellGate(page);
    const arena = page.getByTestId('pet-showdown-root');
    const stage = arena.locator('.pact-sprite-battle');
    const field = arena.locator('.showdown-scene-viewport canvas');
    const rival = stage.locator('[data-side="rival"] button').last();
    const menu = arena.locator('.pet-native-console');
    try {
        await faceTrainer(page);
        await page.getByRole('button', { name: 'Begin battle' }).click();
        await giveOrders(page);
        await expect(stage).toBeVisible({ timeout: 60_000 });
        await expect(field).toBeVisible();
        await expect(arena).toHaveAttribute('data-pact-arriving', 'true');
        expect(requests.size).toBeGreaterThan(0);
        await expect(stage.locator('.pact-cel img')).toHaveCount(4);
        await menu.getByRole('button', { name: /^Tackle/ }).click();
        await expect(rival).toHaveAttribute('aria-label', 'Choose Glacier Marten on the field');
        await expect(rival).toBeInViewport({ ratio: 0.95 });
        await checkFormation(page);
        await capture(page, info.outputPath('slow-team.png'));
        if (info.project.name === 'chromium-compact') {
            const size = page.viewportSize()!;
            await page.setViewportSize({width:320,height:568});
            await expect.poll(()=>rival.evaluate(node=>{
                const box = node.getBoundingClientRect();
                return node.contains(document.elementFromPoint(box.x+box.width/2, box.y+box.height/4));
            })).toBe(true);
            await page.setViewportSize(size);
        }
        expect(actions).toEqual(['first-pact']);
    } finally {
        release();
    }
    // The models have arrived. Finish targeting on the same formation.
    await expect(arena).not.toHaveAttribute('data-pact-arriving', 'true', { timeout: 60_000 });
    await expect(rival).toBeVisible();
    if (info.project.use.isMobile) await rival.tap();
    else await rival.click();
    await expect(menu.getByRole('button', { name: 'Undo last order' })).toBeEnabled();
    await expect(stage).toHaveCount(0);
    await expect(field).toBeVisible();
    await menu.getByRole('button', { name: /^Guard\b/ }).click();
    await expect(menu.locator('.pta-kicker')).toContainText('Round 2', { timeout: 60_000 });
    expect(session.enemy[1].hp).toBeLessThan(session.enemy[1].maxHp);
    expect(actions).toEqual(['first-pact', 'turn']);
});

test('refuge roster finds a resting partner and fills the sixth slot', async ({page},info) => {
    const save = uiAuditSave();
    const pets = ['starter-lightning','standard-3','standard-1','standard-0','standard-4'].map((id,i) =>
        createOwnedPet(id,{origin:'wild',instanceId:'party-'+i}));
    save.character = {...save.character,pets,level:50,activePetId:pets[0].id};
    await installUiAuditRuntime(page,save);
    await page.addInitScript(() => localStorage.setItem('lastScreen.v1','firstPact'));
    const progress = createFirstPactProgress();
    const party = pets.map(pet => 'owned:'+pet.id);
    const j = progress.journey = {...newJourney(),scene:null,scenes:['doorstep'],position:{area:'home-bank',x:26,y:30},
        cleared:['floodbell-habitat'],party,members:party.map(key=>({key,level:6}))};
    const journeyChoices = journeyOptions(save.character,j);
    await page.route('**/api/first-pact/state', route => route.fulfill({json:route.request().postDataJSON().action==='journey-storage'
        ? EMPTY_SANCTUARY : {ok:true,progress,journeyChoices}}));
    await page.goto('/',{waitUntil:'domcontentloaded'});
    await waitForField(page);
    await page.getByRole('button',{name:/Interact E/}).click();
    const roster = page.locator('.journey-roster-picker');
    await roster.locator('summary').click();
    await roster.getByRole('button',{name:/Resting \(1\)/}).click();
    const partner = journeyChoices.find(o=>!o.owned)!;
    await roster.getByRole('searchbox').fill(partner.name);
    await roster.getByRole('button',{name:partner.name}).click();
    await expect(roster.getByRole('button',{name:/Traveling \(6\)/})).toBeVisible();
    await roster.getByRole('searchbox').clear();
    await roster.getByRole('button',{name:/Traveling/}).click();
    await expect(roster.getByRole('button',{name:partner.name})).toHaveAttribute('aria-pressed','true');
    await capture(page,info.outputPath('roster.png'));
});
