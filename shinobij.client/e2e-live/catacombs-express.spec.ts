import { expect, type APIRequestContext, type Page, type TestInfo } from '@playwright/test';
import { API_CONNECTION_RETRIES, test } from './helpers/reconnecting-request';
import { uniqueNameStamp } from './helpers/player-names';
import { LATEST_PATCH_NOTE } from '../src/data/patch-notes';
import { WORLD_GEO_VERSION } from '../../shared/sector-geo';
import { CATACOMBS_FLOOR_DEPTH, catacombsFloors } from '../../shared/catacombs';
import { CATACOMBS_MOB_CHASE_STEP_MS, catacombsMobTile, catacombsRoomIds } from '../../shared/catacombs-mobs';

/*
 * The Catacombs, end to end on the real Express server and its disposable
 * memory store (playwright.live.config.ts).
 *
 * Two clanmates: one plays in the browser, the other is driven through the
 * API, because a party needs two members and one browser is one player.
 *
 * THROUGH THE API: registering and seeding both accounts (admin save seed),
 * and every action of the second member (accept invitation, ready, read the run,
 * leave). THROUGH THE UI: forming the party, readying, starting the run,
 * walking one tile (a real /api/catacombs/step) and leaving.
 *
 * It proves what the mocked browser spec (e2e/catacombs-run.spec.ts) cannot:
 * that the screen and the real handlers agree on the party, the start, a step
 * and a leave, and that a member who leaves early is paid nothing.
 * Fights and the end-of-run payout are covered by api/catacombs/*.test.ts.
 */

const ADMIN = 'live-express-e2e-admin';
const VILLAGE = 'Moonshadow Village';
const CLAN = 'Ember Court';
const SHARDS = 40;

type Seen = { slug: string; x: number; y: number; floor: number };
type Reply = {
    party: { id: string; version: number; members: Seen[] };
    run: { id: string; status: string; mobs: unknown[]; members: Seen[] };
};
type Member = { name: string; token: string; headers: Record<string, string>; canonical: Record<string, unknown> };

async function seedMember(request: APIRequestContext, name: string, profession: 'healer' | 'vanguard' | 'petTamer' = 'vanguard'): Promise<Member> {
    const registered = await request.post('/api/player-auth', { data: { action: 'register', name, password: 'CatacombsJourney!1234' } });
    expect(registered.status(), await registered.text()).toBe(200);
    const token = String((await registered.json()).token ?? '');
    expect(token.length, 'the server must mint a session token').toBeGreaterThan(10);
    const headers = { 'x-player-name': name, 'x-player-token': token };
    const character = {
        name, village: VILLAGE, storyVillage: VILLAGE, clan: CLAN, specialty: 'Taijutsu', bloodline: 'None',
        level: 60, rankTitle: 'Jonin', xp: 0, unspentStats: 0, storyProgress: 99,
        onboardingStep: 'done', academyChecklistClaimed: true, starterCardsClaimed: true,
        examsPassed: ['genin', 'chunin', 'jonin'], profession, professionRank: 1, professionXp: 0, professionChosenAt: 1,
        hp: 900, maxHp: 900, chakra: 900, maxChakra: 900, stamina: 900, maxStamina: 900,
        stats: Object.fromEntries(['strength', 'speed', 'intelligence', 'willpower', 'bukijutsuOffense',
            'bukijutsuDefense', 'taijutsuOffense', 'taijutsuDefense', 'genjutsuOffense',
            'genjutsuDefense', 'ninjutsuOffense', 'ninjutsuDefense'].map((key) => [key, 120])),
        ryo: 1000, hollowShards: SHARDS, inventory: [], itemStacks: [], equipment: {}, pets: [],
        tileCards: [], jutsuMastery: [], equippedJutsuIds: [], pendingCombatMissionClaims: [],
        seenHints: ['worldMap'], dailyTilesExplored: 0, totalTilesExplored: 0, hollowGateIntroSeen: true,
    };
    const seedSave = () => request.post(`/api/save/${name}?signal=1`, {
        headers: { 'x-admin-password': ADMIN },
        data: { character, worldGeoV: WORLD_GEO_VERSION, currentSector: 0, acceptedMissionIds: [], missionProgress: {},
            triggeredEvents: ['builtin-awakening-lv2', 'builtin-aura-sphere-lv9', 'builtin-hidden-dungeon',
                ...[20, 30, 42, 58].map((level) => `story-interlude-moonshadow-village-${level}`)] },
    });
    let seeded = await seedSave();
    if (seeded.status() === 429) {
        // Neighbouring live cases share the loopback save-burst bucket; wait as the server asks.
        const hinted = Number((await seeded.json().catch(() => ({})) as { retryAfterMs?: number }).retryAfterMs);
        await new Promise((resolve) => setTimeout(resolve, (Number.isFinite(hinted) ? Math.min(5_000, Math.max(0, hinted)) : 3_100) + 100));
        seeded = await seedSave();
    }
    expect(seeded.status(), await seeded.text()).toBe(200);
    expect((await request.post(`/api/save/${name}?ack=1`, { headers })).status()).toBe(200);
    const saved = await request.get(`/api/save/${name}`, { headers });
    expect(saved.status(), await saved.text()).toBe(200);
    return { name, token, headers, canonical: await saved.json() };
}

