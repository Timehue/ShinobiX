import { expect, type APIRequestContext, type Page, type TestInfo } from '@playwright/test';
import { API_CONNECTION_RETRIES, test } from './helpers/reconnecting-request';
import { ADMIN, API_TIMEOUT as DUEL_TIMEOUT, HOLLOW_GATE_KEY, apiReply, clearNotices,
    hostRelay, jsonOf, prepareExplorer, type Diver, type SavedCharacter } from './helpers/expedition-player';
import type { HollowGateWanderer } from '../../shared/hollow-gate-wanderers';
import { SHOWDOWN_FORMAT_SIZE, type ShowdownFormat } from '../../shared/pet-showdown-contract';

/*
 * Hollow Gate "Send pet", end to end on the real Express server and its
 * disposable memory store (playwright.live.config.ts).
 *
 * "Send pet" on a Hollow Hound opens a server-authoritative Showdown duel
 * through POST /api/pet/showdown { action: 'hollow-gate' }. The server draws a
 * random 1v1, 2v2 or 3v3, capped by the ready carried pets; the active pet
 * leads and one Hollow Hound faces each fielded pet. A concession writes the
 * hg-pet-result receipt and /api/hollow-gate/combat-settle records a pet
 * defeat: the encounter is withdrawn unpaid and the run goes on.
 * api/hollow-gate/_pet-showdown-duel.integration.test.ts covers the handlers;
 * this spec covers the browser that drives them.
 *
 * WHAT GOES THROUGH THE API, AND WHY. Only the fixture:
 *   - POST /api/player-auth registers the account.
 *   - POST /api/save/<name>?signal=1 (admin) seeds the save: a level-60 diver
 *     holding one Hollow Gate Key and carrying three ready level-60 pets. The
 *     active pet is cleared for PvE, which the game sets at pet level 50.
 *   - POST /api/game-state { kind: 'villageState' } (admin) opens the village's
 *     Hollow Gate. In play a seated Kage buys that 30-day unlock with village
 *     seals; the browser refuses a fresh entry without it.
 *   - GET /api/save/<name> reads the server save, to check what was and was
 *     not paid.
 * A fresh Drowned Prison party takes the ordinary browser path with a shared
 * patrol. Only the legacy pet and combat recovery cases remove wanderersVersion
 * from floor-seal to reach the older encounters. A roaming hunter can cut off
 * every route to those tiles and requires a shinobi to fight.
 * WHAT GOES THROUGH THE UI. Everything else: the World Map landmark, the
 * entry menu and its key confirmation (the server start spends the real key),
 * the augment the server offered, the walk to a Hound on the D-pad (each tile
 * is a real /api/hollow-gate/step), the shrine's fighter choice, the duel, the
 * forfeit, a step off the tile, and a reload mid-duel.
 *
 * A RELOAD RETURNS TO THE SHRINE BY ITSELF. The drawn board never reaches the
 * save: the shrine counts as an unresolved battle (lib/screen-guards.ts
 * isUnresolvedBattle), so the autosave never runs there, and the unload
 * keepalive gives up on a save over 64 KiB (lib/save-unload.ts), which this
 * diver's save is. The server save holds only the server's tile-less run
 * projection, and the boot drops that (lib/normalize-character.ts). Until
 * 2026-09-25 that landed the player on the village, and walking back in
 * redrew floor 1 from the start. Now the boot asks /api/hollow-gate/resume
 * for the sealed run and rebuilds the same floor from the seed
 * (lib/hollow-gate-recovery.ts): the walked path, the chosen augment, the
 * position and the open duel all come back, without the World Map.
 *
 * The floor is generated from the server's seed, so the spec learns it from
 * the manifest /api/hollow-gate/floor-seal returns and plans the shortest walk
 * to a Hound over empty floor. The same reply lists the props' footprints.
 * They are solid: the browser bumps into one without sending a step, and the
 * server refuses one. A walk that ignored them ran into one on about 1 floor
 * in 500, so the plan treats them as walls. Every tile adds 4 threat (8 once
 * the torch is out) and 100 opens an ambush. On the old 25x17 board all but
 * one of 20,000 seeded first floors had a Hound 2 to 22 steps away (median 7).
 * The 31x21 crypt board (2026-11-05) spreads its rooms further: of 400 seeded
 * first floors, 20 had the nearest Hound 25 to 47 steps away (median 13). So
 * the diver carries Hollow Shards, and when threat gets close to an ambush the
 * walk stops and burns a Hollow Ward from the shrine's relic bar, as a player
 * would. A trap is crossed only when there is no other way; its modal is
 * answered like a player would.
 *
 * The server's draw is random and this spec does not pin it: each run fights
 * whichever format was drawn and checks the browser against the server's
 * reply. The drawn format is recorded as a test annotation.
 *
 * Not covered here: a won duel. Winning needs a full fight against Hounds
 * that mirror the player's pets, with no reliable outcome. The integration
 * test proves a win pays exactly once.
 */

type Json = Record<string, unknown>;
type FloorManifest = {
    floor: number;
    width: number;
    height: number;
    spawn: { x: number; y: number };
    walkable: string;
    nodes: Record<string, string>;
};
/** A prop's ground footprint (shared/underground-floor-features.ts): solid tiles. */
type FloorFeature = { cells: number[] };
type Fighter = { id: string; name: string; level: number };
type DuelState = {
    sessionId: string;
    format: ShowdownFormat;
    round: number;
    finished: boolean;
    outcome: 'win' | 'loss' | null;
    player: Fighter[];
    enemy: Fighter[];
    enemyTeamName: string;
};
type DuelOpen = { ok: boolean; state: DuelState; petIds: string[]; resumed: boolean };
/** api/game-state.ts keys each village row by its lower-cased letters and digits. */
const VILLAGE_STATE_KEY = 'moonshadowvillage';
/**
 * Threat rises 4 per step, 8 with the torch out, and opens an ambush at 100
 * (api/hollow-gate/step.ts). The walk wards at this threat, so the next step
 * and the step back off the Hound tile both stay below 100 even in the dark.
 * HG_PET_DUEL_WARD_AT lowers it locally to exercise the ward on a short walk.
 */
