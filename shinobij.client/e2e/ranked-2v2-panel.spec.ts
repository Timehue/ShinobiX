import { expect, test, type Route } from '@playwright/test';
import { expectUiAuditBoot, installUiAuditRuntime, uiAuditSave } from './helpers/ui-audit-runtime';

const json = (route: Route, body: unknown) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) });

test('Ranked 2v2 discovers an incoming invite, accepts it, and queues the duo', async ({ page }, testInfo) => {
    test.setTimeout(45_000);
    // Arena District is restorable from the player's last screen but is not
    // deep-linkable by URL hash alone.
    await page.addInitScript(() => localStorage.setItem('lastScreen.v1', 'arenaDistrict'));
    const save = uiAuditSave();
    save.character = { ...save.character, level: 40, ranked2v2Rating: 1000 };
    const runtime = await installUiAuditRuntime(page, save);
    let statusPolls = 0;
    let accepted = false;
    let queued = false;
    const duo = () => ({
        id: 'r2v2-11111111111111111111111111111111',
        status: accepted ? queued ? 'queued' : 'ready' : 'forming',
        expiresAt: Date.now() + 120_000,
        members: [
            { slug: 'rival', displayName: 'Rival', rating: 1000, accepted: true },
            { slug: 'auditninja', displayName: 'AuditNinja', rating: 1000, accepted },
        ],
    });
    await page.route('**/api/pvp/ranked-2v2', route => {
        const body = route.request().postDataJSON();
        if (body.action === 'status') statusPolls += 1;
        if (body.action === 'accept') accepted = true;
        if (body.action === 'queue') queued = true;
        return json(route, {
            duo: statusPolls >= 2 || accepted ? duo() : null,
            queue: queued ? { state: 'queued', position: 1, waiting: 1, rating: 1000 } : { state: 'idle' },
            match: null,
        });
    });

    await expectUiAuditBoot(page, runtime, 'arenaDistrict');
    const panel = page.getByTestId('ranked-2v2-panel');
    await expect(panel.getByText('Rival invited you to a ranked duo.')).toBeVisible({ timeout: 12_000 });
    await panel.getByRole('button', { name: 'Accept' }).click();
    await expect(panel.getByRole('button', { name: 'Find ranked match' })).toBeEnabled();
    await panel.getByRole('button', { name: 'Find ranked match' }).click();
    await expect(panel).toContainText('Searching for a pair near 1000 Elo');
    await page.screenshot({ path: testInfo.outputPath('ranked-2v2-duo-queue.png') });
});

test('a delayed idle poll cannot erase the invitation that just succeeded', async ({ page }) => {
    await page.addInitScript(() => {
        localStorage.setItem('lastScreen.v1', 'arenaDistrict');
        // Delay delivery after the HTTP body has arrived. A network abort
        // alone cannot retract a reply the browser has already decoded.
        const decode = Response.prototype.json;
        Response.prototype.json = async function () {
            const result = await decode.call(this);
            if (this.headers.has('x-hold-status')) {
                document.documentElement.dataset.duoPoll = 'held';
                await new Promise<void>(resolve => window.addEventListener('release-duo-poll', () => resolve(), { once: true }));
                document.documentElement.dataset.duoPoll = 'released';
            }
            return result;
        };
    });
    const save = uiAuditSave();
    save.character = { ...save.character, level: 40 };
    const runtime = await installUiAuditRuntime(page, save);
    let invited = false;
    let offlinePolls = 0;
    const duo = {
        id: 'r2v2-22222222222222222222222222222222', status: 'forming', expiresAt: Date.now() + 120_000,
        members: [
            { slug: 'auditninja', displayName: 'AuditNinja', rating: 1000, accepted: true },
            { slug: 'rin', displayName: 'Rin', rating: 1000, accepted: false },
        ],
    };
    await page.route('**/api/pvp/ranked-2v2', route => {
        const action = route.request().postDataJSON().action;
        if (action === 'invite') invited = true;
        if (action === 'status' && invited) {
            // A subsequent refresh would hide a regression by restoring the duo.
            offlinePolls++;
            return route.fulfill({ status: 503, json: { error: 'Status temporarily unavailable.' } });
        }
        return route.fulfill({
            headers: invited ? {} : { 'x-hold-status': '1' },
            json: { duo: invited ? duo : null, queue: { state: 'idle' }, match: null },
        });
    });
    await expectUiAuditBoot(page, runtime, 'arenaDistrict');
    const panel = page.getByTestId('ranked-2v2-panel');
    await expect(page.locator('html')).toHaveAttribute('data-duo-poll', 'held');
    await panel.getByLabel('Invite a partner').fill('Rin');
    await panel.getByRole('button', { name: 'Invite', exact: true }).click();
    await expect(panel).toContainText('Duo with Rin');
    await page.evaluate(() => new Promise<void>(resolve => {
        window.dispatchEvent(new Event('release-duo-poll'));
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
    }));
    await expect(page.locator('html')).toHaveAttribute('data-duo-poll', 'released');
    await expect.poll(() => offlinePolls).toBeGreaterThan(0);
    expect(await panel.textContent()).toContain('Duo with Rin');
    expect(await panel.getByLabel('Invite a partner').count()).toBe(0);
});
