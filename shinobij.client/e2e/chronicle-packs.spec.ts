import { expect, test, type Locator, type Page } from '@playwright/test';
import type { CardPackOpen, CardPackType } from '../../api/card-clash/_pack';
import { packArtUrl, packTheme } from '../src/lib/card-pack-reveal';

// The fixture runs on a Vite dev server that cannot pre-bundle its dependencies.
// The first visit discovers them and Vite reloads the page once, which destroyed
// the context under a read made right after goto. Wait until the same document
// has stayed loaded through a quiet network before touching it.
async function openPackFixture(page: Page) {
    await page.goto('/e2e/fixtures/chronicle-packs.html');
    await expect(async () => {
        const loaded = await page.evaluate(() => performance.timeOrigin);
        await page.waitForLoadState('networkidle');
        expect(await page.evaluate(() => performance.timeOrigin)).toBe(loaded);
        expect(await page.evaluate(() => '__qaPackTypes' in window)).toBe(true);
    }).toPass({ timeout: 60_000 });
}

async function tearOpenPack(opening: Locator) {
    // The tear button travels with the bouncing wrapper entrance. A momentary
    // pause near its turning point can look stable to pointer actionability;
    // wait for the entrance to finish before placing the tear click.
    await opening.evaluate(async (element) => {
        await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
        await Promise.all(element.getAnimations({ subtree: true })
            .filter((animation) => Number.isFinite(animation.effect?.getComputedTiming().iterations))
            .map((animation) => animation.finished.catch(() => undefined)));
    });
    await opening.getByRole('button', { name: /Tear open/ }).click();
}

test('elemental purchase adopts the save, uses its wrapper art, and opens the existing reveal', async ({ page }) => {
    const requests: Array<{ packType: string; requestId: string }> = [];
    let fireIds: string[] = [];
    await page.route('**/api/card-clash/open-pack', async (route) => {
        const body = route.request().postDataJSON() as { packType: string; requestId: string };
        requests.push(body);
        const version = requests.length + 1;
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
            ok: true, cards: fireIds, currency: 'chroniclePoints', cost: 100,
            balance: 200 - requests.length * 100, _saveVersion: version,
            character: {
                name: 'PackGalleryQA', level: 20, starterCardsClaimed: true,
                chroniclePoints: 200 - requests.length * 100, fateShards: 30,
                tileCards: fireIds,
            },
        }) });
    });
    await openPackFixture(page);
    fireIds = await page.evaluate(() => (window as Window & { __qaFireIds: string[] }).__qaFireIds);
    expect(fireIds).toHaveLength(3);
    await expect(page.getByRole('heading', { name: 'Choose your next draw' })).toBeVisible();
    const fire = page.locator('.chronicle-pack--fire');
    await fire.scrollIntoViewIfNeeded();
    await expect.poll(() => fire.locator('img').evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
    await fire.getByRole('button', { name: /Open Fire Pack/ }).click();
    await expect(page.getByTestId('adopted-version')).toHaveText('2');
    const opening = page.getByRole('dialog', { name: 'Fire Pack opening' });
    await expect(opening).toBeVisible();
    await expect(opening).toHaveCSS('--pack-art', `url("${packArtUrl('fire')}")`);
    expect(requests).toHaveLength(1);
    expect(requests[0].packType).toBe('fire');
    expect(requests[0].requestId).toMatch(/^[A-Za-z0-9_-]{16,80}$/);
    await opening.getByRole('button', { name: /Skip/ }).click();
    await expect(opening.getByRole('button', { name: /Done/ })).toBeVisible();
    await opening.getByRole('button', { name: /Done/ }).click();
    await expect(opening).toHaveCount(0);
    await expect(page.getByLabel('Pack balances')).toContainText('100 Chronicle Points');
    await expect(page.getByLabel('Pack balances')).toContainText('3 owned cards');

    for (const art of ['random', 'water', 'earth', 'wind', 'lightning', 'elite-cardgame', 'legendary-cardgame']) {
        const response = await page.request.get(`/chronicle/packs/${art}.webp`);
        expect(response.ok(), art).toBe(true);
        expect(response.headers()['content-type'], art).toContain('image/webp');
    }
});