const WARD_AT_THREAT = Number(process.env.HG_PET_DUEL_WARD_AT) || 100 - 2 * 8;

type WalkPlan = { kind: 'battle' | 'elite'; path: number[] };

/**
 * The shortest walk from the spawn to a Hollow Hound over empty floor. Other
 * tiles open their own modal or event, so they are refused, except a trap,
 * which is crossed only when nothing else reaches a Hound. A prop's footprint
 * is a wall. A plain Hound tile is preferred; an elite Hound is the same
 * encounter at a harder grade.
 */
function planWalk(manifest: FloorManifest, features: readonly FloorFeature[]): WalkPlan {
    const { width: w, height: h, walkable, nodes } = manifest;
    const solid = new Set(features.flatMap((feature) => feature.cells));
    const start = manifest.spawn.y * w + manifest.spawn.x;
    for (const kind of ['battle', 'elite'] as const) {
        const cost = new Map<number, number>([[start, 0]]);
        const previous = new Map<number, number>();
        const open = new Set<number>([start]);
        while (open.size) {
            let current = -1;
            for (const index of open) if (current < 0 || cost.get(index)! < cost.get(current)!) current = index;
            open.delete(current);
            if (nodes[String(current)] === kind) {
                const path = [current];
                while (path[0] !== start) path.unshift(previous.get(path[0])!);
                return { kind, path };
            }
            const x = current % w;
            const y = Math.floor(current / w);
            for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
                const nx = x + dx;
                const ny = y + dy;
                if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
                const next = ny * w + nx;
                if (walkable[next] !== '1' || solid.has(next)) continue;
                const tile = nodes[String(next)];
                const stepCost = !tile || tile === kind ? 1 : tile === 'trap' ? 1_000 : Number.POSITIVE_INFINITY;
                const total = cost.get(current)! + stepCost;
                if (!Number.isFinite(total) || total >= (cost.get(next) ?? Number.POSITIVE_INFINITY)) continue;
                cost.set(next, total);
                previous.set(next, current);
                open.add(next);
            }
        }
    }
    throw new Error('No Hollow Hound can be reached from the spawn on this floor.');
}

const DPAD: Record<string, string> = { '1,0': 'Move right', '-1,0': 'Move left', '0,1': 'Move down', '0,-1': 'Move up' };

/** One tile on the shrine's D-pad. Resolves with the sealed step's reply. */
async function stepOnDpad(page: Page, width: number, from: number, to: number): Promise<Json> {
    const dx = (to % width) - (from % width);
    const dy = Math.floor(to / width) - Math.floor(from / width);
    const button = page.locator('.hollow-gate-shrine').getByRole('button', { name: DPAD[`${dx},${dy}`], exact: true });
    const sealed = apiReply(page, '/api/hollow-gate/step');
    await button.click();
    const body = await jsonOf<Json>(await sealed, `step to tile ${to}`);
    expect(body.position, 'the server accepts the tile the D-pad moved to').toEqual({ x: to % width, y: Math.floor(to / width) });
    return body;
}

/** Burn a Hollow Ward from the shrine's relic bar: threat drops to 0. */
async function wardOffTheThreat(page: Page) {
    const shrine = page.locator('.hollow-gate-shrine');
    const tools = shrine.locator('details.hg-run-tools');
    const summary = tools.locator('summary');
    await summary.click();
    await expect(tools).toHaveAttribute('open', '');
    const sealed = apiReply(page, '/api/hollow-gate/use-consumable', (body) => body.action === 'hollow-ward');
    await tools.getByRole('button', { name: /^Hollow Ward · \d+ Shards$/ }).click();
    const body = await jsonOf<{ runState?: { threat?: number } }>(await sealed, 'use-consumable hollow-ward');
    expect(body.runState?.threat, 'the ward wipes threat').toBe(0);
    await expect(shrine.locator('[role="log"]')).toContainText('Hollow Ward activated.');
    await summary.click();
    await expect(tools).not.toHaveAttribute('open', '');
}

function expectDuelMatchesServer(open: DuelOpen, diver: Diver): number {
    const { state, petIds } = open;
    const size = SHOWDOWN_FORMAT_SIZE[state.format];
    expect(['1v1', '2v2', '3v3'], 'the server drew a road-beast format').toContain(state.format);
    expect(state.finished).toBe(false);
    expect(state.player.map((fighter) => fighter.id), 'the fielded pets are the ones the server drew').toEqual(petIds);
    expect(petIds.length, `a ${state.format} fields ${size} pets`).toBe(size);
    expect(state.enemy.length, 'one Hollow Hound faces each fielded pet').toBe(size);
    expect(petIds[0], 'the pet the player sent leads').toBe(diver.lead.id);
    expect(new Set(petIds).size).toBe(size);
    for (const id of petIds) expect(diver.pets.map((owned) => owned.id)).toContain(id);
    for (const hound of state.enemy) expect(hound.id).toMatch(/^hollow-hound-encounter-\d{10,}$/);
    expect(state.enemyTeamName).toMatch(size === 1 ? /Hollow Hound$/ : /Hollow Hound Pack$/);
    return size;
}

