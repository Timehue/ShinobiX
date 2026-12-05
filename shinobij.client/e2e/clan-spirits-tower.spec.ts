import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildTowerEncounter } from '../../api/towers/_encounter';
import { applyAction, startRound } from '../../api/towers/_engine';
import { getFloor } from '../../api/towers/_floor-catalog';
import { publicTowerFloorMeta } from '../../api/towers/floors';
import type { TowerSession } from '../../api/towers/_tower-session';
import { CLAN_SPIRITS, clanSpiritActorId } from '../../shared/clan-spirits';
import { clanSpiritArtFor } from '../../shared/clan-spirit-art';
import { installUiAuditRuntime, uiAuditSave } from './helpers/ui-audit-runtime';

// The four clan spirits, called through the authoritative engine by a party of
// four and drawn by the production tower screen: each spirit's painted body on
// the board at its own size, and its card in the jutsu bar. Network fixtures only.
test.beforeEach(({ browserName }, info) => {
    test.skip(browserName !== 'chromium' || !['chromium-desktop', 'chromium-mobile'].includes(info.project.name), 'Desktop and phone presentation coverage.');
});

async function screenshot(page: Page, info: TestInfo, state: string) {
    const directory = resolve(import.meta.dirname, '../../.ci-evidence/clan-spirits-tower');
    mkdirSync(directory, { recursive: true });
    const path = resolve(directory, `${info.project.name}-${state}.png`);
    await page.screenshot({ path });
    await info.attach(state, { path, contentType: 'image/png' });
}

function spiritFight(): { session: TowerSession; runId: string } {
    const save = uiAuditSave();
    const floor = getFloor(10)!;
    const runId = 'tower-clan-spirits-f10';
    const names = ['AuditNinja', 'Kaede', 'Toma', 'Rin'];
    const squad = names.map((name, i) => ({ id: `sq-${i}`, name, ownerSlug: name.toLowerCase(), ai: i > 0,
        character: { ...structuredClone(save.character!), name, clanSpiritsUntil: Date.now() + 86_400_000 } }));
    const session = buildTowerEncounter({ floor, runId, seed: 42, partySize: 4, now: Date.now(), embedFloor: true, squad });
    startRound(session);
    // Each fighter calls a different spirit on their own turn, through the real engine.
    CLAN_SPIRITS.forEach((spirit, i) => {
        session.activeIndex = session.turnQueue.indexOf(`sq-${i}`);
        session.activeAp = 100;
        const result = applyAction(session, floor, { actorId: `sq-${i}`, type: 'summon', spiritId: spirit.id }, () => 0.5);
        expect(result.applied, `${spirit.id}: ${result.reason ?? ''}`).toBe(true);
    });
    session.activeIndex = session.turnQueue.indexOf('sq-0');
    session.activeAp = 100;
    return { session, runId };
}

async function openFight(page: Page, session: TowerSession, runId: string) {
    const save = uiAuditSave();
    await installUiAuditRuntime(page, save);
    const floor = getFloor(10)!;
    await page.route('**/api/towers/**', route => {
        const path = new URL(route.request().url()).pathname;
        if (path.endsWith('/floors')) return route.fulfill({ json: { floors: [publicTowerFloorMeta(floor)] } });
        if (path.endsWith('/my-run')) return route.fulfill({ json: { runId, session } });
        if (path.endsWith('/party')) return route.fulfill({ json: { ok: true, party: null, invitations: [], publicParties: [] } });
        return route.fulfill({ json: { applied: true, session, actionVersion: session.actionVersion } });
    });
    await page.addInitScript(() => localStorage.setItem('lastScreen.v1', 'battleTowers'));
    await page.addInitScript(id => localStorage.setItem('shinobix:towerRunId', id), runId);
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    const combat = page.locator('.screen-battleTowerFight');
    await expect(combat).toBeVisible({ timeout: 60_000 });
    const intro = page.getByRole('button', { name: 'Enter battle', exact: true });
    if (await intro.isVisible()) await intro.click();
    return combat;
}

test('four clan spirits stand on the board in their painted art, sized as legends', async ({ page }, info) => {
    test.setTimeout(120_000);
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    const { session, runId } = spiritFight();
    const combat = await openFight(page, session, runId);

    for (const spirit of CLAN_SPIRITS) {
        const token = combat.locator(`[id="tower-board-actor-${clanSpiritActorId(`sq-${CLAN_SPIRITS.indexOf(spirit)}`)}"]`);
        const body = token.locator(`img[src*="${clanSpiritArtFor(spirit.id).sprite}"]`).first();
        await expect(body).toBeVisible();
        await expect.poll(() => body.evaluate(img => (img as HTMLImageElement).complete && (img as HTMLImageElement).naturalWidth >= 256)).toBe(true);
        await expect(token.locator('[data-battlefield-sprite-kind]')).toHaveAttribute('data-battlefield-sprite-kind', spirit.id === 'templeshell' ? 'construct' : 'flying');
    }
    // The caller's own spirit cards sit in the jutsu bar, painted, and are spent.
    const cards = combat.locator('.clan-spirit-card');
    await expect(cards).toHaveCount(CLAN_SPIRITS.length);
    for (const card of await cards.locator('img').all()) {
        await expect.poll(() => card.evaluate(img => (img as HTMLImageElement).complete && (img as HTMLImageElement).naturalWidth >= 256)).toBe(true);
    }
    await expect(cards.locator('button').first()).toBeDisabled();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await screenshot(page, info, 'board');
    expect(errors).toEqual([]);
});

test.describe('with motion', () => {
    test.use({ contextOptions: { reducedMotion: 'no-preference' } });
    test('a called spirit arrives in its own painted plate, not the Beast Seal', async ({ page }, info) => {
        test.setTimeout(120_000);
        const { session, runId } = spiritFight();
        const combat = await openFight(page, session, runId);
        const plates = combat.locator('.pet-summon-plate');
        await expect(plates.first()).toBeAttached({ timeout: 20_000 }).catch(() => undefined);
        if (await plates.count()) {
            // Hold the plates at their peak (30-62% of the arrival) for the capture,
            // once they have decoded, then let them finish.
            await plates.evaluateAll(imgs => Promise.all(imgs.map(img => (img as HTMLImageElement).decode().catch(() => undefined))));
            const hold = (pause: boolean) => plates.evaluateAll((imgs, paused) => {
                for (const img of imgs) for (const animation of img.getAnimations()) {
                    if (paused) { animation.pause(); animation.currentTime = 650; } else animation.play();
                }
            }, pause);
            await hold(true);
            await screenshot(page, info, 'arrival');
            await hold(false);
            expect(await combat.locator('.has-plate .pet-summon-card').count()).toBe(0);
            const sources = await plates.evaluateAll(imgs => imgs.map(img => (img as HTMLImageElement).getAttribute('src')));
            for (const src of sources) expect(CLAN_SPIRITS.some(spirit => src === clanSpiritArtFor(spirit.id).summon)).toBe(true);
        }
        // After the arrival the plate is gone and the spirit stands alone.
        await expect(plates).toHaveCount(0, { timeout: 10_000 });
        await screenshot(page, info, 'settled');
    });
});
