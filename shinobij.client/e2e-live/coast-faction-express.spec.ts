import { expect, type APIRequestContext } from '@playwright/test';
import { test } from './helpers/reconnecting-request';
import { uniqueNameStamp } from './helpers/player-names';
import { WORLD_GEO_VERSION } from '../../shared/sector-geo';
import { COAST_JOB_DELIVERY, COAST_JOB_STANDING, COAST_JOB_TIDE_COINS, COAST_JOBS_PER_DAY } from '../../shared/coast-faction-jobs';
import { COAST_SPECIALTY_GOODS } from '../../shared/coast-broker-catalog';

/*
 * The coast factions (Coast of Exiles Phase 2), end to end on the real Express
 * server and its disposable memory store (playwright.live.config.ts).
 *
 * Every step goes through the API: the broker tab opens inside a painted
 * hideout, and the walk there is covered by coast-world.spec.ts. Standing is
 * server-owned, so it is seeded by the admin save, as a player would have
 * earned it from quests.
 *
 *   - pledge and broker: only a faction that has invited the player takes the
 *     pledge, the pledge changes once a week, the broker sells only at Trusted
 *     standing, a specialty good only to its own pledged members, and a
 *     retried purchase charges once.
 *   - job board: an unfinished job cannot be paid, a delivery is handed in and
 *     paid once, and the day's limit holds.
 */

const ADMIN = 'live-express-e2e-admin';
const VILLAGE = 'Moonshadow Village';
const COINS = 500;
const REGION_TWO = { v: 1, active: {}, done: {
    'shuttered-boat': { at: 1, marks: 1, opensRegion: 1, unlocks: ['boat'] },
    'crossing-war-1': { at: 3, marks: 2, opensRegion: 2, unlocks: ['contest-land'] },
} };
const MATERIALS = [...new Set(Object.values(COAST_JOB_DELIVERY))];

type Member = { name: string; headers: Record<string, string> };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = Record<string, any>;

