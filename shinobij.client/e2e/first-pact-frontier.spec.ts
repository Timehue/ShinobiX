import { expect, test, type Route } from "@playwright/test";
import { createFirstPactProgress } from "../../shared/first-pact-contract";
import { JOURNEY_LOANS, newJourney } from "../../shared/first-pact-journey";
import { journeyArea } from "../../shared/first-pact-journey-world";
import { applyFrontierTouch, openFrontierWay } from "../../shared/first-pact-requests";
import { campStock } from "../../shared/first-pact-camp";
import { journeyOptions } from "../../api/first-pact/_journey-party";
import { PET_CATALOG } from "../../api/pet/_catalog";
import { answer, hearOut } from "./helpers/first-pact-talk";
import { installUiAuditRuntime, uiAuditSave } from "./helpers/ui-audit-runtime";

function json(route: Route, body: unknown, status = 200) {
    return route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
}
const elements = JOURNEY_LOANS.map(species => String(PET_CATALOG[species]?.element ?? ''));

test('a Backwater request is taken, carried out and paid in camp supplies', async ({ page }, info) => {
    test.skip(!['chromium-desktop', 'chromium-mobile'].includes(info.project.name), 'Journey canvas on phone and desktop');
    const save = uiAuditSave();save.character = { ...save.character, level: 50 };
    await installUiAuditRuntime(page, save);
    await page.addInitScript(() => localStorage.setItem('lastScreen.v1', 'firstPact'));
    const area = journeyArea('the-backwater')!, site = (id: string) => area.sites.find(s => s.id === id)!;
    const party = JOURNEY_LOANS.map(species => 'loan:' + species), progress = createFirstPactProgress();
    const stand = (id: string) => { const [x, y] = site(id).approach ?? site(id).tile;return { area: area.id, x, y }; };
    progress.journey = { ...newJourney(), position: stand('boy'), party, members: party.map(key => ({ key, level: 3 })), scene: null, scenes: ['wake', 'doorstep'] };
    const asked: string[] = [];
    await page.route('**/api/first-pact/state', route => {
        const body = route.request().postDataJSON(), j = progress.journey!;
        if (body.site) asked.push(body.action + ' ' + body.site);
        if (body.action === 'journey-interact' && site(body.site).obstacle) {
            // Crossing asks for a way that is already open.
            expect(j.frontier?.opened).toContain(site(body.site).key);
            progress.journey = { ...j, position: { ...site(body.site).target! }, revision: j.revision + 1 };
        } else if (body.action === 'journey-interact') {
            const next = applyFrontierTouch(j, area.id, site(body.site), elements);
            expect(next, 'the press changes the journey').not.toBe(j);
            progress.journey = { ...next, revision: j.revision + 1 };
        }
        if (body.action === 'journey-frontier-open') {
            const next = openFrontierWay(j, site(body.site), elements);
            expect(typeof next).not.toBe('string');
            if (typeof next !== 'string') progress.journey = { ...next, revision: j.revision + 1 };
        }
        return json(route, { ok: true, progress, journeyChoices: journeyOptions({}, progress.journey) });
    });
    await page.goto('/');
    const interact = page.getByRole('button', { name: /Interact E/ });
    await expect(interact).toBeVisible();
    await expect(page.locator('.journey-field > canvas').first()).toBeVisible();
    await page.waitForTimeout(1200);
    await page.screenshot({ path: info.outputPath('backwater-boy.png') });
    await interact.click();
    expect(await hearOut(page)).toContain('He took the jar with him, I think.');
    await expect(page.getByText('Request · The Frog Jar · 1 trail meal · Training for your party', { exact: true })).toBeVisible();
    await page.screenshot({ path: info.outputPath('backwater-offer.png') });
    await answer(page, 'Take this on');
    await expect.poll(() => progress.journey!.frontier?.requests).toEqual({ 'backwater-jar': 0 });

    progress.journey = { ...progress.journey!, position: stand('jar') };
    await page.reload();
    await expect(interact).toBeVisible();
    await page.waitForTimeout(1200);
    await page.screenshot({ path: info.outputPath('backwater-jar.png') });
    await interact.click();
    await answer(page, 'Take it');
    await expect.poll(() => progress.journey!.frontier?.requests).toEqual({ 'backwater-jar': 1 });

    progress.journey = { ...progress.journey!, position: stand('boy') };
    await page.reload();
    await interact.click();
    await answer(page, 'Glad to help');
    await expect.poll(() => progress.journey!.frontier?.done).toEqual(['backwater-jar']);
    expect(campStock(progress.journey!.camp).meals).toBe(1);

    const channel = area.sites.find(s => s.obstacle)!;
    progress.journey = { ...progress.journey!, position: { area: area.id, x: channel.tile[0], y: channel.tile[1] } };
    await page.reload();
    await interact.click();
    await hearOut(page);
    await page.screenshot({ path: info.outputPath('backwater-channel.png') });
    await answer(page, 'Use Gust');
    // Clearing the duckweed and stepping over is one act for the player, and two for the server.
    await expect.poll(() => progress.journey!.position).toEqual(channel.target);
    expect(progress.journey!.frontier?.opened).toEqual([channel.key]);
    expect(asked.slice(-2)).toEqual(['journey-frontier-open ' + channel.id, 'journey-interact ' + channel.id]);
    await expect(page.locator('.journey-field-reply')).toHaveText(channel.obstacle!.opened);

    progress.journey = { ...progress.journey!, position: stand('odo') };
    await page.reload();
    // A trainer who is watching the lane offers the bout in place of the plain prompt.
    await expect(page.getByRole('button', { name: 'Face Odo E' })).toBeVisible();
    await page.waitForTimeout(1200);
    await page.screenshot({ path: info.outputPath('backwater-odo.png') });

    const looks = ['wood', 'hamlet', 'shore', 'ridge', 'mine', 'ruin'].filter(look => journeyArea('zz-' + look));
    for (const [name, x, y, place = 'bellfoot-sump'] of [['sump-founder', 16, 13], ['sump-ilsa', 27, 14], ['sump-door', 4, 13],
        ...looks.map(look => ['look-' + look, 15, 11, 'zz-' + look] as const)] as const) {
        progress.journey = { ...progress.journey!, position: { area: place, x, y } };
        await page.reload();
        await expect(page.getByRole('button', { name: name === 'sump-ilsa' ? 'Face Ilsa E' : /Interact E/ })).toBeVisible();
        await page.waitForTimeout(1500);
        await page.screenshot({ path: info.outputPath(name + '.png') });
    }
});
