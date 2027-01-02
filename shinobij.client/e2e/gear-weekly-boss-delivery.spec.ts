import { expect, test } from '@playwright/test';
import { expectUiAuditBoot, installUiAuditRuntime, uiAuditSave } from './helpers/ui-audit-runtime';

test.beforeEach(({ browserName }, testInfo) => {
    test.skip(browserName !== 'chromium' || !['chromium-desktop', 'chromium-mobile'].includes(testInfo.project.name), 'The delivery journey covers desktop and mobile Chromium.');
});

// The Weekly Boss pays its winners inside their saves on the server, with no reply
// to carry it. A winner who stays signed in must still see the payout: the app reads
// the public boss state, notices it was credited, adopts its own save, and the gear
// piece announces itself.
test('a weekly boss winner receives the payout live, with a pop-up for the gear piece', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    const save = uiAuditSave();
    save.currentSector = 0;
    save.character = { ...save.character, inventory: ['rustfang-kunai'], itemStacks: [], equipment: {}, tileCards: [] };
    const runtime = await installUiAuditRuntime(page, save);
    // Both notices expire after seven seconds. Observe their visible DOM
    // from launch, including when the inventory chunk is still loading.
    await page.addInitScript(() => {
        const seen = { gear: [] as string[], messages: [] as string[] };
        Object.assign(window, { weeklyNotices: seen });
        const visible = (selector: string) => Array.from(document.querySelectorAll<HTMLElement>(selector))
            .filter(node => node.getClientRects().length && getComputedStyle(node).visibility !== 'hidden')
            .map(node => node.textContent ?? '');
        const observer = new MutationObserver(() => {
            const gear = visible('.gear-drop-stack .gear-drop-toast');
            if (gear.length > seen.gear.length) seen.gear = gear;
            for (const message of visible('.game-toast-stack .game-toast')) {
                if (!seen.messages.includes(message)) seen.messages.push(message);
            }
        });
        observer.observe(document, { childList: true, subtree: true, characterData: true });
    });
    const credited = { ...save.character, inventory: ['rustfang-kunai', 'weekly-boss-core', 'cloth-hood-s2'] };
    let reads = 0;
    await page.route('**/api/weekly-boss', async route => {
        if (route.request().method() !== 'GET') { await route.fallback(); return; }
        reads += 1;
        // The server has credited the winner by the time the public state says so.
        runtime.commitServerCharacter(credited, runtime.currentVersion() + 1);
        await route.fulfill({ json: {
            boss: { weekKey: '2026-W41', spawnId: 'spawn-audit', rewardsDistributed: true, creditedPlayers: ['AuditNinja'], distributedAt: Date.now() },
            fightEnabled: true, fightDisabledReason: null,
        } });
    });
    await expectUiAuditBoot(page, runtime, 'inventory');

    await expect.poll(() => page.evaluate(() => Reflect.get(window, 'weeklyNotices'))).toEqual({
        gear: [expect.stringContaining('Mistwrap Cowl')],
        messages: expect.arrayContaining([expect.stringContaining('Your Weekly Boss rewards have arrived. Your ryo, stat points, and item totals have been refreshed.')]),
    });
    // The bag really holds both items, with no refresh.
    await expect(page.getByRole('button', { name: 'Inspect Mistwrap Cowl', exact: false })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Inspect Weekly Boss Core', exact: false })).toBeVisible();
    expect(reads).toBeGreaterThanOrEqual(1);
    expect(errors).toEqual([]);
});

for (const delivered of [false, true]) {
    test(`an expired weekly event ${delivered ? 'confirms a delivered' : 'keeps an allocated'} personal payout ${delivered ? 'receipt' : 'pending'}`, async ({ page }, info) => {
        const save = uiAuditSave();
        const runtime = await installUiAuditRuntime(page, save);
        await page.route('**/api/weekly-boss', async route => {
            if (route.request().method() !== 'GET') { await route.fallback(); return; }
            await route.fulfill({ json: {
                boss: {
                    weekKey: '2026-W41', spawnId: 'copy-audit', aiId: 'audit-weekly-guardian', bossName: 'Weekly Guardian',
                    startedAt: Date.now() - 90_000_000, expiresAt: Date.now() - 60_000,
                    hpMax: null, hpRemaining: null, healthMode: 'unlimited',
                    damageByPlayer: { admin: 8000, AuditNinja: 1200, idle: 0 }, attemptsByPlayer: {},
                    rewardsDistributed: delivered, creditedPlayers: delivered ? ['AuditNinja'] : [],
                    distributionSummary: [{ name: 'AuditNinja', damage: 1200, rank: 1, ryo: 500,
                        xp: 0, gotCore: true, gotKey: true, gotGear: true, isMvp: true }],
                }, fightEnabled: true,
            } });
        });
        await expectUiAuditBoot(page, runtime, 'centralHub');
        await page.locator('.central-card').filter({ hasText: 'World Bosses' }).click();
        await page.getByRole('navigation', { name: 'World Boss tabs' }).getByRole('button', { name: /Weekly Boss/ }).click();
        const notice = page.getByText(delivered ? '✓ Weekly reward delivery confirmed.' : 'Reward delivery pending.', { exact: true });
        await expect(notice).toBeVisible();
        const reward = notice.locator('..');
        await expect(reward).toContainText(delivered ? 'Weekly reward allocation:' : 'Scheduled reward:');
        await expect(reward).toContainText('+500 ryo');
        await expect(page.getByText('Rank #1', { exact: false }).first()).toBeVisible();
        await expect(page.getByText('MVP · core + key', { exact: true })).toBeVisible();
        await expect(page.getByText('Staff damage 8,000 · Unranked', { exact: true })).toBeVisible();
        await expect(reward).not.toContainText('+1 upgrade gear piece');
        await page.screenshot({ path: info.outputPath(delivered ? 'weekly-reward-confirmed.png' : 'weekly-reward-pending.png'), fullPage: true });
    });
}

