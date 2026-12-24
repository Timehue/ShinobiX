import { expect, test } from '@playwright/test';
import { buildSoloPveAiEncounter } from '../../api/solo-pve/_ai-encounter';
import { applyPartyKnockout, applySoloPveAction } from '../../api/solo-pve/_engine';
import { STANDARD_PVE_AI_POLICY } from '../../api/solo-pve/_ai-turn-policy';
import { dungeonBossHoldLinks, resolveDungeonAiFightAuthority } from '../../api/dungeon/_ai-fight';
import { sealBossHold } from '../../api/solo-pve/_boss-hold';
import { mutateDungeonRun } from '../../api/dungeon/_run';
import { countOwned } from '../../api/craft/_forge';
import { aiStatsForLevel } from '../../api/_ai-level-curves';
import { hexNeighbors } from '../../api/combat-core/grid';
import { applyDungeonStep, freshDungeonMapRow } from '../../api/dungeon/step';
import { elementalDungeonFloor } from '../../shared/elemental-dungeon-floor';
import { expectUiAuditBoot, installUiAuditRuntime, uiAuditSave } from './helpers/ui-audit-runtime';

test.beforeEach(({ browserName }, info) => {
    test.skip(browserName !== 'chromium' || !['chromium-desktop', 'chromium-mobile'].includes(info.project.name), 'Dungeon flow coverage on desktop and phone.');
});

const cardWin = (p: 'card' | 'cardHold', proof: string) => ({ [`${p}AuthorityVersion`]: 1, [`${p}Defeated`]: true,
    [`${p}LastOutcome`]: 'player', [`${p}SettledAt`]: 1, [`${p}DefeatedAt`]: 1, [`${p}ProofId`]: proof, [`${p}LastProofId`]: proof });
const petWin = (p: 'pet' | 'petHold', proof: string) => ({ [`${p}AuthorityVersion`]: 1, [`${p}Defeated`]: true,
    [`${p}LastOutcome`]: 'win', [`${p}SettledAt`]: 1, [`${p}DefeatedAt`]: 1, [`${p}ProofId`]: proof, [`${p}LastProofId`]: proof,
    [`${p}LastPetIds`]: ['dungeon-pet'] });
const dungeonPet = { id: 'dungeon-pet', templateId: 'rare-26', name: 'Kuro', element: 'Fire', rarity: 'rare', level: 45, xp: 0,
    maxLevel: 100, hp: 420, attack: 72, defense: 58, speed: 64, jutsus: [], unlockedForPve: true, trait: 'Loyal', happiness: 88,
    origin: 'wild', generation: 0, breedingUsesMax: 8, breedingUsesRemaining: 8 };

/** An Elemental run is fought Card guardian, Beast guardian, then the boss with
 * its two Holds. `boss`: both guardians and the Card Hold are won. */
function dungeonSave(entry: 'key' | 'free', phase: 'boss' | 'complete') {
    const save = uiAuditSave();
    // Every run since the Elemental Relic Dungeons records its element (a door's, or a free find's roll).
    const run = { token: 'dungeonbehaviorrun01', entry, sector: 66, startedAt: Date.now() - 60_000,
        element: 'Fire', presentationEventId: 'relic-dungeon-fire', ...(entry === 'free' ? { exploreReceiptId: 'dungeonexplore01' } : {}),
        ...cardWin('card', 'cardproof001'), ...petWin('pet', 'petproof001'), ...cardWin('cardHold', 'cardholdproof01'),
        ...(phase === 'complete' ? { combatAuthorityVersion: 1, wardenDefeated: true, wardenProofId: 'wardenproof001',
            ...petWin('petHold', 'petholdproof001') } : {}),
    };
    save.currentSector = 66;
    save.character = { ...save.character, level: 100, storyProgress: 9, stats: aiStatsForLevel(100),
        hp: 10_000, maxHp: 10_000, pets: [dungeonPet], activePetId: dungeonPet.id, activeDungeonRun: run };
    return { save, run };
}