async function expectDuelOnScreen(page: Page, state: DuelState, size: number) {
    const root = page.getByTestId('pet-showdown-root');
    await expect(root).toBeVisible({ timeout: DUEL_TIMEOUT });
    await expect(root).toHaveAttribute('aria-label', `Pet Showdown — your team against ${state.enemyTeamName}`);
    // The duel stays on the shrine screen; it never detours to the Pet Arena.
    await expect(page.locator('.app-shell').first()).toHaveAttribute('data-screen', 'hollowGateShrine');
    const mine = root.locator('.showdown-team-panel.player .showdown-plate');
    const theirs = root.locator('.showdown-team-panel.enemy .showdown-plate');
    await expect(mine, `every pet the server fielded in the ${state.format} is on screen`).toHaveCount(size);
    await expect(root.locator('.showdown-team-panel.player .showdown-plate-name')).toHaveText(state.player.map((fighter) => fighter.name));
    await expect(theirs, 'one Hound plate per fielded pet').toHaveCount(size);
    await expect(root.locator('.showdown-team-panel.enemy .showdown-plate-name')).toHaveText(state.enemy.map((fighter) => fighter.name));
}

type Dive = {
    started: { token: string; augmentOffers: Array<{ id: string; label: string; description: string }> };
    manifest: FloorManifest;
    plan: WalkPlan;
    hound: number;
    houndTile: { x: number; y: number };
    encounter: { runId: string; combatMode: string; resumed?: boolean };
    opened: DuelOpen;
    size: number;
};

/** World Map → the Hollow Gate landmark → "Enter the shrine". */
async function enterTheShrineFromTheMap(page: Page, info: TestInfo, host?: string) {
    if (info.project.use.isMobile) {
        // The phone map opens on the diver's own region; the Gate stands in the
        // bottom-centre one.
        await page.getByRole('group', { name: 'Jump to region' }).getByRole('button', { name: 'Central', exact: true }).click();
    }
    await page.getByRole('button', { name: 'Enter Hollow Gate', exact: true }).click({ timeout: 45_000 });
    if (host) {
        await page.locator('.trail-invite summary').click();
        await expect(page.locator('.trail-invite')).toContainText(host, { timeout: 20_000 });
        await page.getByRole('button', { name: 'Select party' }).click();
    }
    await page.getByRole('button', { name: host ? 'Enter with party' : 'Enter the shrine', exact: true }).click();
}

/** Seal every floor without wanderers, as for an older browser (see the header). */
async function sealFloorsWithoutWanderers(page: Page) {
    await page.route('**/api/hollow-gate/floor-seal', async (route) => {
        const body = route.request().postDataJSON() as Json | null;
        if (!body) return route.continue();
        delete body.wanderersVersion;
        return route.continue({ postData: JSON.stringify(body) });
    });
}

async function startDiver(page: Page, request: APIRequestContext, info: TestInfo, entry: 'prison' | 'legacy') {
    const explorer = await prepareExplorer(page, request, info, entry);
    if (entry === 'legacy') await sealFloorsWithoutWanderers(page);
    return explorer;
}

/** Enter through the map, verify the server debit and attune the first offered augment. */
async function enterDive(page: Page, info: TestInfo, diver: Diver, host?: string) {
    // The browser refuses a fresh dive until its poll of the shared village
    // state says the Gate is open, so wait for that reply before asking.
    const villageOpen = page.waitForResponse(async (response) => {
        if (response.request().method() !== 'GET' || new URL(response.url()).pathname !== '/api/game-state' || response.status() !== 200) return false;
        const frame = await response.json().catch(() => null) as { villageStates?: Record<string, { hollowGateUnlockedUntil?: number }> } | null;
        return Number(frame?.villageStates?.[VILLAGE_STATE_KEY]?.hollowGateUnlockedUntil ?? 0) > Date.now();
    }, { timeout: DUEL_TIMEOUT });
    await page.goto('/#/worldMap', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('.app-shell[data-screen="worldMap"]')).toBeVisible({ timeout: 45_000 });
    await clearNotices(page);
    await villageOpen;
    await enterTheShrineFromTheMap(page, info, host);
    const confirmEntry = page.getByRole('alertdialog', { name: 'Hollow Gate Shrine', exact: true });
    await expect(confirmEntry).toContainText('This consumes 1 Hollow Gate Key (1 owned).');
    const startReply = apiReply(page, '/api/hollow-gate/start');
    const sealReply = apiReply(page, '/api/hollow-gate/floor-seal');
    await confirmEntry.getByRole('button', { name: 'Enter', exact: true }).click();
    const started = await jsonOf<Dive['started']>(await startReply, 'hollow-gate/start');
    expect(started.token, 'the server minted the run token').toMatch(/^[a-f0-9]{32}$/);
    const floorSeal = await jsonOf<{
        manifest: FloorManifest;
        position: { x: number; y: number };
        floorFeatures?: FloorFeature[] | null;
        wanderers?: HollowGateWanderer[] | null;
    }>(await sealReply, 'hollow-gate/floor-seal');
    const manifest = floorSeal.manifest;
    expect(manifest.floor).toBe(1);
    expect(floorSeal.position, 'a fresh floor starts on its spawn').toEqual(manifest.spawn);
    await expect(page.locator('.app-shell[data-screen="hollowGateShrine"]')).toBeVisible({ timeout: 30_000 });
    const afterEntry = await diver.readCharacter();
    expect(afterEntry.itemStacks?.some((stack) => stack.itemId === HOLLOW_GATE_KEY && stack.count > 0) ?? false, 'the dive spent the key').toBe(false);
    expect(afterEntry.hollowGateRun?.runToken).toBe(started.token);

    if (diver.firstVisit) {
        const pages = ['The Drowned Prison', 'The Sluice Wheels', 'The Last Crossing'];
        for (const title of pages) {
            const intro = page.getByRole('dialog', { name: title, exact: true });
            await expect(intro).toBeVisible();
            await expect(page.locator('dialog.hg-event-dialog[open]'), 'the introduction owns the only active shrine dialog').toHaveCount(1);
            await intro.getByRole('button', { name: title === pages.at(-1) ? 'Enter the shrine' : 'Next', exact: true }).click();
        }
    }

    // The server rolled the augment offers; take the first, as the board will
    // not move until one is sealed.
    const augments = page.getByRole('dialog', { name: 'Choose Your Hollow Gate Augment', exact: true });
    await expect(augments).toBeVisible();
    for (const offer of started.augmentOffers) {
        expect(offer.description.trim()).not.toBe('');
        await expect(augments).toContainText(offer.description);
    }
    const chosen = started.augmentOffers[0];
    const chooseReply = apiReply(page, '/api/hollow-gate/choose-augment');
    await augments.getByRole('button', { name: chosen.label }).first().click();
    expect((await jsonOf<{ chosenAugmentId?: string }>(await chooseReply, 'choose-augment')).chosenAugmentId).toBe(chosen.id);
    await expect(augments).toHaveCount(0);
    await expect(page.locator('.hollow-gate-shrine [role="log"]')).toContainText(`Augment attuned: ${chosen.label}`);

    return { started, manifest, floorSeal };
}

