import { expect, test, type Page } from '@playwright/test';
import { expectUiAuditBoot, installUiAuditRuntime, uiAuditSave } from './helpers/ui-audit-runtime';
import { CATACOMBS_FLOOR_DEPTH, catacombsBoard, catacombsFloors, catacombsStairArrival } from '../../shared/catacombs';
import { catacombsBossTiles } from '../../shared/catacombs-boss';
import { catacombsHealChoices } from '../../shared/catacombs-professions';
import { CHRONICLE_FIXED_FALLBACK_DECK, createMatch, projectMatchForViewer } from '../../shared/chronicle-duel';

const SEED = 'catacombs-e2e-seed';
const RUN_ID = `tower-${'a'.repeat(32)}`;
const ME = 'auditninja';
const floors = catacombsFloors(SEED);
/** Where the first stair down of floor 1 lands on floor 2. The teammate waits there. */
const mateAt = catacombsStairArrival(floors['1'], floors['2'], floors['1'].downs[0], 'down')!;

/** Floor 1's two bosses stand here: the first is the one these tests walk to. */
const [BOSS_TILE, SECOND_BOSS_TILE] = catacombsBossTiles(catacombsBoard(SEED, 1, CATACOMBS_FLOOR_DEPTH), 2) as [number, number];
const BOSS_NAME = 'The Ossuary Warden';
type MockCall = { by: string; closesAt: number; joined: string[]; fightRunId: string | null };