test('relic party entry sends the selected invitation and element only after choosing a door', async ({ page }, info) => {
    const save = uiAuditSave();
    Object.assign(save.character!, { pets: [dungeonPet], itemStacks: [{ itemId: 'dungeon-key', count: 1 }] });
    const runtime = await installUiAuditRuntime(page, save);
    const starts: unknown[] = [];
    await page.route('**/api/dungeon/step', async route => {
        const input = route.request().postDataJSON();
        if (input.op !== 'invitations') return route.fallback();
        await route.fulfill({ json: { relay: null, invitations: [{ id: 'invite', room: 'abcdef123456', host: 'Yuki', detail: 'Fire door' }] } });
    });
    await page.route('**/api/dungeon/run', async route => {
        starts.push(route.request().postDataJSON());
        await route.fulfill({ status: 409, json: { error: 'Party has closed. No key was spent.' } });
    });
    await expectUiAuditBoot(page, runtime, 'centralHub');
    await page.locator('.central-card').filter({ hasText: 'Relic Dungeons' }).click();
    await page.locator('.trail-invite summary').click();
    await page.getByRole('button', { name: 'Select party' }).click();
    await expect(page.locator('.trail-invite summary')).toContainText("Yuki's party · Fire door");
    await expect(page.locator('.trail-invite')).not.toContainText('abcdef123456');
    const fire = page.locator('.relic-command-card[data-element="fire"]');
    await expect(fire).toBeEnabled();
    expect(starts).toHaveLength(0);
    await page.screenshot({ path: info.outputPath('party-door.png') });
    await fire.click();
    await expect.poll(() => starts.length).toBe(1);
    expect(starts[0]).toMatchObject({ action: 'start', presentationEventId: 'relic-dungeon-fire', relayCode: 'abcdef123456' });
    await expect(page.locator('.app-shell')).toHaveAttribute('data-screen', 'centralHub');
});