let requests = 0;

async function inviteClanmate(page: Page, request: APIRequestContext, mate: Member) {
    const lobby = page.getByRole('region', { name: 'The Catacombs' });
    await lobby.getByLabel('Invite a clanmate').fill(mate.name);
    const sent = page.waitForResponse((response) => new URL(response.url()).pathname === '/api/catacombs/party'
        && response.request().method() === 'POST' && response.request().postDataJSON().action === 'invite');
    await lobby.getByRole('button', { name: 'Invite', exact: true }).click();
    const invitation = await sent;
    expect(invitation.ok(), await invitation.text()).toBe(true);
    const partyId = (await invitation.json()).party.id;
    const { party } = await catacombs(request, mate, 'party', { action: 'accept', partyId });
    await expect(lobby.getByRole('list', { name: 'Party members' }).getByText(mate.name, { exact: true })).toBeVisible({ timeout: 20_000 });
    return party;
}

async function catacombs(request: APIRequestContext, member: Member, path: string, body?: Record<string, unknown>) {
    const reply = body
        ? await request.post(`/api/catacombs/${path}`, { headers: member.headers, data: { playerName: member.name, requestId: `live-cata-${Date.now()}-${requests += 1}`, ...body } })
        : await request.get(`/api/catacombs/${path}?playerName=${member.name}`, { headers: member.headers });
    expect(reply.status(), `${path}: ${await reply.text()}`).toBe(200);
    return await reply.json() as Reply;
}

async function installSession(page: Page, member: Member) {
    await page.addInitScript(({ name, token, canonical, patchVersion }) => {
        if (localStorage.getItem('live-catacombs-installed') === name) return;
        localStorage.setItem('ninjav-admin-build-v1', JSON.stringify({ currentAccountName: name }));
        localStorage.setItem('ninjav-player-accounts-v1', JSON.stringify({ [name]: { token } }));
        localStorage.setItem('shinobix:activePlayerPersist', name);
        localStorage.setItem('shinobix:activeTokenPersist', token);
        localStorage.setItem(`ninjav-save-preview-v1:${name.toLowerCase()}`, JSON.stringify(canonical));
        localStorage.setItem('shinobix:storage-notice-ack', '1');
        localStorage.setItem('patchNotes.lastSeenVersion.v1', patchVersion);
        localStorage.setItem('dailyBriefing.seen.v1', new Date().toISOString().slice(0, 10));
        localStorage.setItem('live-catacombs-installed', name);
    }, { name: member.name, token: member.token, canonical: member.canonical, patchVersion: LATEST_PATCH_NOTE?.version ?? '' });
}

type LiveRun = {
    id: string; seed: string; status: string; startedAt: number; now: number;
    you: { floor: number; x: number; y: number; mobId: string | null; fightRunId: string | null };
    mobs: Array<{ floor: number; path: number[]; phase: number }>;
    bosses: Record<string, { name: string; floor: number; tile: number; call: { joined: string[]; closesAt: number; fightRunId: string | null } | null }>;
};

/**
 * Whether floor-1 tile (x, y) is clear of every mob's road from a little before now until
 * QUIET_AHEAD_MS from now: no mob within two tiles of it, and none in its room close enough to
 * run it down. A mob in the room sets off after the member at one tile per CATACOMBS_MOB_CHASE_STEP_MS,
 * so one more than QUIET_CHASE_TILES away cannot reach them in that time; the member is back on the
 * way in by then, where it turns back. Many floors walk a mob through the way in's own room, so
 * "no mob in the room" alone could wait forever. Reads each mob by the server clock, as walkTo does.
 *
 * The window is short because the member is off the way in only for one step out and one back.
 * Simulated over 1,000 seeds, a quiet neighbour of the way in turns up within 45 s on all but about
 * three, where two mobs patrol the way in's room out of step and one of them is always in reach.
 */