for (const recorded of [true, false]) {
    test(recorded ? 'a saved weekly score can recover after despawn without starting another attempt'
        : 'a weekly score that missed the deadline exits without a false confirmation', async ({ page }) => {
        const { createSoloPveSession, recordSoloPveStep } = await import('../../api/solo-pve/_session');
        const { applySoloPveAction } = await import('../../api/solo-pve/_engine');
        const { damageCombatHealth } = await import('../../api/combat-core/health');
        const runId = 'weekly-finish';
        const now = Date.now();
        const save = uiAuditSave();
        const runtime = await installUiAuditRuntime(page, save);
        const boss = {
            aiId: 'summit', weekKey: 'autumn', spawnId: 'autumn-storm', bossName: 'Storm Sentinel',
            startedAt: now - 90_000, expiresAt: now + (recorded ? -5_000 : 300_000),
            attemptsByPlayer: { auditninja: 3 }, damageByPlayer: { auditninja: 612 },
            healthMode: 'unlimited', hpMax: null, hpRemaining: null,
        };
        const fighter = { name: 'AuditNinja', pos: 62, hp: 100, maxHp: 100, stamina: 100, maxStamina: 100,
            chakra: 100, maxChakra: 100, shield: 0, statuses: [], character: { level: 50, jutsu: [], pvpItems: [] } };
        const start = createSoloPveSession({
            sessionId: runId, ownerSlug: 'auditninja', now: now - 60_000, weeklyBossRoundBudget: 20,
            player: fighter, enemy: { ...fighter, name: boss.bossName, pos: 63 },
            encounter: { kind: 'weekly-boss', id: boss.weekKey, bindingId: runId, sourceId: boss.aiId,
                metadata: { weekKey: boss.weekKey, bossStartedAt: boss.startedAt } },
        });
        start.enemy = damageCombatHealth(start.enemy, 612);
        const ended = applySoloPveAction(start, { type: 'abandon' });
        const session = recordSoloPveStep(start, ended.session, 'last-move', now - 10_000);
        expect(session.terminalEvidence).toBeDefined();
        const posts: unknown[] = [];
        const errors: string[] = [];
        page.on('pageerror', error => errors.push(error.message));
        await page.route('**/api/weekly-boss**', async route => {
            const url = new URL(route.request().url());
            if (url.pathname !== '/api/weekly-boss') return route.fallback();
            if (route.request().method() === 'GET') {
                if (url.searchParams.get('recoverFight') === '1') return route.fulfill({ json: { ok: true, runId, session } });
                return route.fulfill({ json: { boss, fightEnabled: true } });
            }
            posts.push(route.request().postDataJSON());
            if (!recorded) {
                boss.expiresAt = now - 1;
                return route.fulfill({ status: 409, json: { runId, code: 'weekly-boss-score-expired', boss } });
            }
            // The first response belongs to an older attempt and must be discarded.
            return route.fulfill({ json: { ok: true, runId: posts.length === 1 ? 'old-attempt' : runId,
                dealt: posts.length === 1 ? 999 : 612, closed: true, attemptsUsed: 3, boss } });
        });

        await expectUiAuditBoot(page, runtime, 'centralHub');
        const worldBosses = page.locator('.central-card').filter({ hasText: 'World Bosses' });
        await expect(worldBosses.locator('.central-card-badge')).toHaveText(recorded ? 'Weekly ended' : 'Weekly live');
        if (recorded) await expect(worldBosses).not.toHaveClass(/is-featured/);
        else await expect(worldBosses).toHaveClass(/is-featured/);
        await worldBosses.click();
        await page.getByRole('navigation', { name: 'World Boss tabs' }).getByRole('button', { name: /Weekly Boss/ }).click();
        const row = page.locator('p').filter({ hasText: 'Your damage:' });
        await expect(row).toContainText('Rank #1');
        await expect(row).toContainText('Attempts: 3/3');
        await page.getByRole('button', { name: recorded ? 'Check for an interrupted result' : 'Check for interrupted fight' }).click();
        const result = page.getByRole('dialog', { name: recorded ? 'Damage recorded' : 'Assault ended' });
        await expect(result).toContainText(recorded ? 'You dealt 612' : 'event ended before');
        await expect(result).not.toContainText('Use your remaining attempts');
        await expect(result).not.toContainText('Retry saving');
        await result.getByRole('button', { name: 'Return to the Arena' }).click();
        await expect(row).toContainText('Attempts: 3/3');
        expect(posts).toEqual(Array(recorded ? 2 : 1).fill({ kind: 'logFight', runId }));
        expect(errors).toEqual([]);
    });
}

test('the hub follows the server hunt and its deadline without adding its own poll', async ({ page }) => {
    const runtime = await installUiAuditRuntime(page);
    await page.clock.install();
    let reads = 0;
    await page.route('**/api/weekly-boss', route => {
        reads++;
        const now = Date.now();
        return route.fulfill({ json: { boss: {
            aiId: 'ashen-dragon', weekKey: 'autumn', spawnId: 'autumn-storm',
            startedAt: now - 60_000, expiresAt: now + 30_000, damageByPlayer: {},
        } } });
    });
    await expectUiAuditBoot(page, runtime, 'centralHub');
    const card = page.locator('.central-card').filter({ hasText: 'World Bosses' });
    await expect(card).toContainText('Weekly live');
    await expect(card).toHaveClass(/is-featured/);
    const before = reads;
    await page.clock.fastForward(31_000);
    await expect(card).toContainText('Weekly ended');
    await expect(card).not.toHaveClass(/is-featured/);
    expect(reads).toBe(before);
});