/**
 * Everything from the World Map to an open duel, through the UI: enter the
 * shrine, seal the augment, walk the D-pad to a Hound, and choose "Send pet".
 */
async function reachHoundFromTheShrine(page: Page, info: TestInfo, diver: Diver): Promise<Omit<Dive, 'encounter' | 'opened' | 'size'>> {
    const { started, manifest, floorSeal } = await enterDive(page, info, diver);
    expect(floorSeal.wanderers ?? [], 'the floor is sealed without wanderers').toEqual([]);

    // Walk to a Hollow Hound on the D-pad. Every tile is a real sealed step.
    const plan = planWalk(manifest, floorSeal.floorFeatures ?? []);
    const steps = plan.path.length - 1;
    const hound = plan.path[steps];
    const houndTile = { x: hound % manifest.width, y: Math.floor(hound / manifest.width) };
    let threat = 0;
    let wards = 0;
    for (let i = 1; i <= steps; i++) {
        if (threat >= WARD_AT_THREAT) {
            await wardOffTheThreat(page);
            threat = 0;
            wards += 1;
        }
        const reply = await stepOnDpad(page, manifest.width, plan.path[i - 1], plan.path[i]);
        expect(reply.ambush ?? null, 'no ambush interrupts the walk').toBeNull();
        threat = Number(reply.threat ?? threat);
        if (manifest.nodes[String(plan.path[i])] === 'trap') {
            const trap = page.getByRole('dialog', { name: 'Ancient Seal Trap', exact: true });
            await trap.getByRole('button', { name: 'Press on', exact: true }).click();
            await expect(trap).toHaveCount(0);
        }
    }
    info.annotations.push({ type: 'hollow-gate-walk', description: `${steps} steps and ${wards} Hollow Ward(s) to a ${plan.kind} Hound at (${houndTile.x},${houndTile.y})` });

    return { started, manifest, plan, hound, houndTile };
}

async function sendPetFromTheShrine(page: Page, info: TestInfo, diver: Diver): Promise<Dive> {
    const { started, manifest, plan, hound, houndTile } = await reachHoundFromTheShrine(page, info, diver);
    // The shrine asks who fights. Send the pet.
    const sendPet = page.getByRole('button', { name: `Send ${diver.lead.name}`, exact: true });
    const choice = page.getByRole('dialog').filter({ has: sendPet });
    await expect(choice).toBeVisible();
    await expect(choice.getByRole('button', { name: 'Fight as shinobi', exact: true })).toBeVisible();
    await expect(choice).toContainText(`Pet combat is a Pet Colosseum duel led by ${diver.lead.name}: 1v1, 2v2 or 3v3 at random`);
    const encounterReply = apiReply(page, '/api/hollow-gate/combat-start', (body) => body.mode === 'pet');
    const duelReply = apiReply(page, '/api/pet/showdown', (body) => body.action === 'hollow-gate');
    await sendPet.click();
    const encounter = await jsonOf<Dive['encounter']>(await encounterReply, 'combat-start');
    expect(encounter.combatMode, 'combat-start sealed a Pet-mode encounter').toBe('pet');
    expect(encounter.resumed ?? false).toBe(false);
    const opened = await jsonOf<DuelOpen>(await duelReply, 'pet/showdown hollow-gate');
    expect(opened.resumed, 'the first open draws a new duel').toBe(false);
    const size = expectDuelMatchesServer(opened, diver);
    info.annotations.push({ type: 'hollow-gate-duel', description: `${opened.state.format}: ${opened.petIds.join(', ')}` });
    await expectDuelOnScreen(page, opened.state, size);
    return { started, manifest, plan, hound, houndTile, encounter, opened, size };
}

/** Concede through the battle UI; returns the concession and the Gate's settlement. */
async function forfeitTheDuel(page: Page, dive: Dive) {
    const forfeitReply = apiReply(page, '/api/pet/showdown', (body) => body.action === 'forfeit');
    const settleReply = apiReply(page, '/api/hollow-gate/combat-settle');
    await page.getByRole('button', { name: 'Forfeit the battle', exact: true }).click({ timeout: 45_000 });
    const confirmForfeit = page.getByRole('alertdialog', { name: 'Forfeit the battle?', exact: true });
    await confirmForfeit.getByRole('button', { name: 'Yes, concede', exact: true }).click();
    const conceded = await jsonOf<{ conceded?: boolean; state: DuelState; hollowGate?: { runId: string; petReceipt: string } }>(await forfeitReply, 'pet/showdown forfeit');
    expect(conceded.conceded).toBe(true);
    expect(conceded.state.finished).toBe(true);
    expect(conceded.state.outcome, 'a concession decides the duel as a loss').toBe('loss');
    expect(conceded.hollowGate, 'the concession mints the receipt the Gate settles')
        .toEqual({ runId: dive.encounter.runId, petReceipt: dive.opened.state.sessionId });
    const settled = await jsonOf<{ won: boolean; petDefeat: boolean; ended?: boolean; reward: Record<string, number>; character: SavedCharacter }>(await settleReply, 'hollow-gate/combat-settle');
    expect(settled.won).toBe(false);
    expect(settled.petDefeat, 'the Gate records a pet defeat').toBe(true);
    expect(Object.entries(settled.reward).filter(([, amount]) => amount !== 0), 'a pet defeat pays nothing').toEqual([]);
    await expect(page.getByTestId('pet-showdown-root')).toHaveCount(0);
    return settled;
}

