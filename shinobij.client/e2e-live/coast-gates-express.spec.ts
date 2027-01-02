import { expect } from '@playwright/test';
import { test } from './helpers/reconnecting-request';
import { openWorld, seedWorldActor } from './helpers/world-actor';
import { uiAuditSave } from '../e2e/helpers/ui-audit-runtime';
import { sectorPositionModel } from '../../api/_coast-walk-space';
import { coastLayout } from '../../shared/coast-world';
import { COAST_EXPEDITIONS } from '../../shared/coast-expeditions';
import { COAST_TRIAL_IDS, COAST_WARLORD_RUNS, isCoastWarlordRun, THRONE_OF_EXILES } from '../../shared/coast-warlord-trials';
import type { CoastExpeditionState } from '../src/lib/coast-expedition-api';

test.use({ contextOptions: { reducedMotion: 'no-preference' }, video: 'off' });

const unlocked = { v: 1, active: {}, done: {
    'shuttered-boat': { at: 1, marks: 1, opensRegion: 1, unlocks: ['boat'] },
    'crossing-war-1': { at: 3, marks: 2, opensRegion: 2, unlocks: ['contest-land'] },
    'crossing-war-2': { at: 4, marks: 2, opensRegion: 3 },
    'crossing-war-3': { at: 5, marks: 3, opensRegion: 4 },
    'crossing-war-4': { at: 12, marks: 3, opensRegion: 5 },
    'crossing-war-5': { at: 14, marks: 4, unlocks: ['last-garrison'] },
} };
const model = sectorPositionModel(101);
const gates = [...Object.values(COAST_EXPEDITIONS), ...Object.values(COAST_WARLORD_RUNS)];

// Enter from the live world as a veteran. Each gate uses a fresh local account.
// Check the actual server allowance before and after the expedition starts.
for (const [index, def] of gates.entries()) {
    test(def.name + ' · scout all three floors and start at the same gate', async ({ page, context, request }, info) => {
        const site = coastLayout(def.sector)!.sites[def.gateSite]!;
        const position = model.fallback(def.sector, site.approach)!;
        const starter = (index + Number(!!info.project.use.hasTouch)) % 2 ? 'starter-two' : 'starter-one';
        const member = await seedWorldActor(request, context, position, model.location(position), {
            questLines: unlocked,
            triggeredEvents: [...uiAuditSave().triggeredEvents as string[],
                'story-interlude-ashen-leaf-village-88', 'story-interlude-ashen-leaf-village-92'],
            character: { level: 100, starterWorldModel: starter },
        });
        const trial = isCoastWarlordRun(def.id);
        if (trial) {
            const seeded = await request.post('/_qa/coast-warlord', {
                headers: { 'x-admin-password': 'live-express-e2e-admin' },
                data: { action: 'seed', playerName: member.name, stamps: [1, 2, 3, 4, 5],
                    trials: def.id === THRONE_OF_EXILES.id ? COAST_TRIAL_IDS : [] },
            });
            expect(seeded.status(), await seeded.text()).toBe(200);
        }
        const state = async (): Promise<CoastExpeditionState> => {
            const response = await request.post('/api/coast/expedition', { headers: member.headers,
                data: { playerName: member.name, action: 'state' } });
            expect(response.status()).toBe(200);
            return response.json();
        };
        const errors: string[] = [];
        page.on('pageerror', error => errors.push(error.message));
        await openWorld(page);
        await page.getByRole('button', { name: site.verb + ': ' + site.name, exact: true }).press('Enter');
        const sheet = page.locator('.coast-site-sheet');
        const button = (name: string) => sheet.getByRole('button', { name, exact: true });
        await button('Enter ' + site.name).click();
        const field = sheet.locator('.cr-field');
        const modelOnFloor = field.locator('.stronghold-player .pose-ready');
        const titles: string[] = [];
        for (const act of [1, 2, 3]) {
            if (act > 1) await field.locator('.cr-next').click();
            await expect(field).toHaveAttribute('data-act', String(act), { timeout: 25_000 });
            await expect(field).toHaveAttribute('data-expedition', def.id);
            await expect(field.locator('.cr-ground')).toHaveAttribute('data-paint', 'ready');
            await expect(modelOnFloor).toHaveAttribute('data-actor', starter);
            await expect(field.locator('.cr-encounter')).toHaveCount(0);
            titles.push(await field.locator('.cr-place strong').innerText());
        }
        expect(new Set(titles).size).toBe(3);
        expect(await state()).toMatchObject({ runsLeft: 1, run: null });
        await button('Set out on an expedition').click();
        await expect(sheet.locator('.cr-itinerary li span')).toHaveText(
            titles.map((title, index) => 'Act ' + ['I', 'II', 'III'][index] + title),
        );
        await expect(sheet.locator('.cr-banner')).toContainText(def.champion.name);
        await button('Set out alone').click();
        await expect(field).toHaveAttribute('data-expedition', def.id);
        await expect(field).toHaveAttribute('data-act', '1');
        await expect(modelOnFloor).toHaveAttribute('data-actor', starter);
        await expect(field.locator('.cr-encounter .pose-ready').first()).toBeVisible();
        expect(await state()).toMatchObject({ runsLeft: trial ? 1 : 0,
            run: { expedition: def.id, status: 'active', fightId: null } });
        expect(errors).toEqual([]);
    });
}
