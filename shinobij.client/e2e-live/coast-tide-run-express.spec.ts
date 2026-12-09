import { expect, type APIRequestContext } from '@playwright/test';
import { test } from './helpers/reconnecting-request';
import { uniqueNameStamp } from './helpers/player-names';
import { WORLD_GEO_VERSION } from '../../shared/sector-geo';
import { TIDE_RUN_CAMP_SECTOR, TIDE_RUN_SLIP_SECTOR, tideRunFightSource, tideRunSides, tideRunWeek, type TideSide } from '../../shared/coast-tide-run';

/*
 * The Tide Run (Coast of Exiles), end to end on the real Express server and its
 * disposable memory store (playwright.live.config.ts).
 *
 * A chest only moves when a 'tide-run' world fight is won, and winning a Solo
 * fight is not something a journey can do over the API; the scoring is covered
 * by api/coast/_tide-run.test.ts. This journey proves the gates a real player
 * meets on the way in:
 *
 *   - an unpledged player sees the week but is offered no fights, and cannot
 *     start one even standing at the Wreck Camp;
 *   - two pledged players on opposite sides each see their own side, their own
 *     chest to take and the other side's chest to raid;
 *   - a chest fight starts only where its chest is: at the camp it starts, and
 *     from the Refit Slip it is refused;
 *   - contraband freight is the Black Veil's to load.
 */

const ADMIN = 'live-express-e2e-admin';
const VILLAGE = 'Moonshadow Village';
const REGION_TWO = { v: 1, active: {}, done: {
    'shuttered-boat': { at: 1, marks: 1, opensRegion: 1, unlocks: ['boat'] },
    'crossing-war-1': { at: 3, marks: 2, opensRegion: 2, unlocks: ['contest-land'] },
} };

type Member = { name: string; headers: Record<string, string> };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = Record<string, any>;

