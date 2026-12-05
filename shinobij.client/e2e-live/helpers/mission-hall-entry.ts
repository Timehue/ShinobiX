import { expect, type Page } from '@playwright/test';

export async function dismissStartupNotices(page: Page): Promise<void> {
    const controls = [
        page.getByRole('button', { name: 'Close briefing', exact: true }).last(),
        page.getByRole('dialog', { name: /^Rank up:/ }).getByRole('button', { name: 'Continue', exact: true }).last(),
        page.getByRole('button', { name: 'Got it', exact: true }).last(),
    ];
    for (let step = 0; step < 5; step += 1) {
        let dismissed = false;
        for (const control of controls) {
            if (!await control.isVisible()) continue;
            await control.click();
            dismissed = true;
            break;
        }
        if (!dismissed) return;
    }
}

/** Follow the same Mission Hall entrance a player uses after a remembered sign-in. */
export async function enterMissionHallAfterRestore(page: Page, playerName: string): Promise<void> {
    const hall = page.getByRole('heading', { name: 'Mission Hall', exact: true });
    const enterHall = page.getByRole('button', { name: 'Enter Mission Hall', exact: true });
    const continueAs = page.getByRole('button', { name: `Continue as ${playerName}`, exact: true });
    const signedIn = hall.or(enterHall).filter({ visible: true }).first();
    const ready = hall.or(enterHall).or(continueAs).filter({ visible: true }).first();

    await expect(ready).toBeVisible();
    await expect(page.locator('.restore-reconcile-overlay')).toBeHidden();
    await expect(ready).toBeVisible();
    await dismissStartupNotices(page);
    if (await continueAs.isVisible()) await continueAs.click();

    await expect(signedIn).toBeVisible();
    await dismissStartupNotices(page);
    if (await enterHall.isVisible()) await enterHall.click();
    await expect(hall).toBeVisible();
}
