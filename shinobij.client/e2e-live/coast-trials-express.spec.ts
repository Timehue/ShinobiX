import { expect, type APIRequestContext } from '@playwright/test';
import { test } from './helpers/reconnecting-request';
import { uniqueNameStamp } from './helpers/player-names';
import { WORLD_GEO_VERSION } from '../../shared/sector-geo';
import { COAST_TRIAL_IDS, THRONE_OF_EXILES } from '../../shared/coast-warlord-trials';

/*
 * The Warlord trials and the Throne of Exiles (Coast of Exiles, plan section
 * 11), end to end on the real Express server and its disposable memory store
 * (playwright.live.config.ts).
 *
 * The trials open on five territory stamps, each earned by an Infamy 8 clear
 * at level 100, and the Throne on all three trials cleared. A journey cannot
 * win those Solo fights over the API, so the test-only /_qa/coast-warlord
 * route writes the road-to-the-Warlord row as if they had been won; every gate
 * it opens is still the real one.
 *
 *   - with no stamps, the journal shows the trials shut and a trial start is
 *     refused; with all five, a trial starts, opens a real fight, is lost on a
 *     forfeit and pays nothing, and never spends one of the day's expeditions;
 *   - the Throne stays shut until all three trials are cleared, then starts.
 */

const ADMIN = { 'x-admin-password': 'live-express-e2e-admin' };
const VILLAGE = 'Moonshadow Village';
/** Crossing War I to IV open regions 2 to 5; Crossing War V is the Throne's own quest. */
const ALL_REGIONS = { v: 1, active: {}, done: {
    'shuttered-boat': { at: 1, marks: 1, opensRegion: 1, unlocks: ['boat'] },
    'crossing-war-1': { at: 2, marks: 2, opensRegion: 2, unlocks: ['contest-land'] },
    'crossing-war-2': { at: 3, marks: 2, opensRegion: 3 },
    'crossing-war-3': { at: 4, marks: 2, opensRegion: 4 },
    'crossing-war-4': { at: 5, marks: 2, opensRegion: 5 },
    'crossing-war-5': { at: 6, marks: 2 },
} };

type Member = { name: string; headers: Record<string, string> };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = Record<string, any>;