const QUIET_AHEAD_MS = 1_600;
const QUIET_CHASE_TILES = Math.ceil(QUIET_AHEAD_MS / CATACOMBS_MOB_CHASE_STEP_MS) + 2;
function quietTiles(run: LiveRun) {
    const { width } = catacombsFloors(run.seed)['1'];
    const gap = (a: number, b: number) => Math.abs(a % width - b % width) + Math.abs(Math.floor(a / width) - Math.floor(b / width));
    const rooms = catacombsRoomIds(run.seed, 1);
    const mobs = run.mobs.filter((mob) => mob.floor === 1);
    const ahead = Date.now() - run.now;
    return (x: number, y: number) => {
        const tile = y * width + x;
        const elapsed = Date.now() - ahead - run.startedAt;
        for (let slack = -1_200; slack <= QUIET_AHEAD_MS; slack += 400) {
            for (const mob of mobs) {
                const at = catacombsMobTile(mob, elapsed + slack);
                if (gap(at, tile) <= 2 || (rooms[tile]! >= 0 && rooms[at] === rooms[tile] && gap(at, tile) <= QUIET_CHASE_TILES)) return false;
            }
        }
        return true;
    };
}

/** The seed playwright.live.config.ts pins (SHINOBIX_QA_CATACOMBS_SEED). */
const QA_SEED = 'live-e2e-catacombs-6';

/** The tiles of a floor-1 way that a mob could ever catch or see: within two tiles of a road, or in a room a road crosses. */
function mobsReach(run: LiveRun, road: number[]) {
    const { width } = catacombsFloors(run.seed)['1'];
    const rooms = catacombsRoomIds(run.seed, 1);
    const roads = run.mobs.filter((mob) => mob.floor === 1).flatMap((mob) => mob.path);
    const watched = new Set(roads.map((tile) => rooms[tile]!).filter((room) => room >= 0));
    const gap = (a: number, b: number) => Math.abs(a % width - b % width) + Math.abs(Math.floor(a / width) - Math.floor(b / width));
    return road.filter((tile) => roads.some((at) => gap(at, tile) <= 2) || watched.has(rooms[tile]!));
}

/** How long one sealed step takes from send to reply, for projecting a run of steps ahead. */
const STEP_ESTIMATE_MS = 150;

/**
 * The way from a member's tile to a floor-1 tile, chosen to keep clear of the mobs' roads where it
 * can, with its cost (lower is safer) and the means to read the mobs along it by the server clock.
 *
 * Some floors carry every mob through the way in's room or a corridor out of step with each
 * other, so a few tiles are never clear by the room rule walkTo waits for: some mob is always
 * in that room. The way avoids such tiles where it can, and walkTo crosses the rest in one go.
 */
function plan(run: LiveRun, target: number) {
    const { width, walkable } = catacombsFloors(run.seed)['1'];
    const gap = (a: number, b: number) => Math.abs(a % width - b % width) + Math.abs(Math.floor(a / width) - Math.floor(b / width));
    const mobs = run.mobs.filter((mob) => mob.floor === 1);
    const roads = mobs.flatMap((mob) => mob.path);
    const rooms = catacombsRoomIds(run.seed, 1);
    const ahead = Date.now() - run.now;
    // Milliseconds into the run, by the server clock, at local time `at`.
    const elapsed = (at: number) => at - ahead - run.startedAt;
    const touching = (tile: number, at: number) => mobs.some((mob) => [-1_200, 0, 1_200]
        .some((slack) => gap(catacombsMobTile(mob, elapsed(at) + slack), tile) <= 2));
    const nearAt = (tile: number, at: number) => mobs.some((mob) => [-1_200, 0, 1_200].some((slack) => {
        const where = catacombsMobTile(mob, elapsed(at) + slack);
        return gap(where, tile) <= 2 || (rooms[tile]! >= 0 && rooms[where] === rooms[tile]);
    }));
    const neverClearMemo = new Map<number, boolean>();
    /** Whether the room rule keeps this tile blocked for two whole minutes from now. */
    const neverClear = (tile: number) => {
        if (!neverClearMemo.has(tile)) {
            const now = Date.now();
            let clear = false;
            for (let wait = 0; wait < 120_000 && !clear; wait += 300) clear = !nearAt(tile, now + wait);
            neverClearMemo.set(tile, !clear);
        }
        return neverClearMemo.get(tile)!;
    };
    const cost = (tile: number) => 1 + (roads.some((road) => gap(road, tile) <= 2) ? 40 : 0)
        + (tile !== target && neverClear(tile) ? 100_000 : 0);
    const start = run.you.y * width + run.you.x;
    const best = new Map<number, number>([[start, 0]]), from = new Map<number, number>();
    const open = [start];
    while (open.length) {
        open.sort((a, b) => best.get(a)! - best.get(b)!);
        const here = open.shift()!;
        if (here === target) break;
        for (const next of [here + 1, here - 1, here + width, here - width]) {
            if (walkable[next] !== '1' || gap(here, next) !== 1) continue;
            const total = best.get(here)! + cost(next);
            if (total < (best.get(next) ?? Infinity)) { best.set(next, total); from.set(next, here); open.push(next); }
        }
    }
    const road: number[] = [];
    if (best.has(target)) for (let tile = target; tile !== start; tile = from.get(tile)!) road.unshift(tile);
    return { width, start, road, cost: best.get(target) ?? Infinity, touching, nearAt, neverClear };
}

