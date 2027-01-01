import { expect, test, type Route } from '@playwright/test';
import { createRequire } from 'node:module';
import type { RankedPetMatchToken } from '../../api/pet/_ranked-authority';
import { expectUiAuditBoot, installUiAuditRuntime, uiAuditSave } from './helpers/ui-audit-runtime';

const matchToken = '11111111-1111-4111-8111-111111111111';
// The release suites run after the full build. Use that server artifact so
// Playwright does not have to resolve backend .js imports back to TS sources.
const loadServerArtifact = createRequire(import.meta.url);
const { rankedPetReplayForViewer, resolveRankedPetDuel }: typeof import('../../api/pet/_ranked-duel') = loadServerArtifact('../../dist/api/pet/_ranked-duel.js');
const viewer = 'auditninja';
const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
// The first wait on anything the queue panel renders also waits for the lazy
// Pet Ladder screen to load and mount, and the stage and verdict waits also
// cover the Showdown renderer's chunk, three.js included. networkidle can
// settle before those chunks are requested, and under parallel load they have
// taken over 10s together. Those waits share the verdict's budget.
const showdownLoadTimeout = 45_000;
type Announcement = { text: string; fallback: boolean; canvases: number };

for (const mode of ['active', 'completed', 'without-webgl2'] as const) {
    const completed = mode !== 'active';
    const withoutWebGL2 = mode === 'without-webgl2';
    test(`ranked ${withoutWebGL2 ? 'playback without WebGL2' : completed ? 'completed discovery' : 'watch and settlement retries'} presents the viewer result and returns to matchmaking`, async ({ page }) => {
        test.setTimeout(90_000);
        const errors: string[] = [];
        page.on('pageerror', error => errors.push(error.message));
        const modelRequests: string[] = [];
        if (withoutWebGL2) {
            page.on('request', request => { if (new URL(request.url()).pathname.endsWith('.glb')) modelRequests.push(request.url()); });
            await page.addInitScript(() => {
                const original = HTMLCanvasElement.prototype.getContext;
                HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, contextId: string, ...args: unknown[]) {
                    if (contextId === 'webgl2') return null;
                    return Reflect.apply(original, this, [contextId, ...args]);
                } as typeof original;
                // The action line is transient: the end beat replaces it about
                // 1.4s after it appears, and on a starved page that window has
                // measured shorter than the 1s gap between Playwright's retries.
                // Record every line the Showdown's status regions take, and the
                // stage it was spoken over, so the assertion reads a history
                // instead of racing playback.
                const heard: Announcement[] = [];
                Object.defineProperty(window, '__showdownAnnouncements', { value: heard });
                new MutationObserver(() => {
                    const root = document.querySelector('[data-testid="pet-showdown-root"]');
                    if (!root) return;
                    for (const region of root.querySelectorAll('[role="status"]')) {
                        const text = region.textContent?.trim() ?? '';
                        if (!text || heard.some(entry => entry.text === text)) continue;
                        heard.push({ text, fallback: root.querySelector('[data-testid="pet-showdown-render-fallback"]') !== null, canvases: root.querySelectorAll('canvas').length });
                    }
                }).observe(document, { subtree: true, childList: true, characterData: true });
            });
        }
        // The new banner can disappear before the result is shown. Observe the entire
        // replay, including the interval while the renderer is still loading.
        if (completed) await page.addInitScript(() => {
            const notices = new Set<Element>();
            const report = { count: 0, backdrop: '', overlapsNav: false, transparent: false };
            Object.defineProperty(window, '__rankedPresentation', { value: report });
            new MutationObserver(() => {
                const stage = document.querySelector('.showdown-scene-viewport');
                if (stage && !report.backdrop) report.backdrop = getComputedStyle(stage).backgroundImage;
                for (const toast of document.querySelectorAll('.game-toast')) {
                    if (!toast.textContent?.includes('Wild Standard')) continue;
                    notices.add(toast);
                    const nav = document.querySelector('.mobile-bottom-nav')?.getBoundingClientRect();
                    if (nav?.height && toast.getBoundingClientRect().bottom > nav.top) report.overlapsNav = true;
                    if (getComputedStyle(toast).backgroundColor === 'rgba(0, 0, 0, 0)') report.transparent = true;
                }
                report.count = notices.size;
            }).observe(document, { subtree: true, childList: true, characterData: true });
        });
        const presentation = () => page.evaluate(() =>
            (window as unknown as { __rankedPresentation: { count: number; backdrop: string; overlapsNav: boolean; transparent: boolean } }).__rankedPresentation);
        const opponent = completed ? 'zulurival' : 'aardvarkrival';
        const pet = (id: string, templateId: string) => ({ id, name: `${id} fighter`, templateId, rarity: 'standard', level: 40, hp: 900, attack: 120, defense: 70, speed: 80, element: 'Fire', role: 'assassin', jutsus: [] });
        const myTeam = [pet('viewer', 'standard-1'), ...[2, 3, 4].map(index => pet(`viewer-${index}`, `standard-${index}`))];
        const rivalTeam = [1, 2, 3, 4].map(index => pet(`rival-${index}`, `standard-${index + 4}`));
        const mine = myTeam[0];
        const token: RankedPetMatchToken = {
            authority: 'pet-ranked-queue-v1', pairId: matchToken, a: viewer, b: opponent,
            aRating: 1000, bRating: 1000, aPet: mine, bPet: rivalTeam[0], aTeam: myTeam, bTeam: rivalTeam,
            seed: 12345, createdAt: 1,
        };
        const resolved = resolveRankedPetDuel(token);
        const script = rankedPetReplayForViewer(token, resolved.script, viewer);
        // Keep terminal recovery bounded. The unavailable-WebGL2 variant also
        // retains the real first round/action to verify that DOM announcements
        // and the playback timer reach the verdict with no Canvas mounted.
        const firstActionIndex = script.events.findIndex(event => event.t === 'action');
        const firstAction = script.events[firstActionIndex];
        const ending = script.events.filter(event => event.t === 'end');
        script.events = withoutWebGL2 ? [...script.events.slice(0, firstActionIndex + 1), ...ending] : ending;
        const save = uiAuditSave();
        expect(script.initialState.player.map(entry => entry.benched)).toEqual([false, false, true, true]);
        expect(script.initialState.enemy.map(entry => entry.benched)).toEqual([false, false, true, true]);
        save.character = { ...save.character, pets: myTeam };
        const runtime = await installUiAuditRuntime(page, save);
        const updatedCharacter = { ...save.character, petRankedRating: 1012, petRankedWins: 1, pets: [{ ...mine, name: 'Authoritative ranked companion' }, ...myTeam.slice(1)] };
        let snapshotPublished = false;
        const publishCharacter = () => {
            if (!snapshotPublished) {
                runtime.commitServerCharacter(updatedCharacter, runtime.currentVersion() + 1);
                snapshotPublished = true;
            }
            return { character: updatedCharacter, _saveVersion: runtime.currentVersion() };
        };
        let acknowledged = false;
        let watchRequests = 0, settlementRequests = 0, acknowledgments = 0;
        await page.route('**/api/pvp/pet-ranked-queue', async route => {
            const body = route.request().postDataJSON();
            if (body.action === 'acknowledge') {
                expect(body.matchToken).toBe(matchToken);
                acknowledgments += 1;
                if (!completed && acknowledgments === 1) return json(route, { error: 'Please retry leaving the replay.' }, 503);
                acknowledged = true;
            }
            return json(route, acknowledged ? { state: 'idle' } : { state: completed ? 'completed' : 'active', matchToken, opponent, initiator: false });
        });
        await page.route('**/api/pet/ranked-watch', route => {
            watchRequests += 1;
            if (!completed && watchRequests === 1) return json(route, { error: 'Temporary watch failure.' }, 503);
            if (completed) publishCharacter();
            return json(route, { ok: true, winnerName: resolved.winnerName, script });
        });
        await page.route('**/api/pet/battle-result', route => {
            settlementRequests += 1;
            if (!completed && settlementRequests === 1) return json(route, { error: 'Please retry recording the ranked result.' }, 503);
            return json(route, { ok: true, ...publishCharacter() });
        });
        if (completed) {
            // Discovery publishes a newer server character during boot, so the
            // generic helper's "last POST is still current" invariant does not
            // apply. The recovery path must adopt that newer GET snapshot.
            // Wait on the actual stage rather than background network idleness,
            // so the rest of boot lands inside that wait; the recorder above
            // keeps the transient action beat observable however late it plays.
            await page.goto('/#/petLadder', { waitUntil: 'domcontentloaded' });
            await expect(page.locator('.app-shell')).toHaveAttribute('data-screen', 'petLadder');
        } else {
            await expectUiAuditBoot(page, runtime, 'petLadder');
        }
        const panel = page.getByTestId('pet-ladder-queue');
        if (!completed) {
            await expect(panel.getByRole('alert')).toContainText('could not be loaded', { timeout: showdownLoadTimeout });
            await panel.getByRole('button', { name: 'Retry ranked match' }).click();
            await expect(panel.getByRole('alert')).toContainText('retry recording');
            await panel.getByRole('button', { name: 'Retry ranked match' }).click();
        }
        const verdict = script.finalState.outcome === 'win' ? 'Victory' : 'Defeat';
        const actionLine = firstAction?.t === 'action' ? `uses ${firstAction.moveName}.` : null;
        const announcements = () => page.evaluate(() => (window as unknown as { __showdownAnnouncements: Announcement[] }).__showdownAnnouncements);
        if (withoutWebGL2) {
            if (!actionLine) throw new Error('The real ranked fixture must contain an action.');
            await expect(page.getByTestId('pet-showdown-render-fallback')).toBeVisible({ timeout: showdownLoadTimeout });
            await expect(page.getByTestId('pet-showdown-root').locator('canvas')).toHaveCount(0);
            await expect.poll(announcements, { timeout: showdownLoadTimeout })
                .toContainEqual({ text: expect.stringContaining(actionLine), fallback: true, canvases: 0 });
        }
        await expect(page.getByRole('dialog', { name: verdict, exact: true })).toBeVisible({ timeout: showdownLoadTimeout });
        if (withoutWebGL2 && actionLine) {
            // Spoken with the sealed action's effects, before the verdict beat replaces it.
            const lines = (await announcements()).map(entry => entry.text);
            const spoken = lines.findIndex(line => line.includes(actionLine));
            if (firstAction?.t !== 'action') throw new Error('The real ranked fixture must contain an action.');
            for (const target of firstAction.targets) {
                const effect = target.damage > 0 ? `takes ${target.damage} damage`
                    : target.heal > 0 ? `restores ${target.heal} HP`
                        : target.applied === 'buff' ? 'gains attack power' : 'takes no damage';
                expect(lines[spoken]).toContain(effect);
                expect(lines[spoken]).not.toContain('is buff');
            }
            expect(spoken).toBeLessThan(lines.findIndex(line => line.startsWith(`${verdict}.`)));
            // Warming follows the same probe as mounting: a stage that cannot
            // draw a model never waits on downloading one.
            expect(modelRequests).toEqual([]);
        }
        expect(settlementRequests).toBe(completed ? 0 : 2);
        if (completed) {
            const report = await presentation();
            expect(report.count, 'The reward must wait until the replay closes').toBe(0);
            expect(report.backdrop, 'The replay has its stage art from the first frame').toMatch(/url\(/);
        }
        await page.getByRole('button', { name: 'Leave the Showdown', exact: true }).click();
        if (!completed) {
            await expect(panel.getByRole('alert')).toContainText('retry leaving');
            await panel.getByRole('button', { name: 'Return to queue', exact: true }).click();
        }
        // Back at matchmaking the queue control belongs to the Pet Arena, which
        // sits beside the retained-result box rather than inside it.
        const findMatch = page.getByRole('button', { name: 'Find ranked match', exact: true });
        await expect(findMatch).toBeDisabled();
        if (completed) {
            await expect.poll(presentation, { message: 'New banner announced once and clear of lobby navigation' })
                .toMatchObject({ count: 1, overlapsNav: false, transparent: false });
        }
        const carried = page.locator('.pta-roster-pet');
        await expect(carried).toHaveCount(myTeam.length);
        for (let index = 0; index < myTeam.length; index++) await carried.nth(index).click();
        await expect(findMatch).toBeEnabled();
        // The App's character must adopt the server response/current save;
        // replay-only local state would leave the pre-match 1000 Elo in the
        // ladder header. The builder must also show the adopted owned pet name.
        await expect(carried.filter({ hasText: 'Authoritative ranked companion' })).toHaveCount(1);
        await expect(page.locator('.pl-rank-num').first()).toHaveText('1012');
        await expect(page.getByRole('complementary', { name: 'Device and server saves diverged' })).toHaveCount(0);
        expect(acknowledged).toBe(true);
        expect(errors).toEqual([]);
    });
}