test('Send pet opens the server-drawn duel on the shrine, and a forfeit settles an unpaid pet defeat', async ({ page, request }, info) => {
    test.setTimeout(240_000);
    const { diver, pageErrors } = await startDiver(page, request, info, 'legacy');
    const dive = await sendPetFromTheShrine(page, info, diver);

    const before = await diver.readCharacter();
    expect(before.hollowGateRun?.runToken).toBe(dive.started.token);
    // Retain the actual fight presentation as well as the post-fight shrine.
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: info.outputPath('hollow-gate-pet-duel.png'), animations: 'disabled' });
    // Interrupt the concession before the server sees it. No dungeon
    // settlement should be sent until the duel has actually been decided.
    let premature = 0;
    await page.route('**/api/hollow-gate/combat-settle', route => {
        premature++;
        return route.abort();
    });
    await page.route('**/api/pet/showdown', route => {
        if (route.request().postDataJSON().action !== 'forfeit') return route.fallback();
        return route.fulfill({ status: 503, json: { error: 'Interrupted' } });
    });
    await page.getByRole('button', { name: 'Forfeit the battle', exact: true }).click({ timeout: 45_000 });
    const dialog = page.getByRole('alertdialog', { name: 'Forfeit the battle?' });
    await dialog.getByRole('button', { name: 'Yes, concede' }).click();
    await expect(dialog.getByRole('alert')).toContainText('could not confirm your concession');
    await expect(dialog.getByRole('button', { name: 'Yes, concede' })).toBeEnabled();
    expect(premature).toBe(0);
    await page.unroute('**/api/pet/showdown');
    await page.unroute('**/api/hollow-gate/combat-settle');
    await dialog.getByRole('button', { name: 'Keep fighting' }).click();
    await forfeitTheDuel(page, dive);

    // The shrine shows the defeat, and the run goes on. The settle reply's
    // saved run has no board; drawing it crashed this screen until
    // hollowGateRunAfterPetDefeat kept the live one.
    const shrine = page.locator('.hollow-gate-shrine');
    await expect(shrine.getByRole('grid', { name: 'Floor 1 dungeon grid' })).toBeVisible();
    const recoil = Math.max(1, Math.floor(before.maxHp * 0.33));
    await expect(shrine.locator('[role="log"]')).toContainText(
        'The Hollow Hound wins the pet duel. The seal takes 33% of maximum HP, stopping at 1 HP; the encounter remains unresolved.',
    );
    await expect(shrine.getByRole('gridcell', {
        name: `${diver.name}, current location, row ${dive.houndTile.y + 1}, column ${dive.houndTile.x + 1}`,
    }), 'the diver still stands on the Hound tile').toBeVisible();

    const after = await diver.readCharacter();
    expect(after.hollowGateRun?.runToken, 'a pet defeat never ends the run').toBe(dive.started.token);
    expect(after.hollowGateRun?.activeCombat ?? null).toBeNull();
    expect(after.hospitalized ?? false).toBe(false);
    expect(after.hp, 'the seal recoils 33% of max HP with the existing 1 HP floor').toBe(Math.max(1, before.hp - recoil));
    for (const currency of ['ryo', 'xp', 'auraDust', 'honorSeals', 'boneCharms', 'fateShards', 'hollowShards'] as const) {
        expect(after[currency] ?? 0, `${currency} is unchanged: nothing was paid`).toBe(before[currency] ?? 0);
    }
    expect(after.itemStacks ?? []).toEqual(before.itemStacks ?? []);

    // A withdrawn encounter no longer pins the diver to its tile.
    const stepBack = await stepOnDpad(page, dive.manifest.width, dive.hound, dive.plan.path[dive.plan.path.length - 2]);
    expect(stepBack.ambush ?? null, 'no ambush meets the step back').toBeNull();
    await expect(shrine.getByRole('gridcell', { name: new RegExp(`^${diver.name}, current location`) })).toBeVisible();
    await page.screenshot({ path: info.outputPath('hollow-gate-pet-defeat-shrine.png'), animations: 'disabled' });
    expect(pageErrors, 'no uncaught page errors').toEqual([]);
});

test('an actual zero-HP legacy pet result closes the shrine and stays in hospital after retry and reload', async ({ page, request }, info) => {
    test.setTimeout(240_000);
    const { diver, pageErrors } = await startDiver(page, request, info, 'legacy');
    const dive = await sendPetFromTheShrine(page, info, diver);
    const headers = { 'x-player-name': diver.name, 'x-player-token': diver.token };
    const read = await request.get(`/api/save/${diver.name}`, { headers });
    expect(read.status()).toBe(200);
    const legacy = await read.json() as Json & { character: SavedCharacter };
    const before = legacy.character;
    // Disposable local QA account only: reproduce an old zero-HP body with a
    // stranded pet binding. Keep the server-owned run and receipts unchanged.
    legacy.character = { ...before, hp: 0, hospitalized: false };
    const seeded = await request.post(`/api/save/${diver.name}?signal=1`, {
        headers: { 'x-admin-password': ADMIN }, data: legacy,
    });
    expect(seeded.status(), await seeded.text()).toBe(200);
    expect((await request.post(`/api/save/${diver.name}?ack=1`, { headers })).status()).toBe(200);
    const settled = await forfeitTheDuel(page, dive);
    expect(settled.ended).toBe(true);
    expect(settled.character.hp).toBe(0);
    await expect(page.locator('.hospital-screen--admitted')).toBeVisible();
    await expect(page.locator('.hollow-gate-shrine')).toHaveCount(0);
    const replay = await request.post('/api/hollow-gate/combat-settle', { headers,
        data: { playerName: diver.name, token: dive.started.token, runId: dive.encounter.runId, petReceipt: dive.opened.state.sessionId },
    });
    expect(replay.status(), await replay.text()).toBe(200);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.locator('.hospital-screen--admitted')).toBeVisible();
    const after = await diver.readCharacter();
    expect(after.hp).toBe(0);
    expect(after.hollowGateRun).toBeNull();
    expect(after.ryo).toBe(before.ryo);
    await page.screenshot({ path: info.outputPath('hollow-gate-ended-pet-hospital.png'), animations: 'disabled' });
    expect(pageErrors).toEqual([]);
});

