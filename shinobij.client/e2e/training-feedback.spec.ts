import { expect, test, type Locator, type Page, type Route } from '@playwright/test';
import { AMBIGUOUS_ACTION_MESSAGE } from '../src/lib/ambiguous-action';
import { expectUiAuditBoot, installUiAuditRuntime, uiAuditSave } from './helpers/ui-audit-runtime';

async function dismissStatNotice(page: Page, notice: Locator) {
    await expect(notice.getByRole('button', { name: 'OK', exact: true })).toBeFocused();
    const keyboardState = () => page.evaluate(() => ({
        activeElement: document.activeElement?.outerHTML,
        dialogs: Array.from(document.querySelectorAll('[role="dialog"], [role="alertdialog"]')).map(node => ({
            label: node.getAttribute('aria-label'), text: node.textContent,
        })),
        bodyOverflow: getComputedStyle(document.body).overflow,
        bodyInlineStyle: document.body.getAttribute('style'),
    }));
    const before = await keyboardState();
    await page.keyboard.press('Escape');
    try {
        await expect(notice).toHaveCount(0);
    } catch (error) {
        await test.info().attach('notice-keyboard-state', {
            body: JSON.stringify({ before, after: await keyboardState() }, null, 2),
            contentType: 'application/json',
        });
        throw error;
    }
}
type Failure = 'rejected' | 'network' | 'busy' | 'malformed';
async function failTraining(route: Route, failure: Failure, error: string) {
    if (failure === 'network') return route.abort('failed');
    if (failure === 'rejected') return route.fulfill({ status: 409, json: { error } });
    if (failure === 'busy') return route.fulfill({ status: 503, json: { error: 'Could not save training. Please retry.' } });
    return route.fulfill({ status: 200, json: {} });
}

function trainingSave() {
    const save = uiAuditSave();
    save.currentSector = 0;
    save.character = { ...save.character, ryo: 10_000 };
    return save;
}

for (const failure of ['rejected', 'network', 'busy', 'malformed'] as const) {
    test(`jutsu ${failure} feedback preserves the curriculum and request identity`, async ({ page }) => {
        const save = trainingSave();
        const runtime = await installUiAuditRuntime(page, save);
        const bodies: string[] = [];
        await page.route('**/api/training/jutsu-ryo', route => {
            bodies.push(route.request().postData() ?? '');
            return failTraining(route, failure, 'not-enough-ryo');
        });
        await expectUiAuditBoot(page, runtime, 'jutsuTraining');
        await expect(page.getByRole('heading', { name: 'Jutsu Training Hall', exact: true })).toBeVisible();
        await page.evaluate(() => document.fonts.ready);
        const plan = page.locator('.jutsu-plan-card');
        const start = plan.locator('.jutsu-start-action');
        await expect(start).toBeEnabled();
        const selected = await plan.getByRole('heading').innerText();
        await start.click();
        const notice = page.locator('.jutsu-notice[role="alert"]');
        await expect(notice).toContainText('Training needs attention');
        await expect(notice).toContainText(failure === 'rejected'
            ? 'You do not have enough ryo for that lesson.'
            : AMBIGUOUS_ACTION_MESSAGE);
        await expect(start).toBeEnabled();
        await expect(plan.getByRole('heading')).toHaveText(selected, { useInnerText: true });
        await expect(page.locator('.jutsu-hall-stats')).toContainText('10,000');
        await expect(page.locator('.jutsu-notice.success')).toHaveCount(0);
        expect(bodies).toHaveLength(failure === 'network' || failure === 'busy' ? 2 : 1);
        expect(new Set(bodies).size).toBe(1);
        await expect(notice).toBeInViewport({ ratio: 1 });
        await expect(notice.getByRole('button', { name: 'Dismiss training notice' })).toBeInViewport({ ratio: 1 });
        await notice.getByRole('button', { name: 'Dismiss training notice' }).click();
        await expect(notice).toHaveCount(0);
        if (failure === 'network' || failure === 'malformed') {
            const attempts = bodies.length;
            await start.click();
            await expect(notice).toContainText(AMBIGUOUS_ACTION_MESSAGE);
            await expect(start).toBeEnabled();
            expect(bodies).toHaveLength(attempts * 2);
            expect(new Set(bodies).size).toBe(1);
            expect(JSON.parse(bodies[0]).expectedFromLevel).toEqual(expect.any(Number));
        }
    });
}