test('Pet Arena queues the selected squad for a ranked match', async ({ page }) => {
    // The Colosseum is player-controlled with the players' real companions
    // (2026-10-26): the queue sends four carried pet ids and nothing else, and
    // the battle itself is played through the tactics endpoints. This covers
    // the queue hand-off; resolution and Elo are covered server-side by
    // api/pet/ranked-player-control.integration.test.ts.
    test.setTimeout(60_000);
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    const save = uiAuditSave();
    // Two instances of one species must remain separately selectable. None of
    // these companions is a loaned starter from the old default squad.
    const pets = [1, 1, 3, 4].map((species, index) => ({
        id: `owned-ranked-${index}`, templateId: `standard-${species}`, name: `Carried fighter ${index + 1}`,
        rarity: 'standard', level: 40, hp: 900, attack: 120, defense: 70, speed: 80,
        element: 'Fire', role: 'assassin', jutsus: [],
    }));
    save.character = { ...save.character, pets, activePetId: pets[0].id };
    const runtime = await installUiAuditRuntime(page, save);
    const joins: Array<Record<string, unknown> & { action: string; petIds?: string[] }> = [];
    await page.route('**/api/pvp/pet-ranked-queue', route => {
        const body = route.request().postDataJSON() as Record<string, unknown> & { action: string; petIds?: string[] };
        if (body.action === 'join') { joins.push(body); return json(route, { state: 'queued' }); }
        return json(route, { state: 'idle' });
    });
    await page.route('**/api/player/leaderboards?limit=100', route => json(route, {
        boards: [{ id: 'petRanked', rows: [{ rank: 1, name: viewer, value: 1000, label: '1000 Elo' }] }],
    }));

    await expectUiAuditBoot(page, runtime, 'petLadder');
    const findMatch = page.getByRole('button', { name: 'Find ranked match', exact: true });
    await expect(findMatch).toBeDisabled({ timeout: showdownLoadTimeout });
    const carried = page.locator('.pta-roster-pet');
    await expect(carried).toHaveCount(pets.length);
    const chosen = [2, 0, 3, 1];
    for (const index of chosen) await carried.filter({ hasText: pets[index].name }).click();
    await expect(findMatch).toBeEnabled({ timeout: showdownLoadTimeout });
    await expect(page.getByRole('heading', { name: /Choose four companions.*4\/4 selected/ })).toBeVisible();
    await findMatch.click();
    await expect.poll(() => joins.length).toBe(1);
    expect(joins[0].petIds).toEqual(chosen.map(index => pets[index].id));
    expect(joins[0]).not.toHaveProperty('builds');
    expect(errors).toEqual([]);
});