/**
 * Walk a member the API drives to a tile of floor 1, one sealed step at a time, by plan()'s way.
 * False when a mob caught them on the way.
 *
 * The server checks for mobs only when a member steps, so a member the API drives is safe while
 * they stand still. Each step therefore waits (up to a minute) until no mob is near the next tile
 * or in its room, where it would catch them or set off after them.
 *
 * A stretch of tiles that are never clear by that rule is crossed in one go instead, once no mob's
 * road will touch any of them, or the tile after, at the moment the member would be there. For the
 * next 20 seconds a mob may be chasing, so steps then wait only for no mob within two tiles.
 *
 * Why: until 2026-12-16 every step waited on the room rule under one 90-second patience for the
 * whole walk. Replayed against the real handlers over 800 runs, both walkers then failed in
 * about 1 run in 90, always by running out of patience at a never-clear tile and stepping on into
 * the mobs; this walk failed in about 1 run in 300. It lowers that chance; it does not remove it.
 */
async function walkTo(request: APIRequestContext, member: Member, run: LiveRun, target: number): Promise<boolean> {
    const { width, start, road, touching, nearAt, neverClear } = plan(run, target);
    expect(road.at(-1), 'the boss tile can be reached from the way in').toBe(target);
    const pause = () => new Promise((done) => setTimeout(done, 300));
    let here = start, dashEnd = -1, chasedUntil = 0;
    for (const [index, next] of road.entries()) {
        if (index > dashEnd && neverClear(next)) {
            let end = index;
            while (end + 1 < road.length && neverClear(road[end + 1]!)) end += 1;
            const stretch = road.slice(index, end + 2);
            const waitEnds = Date.now() + 60_000;
            while (stretch.some((tile, steps) => touching(tile, Date.now() + steps * STEP_ESTIMATE_MS)) && Date.now() < waitEnds) await pause();
            dashEnd = end + 1;
            chasedUntil = Date.now() + 20_000;
        } else if (index > dashEnd) {
            const waitEnds = Date.now() + 60_000;
            while ((Date.now() < chasedUntil ? touching(next, Date.now()) : nearAt(next, Date.now())) && Date.now() < waitEnds) await pause();
        }
        const reply = await request.post('/api/catacombs/step', { headers: member.headers, data: { playerName: member.name, runId: run.id,
            requestId: `live-cata-${Date.now()}-${requests += 1}`, floor: 1, fromX: here % width, fromY: Math.floor(here / width), toX: next % width, toY: Math.floor(next / width) } });
        const body = await reply.json() as { mobId?: string; errorCode?: string };
        if (reply.status() !== 200 || body.mobId) {
            expect(body.mobId || ['mob-caught', 'member-held', 'member-busy'].includes(String(body.errorCode)), `step refused: ${reply.status()} ${JSON.stringify(body)}`).toBeTruthy();
            return false;
        }
        here = next;
    }
    return true;
}

