import { expect, test } from '@playwright/test';

test('a failed 3D download falls back to battery saver and survives race-desk retry', async ({ page }) => {
    await page.addInitScript(() => {
        Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => 8 });
        Object.defineProperty(navigator, 'deviceMemory', { get: () => 8 });
    });
    let blocked = 0;
    await page.route('**/RallyCanvas.tsx*', route => { blocked++; return route.abort(); });
    await page.goto('/e2e/fixtures/rally-recovery.html');
    await expect(page.getByText('Battery saver active', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Ready to race' })).toBeEnabled();
    expect(blocked).toBeGreaterThan(0);
    await page.getByRole('button', { name: 'Race desk', exact: true }).click();
    await page.getByRole('button', { name: 'Start practice' }).click();
    await expect(page.getByText('Battery saver active', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Ready to race' })).toBeEnabled();
});

test('battery saver can recover from a drawing-surface failure without refreshing', async ({ page }) => {
    await page.addInitScript(() => {
        localStorage.setItem('petRally.render.v1', 'economy');
        // Force low-end mode independent of the device running this check.
        Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => 2 });
        Object.defineProperty(navigator, 'deviceMemory', { get: () => 2 });
        const original = HTMLCanvasElement.prototype.getContext;
        let failed = false;
        HTMLCanvasElement.prototype.getContext = function (...args: Parameters<typeof original>) {
            if (args[0] === '2d' && !failed) { failed = true; return null; }
            return original.apply(this, args);
        } as typeof original;
    });
    await page.goto('/e2e/fixtures/rally-recovery.html');
    await expect(page.getByRole('alert')).toContainText('The race graphics could not load');
    await expect(page.getByRole('button', { name: 'Ready to race' })).toBeDisabled();
    await page.getByRole('button', { name: 'Race desk', exact: true }).click();
    await page.getByRole('button', { name: 'Start practice' }).click();
    await expect(page.getByRole('button', { name: 'Ready to race' })).toBeEnabled();
    await expect(page.getByRole('alert')).toHaveCount(0);
});

test("an official start uses a newer checkpoint from another device before the countdown", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('petRally.render.v1', 'economy'));
    await page.goto('/e2e/fixtures/rally-recovery.html?official=1');
    const start = page.getByRole('button', { name: 'Ready to race' });
    await expect(start).toBeEnabled();
    const race = page.locator('.rally-race');
    await expect(race.locator('.rally-progress small')).toContainText('0.0s');
    // Record the first countdown frame even if the test runner is delayed.
    await race.evaluate(root => {
        const observer = new MutationObserver(() => {
            if (!root.querySelector('.rally-countdown')) return;
            observer.disconnect();
            root.setAttribute('data-start-time', root.querySelector('.rally-progress small')!.textContent!);
        });
        observer.observe(root, { childList: true, subtree: true });
    });
    await start.click();
    await expect(race).toHaveAttribute('data-start-time', /^4\.0s/);
});

test('switching tabs pauses the countdown and race without interrupting the race desk', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('petRally.render.v1', 'economy'));
    await page.goto('/e2e/fixtures/rally-recovery.html');
    const switchTab = async (hidden: boolean) => page.evaluate(async value => {
        Object.defineProperty(document, 'hidden', { configurable: true, value });
        document.dispatchEvent(new Event('visibilitychange'));
        await new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done())));
    }, hidden);
    const start = page.getByRole('button', { name: 'Ready to race' });
    const resume = page.getByRole('button', { name: 'Continue race' });
    await expect(start).toBeEnabled();
    await switchTab(true);
    await switchTab(false);
    await expect(resume).toHaveCount(0);

    // Switch away on the first countdown frame, even when the runner is slow.
    await start.evaluate(button => {
        const observer = new MutationObserver(() => {
            if (!document.querySelector('.rally-countdown')) return;
            observer.disconnect();
            Object.defineProperty(document, 'hidden', { configurable: true, value: true });
            document.dispatchEvent(new Event('visibilitychange'));
        });
        observer.observe(document.body, { childList: true, subtree: true });
        (button as HTMLButtonElement).click();
    });
    await expect(resume).toBeEnabled();
    await switchTab(false);
    await expect(page.locator('.rally-countdown')).toBeVisible();
    await resume.click();
    const pause = page.getByRole('button', { name: 'Pause race' });
    await expect(pause).toBeEnabled();
    const progress = page.locator('.rally-progress small');
    await expect(progress).not.toContainText('0.0s');
    await switchTab(true);
    await expect(resume).toBeEnabled();
    const held = await progress.textContent();
    await switchTab(false);
    await expect(progress).toHaveText(held!);
    await resume.click();
    await expect(progress).not.toHaveText(held!);
    await pause.click();
    await page.getByRole('button', { name: 'Save & return' }).click();
    await expect(page.getByRole('button', { name: 'Start practice' })).toBeVisible();
});