/** The server side of the Catacombs, in the page: a party of two and one run. */
async function mockCatacombs(page: Page, options: { level?: number; runsToday?: number; started?: boolean; clan?: string; at?: number; waitingAt?: number; mateHp?: number; spent?: number; call?: MockCall; mobAt?: number; mobCard?: boolean; hp?: number; closed?: boolean; party?: boolean; damageFirstReceipt?: boolean } = {}) {
    const level = options.level ?? 85;
    const floor1 = floors['1'];
    const tile = options.at ?? floor1.downs[0];
    const downAt = { x: tile % floor1.width, y: Math.floor(tile / floor1.width) };
    const state = {
        ready: false,
        started: options.started === true,
        position: { floor: 1, ...downAt, stepVersion: 0 },
        steps: [] as Array<Record<string, unknown>>,
        call: options.call ?? null as MockCall | null,
        knockedOutUntil: null as number | null,
        hp: options.hp ?? null as number | null,
        healed: [] as string[],
        healSpent: options.spent ?? 0,
        mateHp: options.mateHp ?? null as number | null,
        heals: [] as Array<Record<string, unknown>>,
        mob: options.mobAt === undefined ? null : { tile: options.mobAt, by: null as string | null, fights: 0, dead: false },
        meets: [] as string[],
        over: false,
        chests: [] as string[],
        shards: 100,
        orders: [] as Array<Record<string, unknown>>,
    };
    // The Hollow Shard shop: two shelves, one this wallet can pay for.
    const shelves = () => [
        { id: 'shuriken', name: 'Shuriken', description: 'Five Shuriken.', cost: 20, limit: { kind: 'weekly', count: 10 }, reward: { kind: 'items', itemId: 'thrown-shuriken', count: 5 },
            bought: state.orders.length, remaining: 10 - state.orders.length },
        { id: 'elite-card-pack', name: 'Elite Card Pack', description: 'One Elite card pack.', cost: 300, limit: { kind: 'weekly', count: 3 }, reward: { kind: 'cardPack', pack: 'epic' }, bought: 0, remaining: 3 },
    ];
    await page.route(url => url.pathname === '/api/catacombs/shop', async route => {
        if (route.request().method() !== 'POST') return route.fulfill({ json: { ok: true, shards: state.shards, items: shelves() } });
        const order = route.request().postDataJSON();
        const replayed = state.orders.some(row => row.requestId === order.requestId);
        if (!replayed) {
            state.orders.push(order);
            state.shards -= 20;
            if (options.damageFirstReceipt && state.orders.length === 1) return route.fulfill({ json: { ok: true } });
        }
        await route.fulfill({ json: { ok: true, item: shelves()[0], replayed, bought: state.orders.length, remaining: 10 - state.orders.length, shards: state.shards,
            character: { ...uiAuditSave().character, hollowShards: state.shards }, _saveVersion: 2, reveal: { kind: 'items', itemId: 'thrown-shuriken', count: 5 } } });
    });
    const envelope = () => ({
        party: state.started || options.party === false ? null : {
            id: `tp-${'b'.repeat(24)}`, inviteCode: 'CRYPT7', hostSlug: ME, status: 'forming', version: state.ready ? 2 : 1, runId: null, min: 2, max: 3,
            members: [{ slug: ME, displayName: 'AuditNinja', ready: state.ready }, { slug: 'kaede', displayName: 'Kaede', ready: true }],
            invitedSlugs: [], canStart: state.ready,
        },
        invitations: [],
        entry: { slug: ME, minLevel: 50, level, eligible: level >= 50, clan: options.clan ?? 'Ember Court', runsToday: options.runsToday ?? 0, runsPerDay: 2, activeRunId: state.started ? RUN_ID : null,
            activeRunEndsAt: state.started ? Date.now() + 29 * 60_000 : null, closed: options.closed === true },
    });
    const run = () => ({
        id: RUN_ID, seed: SEED, floorDepth: CATACOMBS_FLOOR_DEPTH, startedAt: Date.now() - 60_000, endsAt: Date.now() + 29 * 60_000, now: Date.now(), status: state.over ? 'settled' : 'active',
        members: [
            { slug: ME, displayName: 'AuditNinja', floor: state.position.floor, x: state.position.x, y: state.position.y, left: false, points: state.over ? 57 : 0 },
            ...(options.waitingAt == null ? [
                { slug: 'kaede', displayName: 'Kaede', floor: 2, x: mateAt % floors['2'].width, y: Math.floor(mateAt / floors['2'].width), left: false, starterWorldModel: 'starter-two', points: state.over ? 9 : 0 },
            ] : ['Kaede', 'Sora'].map(displayName => ({
                slug: displayName.toLowerCase(), displayName, floor: 1, left: false, starterWorldModel: 'starter-two',
                hp: displayName === 'Kaede' ? state.mateHp : null,
                x: options.waitingAt! % floor1.width, y: Math.floor(options.waitingAt! / floor1.width),
            }))),
        ],
        visited: {},
        you: { slug: ME, ...state.position, hp: state.hp, fightRunId: null, knockedOutUntil: state.knockedOutUntil,
            mobId: state.mob?.by ? 'm1-1' : null, mobFight: null, mobKills: state.mob?.dead ? 1 : 0, points: state.over ? 57 : state.mob?.dead ? 3 : state.chests.length * 5, paid: state.over ? 5 : null, healed: state.healed, healChakraSpent: state.healSpent,
            clanCredit: state.over ? { objective: 'Clear the Catacombs', points: 24 } : null },
        chests: state.chests,
        // One mob that stands on its tile (a road of one tile).
        mobs: state.mob && !state.mob.dead ? [{ id: 'm1-1', floor: 1, kind: 'combat', look: 'robber', path: [state.mob.tile], phase: 0,
            tile: state.mob.by ? state.mob.tile : null, by: state.mob.by }] : [],
        bosses: {
            '1': { bossId: 'ossuary-warden', name: BOSS_NAME, floor: 1, tile: BOSS_TILE, defeated: false, call: state.call },
            '1b': { bossId: 'gravedigger', name: 'The Gravedigger', floor: 1, tile: SECOND_BOSS_TILE, defeated: false, call: null },
        },
    });
    // The boss: a call, a join, and a fight this mock ends at once as a loss (the fight itself is the Tower's screen).
    await page.route(url => url.pathname === '/api/catacombs/boss', async route => {
        const body = route.request().postDataJSON();
        if (body.action === 'call') state.call = { by: ME, closesAt: Date.now() + (body.solo ? 0 : 3000), joined: [ME], fightRunId: null };
        if (body.action === 'join' && state.call) state.call = { ...state.call, joined: [...state.call.joined, ME] };
        if (body.action === 'fight') {
            if (!state.call || Date.now() < state.call.closesAt) return route.fulfill({ status: 409, json: { error: 'The call is still open for teammates.', errorCode: 'call-waiting' } });
            state.call = null;
            state.knockedOutUntil = Date.now() + 60_000;
            state.hp = 5000;
            state.position = { floor: 1, x: floor1.spawn.x, y: floor1.spawn.y, stepVersion: state.position.stepVersion + 1 };
        }
        await route.fulfill({ json: { ok: true, run: run() } });
    });
    // A mob: the meeting is accepted, the first fight request is refused, and the second is won at once (the fight itself is another screen).
    await page.route(url => url.pathname === '/api/catacombs/mob', async route => {
        const body = route.request().postDataJSON();
        const mob = state.mob!;
        if (body.action === 'meet') { state.meets.push(body.mobId); mob.by = ME; return route.fulfill({ json: { ok: true, mobId: 'm1-1', run: run() } }); }
        // A card mob: the fight is a card duel, which the game's own duel screen draws.
        if (body.action === 'fight' && options.mobCard) return route.fulfill({ json: { ok: true, fight: { kind: 'card', id: 'catacombs-card-1', name: 'Grave Robber' }, run: run() } });
        if (body.action === 'fight' && (mob.fights += 1) === 1) return route.fulfill({ status: 409, json: { error: 'Finish your other battle first.', errorCode: 'member-busy' } });
        mob.by = null; mob.dead = true;
        await route.fulfill({ json: { ok: true, run: run() } });
    });
    // The nearby clanmate has a different maximum from the Healer.
    await page.route(url => url.pathname === '/api/catacombs/heal', async route => {
        const request = route.request();
        const body = request.method() === 'GET' ? null : request.postDataJSON();
        const target = body?.target ?? new URL(request.url()).searchParams.get('target') ?? ME;
        const maxHp = target === ME ? 9_000 : 12_003;
        const hp = (target === ME ? state.hp : state.mateHp) ?? maxHp;
        const chakraLeft = 9_000 - state.healSpent;
        const choices = catacombsHealChoices(hp, maxHp, chakraLeft);
        if (!body) return route.fulfill({ json: { ok: true, target, hp, maxHp, chakraLeft, choices } });
        state.heals.push(body);
        const choice = choices.find(p => p.percent === body.percent);
        if (!choice || body.expectedHp !== hp || body.expectedMaxHp !== maxHp || body.expectedChakra !== chakraLeft)
            return route.fulfill({ status: 409, json: { error: 'Health changed.', errorCode: 'heal-changed' } });
        const { restored, cost } = choice;
        const next = hp + restored < maxHp ? hp + restored : null;
        if (target === ME) state.hp = next;
        else state.mateHp = next;
        state.healSpent += cost;
        await route.fulfill({ json: { ok: true, heal: { target, restored, cost, chakraLeft: chakraLeft - cost }, run: run() } });
    });
    await page.route(url => url.pathname === '/api/catacombs/party', async route => {
        if (route.request().method() === 'POST') {
            const body = route.request().postDataJSON();
            if (body.action === 'ready') state.ready = true;
            if (body.action === 'unready') state.ready = false;
        }
        await route.fulfill({ json: envelope() });
    });
    await page.route(url => url.pathname === '/api/catacombs/start', async route => {
        state.started = true;
        await route.fulfill({ json: { run: run() } });
    });
    // A closed run is no longer the member's active one: it is read by the id the browser was last in.
    await page.route(url => url.pathname === '/api/catacombs/state', route => route.fulfill({ json: {
        run: state.started && (!state.over || new URL(route.request().url()).searchParams.get('runId') === RUN_ID) ? run() : null } }));
    await page.route(url => url.pathname === '/api/catacombs/step', async route => {
        const body = route.request().postDataJSON();
        state.steps.push(body);
        const here = floors[String(state.position.floor)];
        if (body.stairs === 'down') {
            const next = floors[String(state.position.floor + 1)];
            const arrival = catacombsStairArrival(here, next, state.position.y * here.width + state.position.x, 'down');
            expect(arrival).not.toBeNull();
            state.position = { floor: next.floor, x: arrival! % next.width, y: Math.floor(arrival! / next.width), stepVersion: state.position.stepVersion + 1 };
        } else {
            expect([body.floor, body.fromX, body.fromY]).toEqual([state.position.floor, state.position.x, state.position.y]);
            expect(Math.abs(body.toX - body.fromX) + Math.abs(body.toY - body.fromY)).toBe(1);
            expect(here.walkable[body.toY * here.width + body.toX]).toBe('1');
            state.position = { floor: body.floor, x: body.toX, y: body.toY, stepVersion: state.position.stepVersion + 1 };
        }
        // A chest under the member opens once, for 5 points.
        const now = floors[String(state.position.floor)];
        const key = `${state.position.floor}:${state.position.y * now.width + state.position.x}`;
        const chest = now.chests?.includes(state.position.y * now.width + state.position.x) && !state.chests.includes(key) ? { key, points: 5 } : null;
        if (chest) state.chests.push(key);
        // The Keeper under a wounded member heals them once.
        const healed = !!now.keepers?.includes(state.position.y * now.width + state.position.x) && state.hp !== null && !state.healed.includes(key);
        if (healed) { state.healed.push(key); state.hp = null; }
        await route.fulfill({ json: { ok: true, position: state.position, endsAt: Date.now() + 29 * 60_000, ...(chest ? { chest } : {}), ...(healed ? { healed: true } : {}) } });
    });
    return state;
}