test('three clanmates answer one call and the boss fight opens for all of them', async ({ page, request }, info: TestInfo) => {
    test.setTimeout(300_000);
    const pageErrors: string[] = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));
    const tag = uniqueNameStamp((stamp) => [`catc${stamp}`, `catd${stamp}`, `cate${stamp}`], { head: info.project.name.includes('mobile') ? 'm' : 'd' });
    // The browser member is a Healer; the two clanmates are Vanguards.
    const host = await seedMember(request, `catc${tag}`, 'healer');
    const mates = [await seedMember(request, `catd${tag}`), await seedMember(request, `cate${tag}`)];
    await installSession(page, host);
    await page.addLocatorHandler(page.getByRole('dialog', { name: /visual novel scene/i }), async (scene) => {
        await scene.getByRole('button', { name: 'Skip', exact: true }).click();
    });

    await page.goto('/#/catacombs', { waitUntil: 'domcontentloaded' });
    const lobby = page.getByRole('region', { name: 'The Catacombs' });
    await expect(lobby.getByTestId('catacombs-runs')).toHaveText('2 of 2 runs left today', { timeout: 45_000 });
    await lobby.getByRole('button', { name: 'Form a party', exact: true }).click();
    await inviteClanmate(page, request, mates[0]!);
    let room = await inviteClanmate(page, request, mates[1]!);
    for (const mate of mates) room = (await catacombs(request, mate, 'party', { action: 'ready', partyId: room.id, expectedVersion: room.version })).party;
    for (const mate of mates) await expect(lobby.getByRole('list', { name: 'Party members' })).toContainText(mate.name, { timeout: 20_000 });
    // The page must have read the room after both mates readied: a Ready pressed against an
    // older room is refused as stale ("The party changed"), and the leader would stay unready.
    await expect(lobby.getByRole('list', { name: 'Party members' }).getByText('Ready', { exact: true })).toHaveCount(2, { timeout: 20_000 });
    const enter = lobby.getByRole('button', { name: 'Enter the Catacombs', exact: true });
    await lobby.getByRole('button', { name: 'Ready', exact: true }).click();
    await expect(enter).toBeEnabled({ timeout: 20_000 });
    await enter.click();
    const runView = page.getByTestId('catacombs-run');
    await expect(runView.getByTestId('catacombs-floor')).toHaveText(`Floor 1 of ${CATACOMBS_FLOOR_DEPTH}`);
    for (const mate of mates) await expect(runView.getByRole('list', { name: 'Party' })).toContainText(mate.name);

    // One clanmate walks to a floor-1 boss through the real step endpoint and calls the party: the
    // boss whose way plan() rates safest. A mob may catch the first walker on the way; the other
    // then walks from the way in.
    const stateOf = async (member: Member) => (await catacombs(request, member, 'state')).run as unknown as LiveRun;
    let caller: Member | null = null;
    for (const mate of mates) {
        const seen = await stateOf(mate);
        // A random seed can put both floor-1 bosses behind one corridor that all four mobs patrol, and
        // then no walk reaches a boss uncaught (about 1 run in 140). The QA server pins a seed whose way
        // stays out of every mob's reach and room; if the floors change under it, fail here, not by chance.
        expect(seen.seed, 'playwright.live.config.ts pins SHINOBIX_QA_CATACOMBS_SEED').toBe(QA_SEED);
        const bosses = Object.values(seen.bosses).filter((boss) => boss.floor === 1);
        const safest = bosses.map((boss) => ({ tile: boss.tile, cost: plan(seen, boss.tile).cost })).sort((a, b) => a.cost - b.cost)[0]!;
        expect(mobsReach(seen, plan(seen, safest.tile).road), `seed ${QA_SEED} no longer gives a mob-free way to a boss: pick another`).toEqual([]);
        if (!await walkTo(request, mate, seen, safest.tile)) continue;
        await catacombs(request, mate, 'boss', { runId: seen.id, action: 'call' });
        caller = mate;
        break;
    }
    expect(caller, 'one of the two clanmates reached a boss').not.toBeNull();
    const other = mates.find((mate) => mate !== caller)!;
    const runId = (await stateOf(caller!)).id;

    // The browser member and the third both join from the way in. No mob can catch a member standing
    // there (owner ruling 2026-12-06), so both are always free to answer the call.
    await expect(runView.getByRole('status').filter({ hasText: 'calling the party' })).toBeVisible({ timeout: 15_000 });
    await expect(runView.getByTestId('catacombs-mob-caught')).toHaveCount(0);
    await runView.getByTestId('catacombs-boss-join').click();
    await expect(runView.getByTestId('catacombs-boss-wait')).toBeVisible();
    // The other clanmate joins too, unless they were the first walker and a mob caught them on the road.
    const otherFree = !(await stateOf(other)).you.mobId;
    if (other === mates[1]) expect(otherFree, 'no mob has caught the member waiting at the way in').toBe(true);
    if (otherFree) await catacombs(request, other, 'boss', { runId, action: 'join' });
    const fighters = [caller!.name, host.name, ...(otherFree ? [other.name] : [])].sort();

    // When the 20-second call closes, the caller starts the fight for everyone who joined.
    let fightRunId = '';
    await expect.poll(async () => {
        const reply = await request.post('/api/catacombs/boss', { headers: caller!.headers, data: { playerName: caller!.name, requestId: `live-cata-${Date.now()}-${requests += 1}`, runId, action: 'fight' } });
        const body = await reply.json() as { fightRunId?: string; fighters?: string[]; errorCode?: string };
        if (reply.status() === 200) { fightRunId = String(body.fightRunId); expect([...body.fighters!].sort()).toEqual(fighters); }
        return reply.status() === 200 ? 'started' : body.errorCode;
    }, { timeout: 40_000, intervals: [2_000] }).toBe('started');

    // The real fight screen opens in the browser, and the server's session seats every fighter against one boss.
    await expect(page.getByLabel('Tactical battlefield')).toBeVisible({ timeout: 45_000 });
    await page.screenshot({ path: info.outputPath('catacombs-boss-fight.png'), animations: 'disabled' });
    if (process.env.CATACOMBS_SHOTS) await page.screenshot({ path: `../.ci-evidence/catacombs/live-${info.project.name}-boss-fight.png`, animations: 'disabled' });
    const { session } = await (await request.get(`/api/towers/state?runId=${fightRunId}&playerName=${caller!.name}`, { headers: caller!.headers })).json() as
        { session: { status: string; actors: Array<{ ownerSlug: string | null; character?: Record<string, unknown> }> } };
    expect(session.status).toBe('active');
    expect(session.actors.map((actor) => actor.ownerSlug).filter(Boolean).sort()).toEqual(fighters);
    // The professions are sealed by the server: the Healer may heal teammates, a Vanguard deals 10% more, and nobody here has a pet.
    const sealedOf = (member: Member) => session.actors.find((actor) => actor.ownerSlug === member.name)!.character!;
    expect(sealedOf(host).catacombsHealer).toBe(true);
    expect(Number(sealedOf(host).pveDamagePct ?? 0)).toBe(0);
    expect(sealedOf(caller!).pveDamagePct).toBe(10);
    expect(sealedOf(caller!).catacombsHealer).toBeUndefined();
    for (const actor of session.actors) expect(actor.character?.catacombsCompanion).toBeUndefined();
    // The Healer's own Heal command shows the Catacombs price.
    await expect(page.locator('button', { hasText: '1◆/5 HP' })).toHaveCount(1);

    // Everyone leaves. The last fighter out ends the fight, the browser drops out of it to the run summary, and nobody is paid.
    for (const member of [...mates, host]) await catacombs(request, member, 'leave', { runId });
    await expect(page.getByRole('heading', { name: 'The run is over' })).toBeVisible({ timeout: 45_000 });
    await expect(page.getByText('You earned no Hollow Shards.')).toBeVisible();
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await expect(page.getByRole('region', { name: 'The Catacombs' }).getByTestId('catacombs-runs')).toHaveText('1 of 2 runs left today', { timeout: 45_000 });
    for (const member of [host, ...mates]) {
        const saved = await request.get(`/api/save/${member.name}`, { headers: member.headers });
        expect((await saved.json()).character.hollowShards, `${member.name} was paid nothing`).toBe(SHARDS);
    }
    expect(pageErrors, 'no uncaught page errors').toEqual([]);
});