async function seed(request: APIRequestContext, name: string, coastStanding: Record<string, number>): Promise<Member> {
    const registered = await request.post('/api/player-auth', { data: { action: 'register', name, password: 'CoastFactionJourney!1234' } });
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
        ryo: 1000, tideCoins: COINS, coastStanding,
        inventory: [], itemStacks: MATERIALS.map((itemId) => ({ itemId, count: 12 })), equipment: {}, pets: [],
        tileCards: [], jutsuMastery: [], equippedJutsuIds: [], pendingCombatMissionClaims: [], seenHints: ['worldMap'],
    };
    const seedSave = () => request.post(`/api/save/${name}?signal=1`, {
        headers: { 'x-admin-password': ADMIN },
        data: { character, questLines: REGION_TWO, worldGeoV: WORLD_GEO_VERSION, currentSector: 104, acceptedMissionIds: [], missionProgress: {},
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
const requestId = (tag: string) => `live-cfac-${tag}-${Date.now()}-${requests += 1}`;

async function faction(request: APIRequestContext, member: Member, body: Json, status = 200): Promise<Json> {
    const reply = await request.post('/api/coast/faction', { headers: member.headers, data: { playerName: member.name, ...body } });
    const text = await reply.text();
    expect(reply.status(), `${body.action}: ${text}`).toBe(status);
    return JSON.parse(text) as Json;
}

async function saved(request: APIRequestContext, member: Member): Promise<Json> {
    const reply = await request.get(`/api/save/${member.name}`, { headers: member.headers });
    expect(reply.status()).toBe(200);
    return (await reply.json()).character as Json;
}

const held = (character: Json, itemId: string) => Number((character.itemStacks as Json[] | undefined)?.find((stack) => stack.itemId === itemId)?.count ?? 0);
const stamp = (tag: string, head: string) => uniqueNameStamp((value) => [`${tag}${value}`], { head });

test('a faction that invited the player takes the pledge, and its broker sells to its own', async ({ request }, info) => {
    test.setTimeout(120_000);
    const name = `cfa${stamp('cfa', info.project.name.includes('mobile') ? 'm' : 'd')}`;
    // Proven with the Wild Ascendants and the Nameless, a stranger to the Iron Sovereigns.
    const player = await seed(request, name, { wild: 300, nameless: 300, sovereigns: 50 });

    const before = (await faction(request, player, { action: 'state' })).view;
    expect(before.pledge).toBeNull();
    const standingOf = (id: string) => (before.factions as Json[]).find((entry) => entry.id === id)!;
    expect(standingOf('wild')).toMatchObject({ standing: 300, invited: true });
    expect(standingOf('sovereigns')).toMatchObject({ standing: 50, invited: false });

    expect((await faction(request, player, { action: 'pledge', faction: 'sovereigns' }, 403)).errorCode).toBe('not-invited');
    const pledged = await faction(request, player, { action: 'pledge', faction: 'wild' });
    expect(pledged.changed).toBe(true);
    expect(pledged.view.pledge.faction).toBe('wild');
    expect((await faction(request, player, { action: 'pledge', faction: 'wild' })).changed, 'pledging again changes nothing').toBe(false);
    // The Nameless invited the player too, but the pledge changes once a week.
    expect((await faction(request, player, { action: 'pledge', faction: 'nameless' }, 409)).errorCode).toBe('repledge-wait');

    const shelves = (await faction(request, player, { action: 'brokers' })).brokers;
    const broker = (id: string) => (shelves.brokers as Json[]).find((entry) => entry.faction === id)!;
    expect(broker('wild')).toMatchObject({ open: true, pledged: true });
    expect(broker('sovereigns')).toMatchObject({ open: false, pledged: false });

    // A broker sells only to those it trusts.
    const sovereignGood = broker('sovereigns').goods[0].id;
    expect((await faction(request, player, { action: 'buy', good: sovereignGood, requestId: requestId('sov') }, 403)).errorCode).toBe('standing');
    // A specialty good is for the broker's own pledged members.
    expect((await faction(request, player, { action: 'buy', good: 'nameless:illuminated-page', requestId: requestId('page') }, 403)).errorCode).toBe('not-pledged');

    // The Trait Cord, bought twice with one request id, is charged once.
    const cord = COAST_SPECIALTY_GOODS.find((good) => good.id === 'wild:trait-cord')!;
    const order = requestId('cord');
    const check = { action: 'check-buy', good: cord.id, requestId: order };
    expect((await faction(request, player, check, 409)).errorCode).toBe('receipt-missing');
    expect((await saved(request, player)).tideCoins).toBe(COINS);
    const bought = await faction(request, player, { action: 'buy', good: cord.id, requestId: order });
    expect(bought).toMatchObject({ replayed: false, tideCoins: COINS - cord.price, bought: 1 });
    const again = await faction(request, player, { action: 'buy', good: cord.id, requestId: order });
    expect(again).toMatchObject({ replayed: true, tideCoins: COINS - cord.price });
    expect(await faction(request, player, check)).toMatchObject({
        order: 'buy', requestId: order, goodId: cord.id, replayed: true,
        _saveVersion: bought._saveVersion, tideCoins: COINS - cord.price, bought: 1,
    });
    const after = await saved(request, player);
    expect(after.tideCoins).toBe(COINS - cord.price);
    expect(after.coastGoods?.['trait-cord']).toBe(1);
    expect(after.coastPledge?.faction).toBe('wild');
});

test('the job board pays a delivery once and holds the day\'s limit', async ({ request }, info) => {
    test.setTimeout(120_000);
    const name = `cfb${stamp('cfb', info.project.name.includes('mobile') ? 'm' : 'd')}`;
    const player = await seed(request, name, {});

    const board = (await faction(request, player, { action: 'jobs' })).jobs;
    expect(board).toMatchObject({ taken: 0, max: COAST_JOBS_PER_DAY });
    const postings = board.board as Json[];
    expect(postings.every((job) => job.status === 'open')).toBe(true);

    // A job with something to count cannot be paid before it is done.
    const counted = postings.find((job) => job.kind !== 'deliver')!;
    await faction(request, player, { action: 'take-job', job: counted.id });
    expect((await faction(request, player, { action: 'claim-job', job: counted.id }, 409)).errorCode).toBe('not-done');
    expect((await faction(request, player, { action: 'claim-job', job: postings.find((job) => job.id !== counted.id)!.id }, 404)).errorCode).toBe('not-taken');

    // A delivery is paid on the hand-in, once. Each broker posts three of five kinds,
    // so on about one day in a hundred no broker posts one.
    const delivery = postings.find((job) => job.kind === 'deliver');
    let taken = 1;
    if (delivery) {
        const before = await saved(request, player);
        // Standing also counts the one-time credit of finished quests (Crossing War I here), so compare before and after.
        const standingOf = async () => ((await faction(request, player, { action: 'state' })).view.factions as Json[]).find((entry) => entry.id === delivery.faction)!.standing as number;
        const standingBefore = await standingOf();
        await faction(request, player, { action: 'take-job', job: delivery.id });
        taken += 1;
        const paid = await faction(request, player, { action: 'claim-job', job: delivery.id });
        expect(paid.paid).toEqual({ tideCoins: COAST_JOB_TIDE_COINS, standing: COAST_JOB_STANDING, faction: delivery.faction });
        expect((await faction(request, player, { action: 'claim-job', job: delivery.id }, 409)).errorCode).toBe('claimed');
        const after = await saved(request, player);
        expect(after.tideCoins).toBe(Number(before.tideCoins) + COAST_JOB_TIDE_COINS);
        expect(held(after, delivery.itemId)).toBe(held(before, delivery.itemId) - delivery.need);
        expect(await standingOf()).toBe(standingBefore + COAST_JOB_STANDING);
    } else {
        info.annotations.push({ type: 'note', description: 'No broker posted a delivery today; the hand-in was not exercised.' });
    }

    // Take up to the day's limit; one more is refused.
    const open = postings.filter((job) => job.id !== counted.id && job.id !== delivery?.id);
    for (const job of open.slice(0, COAST_JOBS_PER_DAY - taken)) await faction(request, player, { action: 'take-job', job: job.id });
    const extra = open[COAST_JOBS_PER_DAY - taken]!;
    expect((await faction(request, player, { action: 'take-job', job: extra.id }, 409)).errorCode).toBe('daily-limit');
    expect((await faction(request, player, { action: 'jobs' })).jobs.taken).toBe(COAST_JOBS_PER_DAY);
});