type ResumeReply = {
    live: boolean;
    run: {
        token: string;
        floor: number;
        position: { x: number; y: number } | null;
        chosenAugmentId: string | null;
        visited: string | null;
        wanderers?: HollowGateWanderer[] | null;
        activeCombat: { runId: string; nodeId: string; floor: number; kind: string; mode?: string } | null;
    };
};

async function expectPrison(page: Page) {
    const shrine = page.locator('.underground-world--prison');
    await expect(shrine.locator('.hg-watch')).toContainText('The Drowned Prison');
    await expect(shrine.locator('.hg-watch')).toContainText('Gates 2/2');
    await expect(shrine.locator('.hg-cave-location')).toContainText('The Intake');
    await expect(shrine.locator('canvas.prison-terrain')).toHaveAttribute('data-material', 'slate');
    await expect(shrine.locator('.hg-hound-standing')).toHaveCount(0);
    await expect(shrine.locator('.hg-avatar[data-runner] .expedition-actor[data-ready]').first()).toBeVisible();
    const controls = shrine.getByRole('group', { name: 'Movement controls' }).getByRole('button');
    await expect(controls).toHaveCount(4);
    expect(await controls.evaluateAll(buttons => buttons.every(button => {
        const box = button.getBoundingClientRect();
        return box.width >= 44 && box.height >= 44;
    }))).toBe(true);
}

test('two first visits to the Drowned Prison spend separate keys and recover the shared patrol after reload', async ({ page, browser, request, baseURL }, info) => {
    test.setTimeout(240_000);
    const host = await startDiver(page, request, info, 'prison');
    const first = await enterDive(page, info, host.diver);
    const patrol = first.floorSeal.wanderers;
    expect(patrol?.[0]?.pursuit).toBe('tide');
    const wheels = patrol?.[0]?.sluices?.wheels;
    expect(new Set(wheels).size).toBe(2);
    await expectPrison(page);
    await page.locator('.hg-viewport').screenshot({ path: info.outputPath('fresh-prison.png') });

    const { viewport, isMobile, hasTouch } = info.project.use;
    const guestPage = await browser.newPage({ baseURL, viewport, isMobile, hasTouch, reducedMotion: 'reduce', serviceWorkers: 'block' });
    try {
        const guest = await startDiver(guestPage, request, info, 'prison');
        await hostRelay(page, guest.diver.name);
        const second = await enterDive(guestPage, info, guest.diver, host.diver.name);
        await expectPrison(guestPage);
        expect(second.started.token).not.toBe(first.started.token);
        expect(second.manifest).toEqual(first.manifest);
        expect(second.floorSeal.wanderers?.[0]?.sluices?.wheels).toEqual(wheels);
        const party = page.getByRole('complementary', { name: 'Exploration party' });
        const guestsParty = guestPage.getByRole('complementary', { name: 'Exploration party' });
        await expect(guestsParty).toContainText(host.diver.name);
        await expect(party).toContainText(guest.diver.name);
        await guestsParty.getByRole('button', { name: 'Help', exact: true }).click();
        await expect(party).toContainText('Needs help');
        await expect(page.locator('.hg-avatar-label').filter({ hasText: 'Needs help' })).toBeVisible();
        await page.locator('.hg-viewport').screenshot({ path: info.outputPath('prison-party.png') });

        // A step by the guest moves the common patrol without spending a
        // step or triggering a fight for the stationary host.
        const { width, spawn, walkable, nodes } = second.manifest;
        const from = spawn.y * width + spawn.x;
        const blocked = new Set(second.floorSeal.floorFeatures?.flatMap(f => f.cells));
        const neighbours = [from + width, from - width, from + 1, from - 1].filter(tile =>
            walkable[tile] === '1' && !blocked.has(tile) && Math.abs(tile % width - spawn.x) <= 1);
        const next = neighbours.find(tile => !nodes[tile]) ?? neighbours[0];
        expect(next, 'a fresh entry has an open route').toBeDefined();
        const moved = await stepOnDpad(guestPage, width, from, next!);
        const patrolTurn = (moved.wanderers as HollowGateWanderer[])[0].patrolAt;
        expect(patrolTurn).toBeGreaterThan(0);
        await expect(party).toContainText('Shared patrol');

        const reply = apiReply(page, '/api/hollow-gate/resume');
        await page.reload({ waitUntil: 'domcontentloaded' });
        const resume = await jsonOf<ResumeReply>(await reply, 'hollow-gate/resume');
        expect(resume.live).toBe(true);
        expect(resume.run.token).toBe(first.started.token);
        expect(resume.run.position).toEqual(first.manifest.spawn);
        expect(resume.run.chosenAugmentId).toBe(first.started.augmentOffers[0].id);
        expect(resume.run.wanderers?.[0]?.sluices?.wheels).toEqual(wheels);
        expect(resume.run.wanderers?.[0]?.patrolAt).toBe(patrolTurn);
        expect(resume.run.activeCombat).toBeNull();
        await expectPrison(page);
        await expect(party).toContainText(guest.diver.name);
        await expect(page.locator('#hg-intro-title')).toHaveCount(0);
        expect(guest.pageErrors).toEqual([]);
        expect(host.pageErrors).toEqual([]);
    } finally {
        await guestPage.close();
    }
});

