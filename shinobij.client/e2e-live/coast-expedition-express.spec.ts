import { expect, type APIRequestContext, type TestInfo } from '@playwright/test';
import { test } from './helpers/reconnecting-request';
import { uniqueNameStamp } from './helpers/player-names';
import { WORLD_GEO_VERSION } from '../../shared/sector-geo';
import { coastPartyHpPct } from '../../shared/coast-expeditions';

/*
 * A coast expedition, end to end on the real Express server and its disposable
 * memory store (playwright.live.config.ts). Coast of Exiles plan section 14:
 * each phase's main flow gets a live Express journey.
 *
 * Every step goes through the API, because the expedition opens from a painted
 * coast site and the walk there is already covered by coast-world.spec.ts. It
 * proves what the handler tests run on a test store cannot: that the real
 * routes, the save path, the Tower fight endpoints and the day counter agree.
 *
 *   - solo: the gates refuse a trial and a second run, the run opens a real
 *     Tower fight, a choice is refused while it lasts, a forfeit ends it as a
 *     loss, and a lost run pays nothing and still spends the day.
 *   - party of two: the ready room sets out, only the leader picks the route,
 *     the same first foe has the party's extra health (COAST_PARTY_HP_PCT) on
 *     the real server, and nobody can forfeit the fight for the whole party.
 * Winning fights and the payout are covered by api/coast/expedition.integration.test.ts.
 */

const ADMIN = 'live-express-e2e-admin';
const VILLAGE = 'Moonshadow Village';
const LEVEL = 80;
/** Crossing War I opens region 2, where Relay Ford (113) stands. */
const REGION_TWO = { v: 1, active: {}, done: {
    'shuttered-boat': { at: 1, marks: 1, opensRegion: 1, unlocks: ['boat'] },
    'crossing-war-1': { at: 3, marks: 2, opensRegion: 2, unlocks: ['contest-land'] },
} };

type Member = { name: string; headers: Record<string, string> };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = Record<string, any>;

