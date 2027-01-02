import { expect, test } from '@playwright/test';
import { expectUiAuditBoot, installUiAuditRuntime, uiAuditSave } from './helpers/ui-audit-runtime';

test('clan chat keeps a newer draft and standings recover separately from live war markers', async ({ page }) => {
    test.setTimeout(90_000);
    const save = uiAuditSave();
    const clan = 'Silver Crane';
    save.character!.clan = clan;
    const player = save.character!.name;
    const record = {
        name: clan, village: save.character!.village, level: 3, founderName: player,
        members: [{ name: player, level: save.character!.level, isFounder: true }],
        campaignPrestige: { wins: 3, losses: 1, draws: 2 },
    };
    const runtime = await installUiAuditRuntime(page, save);
    await page.route('**/api/save/clan-silvercrane*', route => route.fulfill({ json: record }));
    let ready = false;
    await page.route('**/api/clans/list*', route => route.fulfill({ json: ready ? [record] : {} }));
    await page.route('**/api/clan/war/list*', route => route.fulfill({ json: { ok: false } }));
    const note = { id: 'a', name: 'Sena', text: 'Clan practice tonight.', ts: Date.now() - 5000 };
    let read = false;
    await page.route('**/api/clan/chat/get?*', route => route.fulfill({ json: read ? { messages: [note] } : {} }));
    const posts: string[] = [];
    let release!: () => void;
    const waitForDraft = new Promise<void>(resolve => { release = resolve; });
    await page.route('**/api/clan/chat/send', async route => {
        const { text } = route.request().postDataJSON();
        posts.push(text);
        if (posts.length > 1) return route.fulfill({ json: {} });
        await waitForDraft;
        const message = { id: 'b', name: player, text, ts: Date.now() };
        return route.fulfill({ json: { ok: true, message, messages: [note, message] } });
    });
    await expectUiAuditBoot(page, runtime, 'clan');
    await page.locator('.clan-tabs').getByRole('button', { name: 'Chat', exact: true }).click();
    const panel = page.locator('.clan-chat');
    await expect(panel.getByText('Couldn’t load messages.')).toBeVisible();
    await expect(panel.getByText(/No messages yet/)).toHaveCount(0);
    read = true;
    await panel.getByRole('button', { name: 'Retry chat' }).click();
    await expect(panel.getByRole('log')).toContainText(note.text);
    const field = panel.getByRole('textbox', { name: 'Clan chat message' });
    try {
        await field.fill('Count me in.');
        await field.dispatchEvent('keydown', { key: 'Enter', isComposing: true });
        await expect(panel.getByRole('button', { name: 'Send', exact: true })).toBeEnabled();
        await field.press('Enter');
        await expect.poll(() => posts).toEqual(['Count me in.']);
        await field.fill('Meet at dusk.');
    } finally { release(); }
    await expect(panel.getByRole('log')).toContainText('Count me in.');
    await expect(panel.getByText(note.text)).toHaveCount(1);
    await expect(field).toHaveValue('Meet at dusk.');
    await field.press('Enter');
    await expect(panel.getByRole('alert')).toContainText('Could not confirm');
    await expect(field).toHaveValue('Meet at dusk.');
    expect(posts).toEqual(['Count me in.', 'Meet at dusk.']);

    await page.locator('.clan-tabs').getByRole('button', { name: 'Rankings', exact: true }).click();
    await expect(page.getByText('Clan standings could not load.')).toBeVisible();
    ready = true;
    await page.getByRole('button', { name: 'Retry rankings' }).click();
    await page.getByRole('button', { name: 'Campaign lifetime' }).click();
    await expect(page.getByText(/11 prestige · 3W/)).toBeVisible();
    await expect(page.getByText('War status unavailable.')).toBeVisible();
    await expect(page.getByText(/· AT WAR/)).toHaveCount(0);
});