test('two clanmates form a party, enter the Catacombs, walk a tile and leave unpaid', async ({ page, request }, info: TestInfo) => {
    test.setTimeout(240_000);
    const pageErrors: string[] = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));
    const tag = uniqueNameStamp((stamp) => [`cata${stamp}`, `catb${stamp}`], { head: info.project.name.includes('mobile') ? 'm' : 'd' });
    const host = await seedMember(request, `cata${tag}`);
    const mate = await seedMember(request, `catb${tag}`);
    await installSession(page, host);
    await page.addLocatorHandler(page.getByRole('dialog', { name: /visual novel scene/i }), async (scene) => {
        await scene.getByRole('button', { name: 'Skip', exact: true }).click();
    });

    await page.goto('/#/catacombs', { waitUntil: 'domcontentloaded' });
    const lobby = page.getByRole('region', { name: 'The Catacombs' });
    await expect(lobby.getByTestId('catacombs-runs')).toHaveText('2 of 2 runs left today', { timeout: 45_000 });

    // The leader sends a direct invitation before the clanmate readies up.
    await lobby.getByRole('button', { name: 'Form a party', exact: true }).click();
    let room = await inviteClanmate(page, request, mate);
    room = (await catacombs(request, mate, 'party', { action: 'ready', partyId: room.id, expectedVersion: room.version })).party;
    expect(room.members.map((member) => member.slug).sort()).toEqual([host.name, mate.name].sort());
    await expect(lobby.getByRole('list', { name: 'Party members' })).toContainText(mate.name, { timeout: 20_000 });
    // As above: wait until the page shows the mate ready before the leader readies.
    await expect(lobby.getByRole('list', { name: 'Party members' }).getByText('Ready', { exact: true })).toHaveCount(1, { timeout: 20_000 });

    const enter = lobby.getByRole('button', { name: 'Enter the Catacombs', exact: true });
    await lobby.getByRole('button', { name: 'Ready', exact: true }).click();
    await expect(enter).toBeEnabled({ timeout: 20_000 });
    const started = page.waitForResponse((response) => new URL(response.url()).pathname === '/api/catacombs/start');
    await enter.click();
    const startReply = await started;
    expect(startReply.status(), await startReply.text()).toBe(200);
    const runId = String((await startReply.json()).run.id);

    const runView = page.getByTestId('catacombs-run');
    await expect(runView.getByTestId('catacombs-floor')).toHaveText(`Floor 1 of ${CATACOMBS_FLOOR_DEPTH}`);
    await expect(runView.getByTestId('catacombs-points')).toHaveText('Points 0');
    await expect(runView.getByRole('list', { name: 'Party' })).toContainText(mate.name);
    // The clanmate's own read of the server shows the same run, with its mobs walking.
    const seen = (await catacombs(request, mate, 'state')).run;
    expect(seen.id).toBe(runId);
    expect(seen.status).toBe('active');
    expect(seen.mobs.length, 'four mobs walk each of the five floors').toBe(4 * CATACOMBS_FLOOR_DEPTH);
    await page.screenshot({ path: info.outputPath('catacombs-floor.png'), animations: 'disabled' });

    // One tile, to an open neighbour no mob is near: the server seals the step and the clanmate sees it.
    // Only the way in is safe ground, so a step off it can meet a mob; that is a fight, covered by the
    // boss case above and api/catacombs/*.test.ts. Here the test waits for a quiet neighbour instead.
    const label = await runView.locator('[aria-current="location"]').getAttribute('aria-label') ?? '';
    const [, row, column] = /row (\d+), column (\d+)$/.exec(label)!.map(Number);
    const open: Array<{ x: number; y: number }> = [];
    for (const [r, c] of [[row, column + 1], [row, column - 1], [row + 1, column], [row - 1, column]]) {
        if (await runView.getByRole('gridcell', { name: `Floor, row ${r}, column ${c}`, exact: true }).count() === 1) open.push({ x: c - 1, y: r - 1 });
    }
    expect(open.length, 'the arrival tile has an open neighbour').toBeGreaterThan(0);
    const quiet = quietTiles(seen as unknown as LiveRun);
    let walked: { x: number; y: number } | undefined;
    await expect.poll(() => {
        walked = open.find((tile) => quiet(tile.x, tile.y));
        return walked ? 'quiet' : 'mobs near';
    },
        { timeout: 90_000, intervals: [300] }).toBe('quiet');
    const sealed = page.waitForResponse((response) => new URL(response.url()).pathname === '/api/catacombs/step');
    await runView.getByRole('gridcell', { name: `Floor, row ${walked!.y + 1}, column ${walked!.x + 1}`, exact: true }).click();
    const reply = await sealed;
    const steppedOffAt = Date.now();
    expect(reply.status(), await reply.text()).toBe(200);
    expect((await reply.json() as { mobId?: string }).mobId ?? null, 'no mob was near the quiet tile').toBeNull();
    // The screen and the clanmate's read are checked together, so the member is off the way in briefly.
    const [, mateRead] = await Promise.all([
        expect(runView.locator('[aria-current="location"]')).toHaveAttribute('aria-label', new RegExp(`row ${walked!.y + 1}, column ${walked!.x + 1}$`)),
        catacombs(request, mate, 'state'),
    ]);
    const moved = mateRead.run.members.find((member) => member.slug === host.name);
    expect({ x: moved?.x, y: moved?.y, floor: moved?.floor }).toEqual({ ...walked!, floor: 1 });

    // Back onto the way in, where no mob catches or chases a member, so nothing can open a fight before Leave.
    // A tile's name starts with who or what stands on it, so the way in is found by its row and column.
    const wayIn = new RegExp(`row ${row}, column ${column}$`);
    const back = page.waitForResponse((response) => new URL(response.url()).pathname === '/api/catacombs/step');
    await runView.getByRole('gridcell', { name: wayIn }).click();
    expect((await back).status()).toBe(200);
    info.annotations.push({ type: 'off the way in (ms)', description: String(Date.now() - steppedOffAt) });
    await expect(runView.locator('[aria-current="location"]')).toHaveAttribute('aria-label', wayIn);

    // Both leave early. A member who leaves is paid nothing, and the run still counts for the day.
    await catacombs(request, mate, 'leave', { runId });
    await runView.getByRole('button', { name: 'Leave', exact: true }).click();
    await runView.getByRole('button', { name: 'Leave the run', exact: true }).click();
    await expect(page.getByRole('region', { name: 'The Catacombs' }).getByTestId('catacombs-runs')).toHaveText('1 of 2 runs left today', { timeout: 20_000 });
    for (const member of [host, mate]) {
        const saved = await request.get(`/api/save/${member.name}`, { headers: member.headers });
        expect(saved.status()).toBe(200);
        expect((await saved.json()).character.hollowShards, `${member.name} was paid nothing`).toBe(SHARDS);
    }
    expect(pageErrors, 'no uncaught page errors').toEqual([]);
});

