import { expect, type APIRequestContext } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { test } from './helpers/reconnecting-request';
import { uniquePlayerName } from './helpers/player-names';
import { WORLD_GEO_VERSION } from '../../shared/sector-geo';
import { HILL_DEPOSIT_ITEMS, HILL_DEPOSIT_TIDE_COINS, HILL_ROSTER } from '../../shared/coast-hill';
import { COAST_REMATCH_FIBER, COAST_REMATCH_FIBER_ITEM } from '../../shared/coast-rematch';

/*
 * King of the Hill on The High Sill, and the rematch depots' gates (Coast of
 * Exiles), end to end on the real Express server and its disposable memory
 * store (playwright.live.config.ts). Two clans of four come from the QA fixture
 * (api/_qa-clan-campaign.ts), which only seeds membership.
 *
 *   - the hill: only a founder or leader challenges, with four of their own
 *     members, never their own clan; a clan has one challenge open at a time;
 *     the challenged clan's founder accepts with four of theirs, and both clans
 *     see the scheduled match with both rosters. No harvest exists before a
 *     match ends, and an answered challenge can no longer be withdrawn.
 *   - the rematch: it opens only when a rival clan took coast land, which a
 *     journey cannot arrange, so this checks that a clan with none sees none,
 *     that a delivery to a rematch not on the board is refused and takes no
 *     fiber, and that no depot fight starts without one. The open rematch is
 *     covered by api/coast/rematch.integration.test.ts.
 */

const ADMIN = { 'x-admin-password': 'live-express-e2e-admin' };
const VILLAGE = 'Moonshadow Village';
const COAST_SECTOR = 104;

type Member = { name: string; headers: Record<string, string> };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = Record<string, any>;

async function post(request: APIRequestContext, path: string, headers: Record<string, string>, data: Json, status = 200): Promise<Json> {
    const reply = await request.post(path, { headers, data });
    const text = await reply.text();
    expect(reply.status(), `${path} ${data.action ?? ''}: ${text}`).toBe(status);
    return text.trim() ? JSON.parse(text) as Json : {};
}

