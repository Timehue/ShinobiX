import { expect, test, type Page } from '@playwright/test';
import { expectUiAuditBoot, installUiAuditRuntime, uiAuditSave } from './helpers/ui-audit-runtime';
import { createSoloPveSession } from '../../api/solo-pve/_session';

async function restoreShrine(page: Page, fighting: boolean, hollowShards = 100) {
    const save = uiAuditSave();
    const token = 'gate-slate-03';
    const runId = 'hgcombat-room42';
    const nodeId = 'floor:1:tile:24';
    const activeCombat = { runId, nodeId, kind: 'elite', mode: 'pve', floor: 1 };
    const tiles = Array.from({ length: 49 }, (_, n) => ({
        kind: n === 24 ? 'elite' : 'empty', revealed: true, resolved: false,
    }));
    const run = { runToken: token, floor: 1, width: 7, height: 7, playerX: 3, playerY: 3, keys: 0,
        torch: 8, threat: 24, completed: false, seed: 42, tiles, activeCombat: fighting ? activeCombat : undefined };
    // Reload reconstructs the board from the server's entry receipt after autosave omits the tiles.
    save.character = { ...save.character, hollowGateRun: run, hollowShards,
        lastHollowGateStart: { requestId: 'gate_shrine_entry', token, at: Date.now() } };
    const runtime = await installUiAuditRuntime(page, save);
    const position = { x: 3, y: 3 };
    const manifest = { width: 7, height: 7, floor: 1, nodes: { 24: 'elite' }, spawn: position, walkable: '1'.repeat(49) };
    const state = { ...run, token, manifest, position, floorDepth: 5, seed: 'granite', augmentOffers: [], chosenAugmentId: null,
        wardSteps: 0, divinerUsed: false, secondWindArmed: false, resolvedEncounterIds: [], resolvedEventIds: [],
        visited: null, pendingAmbush: null, entryCurrencies: {} };
    await page.route('**/api/hollow-gate/resume', route => route.fulfill({ json: { ok: true, live: true, run: state } }));
    await page.route('**/api/hollow-gate/floor-seal', route => route.fulfill({ json: { ok: true, position, manifest } }));
    return { runtime, save, token, runId, nodeId, run, state };
}

test('Hollow Gate retries the original encounter after an interrupted resume and a wrong floor', async ({ page }) => {
    const { runtime, save, token, runId, nodeId } = await restoreShrine(page, true);
    const fighter = (name: string, pos: number) => ({ name, pos, hp: 1000, maxHp: 1000, chakra: 400, maxChakra: 400,
        stamina: 400, maxStamina: 400, shield: 0, statuses: [], character: { ...save.character, name, jutsu: [] } });
    const session = createSoloPveSession({
        now: Date.now(), ownerSlug: 'auditninja', sessionId: runId, player: fighter('AuditNinja', 62), enemy: fighter('Echo Warden', 33),
        encounter: { kind: 'hollow-gate', id: nodeId, bindingId: runId, sourceId: 'room-warden',
            metadata: { floor: 1, nodeId, combatKind: 'elite' } },
    });
    const starts: unknown[] = [];
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/api/solo-pve/state**', route => route.fulfill({ json: { session } }));
    await page.route('**/api/hollow-gate/combat-start', route => {
        starts.push(route.request().postDataJSON());
        if (starts.length === 1) return route.fulfill({ status: 503, json: { error: 'The shrine is busy.' } });
        const attempt = structuredClone(session);
        if (starts.length === 2) attempt.encounter.metadata = { ...attempt.encounter.metadata, floor: 2 };
        return route.fulfill({ json: { ok: true, resumed: true, combatMode: 'solo-pve', runId, session: attempt } });
    });
    await expectUiAuditBoot(page, runtime, 'hollowGateShrine');
    await expect.poll(() => starts.length).toBe(1);
    const retry = page.getByRole('button', { name: 'Retry encounter' });
    await expect(retry).toBeVisible();
    await retry.click();
    await expect.poll(() => starts.length).toBe(2);
    await expect(retry).toBeVisible();
    await retry.click();
    await expect(page.locator('.mission-arena-fight')).toBeVisible();
    await expect(page.locator('.mission-arena-fight')).toContainText('Echo Warden');
    await expect(retry).toHaveCount(0);
    expect(starts).toHaveLength(3);
    expect(starts[0]).toMatchObject({ token, nodeId, floor: 1, kind: 'elite', mode: 'pve' });
    expect(starts[1]).toEqual(starts[0]);
    expect(starts[2]).toEqual(starts[0]);
    expect(errors).toEqual([]);
});

for (const committed of [true, false]) {
    test(`Relic purchase keeps its ID across reload when the loss comes ${committed ? 'after' : 'before'} the debit`, async ({ page }) => {
        const shards = committed ? 15 : 100;
        const { runtime, save, token, state, run } = await restoreShrine(page, false, shards);
        const purchase = () => {
            state.keys++;
            runtime.commitServerCharacter({ ...save.character, hollowGateRun: { ...run, keys: state.keys },
                hollowShards: shards - 15 }, runtime.currentVersion() + 1);
        };
        const attempts: string[] = [];
        let finish!: () => void;
        const lost = new Promise<void>(resolve => { finish = resolve; });
        await page.route('**/api/hollow-gate/use-consumable', async route => {
            const order = route.request().postDataJSON();
            expect(order).toMatchObject({ token, action: 'skeleton-key', floor: 1 });
            attempts.push(order.requestId);
            if (attempts.length === 1) {
                if (committed) purchase();
                await lost;
                return route.fulfill({ status: 503, json: { error: 'Check the order.' } });
            }
            if (!committed) purchase();
            return route.fulfill({ json: { ok: true, action: order.action, requestId: order.requestId, floor: 1,
                character: runtime.serverSave().character, _saveVersion: runtime.currentVersion(), alreadyReported: committed,
                runState: { keys: 1, torch: 8, threat: 24, wardSteps: 0, divinerUsed: false, secondWindArmed: false } } });
        });
        await expectUiAuditBoot(page, runtime, 'hollowGateShrine');
        const toggle = page.locator('.hg-run-tools summary');
        const key = page.getByRole('button', { name: /Skeleton Key/ });
        await toggle.click();
        try {
            await key.click();
            await expect.poll(() => attempts.length).toBe(1);
            await expect(key).toBeDisabled();
            await expect(page.getByRole('button', { name: /Hollow Ward/ })).toBeDisabled();
        } finally {
            finish();
        }
        await expect(key).toContainText('Retry');
        await page.reload({ waitUntil: 'domcontentloaded' });
        await toggle.click();
        await expect(key).toContainText('Retry');
        if (committed) await expect(page.locator('.hg-run-tools')).toContainText('Hollow Shards: 0');
        await key.click();
        await expect(page.locator('.hg-run-tools [role="log"]')).toContainText('Skeleton Key activated.');
        await expect(page.locator('.hg-run-tools')).toContainText(`Hollow Shards: ${shards - 15}`);
        await expect(key).not.toContainText('Retry');
        expect(state.keys).toBe(1);
        if (committed) await expect(key).toBeDisabled();
        else await expect(key).toBeEnabled();
        expect(attempts).toHaveLength(2);
        expect(attempts[0]).toBeTruthy();
        expect(attempts[1]).toBe(attempts[0]);
    });
}