test('a shinobi encounter reload resumes the same fight and its terminal result returns to the saved destination', async ({ page, request }, info) => {
    test.setTimeout(240_000);
    const { diver, pageErrors } = await startDiver(page, request, info, 'legacy');
    const dive = await reachHoundFromTheShrine(page, info, diver);
    const encounterReply = apiReply(page, '/api/hollow-gate/combat-start', body => body.mode === 'pve');
    await page.getByRole('button', { name: 'Fight as shinobi', exact: true }).click();
    const opened = await jsonOf<{ runId: string; session: { version: number } }>(await encounterReply, 'shinobi combat-start');
    await expect(page.locator('.mission-arena-fight')).toBeVisible();
    await page.screenshot({ path: info.outputPath('hollow-gate-shinobi-entry.png'), animations: 'disabled' });

    const resumedReply = apiReply(page, '/api/hollow-gate/combat-start', body => body.mode === 'pve', 150_000);
    await page.reload({ waitUntil: 'domcontentloaded' });
    const resumed = await jsonOf<{ runId: string; resumed: boolean }>(await resumedReply, 'shinobi reload');
    expect(resumed.runId).toBe(opened.runId);
    expect(resumed.resumed).toBe(true);
    await expect(page.locator('.app-shell[data-screen="hollowGateShrine"]')).toBeVisible();
    await expect(page.locator('.mission-arena-fight')).toBeVisible();

    const headers = { 'x-player-name': diver.name, 'x-player-token': diver.token };
    const stateReply = await request.get(`/api/solo-pve/state?sessionId=${opened.runId}&playerName=${diver.name}`, { headers });
    expect(stateReply.status()).toBe(200);
    const state = await stateReply.json();
    let allowSettle = false;
    await page.route('**/api/hollow-gate/combat-settle', async route => {
        if (!allowSettle) return route.fulfill({ status: 503, json: { error: 'Temporary local result outage.' } });
        return route.continue();
    });
    const abandoned = await request.post('/api/solo-pve/action', { headers, data: {
        playerName: diver.name, sessionId: opened.runId, type: 'abandon', expectedVersion: state.session.version,
        moveToken: `gate-abandon-${opened.runId}`,
    } });
    expect(abandoned.status(), await abandoned.text()).toBe(200);
    // Wait works even when the rolled augment seals retreat. The arena may
    // also learn the terminal state from a poll before this action lands.
    const result = page.getByRole('dialog', { name: 'Hollow Gate combat result', exact: true });
    const wait = page.locator('.mission-arena-fight').getByRole('button', { name: /Wait.*End turn/ });
    if (await wait.isEnabled()) await wait.click({ timeout: 1000 }).catch(async error => {
        if (!await result.isVisible()) throw error;
    });
    await expect(result.getByRole('button', { name: 'Retry', exact: true })).toBeVisible();
    await expect(result.getByRole('button', { name: 'Continue', exact: true })).toHaveCount(0);
    const settledReply = apiReply(page, '/api/hollow-gate/combat-settle');
    allowSettle = true;
    await result.getByRole('button', { name: 'Retry', exact: true }).click();
    const settled = await jsonOf<{ won: boolean; revived?: boolean; escaped?: boolean; reward: Record<string, number> }>(await settledReply, 'shinobi settle');
    expect(settled.won).toBe(false);
    expect(Object.values(settled.reward ?? {}).every(amount => amount === 0)).toBe(true);
    await result.getByRole('button', { name: 'Continue', exact: true }).click();
    await expect(page.locator('.mission-arena-fight')).toHaveCount(0);
    const saved = await diver.readCharacter();
    const survives = settled.revived || settled.escaped;
    await expect(page.locator('.app-shell')).toHaveAttribute('data-screen', survives ? 'hollowGateShrine' : 'hospital');
    if (survives) expect(saved.hollowGateRun?.runToken).toBe(dive.started.token);
    else { expect(saved.hollowGateRun ?? null).toBeNull(); expect(saved.hospitalized).toBe(true); }
    await page.screenshot({ path: info.outputPath('hollow-gate-shinobi-return.png'), animations: 'disabled' });
    expect(pageErrors).toEqual([]);
});