test('Warfront training permits challenges while expedition defense keeps rank and offline results viewable', async ({ page }, testInfo) => {
    test.setTimeout(45_000);
    await page.addInitScript(() => sessionStorage.setItem('petLadder.mode', 'tactical'));
    const save = uiAuditSave();
    const pets = [1, 2, 3, 4].map(index => ({
        id: `warfront-${index}`, name: `Warfront Pet ${index}`, templateId: `standard-${index}`,
        rarity: 'standard', level: 40, hp: 900, attack: 120, defense: 70, speed: 80,
        element: 'Fire', role: 'defender', jutsus: [],
        ...(index === 1 ? { training: { type: 'strength', endsAt: Date.now() + 60_000 } } : {}),
    }));
    save.character = { ...save.character, pets, activePetId: pets[0].id };
    const runtime = await installUiAuditRuntime(page, save);
    await page.route('**/api/pet-ladder**', route => json(route, {
        mode: 'tactical', total: 2,
        ladder: [{ rank: 1, slug: 'rival', name: 'Rival', record: { wins: 2, losses: 0, defended: 1, defeated: 0 }, summary: [] },
            { rank: 2, slug: viewer, name: viewer, record: { wins: 1, losses: 1, defended: 0, defeated: 1 }, summary: [] }],
        you: { rank: 2, record: { wins: 1, losses: 1, defended: 0, defeated: 1 }, hasDefense: true,
            defense: pets.map(pet => ({ name: pet.name, element: pet.element, level: pet.level, rarity: pet.rarity })),
            defensePetIds: pets.map(pet => pet.id), challengesLeft: 9, band: 10 },
        notifications: [{ from: 'Rival', mode: 'tactical', won: true, at: Date.now() }],
    }));
    await expectUiAuditBoot(page, runtime, 'petLadder');
    await expect(page.getByText('Your rank', { exact: true })).toBeVisible();
    await expect(page.getByText('#2')).toBeVisible();
    await expect(page.getByText('While you were away')).toBeVisible();
    await expect(page.getByText('Your sealed defense can still be challenged while its pets train or travel.')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Challenge for rank' })).toBeEnabled();
    await page.screenshot({ path: testInfo.outputPath('warfront-offline-defense-standing.png') });
});
