import { expect, test, type Page, type Route } from '@playwright/test';
import { createRequire } from 'node:module';
import {
    createFirstPactProgress,
    FIRST_PACT_STANDING_COURT_ROUNDS,
    type FirstPactProgress,
} from '../../shared/first-pact-contract';
import { newJourney } from '../../shared/first-pact-journey';
import { installUiAuditRuntime, uiAuditSave } from './helpers/ui-audit-runtime';

// Synthetic API replies exercise the mounted App -> FirstPact ->
// PetShowdownBattle concession path. Server settlement is covered separately.
// Use the built engine for a valid four-pet session, as in ranked recovery.
const loadServerArtifact = createRequire(import.meta.url);
const { createShowdownSession, showdownStateView }: typeof import('../../api/_pet-showdown/engine') = loadServerArtifact('../../dist/api/_pet-showdown/engine.js');
const sessionId = 'first-pact-concession-recovery';
const playerName = 'AuditNinja';
const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

async function exerciseConcessionRecovery(page: Page, withoutWebGL2 = false) {
    test.setTimeout(90_000);
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    if (withoutWebGL2) {
        // Model a browser with no WebGL2 capability while leaving other canvas
        // contexts and the application's rendering/error handling untouched.
        await page.addInitScript(() => {
            const original = HTMLCanvasElement.prototype.getContext;
            HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, contextId: string, ...args: unknown[]) {
                if (contextId === 'webgl2') return null;
                return Reflect.apply(original, this, [contextId, ...args]);
            } as typeof original;
        });
    }
    const pets: Parameters<typeof createShowdownSession>[0]['playerPets'] = ['Rill', 'Moss', 'Kite', 'Bramble'].map((name, index) => ({
        id: `pact-concession-${index}`, templateId: `standard-${index + 1}`, name,
        rarity: 'standard', level: 70, xp: 0, maxLevel: 100, hp: 900, attack: 120, defense: 80, speed: 80,
        element: 'Fire', role: 'assassin', jutsus: [], unlockedForPve: true,
    }));
    const sitting = FIRST_PACT_STANDING_COURT_ROUNDS[3];
    let progress: FirstPactProgress = {
        ...createFirstPactProgress(1_700_000_000_000),
        chapter: 4, mainStep: 'complete', courtStanding: 1_600,
        flags: ['crossed-celestial-threshold', 'first-pact-complete'],
        standingCourt: { round: 3, best: 3, clears: 0, battleProofs: [] },
    };
    const road=newJourney();
    progress.journey={...road,veteran:true,veteranEntryChosen:true,scene:null,
        position:{area:'tournament-lobby',x:6,y:4},lobbyReturn:{position:road.position,scene:road.scene}};
    let previousBattle:string|undefined=sessionId;
    const state = showdownStateView(createShowdownSession({
        sessionId, playerName, format: '3v3', tier: 'champion', seed: 12345,
        playerPets: pets,
        enemyPets: pets.map(pet => ({ ...pet, id: `court-${pet.id}` })),
        enemyTeamName: sitting.opponent, rewardEligible: false,
    }));
    const save = uiAuditSave();
    save.character = { ...save.character, level: 100, activePetId: pets[0].id, pets };
    save.triggeredEvents = [
        ...(save.triggeredEvents as string[]),
        'story-interlude-stormveil-village-88',
        'story-interlude-stormveil-village-92',
        'story-stormveil-village-100-8',
    ];
    await installUiAuditRuntime(page, save);
    await page.addInitScript(()=>localStorage.setItem('lastScreen.v1','firstPact'));
    await page.route('**/api/first-pact/state', route => json(route, { ok:true,progress,journeyChoices:[],previousBattle }));
    const showdownActions: string[] = [];
    let concessions = 0;
    await page.route('**/api/pet/showdown', route => {
        const body = route.request().postDataJSON() as { action: string; playerName: string; sessionId: string };
        expect(body.playerName).toBe(playerName);
        expect(body.sessionId).toBe(sessionId);
        showdownActions.push(body.action);
        if (body.action === 'state') return json(route, { state });
        if (body.action === 'forfeit') {
            concessions += 1;
            if (concessions === 1) return json(route, { error: 'Temporary settlement failure.' }, 503);
            previousBattle=undefined;
            progress = { ...progress, standingCourt: { ...progress.standingCourt, round: 0, battleProofs: [] } };
            return json(route, { ok: true, conceded: true, firstPact: { progress } });
        }
        return json(route, { error: `Unexpected showdown action: ${body.action}` }, 400);
    });

    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('pet-showdown-root')).toBeVisible({timeout:45_000});
    if (withoutWebGL2) {
        await expect(page.getByTestId('pet-showdown-render-fallback')).toBeVisible();
        await expect(page.getByTestId('pet-showdown-root').locator('canvas')).toHaveCount(0);
    }
    await page.getByRole('button', { name: 'Forfeit the battle', exact: true }).click({ timeout: 45_000 });
    const confirmation = page.getByRole('alertdialog', { name: 'Forfeit the battle?', exact: true });
    await expect(confirmation).toBeVisible();
    const backgroundForfeit = page.getByRole('button', { name: 'Forfeit the battle', exact: true });
    await backgroundForfeit.evaluate(button => button.focus());
    await expect(backgroundForfeit).not.toBeFocused();
    await confirmation.getByRole('button', { name: 'Yes, concede', exact: true }).click();

    const error = confirmation.getByRole('alert');
    await expect(error).toContainText('could not record the concession');
    await expect(confirmation).toBeVisible();
    expect(previousBattle).toBe(sessionId);
    if (withoutWebGL2) await expect(page.getByTestId('pet-showdown-render-fallback')).toBeVisible();
    // The confirmation owns focus until the concession succeeds. Retrying its
    // action also clears the previous error; no outside-modal dismissal is needed.
    await confirmation.getByRole('button', { name: 'Yes, concede', exact: true }).click();

    await expect(confirmation).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Forfeit the battle', exact: true })).toHaveCount(0);
    const registrar=page.getByRole('dialog',{name:'Desk'});
    await expect(registrar).toContainText('Sitting 1 of 5');
    await expect(registrar).toContainText(FIRST_PACT_STANDING_COURT_ROUNDS[0].opponent);
    await expect(registrar).not.toContainText('Sitting 4 of 5');
    expect(concessions).toBe(2);
    expect(showdownActions).toEqual(['state', 'forfeit', 'forfeit']);
    expect(errors).toEqual([]);
}

test('First Pact concession retries retain recovery, then reset the displayed Standing Court round', async ({ page }) => {
    await exerciseConcessionRecovery(page);
});

test('First Pact concession recovery remains usable without WebGL2', async ({ page }) => {
    await exerciseConcessionRecovery(page, true);
});