async function seed(request: APIRequestContext, name: string, sector: number, coastStanding: Record<string, number>): Promise<Member> {
    const registered = await request.post('/api/player-auth', { data: { action: 'register', name, password: 'CoastTideJourney!1234' } });
    expect(registered.status(), await registered.text()).toBe(200);
    const token = String((await registered.json()).token ?? '');
    const headers = { 'x-player-name': name, 'x-player-token': token };
    const character = {
        name, village: VILLAGE, storyVillage: VILLAGE, specialty: 'Taijutsu', bloodline: 'None',
        level: 80, rankTitle: 'Jonin', xp: 0, unspentStats: 0, storyProgress: 99,
        onboardingStep: 'done', academyChecklistClaimed: true, starterCardsClaimed: true,
        examsPassed: ['genin', 'chunin', 'jonin'], hp: 1500, maxHp: 1500, chakra: 1500, maxChakra: 1500, stamina: 1500, maxStamina: 1500,
        stats: Object.fromEntries(['strength', 'speed', 'intelligence', 'willpower', 'bukijutsuOffense',
            'bukijutsuDefense', 'taijutsuOffense', 'taijutsuDefense', 'genjutsuOffense',
            'genjutsuDefense', 'ninjutsuOffense', 'ninjutsuDefense'].map((key) => [key, 120])),
        ryo: 1000, tideCoins: 200, coastStanding,
        inventory: [], itemStacks: [], equipment: {}, pets: [],
        tileCards: [], jutsuMastery: [], equippedJutsuIds: [], pendingCombatMissionClaims: [], seenHints: ['worldMap'],
    };
    const seedSave = () => request.post(`/api/save/${name}?signal=1`, {
        headers: { 'x-admin-password': ADMIN },
        data: { character, questLines: REGION_TWO, worldGeoV: WORLD_GEO_VERSION, currentSector: sector, acceptedMissionIds: [], missionProgress: {},
            triggeredEvents: ['builtin-awakening-lv2', 'builtin-aura-sphere-lv9', 'builtin-hidden-dungeon',
                ...[20, 30, 42, 58, 70, 80].map((level) => `story-interlude-moonshadow-village-${level}`)] },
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
    return { name, headers };
}

async function post(request: APIRequestContext, path: string, member: Member, body: Json, status = 200): Promise<Json> {
    const reply = await request.post(path, { headers: member.headers, data: { playerName: member.name, ...body } });
    const text = await reply.text();
    expect(reply.status(), `${path} ${body.action ?? ''}: ${text}`).toBe(status);
    return JSON.parse(text) as Json;
}

const tideRun = (request: APIRequestContext, member: Member, body: Json = { action: 'state' }, status = 200) => post(request, '/api/coast/tide-run', member, body, status);
const pledge = (request: APIRequestContext, member: Member, faction: string) => post(request, '/api/coast/faction', member, { action: 'pledge', faction });
const fightStart = (request: APIRequestContext, member: Member, sourceId: string, sector: number, status: number) =>
    post(request, '/api/missions/ai-fight-start', member, { battleKind: 'world', opponentId: sourceId, sector, worldEncounter: { kind: 'tide-run', sourceId, sector } }, status);
const stamp = (tag: string, head: string) => uniqueNameStamp((value) => [`${tag}${value}`], { head });

test('the Tide Run lets the pledged in, offers each side its fights, and starts a chest fight only where the chest is', async ({ request }, info) => {
    test.setTimeout(150_000);
    const head = info.project.name.includes('mobile') ? 'm' : 'd';
    const week = tideRunWeek(Date.now());
    const split = tideRunSides(week);
    // One faction from each side this week; neither is the Black Veil, so the freight refusal is the pledge one.
    const floodFaction = split.flood.find((faction) => faction !== 'veil')!;
    const ebbFaction = split.ebb.find((faction) => faction !== 'veil')!;

    // ── An unpledged player sees the week and nothing to fight.
    const stranger = await seed(request, `ctu${stamp('ctu', head)}`, TIDE_RUN_CAMP_SECTOR, {});
    const unpledged = (await tideRun(request, stranger)).tideRun;
    expect(unpledged).toMatchObject({ week, side: null, blocked: 'no-pledge' });
    expect(unpledged.fights).toEqual([]);
    expect(unpledged.sides.flood.factions).toEqual(split.flood);
    expect(unpledged.sides.ebb.factions).toEqual(split.ebb);
    const refused = await fightStart(request, stranger, tideRunFightSource(week, 'flood', 'camp'), TIDE_RUN_CAMP_SECTOR, 409);
    expect(refused.error).toBe('Only pledged players run the tide.');
    expect((await tideRun(request, stranger, { action: 'load-freight', way: 'direct' }, 403)).errorCode).toBe('no-pledge');

    // ── Two pledged players, one on each side, both at the Wreck Camp.
    const flood = await seed(request, `ctf${stamp('ctf', head)}`, TIDE_RUN_CAMP_SECTOR, { [floodFaction]: 300 });
    const ebb = await seed(request, `cte${stamp('cte', head)}`, TIDE_RUN_CAMP_SECTOR, { [ebbFaction]: 300 });
    await pledge(request, flood, floodFaction);
    await pledge(request, ebb, ebbFaction);

    const offered = async (member: Member, side: TideSide) => {
        const view = (await tideRun(request, member)).tideRun;
        expect(view.side).toBe(side);
        expect(view.blocked ?? null).toBeNull();
        return view.fights as Json[];
    };
    const other = (side: TideSide): TideSide => (side === 'flood' ? 'ebb' : 'flood');
    for (const [member, side] of [[flood, 'flood'], [ebb, 'ebb']] as const) {
        const fights = await offered(member, side);
        const ids = fights.map((fight) => fight.sourceId).sort();
        // This journey's server may already have run the other project's case, which
        // starts fights but never wins one, so both chests are still at the camp.
        expect(ids).toEqual([tideRunFightSource(week, side, 'camp'), tideRunFightSource(week, other(side), 'camp')].sort());
        expect(fights.every((fight) => fight.sector === TIDE_RUN_CAMP_SECTOR && fight.name === 'Wreck Camp Guard')).toBe(true);
    }

    // ── Contraband freight is the Black Veil's alone.
    expect((await tideRun(request, flood, { action: 'load-freight', way: 'sideways' }, 400)).errorCode).toBe('bad-way');
    expect((await tideRun(request, flood, { action: 'load-freight', way: 'detour' }, 403)).errorCode).toBe('not-pledged');

    // ── The Flood player takes their own chest at the camp: the fight starts.
    const ownCamp = tideRunFightSource(week, 'flood', 'camp');
    const started = await fightStart(request, flood, ownCamp, TIDE_RUN_CAMP_SECTOR, 200);
    expect(started.worldContext).toMatchObject({ kind: 'tide-run', sourceId: ownCamp, sector: TIDE_RUN_CAMP_SECTOR, displayName: 'Wreck Camp Guard' });
    expect(started.resumed).toBe(false);
    // Asking again resumes the same fight; a different one is refused while it runs.
    expect((await fightStart(request, flood, ownCamp, TIDE_RUN_CAMP_SECTOR, 200)).resumed).toBe(true);
    expect((await fightStart(request, flood, tideRunFightSource(week, 'ebb', 'camp'), TIDE_RUN_CAMP_SECTOR, 409)).reason).toBe('active-encounter-conflict');

    // ── The Ebb player raids the Flood's chest at the camp: that fight starts too.
    const raid = tideRunFightSource(week, 'flood', 'camp');
    const raiding = await fightStart(request, ebb, raid, TIDE_RUN_CAMP_SECTOR, 200);
    expect(raiding.worldContext).toMatchObject({ kind: 'tide-run', sourceId: raid, displayName: 'Wreck Camp Guard' });

    // ── From the Refit Slip, the camp's chest is somewhere else, and nothing is being carried yet.
    const slipside = await seed(request, `cts${stamp('cts', head)}`, TIDE_RUN_SLIP_SECTOR, { [floodFaction]: 300 });
    await pledge(request, slipside, floodFaction);
    expect((await fightStart(request, slipside, ownCamp, TIDE_RUN_SLIP_SECTOR, 409)).error).toBe('That fight is somewhere else.');
    expect((await fightStart(request, slipside, tideRunFightSource(week, 'flood', 'slip'), TIDE_RUN_SLIP_SECTOR, 409)).error)
        .toBe('Nobody on your side is carrying the chest.');
    // A fight is never started for a sector the player is not standing in.
    expect((await fightStart(request, slipside, ownCamp, TIDE_RUN_CAMP_SECTOR, 409)).error).toBe('world-sector-mismatch');
    // Nor anywhere off the coast.
    expect((await fightStart(request, slipside, ownCamp, 5, 400)).error).toBe('Invalid world encounter descriptor.');

    // Nothing was won, so no chest has moved.
    const after = (await tideRun(request, slipside)).tideRun;
    expect(after.sides.flood.chest).toBe('camp');
    expect(after.sides.ebb.chest).toBe('camp');
});