/** Owner review captures (CATACOMBS_SHOTS=1): the real viewport of each project, into the gitignored evidence folder. */
async function capture(page: Page, project: string, name: string) {
    if (!process.env.CATACOMBS_SHOTS) return;
    await page.waitForTimeout(2500);   // the room paintings decode
    await page.screenshot({ path: `../.ci-evidence/catacombs/${project}-${name}.png` });
}

test('a party readies up and its leader starts the run', async ({ page }, testInfo) => {
    const runtime = await installUiAuditRuntime(page, uiAuditSave());
    await mockCatacombs(page);
    await expectUiAuditBoot(page, runtime, 'catacombs');

    const lobby = page.getByRole('region', { name: 'The Catacombs' });
    await expect(lobby.getByTestId('catacombs-runs')).toHaveText('2 of 2 runs left today');
    await expect(lobby.getByLabel('Invite a clanmate')).toBeVisible();
    await expect(lobby).not.toContainText('CRYPT7');
    await expect(lobby.getByRole('list', { name: 'Party members' })).toContainText('Kaede');
    const enter = lobby.getByRole('button', { name: 'Enter the Catacombs' });
    await expect(enter).toBeDisabled();
    await lobby.getByRole('button', { name: 'Ready', exact: true }).click();
    await expect(enter).toBeEnabled();
    await capture(page, testInfo.project.name, 'ready-room');
    await enter.click();
    await expect(page.getByTestId('catacombs-run').getByTestId('catacombs-floor')).toHaveText(`Floor 1 of ${CATACOMBS_FLOOR_DEPTH}`);
});

test('a member returns to the run in progress, takes the stairs and walks a step', async ({ page }, testInfo) => {
    const runtime = await installUiAuditRuntime(page, uiAuditSave());
    const state = await mockCatacombs(page, { started: true });
    await expectUiAuditBoot(page, runtime, 'catacombs');

    const runView = page.getByTestId('catacombs-run');
    await expect(runView.getByTestId('catacombs-floor')).toHaveText(`Floor 1 of ${CATACOMBS_FLOOR_DEPTH}`);
    await expect(runView.getByTestId('catacombs-timer')).toHaveText(/^2[89]:\d\d$/);
    await expect(runView.getByRole('list', { name: 'Party' })).toContainText('Kaede floor 2');
    await expect(runView.locator('.cavern-stair-flame[data-direction="descend"]').first()).toBeVisible();
    // The HUD and the floor fit the screen together, with no sideways scroll.
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    await capture(page, testInfo.project.name, 'floor-1-stairs');

    // The member starts on the stair down: the HUD offers it, and the next floor opens at its arrival tile.
    await runView.getByTestId('catacombs-stairs').click();
    await expect(runView.getByTestId('catacombs-floor')).toHaveText(`Floor 2 of ${CATACOMBS_FLOOR_DEPTH}`);
    await expect(runView.locator('.cavern-stair-flame[data-direction="exit"]').first()).toBeVisible();
    expect(state.steps.at(-1)).toMatchObject({ runId: RUN_ID, stairs: 'down' });
    // The teammate waiting on floor 2 is drawn there by name.
    await expect(runView.locator('.hg-avatar-label')).toContainText('Kaede');
    await capture(page, testInfo.project.name, 'floor-2-teammate');

    // One step to a free neighbour of the arrival tile, checked by the mocked server above.
    const floor2 = floors['2'];
    const [x, y] = [mateAt % floor2.width, Math.floor(mateAt / floor2.width)];
    const [toX, toY] = [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]].find(([nx, ny]) => floor2.walkable[ny * floor2.width + nx] === '1')!;
    await runView.getByRole('gridcell', { name: new RegExp(`, row ${toY + 1}, column ${toX + 1}$`) }).click();
    await expect(runView.locator('[aria-current="location"]')).toHaveAttribute('aria-label', new RegExp(`row ${toY + 1}, column ${toX + 1}$`));
    await expect.poll(() => state.steps.at(-1)).toMatchObject({ floor: 2, fromX: x, fromY: y, toX, toY });

    // Leaving asks first.
    await runView.getByRole('button', { name: 'Leave', exact: true }).click();
    await expect(runView.getByRole('status')).toContainText("still counts as one of today's runs");
    await runView.getByRole('button', { name: 'Stay' }).click();
    await expect(runView.getByRole('button', { name: 'Leave', exact: true })).toBeVisible();
});

test('a member on the boss tile calls the party, and a lost fight knocks them out to the stairs', async ({ page }, testInfo) => {
    const runtime = await installUiAuditRuntime(page, uiAuditSave());
    const state = await mockCatacombs(page, { started: true, at: BOSS_TILE });
    await expectUiAuditBoot(page, runtime, 'catacombs');

    const runView = page.getByTestId('catacombs-run');
    // The boss is named on its tile, and the HUD offers the call and the solo fight.
    await expect(runView.locator('[aria-current="location"]')).toHaveAttribute('aria-label', /current location/);
    await expect(runView.getByTestId('catacombs-boss-solo')).toBeVisible();
    await capture(page, testInfo.project.name, 'boss-tile');
    await runView.getByTestId('catacombs-boss-call').click();
    await expect(runView.getByTestId('catacombs-boss-wait')).toHaveText(/^The fight begins in 0:0\d$/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);

    // The call closes, the browser asks for the fight by itself, and the mocked fight is lost.
    const knockout = runView.getByTestId('catacombs-knockout');
    await expect(knockout).toHaveText(/^You are knocked out\. You wake in (1:00|0:5\d)\.$/, { timeout: 15_000 });
    await expect(runView.getByTestId('catacombs-hp')).toHaveText(/^Health 5,000 \/ [\d,]+$/);
    const floor1 = floors['1'];
    await expect(runView.locator('[aria-current="location"]')).toHaveAttribute('aria-label',
        new RegExp(`row ${floor1.spawn.y + 1}, column ${floor1.spawn.x + 1}$`));
    await capture(page, testInfo.project.name, 'knocked-out');
    // Knocked out, a tap on the floor sends no step.
    const sent = state.steps.length;
    const { x, y } = floor1.spawn;
    const [toX, toY] = [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]].find(([nx, ny]) => floor1.walkable[ny * floor1.width + nx] === '1')!;
    await runView.getByRole('gridcell', { name: new RegExp(`, row ${toY + 1}, column ${toX + 1}$`) }).click();
    await page.waitForTimeout(600);
    expect(state.steps.length).toBe(sent);
});