test('a lost terminal resume reply recovers stale positive browser HP on the next reload', async ({ page, request }, info) => {
    test.setTimeout(240_000);
    const { diver, pageErrors } = await startDiver(page, request, info, 'legacy');
    const dive = await sendPetFromTheShrine(page, info, diver);
    const headers = { 'x-player-name': diver.name, 'x-player-token': diver.token };
    const read = await request.get(`/api/save/${diver.name}`, { headers });
    const legacy = await read.json() as Json & { character: SavedCharacter & Json };
    const before = legacy.character;
    legacy.character = { ...before, hp: 0, hospitalized: false };
    const seeded = await request.post(`/api/save/${diver.name}?signal=1`, {
        headers: { 'x-admin-password': ADMIN }, data: legacy,
    });
    expect(seeded.status(), await seeded.text()).toBe(200);
    expect((await request.post(`/api/save/${diver.name}?ack=1`, { headers })).status()).toBe(200);

    // Simulate an old cached browser drawing only. The real server save stays
    // at zero HP, and both terminal resume requests execute on Express.
    await page.route(`**/api/save/${diver.name}*`, async route => {
        if (route.request().method() !== 'GET') return route.continue();
        const response = await route.fetch({ maxRetries: API_CONNECTION_RETRIES });
        const saved = await response.json() as Json & { character?: Json };
        if (saved.character) saved.character = { ...saved.character, hp: before.hp, hospitalized: false,
            hollowGateRun: before.hollowGateRun, lastHollowGateStart: before.lastHollowGateStart };
        await route.fulfill({ response, json: saved });
    });
    let lostReply = false;
    await page.route('**/api/hollow-gate/resume', async route => {
        if (lostReply) return route.continue();
        const response = await route.fetch({ maxRetries: API_CONNECTION_RETRIES });
        const terminal = await response.json() as Json;
        expect(terminal.ended).toBe(true);
        expect(terminal.token).toBe(dive.started.token);
        lostReply = true;
        await route.abort('failed');
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect.poll(() => lostReply, { timeout: 45_000 }).toBe(true);
    const committed = await diver.readCharacter();
    const replayReply = apiReply(page, '/api/hollow-gate/resume', () => true, 150_000);
    await page.reload({ waitUntil: 'domcontentloaded' });
    const replay = await jsonOf<Json>(await replayReply, 'terminal resume replay');
    expect(replay.ended).toBe(true);
    expect(replay.token).toBe(dive.started.token);
    await expect(page.locator('.hospital-screen--admitted')).toBeVisible();
    await expect(page.locator('.hollow-gate-shrine')).toHaveCount(0);
    const after = await diver.readCharacter();
    expect(after.hp).toBe(0);
    expect(after.hollowGateRun).toBeNull();
    expect(after.ryo).toBe(before.ryo);
    expect(after.hp).toBe(committed.hp);
    await page.screenshot({ path: info.outputPath('hollow-gate-resume-replay-hospital.png'), animations: 'disabled' });
    expect(pageErrors).toEqual([]);
});

test('a reload mid-duel returns to the shrine by itself and reopens the same Showdown session', async ({ page, request }, info) => {
    test.setTimeout(240_000);
    const { diver, pageErrors } = await startDiver(page, request, info, 'legacy');
    const dive = await sendPetFromTheShrine(page, info, diver);

    const resumeReply = apiReply(page, '/api/hollow-gate/resume', () => true, 150_000);
    const resumedEncounterReply = apiReply(page, '/api/hollow-gate/combat-start', (body) => body.mode === 'pet', 150_000);
    const resumedDuelReply = apiReply(page, '/api/pet/showdown', (body) => body.action === 'hollow-gate', 150_000);
    await page.reload({ waitUntil: 'domcontentloaded' });

    // The boot rebuilds the run from the server's sealed state (see the header),
    // with no World Map detour and no redrawn floor 1.
    const resume = await jsonOf<ResumeReply>(await resumeReply, 'hollow-gate/resume');
    expect(resume.live).toBe(true);
    expect(resume.run.token).toBe(dive.started.token);
    expect(resume.run.floor).toBe(1);
    expect(resume.run.position, 'the diver still stands on the Hound tile').toEqual(dive.houndTile);
    expect(resume.run.chosenAugmentId, 'the sealed augment comes back').toBe(dive.started.augmentOffers[0].id);
    expect(resume.run.activeCombat, 'the open duel comes back as a pet duel').toEqual({
        runId: dive.encounter.runId, nodeId: `floor:1:tile:${dive.hound}`, floor: 1, kind: dive.plan.kind, mode: 'pet',
    });
    for (const index of dive.plan.path) expect(resume.run.visited?.[index], `step ${index} of the walk is on record`).toBe('1');
    await expect(page.locator('.app-shell[data-screen="hollowGateShrine"]')).toBeVisible({ timeout: 45_000 });

    const resumedEncounter = await jsonOf<Dive['encounter']>(await resumedEncounterReply, 'combat-start after reload');
    expect(resumedEncounter.resumed, 'the shrine resumes the open encounter').toBe(true);
    expect(resumedEncounter.combatMode).toBe('pet');
    expect(resumedEncounter.runId).toBe(dive.encounter.runId);
    const resumed = await jsonOf<DuelOpen>(await resumedDuelReply, 'pet/showdown hollow-gate after reload');
    expect(resumed.resumed, 'the duel is reopened, not drawn again').toBe(true);
    expect(resumed.state.sessionId, 'same session').toBe(dive.opened.state.sessionId);
    expect(resumed.state.format, 'same format').toBe(dive.opened.state.format);
    expect(resumed.state.round, 'same round').toBe(dive.opened.state.round);
    expect(resumed.petIds, 'same fielded pets').toEqual(dive.opened.petIds);
    expect(resumed.state.enemy.map((fighter) => fighter.id), 'same Hounds').toEqual(dive.opened.state.enemy.map((fighter) => fighter.id));
    await expectDuelOnScreen(page, resumed.state, dive.size);
    await expect(page.getByRole('dialog', { name: 'Choose Your Hollow Gate Augment', exact: true }),
        'the sealed augment is not offered again').toHaveCount(0);

    // The reopened duel is the live one: conceding it settles the encounter.
    await forfeitTheDuel(page, dive);
    expect((await diver.readCharacter()).hollowGateRun?.runToken, 'the run survives the reload and the defeat').toBe(dive.started.token);

    // The rebuilt board is the explored one: the diver where they stood, and
    // every tile of the walk still known.
    const shrine = page.locator('.hollow-gate-shrine');
    await expect(shrine.getByRole('grid', { name: 'Floor 1 dungeon grid' })).toBeVisible();
    await expect(shrine.getByRole('gridcell', {
        name: `${diver.name}, current location, row ${dive.houndTile.y + 1}, column ${dive.houndTile.x + 1}`,
    })).toBeVisible();
    for (const index of dive.plan.path) {
        const row = Math.floor(index / dive.manifest.width) + 1;
        const column = (index % dive.manifest.width) + 1;
        await expect(shrine.getByRole('gridcell', { name: `Unknown tile, row ${row}, column ${column}`, exact: true }),
            `the walked tile at row ${row}, column ${column} is remembered`).toHaveCount(0);
    }
    await page.screenshot({ path: info.outputPath('hollow-gate-reload-restored-shrine.png'), animations: 'disabled' });
    expect(pageErrors, 'no uncaught page errors').toEqual([]);
});