async function seed(request: APIRequestContext, tag: string): Promise<Member> {
    const name = uniquePlayerName((stamp) => `ch${tag}${stamp}`);
    const registered = await post(request, '/api/player-auth', {}, { action: 'register', name, password: 'CoastHillJourney!1234' });
    const headers = { 'x-player-name': name, 'x-player-token': String(registered.token ?? '') };
    const character = {
        name, village: VILLAGE, storyVillage: VILLAGE, specialty: 'Taijutsu', bloodline: 'None',
        level: 80, rankTitle: 'Jonin', xp: 0, unspentStats: 0, storyProgress: 99,
        onboardingStep: 'done', academyChecklistClaimed: true, starterCardsClaimed: true,
        examsPassed: ['genin', 'chunin', 'jonin'], hp: 1500, maxHp: 1500, chakra: 1500, maxChakra: 1500, stamina: 1500, maxStamina: 1500,
        stats: Object.fromEntries(['strength', 'speed', 'intelligence', 'willpower', 'bukijutsuOffense',
            'bukijutsuDefense', 'taijutsuOffense', 'taijutsuDefense', 'genjutsuOffense',
            'genjutsuDefense', 'ninjutsuOffense', 'ninjutsuDefense'].map((key) => [key, 120])),
        ryo: 1000, inventory: [], itemStacks: [{ itemId: COAST_REMATCH_FIBER_ITEM, count: COAST_REMATCH_FIBER }], equipment: {}, pets: [],
        tileCards: [], jutsuMastery: [], equippedJutsuIds: [], pendingCombatMissionClaims: [], seenHints: ['worldMap'],
    };
    const seedSave = () => request.post(`/api/save/${name}?signal=1`, {
        headers: ADMIN,
        data: { character, worldGeoV: WORLD_GEO_VERSION, currentSector: COAST_SECTOR, acceptedMissionIds: [], missionProgress: {},
            questLines: { v: 1, active: {}, done: { 'shuttered-boat': { at: 1, marks: 1, opensRegion: 1, unlocks: ['boat'] } } },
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

const hill = (request: APIRequestContext, member: Member, body: Json = { action: 'state' }, status = 200) =>
    post(request, '/api/coast/hill', member.headers, { playerName: member.name, ...body }, status);
const rematch = (request: APIRequestContext, member: Member, body: Json, status = 200) =>
    post(request, '/api/coast/rematch', member.headers, body, status);
const fiber = async (request: APIRequestContext, member: Member) => {
    const reply = await request.get(`/api/save/${member.name}`, { headers: member.headers });
    expect(reply.status()).toBe(200);
    const stacks = ((await reply.json()).character.itemStacks ?? []) as Json[];
    return Number(stacks.find((stack) => stack.itemId === COAST_REMATCH_FIBER_ITEM)?.count ?? 0);
};

test('a clan challenges another for the hill, the other accepts, and the rematch gates hold without a rival', async ({ request }) => {
    test.setTimeout(180_000);
    const a: Member[] = [], b: Member[] = [];
    for (let index = 0; index < HILL_ROSTER; index += 1) { a.push(await seed(request, `a${index}`)); b.push(await seed(request, `b${index}`)); }
    const clanA = uniquePlayerName((value) => `qatesthilla${value}`), clanB = uniquePlayerName((value) => `qatesthillb${value}`);
    await post(request, '/api/_qa/clan-campaign', ADMIN, { action: 'seed-clans', clans: [{ name: clanA, members: a.map((p) => p.name) }, { name: clanB, members: b.map((p) => p.name) }] });
    const rosterA = a.map((p) => p.name), rosterB = b.map((p) => p.name);

    // ── Before any challenge: the founder may lead, a member may not, and nothing is on the board.
    const founderView = (await hill(request, a[0])).hill;
    expect(founderView.clan).toMatchObject({ name: clanA, canLead: true });
    expect(founderView.matches).toEqual([]);
    expect(founderView.rule).toEqual({ roster: HILL_ROSTER, deposit: { items: HILL_DEPOSIT_ITEMS, tideCoins: HILL_DEPOSIT_TIDE_COINS } });
    expect((await hill(request, a[1])).hill.clan.canLead).toBe(false);

    // ── The challenge's gates.
    expect((await hill(request, a[1], { action: 'challenge', clan: clanB, roster: rosterA }, 403)).errorCode).toBe('not-leader');
    expect((await hill(request, a[0], { action: 'challenge', clan: clanA, roster: rosterA }, 400)).errorCode).toBe('same-clan');
    expect((await hill(request, a[0], { action: 'challenge', clan: 'qatestnosuchclan', roster: rosterA }, 404)).errorCode).toBe('no-such-clan');
    expect((await hill(request, a[0], { action: 'challenge', clan: clanB, roster: rosterA.slice(0, 3) }, 400)).errorCode).toBe('bad-roster');
    expect((await hill(request, a[0], { action: 'challenge', clan: clanB, roster: [...rosterA.slice(0, 3), b[0].name] }, 400)).errorCode).toBe('not-member');

    // ── The challenge: one open at a time, for either clan.
    const challenged = await hill(request, a[0], { action: 'challenge', clan: clanB, roster: rosterA });
    const match = (challenged.hill.matches as Json[])[0];
    expect(match).toMatchObject({ status: 'challenged', side: 'challenger', you: true, clans: { challenger: clanA, defender: clanB } });
    expect((await hill(request, a[0], { action: 'challenge', clan: clanB, roster: rosterA }, 409)).errorCode).toBe('busy');
    expect((await hill(request, b[0], { action: 'challenge', clan: clanA, roster: rosterB }, 409)).errorCode).toBe('busy');

    // ── The challenged clan sees it; only its founder answers, with four of its own.
    const seenByB = ((await hill(request, b[1])).hill.matches as Json[]).find((entry) => entry.id === match.id)!;
    expect(seenByB).toMatchObject({ status: 'challenged', side: 'defender', you: false });
    expect((await hill(request, b[1], { action: 'accept', id: match.id, roster: rosterB }, 403)).errorCode).toBe('not-leader');
    expect((await hill(request, a[0], { action: 'accept', id: match.id, roster: rosterA }, 404)).errorCode).toBe('no-challenge');
    expect((await hill(request, b[0], { action: 'accept', id: match.id, roster: rosterA }, 400)).errorCode).toBe('not-member');
    const before = Date.now();
    const accepted = ((await hill(request, b[0], { action: 'accept', id: match.id, roster: rosterB })).hill.matches as Json[]).find((entry) => entry.id === match.id)!;
    expect(accepted).toMatchObject({ status: 'scheduled', side: 'defender', you: true, hill: null, holder: null });
    expect(accepted.rosters.challenger.slice().sort()).toEqual(rosterA.slice().sort());
    expect(accepted.rosters.defender.slice().sort()).toEqual(rosterB.slice().sort());
    // The match starts ten minutes after the answer and runs nine.
    expect(accepted.startsAt).toBeGreaterThanOrEqual(before + 10 * 60_000 - 5_000);
    expect(accepted.endsAt - accepted.startsAt).toBe(9 * 60_000);
    expect(((await hill(request, a[2])).hill.matches as Json[]).find((entry) => entry.id === match.id)).toMatchObject({ status: 'scheduled', side: 'challenger', you: true });

    // ── An answered challenge cannot be withdrawn or answered again, and there is nothing to harvest yet.
    expect((await hill(request, a[0], { action: 'cancel', id: match.id }, 409)).errorCode).toBe('closed');
    expect((await hill(request, b[0], { action: 'decline', id: match.id }, 409)).errorCode).toBe('closed');
    expect((await hill(request, a[1], { action: 'harvest', id: match.id }, 404)).errorCode).toBe('no-harvest');

    // ── The rematch: none without a rival who took coast land.
    expect((await rematch(request, a[0], { action: 'state' })).rematches).toEqual([]);
    const missing = `crm-${randomBytes(12).toString('hex')}`;
    const supply = await rematch(request, b[0], { action: 'supply', rematchId: missing, depot: 0, requestId: `live-chill-supply-${Date.now()}` }, 404);
    expect(supply.error).toBe('That rematch is not on the board.');
    expect(await fiber(request, b[0]), 'a refused delivery keeps the fiber').toBe(COAST_REMATCH_FIBER);
    expect((await rematch(request, b[0], { action: 'supply', rematchId: 'not-a-rematch', depot: 0, requestId: `live-chill-bad-${Date.now()}` }, 400)).error)
        .toBe('Choose a depot, and keep the request id for a retry.');
    const depotFight = await post(request, '/api/missions/ai-fight-start', a[0].headers, {
        playerName: a[0].name, battleKind: 'world', opponentId: `${missing}:0`, sector: COAST_SECTOR,
        worldEncounter: { kind: 'coast-rematch', sourceId: `${missing}:0`, sector: COAST_SECTOR },
    }, 409);
    expect(depotFight.error).toBe('There is no rematch depot here.');
});