const statCases = [
    { action: 'start', failure: 'rejected' },
    { action: 'start', failure: 'busy' },
    { action: 'collect', failure: 'network' },
    { action: 'cancel', failure: 'malformed' },
] as const;
for (const { action, failure } of statCases) {
    test(`stat ${action} ${failure} feedback preserves selection or the active session`, async ({ page }) => {
        const save = trainingSave();
        if (action !== 'start') {
            save.activeTraining = {
                token: 'training-feedback-token', stat: 'strength', statGain: 3,
                label: '15 Minutes Strength', durationMs: 900_000,
                endsAt: Date.now() + (action === 'collect' ? -1_000 : 600_000),
            };
        }
        const runtime = await installUiAuditRuntime(page, save);
        const requests: Array<Record<string, unknown>> = [];
        await page.route(`**/api/training/${action === 'start' ? 'start' : 'complete'}`, route => {
            requests.push(route.request().postDataJSON() as Record<string, unknown>);
            return failTraining(route, failure, 'Not enough stamina.');
        });
        await expectUiAuditBoot(page, runtime, 'training');
        await expect(page.getByRole('heading', { name: 'Training Grounds', exact: true })).toBeVisible();
        await page.evaluate(() => document.fonts.ready);
        const speed = page.getByRole('button', { name: /^Speed/ });
        await speed.click();
        // Selecting a stat opens the timer picker. Active sessions are
        // controlled from the screen behind it, so close the picker first.
        if (action !== 'start') await page.getByRole('button', { name: 'Close', exact: true }).click();
        const control = page.getByRole('button', { name: action === 'start'
            ? /Start 15 Minutes/
            : action === 'collect' ? 'Collect training' : 'Cancel (keep prorated stats)', exact: action !== 'start' });
        await control.click();
        if (action === 'cancel') {
            const confirmation = page.getByRole('alertdialog', { name: 'Confirm', exact: true });
            await expect(confirmation).toContainText('Stamina already spent is not refunded.');
            expect(requests).toHaveLength(0);
            await confirmation.getByRole('button', { name: 'Confirm', exact: true }).click();
        }
        const notice = page.getByRole('alertdialog', { name: 'Notice', exact: true });
        await expect(notice).toContainText(failure === 'rejected' ? 'Not enough stamina.' : AMBIGUOUS_ACTION_MESSAGE);
        expect(requests).toHaveLength(1);
        if (action === 'start') expect(requests[0].stat).toBe('speed');
        else expect(requests[0].token).toBe('training-feedback-token');
        if (action === 'cancel') expect(requests[0].cancel).toBe(true);
        await dismissStatNotice(page, notice);
        await expect(control).toBeEnabled();
        if (action === 'start') await page.getByRole('button', { name: 'Close', exact: true }).click();
        await expect(speed).toHaveAttribute('aria-pressed', 'true');
        await expect(page.locator('.training-feedback')).toHaveCount(0);
        if (action !== 'start') await expect(page.locator('.training-screen .summary-box')).toContainText('15 Minutes Strength');
    });
}