for (const entry of ['key', 'free'] as const) {
    test(`${entry} Dungeon boss pauses into its Beast Hold duel, wins only after saved victory, and returns to its entry screen`, async ({ page }, info) => {
        const { save, run } = dungeonSave(entry, 'boss');
        const runtime = await installUiAuditRuntime(page, save);
        function savedRun() {
            const current = runtime.serverSave().character?.activeDungeonRun;
            if (!current || typeof current !== 'object' || !('token' in current) || current.token !== run.token) {
                throw new Error('Lost the active dungeon during the boss fight');
            }
            return current;
        }
        const authority = resolveDungeonAiFightAuthority({ playerName: 'auditninja', character: save.character!, dungeonRunToken: run.token });
        let session = buildSoloPveAiEncounter({ sessionId: `dungeon-ui-${entry}`, playerName: 'auditninja', save,
            profile: authority.profile, scaling: authority.scaling, admin: null, now: Date.now(),
            difficultyMode: 'AI_FIGHT', aiTurnPolicy: STANDARD_PVE_AI_POLICY,
            encounter: { kind: 'generic-ai', id: authority.opponentId, sourceId: authority.opponentId } });
        expect(authority.opponentId).toMatch(/^dungeon-fire-boss-(50|75|100)$/);
        // The Card Hold is already broken; the Beast Hold has risen at 33% and the fight waits on it.
        const [, beastHold] = dungeonBossHoldLinks(authority.bossHolds!);
        sealBossHold(session, beastHold);
        session.bossHold!.raised = true;
        if (entry === 'key') session.expedition = { link: 'trial', sharedBoss: true, damage: [100, 100, 0], lastAssist: 90,
            allies: [{ name: 'Scout', status: 'duel', health: 92, received: [70, 90, 0] }] };
        session.enemy.hp = Math.ceil(session.enemy.maxHp * 0.33);
        // The Cinder Warden holds at 1 HP while a form is pending; with all three entered, the next blow wins.
        const forms = session.bossForms!;
        forms.triggered = forms.plan.phases.map(phase => phase.id); forms.phase = forms.plan.phases.length;
        session.enemy.pos = hexNeighbors(session.player.pos)[0];
        let reportCalls = 0, abandonCalls = 0, holdDuels = 0;
        let allowReport = false;
        // The beast duel is already won on the server: the Showdown entry answers
        // `completed`, and the boss fight's next read finds the Hold broken.
        await page.route('**/api/pet/showdown', route => {
            const body = route.request().postDataJSON();
            expect(body.action).toBe('encounter');
            expect(body.encounter).toEqual({ kind: 'dungeon-seal', runToken: run.token, slot: 'hold' });
            holdDuels++;
            const character = { ...runtime.serverSave().character,
                activeDungeonRun: { ...savedRun(), ...petWin('petHold', 'petholdproof001') } };
            const version = runtime.currentVersion() + 1; runtime.commitServerCharacter(character, version);
            session = { ...session, bossHold: { ...session.bossHold!, broken: true, raised: false },
                enemy: { ...session.enemy, hp: 1 }, version: session.version + 1 };
            return route.fulfill({ json: { completed: true, character, _saveVersion: version } });
        });
        await page.route('**/api/missions/ai-fight-start', route => {
            const body = route.request().postDataJSON();
            if (body.resumeWorldFight || body.resumeAiFight) return route.fulfill({ status: 204 });
            expect(body.dungeonRunToken).toBe(run.token);
            return route.fulfill({ json: { token: 'dungeon-fight-token', sessionId: session.sessionId, session,
                opponentId: authority.opponentId, opponentName: session.enemy.name, battleKind: 'dungeon' } });
        });
        await page.route('**/api/solo-pve/state?**', route => route.fulfill({ json: { session } }));
        await page.route('**/api/solo-pve/action', route => {
            const result = applySoloPveAction(session, route.request().postDataJSON());
            expect(result.applied).toBe(true); session = { ...result.session, version: session.version + 1 };
            return route.fulfill({ json: { ...result, session } });
        });
        await page.route('**/api/missions/report-ai-fight', route => {
            expect(session.winner).toBe('player');
            reportCalls++;
            if (!allowReport) return route.fulfill({ status: 503, json: { error: 'Temporary dungeon result outage.' } });
            const character = { ...runtime.serverSave().character, hp: session.player.hp,
                activeDungeonRun: { ...savedRun(), combatAuthorityVersion: 1, wardenDefeated: true, wardenProofId: 'wardenproof001' } };
            const version = runtime.currentVersion() + 1; runtime.commitServerCharacter(character, version);
            return route.fulfill({ json: { ok: true, outcome: 'win', ryo: 0, statPoints: 0, xp: 0, character, _saveVersion: version } });
        });
        await page.route('**/api/dungeon/run', route => {
            expect(route.request().postDataJSON().action).toBe('abandon'); abandonCalls++;
            const character = { ...runtime.serverSave().character, activeDungeonRun: null };
            const version = runtime.currentVersion() + 1; runtime.commitServerCharacter(character, version);
            return route.fulfill({ json: { character, token: run.token, _saveVersion: version } });
        });
        // The floor: the player stands in the passage below a Sanctum door, and
        // the real step rules (both guardians won, so the door is open) decide each step.
        const floor = elementalDungeonFloor(run.token), door = floor.sanctumDoors[0]!;
        let row = { ...freshDungeonMapRow(run.token, floor), position: door + floor.width };
        let steps = 0;
        await page.route('**/api/dungeon/step', route => {
            const body = route.request().postDataJSON();
            expect(body.runToken).toBe(run.token);
            if (body.action !== 'resume') {
                const applied = applyDungeonStep(row, floor, body, true);
                expect(applied.ok).toBe(true); if (applied.ok) row = applied.row; steps++;
            }
            return route.fulfill({ json: { ok: true, position: row.position, visited: row.visited, sanctumOpen: true } });
        });
        await page.goto('/#/dungeon', { waitUntil: 'domcontentloaded' });
        await page.getByRole('gridcell', { name: `Walk to ${door % floor.width}, ${Math.floor(door / floor.width)}`, exact: true }).click();
        // The threshold reveals the Warden. The player chooses when to face it.
        const stage = page.locator('.cvn-root');
        const challenge = page.getByRole('button', { name: 'Enter the Sanctum', exact: true });
        await expect(challenge).toBeVisible();
        await expect(page.getByRole('gridcell', { name: 'Approach Cinder Warden' })).toBeVisible();
        await expect(page.getByRole('status').filter({ hasText: 'Cinder Warden' })).toContainText('Weak to Water');
        await expect(stage).toHaveCount(0);
        expect(steps).toBe(1);
        await challenge.click();
        await expect(stage).toBeVisible();
        while (!await challenge.isVisible()) await stage.getByRole('button', { name: 'Next', exact: true }).click();
        await challenge.click();
        // The fight opens paused on the Beast Hold: the duel prompt stands in for the board.
        const hold = page.getByRole('dialog', { name: 'The Beast Hold rises', exact: true });
        await expect(hold).toBeVisible();
        await expect(page.locator('.mission-arena-fight')).toHaveCount(0);
        await expect(stage).toHaveCount(0);
        await page.screenshot({ path: info.outputPath(`dungeon-${entry}-beast-hold.png`), fullPage: true });
        await hold.getByRole('button', { name: 'Start the beast duel', exact: true }).click();
        await page.getByRole('button', { name: 'Start pet battle', exact: true }).click();
        // The won duel re-reads the fight, the Hold is broken, and the board comes back.
        await expect(page.locator('.mission-arena-fight')).toBeVisible();
        expect(holdDuels).toBe(1);
        if (entry === 'key') {
            await page.getByRole('button', { name: 'Party · 90 damage' }).click();
            const panel = page.locator('#encounter-details');
            await expect(panel).toContainText('Scout · Breaking a Hold · 160 damage shared');
            await expect(panel).toContainText('You · Ready to share victory');
            await page.screenshot({ path: info.outputPath('party-combat.png') });
            await panel.getByRole('button', { name: 'Return to battle' }).click();
        } else await expect(page.getByText('Party status')).toHaveCount(0);
        await page.keyboard.press('Escape');
        expect(abandonCalls).toBe(0);
        if (entry === 'key') {
            // A teammate wins on our turn. The arena must discover it without a move.
            applyPartyKnockout(session, 'Scout');
            session.expedition!.victory = { finisher: 'Scout', members: ['Scout', session.player.name], finishedAt: Date.now() };
            session.version++;
        } else {
            await page.locator('.mission-arena-fight').getByRole('button', { name: /^Attack\b/ }).click();
            await page.locator('.mission-arena-fight button.hex-tile.hex-enemy.jutsu-target-tile').click();
        }
        const result = page.getByRole('dialog', { name: 'Fight won', exact: true });
        await expect(result.getByRole('button', { name: 'Retry', exact: true })).toBeVisible();
        const pending = savedRun();
        expect('wardenDefeated' in pending && pending.wardenDefeated).not.toBe(true);
        allowReport = true;
        await result.getByRole('button', { name: 'Retry', exact: true }).click();
        await expect(result).toContainText('No direct ryo or stat points were awarded');
        if (entry === 'key') {
            await expect(result.getByRole('region', { name: 'Party victory' })).toContainText('Scout landed the finishing blow.');
            await page.screenshot({ path: info.outputPath('party-victory.png') });
        } else await expect(result.getByText('Party victory')).toHaveCount(0);
        expect(reportCalls).toBeGreaterThan(1);
        await result.getByRole('button', { name: 'Continue', exact: true }).click();
        await expect(page.locator('.mission-arena-fight')).toHaveCount(0);
        // Every room and both Holds are won: the reward waits to be claimed.
        const claim = page.getByRole('button', { name: 'Claim dungeon reward', exact: true });
        await expect(claim).toBeVisible();
        await page.reload({ waitUntil: 'domcontentloaded' });
        await expect(claim).toBeVisible();
        await expect(page.getByText('broke both Holds')).toBeVisible();
        await page.screenshot({ path: info.outputPath(`dungeon-${entry}-complete.png`), fullPage: true });
        await page.getByRole('button', { name: 'Abandon dungeon', exact: true }).click();
        await expect(page.locator('.app-shell')).toHaveAttribute('data-screen', entry === 'key' ? 'centralHub' : 'worldMap');
        expect(abandonCalls).toBe(1);
        expect(runtime.serverSave().character?.activeDungeonRun).toBeNull();
    });

    test(`${entry} completed Dungeon keeps a failed claim recoverable and exits after one reward`, async ({ page }, info) => {
        const { save, run } = dungeonSave(entry, 'complete');
        const runtime = await installUiAuditRuntime(page, save);
        let attempts = 0, paid = 0;
        await page.route('**/api/dungeon/run', route => {
            const body = route.request().postDataJSON(); expect(body.action).toBe('settle');
            if (++attempts === 1) return route.fulfill({ status: 503, json: { error: 'Temporary claim outage.' } });
            const settled = mutateDungeonRun(runtime.serverSave().character!, 'settle', run.token, '', Date.now(), 1);
            expect(settled.ok).toBe(true); if (!settled.ok) throw new Error(settled.reason);
            expect(settled.character.inventory).toContain('dungeon-legendary-relic');
            expect(countOwned(settled.character, 'dungeon-legendary-relic')).toBe(1);
            paid++;
            const version = runtime.currentVersion() + 1; runtime.commitServerCharacter(settled.character, version);
            return route.fulfill({ json: { ...settled, token: run.token, _saveVersion: version } });
        });
        await page.goto('/#/dungeon', { waitUntil: 'domcontentloaded' });
        const claim = page.getByRole('button', { name: 'Claim dungeon reward', exact: true });
        await expect(claim).toBeVisible(); await claim.click();
        const notice = page.getByRole('alertdialog', { name: 'Notice', exact: true });
        await expect(notice).toContainText('Temporary claim outage.');
        await notice.getByRole('button', { name: 'OK', exact: true }).click();
        expect(runtime.serverSave().character?.activeDungeonRun).not.toBeNull();
        await page.reload({ waitUntil: 'domcontentloaded' });
        await expect(claim).toBeVisible(); await claim.evaluate((button: HTMLButtonElement) => { button.click(); button.click(); });
        await expect(notice).toContainText('cleared.');
        await notice.getByRole('button', { name: 'OK', exact: true }).click();
        await expect(page.locator('.app-shell')).toHaveAttribute('data-screen', entry === 'key' ? 'centralHub' : 'worldMap');
        expect(paid).toBe(1); expect(attempts).toBe(2);
        // Autosave can move a newly credited material into itemStacks before the return screen paints.
        const after = runtime.serverSave().character!;
        expect(after.activeDungeonRun).toBeNull();
        expect(after.redeemedDungeonRuns).toContain(run.token);
        expect(countOwned(after, 'dungeon-legendary-relic')).toBe(1);
        await page.screenshot({ path: info.outputPath(`dungeon-${entry}-claimed-return.png`), fullPage: true });
    });
}