async function seed(request: APIRequestContext, name: string): Promise<Member> {
    const registered = await request.post('/api/player-auth', { data: { action: 'register', name, password: 'CoastTrialsJourney!1234' } });
    expect(registered.status(), await registered.text()).toBe(200);
    const headers = { 'x-player-name': name, 'x-player-token': String((await registered.json()).token ?? '') };
    const character = {
        name, village: VILLAGE, storyVillage: VILLAGE, specialty: 'Taijutsu', bloodline: 'None',
        level: 100, rankTitle: 'Jonin', xp: 0, unspentStats: 0, storyProgress: 99,
        onboardingStep: 'done', academyChecklistClaimed: true, starterCardsClaimed: true,
        examsPassed: ['genin', 'chunin', 'jonin'], profession: 'vanguard', professionRank: 1, professionXp: 0, professionChosenAt: 1,
        hp: 2000, maxHp: 2000, chakra: 2000, maxChakra: 2000, stamina: 2000, maxStamina: 2000,
        stats: Object.fromEntries(['strength', 'speed', 'intelligence', 'willpower', 'bukijutsuOffense',
            'bukijutsuDefense', 'taijutsuOffense', 'taijutsuDefense', 'genjutsuOffense',
            'genjutsuDefense', 'ninjutsuOffense', 'ninjutsuDefense'].map((key) => [key, 150])),
        ryo: 1000, inventory: [], itemStacks: [], equipment: {}, pets: [],
        tileCards: [], jutsuMastery: [], equippedJutsuIds: [], pendingCombatMissionClaims: [], seenHints: ['worldMap'],
    };
    const seedSave = () => request.post(`/api/save/${name}?signal=1`, {
        headers: ADMIN,
        data: { character, questLines: ALL_REGIONS, worldGeoV: WORLD_GEO_VERSION, currentSector: 143, acceptedMissionIds: [], missionProgress: {},
            triggeredEvents: ['builtin-awakening-lv2', 'builtin-aura-sphere-lv9', 'builtin-hidden-dungeon',
                ...[20, 30, 42, 58, 70, 80, 88, 92].map((level) => `story-interlude-moonshadow-village-${level}`)] },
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

let requests = 0;
const requestId = (tag: string) => `live-ctri-${tag}-${Date.now()}-${requests += 1}`;

async function call(request: APIRequestContext, path: string, member: Member, body: Json, status = 200): Promise<Json> {
    const reply = await request.post(path, { headers: member.headers, data: { playerName: member.name, ...body } });
    const text = await reply.text();
    expect(reply.status(), `${path} ${body.action ?? body.type ?? ''}: ${text}`).toBe(status);
    return JSON.parse(text) as Json;
}
const expedition = (request: APIRequestContext, member: Member, body: Json, status = 200) => call(request, '/api/coast/expedition', member, body, status);
const warlord = async (request: APIRequestContext, member: Member) => (await call(request, '/api/coast/faction', member, { action: 'warlord' })).warlord as Json;
async function seedWarlord(request: APIRequestContext, member: Member, stamps: number[], trials: string[], status = 200) {
    const reply = await request.post('/_qa/coast-warlord', { headers: ADMIN, data: { action: 'seed', playerName: member.name, stamps, trials } });
    expect(reply.status(), await reply.text()).toBe(status);
}
const start = (request: APIRequestContext, member: Member, id: string, status = 200) =>
    expedition(request, member, { action: 'start', expedition: id, infamy: [], requestId: requestId(id) }, status);
const stamp = (head: string) => uniqueNameStamp((value) => [`ctr${value}`, `ctt${value}`], { head });

test('five stamps open the trials, a lost trial pays nothing, and the Throne waits for all three', async ({ request }, info) => {
    test.setTimeout(180_000);
    const tag = stamp(info.project.name.includes('mobile') ? 'm' : 'd');
    const walker = await seed(request, `ctr${tag}`);

    // ── No stamps: the journal shows everything shut, and the trial refuses.
    const shut = await warlord(request, walker);
    expect(shut.trialsOpen).toBe(false);
    expect((shut.territories as Json[]).every((territory) => !territory.stamped)).toBe(true);
    expect((shut.trials as Json[]).every((trial) => !trial.open && !trial.cleared)).toBe(true);
    expect((await start(request, walker, COAST_TRIAL_IDS[0], 403)).errorCode).toBe('trials-shut');
    // Four stamps are not five.
    await seedWarlord(request, walker, [1, 2, 3, 4], []);
    expect((await start(request, walker, COAST_TRIAL_IDS[0], 403)).errorCode).toBe('trials-shut');

    // ── All five: the trials open, the Throne does not.
    await seedWarlord(request, walker, [1, 2, 3, 4, 5], []);
    const open = await warlord(request, walker);
    expect(open.trialsOpen).toBe(true);
    for (const trial of open.trials as Json[]) expect(trial.open, trial.id).toBe(!trial.throne);
    expect((await start(request, walker, THRONE_OF_EXILES.id, 403)).errorCode).toBe('throne-shut');
    // The test route seeds trials only; the Throne is won.
    await seedWarlord(request, walker, [1, 2, 3, 4, 5], [THRONE_OF_EXILES.id], 400);

    // ── A trial starts, and is not one of the day's expeditions.
    const day = (await expedition(request, walker, { action: 'state' })).runsLeft;
    const trialId = COAST_TRIAL_IDS[0];
    const started = await start(request, walker, trialId);
    expect(started.run).toMatchObject({ expedition: trialId, status: 'active' });
    if (started.run.stage === 'route') await expedition(request, walker, { action: 'route', route: 'intercept', requestId: requestId('route') });
    const fight = await expedition(request, walker, { action: 'fight' });
    expect(fight.fightId).toBeTruthy();
    const session = await request.get(`/api/towers/state?runId=${fight.fightId}&playerName=${walker.name}`, { headers: walker.headers });
    expect(session.status(), await session.text()).toBe(200);
    expect(((await session.json()).session.actors as Json[]).some((actor) => actor.side === 'enemy')).toBe(true);

    // ── It is lost on a forfeit and pays nothing: no clear, no title.
    await call(request, '/api/towers/action', walker, { runId: fight.fightId, type: 'forfeit' });
    const settled = await expedition(request, walker, { action: 'settle' });
    expect(settled.outcome).toBe('lost');
    expect(settled.run).toMatchObject({ status: 'over', end: 'lost' });
    expect((await expedition(request, walker, { action: 'state' })).runsLeft, 'a trial spends no expedition').toBe(day);
    expect(((await warlord(request, walker)).trials as Json[]).find((trial) => trial.id === trialId)!.cleared).toBe(false);
    const saved = await request.get(`/api/save/${walker.name}`, { headers: walker.headers });
    const titles = ((await saved.json()).character.earnedTitles ?? []) as string[];
    expect(titles.some((title) => (open.trials as Json[]).some((trial) => trial.title === title))).toBe(false);

    // ── All three trials cleared: the Throne opens and starts.
    const crowned = await seed(request, `ctt${tag}`);
    await seedWarlord(request, crowned, [1, 2, 3, 4, 5], [...COAST_TRIAL_IDS]);
    const throne = ((await warlord(request, crowned)).trials as Json[]).find((trial) => trial.throne)!;
    expect(throne).toMatchObject({ id: THRONE_OF_EXILES.id, open: true, cleared: false });
    expect((await start(request, crowned, THRONE_OF_EXILES.id)).run).toMatchObject({ expedition: THRONE_OF_EXILES.id, status: 'active' });
});
