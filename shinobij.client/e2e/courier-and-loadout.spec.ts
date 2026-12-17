import { expect, test } from '@playwright/test';
import { expectUiAuditBoot, installUiAuditRuntime, uiAuditSave } from './helpers/ui-audit-runtime';

test('Courier Desk keeps previews readable and separates opening from deleting', async ({ page }, info) => {
    const runtime = await installUiAuditRuntime(page);
    const letters = [
        { with: 'Sena', lastText: 'Our scouts just returned from the ridge.', unread: 2, lastTs: Date.now() - 120_000 },
        { with: 'Kiri', lastText: 'I left a scroll at the training hall. Meet me there when you have finished your daily practice.', unread: 0, lastTs: Date.now() - 3_600_000 },
        { with: 'Mio', lastText: 'See you at the village gate!', unread: 0, lastTs: Date.now() - 15_600_000 },
    ];
    await page.route('**/api/messages', route => route.fulfill({ json: letters }));
    await page.route('**/api/messages?with=*', route => route.fulfill({ json: [
        { from: 'Sena', text: letters[0].lastText, ts: letters[0].lastTs },
    ] }));
    await expectUiAuditBoot(page, runtime, 'messages');
    const desk = page.locator('.courier-desk');
    await expect(desk.locator('.courier-open')).toHaveCount(3);
    await expect(desk.locator('.courier-open').first()).toContainText('2 unread');
    const errors = await desk.locator('.courier-row button').evaluateAll(nodes => nodes.filter(el => {
        const rect = el.getBoundingClientRect();
        return getComputedStyle(el).borderImageSource !== 'none' || rect.height < 44 || rect.width < 44;
    }).length);
    expect(errors).toBe(0);
    expect(await desk.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await page.evaluate(() => document.fonts.ready);
    await desk.screenshot({ path: info.outputPath('mail.png') });
    await desk.getByRole('button', { name: /Sena Our scouts/ }).click();
    await expect(desk.getByRole('textbox', { name: 'Reply to Sena' })).toBeVisible();
    await expect(desk.locator('.courier-log')).toContainText(letters[0].lastText);
    await desk.getByRole('button', { name: '← Inbox' }).click();
    await desk.getByRole('button', { name: 'Delete conversation with Sena' }).click();
    await expect(page.getByText('Delete conversation', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(desk.locator('.courier-open')).toHaveCount(3);
});

test('Learned jutsu keep their seal, level, text and quick equip target in both views', async ({ page }, info) => {
    const save = uiAuditSave();
    const moves = ['Blitz', 'Ambush'].map(name => ({
        id: 'published-' + name.toLowerCase(), name, type: 'Any', element: 'None', target: 'OPPONENT',
        method: 'SINGLE', range: 4, ap: 60, effectPower: 40, tags: [], image: '/api/img?id=jutsu:old-art',
    }));
    save.creatorJutsus = moves;
    const ids = [...moves.map(j => j.id), 'starter-nin-earth-1', 'starter-nin-earth-2',
        'ashen-eyes-blood-gaze', 'ashen-eyes-crimson-hall', 'ashen-eyes-hematoma-veil', 'ashen-eyes-vein-mirror'];
    save.character = { ...save.character, element: 'Earth', equippedJutsuIds: [ids[0],ids[4]],
        jutsuMastery: ids.map((jutsuId, index) => ({ jutsuId, xp: 0, level: 1 + index * 5 })) };
    const runtime = await installUiAuditRuntime(page, save);
    await page.route('**/jutsu/ink/starter-nin-earth-1.avif*', route => route.abort());
    await expectUiAuditBoot(page, runtime, 'profile');
    await page.locator('.profile-mobile-tabs').getByRole('button', { name: 'Jutsu', exact: true }).click();
    await page.getByRole('tab', { name: /^Learned jutsu/ }).click();
    const grid = page.locator('.jutsu-collection-grid');
    const fallback = grid.locator('.jutsu-workbench-art.is-fallback').first();
    await expect(fallback).toBeVisible();
    await expect.poll(() => fallback.evaluate(el => getComputedStyle(el).backgroundImage.includes('url('))).toBe(true);
    // Only the deliberately blocked painting should show a seal. Browsers
    // without AVIF support must load the WebP variant on their first request.
    const catalog = grid.locator('.jutsu-collection-card').filter({ hasText: 'Mud Coffin Bind' }).locator('picture img');
    await expect(catalog).toBeVisible();
    await catalog.evaluate(el => (el as HTMLImageElement).decode());
    expect(await catalog.evaluate(el => (el as HTMLImageElement).currentSrc))
        .toMatch(/\/jutsu\/ink\/starter-nin-earth-2\.avif(?:\.webp)?$/);
    await expect(grid.locator('.jutsu-workbench-art.is-fallback')).toHaveCount(1);
    for (const move of moves) {
        const picture = grid.locator('.jutsu-collection-card').filter({ hasText: move.name }).locator('img');
        await expect(picture).toHaveAttribute('src', '/jutsu/published/' + move.name.toLowerCase() + '-v1.webp');
        await picture.evaluate(el => (el as HTMLImageElement).decode());
    }
    await page.evaluate(() => document.fonts.ready);
    for (const view of ['Grid', 'List']) {
        await page.getByTitle(view + ' view', { exact: true }).click();
        await expect(grid.locator('.jutsu-quick-equip').first()).toBeVisible();
        const issues = await grid.locator('.jutsu-collection-card').evaluateAll(cards => cards.flatMap(card => {
            const button = card.querySelector('.jutsu-quick-equip')!.getBoundingClientRect();
            const text = card.querySelector('.jutsu-collection-copy')!;
            const problems: string[] = [];
            if (button.height < 44 || button.width < 44) problems.push('tap target');
            if (card.scrollWidth > card.clientWidth + 1) problems.push('overflow');
            for (const child of text.children) {
                const range = document.createRange();
                range.selectNodeContents(child);
                for (const line of Array.from(range.getClientRects())) {
                    if (line.right > button.left + 1 && line.bottom > button.top + 1 && line.top < button.bottom - 1)
                        problems.push('overlap ' + child.textContent);
                }
            }
            return problems;
        }));
        expect.soft(issues).toEqual([]);
        await page.mouse.move(0, 0);
        await grid.screenshot({ path: info.outputPath('jutsu-' + view + '.png') });
    }
    const equip = grid.locator('.jutsu-quick-equip:not(:disabled)').first();
    const count = await grid.locator('.jutsu-equipped-badge').count();
    await equip.click();
    await expect(grid.locator('.jutsu-equipped-badge')).toHaveCount(count + 1);
});