test('a paid Shard shop order survives a damaged confirmation and reload without a second charge', async ({ page, request }, info) => {
    const tag = uniqueNameStamp(stamp => [`shop${stamp}`], { head: info.project.name.includes('mobile') ? 'm' : 'd' });
    const buyer = await seedMember(request, `shop${tag}`);
    await installSession(page, buyer);
    await page.addLocatorHandler(page.getByRole('dialog', { name: /visual novel scene/i }), async scene => {
        await scene.getByRole('button', { name: 'Skip', exact: true }).click();
    });
    const ids: string[] = [];
    await page.route(url => url.pathname === '/api/catacombs/shop', async route => {
        if (route.request().method() !== 'POST') return route.continue();
        ids.push(route.request().postDataJSON().requestId);
        if (ids.length > 1) return route.continue();
        const paid = await route.fetch({ maxRetries: API_CONNECTION_RETRIES });
        expect(paid.status(), await paid.text()).toBe(200);
        expect(await paid.json()).toMatchObject({ bought: 1, remaining: 9, shards: SHARDS - 20, replayed: false });
        // Drop the receipt only after the real debit, stock change and grant.
        await route.fulfill({ status: 200, json: { ok: true } });
    });
    await page.goto('/#/catacombs', { waitUntil: 'domcontentloaded' });
    const toggle = page.getByTestId('catacombs-shop-toggle');
    const shop = page.getByTestId('catacombs-shop');
    const shelf = shop.getByTestId('catacombs-shelf-shuriken');
    const pay = async (retry: boolean) => {
        await toggle.click({ timeout: 45_000 });
        await shelf.getByRole('button', { name: retry ? 'Resume order' : 'Buy', exact: true }).click();
        await shelf.getByRole('button', { name: retry ? 'Retry order' : 'Pay 20 shards' }).click();
    };
    await pay(false);
    await expect(shop.getByRole('status')).toContainText('incomplete');
    await page.reload({ waitUntil: 'domcontentloaded' });
    await pay(true);
    await expect(shop.getByRole('status')).toContainText('Earlier purchase confirmed.');
    await expect(shop.getByTestId('catacombs-shards')).toHaveText(String(SHARDS - 20));
    await expect(shelf).toContainText('9 of 10 left this week');
    expect(ids).toHaveLength(2);
    expect(ids[0]).toBeTruthy();
    expect(ids[1]).toBe(ids[0]);
    const saved = await request.get(`/api/save/${buyer.name}`, { headers: buyer.headers });
    expect(saved.status()).toBe(200);
    const { character } = await saved.json();
    expect(character.hollowShards).toBe(SHARDS - 20);
    expect(character.itemStacks.filter((row: { itemId: string }) => row.itemId === 'thrown-shuriken'))
        .toEqual([expect.objectContaining({ count: 5 })]);
});
