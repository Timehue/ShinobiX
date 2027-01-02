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

test('courier drafts stay with the intended recipient after a switch and damaged replies', async ({ page }) => {
    const runtime = await installUiAuditRuntime(page);
    const letters = ['Sena', 'Rill'].map(name => ({ with: name, lastText: 'Welcome home', unread: 0, lastTs: Date.now() }));
    const sent: unknown[] = [];
    await page.route('**/api/messages', route => {
        if (route.request().method() === 'GET') return route.fulfill({ json: letters });
        sent.push(route.request().postDataJSON());
        return route.fulfill({ json: { ok: true } });
    });
    await page.route('**/api/messages?with=*', route => {
        if (route.request().method() === 'DELETE') return route.fulfill({ json: {} });
        const from = new URL(route.request().url()).searchParams.get('with');
        return route.fulfill({ json: [{ from, text: 'Welcome home', ts: Date.now() }] });
    });
    await page.route('**/api/player/blocks', route => route.fulfill({
        json: route.request().method() === 'GET' ? { blocked: [] } : { ok: true, blocked: ['sena'] },
    }));
    await expectUiAuditBoot(page, runtime, 'messages');
    const desk = page.locator('.courier-desk');
    const inbox = desk.getByRole('button', { name: '← Inbox' });
    const letter = (name: string) => desk.locator('.courier-open').filter({ hasText: name });
    const compose = desk.getByRole('textbox', { name: 'Message text' });
    await compose.fill('An unsent letter');
    await letter('Sena').click();
    const reply = desk.getByRole('textbox', { name: 'Reply to Sena' });
    await expect(reply).toHaveValue('');
    await reply.fill('Private note for Sena');
    await inbox.click();
    await expect(compose).toHaveValue('An unsent letter');
    await letter('Rill').click();
    await expect(desk.getByRole('textbox', { name: 'Reply to Rill' })).toHaveValue('');
    await inbox.click();
    await letter('Sena').click();
    await expect(reply).toHaveValue('Private note for Sena');
    await desk.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(desk.getByRole('alert')).toContainText('Delivery is unconfirmed');
    await expect(reply).toHaveValue('Private note for Sena');
    expect(sent).toEqual([{ to: 'Sena', text: 'Private note for Sena', requestId: expect.any(String) }]);
    await desk.getByRole('button', { name: 'Block', exact: true }).click();
    await expect(reply).toBeDisabled();
    await expect(desk.getByRole('button', { name: 'Unblock', exact: true })).toBeVisible();
    await inbox.click();
    await desk.getByRole('button', { name: 'Delete conversation with Rill' }).click();
    await page.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(desk.getByRole('alert')).toContainText('Could not confirm deletion');
    await expect(letter('Rill')).toBeVisible();
    await expect(compose).toHaveValue('An unsent letter');
});

test('Courier retries reuse the same receipt and accept a reply arriving before confirmation', async ({ page }) => {
    const runtime = await installUiAuditRuntime(page);
    const now = Date.now();
    const lines = [{ from: 'sena', text: 'Welcome home', ts: now, requestId: undefined as string | undefined }];
    const receipts: string[] = [];
    const note = 'I reached the west gate.';
    await page.route('**/api/messages', async route => {
        if (route.request().method() === 'GET') return route.fulfill({ json: [
            { with: 'Sena', lastText: lines.at(-1)!.text, unread: 0, lastTs: lines.at(-1)!.ts },
        ] });
        const { text, requestId } = route.request().postDataJSON();
        receipts.push(requestId);
        if (receipts.length === 1) {
            // Same author and wording from another send do not confirm this one.
            return route.fulfill({ json: [...lines, { from: 'auditninja', text, ts: now + 1,
                requestId: '046ab79d-4189-4da0-958b-376aa18e98de' }] });
        }
        lines.push({ from: 'auditninja', text, ts: now + lines.length, requestId });
        if (receipts.length === 2) lines.push({ from: 'sena', text: 'I see you.', ts: now + lines.length, requestId: undefined });
        return route.fulfill({ json: lines });
    });
    await page.route('**/api/messages?with=*', route => route.fulfill({ json: lines }));
    await expectUiAuditBoot(page, runtime, 'messages');
    const desk = page.locator('.courier-desk');
    await desk.locator('.courier-open').click();
    const draft = desk.getByRole('textbox', { name: 'Reply to Sena' });
    await draft.fill(note);
    await draft.press('Enter');
    await expect.poll(() => receipts.length).toBe(1);
    await expect(draft).toBeEnabled();
    await expect(draft).toHaveValue(note, { timeout: 4000 });
    await expect(desk.getByRole('alert')).toContainText('Delivery is unconfirmed');
    await desk.getByRole('button', { name: '← Inbox' }).click();
    await desk.locator('.courier-open').click();
    await desk.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(draft).toHaveValue('');
    expect(receipts[0]).toBeTruthy();
    expect(receipts[1]).toBe(receipts[0]);
    await expect(desk.locator('.courier-line.is-mine')).toHaveCount(1);
    await expect(desk.locator('.courier-log')).toContainText('I see you.');
    await draft.fill(note);
    await draft.press('Enter');
    await expect(draft).toHaveValue('');
    await expect(desk.locator('.courier-line.is-mine')).toHaveCount(2);
    expect(receipts).toHaveLength(3);
    expect(receipts[2]).not.toBe(receipts[0]);
});
