import { expect } from '@playwright/test';
import { test } from './helpers/reconnecting-request';
import { prepareAtTower } from './helpers/first-pact-traveler';
import { answer, giveOrders, talkBox } from '../e2e/helpers/first-pact-talk';
import { itemCountsById } from '../src/lib/inventory';
import type { Character } from '../src/types/character';
import { PET_FOOD_XP } from '../../shared/pet-food';
import type { ShowdownStateView } from '../../shared/pet-showdown-contract';

// The opening routes, Fen's first bout, shop, feeding and binding run through the ordinary game
// controls. Only the starting character is seeded on the isolated QA server.
test('a traveler shops, follows wild tracks, makes a pact and returns to the bowls', async ({page,request,context}, info) => {
    test.setTimeout(600_000);
    const { name, headers, state } = await prepareAtTower(page,request,context,{owned:2});
    const read = async (): Promise<Character> => {
        const reply = await request.get('/api/save/' + name,{headers});
        expect(reply.ok()).toBe(true);
        return (await reply.json()).character;
    };
    const starting = await read();
    const field = page.locator('.journey-field > canvas');
    const skip = page.getByRole('dialog').getByRole('button',{name:/^Skip(?: visual novel scene)?$/});
    const route = page.locator('.pact-route button').first();
    const menu = page.getByRole('dialog',{name:'Menu',exact:true});
    async function followGoal() {
        await page.getByRole('button',{name:'Menu',exact:true}).click();
        await menu.getByRole('button',{name:'Show route'}).click();
        await expect(route).toContainText('Follow route');
        await route.click();
    }
    await page.getByRole('button',{name:/The First Pact/}).click();
    await skip.click({timeout:60_000});
    await expect(skip).toBeHidden();
    await expect(field).toBeVisible();
    await page.getByRole('button',{name:'Run',exact:true}).click();
    await followGoal();
    await skip.click();
    await expect(skip).toBeHidden();
    await expect(page.getByRole('heading',{name:'Home Bank',exact:true})).toBeVisible();
    await route.click();
    const party = page.getByRole('dialog',{name:'Party',exact:true});
    await party.getByRole('button',{name:'Confirm companions'}).click();
    await expect(party).toBeHidden();
    const first = (await state()).party[0].slice('owned:'.length);
    await page.getByRole('button',{name:'Shop',exact:true}).click();
    const shop = page.getByRole('dialog',{name:'Shop',exact:true});
    await shop.getByRole('button',{name:/^Treats/}).click();
    await shop.getByRole('button',{name:/^Buy ×1 for/}).click();
    await expect(shop.getByRole('status')).toContainText('Packed Treats ×1');
    await shop.getByRole('button',{name:'Check bag'}).click();
    const bag = page.getByRole('dialog',{name:'Bag',exact:true});
    await expect(bag.getByLabel('Give a Treat to')).toHaveValue(first);
    await bag.getByRole('button',{name:/Give 1 Treat/}).click();
    await expect(bag.getByRole('status')).toContainText('ate a Treat');
    const fed = await read();
    expect(fed.pets?.find(p=>p.id===first)?.foodXpUsed).toBe(PET_FOOD_XP['pet-treat']);
    expect(itemCountsById(fed).get('pet-treat') ?? 0).toBe(0);
    expect(fed.ryo).toBeLessThan(starting.ryo);
    await bag.getByRole('button',{name:'Back to the road'}).click();
    // Fen is on the way. The road opens after one bout, even a lost one.
    await followGoal();
    await expect(talkBox(page)).toBeVisible({timeout:60_000});
    await answer(page,'Have a bout with Fen');
    await page.getByRole('dialog',{name:'Formation'}).getByRole('button',{name:'Begin battle'}).click();
    await giveOrders(page);
    await page.getByRole('button',{name:'Forfeit the battle',exact:true}).click({timeout:45_000});
    await page.getByRole('button',{name:'Yes, concede',exact:true}).click();
    const bout = page.getByRole('dialog',{name:'Battle result'});
    await expect(bout).toContainText('Bout finished');
    await bout.getByRole('button',{name:'Continue'}).click();
    await expect(page.getByText('Fen gave you 3 Worn Beast Seals.')).toBeVisible();
    expect(itemCountsById(await read()).get('beast-seal-worn')).toBe(3);
    expect((await state()).position.area).toBe('home-bank');
    await followGoal();
    await expect(page.getByRole('heading',{name:'Slipway Road',exact:true})).toBeVisible({timeout:60_000});
    await expect(field).toHaveAttribute('data-companion', /.+/);
    const guide = page.getByRole('dialog',{name:'Guide'});
    const entrance = page.getByRole('region',{name:'Opponent entrance'});
    async function track() {
        await page.getByRole('button',{name:'Menu',exact:true}).click();
        await menu.getByRole('button',{name:'Field guide',exact:true}).click();
        await guide.getByRole('button',{name:/wary.*Track/i}).first().click();
        await route.click();
    }
    // Linnet watches the only lane to the clearing. A loss sends the party home to try again.
    for (let tries = 0, won = false; !won; tries++) {
        expect(tries,'Linnet should fall within four bouts').toBeLessThan(4);
        if ((await state()).position.area !== 'floodbell-road') {
            await followGoal();
            await expect(page.getByRole('heading',{name:'Slipway Road',exact:true})).toBeVisible({timeout:60_000});
        }
        await track();
        await expect(entrance).toContainText('Linnet',{timeout:60_000});
        await giveOrders(page);
        await expect(async () => {
            if (await bout.isVisible()) return;
            const over = page.getByRole('button',{name:'Return to the road',exact:true});
            const pick = page.locator('.pet-native-targets button').first();
            if (await over.isVisible()) await over.click({timeout:2_000});
            else if (await pick.isVisible()) await pick.click({timeout:2_000});
            else for (const name of [/^Strike/,/^Tackle/,/^Rest/]) {
                const button = page.locator('.showdown-menu').getByRole('button',{name});
                if (!await button.isVisible() || !await button.isEnabled()) continue;
                await button.click({timeout:2_000});
                break;
            }
            expect(await bout.isVisible()).toBe(true);
        }).toPass({timeout:180_000,intervals:[1_000]});
        await bout.getByRole('button',{name:'Continue'}).click();
        await expect(bout).toBeHidden();
        won = (await state()).cleared.includes('floodbell-road-linnet');
    }
    const lead = (await state()).members.find((member: {key:string}) => member.key === 'owned:' + first);
    await track();
    await expect(route).toContainText('Approach',{timeout:60_000});
    await page.screenshot({path:info.outputPath('live-tracks.png')});
    const opening = page.waitForResponse(reply => new URL(reply.url()).pathname === '/api/pet/wild-binding'
        && reply.request().postDataJSON()?.action === 'start', {timeout:60_000});
    await route.click();
    const { state: encounter } = await (await opening).json() as { state: ShowdownStateView };
    expect(encounter.player.find(pet => !pet.benched)?.id).toBe(first);
    // The first clearing is level one or two by day, and a level higher at night.
    const wildLevel = encounter.enemy[0].level;
    expect([1,2,3]).toContain(wildLevel);
    const pays = [60,85].map(share => share*wildLevel);
    await giveOrders(page);
    const showdown = page.getByTestId('pet-showdown-root');
    const projection = showdown.locator('.pact-win-xp');
    await expect(projection).toContainText(new RegExp(`\\+(${pays.join('|')}) XP on win`),{timeout:40_000});
    const offered = await projection.textContent();
    // The shop stays open until the first order.
    await page.getByRole('dialog',{name:'Choose a Beast Seal'}).getByRole('button',{name:'Buy seals'}).click();
    const counter = page.getByRole('dialog',{name:'Beast Seal shop'});
    await counter.getByRole('button',{name:/Worn Beast Seal/}).click();
    await counter.getByRole('button',{name:/^Buy ×1 for/}).click();
    await expect(counter.getByRole('status')).toContainText('Packed Worn Beast Seal ×1');
    const stocked = await read();
    expect(stocked.ryo).toBeLessThan(fed.ryo);
    expect(itemCountsById(stocked).get('beast-seal-worn')).toBe(4);
    await counter.getByRole('button',{name:'Back to encounter'}).click();
    await expect(page.locator('.wild-binding-panel')).toContainText('4 IN PACK');
    await page.reload({waitUntil:'domcontentloaded'});
    // A reload goes straight back to the orders.
    await expect(page.locator('.wild-binding-panel')).toContainText('4 IN PACK',{timeout:60_000});
    await expect(page.getByRole('region',{name:'Opponent entrance'})).toHaveCount(0);
    const tips = page.locator('.wild-binding-tutorial');
    await tips.getByRole('button',{name:'Continue'}).click({timeout:60_000});
    await expect(tips).toContainText('Worn Beast Seal');
    await tips.getByRole('button',{name:'Continue'}).click();
    const bind = page.getByRole('button',{name:/Bind with Worn Beast Seal/});
    await expect(bind).toBeEnabled({timeout:40_000});
    await expect(showdown).toHaveAttribute('inert','');
    await expect(page.getByRole('group',{name:'Beast seals'}).getByRole('button')).toHaveCount(1);
    await page.getByRole('button',{name:'Hide seals'}).click();
    const showSeals = page.getByRole('button',{name:/Bind · best/});
    await expect(showSeals).toBeInViewport();
    await expect(showdown).not.toHaveAttribute('inert','');
    await expect(page.locator('.showdown-menu button:focus')).toHaveCount(1);
    for (const stance of [/^Guard\b/, /^Rest\b/, /^Switch\b/]) {
        await expect(showdown.getByRole('button',{name:stance})).toBeInViewport({ratio:0.95});
    }
    await expect(projection).toBeInViewport();
    const quoted=await projection.textContent();
    await page.screenshot({path:info.outputPath('live-arena.png')});
    if (info.project.use.isMobile) await showSeals.tap();
    else await page.keyboard.press('b');
    await expect(bind).toBeInViewport();
    await expect(showdown).toHaveAttribute('inert','');
    await page.screenshot({path:info.outputPath('live-binding.png')});
    // Lose only the first reply on desktop. Both calls reach the QA server.
    const attempts: { id: string; seal: string; replayed: boolean }[] = [];
    if (!info.project.use.isMobile) await page.route('**/api/pet/wild-binding', async intercept => {
        const body = intercept.request().postDataJSON();
        if (body.action !== 'capture') return intercept.continue();
        const response = await intercept.fetch();
        const { capture } = await response.json();
        attempts.push({ id: body.attemptId, seal: capture.sealId, replayed: capture.replayed });
        if (attempts.length === 1) return intercept.fulfill({status:503,json:{error:'Connection interrupted'}});
        await intercept.fulfill({response});
    });
    await bind.click();
    if (!info.project.use.isMobile) {
        const retry = page.getByRole('button',{name:'Retry same binding'});
        await expect(retry).toBeFocused({timeout:30_000});
        await expect(page.getByRole('group',{name:'Beast seals'}).getByRole('button')).toBeDisabled();
        await expect(showdown).toHaveAttribute('inert','');
        await page.keyboard.press('z');
    }
    const result = page.getByRole('dialog',{name:'Binding result'});
    await expect(result).toContainText('Bond formed',{timeout:30_000});
    if (!info.project.use.isMobile) expect(attempts).toEqual([
        { id: expect.any(String), seal: 'beast-seal-worn', replayed: false },
        { id: attempts[0].id, seal: 'beast-seal-worn', replayed: true },
    ]);
    const earned = (await state()).lastWild;
    expect(earned.gain.key).toBe('owned:' + first);
    expect(earned.gain.from).toBe(lead.level);
    expect(pays).toContain(earned.gain.gained);
    expect(offered).toContain('+'+earned.gain.gained+' XP');
    expect(quoted).toContain('+'+earned.gain.gained+' XP');
    if (earned.gain.to === lead.level) expect(earned.gain.after).toBe(lead.xp + earned.gain.gained);
    await expect(result).toContainText('+' + earned.gain.gained + ' XP');
    await expect(result.getByRole('meter',{name:'Journey experience'})).toHaveAttribute('aria-valuenow',String(earned.gain.after));
    await expect(result.getByRole('button',{name:'Continue'})).toBeInViewport({ratio:.95});
    await page.screenshot({path:info.outputPath('live-new-companion.png')});
    await expect(result.getByRole('button',{name:'Continue'})).toBeFocused();
    await page.keyboard.press('z');
    await expect(field).toBeVisible();
    await expect(page.getByRole('status').filter({hasText:'joined your roster'})).toBeVisible();
    const after = await read();
    expect(after.ryo).toBe(stocked.ryo);
    expect(after.pets).toHaveLength(3);
    expect(itemCountsById(after).get('beast-seal-worn')).toBe(3);
    expect(after.pets?.map(pet => 'owned:' + pet.id)).toContain(earned.recruit);
    await page.getByRole('button',{name:'Journal',exact:true}).click();
    const journal=page.getByRole('dialog',{name:'Journal'});
    const entry=journal.locator('summary').filter({hasText:'Last wild encounter'});
    await expect(entry).toContainText('+'+earned.gain.gained+' XP');
    await entry.click();
    await expect(journal.getByRole('meter',{name:'Journey experience'})).toHaveAttribute('aria-valuenow',String(earned.gain.after));
    await page.screenshot({path:info.outputPath('live-journal.png')});
    await journal.getByRole('button',{name:'Back to the road'}).click();
    await page.getByRole('button',{name:'Your companions'}).click();
    const travelers = page.getByRole('dialog',{name:'Companions'});
    await expect(travelers.getByRole('meter',{name:'Journey experience'})).toHaveAttribute('aria-valuenow',String(earned.gain.after));
    await page.screenshot({path:info.outputPath('live-welcome.png')});
    await travelers.getByRole('button',{name:'Add to party'}).click();
    await expect(travelers.getByRole('status')).toContainText('joined your party');
    await expect(travelers.getByRole('group',{name:'Traveling companions'}).getByRole('button')).toHaveCount(3);
    const joined = await state();
    expect(joined.party).toContain(earned.recruit);
    expect(joined.lastWild.recruit).toBeUndefined();
    expect(joined.members).toContainEqual(expect.objectContaining({key:'owned:' + first, level:earned.gain.to, xp:earned.gain.after}));
    await page.screenshot({path:info.outputPath('live-joined.png')});
    await page.getByRole('button',{name:'Find party bowls'}).click();
    await route.click();
    await expect(page.getByRole('heading',{name:'Home Bank',exact:true})).toBeVisible({timeout:60_000});
    await route.click();
    await expect(party).toBeVisible({timeout:60_000});
    await party.locator('summary').filter({hasText:'Change companions'}).click();
    await expect(party.getByRole('group',{name:'Available companions'}).getByRole('button')).toHaveCount(3);
    await page.screenshot({path:info.outputPath('live-party.png')});
});
