import { expect, test } from '@playwright/test';
import { expectUiAuditBoot, installUiAuditRuntime, uiAuditSave } from './helpers/ui-audit-runtime';

test('controller can enter Card Clash from the live Dojo Circuit without touch input', async ({ page }) => {
    const now = Date.now();
    let startBody: Record<string, unknown> | null = null;
    const save = uiAuditSave();
    save.character = { ...save.character, starterCardsClaimed: true };
    const runtime = await installUiAuditRuntime(page, save);
    await page.addInitScript(() => {
        const pad = {
            id: 'Standard test controller', index: 0, mapping: 'standard', connected: true, timestamp: 0,
            axes: [0, 0],
            buttons: Array.from({ length: 16 }, () => ({ pressed: false, touched: false, value: 0 })),
            releaseAfterSample: null as number | null,
        };
        Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => {
            const sampled = { ...pad, buttons: pad.buttons.map(button => ({ ...button })) };
            if (pad.releaseAfterSample !== null) {
                pad.buttons[pad.releaseAfterSample] = { pressed: false, touched: false, value: 0 };
                pad.releaseAfterSample = null;
            }
            return [sampled];
        } });
        (window as Window & { dojoTestGamepad?: typeof pad }).dojoTestGamepad = pad;
    });

    const entrant = { id: 'qa-controller', name: 'AuditNinja', village: 'Stormveil Village', joinedAt: now - 30_000, seals: [] };
    const initial = {
        enabled: true,
        event: {
            id: 'qa-live-circuit', name: 'Lantern Trials', startsAt: now - 60_000, endsAt: now + 3_600_000,
            createdAt: now - 3_600_000, featured: 'combat', entrants: [entrant],
        },
        history: [], serverNow: now, attempt: null,
    };
    await page.route('**/api/dojo-circuit/event*', async (route) => {
        if (route.request().method() === 'POST') {
            startBody = route.request().postDataJSON() as Record<string, unknown>;
            await route.fulfill({ json: { ...initial, attempt: { discipline: 'cards', openedAt: now } } });
            return;
        }
        await route.fulfill({ json: initial });
    });

    await page.setViewportSize({ width: 1280, height: 900 });
    await expectUiAuditBoot(page, runtime, 'dojoCircuit');
    await expect(page.locator('html')).toHaveAttribute('data-gamepad-connected', 'true');

    const trialCards = page.locator('.dc-trial-card');
    await expect(trialCards).toHaveCount(3);
    await trialCards.nth(0).focus();
    const press = async (index: number) => {
        await page.evaluate(async (buttonIndex) => {
            const pad = (window as Window & { dojoTestGamepad: {
                buttons: Array<{ pressed: boolean; value: number }>; releaseAfterSample: number | null;
            } }).dojoTestGamepad;
            const sampledFrames = () => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
            pad.buttons[buttonIndex] = { pressed: true, value: 1 };
            // Release after one controller sample. Two slow WebKit RAF frames
            // can exceed the real D-pad repeat delay and step two cards.
            pad.releaseAfterSample = buttonIndex;
            await sampledFrames();
            pad.buttons[buttonIndex] = { pressed: false, value: 0 };
            await sampledFrames();
        }, index);
    };

    await press(15); // D-pad right: Shinobi Combat -> Card Clash.
    await expect(trialCards.nth(1)).toBeFocused();
    await press(0); // A: open the Card Clash briefing.
    const briefing = page.getByRole('region', { name: 'Card Clash briefing' });
    await expect(briefing).toBeVisible();
    const enterTrial = briefing.getByRole('button', { name: 'Enter this trial' });
    // Opening a briefing with a controller hands focus to its action and scrolls it into view.
    await expect(enterTrial).toBeFocused();
    await expect(enterTrial).toBeInViewport();
    await press(0); // A: begin the server-confirmed trial.

    await expect.poll(() => startBody).toMatchObject({ action: 'begin', discipline: 'cards', eventId: 'qa-live-circuit' });
    await expect(page.locator('.app-shell')).toHaveAttribute('data-screen', 'shinobiTiles');
    const tutorial = page.getByRole('dialog', { name: 'Shinobi Chronicle Showdown tutorial' });
    await expect(tutorial).toBeVisible();
    await expect(tutorial.getByRole('button', { name: 'Enter the Card Hall' })).toBeFocused();
    await press(0);
    await expect(tutorial).toHaveCount(0);
    await expect(page.getByRole('heading', { name: /Shinobi Chronicle Showdown/ })).toBeVisible();
});

test('the Circuit protects a waiting win and offers a refresh for automatic combat seals', async ({ page }) => {
    test.setTimeout(120_000);
    const now = Date.now();
    const save = uiAuditSave();
    save.character = { ...save.character, starterCardsClaimed: true };
    const runtime = await installUiAuditRuntime(page, save);
    const entrant = { id: 'audit', name: save.character.name, village: save.character.village, joinedAt: now - 30_000, seals: [] };
    const event = {
        id: 'qa-trial-recovery', name: 'Lantern Trials', startsAt: now - 60_000, endsAt: now + 3_600_000,
        createdAt: now - 3_600_000, featured: 'cards', entrants: [entrant],
    };
    const openedAt = now - 25_000;
    const proof = { matchId: 'card-result-001', startedAt: now - 20_000, finishedAt: now - 1000 };
    const card = { discipline: 'cards', openedAt, verifiedVictory: proof };
    const combat = { discipline: 'combat', openedAt: now };
    const commands: Record<string, unknown>[] = [];
    let reads = 0;
    await page.route('**/api/dojo-circuit/event*', route => {
        if (route.request().method() === 'POST') commands.push(route.request().postDataJSON());
        else reads++;
        return route.fulfill({ json: {
            enabled: true, event, history: [], serverNow: now, attempt: commands.length ? combat : card,
        } });
    });
    await expectUiAuditBoot(page, runtime, 'dojoCircuit');
    const passport = page.locator('.dc-check-in');
    await expect(passport).toContainText('victory verified');
    const leave = passport.getByRole('button', { name: 'Leave trial' });
    await leave.click();
    const dialog = page.getByRole('alertdialog', { name: 'Leave trial' });
    await expect(dialog).toContainText('lose Circuit credit');
    const cancel = dialog.getByRole('button', { name: 'Cancel' });
    await expect(cancel).toBeFocused();
    await cancel.click();
    expect(commands).toHaveLength(0);
    await leave.click();
    await dialog.getByRole('button', { name: 'Leave trial' }).click();
    await expect(passport).toContainText('automatically');
    expect(commands).toEqual([{
        action: 'leaveTrial', eventId: event.id, discipline: 'cards', expectedOpenedAt: openedAt, expectedVictoryId: proof.matchId,
    }]);
    await expect(passport.getByRole('button', { name: 'Record my victory' })).toHaveCount(0);
    const before = reads;
    await passport.getByRole('button', { name: 'Refresh passport' }).click();
    await expect.poll(() => reads).toBeGreaterThan(before);
    expect(commands).toHaveLength(1);
});