async function seed(request: APIRequestContext, name: string): Promise<Member> {
    const registered = await request.post('/api/player-auth', { data: { action: 'register', name, password: 'CoastExpeditionJourney!1234' } });
    expect(registered.status(), await registered.text()).toBe(200);
    const token = String((await registered.json()).token ?? '');
    expect(token.length, 'the server must mint a session token').toBeGreaterThan(10);
    const headers = { 'x-player-name': name, 'x-player-token': token };
    const character = {
        name, village: VILLAGE, storyVillage: VILLAGE, specialty: 'Taijutsu', bloodline: 'None',
        level: LEVEL, rankTitle: 'Jonin', xp: 0, unspentStats: 0, storyProgress: 99,
        onboardingStep: 'done', academyChecklistClaimed: true, starterCardsClaimed: true,
        examsPassed: ['genin', 'chunin', 'jonin'], profession: 'vanguard', professionRank: 1, professionXp: 0, professionChosenAt: 1,
        hp: 1500, maxHp: 1500, chakra: 1500, maxChakra: 1500, stamina: 1500, maxStamina: 1500,
        stats: Object.fromEntries(['strength', 'speed', 'intelligence', 'willpower', 'bukijutsuOffense',
            'bukijutsuDefense', 'taijutsuOffense', 'taijutsuDefense', 'genjutsuOffense',
            'genjutsuDefense', 'ninjutsuOffense', 'ninjutsuDefense'].map((key) => [key, 120])),
        ryo: 1000, inventory: [], itemStacks: [], equipment: {}, pets: [],
        tileCards: [], jutsuMastery: [], equippedJutsuIds: [], pendingCombatMissionClaims: [],
        seenHints: ['worldMap'], dailyTilesExplored: 0, totalTilesExplored: 0,
    };
    const seedSave = () => request.post(`/api/save/${name}?signal=1`, {
        headers: { 'x-admin-password': ADMIN },
        data: { character, questLines: REGION_TWO, worldGeoV: WORLD_GEO_VERSION, currentSector: 113, acceptedMissionIds: [], missionProgress: {},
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

let requests = 0;
const requestId = (tag: string) => `live-cexp-${tag}-${Date.now()}-${requests += 1}`;

/** One expedition call. `status` is what the server must answer. */
async function expedition(request: APIRequestContext, member: Member, body: Json, status = 200): Promise<Json> {
    const reply = await request.post('/api/coast/expedition', { headers: member.headers, data: { playerName: member.name, ...body } });
    const text = await reply.text();
    expect(reply.status(), `${body.action}: ${text}`).toBe(status);
    return JSON.parse(text) as Json;
}

async function party(request: APIRequestContext, member: Member, body: Json): Promise<Json> {
    const reply = await request.post('/api/coast/expedition-party', { headers: member.headers, data: { playerName: member.name, requestId: requestId('party'), ...body } });
    const text = await reply.text();
    expect(reply.status(), `party ${body.action}: ${text}`).toBe(200);
    return (JSON.parse(text) as Json).party;
}

/** The Tower session the expedition fight opened, as the fighter reads it. */
async function fightOf(request: APIRequestContext, member: Member, fightId: string): Promise<Json> {
    const reply = await request.get(`/api/towers/state?runId=${fightId}&playerName=${member.name}`, { headers: member.headers });
    expect(reply.status(), await reply.text()).toBe(200);
    return (await reply.json()).session as Json;
}

const enemies = (session: Json) => (session.actors as Json[]).filter((actor) => actor.side === 'enemy');

/** Give the fight up through the Tower endpoint, then let the expedition read the loss. */
async function loseFight(request: APIRequestContext, member: Member, fightId: string) {
    const forfeit = await request.post('/api/towers/action', { headers: member.headers, data: { playerName: member.name, runId: fightId, type: 'forfeit' } });
    expect(forfeit.status(), await forfeit.text()).toBe(200);
    expect((await fightOf(request, member, fightId)).status).toBe('done');
    return await expedition(request, member, { action: 'settle' });
}

const tideCoins = async (request: APIRequestContext, member: Member) => {
    const saved = await request.get(`/api/save/${member.name}`, { headers: member.headers });
    expect(saved.status()).toBe(200);
    return Number((await saved.json()).character.tideCoins ?? 0);
};

const names = (info: TestInfo, count: number) => uniqueNameStamp((stamp) => Array.from({ length: count }, (_, index) => `cx${'abc'[index]}${stamp}`),
    { head: info.project.name.includes('mobile') ? 'm' : 'd' });

test('a solo run opens a real fight, a forfeit loses it, and the lost run pays nothing and spends the day', async ({ request }, info) => {
    test.setTimeout(180_000);
    const tag = names(info, 1);
    const solo = await seed(request, `cxa${tag}`);
    const coinsBefore = await tideCoins(request, solo);

    const opened = await expedition(request, solo, { action: 'state' });
    expect(opened.runsLeft).toBe(1);
    expect(opened.run).toBeNull();
    const listed = opened.expeditions as Json[];
    expect(listed.find((entry) => entry.id === 'relay-ford')).toMatchObject({ sector: 113, region: 2, trial: false });
    expect(listed.find((entry) => entry.id === 'throne-of-exiles')).toMatchObject({ trial: true });

    // The trials are for level 100.
    expect((await expedition(request, solo, { action: 'start', expedition: 'shattered-standard', infamy: [], requestId: requestId('trial') }, 403)).errorCode).toBe('level-gate');

    const start = requestId('start');
    const started = await expedition(request, solo, { action: 'start', expedition: 'relay-ford', infamy: [], requestId: start });
    expect(started.run).toMatchObject({ expedition: 'relay-ford', stage: 'route', status: 'active' });
    // A retried start returns the same run and spends nothing more.
    expect((await expedition(request, solo, { action: 'start', expedition: 'relay-ford', infamy: [], requestId: start })).run.id).toBe(started.run.id);

    await expedition(request, solo, { action: 'route', route: 'intercept', requestId: requestId('route') });
    const fight = await expedition(request, solo, { action: 'fight' });
    expect(fight.fightId).toBeTruthy();
    const session = await fightOf(request, solo, fight.fightId);
    expect(session.status).toBe('active');
    expect((session.actors as Json[]).map((actor) => actor.ownerSlug).filter(Boolean)).toEqual([solo.name]);
    expect(enemies(session).map((actor) => actor.name)).toEqual(['Relay Courier']);

    // The leader cannot walk away from a fight in progress.
    expect((await expedition(request, solo, { action: 'continue', requestId: requestId('cont') }, 409)).errorCode).toBe('in-fight');

    const settled = await loseFight(request, solo, fight.fightId);
    expect(settled.outcome).toBe('lost');
    expect(settled.run).toMatchObject({ status: 'over', end: 'lost' });
    expect(await tideCoins(request, solo), 'a lost run pays nothing').toBe(coinsBefore);

    // The day is spent: one expedition a day.
    expect((await expedition(request, solo, { action: 'state' })).runsLeft).toBe(0);
    expect((await expedition(request, solo, { action: 'start', expedition: 'relay-ford', infamy: [], requestId: requestId('again') }, 429)).errorCode).toBe('daily-cap');
});

test('a party of two sets out from the ready room and meets a sturdier first foe', async ({ request }, info) => {
    test.setTimeout(180_000);
    const tag = names(info, 3);
    const solo = await seed(request, `cxa${tag}`);
    const host = await seed(request, `cxb${tag}`);
    const mate = await seed(request, `cxc${tag}`);

    // The same first foe, fought alone, for the comparison.
    await expedition(request, solo, { action: 'start', expedition: 'relay-ford', infamy: [], requestId: requestId('solo') });
    await expedition(request, solo, { action: 'route', route: 'intercept', requestId: requestId('route') });
    const alone = await expedition(request, solo, { action: 'fight' });
    const soloHp = Number(enemies(await fightOf(request, solo, alone.fightId))[0].maxHp);
    await loseFight(request, solo, alone.fightId);

    let room = await party(request, host, { action: 'create' });
    room = await party(request, host, { action: 'invite', partyId: room.id, expectedVersion: room.version, target: mate.name });
    room = await party(request, mate, { action: 'accept', partyId: room.id });
    room = await party(request, mate, { action: 'ready', partyId: room.id, expectedVersion: room.version });
    room = await party(request, host, { action: 'ready', partyId: room.id, expectedVersion: room.version });
    expect(room.canStart).toBe(true);

    const started = await expedition(request, host, { action: 'start', partyId: room.id, expectedVersion: room.version, expedition: 'relay-ford', infamy: [], requestId: requestId('pstart') });
    expect((started.run.members as Json[]).map((member) => member.slug).sort()).toEqual([host.name, mate.name].sort());
    // Only the leader chooses the way.
    expect((await expedition(request, mate, { action: 'route', route: 'intercept', requestId: requestId('mroute') }, 403)).errorCode).toBe('leader-required');
    await expedition(request, host, { action: 'route', route: 'intercept', requestId: requestId('proute') });

    const fight = await expedition(request, host, { action: 'fight' });
    const session = await fightOf(request, mate, fight.fightId);
    expect((session.actors as Json[]).map((actor) => actor.ownerSlug).filter(Boolean).sort()).toEqual([host.name, mate.name].sort());
    const partyHp = Number(enemies(session)[0].maxHp);
    // Both runs are sealed at level 80, so the only difference is the party's share.
    expect(partyHp / soloHp).toBeCloseTo((100 + coastPartyHpPct(2)) / 100, 2);

    // Nobody can give up a fight for the whole party: only a solo fight can be forfeited.
    const forfeit = await request.post('/api/towers/action', { headers: host.headers, data: { playerName: host.name, runId: fight.fightId, type: 'forfeit' } });
    expect(forfeit.status()).toBe(409);
    expect((await forfeit.json()).reason).toBe('cannot-forfeit');
    expect((await fightOf(request, mate, fight.fightId)).status).toBe('active');
    // Setting out spent both members' day.
    for (const member of [host, mate]) expect((await expedition(request, member, { action: 'state' })).runsLeft, `${member.name} spent the day`).toBe(0);
});