// The server stores a player's writes in order, but their replies can land in
// any order. A collection whose reply carries an older version than the save the
// client already holds is refused as stale, yet the server stored it. This case
// used to fake a "granted" reply the server had never stored and expect "Action
// unconfirmed" with the session still active. Now the collection is confirmed,
// and the stored-save read-back clears the session (the screen deliberately
// does not set it itself: its setter forces an immediate save).
for (const screen of ['training', 'jutsuTraining'] as const) {
    test(`${screen} settlement whose reply arrives after a newer save is confirmed`, async ({ page }) => {
        const save = trainingSave();
        if (screen === 'training') {
            save.activeTraining = {
                token: 'stale-training-token', stat: 'strength', statGain: 3,
                label: '15 Minutes Strength', durationMs: 900_000, endsAt: Date.now() - 1_000,
            };
        } else {
            save.activeJutsuTraining = {
                serverToken: 'stale-jutsu-token', jutsuId: 'starter-universal-flicker', label: 'Flicker',
                fromLevel: 1, toLevel: 2, ryoCost: 3_000, startedAt: Date.now() - 901_000,
                endsAt: Date.now() - 1_000, autoClaim: false,
            };
        }
        const runtime = await installUiAuditRuntime(page, save);
        runtime.commitServerCharacter(save.character!, 40);
        let calls = 0;
        await page.route(`**/api/training/${screen === 'training' ? 'complete' : 'jutsu-ryo'}`, route => {
            calls++;
            // Stored past the version the client holds (40), replied with an older one.
            runtime.commitServerSave({ character: save.character, activeTraining: null, activeJutsuTraining: null }, 41);
            return route.fulfill({ json: {
                granted: true, character: save.character, _saveVersion: 39,
                activeTraining: null, activeJutsuTraining: null, applied: 3, overflow: 0,
            } });
        });
        await expectUiAuditBoot(page, runtime, screen);
        const control = page.getByRole('button', { name: screen === 'training' ? 'Collect training' : 'Claim jutsu level', exact: true });
        await expect(control).toBeEnabled();
        await control.click();
        if (screen === 'training') {
            await expect(page.locator('.training-feedback')).toContainText('15 Minutes Strength complete. +3 Strength.');
        } else {
            await expect(page.locator('.jutsu-notice.success')).toContainText('Flicker reached level 2.');
        }
        await expect(page.getByText(AMBIGUOUS_ACTION_MESSAGE)).toHaveCount(0);
        // The read-back installs the server's settled (empty) session.
        await expect(control).toHaveCount(0);
        expect(calls).toBe(1);
    });
}

test('the queue quotes the following level with bonuses and protects its reservation on removal', async ({ page }) => {
    const save = trainingSave();
    const jutsuId = 'starter-universal-flicker';
    const active = {
        serverToken: 'active-flicker', jutsuId, label: 'Flicker', fromLevel: 9, toLevel: 10,
        ryoCost: 7_000, startedAt: Date.now() - 1_000, endsAt: Date.now() + 569_000,
    };
    save.activeJutsuTraining = active;
    save.character = { ...save.character, jutsuMastery: [{ jutsuId, level: 9, xp: 0 }],
        auraSphereLevel: 150, equipment: { aura: 'aura-sphere' }, inventory: ['aura-sphere'] };
    const runtime = await installUiAuditRuntime(page, save);
    const requests: Array<Record<string, unknown>> = [];
    await page.route('**/api/training/jutsu-ryo', route => {
        const request = route.request().postDataJSON();
        requests.push(request);
        if (request.action !== 'queue') return failTraining(route, 'rejected', 'lesson-changed');
        const next = { serverToken: 'queued-flicker', jutsuId, label: 'Flicker', fromLevel: 10,
            toLevel: 11, ryoCost: 8_000, durationMs: 1_710_000 };
        const stored = { activeJutsuTraining: { ...active, next }, character: { ...save.character, ryo: 2_000 } };
        runtime.commitServerSave(stored, 41);
        return route.fulfill({ json: { ok: true, _saveVersion: 41, ...stored } });
    });
    await expectUiAuditBoot(page, runtime, 'jutsuTraining');
    await page.locator('.technique-card').filter({ hasText: 'Flicker' }).first().click();
    const quote = page.locator('.jutsu-queue-empty');
    await expect(quote).toContainText('Lv 10 → 11 · 8,000 ryo · 28m 30s');
    await quote.getByRole('button', { name: 'Queue Flicker' }).click();
    const reserved = page.locator('.jutsu-queue-card');
    await expect(reserved).toContainText('8,000 ryo paid · 28m 30s');
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({ action: 'queue', jutsuId, expectedFromLevel: 10, serverToken: active.serverToken });
    await reserved.getByRole('button', { name: /Remove/ }).click();
    const confirm = page.getByRole('alertdialog', { name: 'Confirm' });
    await expect(confirm).toContainText('8,000 ryo');
    await confirm.getByRole('button', { name: 'Confirm', exact: true }).click();
    await expect(page.locator('.jutsu-notice')).toContainText('The lesson changed');
    expect(requests).toHaveLength(2);
    expect(requests[1]).toMatchObject({ action: 'cancel-queue', serverToken: active.serverToken, queuedToken: 'queued-flicker' });
    await expect(reserved).toBeVisible();
});