test('a teammate\'s call can be joined from the same floor', async ({ page }) => {
    const runtime = await installUiAuditRuntime(page, uiAuditSave());
    await mockCatacombs(page, { started: true, call: { by: 'kaede', closesAt: Date.now() + 60_000, joined: ['kaede'], fightRunId: null } });
    await expectUiAuditBoot(page, runtime, 'catacombs');

    const runView = page.getByTestId('catacombs-run');
    await expect(runView.getByRole('status').filter({ hasText: 'calling the party' })).toHaveText(`Kaede is calling the party to fight ${BOSS_NAME}.`);
    await runView.getByTestId('catacombs-boss-join').click();
    await expect(runView.getByTestId('catacombs-boss-wait')).toHaveText(/^The fight begins in 0:\d\d$/);
});

test('a roaming mob catches a member beside it, holds them, and is gone once beaten', async ({ page }, testInfo) => {
    const floor1 = floors['1'];
    const start = floor1.downs[0];
    const beside = [start + 1, start - 1, start + floor1.width, start - floor1.width].find(tile => floor1.walkable[tile] === '1')!;
    const runtime = await installUiAuditRuntime(page, uiAuditSave());
    const state = await mockCatacombs(page, { started: true, mobAt: beside });
    await expectUiAuditBoot(page, runtime, 'catacombs');

    const runView = page.getByTestId('catacombs-run');
    // The mob is drawn by name, and touching it is reported to the server, which holds the member.
    await expect(runView.locator('.hg-wanderer.is-hostile .hg-avatar-label')).toContainText('Grave Robber');
    await expect(runView.getByTestId('catacombs-mob-caught')).toHaveText('Grave Robber has caught you. You cannot walk on until the fight is over.');
    expect(state.meets[0]).toBe('m1-1');
    // This screen opens here without the world map: the member's figure must still stand on its own tile, not in the grid's flow.
    expect(await runView.locator('.hg-avatar:not(.hg-wanderer)').evaluate(el => getComputedStyle(el).position)).toBe('absolute');
    await expect(runView.getByTestId('catacombs-stairs')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    await capture(page, testInfo.project.name, 'mob-caught');
    // Held, a tap on the floor sends no step.
    await runView.getByRole('gridcell', { name: new RegExp(`, row ${Math.floor(beside / floor1.width) + 1}, column ${beside % floor1.width + 1}$`) }).click({ force: true });
    await page.waitForTimeout(600);
    expect(state.steps.length).toBe(0);

    await expect(runView.getByTestId('catacombs-points')).toHaveText('Points 0');
    await runView.getByTestId('catacombs-mob-fight').click();
    await expect(runView.getByTestId('catacombs-points')).toHaveText('Points 3');
    await expect(runView.locator('.hg-wanderer.is-hostile')).toHaveCount(0);
    await expect(runView.getByTestId('catacombs-stairs')).toBeVisible();
});

test('a card mob fight fills the window, like a duel in the Card Hall', async ({ page }) => {
    const floor1 = floors['1'];
    const start = floor1.downs[0];
    const beside = [start + 1, start - 1, start + floor1.width, start - floor1.width].find(tile => floor1.walkable[tile] === '1')!;
    const runtime = await installUiAuditRuntime(page, uiAuditSave());
    await mockCatacombs(page, { started: true, mobAt: beside, mobCard: true });
    // The duel the server holds for this mob, as the duel screen reads it.
    const duelState = createMatch('AuditNinja', CHRONICLE_FIXED_FALLBACK_DECK, 'Grave Robber', CHRONICLE_FIXED_FALLBACK_DECK, () => 0);
    await page.route('**/api/card-clash/**', route => route.fulfill({ json: { ok: true, matchId: 'catacombs-card-1',
        session: { ...projectMatchForViewer(duelState, 'p1'), matchId: 'catacombs-card-1', aiDifficulty: 'medium' } } }));
    await expectUiAuditBoot(page, runtime, 'catacombs');

    const duel = page.locator('.catacombs .chronicle-shell--duel-active');
    await expect(duel).toBeVisible();
    // The Catacombs page is a centered 1180px column. The duel must not sit inside it.
    const box = await duel.evaluate(el => { const r = el.getBoundingClientRect(); return { x: Math.round(r.x), width: Math.round(r.width), view: document.documentElement.clientWidth }; });
    // (Some shells keep a few pixels of edge around the stage, as they do around the Card Hall's duel.)
    expect(box.x).toBeLessThanOrEqual(8);
    expect(box.view - box.width).toBeLessThanOrEqual(16);
    if (process.env.CATACOMBS_CARD_SHOT) { await page.setViewportSize({ width: 1688, height: 1300 }); await page.waitForTimeout(1500); await page.screenshot({ path: process.env.CATACOMBS_CARD_SHOT }); }
});

test('a run that ends shows each member\'s points and what this member was paid', async ({ page }, testInfo) => {
    test.setTimeout(90_000);
    const runtime = await installUiAuditRuntime(page, uiAuditSave());
    const state = await mockCatacombs(page, { started: true });
    await expectUiAuditBoot(page, runtime, 'catacombs');
    await expect(page.getByTestId('catacombs-run').getByTestId('catacombs-floor')).toHaveText(`Floor 1 of ${CATACOMBS_FLOOR_DEPTH}`);

    state.over = true;
    const summary = page.getByTestId('catacombs-ended');
    await expect(summary).toBeVisible({ timeout: 30_000 });
    await expect(summary).toContainText('AuditNinja');
    await expect(summary).toContainText('57');
    await expect(summary).toContainText('Kaede');
    await expect(summary.getByTestId('catacombs-paid')).toContainText('5 Hollow Shards');
    await expect(summary.getByTestId('catacombs-clan-credit')).toHaveText("Your boss kills added 24 points to your clan's objective, Clear the Catacombs.");
    await capture(page, testInfo.project.name, 'run-over');
});

test('a chest pays its points to the member who steps on it and stays open', async ({ page }, testInfo) => {
    const floor1 = floors['1'];
    const chest = floor1.chests![0];
    const beside = [chest + 1, chest - 1, chest + floor1.width, chest - floor1.width].find(tile => floor1.walkable[tile] === '1')!;
    const runtime = await installUiAuditRuntime(page, uiAuditSave());
    const state = await mockCatacombs(page, { started: true, at: beside });
    await expectUiAuditBoot(page, runtime, 'catacombs');

    const runView = page.getByTestId('catacombs-run');
    const cell = runView.getByRole('gridcell', { name: new RegExp(`^Chest, row ${Math.floor(chest / floor1.width) + 1}, column ${chest % floor1.width + 1}$`) });
    await expect(cell.getByTestId('catacombs-chest')).toBeVisible();
    await capture(page, testInfo.project.name, 'chest');
    await cell.click();
    // The game's reward reveal opens the chest and names what it held.
    const reveal = page.getByRole('dialog', { name: 'Burial chest reward reveal' });
    await expect(reveal.getByRole('status', { name: 'Items received' })).toContainText('Run points');
    await expect(reveal.getByRole('status', { name: 'Items received' })).toContainText('+5');
    await capture(page, testInfo.project.name, 'chest-reveal');
    await reveal.getByRole('button', { name: 'Walk on' }).click();
    await expect(reveal).toBeHidden();
    await expect(runView.getByTestId('catacombs-points')).toHaveText('Points 5');
    expect(state.chests).toEqual([`1:${chest}`]);
    await capture(page, testInfo.project.name, 'chest-open');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
});

test('a mob that catches a member at a chest takes the reveal away for good', async ({ page }, testInfo) => {
    const floor1 = floors['1'];
    const chest = floor1.chests![0];
    const beside = [chest + 1, chest - 1, chest + floor1.width, chest - floor1.width].find(tile => floor1.walkable[tile] === '1')!;
    // The mob stands on the far side of the chest: out of reach of the start, touching the chest tile.
    const runtime = await installUiAuditRuntime(page, uiAuditSave());
    const state = await mockCatacombs(page, { started: true, at: beside, mobAt: 2 * chest - beside });
    await expectUiAuditBoot(page, runtime, 'catacombs');

    const runView = page.getByTestId('catacombs-run');
    const reveal = page.getByRole('dialog', { name: 'Burial chest reward reveal' });
    await page.waitForTimeout(1800);
    expect(state.meets).toEqual([]);
    await runView.getByRole('gridcell', { name: new RegExp(`^Chest, row ${Math.floor(chest / floor1.width) + 1}, column ${chest % floor1.width + 1}$`) }).click();
    await expect(runView.getByTestId('catacombs-mob-caught')).toBeVisible();
    await expect(reveal).toBeHidden();
    await capture(page, testInfo.project.name, 'chest-mob');
    expect(state.chests).toEqual([`1:${chest}`]);
    // Once the mob is beaten the reveal does not come back, and the member walks on.
    await runView.getByTestId('catacombs-mob-fight').click();
    await expect(runView.locator('.hg-wanderer.is-hostile')).toHaveCount(0);
    await page.waitForTimeout(1200);
    await expect(reveal).toBeHidden();
});

test('the Shrine Keeper heals a wounded member once and looks the same after', async ({ page }, testInfo) => {
    await checkKeeper(page, testInfo.project.name, 'animated');
});

test('the Shrine Keeper still heals and stays visible when the pose strip fails', async ({ page }, testInfo) => {
    // Match the automatic retry with its cache-busting query as well.
    await page.route(url => url.pathname === '/underground/actors/catacombs-keeper-idle-v1.webp', route => route.abort());
    await checkKeeper(page, testInfo.project.name, 'fallback');
});

test('a full party can gather at the Shrine Keeper without hiding him', async ({ page }, testInfo) => {
    await checkKeeper(page, testInfo.project.name, 'party');
});

async function checkKeeper(page: Page, project: string, mode: 'animated' | 'fallback' | 'party') {
    const floor1 = floors['1'];
    const keeper = floor1.keepers![0];
    const beside = [keeper + 1, keeper - 1, keeper + floor1.width, keeper - floor1.width].find(tile => floor1.walkable[tile] === '1')!;
    const runtime = await installUiAuditRuntime(page, uiAuditSave());
    const state = await mockCatacombs(page, { started: true, at: beside, hp: 4000, waitingAt: mode === 'party' ? keeper : undefined });
    await expectUiAuditBoot(page, runtime, 'catacombs');

    const runView = page.getByTestId('catacombs-run');
    const cell = runView.getByRole('gridcell', { name: new RegExp(`^Shrine Keeper, row ${Math.floor(keeper / floor1.width) + 1}, column ${keeper % floor1.width + 1}$`) });
    await expect(cell.getByTestId('catacombs-npc')).toBeAttached();
    // Stepping onto the Keeper renames his tile to the member's current location.
    const actor = runView.locator('[data-actor="catacombs-keeper"]');
    const still = runView.getByTestId('catacombs-npc');
    const animated = mode !== 'fallback';
    const figure = animated ? actor : still;
    const painting = animated ? actor.locator('.actor-rest') : still;
    const shot = mode === 'animated' ? 'keeper' : 'keeper-' + mode;
    const visitors = runView.locator('.hg-avatar:not(.hg-wanderer)');
    await expect(visitors).toHaveCount(mode === 'party' ? 3 : 1);
    if (!animated) await expect(actor.locator('.actor-rest')).toHaveAttribute('data-image-guard', 'failed');
    async function expectKeeper() {
        await expect(figure).toBeVisible();
        await expect(figure).toBeInViewport();
        await expect(figure).toHaveCSS('opacity', '1');
        await expect(painting).toBeVisible();
        await painting.evaluate(image => (image as HTMLImageElement).decode());
        if (animated) await expect(still).toHaveCSS('opacity', '0');
        else await expect(actor).toBeHidden();
    }
    const hp = runView.getByTestId('catacombs-hp');
    await expect(hp).toHaveText('Health 4,000 / 9,000');
    await expectKeeper();
    await capture(page, project, shot);
    if (mode === 'animated') {
        // The painted figure can be tapped directly as well as the floor at his feet.
        await figure.scrollIntoViewIfNeeded();
        const bounds = (await figure.boundingBox())!;
        await page.mouse.click(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
    } else await cell.click();
    await expect(runView.getByRole('status').filter({ hasText: 'Keeper' })).toHaveText('The Keeper restores you to full health.');
    expect(state.healed).toEqual([`1:${keeper}`]);
    await expect(hp).toHaveText('Health 9,000 / 9,000');
    await expectKeeper();
    // Visibility alone misses a player painted directly over the Keeper.
    await expect.poll(async () => {
        const seat = (await figure.boundingBox())!;
        return visitors.evaluateAll((members, box) => members.every(member => {
            const body = member.getBoundingClientRect();
            const dx = Math.abs(body.x + body.width / 2 - box.x - box.width / 2);
            return dx > (body.width + box.width) * .35 || body.top > box.y + box.height - 4;
        }), seat);
    }).toBe(true);
    await capture(page, project, shot + '-healed');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
}

test('a wounded Healer heals themselves between fights, and nobody else is offered it', async ({ page }) => {
    // The audit save is a Healer with 9,000 health.
    const runtime = await installUiAuditRuntime(page, uiAuditSave());
    const state = await mockCatacombs(page, { started: true, hp: 8000 });
    await expectUiAuditBoot(page, runtime, 'catacombs');

    const runView = page.getByTestId('catacombs-run');
    const button = runView.getByTestId('catacombs-heal');
    await button.click();
    const dialog = runView.getByRole('dialog', { name: 'Healing arts' });
    await expect(dialog.getByTestId('catacombs-heal-self')).toHaveAttribute('aria-pressed', 'true');
    await expect(dialog.getByTestId('catacombs-heal-mate')).toHaveCount(0);
    await expect(dialog.getByTestId('catacombs-treat-50')).toHaveCount(0);
    const full = dialog.getByTestId('catacombs-treat-100');
    await expect(full).toContainText('+1,000 HP');
    await expect(full).toContainText('200 chakra');
    expect(state.heals).toHaveLength(0);
    await full.click();
    await expect(runView.getByRole('status').filter({ hasText: 'You heal yourself' })).toContainText('for 200 chakra.');
    expect(state.heals).toHaveLength(1);
    expect(state.heals[0].target).toBeUndefined();
    // At full health the offer is gone.
    await expect(button).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
});

test('healing shows both prices, follows the selected teammate and cancels with no spend', async ({ page }, info) => {
    const runtime = await installUiAuditRuntime(page, uiAuditSave());
    const state = await mockCatacombs(page, { started: true, hp: 1_000, mateHp: 1_000, waitingAt: floors['1'].downs[0] });
    await expectUiAuditBoot(page, runtime, 'catacombs');
    const view = page.getByTestId('catacombs-run');
    const open = view.getByTestId('catacombs-heal');
    await open.click();
    const panel = view.getByRole('dialog', { name: 'Healing arts' });
    const half = panel.getByTestId('catacombs-treat-50');
    const full = panel.getByTestId('catacombs-treat-100');
    await expect(half).toContainText('Heal 50% of max HP');
    await expect(full).toContainText('Heal to 100% HP');
    await expect(half).toContainText('+4,500 HP');
    await expect(half).toContainText('900 chakra');
    await expect(full).toContainText('+8,000 HP');
    await expect(full).toContainText('1,600 chakra');
    await panel.getByTestId('catacombs-heal-mate').click();
    await expect(half).toContainText('+6,002 HP');
    await expect(half).toContainText('1,201 chakra');
    await expect(full).toContainText('+11,003 HP');
    await expect(full).toContainText('2,201 chakra');
    await expect(full).toBeInViewport();
    expect(await panel.evaluate(d => d.scrollWidth <= d.clientWidth + 1)).toBe(true);
    await capture(page, info.project.name, 'treatment');
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
    await expect(open).toBeFocused();
    expect(state.heals).toHaveLength(0);
    await open.click();
    await panel.getByTestId('catacombs-heal-mate').click();
    await half.click();
    await expect(panel).toBeHidden();
    await expect(view.getByRole('status').filter({ hasText: 'You heal Kaede' })).toContainText('6,002 HP for 1,201 chakra');
    expect(state.heals).toHaveLength(1);
    expect(state.heals[0]).toMatchObject({ target: 'kaede', percent: 50, expectedHp: 1000, expectedChakra: 9000, expectedMaxHp: 12003 });
    expect(state.mateHp).toBe(7002);
    expect(state.hp).toBe(1000);
    await open.click();
    await expect(panel.getByTestId('catacombs-heal-chakra')).toContainText('7,799');
    await half.click();
    await expect(view.getByTestId('catacombs-hp')).toHaveText('Health 5,500 / 9,000');
    expect(state.healSpent).toBe(2101);
});

test('a low healing reserve shows the affordable amount and refuses a stale choice', async ({ page }) => {
    const runtime = await installUiAuditRuntime(page, uiAuditSave());
    const state = await mockCatacombs(page, { started: true, hp: 1_000, spent: 8_980 });
    await expectUiAuditBoot(page, runtime, 'catacombs');
    await page.getByTestId('catacombs-heal').click();
    const panel = page.getByRole('dialog', { name: 'Healing arts' });
    const available = panel.getByTestId('catacombs-treat-100');
    await expect(available).toContainText('Use remaining chakra');
    await expect(available).toContainText('+100 HP');
    await expect(panel.getByTestId('catacombs-treat-50')).toHaveCount(0);
    state.hp = 1030;
    await available.click();
    await expect.poll(() => state.heals.length).toBe(1);
    expect(state.healSpent).toBe(8980);
    await expect(panel.getByText('1,030 / 9,000')).toBeVisible();
    await available.click();
    await expect(panel).toBeHidden();
    await expect(page.getByTestId('catacombs-hp')).toHaveText('Health 1,130 / 9,000');
    await page.getByTestId('catacombs-heal').click();
    await expect(panel.getByText(/No healing chakra left/)).toBeVisible();
    await expect(panel.getByTestId('catacombs-treat-100')).toHaveCount(0);
    await panel.getByRole('button', { name: 'Close' }).click();
    expect(state.healSpent).toBe(9000);
});

test('a wounded member who is not a Healer is offered no heal', async ({ page }) => {
    const save = uiAuditSave();
    (save.character as unknown as Record<string, unknown>).profession = 'vanguard';
    const runtime = await installUiAuditRuntime(page, save);
    await mockCatacombs(page, { started: true, hp: 4000 });
    await expectUiAuditBoot(page, runtime, 'catacombs');
    await expect(page.getByTestId('catacombs-hp')).toBeVisible();
    await expect(page.getByTestId('catacombs-heal')).toHaveCount(0);
});

test('the Shard shop sells a shelf the wallet can pay for and shows what is short', async ({ page }, testInfo) => {
    const runtime = await installUiAuditRuntime(page, uiAuditSave());
    const state = await mockCatacombs(page);
    await expectUiAuditBoot(page, runtime, 'catacombs');

    const lobby = page.getByRole('region', { name: 'The Catacombs' });
    await lobby.getByTestId('catacombs-shop-toggle').click();
    const shop = lobby.getByTestId('catacombs-shop');
    await expect(shop.getByTestId('catacombs-shards')).toHaveText('100');
    await expect(shop.getByTestId('catacombs-shelf-elite-card-pack').getByRole('button')).toHaveText('200 shards short');
    await expect(shop.getByTestId('catacombs-shelf-elite-card-pack').getByRole('button')).toBeDisabled();
    // Each shelf shows a picture the game already has, and it loads.
    for (const id of ['shuriken', 'elite-card-pack']) {
        await expect.poll(() => shop.getByTestId(`catacombs-shelf-${id}`).locator('img').evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
    }
    const shelf = shop.getByTestId('catacombs-shelf-shuriken');
    await expect(shelf).toContainText('10 of 10 left this week');
    await shelf.getByRole('button', { name: 'Buy' }).click();
    await capture(page, testInfo.project.name, 'shop');
    await shelf.getByRole('button', { name: 'Pay 20 shards' }).click();
    await expect(shop.getByRole('status')).toHaveText('Shuriken bought. It is in your bag.');
    await expect(shop.getByTestId('catacombs-shards')).toHaveText('80');
    await expect(shelf).toContainText('9 of 10 left this week');
    expect(state.orders[0]).toMatchObject({ itemId: 'shuriken' });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    // The party room is one tap back.
    await lobby.getByTestId('catacombs-shop-toggle').click();
    await expect(lobby.getByLabel('Invite a clanmate')).toBeVisible();
    await expect(lobby).not.toContainText('CRYPT7');
});

test('the Catacombs entrance shows the level gate and a spent day',async ({ page }) => {
    const runtime = await installUiAuditRuntime(page, uiAuditSave());
    await mockCatacombs(page, { level: 42, runsToday: 2 });
    await expectUiAuditBoot(page, runtime, 'catacombs');
    const lobby = page.getByRole('region', { name: 'The Catacombs' });
    await expect(lobby.getByRole('list', { name: 'Entry rules' })).toContainText('Level 50 or higher (you are level 42)');
    await expect(lobby.getByTestId('catacombs-runs')).toHaveText('0 of 2 runs left today');
    await expect(lobby.getByRole('button', { name: 'Enter the Catacombs' })).toBeDisabled();
});

test('a player in no clan is told so and cannot form a party', async ({ page }) => {
    const runtime = await installUiAuditRuntime(page, uiAuditSave());
    await mockCatacombs(page, { clan: '', started: undefined });
    await page.route(url => url.pathname === '/api/catacombs/party', route => route.fulfill({ json: {
        party: null, invitations: [],
        entry: { slug: ME, minLevel: 50, level: 85, eligible: true, clan: '', runsToday: 0, runsPerDay: 2, activeRunId: null },
    } }));
    await expectUiAuditBoot(page, runtime, 'catacombs');
    const lobby = page.getByRole('region', { name: 'The Catacombs' });
    await expect(lobby.getByRole('list', { name: 'Entry rules' })).toContainText('you are in no clan');
    await expect(lobby.getByRole('button', { name: 'Form a party' })).toBeDisabled();
});

test('a closed Catacombs says so, forms no party and keeps its shop open', async ({ page }, testInfo) => {
    const runtime = await installUiAuditRuntime(page, uiAuditSave());
    await mockCatacombs(page, { closed: true, party: false });
    await expectUiAuditBoot(page, runtime, 'catacombs');

    const lobby = page.getByRole('region', { name: 'The Catacombs' });
    await expect(lobby.getByTestId('catacombs-closed')).toHaveText('The Catacombs are closed for now. The shard shop is still open.');
    await expect(lobby.getByRole('button', { name: 'Form a party' })).toBeDisabled();
    await capture(page, testInfo.project.name, 'closed');
    await lobby.getByTestId('catacombs-shop-toggle').click();
    await expect(lobby.getByTestId('catacombs-shelf-shuriken')).toBeVisible();
});

test('a member who comes back to the game mid-run is offered the way back in', async ({ page }, testInfo) => {
    const runtime = await installUiAuditRuntime(page, uiAuditSave());
    await mockCatacombs(page, { started: true });
    // The note the Catacombs screen left in this browser before the tab was closed.
    await page.addInitScript((endsAt) => localStorage.setItem('shinobix:catacombsRun:auditninja', String(endsAt)), Date.now() + 20 * 60_000);
    await expectUiAuditBoot(page, runtime, 'village');

    await expect(page.getByText('Return to the Catacombs?')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText('Your Catacombs run is still open, with about 20 minutes left. Your party is inside.')).toBeVisible();
    await capture(page, testInfo.project.name, 'resume-prompt');
    await page.getByRole('button', { name: 'Return to the run' }).click();
    await expect(page.locator('.app-shell')).toHaveAttribute('data-screen', 'catacombs');
    await expect(page.getByTestId('catacombs-run').getByTestId('catacombs-floor')).toHaveText(`Floor 1 of ${CATACOMBS_FLOOR_DEPTH}`);
});

test('the Hollow Gate shows a run in progress and leads back into it', async ({ page }, testInfo) => {
    await installUiAuditRuntime(page, uiAuditSave());
    await mockCatacombs(page, { started: true });
    await page.goto('/#/worldMap', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('.app-shell')).toHaveAttribute('data-screen', 'worldMap', { timeout: 45_000 });
    // A phone's map shows the roads around the player, so the Hollow Gate is off its camera: the tap is sent to the landmark itself.
    const gate = page.getByRole('button', { name: /Hollow Gate/ }).first();
    await gate.waitFor({ state: 'attached', timeout: 45_000 });
    await gate.click({ timeout: 5_000 }).catch(() => gate.dispatchEvent('click'));

    const dialog = page.getByRole('dialog', { name: 'The Hollow Gate', exact: true });
    const entry = dialog.getByTestId('hollow-gate-catacombs');
    await expect(dialog.getByRole('button', { name: 'Enter the shrine' })).toBeVisible();
    // A road message above the phone sheet used to cover both destinations.
    await expect(page.locator('.sage-whisper')).toBeHidden({ timeout: 1500 });
    await expect(entry).toContainText('Return to your Catacombs run');
    await expect(entry).toContainText(/Run in progress . about (29|30) min left/);
    await capture(page, testInfo.project.name, 'gate-run-in-progress');
    await entry.click();
    await expect(page.getByTestId('catacombs-run').getByTestId('catacombs-floor')).toHaveText(`Floor 1 of ${CATACOMBS_FLOOR_DEPTH}`);
});

test('the Shard shop recovers a paid order after a damaged reply and reopening the shelf', async ({ page }) => {
    const runtime = await installUiAuditRuntime(page, uiAuditSave());
    const state = await mockCatacombs(page, { damageFirstReceipt: true });
    await expectUiAuditBoot(page, runtime, 'catacombs');
    const toggle = page.getByTestId('catacombs-shop-toggle');
    const shop = page.getByTestId('catacombs-shop'), shelf = shop.getByTestId('catacombs-shelf-shuriken');
    const order = async (retry = false) => {
        await toggle.click();
        await shelf.getByRole('button', { name: retry ? 'Resume order' : 'Buy', exact: true }).click();
        await shelf.getByRole('button', { name: retry ? 'Retry order' : 'Pay 20 shards' }).click();
    };
    await order();
    await expect(shop.getByRole('status')).toContainText('incomplete');
    await toggle.click();
    await expect(shop).toHaveCount(0);
    await order(true);
    await expect(shop.getByRole('status')).toContainText('Earlier purchase confirmed.');
    await expect(shop.getByTestId('catacombs-shards')).toHaveText('80');
    expect(state.orders).toHaveLength(1);
    expect(state.orders[0].requestId).toBeTruthy();
});

test('the Shard shop can recover the last monthly roll with no shards left', async ({ page }) => {
    const save = uiAuditSave();
    // A level-90 shopper has already watched the level-88 Stormveil interlude.
    save.character = { ...save.character, level: 90, hollowShards: 4200 };
    save.triggeredEvents = [
        ...(Array.isArray(save.triggeredEvents) ? save.triggeredEvents : []), 'story-interlude-stormveil-village-88',
    ];
    const runtime = await installUiAuditRuntime(page, save);
    await mockCatacombs(page, { level: 90 });
    const requests: string[] = [];
    let reads = 0;
    const item = { id: 'named-weapon-roll', name: 'Named Weapon Roll', description: 'One named weapon.', cost: 4200,
        limit: { kind: 'monthly', count: 1 }, reward: { kind: 'namedRoll', gear: 'weapon' } };
    await page.route(url => url.pathname === '/api/catacombs/shop', async route => {
        if (route.request().method() === 'GET') {
            if (!reads++) return route.fulfill({ json: { ok: true } });
            const paid = requests.length > 0;
            return route.fulfill({ json: { ok: true, shards: paid ? 0 : 4200,
                items: [{ ...item, bought: paid ? 1 : 0, remaining: paid ? 0 : 1 }] } });
        }
        requests.push(route.request().postDataJSON().requestId);
        if (requests.length === 1) return route.abort();
        await route.fulfill({ json: { ok: true, item, replayed: true, bought: 1, remaining: 0, shards: 0,
            character: { ...save.character, hollowShards: 0 }, _saveVersion: 2, reveal: { kind: 'namedRoll', item: null } } });
    });
    await expectUiAuditBoot(page, runtime, 'catacombs');
    const toggle = page.getByTestId('catacombs-shop-toggle');
    const shop = page.getByTestId('catacombs-shop'), shelf = shop.getByTestId('catacombs-shelf-named-weapon-roll');
    await toggle.click();
    await shop.getByRole('button', { name: 'Try again' }).click();
    await shelf.getByRole('button', { name: 'Buy', exact: true }).click();
    await shelf.getByRole('button', { name: /Pay .* shards/ }).click();
    await expect(shop.getByRole('status')).toBeVisible();
    await toggle.click();
    await expect(shop).toHaveCount(0);
    await toggle.click();
    await shelf.getByRole('button', { name: 'Resume order' }).click();
    await shelf.getByRole('button', { name: 'Retry order' }).click();
    await expect(shop.getByRole('status')).toContainText('Earlier purchase confirmed.');
    await expect(shop.getByRole('status')).not.toContainText('in your bag');
    await expect(shelf.getByRole('button', { name: 'None left this month' })).toBeDisabled();
    await expect(shop.getByTestId('catacombs-shards')).toHaveText('0');
    expect(requests).toHaveLength(2);
    expect(requests[0]).toBeTruthy();
    expect(requests[1]).toBe(requests[0]);
});

test('leaving just as the run ends shows the earned shards', async ({ page }) => {
    const runtime = await installUiAuditRuntime(page, uiAuditSave());
    const state = await mockCatacombs(page, { started: true });
    await page.route('**/api/catacombs/leave', async route => {
        expect(route.request().postDataJSON().runId).toBe(RUN_ID);
        state.over = true;
        await route.fulfill({ json: { ok: true, settled: true, run: null } });
    });
    await expectUiAuditBoot(page, runtime, 'catacombs');
    const run = page.getByTestId('catacombs-run');
    await run.getByRole('button', { name: 'Leave', exact: true }).click();
    await run.getByRole('button', { name: 'Leave the run', exact: true }).click();
    await expect(page.getByTestId('catacombs-ended')).toBeVisible();
    await expect(page.getByTestId('catacombs-paid')).toContainText('5 Hollow Shards');
    await expect(page.getByText('You left the Catacombs.')).toHaveCount(0);
});