for (const [packType, rarity, label, cost] of [
    ['epic-five', 'epic', 'Epic Trio Pack', 21],
    ['legendary-five', 'legendary', 'Legendary Trio Pack', 60],
] as const) {
    test(`${label}: custom foil tears open and reveals all three cards`, async ({ page }, testInfo) => {
        const requests: Array<{ packType: string; requestId: string }> = [];
        let cards: string[] = [];
        await page.route('**/api/card-clash/open-pack', async (route) => {
            const body = route.request().postDataJSON();
            requests.push(body);
            await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
                ok: true, cards, currency: 'fateShards', cost, balance: 200 - cost * requests.length, _saveVersion: requests.length + 1,
                character: { name: 'PackGalleryQA', level: 20, starterCardsClaimed: true,
                    chroniclePoints: 200, fateShards: 200 - cost * requests.length, tileCards: Array(requests.length).fill(cards).flat() },
            }) });
        });
        await openPackFixture(page);
        cards = await page.evaluate((tier) => (window as Window & {
            __qaPremiumIds: Record<string, string[]>;
        }).__qaPremiumIds[tier], rarity);
        expect(cards).toHaveLength(3);
        // A three-card pack can legitimately contain three copies of one card.
        cards = Array(3).fill(cards[0]);
        const listing = page.locator(`.chronicle-pack--${packType}`);
        await listing.scrollIntoViewIfNeeded();
        await expect.poll(() => listing.locator('img').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
        await listing.screenshot({ path: testInfo.outputPath(`${packType}-gallery.png`) });
        await listing.getByRole('button', { name: `Open ${label} ${cost} Fate Shards` }).click();
        await expect(page.getByTestId('adopted-version')).toHaveText('2');
        const opening = page.getByRole('dialog', { name: `${label} opening` });
        await expect(opening).toHaveCSS('--pack-art', `url("${packArtUrl(packType)}")`);
        await expect(opening.locator('.pack-foil__ribbon')).toHaveText(`${label} · 3 cards`);
        await opening.screenshot({ path: testInfo.outputPath(`${packType}-foil.png`), animations: 'disabled' });
        await tearOpenPack(opening);
        for (let i = 0; i < 3; i++) {
            await opening.getByRole('button', { name: 'Flip the top card', exact: true }).click();
            const revealed = opening.getByRole('button', { name: /revealed — continue/ });
            await expect(revealed).toHaveCount(1);
            // Let the existing flip lockout finish before advancing.
            await expect(opening.locator('.pack-card.is-flipped')).toHaveCSS('transform', 'none');
            await revealed.click();
        }
        await expect(opening.locator('.pack-summary__card')).toHaveCount(3);
        expect(await opening.locator('.pack-summary__card .pack-card__new').count()).toBeLessThanOrEqual(1);
        await opening.screenshot({ path: testInfo.outputPath(`${packType}-summary.png`), animations: 'disabled' });
        await opening.getByRole('button', { name: `Open another · ${cost} Fate Shards` }).click();
        await expect(page.getByTestId('adopted-version')).toHaveText('3');
        await expect(opening.getByRole('button', { name: /Tear open/ })).toBeVisible();
        await opening.getByRole('button', { name: /Skip/ }).click();
        await expect(opening.locator('.pack-summary__card')).toHaveCount(3);
        await expect(opening.locator('.pack-summary__card .pack-card__new')).toHaveCount(0);
        await opening.getByRole('button', { name: /Done/ }).click();
        await expect(page.getByLabel('Pack balances')).toContainText(`${200 - cost * 2} Fate Shards`);
        await expect(page.getByLabel('Pack balances')).toContainText('6 owned cards');
        expect(requests).toHaveLength(2);
        expect(requests[0].packType).toBe(packType);
        expect(requests[1].packType).toBe(packType);
        expect(requests[1].requestId).not.toBe(requests[0].requestId);
        expect(requests[0].requestId).toMatch(/^[A-Za-z0-9_-]{16,80}$/);
    });
}

test('every pack connects its listing to the server draw, foil, duplicate summary, and saved collection', async ({ page }) => {
    let character = { name: 'PackGalleryQA', level: 20, starterCardsClaimed: true,
        chroniclePoints: 200, fateShards: 200, tileCards: [] as string[] };
    let version = 1;
    const requests: string[] = [];
    await page.route('**/api/card-clash/open-pack', async (route) => {
        const { packType } = route.request().postDataJSON();
        requests.push(packType);
        const opened = await page.evaluate(({ character, packType }) => (window as Window & {
            __qaOpenPack: (character: Record<string, unknown>, type: string) => CardPackOpen;
        }).__qaOpenPack(character, packType), { character, packType });
        if (!opened.ok) throw new Error(opened.error);
        character = { ...character, ...opened.character };
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
            ...opened, character, _saveVersion: ++version,
        }) });
    });
    await openPackFixture(page);
    const packTypes = await page.evaluate(() => (window as Window & { __qaPackTypes: CardPackType[] }).__qaPackTypes);
    // Fund the deterministic server fixture and match it to the displayed wallet.
    // Each Basic purchase is followed by a refill in the next server response.
    for (const type of packTypes) {
        const listing = page.locator(`.chronicle-pack--${type}`);
        const label = packTheme(type).label;
        await listing.scrollIntoViewIfNeeded();
        await expect.poll(() => listing.locator('img').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
        // The initial display has two Basic purchases; replenish on each settled response.
        character.chroniclePoints = 200;
        character.fateShards = 200;
        // The click can resolve before the asynchronous route increments version.
        const expectedVersion = version + 1;
        await listing.getByRole('button', { name: new RegExp(`^Open ${label}`) }).click();
        const opening = page.getByRole('dialog', { name: `${label} opening` });
        await expect(page.getByTestId('adopted-version')).toHaveText(String(expectedVersion));
        await expect(opening).toHaveCSS('--pack-art', `url("${packArtUrl(type)}")`);
        const count = type === 'epic' || type === 'legendary' ? 1 : 3;
        await expect(opening.locator('.pack-foil__ribbon')).toHaveText(`${label} · ${count} ${count === 1 ? 'card' : 'cards'}`);
        await tearOpenPack(opening);
        await expect(opening.getByRole('button', { name: 'Flip the top card', exact: true })).toBeVisible();
        await opening.getByRole('button', { name: /Skip/ }).click();
        await expect(opening.locator('.pack-summary__card')).toHaveCount(count);
        await expect(opening.locator('.pack-card__missing')).toHaveCount(0);
        await opening.getByRole('button', { name: /Done/ }).click();
        await expect(page.getByLabel('Pack balances')).toContainText(`${character.tileCards.length} owned cards`);
    }
    expect(packTypes).toHaveLength(12);
    expect(requests).toEqual(packTypes);
});
